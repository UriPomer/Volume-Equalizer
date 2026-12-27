import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBrowser } from './browser-session.mjs';
import { captureBootstrap, captureProcessor } from './browser-audio-capture.mjs';
import { writeFloatWav } from './audio-test-artifacts.mjs';

const artifacts = mkdtempSync(join(process.env.VOLUME_EQ_ARTIFACT_ROOT || tmpdir(), 'volume-eq-autoplay-'));
const fixture = join(artifacts, 'input.wav');
const rate = 48000;
writeFloatWav(fixture, Float32Array.from({ length: rate * 4 },
  (_, frame) => .1 * Math.sin(2 * Math.PI * 1000 * frame / rate)), rate, 1);
const content = readFileSync('dist/content.js');
const worklet = readFileSync('dist/limiter-worklet.js');
const version = JSON.parse(readFileSync('dist/manifest.json', 'utf8')).version;
const input = readFileSync(fixture);
const sha256 = data => createHash('sha256').update(data).digest('hex');
const report = { command: 'node scripts/test-autoplay.mjs', version, pass: false,
  hashes: { input: sha256(input), content: sha256(content), worklet: sha256(worklet) },
  audioNodes: [], autoplayWarnings: [], cases: [] };
const packets = [];
function fixturePage(autoplay) {
  return `<!doctype html><meta charset="utf-8">
<button>Play sound</button><video controls loop ${autoplay ? 'muted autoplay' : ''} src="/input.wav"></video>
<script>
${captureBootstrap}
window.chrome={runtime:{getURL:path=>'/'+path,getManifest:()=>({version:'${version}'})},storage:{local:{
  get:(defaults,callback)=>callback(defaults),set:(_settings,callback)=>callback()
},onChanged:{addListener(){},removeListener(){}}}};
document.querySelector('button').onclick=event=>{
  window.genuineClick=event.isTrusted;
  const media=document.querySelector('video');media.muted=false;media.play();
};
</script><script src="/content.js"></script>`;
}
const files = {
  '/content.js': ['text/javascript', content],
  '/limiter-worklet.js': ['text/javascript', worklet],
  '/capture.js': ['text/javascript', captureProcessor],
  '/input.wav': ['audio/wav', input]
};
const server = createServer(async (req, res) => {
  if (req.url === '/recording') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    packets.push({ sequence: Number(req.headers['x-audio-sequence']), bytes: Buffer.concat(chunks) });
    res.end('ok');
  } else if (files[req.url]) {
    const [type, data] = files[req.url];
    res.setHeader('Content-Type', type);
    res.end(data);
  } else {
    res.setHeader('Content-Type', 'text/html');
    res.end(fixturePage(req.url === '/muted-autoplay'));
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  // Trace snapshots may evaluate page scripts with synthetic user activation.
  browser = await openBrowser(artifacts, { autoplayPolicy: 'document-user-activation-required', trace: false });
  const { page, send, evaluate } = browser;
  report.browser = await send('Browser.getVersion');
  browser.on('WebAudio.audioNodeCreated', ({ node }) => report.audioNodes.push(node.nodeType));
  browser.on('Log.entryAdded', ({ entry }) => {
    if (entry.text.includes('AudioContext was not allowed to start')) report.autoplayWarnings.push(entry.text);
  });
  await send('WebAudio.enable');
  await send('Log.enable');
  for (const [name, host] of [['muted-autoplay', '127.0.0.1'], ['paused', 'localhost']]) {
    packets.length = 0;
    const nodeStart = report.audioNodes.length;
    const row = { name };
    report.cases.push(row);
    await send('Page.navigate', { url: `http://${host}:${server.address().port}/${name}` });
    // CDP evaluation without a user gesture keeps the initial activation state intact.
    row.before = await evaluate(`new Promise((resolve,reject)=>{
      const start=performance.now();
      const timer=setInterval(()=>{
        const media=document.querySelector('video'), panel=document.getElementById('universal-volume-eq-panel');
        if(media&&panel&&(${name === 'paused'}||media.currentTime>.15)){
          clearInterval(timer);resolve({paused:media.paused,muted:media.muted,time:media.currentTime,active:navigator.userActivation.hasBeenActive});
        }else if(performance.now()-start>5000){clearInterval(timer);reject(new Error('Autoplay fixture did not become ready'));}
      },25);
    })`);
    assert.equal(row.before.active, false, 'The document must begin without user activation');
    assert.equal(row.before.paused, name === 'paused', 'The fixture must have the expected native playback state');
    assert.ok(!report.audioNodes.slice(nodeStart).includes('MediaElementAudioSource'),
      'Before activation the extension must leave native media outside the suspended graph');
    assert.deepEqual(report.autoplayWarnings, [], 'Muted autoplay must not trigger a blocked Web Audio resume');

    await page.getByRole('button', { name: 'Play sound' }).click();
    await page.waitForFunction(() => Boolean(window.genuineClick && document.getElementById('universal-volume-eq-panel')?.shadowRoot
      .querySelector('[data-meter="outputIntegrated"]').textContent.includes('LUFS')));
    const sampleRate = await evaluate('window.startAudioCapture()');
    await evaluate(`new Promise(resolve=>setTimeout(resolve,1000))`);
    await evaluate('window.stopAudioCapture()');
    const bytes = Buffer.concat(packets.sort((a, b) => a.sequence - b.sequence).map(packet => packet.bytes));
    const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / Float32Array.BYTES_PER_ELEMENT);
    row.recording = join(artifacts, name + '-output.wav');
    writeFloatWav(row.recording, pcm, sampleRate, 2);
    row.rms = Math.sqrt(pcm.reduce((sum, sample) => sum + sample * sample, 0) / pcm.length);
    assert.ok(pcm.length >= sampleRate && row.rms > .03, 'A real click must start audible equalized playback');
    assert.deepEqual(report.autoplayWarnings, [], 'Starting playback with a click must avoid the reported warning');
  }
  report.pass = true;
} catch (error) {
  report.error = String(error.stack || error);
  process.exitCode = 1;
} finally {
  try { await browser?.close(); }
  finally { await new Promise(resolve => server.close(resolve)); }
  writeFileSync(join(artifacts, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ pass: report.pass, error: report.error, artifacts }));
}

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

// Use the same pinned browser as native extension E2E. Playwright owns the
// process, isolated profile and transport; commands still have a deadline.
export async function openBrowser(artifacts, { autoplayPolicy = 'no-user-gesture-required', trace = true } = {}) {
  let browser, context, session;
  async function close() {
    const active = browser;
    if (!active) return;
    browser = null;
    try {
      if (trace) await context?.tracing.stop({ path: join(artifacts, 'trace.zip') });
    } finally {
      await active.close();
    }
  }
  async function send(method, params = {}) {
    let timer;
    try {
      return await Promise.race([
        session.send(method, params),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CDP timeout: ' + method)), 10000); })
      ]);
    } finally { clearTimeout(timer); }
  }
  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result?.value;
  }
  try {
    browser = await chromium.launch({ channel: 'chromium', chromiumSandbox: true,
      executablePath: process.env.CHROME_PATH, headless: true, timeout: 30000,
      // The synthetic player rapidly replaces sources in a single tab. Native
      // MediaSessionService can reject an overlapping focus request and issue
      // RequestPause. OS focus arbitration is outside this DSP fixture; keep
      // decoding, playback and the WebAudio graph native, including pause errors.
      args: [`--autoplay-policy=${autoplayPolicy}`, '--disable-background-timer-throttling',
        '--disable-features=MediaSessionService'] });
    context = await browser.newContext();
    if (trace) await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const page = await context.newPage();
    session = await context.newCDPSession(page);
    return { page, send, evaluate, close, on: (method, listener) => session.on(method, listener) };
  } catch (error) {
    writeFileSync(join(artifacts, 'browser-error.log'), String(error.stack || error));
    try { await close(); }
    catch (cleanupError) { writeFileSync(join(artifacts, 'browser-cleanup-error.log'), String(cleanupError)); }
    throw error;
  }
}

import { canAttachMedia, installGlobalResumeHandlers, isAudioContextSupported } from './audio-context';
import { DEFAULT_SETTINGS, Settings, TARGET_SELECTOR } from './config';
import { MediaVolumeController } from './controller';
import { errorFailure, warnFailure } from './logger';
import { observeMutations, scanForMedia } from './media-scanner';
import { isLivePage, observePagePolicy, pageIdentity, platformSettingKey } from './page-policy';
import {
  loadSettings,
  normalizeSettings,
  persistSettings,
  subscribeSettings
} from './settings';
import { EMPTY_METER_STATE } from './types';
import { ensurePanel, PanelState, refreshPanel, updatePanelVisibility } from './ui-panel';

if (!isAudioContextSupported()) {
  warnFailure('audio-context-unsupported', '当前浏览器不支持 AudioContext，扩展已停用');
  throw new Error('AudioContext not supported');
}

let settings = { ...DEFAULT_SETTINGS };
let savedSettings = { ...DEFAULT_SETTINGS };
let pendingSettings: Partial<Settings> = {};
let settingsRevision = 0;
let savingSettings = false;
let saveStatus: PanelState['saveStatus'] = 'saved';
let currentPage = '';
let livePage = false;
let liveEnabled: boolean | null = null;
let meterState = { ...EMPTY_METER_STATE };
let activeMedia: HTMLMediaElement | null = null;
const controllers = new Map<HTMLMediaElement, MediaVolumeController>();
const detachedAt = new WeakMap<HTMLMediaElement, number>();
let cleanupTimer: number | null = null;

loadSettings().catch((error) => {
  errorFailure('settings-load', '设置加载失败，使用默认设置', error);
  return { ...DEFAULT_SETTINGS };
}).then((loaded) => {
  savedSettings = loaded;
  start();
  subscribeSettings(applyExternalSettings);
});

function start(): void {
  const scan = () => {
    syncPagePolicy();
    scanForMedia(attachController);
    cleanupControllers();
  };
  const attachFromPlayback = (event: Event) => {
    const media = event.target;
    if (media instanceof HTMLMediaElement && media.isConnected) attachController(media);
  };
  installGlobalResumeHandlers(scan);
  document.addEventListener('play', attachFromPlayback, { capture: true });
  document.addEventListener('volumechange', attachFromPlayback, { capture: true });
  scan();
  observeMutations(scan);
  observePagePolicy(scan);
}

const MAX_ATTACH_RETRIES = 3;
const attachRetries = new WeakMap<HTMLMediaElement, number>();

function attachController(media: HTMLMediaElement): void {
  if (controllers.has(media)) return;
  try {
    if (!settings.enabled || !canAttachMedia(isPlayingAudibly(media))) {
      ensureSettingsPanel();
      updatePanelVisibility(1);
      return;
    }
    const controller = new MediaVolumeController(
      media,
      settings,
      (state) => {
        if (activeMedia === media || (isPlayingAudibly(media) && !isPlayingAudibly(activeMedia))) {
          activeMedia = media;
          meterState = state;
        }
      },
      () => { if (isPlayingAudibly(media)) activeMedia = media; },
      () => {
        if (!media.isConnected) {
          detachedAt.set(media, Date.now());
          cleanupControllers();
        }
      }
    );
    attachRetries.delete(media);
    controllers.set(media, controller);
    ensureSettingsPanel();
    updatePanelVisibility(controllers.size);
  } catch (error) {
    // 站点可能已用 createMediaElementSource 占用该元素（YouTube/Twitch 等），
    // 此时绑定必然失败：在面板上给出提示，并在该元素下一次 play 时重试。
    warnFailure('media-attach-retry', '媒体绑定失败，将在播放时重试', error);
    meterState = { ...EMPTY_METER_STATE, processingStatus: 'attach-failed' };
    ensureSettingsPanel();
    updatePanelVisibility(1);
    scheduleAttachRetry(media);
  }
}

function isPlayingAudibly(media: HTMLMediaElement | null): boolean {
  return !!media && !media.paused && !media.ended && !media.muted && media.volume > 0;
}

function scheduleAttachRetry(media: HTMLMediaElement): void {
  const attempts = attachRetries.get(media) ?? 0;
  if (attempts >= MAX_ATTACH_RETRIES) return;
  attachRetries.set(media, attempts + 1);
  const retry = () => {
    media.removeEventListener('play', retry);
    attachController(media);
  };
  media.addEventListener('play', retry, { once: true });
}

function cleanupControllers(): void {
  if (cleanupTimer !== null) window.clearTimeout(cleanupTimer);
  cleanupTimer = null;
  let nextCleanup = Infinity;
  for (const [media, controller] of controllers) {
    if (media.isConnected) { detachedAt.delete(media); continue; }
    const removedAt = detachedAt.get(media) ?? Date.now();
    detachedAt.set(media, removedAt);
    // Moving a video can pause it before the player resumes it. Keep the same
    // controller/history through that transition and while detached playback
    // remains active. Idle events release stopped media after a bounded grace.
    if (!media.paused && !media.ended) continue;
    const remaining = 1000 - (Date.now() - removedAt);
    if (remaining > 0) { nextCleanup = Math.min(nextCleanup, remaining); continue; }
    controller.destroy();
    controllers.delete(media);
    if (activeMedia === media) {
      activeMedia = null;
      meterState = { ...EMPTY_METER_STATE };
    }
  }
  if (Number.isFinite(nextCleanup)) cleanupTimer = window.setTimeout(cleanupControllers, nextCleanup);
  updatePanelVisibility(controllers.size || (document.querySelector(TARGET_SELECTOR) ? 1 : 0));
}

function updateSettings(next: Settings): Settings {
  const enabledChanged = next.enabled !== settings.enabled;
  syncPagePolicy();
  const normalized = normalizeSettings(next);
  if (livePage && enabledChanged) liveEnabled = normalized.enabled;
  const patch = Object.fromEntries(
    (Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>)
      .filter(key => key !== 'enabled' && normalized[key] !== settings[key])
      .map(key => [key, normalized[key]])
  );
  Object.assign(pendingSettings, patch);
  // The page switch follows this platform; live opt-in stays local to the programme.
  if (!livePage && enabledChanged) {
    pendingSettings[platformSettingKey()] = normalized.enabled;
  }
  settingsRevision++;
  applySettings(effectiveSettings());
  void flushPendingSettings();
  return settings;
}

async function flushPendingSettings(): Promise<void> {
  if (savingSettings || !Object.keys(pendingSettings).length) return;
  const patch = { ...pendingSettings };
  const revision = settingsRevision;
  savingSettings = true;
  saveStatus = 'saving';
  refreshPanel(settings, panelState());
  try {
    await persistSettings(patch);
    savedSettings = normalizeSettings({ ...savedSettings, ...patch });
    // Acknowledging an older write must not discard a newer user action.
    for (const key of Object.keys(patch) as Array<keyof Settings>) {
      if (pendingSettings[key] === patch[key]) delete pendingSettings[key];
    }
    saveStatus = 'saved';
  } catch (error) {
    saveStatus = 'error';
    errorFailure('settings-save', '设置保存失败', error);
  } finally {
    savingSettings = false;
    applySettings(effectiveSettings());
    // Retry only for a new user action; a failed write alone never loops.
    if (settingsRevision !== revision) void flushPendingSettings();
  }
}

function applyExternalSettings(next: Settings): void {
  const normalized = normalizeSettings(next);
  if (sameSettings(savedSettings, normalized)) return;
  savedSettings = normalized;
  syncPagePolicy();
  applySettings(effectiveSettings());
}

function effectiveSettings(): Settings {
  const desired = { ...savedSettings, ...pendingSettings };
  return {
    ...desired,
    enabled: desired.enabled && desired[platformSettingKey()]
      && (!livePage || (liveEnabled ?? false))
  };
}

function panelState(): PanelState {
  const desired = { ...savedSettings, ...pendingSettings };
  return {
    disabledReason: !desired.enabled ? '请先在扩展设置中开启总开关'
      : livePage && !desired[platformSettingKey()] ? '请先在扩展设置中启用此平台' : '',
    saveStatus,
    retrySave: () => { void flushPendingSettings(); }
  };
}

function ensureSettingsPanel(): void {
  ensurePanel(settings, updateSettings, () => meterState, panelState());
}

function syncPagePolicy(): void {
  const identity = pageIdentity();
  const live = isLivePage();
  if (identity === currentPage && live === livePage) return;
  currentPage = identity;
  livePage = live;
  liveEnabled = null;
  applySettings(effectiveSettings());
}

function applySettings(next: Settings): void {
  settings = next;
  controllers.forEach((controller) => controller.updateSettings(settings));
  if (!settings.enabled) meterState = { ...EMPTY_METER_STATE };
  refreshPanel(settings, panelState());
  if (settings.enabled) scanForMedia(attachController);
}

function sameSettings(left: Settings, right: Settings): boolean {
  return (Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>)
    .every((key) => left[key] === right[key]);
}

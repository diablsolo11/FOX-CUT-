interface CapacitorFilesystemPlugin {
  requestPermissions?: () => Promise<{ publicStorage?: string }>;
  writeFile?: (options: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }) => Promise<{ uri: string }>;
  appendFile?: (options: {
    path: string;
    data: string;
    directory: string;
  }) => Promise<void>;
}

interface CapacitorSharePlugin {
  share?: (options: {
    title?: string;
    text?: string;
    url?: string;
    dialogTitle?: string;
  }) => Promise<void>;
}

interface CapacitorAppPlugin {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (info: { canGoBack?: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
  exitApp?: () => Promise<void> | void;
}

interface CapacitorHapticsPlugin {
  impact?: (options?: { style?: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
  selectionChanged?: () => Promise<void> | void;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
    App?: CapacitorAppPlugin;
    Haptics?: CapacitorHapticsPlugin;
  };
}

interface AndroidKeepAwakeBridge {
  setKeepScreenOn?: (keepOn: boolean) => void;
}

interface AndroidMediaSaverBridge {
  beginSave?: (fileName: string, mimeType: string) => string;
  beginSaveWithDuration?: (fileName: string, mimeType: string, durationMs: number) => string;
  writeChunk?: (sessionId: string, base64Chunk: string) => boolean;
  finishSave?: (sessionId: string) => string;
  abortSave?: (sessionId: string) => void;
  saveExportManifest?: (manifestJson: string) => boolean;
  getExportCapabilities?: () => string;
  checkExportStorage?: (estimatedBytes: number) => string;
  getLastSaveError?: () => string;
}

export interface ExportDeviceCapabilities {
  tier: 'low' | 'mid' | 'high';
  totalRamMb: number;
  availRamMb: number;
  lowMemory: boolean;
  freeStorageMb: number;
  hasEnoughStorage: boolean;
  encoderName: string;
  isHardwareEncoder: boolean;
  maxSupportedWidth: number;
  maxSupportedHeight: number;
  widthAlignment: number;
  heightAlignment: number;
  recommendedResolution: '720p' | '1080p';
  maxResolution: '720p' | '1080p' | '2k';
  recommendedFps: 30 | 60;
  maxFps: 30 | 60;
  supports60Fps: boolean;
  recommendedBitrate: number;
  maxOverlayCacheCount: number;
  source: 'android-native' | 'web-heuristic';
}

export interface ExportStorageCheck {
  ok: boolean;
  freeStorageMb: number;
  requiredMb: number;
  message: string;
}

interface AndroidAppControlBridge {
  exitApp?: () => void;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

let activeWakeLock: WakeLockSentinelLike | null = null;
let wakeLockDesired = false;
let mediaPermissionRequestedOnce = false;

function getCapacitor(): CapacitorGlobal | undefined {
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

function getAndroidKeepAwake(): AndroidKeepAwakeBridge | undefined {
  return (window as unknown as { AndroidKeepAwake?: AndroidKeepAwakeBridge }).AndroidKeepAwake;
}

function getAndroidMediaSaver(): AndroidMediaSaverBridge | undefined {
  return (window as unknown as { AndroidMediaSaver?: AndroidMediaSaverBridge }).AndroidMediaSaver;
}

function getAndroidAppControl(): AndroidAppControlBridge | undefined {
  return (window as unknown as { AndroidAppControl?: AndroidAppControlBridge }).AndroidAppControl;
}

export function isNativeAndroidApp(): boolean {
  try {
    return Boolean(getCapacitor()?.isNativePlatform?.());
  } catch {
    return false;
  }
}

let lastHapticMs = 0;

/**
 * Triggers a subtle haptic pulse via Capacitor Haptics when available,
 * falling back gracefully to navigator.vibrate on supported browsers.
 */
export function triggerHaptic(style: 'light' | 'medium' = 'light'): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastHapticMs < 55) return;
  lastHapticMs = now;

  try {
    const haptics = getCapacitor()?.Plugins?.Haptics;
    if (haptics?.impact) {
      void haptics.impact({ style: style === 'medium' ? 'MEDIUM' : 'LIGHT' });
      return;
    }
  } catch {
    // Graceful no-op when Capacitor Haptics plugin is unavailable
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(style === 'medium' ? 12 : 6);
    }
  } catch {
    // Ignore vibration denial/unsupported WebView
  }
}

/**
 * Optionally hands structured MediaMuxer export config (clip speeds, fades, and
 * transparent PNG text overlays) to the native Android bridge when supported.
 */
export function saveNativeExportManifest(manifestJson: string): boolean {
  try {
    const mediaSaver = getAndroidMediaSaver();
    if (mediaSaver?.saveExportManifest) {
      return Boolean(mediaSaver.saveExportManifest(manifestJson));
    }
  } catch {
    // Optional additive method may not exist on older APK builds
  }
  return false;
}

/**
 * Profiles Android device RAM, hardware H.264 encoder capabilities (MediaCodecList + VideoCapabilities),
 * and free storage (StatFs) via MediaSaverBridge, falling back to safe web heuristics in browsers.
 */
export function getNativeExportCapabilities(): ExportDeviceCapabilities {
  try {
    const mediaSaver = getAndroidMediaSaver();
    if (mediaSaver?.getExportCapabilities) {
      const raw = mediaSaver.getExportCapabilities();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ExportDeviceCapabilities>;
        const tier: 'low' | 'mid' | 'high' =
          parsed.tier === 'high' || parsed.tier === 'low' || parsed.tier === 'mid'
            ? parsed.tier
            : 'mid';
        const supports60 = Boolean(parsed.supports60Fps) && tier === 'high';
        return {
          tier,
          totalRamMb: Number(parsed.totalRamMb) || 4096,
          availRamMb: Number(parsed.availRamMb) || 1024,
          lowMemory: Boolean(parsed.lowMemory),
          freeStorageMb: Number(parsed.freeStorageMb) || 0,
          hasEnoughStorage: parsed.hasEnoughStorage !== false,
          encoderName: String(parsed.encoderName || ''),
          isHardwareEncoder: Boolean(parsed.isHardwareEncoder),
          maxSupportedWidth: Number(parsed.maxSupportedWidth) || 1920,
          maxSupportedHeight: Number(parsed.maxSupportedHeight) || 1920,
          widthAlignment: Math.max(2, Math.min(16, Number(parsed.widthAlignment) || 2)),
          heightAlignment: Math.max(2, Math.min(16, Number(parsed.heightAlignment) || 2)),
          recommendedResolution: tier === 'high' && parsed.recommendedResolution === '1080p' ? '1080p' : '720p',
          maxResolution: tier === 'high' ? '1080p' : '720p',
          recommendedFps: 30,
          maxFps: supports60 ? 60 : 30,
          supports60Fps: supports60,
          recommendedBitrate:
            Number(parsed.recommendedBitrate) || (tier === 'high' ? 8_500_000 : 4_500_000),
          maxOverlayCacheCount:
            Number(parsed.maxOverlayCacheCount) || (tier === 'high' ? 48 : tier === 'mid' ? 24 : 16),
          source: 'android-native',
        };
      }
    }
  } catch {
    // Older APK or browser environment — use clean heuristic below
  }

  const native = isNativeAndroidApp();
  const deviceMemGb =
    typeof navigator !== 'undefined' && typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
      ? Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory)
      : native
      ? 4
      : 8;
  const totalRamMb = Math.round(deviceMemGb * 1024);
  const tier: 'low' | 'mid' | 'high' = native
    ? deviceMemGb >= 6
      ? 'high'
      : deviceMemGb >= 4
      ? 'mid'
      : 'low'
    : 'high';

  return {
    tier,
    totalRamMb,
    availRamMb: Math.round(totalRamMb * 0.35),
    lowMemory: deviceMemGb <= 2,
    freeStorageMb: 2048,
    hasEnoughStorage: true,
    encoderName: '',
    isHardwareEncoder: !native,
    maxSupportedWidth: native ? (tier === 'high' ? 1920 : 1280) : 2560,
    maxSupportedHeight: native ? (tier === 'high' ? 1920 : 1280) : 2560,
    widthAlignment: 2,
    heightAlignment: 2,
    recommendedResolution: tier === 'high' ? '1080p' : '720p',
    maxResolution: native ? (tier === 'high' ? '1080p' : '720p') : '2k',
    recommendedFps: 30,
    maxFps: tier === 'high' ? 60 : 30,
    supports60Fps: tier === 'high',
    recommendedBitrate: tier === 'high' ? 8_500_000 : 4_500_000,
    maxOverlayCacheCount: tier === 'high' ? 48 : tier === 'mid' ? 24 : 16,
    source: 'web-heuristic',
  };
}

/**
 * Preflights free storage before starting an export (uses Android StatFs natively,
 * or StorageManager.estimate() on supported browsers).
 */
export async function checkNativeExportStorage(estimatedBytes: number): Promise<ExportStorageCheck> {
  const safeEst = Math.max(0, Math.round(estimatedBytes));
  try {
    const mediaSaver = getAndroidMediaSaver();
    if (mediaSaver?.checkExportStorage) {
      const raw = mediaSaver.checkExportStorage(safeEst);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ExportStorageCheck>;
        return {
          ok: parsed.ok !== false,
          freeStorageMb: Number(parsed.freeStorageMb) || 0,
          requiredMb: Number(parsed.requiredMb) || 0,
          message: String(parsed.message || ''),
        };
      }
    }
  } catch {
    // Fall through to browser storage estimate
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        const avail = Math.max(0, est.quota - est.usage);
        const required = Math.max(64 * 1024 * 1024, safeEst * 2);
        const freeMb = Math.floor(avail / (1024 * 1024));
        const reqMb = Math.ceil(required / (1024 * 1024));
        if (avail < required) {
          return {
            ok: false,
            freeStorageMb: freeMb,
            requiredMb: reqMb,
            message: `Not enough free storage (${freeMb} MB free, need at least ${reqMb} MB).`,
          };
        }
        return { ok: true, freeStorageMb: freeMb, requiredMb: reqMb, message: '' };
      }
    }
  } catch {
    // Storage estimate unavailable
  }

  return { ok: true, freeStorageMb: 0, requiredMb: 0, message: '' };
}

export async function requestPhoneMediaPermissions(force = false): Promise<boolean> {
  if (mediaPermissionRequestedOnce && !force) return true;
  mediaPermissionRequestedOnce = true;
  try {
    const fsPlugin = getCapacitor()?.Plugins?.Filesystem;
    if (fsPlugin?.requestPermissions) {
      const res = await fsPlugin.requestPermissions();
      return res?.publicStorage !== 'denied';
    }
  } catch {
    // Web browser or permission already handled by OS gallery picker
  }
  return true;
}

let exitingApp = false;

/**
 * Exits the native Android APK cleanly when the user confirms exit on the Home screen.
 */
export function exitNativeApp(): void {
  exitingApp = true;
  void setScreenKeepAwake(false);
  try {
    const appCtrl = getAndroidAppControl();
    if (appCtrl?.exitApp) {
      appCtrl.exitApp();
      return;
    }
    const appPlugin = getCapacitor()?.Plugins?.App;
    if (appPlugin?.exitApp) {
      void appPlugin.exitApp();
      return;
    }
    const navApp = (navigator as unknown as { app?: { exitApp?: () => void } }).app;
    if (navApp?.exitApp) {
      navApp.exitApp();
      return;
    }
    if (window.history.length > 1) {
      window.history.go(-window.history.length);
    }
    window.close();
  } catch {
    // ignore in regular browser tabs
  }
}

/**
 * Registers a unified Android hardware back button + WebView history back listener
 * so pressing Back navigates step-by-step instead of closing the app abruptly.
 */
export function registerBackNavigationListener(onBack: () => void): () => void {
  const cleanups: Array<() => void> = [];
  let lastHandledMs = 0;

  const invokeOnce = () => {
    if (exitingApp) return;
    const now = performance.now();
    if (now - lastHandledMs < 180) return;
    lastHandledMs = now;
    onBack();
  };

  // 0. Native MainActivity OnBackPressedCallback bridge (100% reliable on Android 7–15 + gestures!)
  const win = window as unknown as { __foxcutNativeBack?: () => void };
  win.__foxcutNativeBack = invokeOnce;
  cleanups.push(() => {
    if (win.__foxcutNativeBack === invokeOnce) {
      delete win.__foxcutNativeBack;
    }
  });

  // 1. Native Capacitor App plugin backButton event (Android APK when available)
  try {
    const appPlugin = getCapacitor()?.Plugins?.App;
    if (appPlugin?.addListener) {
      const handleMaybePromise = appPlugin.addListener('backButton', () => {
        invokeOnce();
      });
      if (handleMaybePromise && typeof (handleMaybePromise as Promise<{ remove: () => Promise<void> }>).then === 'function') {
        void (handleMaybePromise as Promise<{ remove: () => Promise<void> }>).then((handle) => {
          cleanups.push(() => {
            void handle.remove();
          });
        });
      } else if (handleMaybePromise && typeof (handleMaybePromise as { remove?: () => void }).remove === 'function') {
        cleanups.push(() => (handleMaybePromise as { remove: () => void }).remove());
      }
    }
  } catch {
    // ignore
  }

  // 2. Fallback WebView/Cordova backbutton event
  const onCordovaBack = (ev: Event) => {
    if (exitingApp) return;
    ev.preventDefault();
    invokeOnce();
  };
  document.addEventListener('backbutton', onCordovaBack, false);
  cleanups.push(() => document.removeEventListener('backbutton', onCordovaBack, false));

  // 3. Browser / Android WebView history popstate guard (keeps double sentinel states so rapid double-back never exits)
  try {
    if (!window.history.state || !window.history.state.__foxcutGuard) {
      window.history.pushState({ __foxcutGuard: 1 }, '');
      window.history.pushState({ __foxcutGuard: 2 }, '');
    }
  } catch {
    // ignore
  }
  const onPopState = () => {
    if (exitingApp) return;
    try {
      window.history.pushState({ __foxcutGuard: 2 }, '');
    } catch {
      // ignore
    }
    invokeOnce();
  };
  window.addEventListener('popstate', onPopState);
  cleanups.push(() => window.removeEventListener('popstate', onPopState));

  return () => {
    cleanups.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  };
}

export async function requestMicrophonePermission(): Promise<boolean> {
  try {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((tr) => tr.stop());
      return true;
    }
  } catch {
    return false;
  }
  return true;
}

async function acquireWebWakeLock(): Promise<boolean> {
  try {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (nav.wakeLock?.request) {
      activeWakeLock = await nav.wakeLock.request('screen');
      return true;
    }
  } catch {
    // Wake Lock not supported or blocked
  }
  return false;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeLockDesired) {
      void acquireWebWakeLock();
    }
  });
}

/**
 * Keeps the phone screen awake during long video rendering/export.
 * Uses native Android WindowManager FLAG_KEEP_SCREEN_ON inside the APK
 * AND the standard Screen Wake Lock API in mobile/desktop browsers.
 */
export async function setScreenKeepAwake(keepOn: boolean): Promise<boolean> {
  wakeLockDesired = keepOn;
  let engaged = false;

  // 1. Native Android APK bridge (FLAG_KEEP_SCREEN_ON)
  try {
    const androidBridge = getAndroidKeepAwake();
    if (androidBridge?.setKeepScreenOn) {
      androidBridge.setKeepScreenOn(keepOn);
      engaged = keepOn;
    }
  } catch {
    // ignore
  }

  // 2. Web Screen Wake Lock API
  if (keepOn) {
    const webOk = await acquireWebWakeLock();
    engaged = engaged || webOk;
  } else if (activeWakeLock) {
    try {
      await activeWakeLock.release();
    } catch {
      // ignore
    }
    activeWakeLock = null;
  }

  return engaged;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode video'));
    reader.readAsDataURL(blob);
  });
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export interface SaveVideoResult {
  method: 'android-gallery' | 'native-android' | 'web-share' | 'browser-download';
  savedPath?: string;
}

/**
 * Streams an exported video Blob directly to the phone Gallery (Movies/FoxCut) in 768 KB chunks
 * so Android WebView NEVER freezes or runs out of memory even on large HD videos!
 */
export async function saveVideoToPhone(
  blob: Blob,
  fileName: string,
  ext: 'webm' | 'mp4',
  onSaveProgress?: (pct: number) => void,
  durationMs = 0
): Promise<SaveVideoResult> {
  const cleanName = (fileName.trim() || 'redfox-video').replace(/[<>:"/\\|?*]+/g, '_');
  const fullFileName = `${cleanName}.${ext}`;
  const mimeType = ext === 'mp4' ? 'video/mp4' : 'video/webm';
  const safeDurationMs = Math.max(0, Math.round(durationMs));
  const CHUNK_SIZE = 768 * 1024; // 768 KB chunks (divisible by 3 for clean Base64)

  // 1. Native Android MediaStore Gallery Saver (lossless MediaMuxer remux + exact DURATION -> Movies/FoxCut!)
  const mediaSaver = getAndroidMediaSaver();
  if ((mediaSaver?.beginSaveWithDuration || mediaSaver?.beginSave) && mediaSaver?.writeChunk && mediaSaver?.finishSave) {
    let sessionId = '';
    try {
      await requestPhoneMediaPermissions();
      sessionId = mediaSaver.beginSaveWithDuration
        ? mediaSaver.beginSaveWithDuration(fullFileName, mimeType, safeDurationMs)
        : mediaSaver.beginSave!(fullFileName, mimeType);
      if (sessionId) {
        const total = Math.max(1, blob.size);
        let offset = 0;
        while (offset < blob.size) {
          const slice = blob.slice(offset, Math.min(blob.size, offset + CHUNK_SIZE));
          const b64 = await blobToBase64(slice);
          const ok = mediaSaver.writeChunk(sessionId, b64);
          if (!ok) {
            throw new Error('ANDROID_CHUNK_WRITE_FAILED');
          }
          offset += slice.size;
          onSaveProgress?.(Math.min(92, Math.round((offset / total) * 92)));
          await yieldToMainThread();
        }
        onSaveProgress?.(95);
        await yieldToMainThread();
        const savedPath = mediaSaver.finishSave(sessionId);
        onSaveProgress?.(100);
        if (savedPath) {
          return {
            method: 'android-gallery',
            savedPath,
          };
        }
      }
      const nativeErr = mediaSaver.getLastSaveError?.() || '';
      if (nativeErr.startsWith('LOW_STORAGE:')) {
        throw new Error(nativeErr.replace(/^LOW_STORAGE:\s*/, ''));
      }
    } catch (err) {
      if (sessionId) {
        try {
          mediaSaver.abortSave?.(sessionId);
        } catch {
          // ignore
        }
      }
      if (err instanceof Error && /not enough free/i.test(err.message)) {
        throw err;
      }
      // Fall through cleanly to Capacitor Filesystem
    }
  }

  // 2. Capacitor Filesystem chunked fallback (Documents/FoxCut) — streams chunks instead of one giant string!
  const cap = getCapacitor();
  const fsPlugin = cap?.Plugins?.Filesystem;
  const sharePlugin = cap?.Plugins?.Share;

  if (cap?.isNativePlatform?.() && fsPlugin?.writeFile) {
    try {
      await requestPhoneMediaPermissions();
      const relativePath = `FoxCut/${fullFileName}`;
      const total = Math.max(1, blob.size);
      let writtenUri = '';

      if (fsPlugin.appendFile && blob.size > CHUNK_SIZE) {
        let offset = 0;
        let chunkIdx = 0;
        while (offset < blob.size) {
          const slice = blob.slice(offset, Math.min(blob.size, offset + CHUNK_SIZE));
          const b64 = await blobToBase64(slice);
          if (chunkIdx === 0) {
            const first = await fsPlugin.writeFile({
              path: relativePath,
              data: b64,
              directory: 'DOCUMENTS',
              recursive: true,
            });
            writtenUri = first?.uri || '';
          } else {
            await fsPlugin.appendFile({
              path: relativePath,
              data: b64,
              directory: 'DOCUMENTS',
            });
          }
          offset += slice.size;
          chunkIdx += 1;
          onSaveProgress?.(Math.min(99, Math.round((offset / total) * 100)));
          await yieldToMainThread();
        }
      } else {
        const base64Data = await blobToBase64(blob);
        const written = await fsPlugin.writeFile({
          path: relativePath,
          data: base64Data,
          directory: 'DOCUMENTS',
          recursive: true,
        });
        writtenUri = written?.uri || '';
      }

      onSaveProgress?.(100);
      if (sharePlugin?.share && writtenUri) {
        try {
          await sharePlugin.share({
            title: cleanName,
            text: 'FoxCut · RED FOX',
            url: writtenUri,
            dialogTitle: fullFileName,
          });
        } catch {
          // User dismissed share sheet; file is already saved
        }
      }

      return {
        method: 'native-android',
        savedPath: `Documents/${relativePath}`,
      };
    } catch {
      // Fall through to Web Share or browser download
    }
  }

  // 3. Mobile Browser Web Share API (allows saving directly to Gallery/Files/Apps)
  try {
    const file = new File([blob], fullFileName, { type: mimeType });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: cleanName,
        files: [file],
      });
      onSaveProgress?.(100);
      return { method: 'web-share' };
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      onSaveProgress?.(100);
      return { method: 'web-share' };
    }
  }

  // 4. Standard direct download fallback
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fullFileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  onSaveProgress?.(100);

  return { method: 'browser-download' };
}

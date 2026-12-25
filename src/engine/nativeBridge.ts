interface CapacitorFilesystemPlugin {
  requestPermissions?: () => Promise<{ publicStorage?: string }>;
  writeFile?: (options: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }) => Promise<{ uri: string }>;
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

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
    App?: CapacitorAppPlugin;
  };
}

interface AndroidKeepAwakeBridge {
  setKeepScreenOn?: (keepOn: boolean) => void;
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

export function isNativeAndroidApp(): boolean {
  try {
    return Boolean(getCapacitor()?.isNativePlatform?.());
  } catch {
    return false;
  }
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
    // Unwind sentinel history guard so Android BridgeActivity finishes the activity cleanly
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

export interface SaveVideoResult {
  method: 'native-android' | 'web-share' | 'browser-download';
  savedPath?: string;
}

export async function saveVideoToPhone(
  blob: Blob,
  fileName: string,
  ext: 'webm' | 'mp4'
): Promise<SaveVideoResult> {
  const cleanName = (fileName.trim() || 'redfox-video').replace(/[<>:"/\\|?*]+/g, '_');
  const fullFileName = `${cleanName}.${ext}`;
  const mimeType = ext === 'mp4' ? 'video/mp4' : 'video/webm';

  // 1. Native Android Capacitor APK: write to Documents/FoxCut + trigger native Android Share/Save
  const cap = getCapacitor();
  const fsPlugin = cap?.Plugins?.Filesystem;
  const sharePlugin = cap?.Plugins?.Share;

  if (cap?.isNativePlatform?.() && fsPlugin?.writeFile) {
    try {
      await requestPhoneMediaPermissions();
      const base64Data = await blobToBase64(blob);
      const relativePath = `FoxCut/${fullFileName}`;
      const written = await fsPlugin.writeFile({
        path: relativePath,
        data: base64Data,
        directory: 'DOCUMENTS',
        recursive: true,
      });

      if (sharePlugin?.share && written?.uri) {
        try {
          await sharePlugin.share({
            title: cleanName,
            text: 'FoxCut · RED FOX',
            url: written.uri,
            dialogTitle: fullFileName,
          });
        } catch {
          // User dismissed share sheet; file is already saved in Documents/FoxCut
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

  // 2. Mobile Browser Web Share API (allows saving directly to Gallery/Files/Apps)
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
      return { method: 'web-share' };
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { method: 'web-share' };
    }
  }

  // 3. Standard direct download fallback
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fullFileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);

  return { method: 'browser-download' };
}

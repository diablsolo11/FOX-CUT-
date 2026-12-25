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

interface AndroidMediaSaverBridge {
  beginSave?: (fileName: string, mimeType: string) => string;
  beginSaveWithDuration?: (fileName: string, mimeType: string, durationMs: number) => string;
  writeChunk?: (sessionId: string, base64Chunk: string) => boolean;
  finishSave?: (sessionId: string) => string;
  abortSave?: (sessionId: string) => void;
}

interface AndroidGalleryBridge {
  hasPermission?: () => boolean;
  requestPermission?: () => void;
  listMedia?: (mediaType: 'video' | 'image', limit: number) => string;
  beginRead?: (uriStr: string) => string;
  readChunk?: (sessionId: string) => string;
  endRead?: (sessionId: string) => void;
}

export interface NativeGalleryItem {
  id: string;
  uri: string;
  name: string;
  mimeType: string;
  durationSec: number;
  size: number;
  thumbnail: string;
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

function getAndroidGallery(): AndroidGalleryBridge | undefined {
  return (window as unknown as { AndroidGallery?: AndroidGalleryBridge }).AndroidGallery;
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
    } catch {
      if (sessionId) {
        try {
          mediaSaver.abortSave?.(sessionId);
        } catch {
          // ignore
        }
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

export function hasNativeGalleryBridge(): boolean {
  const g = getAndroidGallery();
  return Boolean(g?.listMedia && g?.beginRead && g?.readChunk);
}

export function hasNativeGalleryPermission(): boolean {
  try {
    return Boolean(getAndroidGallery()?.hasPermission?.());
  } catch {
    return false;
  }
}

export function requestNativeGalleryPermission(): void {
  try {
    getAndroidGallery()?.requestPermission?.();
  } catch {
    // ignore
  }
}

export function listNativeGalleryMedia(
  mediaType: 'video' | 'image',
  limit = 48
): NativeGalleryItem[] {
  try {
    const raw = getAndroidGallery()?.listMedia?.(mediaType, limit);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as NativeGalleryItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function loadNativeGalleryFile(item: NativeGalleryItem): Promise<File | null> {
  const gallery = getAndroidGallery();
  if (!gallery?.beginRead || !gallery?.readChunk) return null;
  let sessionId = '';
  try {
    sessionId = gallery.beginRead(item.uri);
    if (!sessionId) return null;
    const parts: BlobPart[] = [];
    while (true) {
      const b64 = gallery.readChunk(sessionId);
      if (!b64) break;
      parts.push(base64ToUint8Array(b64) as unknown as BlobPart);
      await yieldToMainThread();
    }
    gallery.endRead?.(sessionId);
    sessionId = '';
    if (parts.length === 0) return null;
    return new File(parts, item.name, { type: item.mimeType || 'application/octet-stream' });
  } catch {
    if (sessionId) {
      try {
        gallery.endRead?.(sessionId);
      } catch {
        // ignore
      }
    }
    return null;
  }
}

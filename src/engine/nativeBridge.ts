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

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
  };
}

function getCapacitor(): CapacitorGlobal | undefined {
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNativeAndroidApp(): boolean {
  try {
    return Boolean(getCapacitor()?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export async function requestPhoneMediaPermissions(): Promise<boolean> {
  try {
    const fsPlugin = getCapacitor()?.Plugins?.Filesystem;
    if (fsPlugin?.requestPermissions) {
      const res = await fsPlugin.requestPermissions();
      return res?.publicStorage !== 'denied';
    }
  } catch {
    // Web browser or permission already handled by OS file picker
  }
  return true;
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

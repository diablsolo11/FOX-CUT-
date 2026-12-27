import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, ShieldAlert, Sparkles, Zap } from 'lucide-react';

interface VersionInfo {
  latest_version_code: number;
  latest_version_name: string;
  web_version?: number;
  web_bundle_url?: string;
  web_bundle_size?: number;
  changelog?: string;
  download_url: string;
  current_version_code?: number;
  local_web_version?: number;
  native_shell_id?: number;
}

interface AndroidAppUpdaterBridge {
  getVersionCode?: () => number;
  getLocalWebVersion?: () => number;
  getNativeShellId?: () => number;
  acknowledgeUpdatePrompt?: () => void;
  getPendingUpdateJson?: () => string;
  canInstallPackages?: () => boolean;
  requestInstallPermission?: () => void;
  downloadAndApplyOtaUpdate?: (zipUrl: string, targetWebVersion: number) => void;
  downloadAndInstallApk?: (url: string) => void;
  fetchText?: (url: string) => string;
}

interface AppUpdaterModalProps {
  readyToShow?: boolean;
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AppUpdaterModal({ readyToShow = true }: AppUpdaterModalProps) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [useOtaMode, setUseOtaMode] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsPermission, setNeedsPermission] = useState(false);
  const dismissedKeyRef = useRef<string>('');

  useEffect(() => {
    const win = window as unknown as {
      onApkDownloadProgress?: (
        pct: number,
        downloaded?: number,
        total?: number,
        done?: boolean
      ) => void;
      onApkDownloadError?: (err: string) => void;
      __foxcutNativeUpdateInfo?: (info: VersionInfo) => void;
      __foxcutPendingNativeUpdate?: VersionInfo;
      AndroidAppUpdater?: AndroidAppUpdaterBridge;
    };

    const applyDetectedUpdate = (data: VersionInfo) => {
      if (!data || typeof data.latest_version_code !== 'number') return;

      const remoteApkVer = data.latest_version_code;
      const remoteWebVer = typeof data.web_version === 'number' ? data.web_version : 0;
      const dismissKey = `${remoteApkVer}:${remoteWebVer}`;
      if (dismissedKeyRef.current === dismissKey) return;

      const updater = win.AndroidAppUpdater;
      let currentApkVer = data.current_version_code ?? 1;
      if (updater?.getVersionCode) {
        try {
          currentApkVer = updater.getVersionCode();
        } catch {
          // keep fallback
        }
      }

      let localWebVer = data.local_web_version ?? 0;
      if (updater?.getLocalWebVersion) {
        try {
          localWebVer = updater.getLocalWebVersion();
        } catch {
          // keep fallback
        }
      }

      // Path 1: Full APK Update when remote.latest_version_code > currentVersionCode
      const isApkUpdate =
        remoteApkVer > currentApkVer && Boolean(data.download_url);

      // Path 2: Lightweight Web OTA Update when APK matches and remote.web_version > localWebVersion
      const isOtaUpdate =
        !isApkUpdate &&
        remoteApkVer === currentApkVer &&
        remoteWebVer > localWebVer &&
        Boolean(data.web_bundle_url && updater?.downloadAndApplyOtaUpdate);

      if (!isApkUpdate && !isOtaUpdate) return;

      // Acknowledge to native Android so the fallback AlertDialog stays hidden
      try {
        updater?.acknowledgeUpdatePrompt?.();
      } catch {
        // ignore
      }

      setUseOtaMode(isOtaUpdate);
      setVersionInfo(data);
      setUpdateAvailable(true);
    };

    win.onApkDownloadProgress = (pct, downloaded = 0, total = 0, done = false) => {
      setProgress(Math.max(0, Math.min(100, Math.round(pct))));
      setDownloadedBytes(downloaded);
      setTotalBytes(total);
      if (done) {
        setDownloading(false);
      }
    };

    win.onApkDownloadError = (err) => {
      setDownloading(false);
      setErrorMsg(
        err || 'فشل تحميل التحديث. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.'
      );
    };

    win.__foxcutNativeUpdateInfo = (info: VersionInfo) => {
      applyDetectedUpdate(info);
    };

    // 1. Immediately check if native MainActivity already pushed an update before React mounted
    if (win.__foxcutPendingNativeUpdate) {
      applyDetectedUpdate(win.__foxcutPendingNativeUpdate);
    } else if (win.AndroidAppUpdater?.getPendingUpdateJson) {
      try {
        const raw = win.AndroidAppUpdater.getPendingUpdateJson();
        if (raw && raw.trim().startsWith('{')) {
          applyDetectedUpdate(JSON.parse(raw) as VersionInfo);
        }
      } catch {
        // ignore
      }
    }

    // 2. Also perform resilient JS background check (works in both native WebView & web)
    const parseVersionPayload = (rawObj: unknown): VersionInfo | null => {
      if (!rawObj || typeof rawObj !== 'object') return null;
      const obj = rawObj as Record<string, unknown>;
      if (typeof obj.latest_version_code === 'number') {
        return obj as unknown as VersionInfo;
      }
      // Handle GitHub Contents API JSON wrapper ({ content: "<base64>", encoding: "base64" })
      if (typeof obj.content === 'string' && obj.encoding === 'base64') {
        try {
          const decoded = atob(obj.content.replace(/\s+/g, ''));
          const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
          const text = new TextDecoder('utf-8').decode(bytes);
          const inner = JSON.parse(text) as VersionInfo;
          if (inner && typeof inner.latest_version_code === 'number') {
            return inner;
          }
        } catch {
          return null;
        }
      }
      return null;
    };

    const checkForUpdates = async () => {
      try {
        const updater = win.AndroidAppUpdater;
        const githubRepo =
          (import.meta.env.VITE_GITHUB_REPO as string | undefined)?.trim() ||
          'diablsolo11/FOX-CUT-';
        const branch =
          (import.meta.env.VITE_GITHUB_BRANCH as string | undefined)?.trim() || 'main';
        const ts = Date.now();
        // Check GitHub Contents API first (zero 5-minute Fastly CDN cache lag), then raw.githubusercontent.com fallback
        const urlsToTry: string[] = [
          `https://api.github.com/repos/${githubRepo}/contents/version.json?ref=${branch}&t=${ts}`,
          `https://raw.githubusercontent.com/${githubRepo}/${branch}/version.json?t=${ts}`,
        ];
        if (branch !== 'main') {
          urlsToTry.push(
            `https://api.github.com/repos/${githubRepo}/contents/version.json?ref=main&t=${ts}`,
            `https://raw.githubusercontent.com/${githubRepo}/main/version.json?t=${ts}`
          );
        }

        let data: VersionInfo | null = null;
        for (const url of urlsToTry) {
          if (updater?.fetchText) {
            try {
              const raw = updater.fetchText(url);
              if (raw && raw.trim().startsWith('{')) {
                const parsed = parseVersionPayload(JSON.parse(raw));
                if (parsed) {
                  data = parsed;
                  break;
                }
              }
            } catch {
              // fall through to fetch()
            }
          }

          try {
            const res = await fetch(url, { cache: 'no-store' });
            if (res.ok) {
              const parsed = parseVersionPayload(await res.json());
              if (parsed) {
                data = parsed;
                break;
              }
            }
          } catch {
            // try next URL
          }
        }

        if (data) {
          applyDetectedUpdate(data);
        }
      } catch {
        // Offline or network unavailable — stay silent
      }
    };

    const timer1 = window.setTimeout(() => {
      void checkForUpdates();
    }, 900);
    const timer2 = window.setTimeout(() => {
      void checkForUpdates();
    }, 4000);

    const onOnline = () => {
      void checkForUpdates();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates();
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      delete win.onApkDownloadProgress;
      delete win.onApkDownloadError;
      delete win.__foxcutNativeUpdateInfo;
    };
  }, []);

  const handleStartUpdate = () => {
    if (!versionInfo) return;
    setErrorMsg('');

    const updater = (
      window as unknown as { AndroidAppUpdater?: AndroidAppUpdaterBridge }
    ).AndroidAppUpdater;

    // Path 1: Lightweight Web OTA Update (dist-web.zip -> ota_tmp/ -> web_bundle_v<web_version>/)
    if (
      useOtaMode &&
      updater?.downloadAndApplyOtaUpdate &&
      versionInfo.web_bundle_url &&
      typeof versionInfo.web_version === 'number'
    ) {
      setNeedsPermission(false);
      setDownloading(true);
      setProgress(0);
      setDownloadedBytes(0);
      setTotalBytes(versionInfo.web_bundle_size || 0);
      try {
        updater.downloadAndApplyOtaUpdate(
          versionInfo.web_bundle_url,
          versionInfo.web_version
        );
      } catch (err) {
        setDownloading(false);
        setErrorMsg(err instanceof Error ? err.message : 'فشل تحميل التحديث الخفيف');
      }
      return;
    }

    // Path 2: Full Native APK Update
    if (updater?.downloadAndInstallApk && versionInfo.download_url) {
      if (updater.canInstallPackages && !updater.canInstallPackages()) {
        setNeedsPermission(true);
        updater.requestInstallPermission?.();
        return;
      }

      setNeedsPermission(false);
      setDownloading(true);
      setProgress(0);
      setDownloadedBytes(0);
      setTotalBytes(0);
      try {
        updater.downloadAndInstallApk(versionInfo.download_url);
      } catch (err) {
        setDownloading(false);
        setErrorMsg(err instanceof Error ? err.message : 'فشل بدء التحميل');
      }
      return;
    }

    if (versionInfo.download_url) {
      const a = document.createElement('a');
      a.href = versionInfo.download_url;
      a.download = `FoxCut-${versionInfo.latest_version_name}.apk`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  if (!readyToShow || !updateAvailable || !versionInfo) return null;

  const effectiveTotal =
    totalBytes > 0 ? totalBytes : useOtaMode ? versionInfo.web_bundle_size || 0 : 0;
  const remainingBytes =
    effectiveTotal > 0 ? Math.max(0, effectiveTotal - downloadedBytes) : 0;
  const remainingPct = Math.max(0, 100 - progress);
  const displayVersionLabel = useOtaMode && versionInfo.web_version
    ? `${versionInfo.latest_version_name} · #${versionInfo.web_version}`
    : versionInfo.latest_version_name;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
    >
      <div className="bg-[#141319] border border-[#f24957]/45 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden p-6 text-white space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#d92b3a]/20 border border-[#f24957]/40 flex items-center justify-center text-[#f24957] shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-white">
              {useOtaMode
                ? `تحديث خفيف متوفر (${displayVersionLabel})`
                : `تحديث جديد متوفر (${displayVersionLabel})`}
            </h3>
            <p className="text-xs text-neutral-400">
              {useOtaMode
                ? 'تحديث واجهة خفيف وسريع يُطبَّق فوراً بدون إعادة تثبيت التطبيق'
                : 'إصدار APK أحدث من FoxCut جاهز للتحميل والتثبيت مباشرة داخل التطبيق'}
            </p>
          </div>
        </div>

        {useOtaMode && versionInfo.web_bundle_size ? (
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs">
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-bold">
              <Zap className="w-4 h-4 text-emerald-400" />
              <span>حجم التحديث الخفيف فقط</span>
            </span>
            <span className="font-mono-tabular font-extrabold text-emerald-200" dir="ltr">
              {formatSize(versionInfo.web_bundle_size)}
            </span>
          </div>
        ) : null}

        {versionInfo.changelog ? (
          <div className="bg-[#1a1c24] rounded-2xl p-4 border border-white/[0.08] space-y-2">
            <div className="text-xs font-bold text-[#f24957]">ما الجديد في هذا التحديث:</div>
            <p className="text-xs text-neutral-200 leading-relaxed max-h-36 overflow-y-auto whitespace-pre-line">
              {versionInfo.changelog}
            </p>
          </div>
        ) : null}

        {needsPermission && (
          <div className="bg-amber-500/10 border border-amber-500/35 rounded-2xl p-3.5 flex items-start gap-3 text-amber-200 text-xs">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <span className="font-bold block mb-1">مطلوب السماح بتثبيت التحديث</span>
              فعّل خيار &quot;السماح من هذا المصدر&quot; في إعدادات الهاتف ثم عد واضغط على &quot;تحديث الآن&quot; مجدداً.
            </div>
          </div>
        )}

        {downloading && (
          <div className="space-y-3 bg-[#1a1c24] p-4 rounded-2xl border border-[#f24957]/35">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-white">
                {useOtaMode ? 'جارٍ تنزيل وتطبيق التحديث...' : 'جارٍ تحميل التحديث (APK)...'}
              </span>
              <span className="text-[#f24957] text-sm font-black tabular-nums">{progress}%</span>
            </div>

            <div className="w-full bg-neutral-800 h-3 rounded-full overflow-hidden p-0.5">
              <div
                className="bg-gradient-to-r from-[#d92b3a] to-[#ff5b69] h-full rounded-full transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
              <div className="bg-black/30 rounded-xl px-2.5 py-2 border border-white/[0.06]">
                <div className="text-neutral-400">تم تحميله</div>
                <div className="text-white font-bold mt-0.5" dir="ltr">
                  {effectiveTotal > 0
                    ? `${formatSize(downloadedBytes)} / ${formatSize(effectiveTotal)}`
                    : `${progress}%`}
                </div>
              </div>
              <div className="bg-black/30 rounded-xl px-2.5 py-2 border border-white/[0.06]">
                <div className="text-neutral-400">المتبقي</div>
                <div className="text-[#f24957] font-bold mt-0.5" dir="ltr">
                  {effectiveTotal > 0
                    ? `${formatSize(remainingBytes)} (${remainingPct}%)`
                    : `${remainingPct}%`}
                </div>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/35 rounded-2xl p-3.5 flex items-center gap-2 text-red-300 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex gap-3 pt-1">
          {!downloading ? (
            <>
              <button
                type="button"
                onClick={handleStartUpdate}
                className="flex-1 min-h-[48px] bg-[#d92b3a] hover:bg-[#ec3a49] text-white font-extrabold text-xs rounded-2xl transition shadow-lg shadow-[#d92b3a]/30 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{needsPermission ? 'متابعة التحديث الآن' : 'تحديث الآن'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const remoteWebVer =
                    typeof versionInfo.web_version === 'number' ? versionInfo.web_version : 0;
                  dismissedKeyRef.current = `${versionInfo.latest_version_code}:${remoteWebVer}`;
                  setUpdateAvailable(false);
                }}
                className="px-5 min-h-[48px] bg-[#1d202a] hover:bg-[#272b38] border border-white/10 text-neutral-300 font-bold text-xs rounded-2xl transition cursor-pointer"
              >
                لاحقاً
              </button>
            </>
          ) : (
            <div className="w-full text-center py-2 text-xs text-neutral-400 font-medium">
              {useOtaMode
                ? 'سيتم تحديث الواجهة تلقائياً خلال ثوانٍ مع الحفاظ على مشاريعك ومكتبة الصوت...'
                : 'سيتم فتح نافذة تثبيت أندرويد تلقائياً فور اكتمال التحميل...'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

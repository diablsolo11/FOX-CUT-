import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, ShieldAlert, Sparkles } from 'lucide-react';

interface VersionInfo {
  latest_version_code: number;
  latest_version_name: string;
  changelog: string;
  download_url: string;
}

interface AndroidAppUpdaterBridge {
  getVersionCode?: () => number;
  canInstallPackages?: () => boolean;
  requestInstallPermission?: () => void;
  downloadAndInstallApk?: (url: string) => void;
  fetchText?: (url: string) => string;
}

function formatMB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function triggerManualUpdateCheck(): void {
  window.dispatchEvent(new Event('foxcut:check-update'));
}

export function AppUpdaterModal() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsPermission, setNeedsPermission] = useState(false);
  const [manualStatus, setManualStatus] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);

  const checkForUpdates = useCallback(async (isManual = false) => {
    const win = window as unknown as { AndroidAppUpdater?: AndroidAppUpdaterBridge };
    const updater = win.AndroidAppUpdater;

    try {
      const githubRepo =
        (import.meta.env.VITE_GITHUB_REPO as string | undefined)?.trim() ||
        'diablsolo11/FOX-CUT-';
      const branch = (import.meta.env.VITE_GITHUB_BRANCH as string | undefined)?.trim() || 'main';
      const ts = Date.now();
      const urlsToTry: string[] = [
        `https://raw.githubusercontent.com/${githubRepo}/${branch}/version.json?t=${ts}`,
      ];
      if (branch !== 'main') {
        urlsToTry.push(`https://raw.githubusercontent.com/${githubRepo}/main/version.json?t=${ts}`);
      }

      let data: VersionInfo | null = null;
      let saw404 = false;

      for (const url of urlsToTry) {
        // 1. Native Android HttpURLConnection (zero CORS issues inside WebView)
        if (updater?.fetchText) {
          try {
            const raw = updater.fetchText(url);
            if (raw && raw.trim().startsWith('{')) {
              const parsed = JSON.parse(raw) as VersionInfo;
              if (parsed && typeof parsed.latest_version_code === 'number') {
                data = parsed;
                break;
              }
            }
          } catch {
            // fall through to fetch
          }
        }

        // 2. Standard fetch without custom preflight headers
        try {
          const res = await fetch(url);
          if (res.status === 404) {
            saw404 = true;
          } else if (res.ok) {
            const parsed = (await res.json()) as VersionInfo;
            if (parsed && typeof parsed.latest_version_code === 'number') {
              data = parsed;
              break;
            }
          }
        } catch {
          // try next url
        }
      }

      if (!data || !data.download_url) {
        if (isManual) {
          setManualStatus({
            type: 'error',
            text: saw404
              ? 'تعذر الوصول إلى التحديث (404): تأكد أن المستودع على GitHub مضبوط على «عام / Public».'
              : 'تعذر التحقق من التحديثات حالياً. تأكد من اتصالك بالإنترنت أو أن المستودع عام على GitHub.',
          });
        }
        return;
      }

      let currentCode = 1;
      if (updater?.getVersionCode) {
        try {
          currentCode = updater.getVersionCode();
        } catch {
          currentCode = 1;
        }
      }

      if (data.latest_version_code > currentCode) {
        setManualStatus(null);
        setVersionInfo(data);
        setUpdateAvailable(true);
      } else if (isManual) {
        setManualStatus({
          type: 'info',
          text: `أنت تستخدم أحدث إصدار بالفعل (${data.latest_version_name}).`,
        });
      }
    } catch {
      if (isManual) {
        setManualStatus({
          type: 'error',
          text: 'تعذر التحقق من التحديثات. تحقق من اتصالك بالإنترنت.',
        });
      }
    }
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      onApkDownloadProgress?: (
        pct: number,
        downloaded?: number,
        total?: number,
        done?: boolean
      ) => void;
      onApkDownloadError?: (err: string) => void;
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
        err || 'فشل تحميل التحديث. تأكد من اتصالك بالإنترنت وأن المستودع عام (Public) على GitHub.'
      );
    };

    const onManualCheck = () => {
      void checkForUpdates(true);
    };
    window.addEventListener('foxcut:check-update', onManualCheck);

    const timer = window.setTimeout(() => {
      void checkForUpdates(false);
    }, 1500);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('foxcut:check-update', onManualCheck);
      delete win.onApkDownloadProgress;
      delete win.onApkDownloadError;
    };
  }, [checkForUpdates]);

  useEffect(() => {
    if (!manualStatus) return;
    const t = window.setTimeout(() => setManualStatus(null), 5000);
    return () => window.clearTimeout(t);
  }, [manualStatus]);

  const handleStartUpdate = () => {
    if (!versionInfo) return;
    setErrorMsg('');

    const updater = (
      window as unknown as { AndroidAppUpdater?: AndroidAppUpdaterBridge }
    ).AndroidAppUpdater;

    if (updater?.downloadAndInstallApk) {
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
    } else {
      const a = document.createElement('a');
      a.href = versionInfo.download_url;
      a.download = `FoxCut-${versionInfo.latest_version_name}.apk`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  const remainingBytes = totalBytes > 0 ? Math.max(0, totalBytes - downloadedBytes) : 0;
  const remainingPct = Math.max(0, 100 - progress);

  return (
    <>
      {manualStatus && !updateAvailable && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[96] max-w-sm w-[calc(100%-2rem)]">
          <div
            className={`rounded-2xl px-4 py-3 text-xs font-bold shadow-2xl border flex items-center gap-2.5 ${
              manualStatus.type === 'error'
                ? 'bg-[#1c1317] border-rose-500/45 text-rose-200'
                : 'bg-[#131c18] border-emerald-500/45 text-emerald-200'
            }`}
          >
            {manualStatus.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            )}
            <span className="leading-relaxed">{manualStatus.text}</span>
          </div>
        </div>
      )}

      {updateAvailable && versionInfo && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
        >
          <div className="bg-[#141319] border border-[#f24957]/45 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden p-6 text-white space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#d92b3a]/20 border border-[#f24957]/40 flex items-center justify-center text-[#f24957] shrink-0">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-white">
                  تحديث جديد متوفر ({versionInfo.latest_version_name})
                </h3>
                <p className="text-xs text-neutral-400">
                  إصدار أحدث من FoxCut جاهز للتحميل والتثبيت مباشرة داخل التطبيق
                </p>
              </div>
            </div>

            <div className="bg-[#1a1c24] rounded-2xl p-4 border border-white/[0.08] space-y-2">
              <div className="text-xs font-bold text-[#f24957]">ما الجديد في هذا التحديث:</div>
              <p className="text-xs text-neutral-200 leading-relaxed max-h-36 overflow-y-auto whitespace-pre-line">
                {versionInfo.changelog}
              </p>
            </div>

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
                  <span className="text-white">جارٍ تحميل التحديث (APK)...</span>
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
                    <div className="text-white font-bold mt-0.5">
                      {totalBytes > 0
                        ? `${formatMB(downloadedBytes)} / ${formatMB(totalBytes)}`
                        : `${progress}%`}
                    </div>
                  </div>
                  <div className="bg-black/30 rounded-xl px-2.5 py-2 border border-white/[0.06]">
                    <div className="text-neutral-400">المتبقي</div>
                    <div className="text-[#f24957] font-bold mt-0.5">
                      {totalBytes > 0
                        ? `${formatMB(remainingBytes)} (${remainingPct}%)`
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
                    onClick={() => setUpdateAvailable(false)}
                    className="px-5 min-h-[48px] bg-[#1d202a] hover:bg-[#272b38] border border-white/10 text-neutral-300 font-bold text-xs rounded-2xl transition cursor-pointer"
                  >
                    لاحقاً
                  </button>
                </>
              ) : (
                <div className="w-full text-center py-2 text-xs text-neutral-400 font-medium">
                  سيتم فتح نافذة تثبيت أندرويد تلقائياً فور اكتمال التحميل...
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

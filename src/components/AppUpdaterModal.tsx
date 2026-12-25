import React, { useEffect, useState } from 'react';
import { Download, AlertCircle, ShieldAlert, Sparkles } from 'lucide-react';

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
}

export function AppUpdaterModal() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsPermission, setNeedsPermission] = useState(false);

  useEffect(() => {
    // Expose global callbacks for Java Bridge
    (window as unknown as { onApkDownloadProgress?: (pct: number, done: boolean) => void }).onApkDownloadProgress = (pct, done) => {
      setProgress(pct);
      if (done) {
        setDownloading(false);
      }
    };

    (window as unknown as { onApkDownloadError?: (err: string) => void }).onApkDownloadError = (err) => {
      setDownloading(false);
      setErrorMsg(err || 'فشل تحميل أو تثبيت التحديث');
    };

    // Check for updates on startup
    const checkForUpdates = async () => {
      try {
        const res = await fetch('./version.json', { cache: 'no-store' });
        if (!res.ok) return;
        const data: VersionInfo = await res.json();

        let currentCode = 1;
        const updater = (window as unknown as { AndroidAppUpdater?: AndroidAppUpdaterBridge }).AndroidAppUpdater;
        if (updater?.getVersionCode) {
          try {
            currentCode = updater.getVersionCode();
          } catch {
            // ignore
          }
        }

        if (data.latest_version_code > currentCode) {
          setVersionInfo(data);
          setUpdateAvailable(true);
        }
      } catch {
        // network or parse error
      }
    };

    // Check immediately and also after 1.5s
    checkForUpdates();
    const timer = window.setTimeout(checkForUpdates, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const handleStartUpdate = () => {
    if (!versionInfo) return;
    setErrorMsg('');

    const updater = (window as unknown as { AndroidAppUpdater?: AndroidAppUpdaterBridge }).AndroidAppUpdater;
    if (updater) {
      if (updater.canInstallPackages && !updater.canInstallPackages()) {
        setNeedsPermission(true);
        updater.requestInstallPermission?.();
        return;
      }

      setNeedsPermission(false);
      setDownloading(true);
      setProgress(0);
      try {
        updater.downloadAndInstallApk?.(versionInfo.download_url);
      } catch (err) {
        setDownloading(false);
        setErrorMsg(err instanceof Error ? err.message : 'فشل بدء التحميل');
      }
    } else {
      // Web / PWA fallback
      window.open(versionInfo.download_url, '_blank');
    }
  };

  if (!updateAvailable || !versionInfo) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fadeIn">
      <div className="bg-[#141319] border border-red-600/50 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden p-6 text-white space-y-5">
        <div className="flex items-center space-x-3 space-x-reverse">
          <div className="w-12 h-12 rounded-2xl bg-red-600/20 border border-red-500/40 flex items-center justify-center text-red-500 shrink-0">
            <Sparkles className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center space-x-2 space-x-reverse">
              <h3 className="text-base font-extrabold">توفر تحديث جديد ({versionInfo.latest_version_name})</h3>
            </div>
            <p className="text-xs text-neutral-400">إصدار أحدث من تطبيق FoxCut جاهز للتحميل والتثبيت الفوري</p>
          </div>
        </div>

        <div className="bg-neutral-900/90 rounded-2xl p-4 border border-white/[0.08] space-y-2">
          <div className="text-xs font-bold text-red-400">ملاحظات الإصدار (Changelog):</div>
          <p className="text-xs text-neutral-300 leading-relaxed max-h-32 overflow-y-auto">
            {versionInfo.changelog}
          </p>
        </div>

        {needsPermission && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3.5 flex items-start space-x-3 space-x-reverse text-amber-300 text-xs">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block mb-1">إذن تثبيت التطبيقات غير المعروفة مطلوب</span>
              يرجى تفعيل خيار السماح بالتثبيت من هذا المصدر في إعدادات الهاتف، ثم العودة والضغط على إعادة محاولة التثبيت.
            </div>
          </div>
        )}

        {downloading && (
          <div className="space-y-3 bg-neutral-900/60 p-4 rounded-2xl border border-red-600/30">
            <div className="flex justify-between items-center text-xs text-neutral-200 font-bold">
              <span className="flex items-center space-x-2 space-x-reverse">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                <span>جارٍ تحميل التحديث (APK)...</span>
              </span>
              <span className="text-red-400 text-sm font-black">{progress}%</span>
            </div>
            <div className="w-full bg-neutral-800 h-3 rounded-full overflow-hidden p-0.5">
              <div
                className="bg-gradient-to-r from-red-600 to-rose-500 h-full rounded-full transition-all duration-300 shadow-[0_0_15px_rgba(239,68,68,0.7)]"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-neutral-400">
              <span>تم تنزيل {progress}% من الحجم الكلي</span>
              <span>{100 - progress}% متبقي</span>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-3.5 flex items-center space-x-2 space-x-reverse text-red-400 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex space-x-3 space-x-reverse pt-2">
          {!downloading ? (
            <>
              <button
                type="button"
                onClick={handleStartUpdate}
                className="flex-1 min-h-[48px] bg-[#d92b3a] hover:bg-[#ec3a49] text-white font-extrabold text-xs rounded-2xl transition shadow-lg shadow-[#d92b3a]/30 flex items-center justify-center space-x-2 space-x-reverse cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{needsPermission ? 'إعادة محاولة التثبيت' : 'تحديث الآن'}</span>
              </button>
              <button
                type="button"
                onClick={() => setUpdateAvailable(false)}
                className="px-5 min-h-[48px] bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-bold text-xs rounded-2xl transition cursor-pointer"
              >
                لاحقاً
              </button>
            </>
          ) : (
            <div className="w-full text-center py-2 text-xs text-neutral-400 font-medium">
              يرجى الانتظار، سيتم فتح نافذة التثبيت تلقائياً فور اكتمال التحميل...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

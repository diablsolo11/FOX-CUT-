import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Film, FolderOpen, Image as ImageIcon, Loader2, RefreshCw, X } from 'lucide-react';
import { formatShortTime } from '../engine/mediaUtils';
import {
  hasNativeGalleryBridge,
  hasNativeGalleryPermission,
  listNativeGalleryMedia,
  loadNativeGalleryFile,
  NativeGalleryItem,
  requestNativeGalleryPermission,
  requestPhoneMediaPermissions,
} from '../engine/nativeBridge';
import { Language, MediaAsset } from '../types/editor';

interface GalleryPickerModalProps {
  open: boolean;
  lang: Language;
  uploadedAssets: MediaAsset[];
  onClose: () => void;
  onSelectFiles: (files: FileList | File[]) => void;
  onSelectAssets: (assets: MediaAsset[]) => void;
  onStartBlank?: () => void;
}

export function GalleryPickerModal({
  open,
  lang,
  uploadedAssets,
  onClose,
  onSelectFiles,
  onSelectAssets,
  onStartBlank,
}: GalleryPickerModalProps) {
  const [activeTab, setActiveTab] = useState<'video' | 'image'>('video');
  const [nativeVideos, setNativeVideos] = useState<NativeGalleryItem[]>([]);
  const [nativePhotos, setNativePhotos] = useState<NativeGalleryItem[]>([]);
  const [hasBridge, setHasBridge] = useState(false);
  const [hasPerm, setHasPerm] = useState(false);
  const [loadingNative, setLoadingNative] = useState(false);
  const [importingSelected, setImportingSelected] = useState(false);

  const [selectedNativeIds, setSelectedNativeIds] = useState<string[]>([]);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const loadNativeGallery = useCallback(() => {
    const bridgeOk = hasNativeGalleryBridge();
    setHasBridge(bridgeOk);
    if (!bridgeOk) return;

    const permOk = hasNativeGalleryPermission();
    setHasPerm(permOk);
    if (!permOk) return;

    setLoadingNative(true);
    window.setTimeout(() => {
      try {
        const vids = listNativeGalleryMedia('video', 48);
        const imgs = listNativeGalleryMedia('image', 48);
        setNativeVideos(vids);
        setNativePhotos(imgs);
      } finally {
        setLoadingNative(false);
      }
    }, 30);
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelectedNativeIds([]);
    setSelectedAssetIds([]);
    loadNativeGallery();

    const onFocus = () => loadNativeGallery();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [open, loadNativeGallery]);

  if (!open) return null;

  const isAr = lang === 'ar';
  const uploadedForTab = uploadedAssets.filter((a) =>
    activeTab === 'video' ? a.kind === 'video' : a.kind === 'image'
  );
  const nativeForTab = activeTab === 'video' ? nativeVideos : nativePhotos;
  const allNative = [...nativeVideos, ...nativePhotos];
  const totalSelected = selectedNativeIds.length + selectedAssetIds.length;

  const toggleNativeSelect = (id: string) => {
    setSelectedNativeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleAssetSelect = (id: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleOpenSystemPicker = async (type: 'video' | 'image') => {
    await requestPhoneMediaPermissions();
    if (type === 'video') {
      videoInputRef.current?.click();
    } else {
      photoInputRef.current?.click();
    }
  };

  const handleConfirmSelection = async () => {
    if (totalSelected === 0 || importingSelected) return;
    setImportingSelected(true);
    try {
      const pickedAssets = selectedAssetIds
        .map((id) => uploadedAssets.find((a) => a.id === id))
        .filter((a): a is MediaAsset => Boolean(a));

      const pickedNativeItems = selectedNativeIds
        .map((id) => allNative.find((n) => n.id === id))
        .filter((n): n is NativeGalleryItem => Boolean(n));

      if (pickedNativeItems.length > 0) {
        const files: File[] = [];
        for (const item of pickedNativeItems) {
          const f = await loadNativeGalleryFile(item);
          if (f) files.push(f);
        }
        if (files.length > 0) {
          onSelectFiles(files);
          onClose();
          return;
        }
      }

      if (pickedAssets.length > 0) {
        onSelectAssets(pickedAssets);
        onClose();
      }
    } finally {
      setImportingSelected(false);
    }
  };

  const getSelectionNumber = (type: 'native' | 'asset', id: string): number => {
    if (type === 'native') {
      const idx = selectedNativeIds.indexOf(id);
      return idx >= 0 ? idx + 1 : 0;
    }
    const idx = selectedAssetIds.indexOf(id);
    return idx >= 0 ? selectedNativeIds.length + idx + 1 : 0;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[85] bg-[#0b0a0d] text-white flex flex-col overflow-hidden select-none"
    >
      <input
        ref={videoInputRef}
        type="file"
        multiple
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onSelectFiles(e.target.files);
            onClose();
          }
          e.target.value = '';
        }}
      />
      <input
        ref={photoInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onSelectFiles(e.target.files);
            onClose();
          }
          e.target.value = '';
        }}
      />

      {/* Top Gallery Header */}
      <header className="shrink-0 pt-safe bg-[#121015] border-b border-white/[0.08]">
        <div className="h-14 max-w-5xl mx-auto px-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-neutral-200 cursor-pointer"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>

          <h2 className="font-display text-base font-extrabold text-white">
            {isAr ? 'معرض الهاتف' : 'Phone Gallery'}
          </h2>

          {onStartBlank ? (
            <button
              type="button"
              onClick={() => {
                onStartBlank();
                onClose();
              }}
              className="min-h-[36px] px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold text-neutral-300 cursor-pointer"
            >
              {isAr ? 'تخطي' : 'Skip'}
            </button>
          ) : (
            <div className="w-10" />
          )}
        </div>

        {/* Two Dedicated Tabs: Videos | Photos */}
        <div className="max-w-5xl mx-auto px-4 pb-3">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#0b0a0d] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setActiveTab('video')}
              className={`min-h-[46px] rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeTab === 'video'
                  ? 'bg-[#d92b3a] text-white shadow-md shadow-[#d92b3a]/30'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Film className="w-4 h-4" />
              <span>{isAr ? 'الفيديوهات' : 'Videos'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('image')}
              className={`min-h-[46px] rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeTab === 'image'
                  ? 'bg-[#d92b3a] text-white shadow-md shadow-[#d92b3a]/30'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <ImageIcon className="w-4 h-4" />
              <span>{isAr ? 'الصور' : 'Photos'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Gallery Grid Body */}
      <main className="flex-1 overflow-y-auto px-4 py-4">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* Direct System Gallery Button for the Active Tab */}
          <button
            type="button"
            onClick={() => void handleOpenSystemPicker(activeTab)}
            className="w-full min-h-[54px] px-4 rounded-2xl bg-[#191b24] hover:bg-[#222634] border border-[#f24957]/40 text-white text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-transform"
          >
            <FolderOpen className="w-5 h-5 text-[#f24957]" />
            <span>
              {activeTab === 'video'
                ? isAr
                  ? 'اختيار فيديوهات من معرض الهاتف'
                  : 'Browse Phone Videos'
                : isAr
                  ? 'اختيار صور من معرض الهاتف'
                  : 'Browse Phone Photos'}
            </span>
          </button>

          {/* Native Android Permission Prompt (inside APK if MediaStore not yet granted) */}
          {hasBridge && !hasPerm && (
            <div className="rounded-2xl bg-[#151720] border border-white/10 p-4 flex items-center justify-between gap-3">
              <div className="text-xs text-neutral-300 leading-relaxed">
                {isAr
                  ? 'امنح إذن المعرض لعرض جميع فيديوهاتك وصورك مباشرة هنا.'
                  : 'Allow Gallery access to browse all your phone videos and photos right here.'}
              </div>
              <button
                type="button"
                onClick={() => {
                  requestNativeGalleryPermission();
                  window.setTimeout(loadNativeGallery, 1200);
                }}
                className="shrink-0 min-h-[40px] px-3.5 rounded-xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-bold cursor-pointer"
              >
                {isAr ? 'سماح' : 'Allow'}
              </button>
            </div>
          )}

          {/* Native Android Phone Gallery Grid */}
          {hasBridge && hasPerm && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-neutral-300">
                  {activeTab === 'video'
                    ? isAr
                      ? 'فيديوهات الهاتف'
                      : 'Device Videos'
                    : isAr
                      ? 'صور الهاتف'
                      : 'Device Photos'}
                </span>
                <button
                  type="button"
                  onClick={loadNativeGallery}
                  className="text-xs text-neutral-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingNative ? 'animate-spin' : ''}`} />
                  <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                </button>
              </div>

              {loadingNative ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-neutral-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#f24957]" />
                  <span>{isAr ? 'جارٍ تحميل المعرض...' : 'Loading gallery...'}</span>
                </div>
              ) : nativeForTab.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                  {nativeForTab.map((item) => {
                    const orderNum = getSelectionNumber('native', item.id);
                    const selected = orderNum > 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleNativeSelect(item.id)}
                        className={`relative aspect-square rounded-xl overflow-hidden bg-[#14161e] border-2 transition-all cursor-pointer active:scale-95 ${
                          selected ? 'border-[#f24957]' : 'border-transparent'
                        }`}
                      >
                        {item.thumbnail ? (
                          <img
                            src={item.thumbnail}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-neutral-600">
                            {activeTab === 'video' ? (
                              <Film className="w-6 h-6" />
                            ) : (
                              <ImageIcon className="w-6 h-6" />
                            )}
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />
                        {activeTab === 'video' && (
                          <span className="absolute bottom-1.5 end-1.5 text-[10px] font-mono-tabular font-bold text-white bg-black/65 px-1.5 py-0.5 rounded">
                            {formatShortTime(item.durationSec)}
                          </span>
                        )}
                        <span
                          className={`absolute top-1.5 start-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-extrabold border ${
                            selected
                              ? 'bg-[#d92b3a] border-white text-white'
                              : 'bg-black/45 border-white/60 text-transparent'
                          }`}
                        >
                          {selected ? orderNum : <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#151720] border border-white/[0.06] p-6 text-center text-xs text-neutral-400">
                  {activeTab === 'video'
                    ? isAr
                      ? 'اضغط على الزر بالأعلى لاختيار الفيديوهات من معرض هاتفك.'
                      : 'Tap the button above to pick videos from your phone.'
                    : isAr
                      ? 'اضغط على الزر بالأعلى لاختيار الصور من معرض هاتفك.'
                      : 'Tap the button above to pick photos from your phone.'}
                </div>
              )}
            </div>
          )}

          {/* Previously Imported Phone Files for Active Tab */}
          {uploadedForTab.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-neutral-300">
                {activeTab === 'video'
                  ? isAr
                    ? 'فيديوهاتك الأخيرة في FoxCut'
                    : 'Recent Videos in FoxCut'
                  : isAr
                    ? 'صورك الأخيرة في FoxCut'
                    : 'Recent Photos in FoxCut'}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                {uploadedForTab.map((asset) => {
                  const orderNum = getSelectionNumber('asset', asset.id);
                  const selected = orderNum > 0;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => toggleAssetSelect(asset.id)}
                      className={`relative aspect-square rounded-xl overflow-hidden bg-[#14161e] border-2 transition-all cursor-pointer active:scale-95 ${
                        selected ? 'border-[#f24957]' : 'border-white/10'
                      }`}
                    >
                      {asset.thumbnail ? (
                        <img
                          src={asset.thumbnail}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-600">
                          {asset.kind === 'video' ? (
                            <Film className="w-6 h-6" />
                          ) : (
                            <ImageIcon className="w-6 h-6" />
                          )}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none" />
                      {asset.kind === 'video' && (
                        <span className="absolute bottom-1.5 end-1.5 text-[10px] font-mono-tabular font-bold text-white bg-black/65 px-1.5 py-0.5 rounded">
                          {formatShortTime(asset.duration)}
                        </span>
                      )}
                      <span
                        className={`absolute top-1.5 start-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-extrabold border ${
                          selected
                            ? 'bg-[#d92b3a] border-white text-white'
                            : 'bg-black/45 border-white/60 text-transparent'
                        }`}
                      >
                        {selected ? orderNum : <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Bottom Sticky Confirm Bar when items are selected */}
      {totalSelected > 0 && (
        <footer className="shrink-0 pb-safe bg-[#121015] border-t border-white/[0.08] px-4 py-3">
          <div className="max-w-5xl mx-auto">
            <button
              type="button"
              disabled={importingSelected}
              onClick={() => void handleConfirmSelection()}
              className="w-full min-h-[52px] rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#d92b3a]/30 cursor-pointer"
            >
              {importingSelected ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isAr ? 'جارٍ فتح المشروع...' : 'Opening project...'}</span>
                </>
              ) : (
                <span>
                  {isAr
                    ? `إضافة للمشروع (${totalSelected})`
                    : `Add to Project (${totalSelected})`}
                </span>
              )}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}

import { useRef, useState } from 'react';
import { Film, FolderOpen, Image as ImageIcon, ShieldCheck, X } from 'lucide-react';
import { requestPhoneMediaPermissions } from '../engine/nativeBridge';
import { Language } from '../types/editor';

interface GalleryPickerModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onSelectFiles: (files: FileList | File[]) => void;
  onStartBlank?: () => void;
}

export function GalleryPickerModal({
  open,
  lang,
  onClose,
  onSelectFiles,
  onStartBlank,
}: GalleryPickerModalProps) {
  const [activeTab, setActiveTab] = useState<'video' | 'image'>('video');
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const isAr = lang === 'ar';

  const handleOpenSystemPicker = async (type: 'video' | 'image') => {
    await requestPhoneMediaPermissions();
    if (type === 'video') {
      videoInputRef.current?.click();
    } else {
      photoInputRef.current?.click();
    }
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

      {/* Clean, Private Empty Body — Never exposes private phone gallery automatically */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-8">
        <div className="w-full max-w-sm rounded-3xl bg-[#141319] border border-white/[0.08] p-6 text-center space-y-5">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#d92b3a]/15 border border-[#f24957]/35 flex items-center justify-center text-[#f24957]">
            {activeTab === 'video' ? (
              <Film className="w-8 h-8" />
            ) : (
              <ImageIcon className="w-8 h-8" />
            )}
          </div>

          <div className="space-y-1.5">
            <h3 className="text-base font-extrabold text-white">
              {activeTab === 'video'
                ? isAr
                  ? 'اختر فيديوهاتك من المعرض'
                  : 'Pick Videos from Gallery'
                : isAr
                  ? 'اختر صورك من المعرض'
                  : 'Pick Photos from Gallery'}
            </h3>
            <p className="text-xs text-neutral-400 leading-relaxed">
              {activeTab === 'video'
                ? isAr
                  ? 'افتح معرض هاتفك واختر الفيديو الذي تريد تعديله بكل خصوصية.'
                  : 'Open your phone gallery and select only the videos you want to edit.'
                : isAr
                  ? 'افتح معرض هاتفك واختر الصور التي تريد إضافتها لمشروعك بكل خصوصية.'
                  : 'Open your phone gallery and select only the photos you want to add.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleOpenSystemPicker(activeTab)}
            className="w-full min-h-[54px] px-5 rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] active:scale-[0.98] text-white text-sm font-extrabold flex items-center justify-center gap-2.5 shadow-lg shadow-[#d92b3a]/30 transition-transform cursor-pointer"
          >
            <FolderOpen className="w-5 h-5" />
            <span>
              {activeTab === 'video'
                ? isAr
                  ? 'فتح المعرض لاختيار فيديوهات'
                  : 'Open Video Gallery'
                : isAr
                  ? 'فتح المعرض لاختيار صور'
                  : 'Open Photo Gallery'}
            </span>
          </button>

          <div className="inline-flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/80" />
            <span>
              {isAr
                ? 'خصوصية تامة — التطبيق لا يعرض ملفاتك إلا ما تختاره بنفسك'
                : 'Private — the app only accesses files you explicitly choose'}
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}

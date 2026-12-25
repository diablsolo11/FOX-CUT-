import { useEffect, useState } from 'react';
import {
  Clock,
  Film,
  Monitor,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ASPECT_RATIO_OPTIONS } from '../data/presets';
import { formatShortTime, getProjectDuration } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import { AspectRatio, EditorProject, Language, MediaAsset } from '../types/editor';
import { triggerManualUpdateCheck } from './AppUpdaterModal';
import { GalleryPickerModal } from './GalleryPickerModal';
import { RedFoxLogo } from './RedFoxLogo';

interface HomeScreenProps {
  lang: Language;
  projects: EditorProject[];
  uploadedAssets: MediaAsset[];
  showDesktopSwitch: boolean;
  closeGalleryRef?: { current: (() => boolean) | null };
  onToggleLang: () => void;
  onSwitchToDesktop: () => void;
  onCreateNewProject: (aspectRatio: AspectRatio) => void;
  onCreateProjectWithFiles: (files: FileList | File[] | null, aspectRatio: AspectRatio) => void;
  onCreateProjectWithAssets: (assets: MediaAsset[], aspectRatio: AspectRatio) => void;
  onOpenProject: (project: EditorProject) => void;
  onDeleteProject: (id: string) => void;
  onOpenWhatsNew: () => void;
}

export function HomeScreen({
  lang,
  projects,
  uploadedAssets,
  showDesktopSwitch,
  closeGalleryRef,
  onToggleLang,
  onSwitchToDesktop,
  onCreateNewProject,
  onCreateProjectWithFiles,
  onCreateProjectWithAssets,
  onOpenProject,
  onDeleteProject,
  onOpenWhatsNew,
}: HomeScreenProps) {
  const [selectedRatio, setSelectedRatio] = useState<AspectRatio>('9:16');
  const [showGalleryPicker, setShowGalleryPicker] = useState(false);

  useEffect(() => {
    if (!closeGalleryRef) return;
    closeGalleryRef.current = () => {
      if (showGalleryPicker) {
        setShowGalleryPicker(false);
        return true;
      }
      return false;
    };
    return () => {
      closeGalleryRef.current = null;
    };
  }, [closeGalleryRef, showGalleryPicker]);

  return (
    <div className="h-[100dvh] w-full bg-[#0b0a0d] text-white flex flex-col overflow-hidden select-none">
      {/* Top App Bar (compact, safe-area aware) */}
      <header className="shrink-0 pt-safe bg-[#121015]/95 backdrop-blur-md border-b border-white/[0.08]">
        <div className="h-13 max-w-5xl mx-auto px-4 flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2.5 shrink-0">
            <RedFoxLogo className="w-8 h-8 rounded-full" />
            <span className="font-display text-xl font-extrabold tracking-tight text-white">
              Fox<span className="text-[#f24957]">Cut</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={triggerManualUpdateCheck}
              title={lang === 'ar' ? 'فحص التحديثات' : 'Check Updates'}
              className="min-h-[38px] px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-bold text-neutral-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#f24957]" />
              <span>{lang === 'ar' ? 'تحديث' : 'Update'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenWhatsNew}
              className="min-h-[38px] px-2.5 rounded-xl bg-[#d92b3a]/15 hover:bg-[#d92b3a]/25 border border-[#f24957]/35 text-[11px] font-bold text-[#ff8a94] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#f24957]" />
              <span>{t(lang, 'whatsNewBtn')}</span>
            </button>
            {showDesktopSwitch && (
              <button
                type="button"
                onClick={onSwitchToDesktop}
                className="min-h-[38px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Monitor className="w-3.5 h-3.5 text-[#f24957]" />
                <span>{t(lang, 'modeDesktop')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleLang}
              className="min-h-[38px] min-w-[42px] px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono-tabular text-neutral-200 cursor-pointer"
            >
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Home Content */}
      <main className="flex-1 overflow-y-auto px-4 py-5 pb-safe">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Clean Primary "New Project" Hero Card — No '+' icon, no separate Video/Photo buttons */}
          <section className="rounded-3xl bg-gradient-to-br from-[#d92b3a] via-[#b8202e] to-[#7f1420] p-5 sm:p-6 shadow-xl relative overflow-hidden">
            <div className="relative z-10 flex flex-col gap-5">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                  {t(lang, 'homeStartTitle')}
                </h1>
                <p className="text-xs sm:text-sm text-white/85 mt-1">
                  {t(lang, 'homeStartDesc')}
                </p>
              </div>

              {/* Aspect ratio quick selector */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" dir="ltr">
                {ASPECT_RATIO_OPTIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRatio(r.id)}
                    className={`min-h-[44px] min-w-[66px] px-2.5 rounded-xl text-xs font-mono-tabular font-bold transition-colors cursor-pointer border shrink-0 flex flex-col items-center justify-center leading-tight ${
                      selectedRatio === r.id
                        ? 'bg-white text-[#9b1824] border-white'
                        : 'bg-black/20 text-white/90 border-white/20 hover:bg-black/30'
                    }`}
                  >
                    <span>{r.id}</span>
                    <span className="text-[9px] font-sans font-medium opacity-80 truncate max-w-[62px]">
                      {lang === 'ar' ? r.labelAr.split('/')[0] : r.labelEn.split('/')[0]}
                    </span>
                  </button>
                ))}
              </div>

              {/* Single direct CTA: Opens the 2-tab Phone Gallery (Videos | Photos) immediately */}
              <button
                type="button"
                onClick={() => setShowGalleryPicker(true)}
                className="w-full min-h-[54px] px-5 rounded-2xl bg-white text-[#121015] hover:bg-neutral-100 active:scale-[0.98] text-sm sm:text-base font-extrabold flex items-center justify-center transition-transform cursor-pointer shadow-lg"
              >
                <span>{lang === 'ar' ? 'بدء مشروع جديد' : 'Start New Project'}</span>
              </button>
            </div>
          </section>

          {/* Saved Projects List */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white">
                {t(lang, 'projectsTitle')}
              </h2>
              <span className="text-xs font-mono-tabular text-neutral-400">
                {projects.length}
              </span>
            </div>

            {projects.length === 0 ? (
              <div className="rounded-2xl bg-[#151319] border border-white/[0.07] p-8 text-center">
                <p className="text-sm text-neutral-400">{t(lang, 'homeNoProjects')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {projects.map((p) => {
                  const thumbClip = p.clips.find((c) => c.thumbnail);
                  const dur = getProjectDuration(p.clips);
                  return (
                    <div
                      key={p.id}
                      onClick={() => onOpenProject(p)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') onOpenProject(p);
                      }}
                      className="group rounded-2xl bg-[#151319] border border-white/[0.08] hover:border-[#f24957]/60 overflow-hidden flex items-center gap-3 p-2.5 cursor-pointer transition-colors"
                    >
                      <div className="w-20 h-16 rounded-xl bg-[#0c0b0e] overflow-hidden shrink-0 relative flex items-center justify-center border border-white/[0.06]">
                        {thumbClip?.thumbnail ? (
                          <img
                            src={thumbClip.thumbnail}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Film className="w-5 h-5 text-neutral-600" />
                        )}
                        <div className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="w-4 h-4 text-white fill-current" />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-white truncate">
                          {p.name}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-neutral-400 mt-1">
                          <span>{p.aspectRatio}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatShortTime(dur)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {p.clips.length} {t(lang, 'clipsLabel')}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteProject(p.id);
                        }}
                        title={t(lang, 'deleteProject')}
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-neutral-500 hover:text-rose-400 hover:bg-rose-500/15 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Clean Footer Attribution */}
          <footer className="pt-4 pb-2 text-center">
            <p className="text-xs text-neutral-500">
              {t(lang, 'developedByPrefix')}{' '}
              <span className="font-display font-bold text-[#f24957]">RED FOX</span>
            </p>
          </footer>
        </div>
      </main>

      {/* Two-Tab Phone Gallery Modal opened directly when tapping "Start New Project" */}
      <GalleryPickerModal
        open={showGalleryPicker}
        lang={lang}
        uploadedAssets={uploadedAssets}
        onClose={() => setShowGalleryPicker(false)}
        onSelectFiles={(files) => onCreateProjectWithFiles(files, selectedRatio)}
        onSelectAssets={(assets) => onCreateProjectWithAssets(assets, selectedRatio)}
        onStartBlank={() => onCreateNewProject(selectedRatio)}
      />
    </div>
  );
}

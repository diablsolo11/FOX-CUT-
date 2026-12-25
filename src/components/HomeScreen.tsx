import React, { useRef, useState } from 'react';
import {
  Clock,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Monitor,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ASPECT_RATIO_OPTIONS } from '../data/presets';
import { formatShortTime, getProjectDuration } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import { AspectRatio, EditorProject, Language } from '../types/editor';
import { RedFoxLogo } from './RedFoxLogo';

interface HomeScreenProps {
  lang: Language;
  projects: EditorProject[];
  showDesktopSwitch: boolean;
  onToggleLang: () => void;
  onSwitchToDesktop: () => void;
  onCreateNewProject: (aspectRatio: AspectRatio) => void;
  onCreateProjectWithFiles: (files: FileList | null, aspectRatio: AspectRatio) => void;
  onOpenProject: (project: EditorProject) => void;
  onDeleteProject: (id: string) => void;
  onRequestStoragePermission: () => Promise<boolean>;
  onOpenWhatsNew: () => void;
}

export function HomeScreen({
  lang,
  projects,
  showDesktopSwitch,
  onToggleLang,
  onSwitchToDesktop,
  onCreateNewProject,
  onCreateProjectWithFiles,
  onOpenProject,
  onDeleteProject,
  onRequestStoragePermission,
  onOpenWhatsNew,
}: HomeScreenProps) {
  const [selectedRatio, setSelectedRatio] = useState<AspectRatio>('9:16');
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const handlePickVideos = async () => {
    await onRequestStoragePermission();
    videoInputRef.current?.click();
  };

  const handlePickPhotos = async () => {
    await onRequestStoragePermission();
    photoInputRef.current?.click();
  };

  return (
    <div className="h-[100dvh] w-full bg-[#0b0a0d] text-white flex flex-col overflow-hidden select-none">
      {/* Separate Gallery Pickers: Videos only vs Photos only */}
      <input
        ref={videoInputRef}
        type="file"
        multiple
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onCreateProjectWithFiles(e.target.files, selectedRatio);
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
            onCreateProjectWithFiles(e.target.files, selectedRatio);
          }
          e.target.value = '';
        }}
      />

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
          {/* Primary CapCut-Style "New Project" Hero Card */}
          <section className="rounded-3xl bg-gradient-to-br from-[#d92b3a] via-[#b8202e] to-[#7f1420] p-5 sm:p-6 shadow-xl relative overflow-hidden">
            <div className="relative z-10 flex flex-col gap-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                    {t(lang, 'homeStartTitle')}
                  </h1>
                  <p className="text-xs sm:text-sm text-white/85 mt-1">
                    {t(lang, 'homeStartDesc')}
                  </p>
                </div>
                <div className="w-12 h-12 rounded-2xl bg-black/25 border border-white/20 flex items-center justify-center shrink-0">
                  <Plus className="w-7 h-7 text-white stroke-[2.5]" />
                </div>
              </div>

              {/* Aspect ratio quick selector (all 7 formats) */}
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

              {/* Primary CTA buttons: Dedicated Videos vs Photos Gallery + Blank Project */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handlePickVideos()}
                    className="min-h-[52px] px-3 rounded-2xl bg-white text-[#121015] hover:bg-neutral-100 active:scale-[0.98] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-transform cursor-pointer shadow-md"
                  >
                    <Film className="w-4 h-4 text-[#d92b3a] shrink-0" />
                    <span className="truncate">{t(lang, 'homeImportVideos')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePickPhotos()}
                    className="min-h-[52px] px-3 rounded-2xl bg-white/95 text-[#121015] hover:bg-white active:scale-[0.98] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-transform cursor-pointer shadow-md"
                  >
                    <ImageIcon className="w-4 h-4 text-[#d92b3a] shrink-0" />
                    <span className="truncate">{t(lang, 'homeImportPhotos')}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onCreateNewProject(selectedRatio)}
                  className="w-full min-h-[46px] px-4 rounded-2xl bg-black/30 hover:bg-black/40 border border-white/25 active:scale-[0.98] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-transform cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>{t(lang, 'homeBlankProject')}</span>
                </button>
              </div>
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
    </div>
  );
}

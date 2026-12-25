import React, { useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Captions,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  Palette,
  Play,
  Plus,
  Sparkles,
  Square,
  Type,
  Upload,
} from 'lucide-react';
import {
  BUILTIN_AUDIO_ASSETS,
  FILTER_PRESETS,
  STARTER_VISUAL_ASSETS,
  STICKER_PRESETS,
  TEXT_PRESET_TEMPLATES,
  TRANSITION_PRESETS,
} from '../data/presets';
import { audioEngine } from '../engine/audioSynth';
import { requestMicrophonePermission, requestPhoneMediaPermissions } from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import {
  Language,
  MediaAsset,
  SidebarTab,
  StickerCategory,
  StickerType,
  TimelineClip,
  TransitionType,
} from '../types/editor';
import { AutoCaptionsPanel, CaptionSegment, CaptionStyleId } from './AutoCaptionsPanel';
import { StickerIcon, TextAnimPreviewBadge, TransitionPreviewThumb } from './EffectPreviews';

interface LeftSidebarProps {
  lang: Language;
  activeTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  uploadedAssets: MediaAsset[];
  projectClips: TimelineClip[];
  selectedClip: TimelineClip | null;
  currentTime: number;
  onImportFiles: (files: FileList | null, autoAddToTimeline?: boolean, targetTrack?: 'video' | 'pip') => void;
  onAddRecordedAudio: (blob: Blob) => void;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onAddMediaAsPip: (asset: MediaAsset) => void;
  onAddTextPreset: (templateId: string) => void;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  onAddSticker: (type: StickerType) => void;
  onApplyFilter: (filterId: string) => void;
  onApplyTransition: (transition: TransitionType) => void;
  onChangeTransitionDuration: (duration: number) => void;
}

export function LeftSidebar({
  lang,
  activeTab,
  onChangeTab,
  uploadedAssets,
  projectClips,
  selectedClip,
  currentTime,
  onImportFiles,
  onAddRecordedAudio,
  onAddMediaToTimeline,
  onAddMediaAsPip,
  onAddTextPreset,
  onAddCaptions,
  onAddSticker,
  onApplyFilter,
  onApplyTransition,
  onChangeTransitionDuration,
}: LeftSidebarProps) {
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const pipFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [previewingAudioId, setPreviewingAudioId] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [stickerCat, setStickerCat] = useState<'all' | StickerCategory>('all');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);

  const navItems: { id: SidebarTab; label: string; icon: React.ReactNode }[] = [
    { id: 'media', label: t(lang, 'tabMedia'), icon: <FolderOpen className="w-4 h-4" /> },
    { id: 'audio', label: t(lang, 'tabAudio'), icon: <Music className="w-4 h-4" /> },
    { id: 'text', label: t(lang, 'tabText'), icon: <Type className="w-4 h-4" /> },
    { id: 'captions', label: t(lang, 'tabCaptions'), icon: <Captions className="w-4 h-4" /> },
    { id: 'filters', label: t(lang, 'tabFilters'), icon: <Palette className="w-4 h-4" /> },
    { id: 'transitions', label: t(lang, 'tabTransitions'), icon: <ArrowRightLeft className="w-4 h-4" /> },
    { id: 'stickers', label: t(lang, 'tabStickers'), icon: <Sparkles className="w-4 h-4" /> },
  ];

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (e.dataTransfer.files?.length) {
      onImportFiles(e.dataTransfer.files, false);
    }
  };

  const toggleAudioPreview = async (asset: MediaAsset) => {
    if (previewingAudioId === asset.id) {
      audioEngine.stopPreview();
      setPreviewingAudioId(null);
    } else {
      setPreviewingAudioId(asset.id);
      await audioEngine.previewAsset(asset);
    }
  };

  const toggleVoiceRecording = async () => {
    if (isRecordingVoice) {
      voiceRecorderRef.current?.stop();
      setIsRecordingVoice(false);
      return;
    }

    try {
      await requestMicrophonePermission();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) onAddRecordedAudio(blob);
      };
      voiceRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setIsRecordingVoice(false);
    }
  };

  const selectedVisual =
    selectedClip && (selectedClip.track === 'video' || selectedClip.track === 'pip')
      ? selectedClip
      : null;
  const filteredStickers =
    stickerCat === 'all'
      ? STICKER_PRESETS
      : STICKER_PRESETS.filter((s) => s.category === stickerCat);

  return (
    <aside className="w-[344px] shrink-0 bg-[#13151b] border-e border-white/[0.08] flex overflow-hidden select-none">
      {/* Vertical Icon Rail */}
      <div className="w-[70px] shrink-0 bg-[#101217] border-e border-white/[0.06] py-2 flex flex-col items-center gap-1 overflow-y-auto no-scrollbar">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`w-[58px] py-2.5 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${
                active
                  ? 'bg-[#f24957]/14 text-[#f24957]'
                  : 'text-neutral-400 hover:text-neutral-100 hover:bg-white/[0.04]'
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Contextual Resource Drawer */}
      <div className="flex-1 min-w-0 overflow-y-auto p-3.5 space-y-4">
        {activeTab === 'media' && (
          <>
            <input
              ref={videoInputRef}
              type="file"
              multiple
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                onImportFiles(e.target.files, false);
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
                onImportFiles(e.target.files, false);
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={handleDrop}
              className={`rounded-xl border border-dashed p-3 space-y-2.5 transition-colors ${
                isDraggingFiles
                  ? 'border-[#f24957] bg-[#f24957]/10'
                  : 'border-white/15 bg-[#181b23]'
              }`}
            >
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await requestPhoneMediaPermissions();
                    videoInputRef.current?.click();
                  }}
                  className="py-2.5 px-2 rounded-lg bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-[11px] font-bold flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Film className="w-4 h-4" />
                  <span>{t(lang, 'galleryVideosOnly')}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await requestPhoneMediaPermissions();
                    photoInputRef.current?.click();
                  }}
                  className="py-2.5 px-2 rounded-lg bg-white/10 hover:bg-white/18 border border-white/15 text-white text-[11px] font-bold flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <ImageIcon className="w-4 h-4 text-[#f24957]" />
                  <span>{t(lang, 'galleryPhotosOnly')}</span>
                </button>
              </div>
              <p className="text-[10px] text-neutral-400 text-center leading-relaxed">
                {t(lang, 'importHint')}
              </p>
            </div>

            <input
              ref={pipFileInputRef}
              type="file"
              multiple
              accept="video/*,image/*"
              className="hidden"
              onChange={(e) => {
                onImportFiles(e.target.files, true, 'pip');
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={async () => {
                await requestPhoneMediaPermissions();
                pipFileInputRef.current?.click();
              }}
              className="w-full py-2 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{t(lang, 'addPipOverlay')}</span>
            </button>

            {uploadedAssets.filter((a) => a.kind !== 'audio').length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-neutral-300">
                  {t(lang, 'uploadedTitle')}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {uploadedAssets
                    .filter((a) => a.kind !== 'audio')
                    .map((asset) => (
                      <div
                        key={asset.id}
                        className="group relative rounded-md overflow-hidden border border-white/[0.08] hover:border-[#f24957] bg-[#181b23] text-start transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onAddMediaToTimeline(asset)}
                          className="w-full text-start cursor-pointer"
                        >
                          <div className="aspect-video w-full bg-[#0f1116] relative overflow-hidden">
                            {asset.thumbnail && !brokenImages[asset.id] ? (
                              <img
                                src={asset.thumbnail}
                                alt={asset.name}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenImages((prev) => ({ ...prev, [asset.id]: true }))
                                }
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1d222d] to-[#111318]">
                                <Film className="w-5 h-5 text-neutral-500" />
                              </div>
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                            <span className="absolute bottom-1 end-1.5 text-[10px] font-mono-tabular text-neutral-200">
                              {asset.duration.toFixed(1)}s
                            </span>
                          </div>
                        </button>
                        <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                          <span className="text-[11px] font-medium text-neutral-200 truncate">
                            {asset.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAddMediaAsPip(asset)}
                            title={t(lang, 'addPipOverlay')}
                            className="px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-[9px] font-bold text-sky-300 shrink-0 cursor-pointer"
                          >
                            +PiP
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-neutral-300">
                {t(lang, 'libraryTitle')}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {STARTER_VISUAL_ASSETS.map((asset) => {
                  const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
                  return (
                    <div
                      key={asset.id}
                      className="group relative rounded-md overflow-hidden border border-white/[0.08] hover:border-[#f24957] bg-[#181b23] text-start transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onAddMediaToTimeline(asset)}
                        className="w-full text-start cursor-pointer"
                      >
                        <div className="aspect-video w-full bg-[#0f1116] relative overflow-hidden">
                          {!brokenImages[asset.id] ? (
                            <img
                              src={asset.thumbnail}
                              alt={displayName}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenImages((prev) => ({ ...prev, [asset.id]: true }))
                              }
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#202633] to-[#12141a]">
                              <Film className="w-5 h-5 text-neutral-500" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                          <span className="absolute bottom-1 end-1.5 text-[10px] font-mono-tabular text-neutral-200">
                            {asset.duration.toFixed(1)}s
                          </span>
                        </div>
                      </button>
                      <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-neutral-200 truncate">
                          {displayName}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAddMediaAsPip(asset)}
                          title={t(lang, 'addPipOverlay')}
                          className="px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-[9px] font-bold text-sky-300 shrink-0 cursor-pointer"
                        >
                          +PiP
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeTab === 'audio' && (
          <>
            <input
              ref={audioInputRef}
              type="file"
              multiple
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                onImportFiles(e.target.files, true);
                e.target.value = '';
              }}
            />

            <div className="space-y-2">
              <button
                type="button"
                onClick={async () => {
                  await requestPhoneMediaPermissions();
                  audioInputRef.current?.click();
                }}
                className="w-full py-2.5 px-3 rounded-lg bg-[#d92b3a] hover:bg-[#ec3a49] text-xs font-bold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t(lang, 'importAudio')}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleVoiceRecording()}
                className={`w-full py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  isRecordingVoice
                    ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                    : 'bg-[#181b23] border-white/12 hover:border-[#f24957]/60 text-neutral-100'
                }`}
              >
                <Mic className="w-3.5 h-3.5 text-[#f24957]" />
                <span>{isRecordingVoice ? t(lang, 'stopVoiceover') : t(lang, 'recordVoiceover')}</span>
              </button>
            </div>

            {uploadedAssets.filter((a) => a.kind === 'audio').length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-neutral-300">
                  {t(lang, 'uploadedTitle')}
                </h3>
                {uploadedAssets
                  .filter((a) => a.kind === 'audio')
                  .map((asset) => {
                    const isPrev = previewingAudioId === asset.id;
                    return (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#181b23] border border-white/[0.06]"
                      >
                        <button
                          type="button"
                          onClick={() => void toggleAudioPreview(asset)}
                          className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-[#d92b3a] hover:text-white text-neutral-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                        >
                          {isPrev ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-neutral-100 truncate">
                            {asset.name}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-neutral-400">
                            {asset.duration.toFixed(1)}s
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddMediaToTimeline(asset)}
                          title={t(lang, 'addToTimeline')}
                          className="w-7 h-7 rounded-md bg-[#f24957]/15 hover:bg-[#d92b3a] text-[#f24957] hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-neutral-300">
                {t(lang, 'musicTracks')}
              </h3>
              {BUILTIN_AUDIO_ASSETS.filter((a) => a.category === 'music').map((asset) => {
                const isPrev = previewingAudioId === asset.id;
                const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
                return (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#181b23] border border-white/[0.06] hover:border-white/15 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => void toggleAudioPreview(asset)}
                      title={isPrev ? t(lang, 'previewStop') : t(lang, 'previewPlay')}
                      className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-[#d92b3a] hover:text-white text-neutral-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      {isPrev ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-neutral-100 truncate">
                        {displayName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-neutral-400">
                        {asset.bpm} BPM · {asset.duration.toFixed(0)}s
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAddMediaToTimeline(asset)}
                      title={t(lang, 'addToTimeline')}
                      className="w-7 h-7 rounded-md bg-[#f24957]/15 hover:bg-[#d92b3a] text-[#f24957] hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-neutral-300">
                {t(lang, 'sfxTracks')}
              </h3>
              {BUILTIN_AUDIO_ASSETS.filter((a) => a.category === 'sfx').map((asset) => {
                const isPrev = previewingAudioId === asset.id;
                const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
                return (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#181b23] border border-white/[0.06]"
                  >
                    <button
                      type="button"
                      onClick={() => void toggleAudioPreview(asset)}
                      className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-[#d92b3a] hover:text-white text-neutral-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      {isPrev ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-neutral-100 truncate">
                        {displayName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-neutral-400">
                        {asset.duration.toFixed(1)}s
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAddMediaToTimeline(asset)}
                      className="w-7 h-7 rounded-md bg-[#f24957]/15 hover:bg-[#d92b3a] text-[#f24957] hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'text' && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-neutral-300">
              {t(lang, 'textTemplates')}
            </h3>
            {TEXT_PRESET_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onAddTextPreset(tpl.id)}
                className="w-full p-3 rounded-lg bg-[#181b23] border border-white/[0.07] hover:border-[#f24957] text-start transition-colors cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <TextAnimPreviewBadge anim={tpl.style.animation} />
                    <span className="text-[11px] font-medium text-neutral-400 truncate">
                      {t(lang, tpl.labelKey)}
                    </span>
                  </div>
                  <Plus className="w-3.5 h-3.5 text-neutral-500 group-hover:text-[#f24957] shrink-0" />
                </div>
                <div
                  dir="ltr"
                  className="py-2 px-2.5 rounded text-center overflow-hidden"
                  style={{
                    backgroundColor:
                      tpl.style.backgroundOpacity > 0
                        ? tpl.style.backgroundColor
                        : '#0d0f14',
                  }}
                >
                  <span
                    className={`inline-block text-sm font-extrabold tracking-wide txt-anim-${tpl.style.animation}`}
                    style={{
                      fontFamily: tpl.style.fontFamily,
                      fontWeight: tpl.style.fontWeight,
                      color: tpl.style.color,
                    }}
                  >
                    RED FOX
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        {activeTab === 'captions' && (
          <AutoCaptionsPanel
            lang={lang}
            clips={projectClips}
            selectedClip={selectedClip}
            currentTime={currentTime}
            onAddCaptions={onAddCaptions}
            onAddRecordedAudio={onAddRecordedAudio}
          />
        )}

        {activeTab === 'filters' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-neutral-300">
                {t(lang, 'filtersTitle')}
              </h3>
              <p className="text-[11px] text-neutral-400 mt-1">
                {selectedVisual
                  ? `${t(lang, 'appliedToSelected')}: ${selectedVisual.name}`
                  : t(lang, 'selectClipHint')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {FILTER_PRESETS.map((f) => {
                const active = selectedVisual?.filterId === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onApplyFilter(f.id)}
                    className={`rounded-lg overflow-hidden border text-start transition-all cursor-pointer ${
                      active
                        ? 'border-[#f24957] ring-1 ring-[#f24957]'
                        : 'border-white/[0.08] hover:border-white/25'
                    }`}
                  >
                    <div
                      className="h-14 w-full relative overflow-hidden"
                      style={{ background: f.previewGradient }}
                    >
                      <img
                        src={STARTER_VISUAL_ASSETS[0].thumbnail}
                        alt={lang === 'ar' ? f.nameAr : f.nameEn}
                        referrerPolicy="no-referrer"
                        style={{ filter: f.cssFilter }}
                        className="w-full h-full object-cover opacity-85"
                      />
                    </div>
                    <div className="px-2 py-1.5 bg-[#181b23] text-[11px] font-medium text-neutral-200 truncate">
                      {lang === 'ar' ? f.nameAr : f.nameEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'transitions' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-neutral-300">
                {t(lang, 'transitionsTitle')}
              </h3>
              <p className="text-[11px] text-neutral-400 mt-1">
                {selectedVisual
                  ? `${t(lang, 'appliedToSelected')}: ${selectedVisual.name}`
                  : t(lang, 'transitionHint')}
              </p>
            </div>

            {selectedVisual && (
              <div className="p-2.5 rounded-lg bg-[#181b23] border border-white/[0.06] space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-neutral-300">{t(lang, 'transitionDuration')}</span>
                  <span className="font-mono-tabular text-[#f24957]">
                    {selectedVisual.transitionDuration.toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={selectedVisual.transitionDuration}
                  onChange={(e) => onChangeTransitionDuration(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {TRANSITION_PRESETS.map((tr) => {
                const active = selectedVisual?.transitionIn === tr.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => onApplyTransition(tr.id)}
                    className={`p-1.5 rounded-lg border text-start transition-colors cursor-pointer space-y-1.5 ${
                      active
                        ? 'bg-[#f24957]/12 border-[#f24957] text-[#f24957]'
                        : 'bg-[#181b23] border-white/[0.08] text-neutral-200 hover:border-white/25'
                    }`}
                  >
                    <TransitionPreviewThumb type={tr.id} active={active} />
                    <div className="text-[11px] font-medium truncate text-center px-0.5">
                      {t(lang, tr.labelKey)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'stickers' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-neutral-300">
                {t(lang, 'stickersTitle')}
              </h3>
              <span className="text-[10px] font-mono-tabular text-neutral-400">
                {filteredStickers.length}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['all', t(lang, 'stickerCatAll')],
                  ['social', t(lang, 'stickerCatSocial')],
                  ['editing', t(lang, 'stickerCatEditing')],
                  ['arrows', t(lang, 'stickerCatArrows')],
                  ['reactions', t(lang, 'stickerCatReactions')],
                  ['fx', t(lang, 'stickerCatFx')],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStickerCat(id)}
                  className={`py-1.5 px-1 rounded-md text-[10px] font-medium cursor-pointer border truncate ${
                    stickerCat === id
                      ? 'bg-[#d92b3a]/20 border-[#f24957] text-[#f24957]'
                      : 'bg-[#181b23] border-white/[0.07] text-neutral-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {filteredStickers.map((st) => (
                <button
                  key={st.type}
                  type="button"
                  onClick={() => onAddSticker(st.type)}
                  className="p-2 rounded-lg bg-[#181b23] border border-white/[0.07] hover:border-[#f24957] transition-colors cursor-pointer flex flex-col items-center justify-center gap-1.5 group"
                >
                  <div className="w-9 h-9 rounded-lg bg-white/[0.05] border border-white/[0.07] flex items-center justify-center group-hover:scale-110 transition-transform">
                    <StickerIcon type={st.type} color={st.accentColor} className="w-5 h-5" />
                  </div>
                  <div className="text-[10px] font-semibold text-neutral-200 truncate max-w-full">
                    {lang === 'ar' ? st.nameAr : st.nameEn}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

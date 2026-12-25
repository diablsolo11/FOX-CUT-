import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AudioWaveform,
  Check,
  Film,
  FlipHorizontal,
  FlipVertical,
  Image as ImageIcon,
  Layers,
  Mic,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  VolumeX,
} from 'lucide-react';
import {
  ASPECT_RATIO_OPTIONS,
  BUILTIN_AUDIO_ASSETS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_AUDIO_FX,
  FILTER_PRESETS,
  STARTER_VISUAL_ASSETS,
  STICKER_PRESETS,
  TEXT_FONT_OPTIONS,
  TEXT_PRESET_TEMPLATES,
  TRANSITION_PRESETS,
  VOICE_EFFECT_OPTIONS,
} from '../data/presets';
import { audioEngine } from '../engine/audioSynth';
import { requestMicrophonePermission, requestPhoneMediaPermissions } from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  CanvasBgMode,
  EditorProject,
  Language,
  MediaAsset,
  MotionPreset,
  StickerCategory,
  StickerType,
  TextAnimation,
  TextFontFamily,
  TimelineClip,
  TransitionType,
} from '../types/editor';
import { AutoCaptionsPanel, CaptionSegment, CaptionStyleId } from './AutoCaptionsPanel';
import { StickerIcon, TextAnimPreviewBadge, TransitionPreviewThumb } from './EffectPreviews';

export type MobileSheetType =
  | null
  | 'media'
  | 'audio'
  | 'text'
  | 'captions'
  | 'filters'
  | 'transitions'
  | 'stickers'
  | 'format'
  | 'inspector';

interface MobileBottomSheetProps {
  sheet: MobileSheetType;
  mediaPipMode: boolean;
  onChangeMediaPipMode: (pip: boolean) => void;
  lang: Language;
  project: EditorProject;
  uploadedAssets: MediaAsset[];
  selectedClip: TimelineClip | null;
  currentTime: number;
  onClose: () => void;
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
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeFps: (fps: 30 | 60) => void;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit?: boolean) => void;
}

const SWATCHES = ['#ffffff', '#fef08a', '#f24957', '#fbbf24', '#10b981', '#38bdf8', '#c084fc', '#0d0e11'];

function TouchSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  return (
    <div className="space-y-2 py-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-neutral-200 font-medium">{label}</span>
        <span className="font-mono-tabular text-[#f24957]">
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        className="studio-slider w-full h-2"
      />
    </div>
  );
}

export function MobileBottomSheet({
  sheet,
  mediaPipMode,
  onChangeMediaPipMode,
  lang,
  project,
  uploadedAssets,
  selectedClip,
  currentTime,
  onClose,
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
  onChangeAspectRatio,
  onChangeFps,
  onUpdateClip,
}: MobileBottomSheetProps) {
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [previewAudioId, setPreviewAudioId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'basic' | 'color' | 'motion'>('basic');
  const [stickerCat, setStickerCat] = useState<'all' | StickerCategory>('all');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);

  if (!sheet) return null;

  const titles: Record<Exclude<MobileSheetType, null>, string> = {
    media: t(lang, 'tabMedia'),
    audio: t(lang, 'tabAudio'),
    text: t(lang, 'tabText'),
    captions: t(lang, 'captionsTitle'),
    filters: t(lang, 'tabFilters'),
    transitions: t(lang, 'tabTransitions'),
    stickers: t(lang, 'tabStickers'),
    format: t(lang, 'mobileFormat'),
    inspector: selectedClip ? selectedClip.name : t(lang, 'inspectorTitle'),
  };

  const toggleAudioPreview = async (asset: MediaAsset) => {
    if (previewAudioId === asset.id) {
      audioEngine.stopPreview();
      setPreviewAudioId(null);
    } else {
      setPreviewAudioId(asset.id);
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
        if (blob.size > 0) {
          onAddRecordedAudio(blob);
          onClose();
        }
      };
      voiceRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setIsRecordingVoice(false);
    }
  };

  const patch = (updater: (c: TimelineClip) => TimelineClip, commit = false) => {
    if (!selectedClip) return;
    onUpdateClip(selectedClip.id, updater, commit);
  };

  const selectedVisual =
    selectedClip && (selectedClip.track === 'video' || selectedClip.track === 'pip') ? selectedClip : null;
  const filteredStickers =
    stickerCat === 'all'
      ? STICKER_PRESETS
      : STICKER_PRESETS.filter((s) => s.category === stickerCat);

  const renderAudioDspSection = () => {
    if (!selectedClip) return null;
    const fx = selectedClip.audioFx || DEFAULT_AUDIO_FX;
    const denoiseStrength = fx.denoiseStrength ?? 82;
    return (
      <div className="pt-3 border-t border-white/[0.08] space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <AudioWaveform className="w-4 h-4 text-[#f24957]" />
          <span>{t(lang, 'audioFiltersTitle')}</span>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() =>
              patch(
                (c) => ({
                  ...c,
                  audioFx: {
                    ...(c.audioFx || DEFAULT_AUDIO_FX),
                    denoise: !fx.denoise,
                    denoiseStrength: c.audioFx?.denoiseStrength ?? 82,
                  },
                }),
                true
              )
            }
            className={`min-h-[52px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              fx.denoise
                ? 'bg-emerald-500/18 border-emerald-400 text-emerald-300'
                : 'bg-[#1a1e28] border-white/10 text-neutral-200'
            }`}
          >
            <span className="flex items-center gap-2 text-start min-w-0">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="min-w-0">
                <span className="block leading-tight">{t(lang, 'audioDenoise')}</span>
                <span className="block text-[10px] font-normal text-neutral-400 leading-tight mt-0.5 truncate">
                  {t(lang, 'audioDenoiseDesc')}
                </span>
              </span>
            </span>
            <span
              className={`w-9 h-5 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                fx.denoise ? 'bg-emerald-400 justify-end' : 'bg-white/15 justify-start'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-white shadow" />
            </span>
          </button>

          {fx.denoise && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/8 border border-emerald-400/25">
              <TouchSlider
                label={t(lang, 'audioDenoiseStrength')}
                value={denoiseStrength}
                min={20}
                max={100}
                unit="%"
                onChange={(v) =>
                  patch((c) => ({
                    ...c,
                    audioFx: { ...(c.audioFx || DEFAULT_AUDIO_FX), denoise: true, denoiseStrength: v },
                  }))
                }
                onCommit={() => patch((c) => c, true)}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                patch(
                  (c) => ({
                    ...c,
                    audioFx: { ...(c.audioFx || DEFAULT_AUDIO_FX), voiceEnhance: !fx.voiceEnhance },
                  }),
                  true
                )
              }
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                fx.voiceEnhance
                  ? 'bg-[#f24957]/18 border-[#f24957] text-[#ff8a94]'
                  : 'bg-[#1a1e28] border-white/10 text-neutral-300'
              }`}
            >
              {t(lang, 'audioVoiceClarity')}
            </button>

            <button
              type="button"
              onClick={() =>
                patch(
                  (c) => ({
                    ...c,
                    audioFx: { ...(c.audioFx || DEFAULT_AUDIO_FX), bassBoost: !fx.bassBoost },
                  }),
                  true
                )
              }
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                fx.bassBoost
                  ? 'bg-[#f24957]/18 border-[#f24957] text-[#ff8a94]'
                  : 'bg-[#1a1e28] border-white/10 text-neutral-300'
              }`}
            >
              {t(lang, 'audioBassBoost')}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-neutral-400 block">
            {t(lang, 'audioVoiceEffect')}
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {VOICE_EFFECT_OPTIONS.map((opt) => {
              const isSelected = fx.voiceEffect === opt.id;
              const isFeatured = Boolean(opt.featured);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    patch(
                      (c) => ({
                        ...c,
                        audioFx: { ...(c.audioFx || DEFAULT_AUDIO_FX), voiceEffect: opt.id },
                      }),
                      true
                    )
                  }
                  className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-medium cursor-pointer transition-colors truncate ${
                    isSelected
                      ? isFeatured
                        ? 'bg-gradient-to-r from-[#d92b3a] to-[#b91c1c] border-amber-300 text-white font-bold shadow-lg shadow-rose-900/40'
                        : 'bg-[#f24957]/18 border-[#f24957] text-[#f24957] font-semibold'
                      : isFeatured
                      ? 'bg-[#26141a] border-[#f24957]/50 text-amber-200 font-semibold'
                      : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                  }`}
                >
                  {lang === 'ar' ? opt.nameAr : opt.nameEn}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col justify-end pointer-events-none">
      <div className="pointer-events-auto w-full max-h-[58vh] bg-[#14171f]/95 backdrop-blur-xl border-t border-white/12 rounded-t-3xl shadow-2xl flex flex-col overflow-hidden pb-safe">
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        <div className="px-4 pb-2.5 border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
          <h3 className="font-display text-sm font-bold text-white truncate">
            {titles[sheet]}
          </h3>
          <button
            type="button"
            onClick={() => {
              audioEngine.stopPreview();
              setPreviewAudioId(null);
              if (isRecordingVoice) {
                voiceRecorderRef.current?.stop();
                setIsRecordingVoice(false);
              }
              onClose();
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#d92b3a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shrink-0"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{t(lang, 'mobileDone')}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {sheet === 'media' && (
            <>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e1015] border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => onChangeMediaPipMode(false)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    !mediaPipMode
                      ? 'bg-[#222733] text-white'
                      : 'text-neutral-400'
                  }`}
                >
                  <Film className="w-3.5 h-3.5 text-[#f24957]" />
                  <span>{t(lang, 'trackVideo')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMediaPipMode(true)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mediaPipMode
                      ? 'bg-[#d92b3a]/25 text-[#ff8a94] border border-[#f24957]/40'
                      : 'text-neutral-400'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-rose-400" />
                  <span>{t(lang, 'addPipShort')}</span>
                </button>
              </div>

              <input
                ref={videoInputRef}
                type="file"
                multiple
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  onImportFiles(e.target.files, true, mediaPipMode ? 'pip' : 'video');
                  e.target.value = '';
                  onClose();
                }}
              />
              <input
                ref={photoInputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  onImportFiles(e.target.files, true, mediaPipMode ? 'pip' : 'video');
                  e.target.value = '';
                  onClose();
                }}
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    await requestPhoneMediaPermissions();
                    videoInputRef.current?.click();
                  }}
                  className={`min-h-[54px] px-3 rounded-2xl text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform ${
                    mediaPipMode
                      ? 'bg-gradient-to-r from-[#d92b3a] to-[#ff5263]'
                      : 'bg-[#d92b3a] hover:bg-[#ec3a49]'
                  }`}
                >
                  <Film className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t(lang, 'homeImportVideos')}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await requestPhoneMediaPermissions();
                    photoInputRef.current?.click();
                  }}
                  className="min-h-[54px] px-3 rounded-2xl bg-[#1f2431] hover:bg-[#272d3d] border border-white/15 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <ImageIcon className="w-4 h-4 text-[#f24957] shrink-0" />
                  <span className="truncate">{t(lang, 'homeImportPhotos')}</span>
                </button>
              </div>

              {uploadedAssets.filter((a) => a.kind !== 'audio').length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-neutral-300">
                    {t(lang, 'uploadedTitle')}
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {uploadedAssets
                      .filter((a) => a.kind !== 'audio')
                      .map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => {
                            if (mediaPipMode) {
                              onAddMediaAsPip(asset);
                            } else {
                              onAddMediaToTimeline(asset);
                            }
                            onClose();
                          }}
                          className="rounded-xl overflow-hidden border border-white/10 bg-[#1a1e28] text-start active:scale-95 transition-transform cursor-pointer"
                        >
                          <div className="aspect-video bg-[#0d0e11] relative">
                            {asset.thumbnail ? (
                              <img
                                src={asset.thumbnail}
                                alt={asset.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Film className="w-5 h-5 text-neutral-500" />
                              </div>
                            )}
                            {mediaPipMode && (
                              <span className="absolute top-1 start-1 text-[9px] font-bold bg-[#d92b3a] text-white px-1.5 py-0.5 rounded">
                                PiP
                              </span>
                            )}
                            <span className="absolute bottom-1 end-1 text-[10px] font-mono-tabular text-white bg-black/60 px-1 rounded">
                              {asset.duration.toFixed(1)}s
                            </span>
                          </div>
                          <div className="px-2 py-1.5 text-[11px] text-neutral-200 truncate">
                            {asset.name}
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-neutral-300">
                  {t(lang, 'libraryTitle')}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {STARTER_VISUAL_ASSETS.map((asset) => {
                    const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          if (mediaPipMode) {
                            onAddMediaAsPip(asset);
                          } else {
                            onAddMediaToTimeline(asset);
                          }
                          onClose();
                        }}
                        className="rounded-xl overflow-hidden border border-white/10 bg-[#1a1e28] text-start active:scale-95 transition-transform cursor-pointer"
                      >
                        <div className="aspect-video bg-[#0d0e11] relative">
                          <img
                            src={asset.thumbnail}
                            alt={displayName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          {mediaPipMode && (
                            <span className="absolute top-1 start-1 text-[9px] font-bold bg-[#d92b3a] text-white px-1.5 py-0.5 rounded">
                              PiP
                            </span>
                          )}
                          <span className="absolute bottom-1 end-1 text-[10px] font-mono-tabular text-white bg-black/60 px-1.5 rounded">
                            {asset.duration.toFixed(1)}s
                          </span>
                        </div>
                        <div className="px-2.5 py-2 text-xs font-medium text-neutral-100 truncate">
                          {displayName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {sheet === 'audio' && (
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
                  onClose();
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await requestPhoneMediaPermissions();
                    audioInputRef.current?.click();
                  }}
                  className="w-full min-h-[50px] rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                >
                  <Upload className="w-4 h-4" />
                  <span>{t(lang, 'importAudio')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleVoiceRecording()}
                  className={`w-full min-h-[50px] rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                    isRecordingVoice
                      ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                      : 'bg-[#1b202b] border-white/15 text-white'
                  }`}
                >
                  <Mic className="w-4 h-4 text-[#f24957]" />
                  <span>{isRecordingVoice ? t(lang, 'stopVoiceover') : t(lang, 'recordVoiceover')}</span>
                </button>
              </div>

              <div className="space-y-2">
                {[...uploadedAssets.filter((a) => a.kind === 'audio'), ...BUILTIN_AUDIO_ASSETS].map(
                  (asset) => {
                    const isPrev = previewAudioId === asset.id;
                    const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
                    return (
                      <div
                        key={asset.id}
                        className="min-h-[56px] px-3 py-2 rounded-2xl bg-[#1a1e28] border border-white/[0.06] flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => void toggleAudioPreview(asset)}
                          className="w-11 h-11 rounded-full bg-white/10 text-white flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          {isPrev ? (
                            <Square className="w-4 h-4 fill-current text-[#f24957]" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {displayName}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-neutral-400">
                            {asset.duration.toFixed(1)}s
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddMediaToTimeline(asset);
                            audioEngine.stopPreview();
                            setPreviewAudioId(null);
                            onClose();
                          }}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#d92b3a] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{t(lang, 'mobileAddClip')}</span>
                        </button>
                      </div>
                    );
                  }
                )}
              </div>
            </>
          )}

          {sheet === 'captions' && (
            <AutoCaptionsPanel
              lang={lang}
              clips={project.clips}
              selectedClip={selectedClip}
              currentTime={currentTime}
              compact
              onAddRecordedAudio={onAddRecordedAudio}
              onAddCaptions={(segments, style) => {
                onAddCaptions(segments, style);
                onClose();
              }}
            />
          )}

          {sheet === 'text' && (
            <div className="space-y-2.5">
              {TEXT_PRESET_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onAddTextPreset(tpl.id);
                    onClose();
                  }}
                  className="w-full min-h-[66px] p-3.5 rounded-2xl bg-[#1a1e28] border border-white/[0.08] active:border-[#f24957] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 overflow-hidden">
                    <TextAnimPreviewBadge anim={tpl.style.animation} />
                    <div className="text-start min-w-0 overflow-hidden">
                      <div className="text-[11px] text-neutral-400 mb-0.5 truncate">
                        {t(lang, tpl.labelKey)}
                      </div>
                      <div
                        dir="ltr"
                        className={`inline-block text-base font-extrabold tracking-wide txt-anim-${tpl.style.animation}`}
                        style={{ color: tpl.style.color, fontFamily: tpl.style.fontFamily }}
                      >
                        RED FOX
                      </div>
                    </div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-[#f24957]/15 text-[#f24957] flex items-center justify-center shrink-0">
                    <Plus className="w-4 h-4" />
                  </div>
                </button>
              ))}
            </div>
          )}

          {sheet === 'filters' && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {FILTER_PRESETS.map((f) => {
                const active = selectedVisual?.filterId === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onApplyFilter(f.id)}
                    className={`rounded-2xl overflow-hidden border text-start cursor-pointer active:scale-95 transition-transform ${
                      active ? 'border-[#f24957] ring-2 ring-[#f24957]/60' : 'border-white/10'
                    }`}
                  >
                    <div className="h-16 w-full bg-[#0d0e11]" style={{ background: f.previewGradient }}>
                      <img
                        src={STARTER_VISUAL_ASSETS[0].thumbnail}
                        alt={lang === 'ar' ? f.nameAr : f.nameEn}
                        referrerPolicy="no-referrer"
                        style={{ filter: f.cssFilter }}
                        className="w-full h-full object-cover opacity-85"
                      />
                    </div>
                    <div className="px-2 py-2 bg-[#1a1e28] text-[11px] font-medium text-neutral-100 truncate text-center">
                      {lang === 'ar' ? f.nameAr : f.nameEn}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {sheet === 'transitions' && (
            <div className="space-y-4">
              {selectedVisual && (
                <TouchSlider
                  label={t(lang, 'transitionDuration')}
                  value={selectedVisual.transitionDuration}
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  unit="s"
                  onChange={onChangeTransitionDuration}
                />
              )}
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {TRANSITION_PRESETS.map((tr) => {
                  const active = selectedVisual?.transitionIn === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onApplyTransition(tr.id)}
                      className={`p-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-transform ${
                        active
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <TransitionPreviewThumb type={tr.id} active={active} />
                      <span className="text-[11px] font-medium text-center leading-tight line-clamp-1">
                        {t(lang, tr.labelKey)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {sheet === 'stickers' && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(
                  [
                    ['all', `${t(lang, 'stickerCatAll')} (${STICKER_PRESETS.length})`],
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
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer border whitespace-nowrap shrink-0 ${
                      stickerCat === id
                        ? 'bg-[#d92b3a]/20 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {filteredStickers.map((st) => (
                  <button
                    key={st.type}
                    type="button"
                    onClick={() => {
                      onAddSticker(st.type);
                      onClose();
                    }}
                    className="min-h-[76px] p-2.5 rounded-2xl bg-[#1a1e28] border border-white/10 active:border-[#f24957] flex flex-col items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
                  >
                    <div
                      className="w-11 h-11 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center shrink-0"
                      style={{ boxShadow: `0 0 14px ${st.accentColor}26` }}
                    >
                      <StickerIcon type={st.type} color={st.accentColor} className="w-6 h-6" />
                    </div>
                    <span className="text-[10px] font-semibold text-neutral-200 truncate max-w-full">
                      {lang === 'ar' ? st.nameAr : st.nameEn}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {sheet === 'format' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-semibold text-neutral-300 block">
                  {t(lang, 'canvasFormat')}
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" dir="ltr">
                  {ASPECT_RATIO_OPTIONS.map((ar) => (
                    <button
                      key={ar.id}
                      type="button"
                      onClick={() => onChangeAspectRatio(ar.id)}
                      className={`min-h-[54px] px-2 rounded-2xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                        project.aspectRatio === ar.id
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <span className="text-xs font-mono-tabular font-bold">{ar.id}</span>
                      <span className="text-[10px] text-neutral-400 truncate max-w-full">
                        {lang === 'ar' ? ar.labelAr : ar.labelEn}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-neutral-300 block">
                  {t(lang, 'frameRate')}
                </span>
                <div className="grid grid-cols-2 gap-2" dir="ltr">
                  {([30, 60] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      onClick={() => onChangeFps(fps)}
                      className={`min-h-[48px] rounded-2xl border text-xs font-mono-tabular font-semibold cursor-pointer ${
                        project.fps === fps
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      {fps} FPS
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {sheet === 'inspector' && !selectedClip && (
            <p className="text-xs text-neutral-400 text-center py-6">
              {t(lang, 'mobileNoClipSelected')}
            </p>
          )}

          {sheet === 'inspector' && selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image') && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0e1015]">
                {(
                  [
                    ['basic', t(lang, 'tabBasic')],
                    ['color', t(lang, 'tabColor')],
                    ['motion', t(lang, 'tabMotion')],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setInspectorTab(id)}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      inspectorTab === id
                        ? 'bg-[#222733] text-[#f24957]'
                        : 'text-neutral-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {inspectorTab === 'basic' && (
                <div className="space-y-3">
                  {/* Fit Mode + Blurred Backdrop */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, fitMode: 'cover' }), true)}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                        (selectedClip.fitMode || 'cover') === 'cover'
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {t(lang, 'fitCover')}
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, fitMode: 'contain' }), true)}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                        selectedClip.fitMode === 'contain'
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {t(lang, 'fitContain')}
                    </button>
                  </div>

                  {selectedClip.fitMode === 'contain' && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          ['blur', t(lang, 'bgBlur')],
                          ['black', t(lang, 'bgBlack')],
                          ['redfox', t(lang, 'bgRedFox')],
                          ['white', t(lang, 'bgWhite')],
                        ] as [CanvasBgMode, string][]
                      ).map(([bg, label]) => (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => patch((c) => ({ ...c, canvasBg: bg }), true)}
                          className={`min-h-[36px] rounded-xl border text-[11px] font-medium cursor-pointer ${
                            (selectedClip.canvasBg || 'blur') === bg
                              ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                              : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}

                  <TouchSlider
                    label={t(lang, 'scale')}
                    value={Math.round(selectedClip.scale * 100)}
                    min={20}
                    max={250}
                    unit="%"
                    onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'rotation')}
                    value={selectedClip.rotation}
                    min={-180}
                    max={180}
                    unit="°"
                    onChange={(v) => patch((c) => ({ ...c, rotation: v }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'opacity')}
                    value={Math.round(selectedClip.opacity * 100)}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={(v) => patch((c) => ({ ...c, opacity: v / 100 }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  {selectedClip.track === 'pip' && (
                    <TouchSlider
                      label={t(lang, 'cornerRadius')}
                      value={selectedClip.borderRadius ?? 22}
                      min={0}
                      max={90}
                      unit="px"
                      onChange={(v) => patch((c) => ({ ...c, borderRadius: v }))}
                      onCommit={() => patch((c) => c, true)}
                    />
                  )}
                  {selectedClip.kind === 'video' && (
                    <>
                      <TouchSlider
                        label={t(lang, 'speed')}
                        value={selectedClip.speed}
                        min={0.25}
                        max={4}
                        step={0.25}
                        unit="x"
                        onChange={(v) => patch((c) => ({ ...c, speed: v }))}
                        onCommit={() => patch((c) => c, true)}
                      />
                      <TouchSlider
                        label={t(lang, 'volume')}
                        value={Math.round(selectedClip.volume * 100)}
                        min={0}
                        max={200}
                        unit="%"
                        onChange={(v) => patch((c) => ({ ...c, volume: v / 100 }))}
                        onCommit={() => patch((c) => c, true)}
                      />
                      <button
                        type="button"
                        onClick={() => patch((c) => ({ ...c, muted: !c.muted }), true)}
                        className={`w-full min-h-[42px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                          selectedClip.muted
                            ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                            : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                        }`}
                      >
                        <VolumeX className="w-4 h-4" />
                        <span>{t(lang, 'muteClipAudio')}</span>
                      </button>
                      {renderAudioDspSection()}
                    </>
                  )}
                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, rotation: ((c.rotation + 90 + 180) % 360) - 180 }), true)}
                      className="min-h-[44px] rounded-xl border border-white/10 bg-[#1a1e28] text-[11px] text-neutral-200 flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipH: !c.flipH }), true)}
                      className={`min-h-[44px] rounded-xl border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                        selectedClip.flipH
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <FlipHorizontal className="w-3.5 h-3.5" />
                      <span>{t(lang, 'flipH')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipV: !c.flipV }), true)}
                      className={`min-h-[44px] rounded-xl border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                        selectedClip.flipV
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <FlipVertical className="w-3.5 h-3.5" />
                      <span>{t(lang, 'flipV')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          (c) => ({
                            ...c,
                            scale: 1,
                            x: 0.5,
                            y: 0.5,
                            rotation: 0,
                            flipH: false,
                            flipV: false,
                            opacity: 1,
                            fitMode: 'cover',
                          }),
                          true
                        )
                      }
                      className="min-h-[44px] rounded-xl border border-white/10 bg-[#1a1e28] text-[11px] text-neutral-300 flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{t(lang, 'resetAll')}</span>
                    </button>
                  </div>
                </div>
              )}

              {inspectorTab === 'color' && (
                <div className="space-y-2.5">
                  <TouchSlider
                    label={t(lang, 'brightness')}
                    value={selectedClip.adjustments.brightness}
                    min={-60}
                    max={60}
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, brightness: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'contrast')}
                    value={selectedClip.adjustments.contrast}
                    min={-60}
                    max={60}
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, contrast: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'saturation')}
                    value={selectedClip.adjustments.saturation}
                    min={-100}
                    max={100}
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, saturation: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'warmth')}
                    value={selectedClip.adjustments.warmth}
                    min={-60}
                    max={80}
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, warmth: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'hue')}
                    value={selectedClip.adjustments.hue || 0}
                    min={-180}
                    max={180}
                    unit="°"
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, hue: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'vignette')}
                    value={selectedClip.adjustments.vignette || 0}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, vignette: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'fadeMatte')}
                    value={selectedClip.adjustments.fade || 0}
                    min={0}
                    max={60}
                    unit="%"
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, fade: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <TouchSlider
                    label={t(lang, 'blur')}
                    value={selectedClip.adjustments.blur}
                    min={0}
                    max={16}
                    step={0.5}
                    unit="px"
                    onChange={(v) => patch((c) => ({ ...c, adjustments: { ...c.adjustments, blur: v } }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patch((c) => ({ ...c, filterId: 'none', adjustments: { ...DEFAULT_ADJUSTMENTS } }), true)
                    }
                    className="w-full min-h-[44px] rounded-xl bg-[#1a1e28] border border-white/10 text-xs text-neutral-300 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t(lang, 'resetAll')}</span>
                  </button>
                </div>
              )}

              {inspectorTab === 'motion' && (
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['none', t(lang, 'motionNone')],
                      ['zoom-in', t(lang, 'motionZoomIn')],
                      ['zoom-out', t(lang, 'motionZoomOut')],
                      ['pan-left', t(lang, 'motionPanLeft')],
                      ['pan-right', t(lang, 'motionPanRight')],
                      ['pan-up', t(lang, 'motionPanUp')],
                      ['pan-down', t(lang, 'motionPanDown')],
                      ['handheld', t(lang, 'motionHandheld')],
                    ] as [MotionPreset, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => patch((c) => ({ ...c, motion: id }), true)}
                      className={`min-h-[46px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${
                        selectedClip.motion === id
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {sheet === 'inspector' && selectedClip && selectedClip.kind === 'text' && selectedClip.text && (
            <div className="space-y-4">
              <textarea
                rows={2}
                value={selectedClip.text.content}
                onChange={(e) =>
                  patch(
                    (c) =>
                      c.text
                        ? { ...c, name: e.target.value.slice(0, 22) || c.name, text: { ...c.text, content: e.target.value } }
                        : c,
                    true
                  )
                }
                className="w-full rounded-2xl bg-[#0e1015] border border-white/12 focus:border-[#f24957] focus:outline-none p-3 text-sm text-white"
              />

              {/* Font Picker (16 Arabic & English Fonts with Live Samples) */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-300 block">{t(lang, 'fontFamily')}</label>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {TEXT_FONT_OPTIONS.map((font) => (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() =>
                        patch((c) => (c.text ? { ...c, text: { ...c.text, fontFamily: font.id as TextFontFamily } } : c), true)
                      }
                      className={`min-h-[48px] px-3 py-1.5 rounded-xl border whitespace-nowrap shrink-0 cursor-pointer flex flex-col items-start justify-center ${
                        selectedClip.text?.fontFamily === font.id
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <span
                        className="text-sm font-bold leading-tight"
                        style={{ fontFamily: font.id }}
                      >
                        {lang === 'ar' ? font.sampleAr : font.sampleEn}
                      </span>
                      <span className="text-[10px] text-neutral-400 leading-tight">{font.id}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar py-1">
                {SWATCHES.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.text ? { ...c, text: { ...c.text, color: col } } : c), true)
                    }
                    style={{ backgroundColor: col }}
                    className={`w-8 h-8 rounded-full border-2 shrink-0 cursor-pointer ${
                      selectedClip.text?.color === col ? 'border-[#f24957] scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>

              <TouchSlider
                label={t(lang, 'fontSize')}
                value={selectedClip.text.fontSize}
                min={24}
                max={130}
                unit="px"
                onChange={(v) => patch((c) => (c.text ? { ...c, text: { ...c.text, fontSize: v } } : c))}
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'strokeWidth')}
                value={selectedClip.text.strokeWidth}
                min={0}
                max={10}
                unit="px"
                onChange={(v) => patch((c) => (c.text ? { ...c, text: { ...c.text, strokeWidth: v } } : c))}
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'bgOpacity')}
                value={Math.round(selectedClip.text.backgroundOpacity * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) =>
                  patch((c) => (c.text ? { ...c, text: { ...c.text, backgroundOpacity: v / 100 } } : c))
                }
                onCommit={() => patch((c) => c, true)}
              />

              <button
                type="button"
                onClick={() =>
                  patch((c) => (c.text ? { ...c, text: { ...c.text, glow: !c.text.glow } } : c), true)
                }
                className={`w-full min-h-[42px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                  selectedClip.text.glow
                    ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                    : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span>{t(lang, 'textGlow')}</span>
              </button>

              <div className="grid grid-cols-3 gap-2" dir="ltr">
                {(
                  [
                    ['left', <AlignLeft key="l" className="w-4 h-4" />],
                    ['center', <AlignCenter key="c" className="w-4 h-4" />],
                    ['right', <AlignRight key="r" className="w-4 h-4" />],
                  ] as const
                ).map(([align, icon]) => (
                  <button
                    key={align}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.text ? { ...c, text: { ...c.text, align } } : c), true)
                    }
                    className={`min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer ${
                      selectedClip.text?.align === align
                        ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {icon}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['none', t(lang, 'animNone')],
                    ['fade', t(lang, 'animFade')],
                    ['pop', t(lang, 'animPop')],
                    ['bounce', t(lang, 'animBounce')],
                    ['slide-up', t(lang, 'animSlideUp')],
                    ['slide-down', t(lang, 'animSlideDown')],
                    ['typewriter', t(lang, 'animTypewriter')],
                    ['pulse', t(lang, 'animPulse')],
                    ['glitch', t(lang, 'animGlitch')],
                  ] as [TextAnimation, string][]
                ).map(([anim, label]) => (
                  <button
                    key={anim}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.text ? { ...c, text: { ...c.text, animation: anim } } : c), true)
                    }
                    className={`min-h-[58px] p-2 rounded-xl border text-[11px] flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                      selectedClip.text?.animation === anim
                        ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957] font-semibold'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                    }`}
                  >
                    <TextAnimPreviewBadge anim={anim} />
                    <span className="truncate max-w-full">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {sheet === 'inspector' && selectedClip && selectedClip.kind === 'sticker' && selectedClip.sticker && (
            <div className="space-y-4">
              <p className="text-[11px] text-neutral-400 bg-white/[0.04] border border-white/[0.07] rounded-xl px-3 py-2">
                {t(lang, 'resizeHint')}
              </p>
              <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar py-1">
                {SWATCHES.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.sticker ? { ...c, sticker: { ...c.sticker, accentColor: col } } : c), true)
                    }
                    style={{ backgroundColor: col }}
                    className={`w-8 h-8 rounded-full border-2 shrink-0 cursor-pointer ${
                      selectedClip.sticker?.accentColor === col ? 'border-[#f24957] scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>
              <TouchSlider
                label={t(lang, 'scale')}
                value={Math.round(selectedClip.scale * 100)}
                min={25}
                max={350}
                unit="%"
                onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'rotation')}
                value={selectedClip.rotation}
                min={-180}
                max={180}
                unit="°"
                onChange={(v) => patch((c) => ({ ...c, rotation: v }))}
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'opacity')}
                value={Math.round(selectedClip.opacity * 100)}
                min={10}
                max={100}
                unit="%"
                onChange={(v) => patch((c) => ({ ...c, opacity: v / 100 }))}
                onCommit={() => patch((c) => c, true)}
              />
            </div>
          )}

          {sheet === 'inspector' && selectedClip && selectedClip.kind === 'audio' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <TouchSlider
                  label={t(lang, 'volume')}
                  value={Math.round(selectedClip.volume * 100)}
                  min={0}
                  max={200}
                  unit="%"
                  onChange={(v) => patch((c) => ({ ...c, volume: v / 100 }))}
                  onCommit={() => patch((c) => c, true)}
                />
                <TouchSlider
                  label={t(lang, 'fadeIn')}
                  value={selectedClip.fadeIn}
                  min={0}
                  max={4}
                  step={0.1}
                  unit="s"
                  onChange={(v) => patch((c) => ({ ...c, fadeIn: v }))}
                  onCommit={() => patch((c) => c, true)}
                />
                <TouchSlider
                  label={t(lang, 'fadeOut')}
                  value={selectedClip.fadeOut}
                  min={0}
                  max={4}
                  step={0.1}
                  unit="s"
                  onChange={(v) => patch((c) => ({ ...c, fadeOut: v }))}
                  onCommit={() => patch((c) => c, true)}
                />
                <TouchSlider
                  label={t(lang, 'speed')}
                  value={selectedClip.speed}
                  min={0.5}
                  max={2}
                  step={0.1}
                  unit="x"
                  onChange={(v) => patch((c) => ({ ...c, speed: v }))}
                  onCommit={() => patch((c) => c, true)}
                />
              </div>

              {renderAudioDspSection()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

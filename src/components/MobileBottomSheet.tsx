import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AudioWaveform,
  Camera,
  Check,
  Film,
  FlipHorizontal,
  FlipVertical,
  Image as ImageIcon,
  Mic,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ARABIC_TEXT_STYLE_PRESETS,
  ASPECT_RATIO_OPTIONS,
  BG_SWATCH_COLORS,
  BUILTIN_AUDIO_ASSETS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_AUDIO_FX,
  FILTER_PRESETS,
  MASK_PRESETS,
  STICKER_PRESETS,
  TEXT_FONT_OPTIONS,
  TEXT_PRESET_TEMPLATES,
  TRANSITION_PRESETS,
  VIDEO_EFFECT_PRESETS,
  VOICE_EFFECT_OPTIONS,
} from '../data/presets';
import { containsArabicText } from '../engine/arabicFonts';
import { audioEngine } from '../engine/audioSynth';
import { applyClipSpeed, CLIP_SPEED_PRESETS } from '../engine/mediaUtils';
import {
  requestMicrophonePermission,
  requestPhoneMediaPermissions,
  triggerHaptic,
} from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  CanvasBgMode,
  EditorProject,
  FilterCategory,
  Language,
  MediaAsset,
  MotionPreset,
  StickerCategory,
  StickerType,
  TextAnimation,
  TextFontFamily,
  TimelineClip,
  TransitionCategory,
  TransitionType,
} from '../types/editor';
import { AutoCaptionsPanel, CaptionSegment, CaptionStyleId } from './AutoCaptionsPanel';
import { StickerIcon, TextAnimPreviewBadge, TransitionPreviewThumb } from './EffectPreviews';

export type EffectsCategoryTab = 'all' | 'video' | 'body' | 'photo' | 'ai';

export type MobileSheetType =
  | null
  | 'media'
  | 'overlay_media'
  | 'replace_media'
  | 'audio'
  | 'audio_sfx'
  | 'record'
  | 'text_to_audio'
  | 'text'
  | 'text_template'
  | 'text_fx'
  | 'captions'
  | 'filters'
  | 'adjust'
  | 'transitions'
  | 'animations'
  | 'effects'
  | 'stickers'
  | 'format'
  | 'background'
  | 'remove_bg'
  | 'cover'
  | 'speed'
  | 'volume'
  | 'crop'
  | 'transform'
  | 'opacity'
  | 'mask'
  | 'retouch'
  | 'motion_blur'
  | 'beats'
  | 'audio_fx'
  | 'inspector';

interface MobileBottomSheetProps {
  sheet: MobileSheetType;
  effectsInitialTab?: EffectsCategoryTab;
  audioFxFocus?: 'noise' | 'effects';
  lang: Language;
  project: EditorProject;
  uploadedAssets: MediaAsset[];
  selectedClip: TimelineClip | null;
  currentTime: number;
  onSeek?: (time: number) => void;
  onCaptureCover?: () => string | null;
  onSetCoverImage?: (file: File) => Promise<string | null>;
  onClose: () => void;
  onImportFiles: (
    files: FileList | null,
    autoAddToTimeline?: boolean,
    targetTrack?: 'video' | 'pip'
  ) => void;
  onReplaceClipWithFiles: (files: FileList | null) => void;
  onReplaceClipWithAsset: (asset: MediaAsset) => void;
  onAddRecordedAudio: (blob: Blob) => void;
  onAddTtsAudio: (text: string, speechLang: 'ar' | 'en' | 'fr', tone?: 'neutral' | 'deep' | 'bright') => void;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onAddMediaAsPip: (asset: MediaAsset) => void;
  onAddTextPreset: (templateId: string, customContent?: string) => void;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  onAddSticker: (type: StickerType) => void;
  onImportCustomSticker?: (file: File) => void;
  onAddTimelineEffect?: (effectId: string, intensity?: number) => void;
  onApplyFilter: (filterId: string) => void;
  onApplyTransition: (transition: TransitionType) => void;
  onApplyTransitionToAll?: (transition: TransitionType, duration: number) => void;
  onSwitchSheet?: (sheet: MobileSheetType) => void;
  onChangeTransitionDuration: (duration: number) => void;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeFps: (fps: 30 | 60) => void;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit?: boolean) => void;
  onApplyBackgroundToAll: (
    fitMode: 'contain' | 'cover',
    canvasBg: CanvasBgMode,
    customBgColor?: string
  ) => void;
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
  effectsInitialTab = 'all',
  audioFxFocus = 'noise',
  lang,
  project,
  uploadedAssets,
  selectedClip,
  currentTime,
  onSeek,
  onCaptureCover,
  onSetCoverImage,
  onClose,
  onImportFiles,
  onReplaceClipWithFiles,
  onReplaceClipWithAsset,
  onAddRecordedAudio,
  onAddTtsAudio,
  onAddMediaToTimeline,
  onAddMediaAsPip,
  onAddTextPreset,
  onAddCaptions,
  onAddSticker,
  onImportCustomSticker,
  onAddTimelineEffect,
  onApplyFilter,
  onApplyTransition,
  onApplyTransitionToAll,
  onChangeTransitionDuration,
  onChangeAspectRatio,
  onChangeFps,
  onUpdateClip,
  onApplyBackgroundToAll,
  onSwitchSheet,
}: MobileBottomSheetProps) {
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const stickerPngInputRef = useRef<HTMLInputElement | null>(null);
  const [previewAudioId, setPreviewAudioId] = useState<string | null>(null);
  const [mediaGalleryTab, setMediaGalleryTab] = useState<'video' | 'image'>('video');
  const [inspectorTab, setInspectorTab] = useState<'basic' | 'color' | 'motion'>('basic');
  const [animTab, setAnimTab] = useState<'motion' | 'transitions'>('motion');
  const [effectsTab, setEffectsTab] = useState<EffectsCategoryTab>(effectsInitialTab);
  const [effectTargetMode, setEffectTargetMode] = useState<'clip' | 'timeline'>('clip');
  const [timelineFxIntensity, setTimelineFxIntensity] = useState<number>(75);
  const [filterCat, setFilterCat] = useState<'all' | FilterCategory>('all');
  const [transitionCat, setTransitionCat] = useState<'all' | TransitionCategory>('all');
  const [stickerCat, setStickerCat] = useState<'all' | StickerCategory>('all');
  const [liveFilterFrame, setLiveFilterFrame] = useState<string | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [customTextDraft, setCustomTextDraft] = useState('');
  const [ttsText, setTtsText] = useState('');
  const [ttsLang, setTtsLang] = useState<'ar' | 'en' | 'fr'>(lang === 'ar' ? 'ar' : 'en');
  const [ttsTone, setTtsTone] = useState<'neutral' | 'deep' | 'bright'>('neutral');
  const [beatSensitivity, setBeatSensitivity] = useState<'low' | 'medium' | 'high'>('medium');
  const [detectingBeats, setDetectingBeats] = useState(false);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    setEffectsTab(effectsInitialTab);
  }, [effectsInitialTab, sheet]);

  useEffect(() => {
    if (sheet === 'filters') {
      const snap = onCaptureCover?.() || null;
      if (snap) setLiveFilterFrame(snap);
    }
  }, [sheet, selectedClip?.id, onCaptureCover]);

  useEffect(() => {
    if (!isRecordingVoice) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecordingVoice]);

  if (!sheet) return null;

  const titles: Record<Exclude<MobileSheetType, null>, string> = {
    media: t(lang, 'tabMedia'),
    overlay_media: t(lang, 'capOverlay'),
    replace_media: t(lang, 'capReplace'),
    audio: t(lang, 'tabAudio'),
    audio_sfx: t(lang, 'capSoundFx'),
    record: t(lang, 'capRecord'),
    text_to_audio: t(lang, 'capTextToAudio'),
    text: t(lang, 'tabText'),
    text_template: t(lang, 'capTextTemplate'),
    text_fx: t(lang, 'capTextFx'),
    captions: t(lang, 'captionsTitle'),
    filters: t(lang, 'tabFilters'),
    adjust: t(lang, 'capAdjust'),
    transitions: t(lang, 'tabTransitions'),
    animations: t(lang, 'capAnimations'),
    effects: t(lang, 'capEffects'),
    stickers: t(lang, 'tabStickers'),
    format: t(lang, 'capAspectRatio'),
    background: t(lang, 'capBackground'),
    remove_bg: t(lang, 'capRemoveBg'),
    cover: t(lang, 'capCover'),
    speed: t(lang, 'capSpeed'),
    volume: t(lang, 'capVolume'),
    crop: t(lang, 'capCrop'),
    transform: t(lang, 'capTransform'),
    opacity: t(lang, 'capOpacity'),
    mask: t(lang, 'capMask'),
    retouch: t(lang, 'capRetouch'),
    motion_blur: t(lang, 'capMotionBlur'),
    beats: t(lang, 'capBeats'),
    audio_fx: audioFxFocus === 'effects' ? t(lang, 'capAudioEffects') : t(lang, 'audioFiltersTitle'),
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

  // Resolve target visual clip (selected clip or active clip at playhead)
  const activeVisualClip =
    (selectedClip && (selectedClip.track === 'video' || selectedClip.track === 'pip') ? selectedClip : null) ||
    project.clips.find(
      (c) => (c.track === 'video' || c.track === 'pip') && currentTime >= c.start && currentTime < c.start + c.duration
    ) ||
    project.clips.find((c) => c.track === 'video' || c.track === 'pip') ||
    null;

  const patchVisual = (updater: (c: TimelineClip) => TimelineClip, commit = false) => {
    if (!activeVisualClip) return;
    onUpdateClip(activeVisualClip.id, updater, commit);
  };

  const filteredStickers =
    stickerCat === 'all'
      ? STICKER_PRESETS
      : STICKER_PRESETS.filter((s) => s.category === stickerCat);

  const renderAudioDspSection = (preferEffectsFirst = false) => {
    if (!selectedClip) return null;
    const fx = selectedClip.audioFx || DEFAULT_AUDIO_FX;
    const denoiseStrength = fx.denoiseStrength ?? 82;

    const noiseControlsBlock = (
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
    );

    const voiceEffectsBlock = (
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
    );

    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <AudioWaveform className="w-4 h-4 text-[#f24957]" />
          <span>{preferEffectsFirst ? t(lang, 'capAudioEffects') : t(lang, 'audioFiltersTitle')}</span>
        </div>

        {preferEffectsFirst ? (
          <>
            {voiceEffectsBlock}
            {noiseControlsBlock}
          </>
        ) : (
          <>
            {noiseControlsBlock}
            {voiceEffectsBlock}
          </>
        )}
      </div>
    );
  };

  const renderColorAdjustSliders = (clip: TimelineClip, updater: (u: (c: TimelineClip) => TimelineClip, commit?: boolean) => void) => (
    <div className="space-y-2.5">
      <TouchSlider
        label={t(lang, 'brightness')}
        value={clip.adjustments.brightness}
        min={-60}
        max={60}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, brightness: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'contrast')}
        value={clip.adjustments.contrast}
        min={-60}
        max={60}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, contrast: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'saturation')}
        value={clip.adjustments.saturation}
        min={-100}
        max={100}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, saturation: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'exposure')}
        value={clip.adjustments.exposure || 0}
        min={-60}
        max={60}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, exposure: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'highlights')}
        value={clip.adjustments.highlights || 0}
        min={-60}
        max={60}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, highlights: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'shadows')}
        value={clip.adjustments.shadows || 0}
        min={-60}
        max={60}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, shadows: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'sharpness')}
        value={clip.adjustments.sharpness || 0}
        min={0}
        max={100}
        unit="%"
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, sharpness: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'warmth')}
        value={clip.adjustments.warmth}
        min={-60}
        max={80}
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, warmth: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'hue')}
        value={clip.adjustments.hue || 0}
        min={-180}
        max={180}
        unit="°"
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, hue: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'vignette')}
        value={clip.adjustments.vignette || 0}
        min={0}
        max={100}
        unit="%"
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, vignette: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'fadeMatte')}
        value={clip.adjustments.fade || 0}
        min={0}
        max={60}
        unit="%"
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, fade: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <TouchSlider
        label={t(lang, 'blur')}
        value={clip.adjustments.blur}
        min={0}
        max={16}
        step={0.5}
        unit="px"
        onChange={(v) => updater((c) => ({ ...c, adjustments: { ...c.adjustments, blur: v } }))}
        onCommit={() => updater((c) => c, true)}
      />
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          updater((c) => ({ ...c, filterId: 'none', adjustments: { ...DEFAULT_ADJUSTMENTS } }), true);
        }}
        className="w-full min-h-[44px] rounded-xl bg-[#1a1e28] border border-white/10 text-xs text-neutral-300 flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>{t(lang, 'resetAll')}</span>
      </button>
    </div>
  );

  const isMediaSheet = sheet === 'media' || sheet === 'overlay_media' || sheet === 'replace_media';

  const handlePreviewSpeech = () => {
    const trimmed = ttsText.trim();
    if (!trimmed || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(trimmed);
      utt.lang = ttsLang === 'ar' ? 'ar-SA' : ttsLang === 'fr' ? 'fr-FR' : 'en-US';
      utt.pitch = ttsTone === 'deep' ? 0.78 : ttsTone === 'bright' ? 1.24 : 1.0;
      window.speechSynthesis.speak(utt);
    } catch {
      // ignore speech synthesis issues on older WebViews
    }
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
          {isMediaSheet && (
            <>
              <input
                ref={videoInputRef}
                type="file"
                multiple={sheet !== 'replace_media'}
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  if (sheet === 'replace_media') {
                    onReplaceClipWithFiles(e.target.files);
                  } else {
                    onImportFiles(e.target.files, true, sheet === 'overlay_media' ? 'pip' : 'video');
                  }
                  e.target.value = '';
                  onClose();
                }}
              />
              <input
                ref={photoInputRef}
                type="file"
                multiple={sheet !== 'replace_media'}
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  if (sheet === 'replace_media') {
                    onReplaceClipWithFiles(e.target.files);
                  } else {
                    onImportFiles(e.target.files, true, sheet === 'overlay_media' ? 'pip' : 'video');
                  }
                  e.target.value = '';
                  onClose();
                }}
              />

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e1015] border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setMediaGalleryTab('video')}
                  className={`min-h-[42px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mediaGalleryTab === 'video'
                      ? 'bg-[#d92b3a] text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  <Film className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'الفيديوهات' : 'Videos'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaGalleryTab('image')}
                  className={`min-h-[42px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mediaGalleryTab === 'image'
                      ? 'bg-[#d92b3a] text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'الصور' : 'Photos'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={async () => {
                  await requestPhoneMediaPermissions();
                  if (mediaGalleryTab === 'video') {
                    videoInputRef.current?.click();
                  } else {
                    photoInputRef.current?.click();
                  }
                }}
                className="w-full min-h-[52px] px-4 rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
              >
                {sheet === 'replace_media' ? (
                  <RefreshCw className="w-4 h-4 shrink-0" />
                ) : mediaGalleryTab === 'video' ? (
                  <Film className="w-4 h-4 shrink-0" />
                ) : (
                  <ImageIcon className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {mediaGalleryTab === 'video'
                    ? t(lang, 'homeImportVideos')
                    : t(lang, 'homeImportPhotos')}
                </span>
              </button>

              {(() => {
                const filteredMedia = uploadedAssets.filter((a) =>
                  mediaGalleryTab === 'video' ? a.kind === 'video' : a.kind === 'image'
                );
                if (filteredMedia.length === 0) {
                  return (
                    <div className="rounded-2xl bg-[#161922] border border-white/[0.06] p-6 text-center text-xs text-neutral-400">
                      {mediaGalleryTab === 'video'
                        ? lang === 'ar'
                          ? 'اضغط بالأعلى لاختيار فيديوهات من معرض هاتفك.'
                          : 'Tap above to pick videos from your phone gallery.'
                        : lang === 'ar'
                          ? 'اضغط بالأعلى لاختيار صور من معرض هاتفك.'
                          : 'Tap above to pick photos from your phone gallery.'}
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-neutral-300">
                      {t(lang, 'uploadedTitle')}
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                      {filteredMedia.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => {
                            if (sheet === 'replace_media') {
                              onReplaceClipWithAsset(asset);
                            } else if (sheet === 'overlay_media') {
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
                                {asset.kind === 'video' ? (
                                  <Film className="w-5 h-5 text-neutral-500" />
                                ) : (
                                  <ImageIcon className="w-5 h-5 text-neutral-500" />
                                )}
                              </div>
                            )}
                            {asset.kind === 'video' && (
                              <span className="absolute bottom-1 end-1 text-[10px] font-mono-tabular text-white bg-black/60 px-1 rounded">
                                {asset.duration.toFixed(1)}s
                              </span>
                            )}
                          </div>
                          <div className="px-2 py-1.5 text-[11px] text-neutral-200 truncate">
                            {asset.name}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {(sheet === 'audio' || sheet === 'audio_sfx') && (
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
              {sheet === 'audio' && (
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
              )}

              <div className="space-y-2">
                {(sheet === 'audio_sfx'
                  ? BUILTIN_AUDIO_ASSETS.filter((a) => a.id.startsWith('sfx-'))
                  : [...uploadedAssets.filter((a) => a.kind === 'audio'), ...BUILTIN_AUDIO_ASSETS]
                ).map((asset) => {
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
                })}
              </div>
            </>
          )}

          {sheet === 'record' && (
            <div className="space-y-4 py-1">
              <div className="rounded-2xl bg-[#1a1e28] border border-white/10 p-5 flex flex-col items-center text-center gap-3">
                <div
                  className={`w-16 h-16 rounded-full flex items-center justify-center transition-all ${
                    isRecordingVoice
                      ? 'bg-rose-600/25 border-2 border-rose-400 text-rose-400 animate-pulse scale-105'
                      : 'bg-[#d92b3a]/18 border border-[#f24957]/40 text-[#f24957]'
                  }`}
                >
                  <Mic className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-white">{t(lang, 'recordVoiceTitle')}</h4>
                  <p className="text-xs text-neutral-400 max-w-xs">
                    {isRecordingVoice ? t(lang, 'recordTapToStop') : t(lang, 'recordStartHint')}
                  </p>
                </div>
                {isRecordingVoice && (
                  <div
                    dir="ltr"
                    className="px-3.5 py-1 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-300 font-mono-tabular text-sm font-extrabold"
                  >
                    {String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:
                    {String(recordSeconds % 60).padStart(2, '0')}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void toggleVoiceRecording()}
                  className={`w-full min-h-[52px] rounded-2xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform ${
                    isRecordingVoice
                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                      : 'bg-[#d92b3a] hover:bg-[#ec3a49] text-white'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  <span>{isRecordingVoice ? t(lang, 'stopVoiceover') : t(lang, 'recordVoiceover')}</span>
                </button>
              </div>
            </div>
          )}

          {sheet === 'text_to_audio' && (
            <div className="space-y-3">
              <textarea
                rows={3}
                value={ttsText}
                onChange={(e) => setTtsText(e.target.value)}
                placeholder={t(lang, 'ttsSpeakPlaceholder')}
                className="w-full rounded-2xl bg-[#0e1015] border border-white/12 focus:border-[#f24957] focus:outline-none p-3 text-sm text-white"
              />
              <div className="grid grid-cols-3 gap-2" dir="ltr">
                {(
                  [
                    ['ar', 'العربية'],
                    ['en', 'English'],
                    ['fr', 'Français'],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setTtsLang(code)}
                    className={`min-h-[40px] rounded-xl border text-xs font-bold cursor-pointer ${
                      ttsLang === code
                        ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-neutral-400 block">
                  {t(lang, 'ttsToneLabel')}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['neutral', t(lang, 'ttsToneNeutral')],
                      ['deep', t(lang, 'ttsToneDeep')],
                      ['bright', t(lang, 'ttsToneBright')],
                    ] as const
                  ).map(([toneId, label]) => (
                    <button
                      key={toneId}
                      type="button"
                      onClick={() => setTtsTone(toneId)}
                      className={`min-h-[38px] rounded-xl border text-xs font-bold cursor-pointer ${
                        ttsTone === toneId
                          ? 'bg-[#22d3ee]/16 border-[#22d3ee] text-[#22d3ee]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePreviewSpeech}
                  disabled={!ttsText.trim()}
                  className="min-h-[48px] rounded-2xl bg-[#1a1e28] border border-white/12 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4 text-sky-400" />
                  <span>{t(lang, 'ttsPreviewBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={!ttsText.trim()}
                  onClick={() => {
                    onAddTtsAudio(ttsText.trim(), ttsLang, ttsTone);
                    setTtsText('');
                    onClose();
                  }}
                  className="min-h-[48px] rounded-2xl bg-[#d92b3a] text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t(lang, 'ttsAddTrack')}</span>
                </button>
              </div>
            </div>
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
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  autoFocus
                  dir={containsArabicText(customTextDraft) || lang === 'ar' ? 'rtl' : 'ltr'}
                  value={customTextDraft}
                  onChange={(e) => setCustomTextDraft(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب النص الذي تريد إضافته...' : 'Type the text you want to add...'}
                  className="flex-1 min-h-[48px] rounded-2xl bg-[#0e1015] border border-white/15 focus:border-[#f24957] focus:outline-none px-3.5 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    onAddTextPreset('heading', customTextDraft.trim() || undefined);
                    setCustomTextDraft('');
                    onClose();
                  }}
                  className="min-h-[48px] px-4 rounded-2xl bg-[#d92b3a] text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t(lang, 'mobileAddClip')}</span>
                </button>
              </div>

              {onSwitchSheet && (
                <button
                  type="button"
                  onClick={() => onSwitchSheet('captions')}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-[#d92b3a]/20 via-[#f24957]/12 to-[#181b23] border border-[#f24957]/35 hover:border-[#f24957] flex items-center justify-between gap-2.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0 text-start">
                    <span className="w-9 h-9 rounded-xl bg-[#d92b3a]/25 text-[#f24957] flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">
                        {t(lang, 'captionsAiQuickBanner')}
                      </div>
                      <div className="text-[10px] text-neutral-400 truncate mt-0.5">
                        {t(lang, 'captionsAiQuickDesc')}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-[#f24957] bg-[#d92b3a]/15 px-2 py-1 rounded-lg shrink-0">
                    AI
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                {TEXT_PRESET_TEMPLATES.slice(0, 6).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      onAddTextPreset(tpl.id, customTextDraft.trim() || undefined);
                      setCustomTextDraft('');
                      onClose();
                    }}
                    className="min-h-[54px] px-3 py-2 rounded-xl bg-[#1a1e28] border border-white/[0.08] active:border-[#f24957] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span
                      className="text-xs font-bold truncate"
                      style={{ color: tpl.style.color, fontFamily: tpl.style.fontFamily }}
                    >
                      {t(lang, tpl.labelKey)}
                    </span>
                    <Plus className="w-3.5 h-3.5 text-[#f24957] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {sheet === 'text_template' && (
            <div className="space-y-2.5">
              {TEXT_PRESET_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onAddTextPreset(tpl.id, customTextDraft.trim() || undefined);
                    setCustomTextDraft('');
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

          {sheet === 'text_fx' && (
            <div className="space-y-3">
              {selectedClip?.kind === 'text' && selectedClip.text ? (
                <>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ARABIC_TEXT_STYLE_PRESETS.map((preset) => {
                      const active = selectedClip.text?.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            patch(
                              (c) =>
                                c.text
                                  ? {
                                      ...c,
                                      text: {
                                        ...c.text,
                                        ...preset.patch,
                                        presetId: preset.id,
                                      },
                                    }
                                  : c,
                              true
                            )
                          }
                          className={`min-h-[46px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                            active
                              ? 'border-[#f24957] bg-[#f24957]/12'
                              : 'border-white/10 bg-[#1a1e28]'
                          }`}
                        >
                          <span
                            dir="rtl"
                            className="px-2 py-0.5 rounded-full text-xs font-extrabold leading-tight"
                            style={{
                              backgroundColor: preset.previewBg,
                              color: preset.previewText,
                              WebkitTextStroke: preset.previewBorder
                                ? `0.7px ${preset.previewBorder}`
                                : undefined,
                            }}
                          >
                            أب
                          </span>
                          <span className="text-[10px] text-neutral-300 truncate max-w-full">
                            {lang === 'ar' ? preset.labelAr : preset.labelEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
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
                    <label
                      title={lang === 'ar' ? 'اختر لوناً مخصصاً' : 'Custom color'}
                      className="w-8 h-8 rounded-full border-2 border-dashed border-white/40 shrink-0 cursor-pointer overflow-hidden relative flex items-center justify-center text-[10px] font-bold text-white"
                      style={{ backgroundColor: selectedClip.text.color }}
                    >
                      <input
                        type="color"
                        value={selectedClip.text.color}
                        onChange={(e) =>
                          patch(
                            (c) => (c.text ? { ...c, text: { ...c.text, color: e.target.value } } : c),
                            true
                          )
                        }
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                      />
                      +
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['rtl', 'ltr'] as const).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() =>
                          patch((c) => (c.text ? { ...c, text: { ...c.text, direction: dir } } : c), true)
                        }
                        className={`min-h-[38px] rounded-xl border text-xs font-bold cursor-pointer ${
                          (selectedClip.text?.direction ??
                            (containsArabicText(selectedClip.text?.content || '') ? 'rtl' : 'ltr')) ===
                          dir
                            ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                            : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                        }`}
                      >
                        {dir === 'rtl'
                          ? lang === 'ar'
                            ? 'يمين ← يسار (RTL)'
                            : 'RTL (Arabic)'
                          : lang === 'ar'
                          ? 'يسار → يمين (LTR)'
                          : 'LTR'}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['none', lang === 'ar' ? 'بدون خلفية' : 'No BG'],
                        ['box', lang === 'ar' ? 'مربع' : 'Box'],
                        ['pill', lang === 'ar' ? 'كبسولة' : 'Pill'],
                      ] as const
                    ).map(([bgStyle, label]) => (
                      <button
                        key={bgStyle}
                        type="button"
                        onClick={() =>
                          patch(
                            (c) =>
                              c.text
                                ? {
                                    ...c,
                                    text: {
                                      ...c.text,
                                      backgroundStyle: bgStyle,
                                      backgroundOpacity:
                                        bgStyle === 'none'
                                          ? 0
                                          : c.text.backgroundOpacity > 0.05
                                          ? c.text.backgroundOpacity
                                          : 0.72,
                                    },
                                  }
                                : c,
                            true
                          )
                        }
                        className={`min-h-[36px] rounded-xl border text-[11px] font-semibold cursor-pointer ${
                          (selectedClip.text?.backgroundStyle ??
                            ((selectedClip.text?.backgroundOpacity ?? 0) > 0.05 ? 'box' : 'none')) ===
                          bgStyle
                            ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                            : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <TouchSlider
                    label={lang === 'ar' ? 'ظل النص' : 'Drop Shadow'}
                    value={selectedClip.text.shadowBlur ?? 10}
                    min={0}
                    max={28}
                    unit="px"
                    onChange={(v) =>
                      patch(
                        (c) =>
                          c.text
                            ? {
                                ...c,
                                text: {
                                  ...c.text,
                                  glow: false,
                                  shadowBlur: v,
                                  shadowOffsetY: Math.round(v * 0.3),
                                  shadowColor: c.text.shadowColor || 'rgba(0,0,0,0.8)',
                                },
                              }
                            : c
                      )
                    }
                    onCommit={() => patch((c) => c, true)}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patch((c) => (c.text ? { ...c, text: { ...c.text, glow: !c.text.glow } } : c), true)
                    }
                    className={`w-full min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                      selectedClip.text.glow
                        ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{t(lang, 'textGlow')}</span>
                  </button>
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
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {TEXT_PRESET_TEMPLATES.filter((tItem) =>
                    ['redfox-neon', 'gold-cinema', 'glitch-title', 'breaking-news'].includes(tItem.id)
                  ).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        onAddTextPreset(tpl.id);
                        onClose();
                      }}
                      className="min-h-[70px] p-3 rounded-2xl bg-[#1a1e28] border border-white/10 flex flex-col items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <TextAnimPreviewBadge anim={tpl.style.animation} />
                      <span className="text-[11px] font-semibold text-white">{t(lang, tpl.labelKey)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {sheet === 'filters' && (() => {
            const visibleFilters =
              filterCat === 'all'
                ? FILTER_PRESETS
                : FILTER_PRESETS.filter((f) => f.id === 'none' || f.category === filterCat);
            const filterThumb = liveFilterFrame || activeVisualClip?.thumbnail || '';
            const currentFilterIntensity = activeVisualClip?.filterIntensity ?? 100;
            return (
              <div className="space-y-3">
                {/* Filter Intensity Slider + Quick Manual Adjust Button */}
                {activeVisualClip && (
                  <div className="p-2.5 rounded-2xl bg-[#161923] border border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-neutral-300">
                        {t(lang, 'filterIntensity')}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono-tabular font-bold text-[#f24957]">
                          {activeVisualClip.filterId === 'none' ? '0%' : `${Math.round(currentFilterIntensity)}%`}
                        </span>
                        {onSwitchSheet && (
                          <button
                            type="button"
                            onClick={() => onSwitchSheet('adjust')}
                            className="px-2.5 py-1 rounded-lg bg-white/[0.07] border border-white/10 text-[11px] font-semibold text-neutral-200 cursor-pointer active:scale-95 transition-transform"
                          >
                            {t(lang, 'manualAdjustBtn')}
                          </button>
                        )}
                      </div>
                    </div>
                    {activeVisualClip.filterId !== 'none' && (
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={currentFilterIntensity}
                        onChange={(e) =>
                          patchVisual((c) => ({ ...c, filterIntensity: Number(e.target.value) }), false)
                        }
                        onPointerUp={() => patchVisual((c) => c, true)}
                        className="studio-slider w-full h-2"
                      />
                    )}
                  </div>
                )}

                {/* Horizontal CapCut-style Category Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      ['all', t(lang, 'filterCatAll')],
                      ['featured', t(lang, 'filterCatFeatured')],
                      ['cinematic', t(lang, 'filterCatCinematic')],
                      ['portrait', t(lang, 'filterCatPortrait')],
                      ['vintage', t(lang, 'filterCatVintage')],
                      ['moody', t(lang, 'filterCatMoody')],
                      ['bw', t(lang, 'filterCatBw')],
                      ['nature', t(lang, 'filterCatNature')],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFilterCat(id)}
                      className={`min-h-[34px] px-3 rounded-xl text-[11px] font-semibold cursor-pointer border whitespace-nowrap shrink-0 transition-colors ${
                        filterCat === id
                          ? 'bg-[#d92b3a]/20 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Live Video Frame Filter Strip Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {visibleFilters.map((f) => {
                    const active = activeVisualClip?.filterId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          onApplyFilter(f.id);
                          if (activeVisualClip && f.id !== 'none' && (activeVisualClip.filterIntensity ?? 100) === 0) {
                            patchVisual((c) => ({ ...c, filterIntensity: 100 }), true);
                          }
                        }}
                        className={`rounded-2xl overflow-hidden border text-start cursor-pointer active:scale-95 transition-transform ${
                          active ? 'border-[#f24957] ring-2 ring-[#f24957]/60' : 'border-white/10'
                        }`}
                      >
                        <div
                          className="h-16 w-full relative bg-[#0d0e11] overflow-hidden"
                          style={{
                            background: f.previewGradient,
                            filter: filterThumb ? undefined : f.cssFilter,
                          }}
                        >
                          {filterThumb && (
                            <img
                              src={filterThumb}
                              alt={lang === 'ar' ? f.nameAr : f.nameEn}
                              referrerPolicy="no-referrer"
                              style={{ filter: f.cssFilter }}
                              className="w-full h-full object-cover"
                            />
                          )}
                          {f.tintColor && f.tintAlpha ? (
                            <div
                              className="absolute inset-0 pointer-events-none mix-blend-overlay"
                              style={{ backgroundColor: f.tintColor, opacity: Math.min(0.65, f.tintAlpha * 3.2) }}
                            />
                          ) : null}
                          {active && (
                            <span className="absolute top-1.5 end-1.5 w-4 h-4 rounded-full bg-[#f24957] text-white flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </div>
                        <div className="px-1.5 py-1.5 bg-[#1a1e28] text-[10.5px] font-semibold text-neutral-100 truncate text-center">
                          {lang === 'ar' ? f.nameAr : f.nameEn}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {sheet === 'adjust' && (
            activeVisualClip ? (
              renderColorAdjustSliders(activeVisualClip, patchVisual)
            ) : (
              <p className="text-xs text-neutral-400 text-center py-6">
                {t(lang, 'selectClipHint')}
              </p>
            )
          )}

          {sheet === 'transitions' && (() => {
            const visibleTransitions =
              transitionCat === 'all'
                ? TRANSITION_PRESETS
                : TRANSITION_PRESETS.filter((tr) => tr.id === 'none' || tr.category === transitionCat);
            const curTr = activeVisualClip?.transitionIn || 'none';
            const curDur = Math.max(0.2, Math.min(1.5, activeVisualClip?.transitionDuration || 0.5));
            return (
              <div className="space-y-3">
                {activeVisualClip && (
                  <div className="space-y-2 p-2.5 rounded-2xl bg-[#161923] border border-white/[0.08]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] text-neutral-400 truncate">
                        {t(lang, 'tapTransitionHint')}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onApplyTransitionToAll && (
                          <button
                            type="button"
                            onClick={() => onApplyTransitionToAll(curTr, curDur)}
                            className="px-2.5 min-h-[30px] rounded-lg bg-[#d92b3a]/20 border border-[#f24957]/55 text-[#ff7c88] text-[11px] font-bold cursor-pointer active:scale-95 transition-transform"
                          >
                            {t(lang, 'applyToAllCuts')}
                          </button>
                        )}
                        {curTr !== 'none' && (
                          <button
                            type="button"
                            onClick={() => onApplyTransition('none')}
                            className="px-2.5 min-h-[30px] rounded-lg bg-white/[0.06] border border-white/15 text-neutral-300 text-[11px] font-semibold cursor-pointer active:scale-95 transition-transform"
                          >
                            {t(lang, 'removeTransition')}
                          </button>
                        )}
                      </div>
                    </div>
                    <TouchSlider
                      label={t(lang, 'transitionDuration')}
                      value={curDur}
                      min={0.2}
                      max={1.5}
                      step={0.05}
                      unit="s"
                      onChange={onChangeTransitionDuration}
                    />
                  </div>
                )}

                {/* Horizontal CapCut-style Transition Category Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      ['all', t(lang, 'trCatAll')],
                      ['basic', t(lang, 'trCatBasic')],
                      ['camera', t(lang, 'trCatCamera')],
                      ['light', t(lang, 'trCatLight')],
                      ['blur', t(lang, 'trCatBlur')],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTransitionCat(id)}
                      className={`min-h-[34px] px-3 rounded-xl text-[11px] font-semibold cursor-pointer border whitespace-nowrap shrink-0 transition-colors ${
                        transitionCat === id
                          ? 'bg-[#d92b3a]/20 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {visibleTransitions.map((tr) => {
                    const active = activeVisualClip?.transitionIn === tr.id;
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
            );
          })()}

          {sheet === 'animations' && (
            activeVisualClip ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e1015]">
                  <button
                    type="button"
                    onClick={() => setAnimTab('motion')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold cursor-pointer ${
                      animTab === 'motion' ? 'bg-[#222733] text-[#f24957]' : 'text-neutral-400'
                    }`}
                  >
                    {t(lang, 'tabMotion')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnimTab('transitions')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold cursor-pointer ${
                      animTab === 'transitions' ? 'bg-[#222733] text-[#f24957]' : 'text-neutral-400'
                    }`}
                  >
                    {t(lang, 'tabTransitions')}
                  </button>
                </div>

                {animTab === 'motion' ? (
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
                        onClick={() => patchVisual((c) => ({ ...c, motion: id }), true)}
                        className={`min-h-[46px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${
                          activeVisualClip.motion === id
                            ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                            : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {TRANSITION_PRESETS.map((tr) => {
                      const active = activeVisualClip.transitionIn === tr.id;
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => onApplyTransition(tr.id)}
                          className={`p-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                            active
                              ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                              : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                          }`}
                        >
                          <TransitionPreviewThumb type={tr.id} active={active} />
                          <span className="text-[11px] font-medium truncate max-w-full">
                            {t(lang, tr.labelKey)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-neutral-400 text-center py-6">{t(lang, 'selectClipHint')}</p>
            )
          )}

          {sheet === 'effects' && (() => {
            const editingEffectSpan = selectedClip?.kind === 'effect' ? selectedClip : null;
            const targetClip = editingEffectSpan || activeVisualClip;
            const isTimelineMode = !editingEffectSpan && effectTargetMode === 'timeline';
            const currentIntensity = editingEffectSpan
              ? editingEffectSpan.effectIntensity ?? 75
              : isTimelineMode
              ? timelineFxIntensity
              : activeVisualClip?.effectIntensity ?? 75;

            return (
              <div className="space-y-3">
                {/* Mode switch: apply effect directly on clip OR stack as independent Timeline Effect Span */}
                {!editingEffectSpan && onAddTimelineEffect && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e1015] border border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setEffectTargetMode('clip');
                      }}
                      className={`min-h-[38px] rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        effectTargetMode === 'clip'
                          ? 'bg-[#222733] text-[#f24957]'
                          : 'text-neutral-400'
                      }`}
                    >
                      {t(lang, 'effectModeClip')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setEffectTargetMode('timeline');
                      }}
                      className={`min-h-[38px] rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        effectTargetMode === 'timeline'
                          ? 'bg-[#222733] text-violet-300'
                          : 'text-neutral-400'
                      }`}
                    >
                      {t(lang, 'effectModeTimeline')}
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      ['all', t(lang, 'stickerCatAll')],
                      ['video', t(lang, 'capVideoEffects')],
                      ['body', t(lang, 'capBodyEffects')],
                      ['photo', t(lang, 'capPhotoEffects')],
                      ['ai', t(lang, 'capAiEffects')],
                    ] as const
                  ).map(([tabId, label]) => (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => setEffectsTab(tabId)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer border whitespace-nowrap shrink-0 ${
                        effectsTab === tabId
                          ? 'bg-[#d92b3a]/20 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(isTimelineMode || (targetClip && targetClip.effectId && targetClip.effectId !== 'none')) && (
                  <TouchSlider
                    label={t(lang, 'effectIntensity')}
                    value={currentIntensity}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={(v) => {
                      if (editingEffectSpan) {
                        onUpdateClip(editingEffectSpan.id, (c) => ({ ...c, effectIntensity: v }), false);
                      } else if (isTimelineMode) {
                        setTimelineFxIntensity(v);
                      } else {
                        patchVisual((c) => ({ ...c, effectIntensity: v }));
                      }
                    }}
                    onCommit={() => {
                      if (editingEffectSpan) {
                        onUpdateClip(editingEffectSpan.id, (c) => c, true);
                      } else if (!isTimelineMode) {
                        patchVisual((c) => c, true);
                      }
                    }}
                  />
                )}

                {targetClip || isTimelineMode ? (
                  <div className="grid grid-cols-3 gap-2">
                    {VIDEO_EFFECT_PRESETS.filter(
                      (ef) =>
                        (!isTimelineMode || ef.id !== 'none') &&
                        (effectsTab === 'all' || ef.id === 'none' || ef.category === effectsTab)
                    ).map((ef) => {
                      const active = !isTimelineMode && (targetClip?.effectId || 'none') === ef.id;
                      return (
                        <button
                          key={ef.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            if (editingEffectSpan) {
                              const label = lang === 'ar' ? ef.nameAr : ef.nameEn;
                              onUpdateClip(
                                editingEffectSpan.id,
                                (c) => ({
                                  ...c,
                                  name: label,
                                  effectId: ef.id,
                                  effectIntensity: c.effectIntensity ?? 75,
                                }),
                                true
                              );
                            } else if (isTimelineMode && onAddTimelineEffect) {
                              onAddTimelineEffect(ef.id, timelineFxIntensity);
                              onClose();
                            } else {
                              patchVisual(
                                (c) => ({
                                  ...c,
                                  effectId: ef.id,
                                  effectIntensity: c.effectIntensity ?? 75,
                                }),
                                true
                              );
                            }
                          }}
                          className={`min-h-[64px] p-2.5 rounded-2xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-transform ${
                            active
                              ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957] ring-1 ring-[#f24957]/50'
                              : isTimelineMode
                              ? 'bg-[#1a1e28] border-violet-400/25 text-neutral-200 active:border-violet-400'
                              : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                          }`}
                        >
                          <div
                            className="w-8 h-8 rounded-xl border border-white/15"
                            style={{ background: ef.previewGradient }}
                          />
                          <span className="text-[11px] font-semibold truncate max-w-full">
                            {lang === 'ar' ? ef.nameAr : ef.nameEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400 text-center py-6">{t(lang, 'selectClipHint')}</p>
                )}
              </div>
            );
          })()}

          {sheet === 'stickers' && (
            <div className="space-y-3">
              {onImportCustomSticker && (
                <>
                  <input
                    ref={stickerPngInputRef}
                    type="file"
                    accept="image/png,image/webp,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onImportCustomSticker(file);
                        onClose();
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => stickerPngInputRef.current?.click()}
                    className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#1a1e28] border border-dashed border-[#f24957]/55 text-[#f24957] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'importPngSticker')}</span>
                  </button>
                </>
              )}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(
                  [
                    ['all', `${t(lang, 'stickerCatAll')} (${STICKER_PRESETS.length})`],
                    ['trending', t(lang, 'stickerCatTrending')],
                    ['arrows', t(lang, 'stickerCatArrows')],
                    ['social', t(lang, 'stickerCatSocial')],
                    ['badges', t(lang, 'stickerCatBadges')],
                    ['emojis', t(lang, 'stickerCatEmojis')],
                    ['frames', t(lang, 'stickerCatFrames')],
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

          {sheet === 'background' && (
            activeVisualClip ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => patchVisual((c) => ({ ...c, fitMode: 'contain' }), true)}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer ${
                      (activeVisualClip.fitMode || 'contain') === 'contain'
                        ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {t(lang, 'fitContain')}
                  </button>
                  <button
                    type="button"
                    onClick={() => patchVisual((c) => ({ ...c, fitMode: 'cover' }), true)}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer ${
                      (activeVisualClip.fitMode || 'contain') === 'cover'
                        ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {t(lang, 'fitCover')}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['black', t(lang, 'bgBlack')],
                      ['blur', t(lang, 'bgBlur')],
                      ['white', t(lang, 'bgWhite')],
                      ['redfox', t(lang, 'bgRedFox')],
                    ] as [CanvasBgMode, string][]
                  ).map(([bg, label]) => (
                    <button
                      key={bg}
                      type="button"
                      onClick={() => patchVisual((c) => ({ ...c, canvasBg: bg }), true)}
                      className={`min-h-[42px] rounded-xl border text-[11px] font-semibold cursor-pointer ${
                        (activeVisualClip.canvasBg || 'black') === bg
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-neutral-300 block">
                    {t(lang, 'customColorLabel')}
                  </span>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                    {BG_SWATCH_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() =>
                          patchVisual((c) => ({ ...c, fitMode: 'contain', canvasBg: 'custom', customBgColor: col }), true)
                        }
                        style={{ backgroundColor: col }}
                        className={`w-9 h-9 rounded-full border-2 shrink-0 cursor-pointer ${
                          activeVisualClip.canvasBg === 'custom' && activeVisualClip.customBgColor === col
                            ? 'border-[#22d3ee] scale-110'
                            : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onApplyBackgroundToAll(
                      activeVisualClip.fitMode || 'contain',
                      activeVisualClip.canvasBg || 'black',
                      activeVisualClip.customBgColor
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-xs font-bold text-white cursor-pointer"
                >
                  {t(lang, 'applyToAllClips')}
                </button>
              </div>
            ) : (
              <p className="text-xs text-neutral-400 text-center py-6">{t(lang, 'selectClipHint')}</p>
            )
          )}

          {sheet === 'speed' && selectedClip && (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-2" dir="ltr">
                {CLIP_SPEED_PRESETS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => patch((c) => applyClipSpeed(c, spd), true)}
                    className={`min-h-[44px] rounded-xl border text-xs font-mono-tabular font-bold cursor-pointer ${
                      Math.abs(selectedClip.speed - spd) < 0.05
                        ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
              <TouchSlider
                label={t(lang, 'speed')}
                value={selectedClip.speed}
                min={0.5}
                max={2}
                step={0.1}
                unit="x"
                onChange={(v) => patch((c) => applyClipSpeed(c, v))}
                onCommit={() => patch((c) => c, true)}
              />
              <div className="flex items-center justify-between text-[11px] text-neutral-400 px-1 font-mono-tabular">
                <span>{lang === 'ar' ? 'المدة بعد التعديل' : 'Clip duration'}</span>
                <span className="text-white font-semibold">{selectedClip.duration.toFixed(2)}s</span>
              </div>
            </div>
          )}

          {sheet === 'volume' && selectedClip && (
            <div className="space-y-3">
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
                value={Math.min(2, selectedClip.fadeIn)}
                min={0}
                max={2}
                step={0.1}
                unit="s"
                onChange={(v) => patch((c) => ({ ...c, fadeIn: v }))}
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'fadeOut')}
                value={Math.min(2, selectedClip.fadeOut)}
                min={0}
                max={2}
                step={0.1}
                unit="s"
                onChange={(v) => patch((c) => ({ ...c, fadeOut: v }))}
                onCommit={() => patch((c) => c, true)}
              />
              <button
                type="button"
                onClick={() => patch((c) => ({ ...c, muted: !c.muted }), true)}
                className={`w-full min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                  selectedClip.muted
                    ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                    : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                }`}
              >
                <VolumeX className="w-4 h-4" />
                <span>
                  {selectedClip.kind === 'video'
                    ? selectedClip.muted
                      ? lang === 'ar'
                        ? 'تم كتم الصوت الأصلي'
                        : 'Original Audio Muted'
                      : lang === 'ar'
                      ? 'كتم الصوت الأصلي'
                      : 'Mute Original Audio'
                    : t(lang, 'muteClipAudio')}
                </span>
              </button>
            </div>
          )}

          {sheet === 'remove_bg' && (
            activeVisualClip ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() =>
                    patchVisual(
                      (c) => ({
                        ...c,
                        chromaKey: {
                          enabled: !(c.chromaKey?.enabled ?? false),
                          color: c.chromaKey?.color || '#00b140',
                          threshold: c.chromaKey?.threshold ?? 38,
                          softness: c.chromaKey?.softness ?? 14,
                        },
                      }),
                      true
                    )
                  }
                  className={`w-full min-h-[50px] px-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    activeVisualClip.chromaKey?.enabled
                      ? 'bg-emerald-500/18 border-emerald-400 text-emerald-300'
                      : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                  }`}
                >
                  <span>{t(lang, 'rmbgEnable')}</span>
                  <span
                    className={`w-9 h-5 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                      activeVisualClip.chromaKey?.enabled
                        ? 'bg-emerald-400 justify-end'
                        : 'bg-white/15 justify-start'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-white shadow" />
                  </span>
                </button>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-neutral-300 block">
                    {t(lang, 'rmbgColorLabel')}
                  </span>
                  <div className="grid grid-cols-5 gap-2">
                    {(
                      [
                        ['#00b140', t(lang, 'rmbgPresetGreen')],
                        ['#0047ab', t(lang, 'rmbgPresetBlue')],
                        ['#080808', t(lang, 'rmbgPresetBlack')],
                        ['#f8fafc', t(lang, 'rmbgPresetWhite')],
                      ] as const
                    ).map(([hex, label]) => {
                      const selected = (activeVisualClip.chromaKey?.color || '#00b140').toLowerCase() === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() =>
                            patchVisual(
                              (c) => ({
                                ...c,
                                chromaKey: {
                                  enabled: true,
                                  color: hex,
                                  threshold: c.chromaKey?.threshold ?? 38,
                                  softness: c.chromaKey?.softness ?? 14,
                                },
                              }),
                              true
                            )
                          }
                          className={`min-h-[48px] px-1.5 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer ${
                            selected
                              ? 'border-[#22d3ee] bg-[#22d3ee]/14 text-white'
                              : 'border-white/10 bg-[#1a1e28] text-neutral-300'
                          }`}
                        >
                          <span
                            className="w-5 h-5 rounded-full border border-white/30"
                            style={{ backgroundColor: hex }}
                          />
                          <span className="text-[9px] font-semibold truncate max-w-full">{label}</span>
                        </button>
                      );
                    })}
                    <label className="min-h-[48px] px-1.5 py-1.5 rounded-xl border border-white/10 bg-[#1a1e28] text-neutral-300 flex flex-col items-center justify-center gap-1 cursor-pointer">
                      <input
                        type="color"
                        value={activeVisualClip.chromaKey?.color || '#00b140'}
                        onChange={(e) =>
                          patchVisual(
                            (c) => ({
                              ...c,
                              chromaKey: {
                                enabled: true,
                                color: e.target.value,
                                threshold: c.chromaKey?.threshold ?? 38,
                                softness: c.chromaKey?.softness ?? 14,
                              },
                            }),
                            true
                          )
                        }
                        className="w-5 h-5 rounded-full border-0 bg-transparent p-0 cursor-pointer"
                      />
                      <span className="text-[9px] font-semibold truncate max-w-full">
                        {t(lang, 'customColorLabel')}
                      </span>
                    </label>
                  </div>
                </div>

                <TouchSlider
                  label={t(lang, 'rmbgThreshold')}
                  value={activeVisualClip.chromaKey?.threshold ?? 38}
                  min={5}
                  max={90}
                  unit="%"
                  onChange={(v) =>
                    patchVisual((c) => ({
                      ...c,
                      chromaKey: {
                        enabled: true,
                        color: c.chromaKey?.color || '#00b140',
                        threshold: v,
                        softness: c.chromaKey?.softness ?? 14,
                      },
                    }))
                  }
                  onCommit={() => patchVisual((c) => c, true)}
                />

                <TouchSlider
                  label={t(lang, 'rmbgSoftness')}
                  value={activeVisualClip.chromaKey?.softness ?? 14}
                  min={2}
                  max={45}
                  unit="%"
                  onChange={(v) =>
                    patchVisual((c) => ({
                      ...c,
                      chromaKey: {
                        enabled: true,
                        color: c.chromaKey?.color || '#00b140',
                        threshold: c.chromaKey?.threshold ?? 38,
                        softness: v,
                      },
                    }))
                  }
                  onCommit={() => patchVisual((c) => c, true)}
                />

                <p className="text-[11px] text-neutral-400 bg-white/[0.04] border border-white/[0.07] rounded-xl px-3 py-2">
                  {t(lang, 'rmbgHint')}
                </p>
              </div>
            ) : (
              <p className="text-xs text-neutral-400 text-center py-6">{t(lang, 'selectClipHint')}</p>
            )
          )}

          {sheet === 'cover' && (
            <div className="space-y-4">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file && onSetCoverImage) {
                    void onSetCoverImage(file);
                  }
                }}
              />
              {(() => {
                const previewCover =
                  project.coverThumbnail ||
                  project.clips.find((c) => c.thumbnail)?.thumbnail ||
                  null;
                return (
                  <div className="rounded-2xl bg-[#0e1015] border border-white/10 p-3 flex flex-col items-center gap-2">
                    <span className="text-[11px] font-semibold text-neutral-400">
                      {t(lang, 'coverPreviewTitle')}
                    </span>
                    <div className="w-36 aspect-[9/16] max-h-44 rounded-xl bg-black border border-white/10 overflow-hidden flex items-center justify-center">
                      {previewCover ? (
                        <img
                          src={previewCover}
                          alt={project.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-7 h-7 text-neutral-600" />
                      )}
                    </div>
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onCaptureCover?.()}
                  className="w-full min-h-[48px] rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{t(lang, 'coverCaptureCurrent')}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await requestPhoneMediaPermissions();
                    coverInputRef.current?.click();
                  }}
                  className="w-full min-h-[48px] rounded-2xl bg-[#1a1e28] border border-white/12 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-[#22d3ee]" />
                  <span>{t(lang, 'coverUploadImage')}</span>
                </button>
              </div>
            </div>
          )}

          {sheet === 'crop' && selectedClip && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-5 gap-1.5" dir="ltr">
                {(
                  [
                    [t(lang, 'cropFree'), { top: 0, right: 0, bottom: 0, left: 0 }],
                    ['1:1', { top: 0, right: 18, bottom: 0, left: 18 }],
                    ['9:16', { top: 0, right: 28, bottom: 0, left: 28 }],
                    ['16:9', { top: 16, right: 0, bottom: 16, left: 0 }],
                    ['4:5', { top: 4, right: 22, bottom: 4, left: 22 }],
                  ] as const
                ).map(([label, preset]) => {
                  const cur = selectedClip.crop || { top: 0, right: 0, bottom: 0, left: 0 };
                  const isActive =
                    cur.top === preset.top &&
                    cur.right === preset.right &&
                    cur.bottom === preset.bottom &&
                    cur.left === preset.left;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => patch((c) => ({ ...c, crop: { ...preset } }), true)}
                      className={`min-h-[40px] rounded-xl border text-xs font-bold cursor-pointer ${
                        isActive
                          ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <TouchSlider
                label={t(lang, 'cropTop')}
                value={selectedClip.crop?.top ?? 0}
                min={0}
                max={40}
                unit="%"
                onChange={(v) =>
                  patch((c) => {
                    const prev = c.crop || { top: 0, right: 0, bottom: 0, left: 0 };
                    const clampedBottom = Math.min(prev.bottom, 80 - v);
                    return { ...c, crop: { ...prev, top: v, bottom: clampedBottom } };
                  })
                }
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'cropBottom')}
                value={selectedClip.crop?.bottom ?? 0}
                min={0}
                max={40}
                unit="%"
                onChange={(v) =>
                  patch((c) => {
                    const prev = c.crop || { top: 0, right: 0, bottom: 0, left: 0 };
                    const clampedTop = Math.min(prev.top, 80 - v);
                    return { ...c, crop: { ...prev, bottom: v, top: clampedTop } };
                  })
                }
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'cropLeft')}
                value={selectedClip.crop?.left ?? 0}
                min={0}
                max={40}
                unit="%"
                onChange={(v) =>
                  patch((c) => {
                    const prev = c.crop || { top: 0, right: 0, bottom: 0, left: 0 };
                    const clampedRight = Math.min(prev.right, 80 - v);
                    return { ...c, crop: { ...prev, left: v, right: clampedRight } };
                  })
                }
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'cropRight')}
                value={selectedClip.crop?.right ?? 0}
                min={0}
                max={40}
                unit="%"
                onChange={(v) =>
                  patch((c) => {
                    const prev = c.crop || { top: 0, right: 0, bottom: 0, left: 0 };
                    const clampedLeft = Math.min(prev.left, 80 - v);
                    return { ...c, crop: { ...prev, right: v, left: clampedLeft } };
                  })
                }
                onCommit={() => patch((c) => c, true)}
              />

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => patch((c) => ({ ...c, rotation: ((c.rotation + 90 + 180) % 360) - 180 }), true)}
                  className="min-h-[42px] rounded-xl border border-white/10 bg-[#1a1e28] text-[11px] text-neutral-200 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => patch((c) => ({ ...c, flipH: !c.flipH }), true)}
                  className={`min-h-[42px] rounded-xl border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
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
                  onClick={() =>
                    patch((c) => ({ ...c, crop: { top: 0, right: 0, bottom: 0, left: 0 } }), true)
                  }
                  className="min-h-[42px] rounded-xl border border-white/10 bg-[#1a1e28] text-[11px] text-neutral-300 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t(lang, 'cropReset')}</span>
                </button>
              </div>
            </div>
          )}

          {sheet === 'transform' && selectedClip && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => patch((c) => ({ ...c, fitMode: 'contain' }), true)}
                  className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                    (selectedClip.fitMode || 'contain') === 'contain'
                      ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                      : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                  }`}
                >
                  {t(lang, 'fitContain')}
                </button>
                <button
                  type="button"
                  onClick={() => patch((c) => ({ ...c, fitMode: 'cover' }), true)}
                  className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                    (selectedClip.fitMode || 'contain') === 'cover'
                      ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                      : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                  }`}
                >
                  {t(lang, 'fitCover')}
                </button>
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
                label={t(lang, 'positionX')}
                value={Math.round((selectedClip.x - 0.5) * 200)}
                min={-100}
                max={100}
                unit="%"
                onChange={(v) => patch((c) => ({ ...c, x: 0.5 + v / 200 }))}
                onCommit={() => patch((c) => c, true)}
              />
              <TouchSlider
                label={t(lang, 'positionY')}
                value={Math.round((selectedClip.y - 0.5) * 200)}
                min={-100}
                max={100}
                unit="%"
                onChange={(v) => patch((c) => ({ ...c, y: 0.5 + v / 200 }))}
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
                        scale: c.track === 'pip' ? 0.48 : 1,
                        x: 0.5,
                        y: c.track === 'pip' ? 0.45 : 0.5,
                        rotation: 0,
                        flipH: false,
                        flipV: false,
                        opacity: 1,
                        fitMode: 'contain',
                        canvasBg: 'black',
                        crop: { top: 0, right: 0, bottom: 0, left: 0 },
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

          {sheet === 'opacity' && selectedClip && (
            <TouchSlider
              label={t(lang, 'opacity')}
              value={Math.round(selectedClip.opacity * 100)}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => patch((c) => ({ ...c, opacity: v / 100 }))}
              onCommit={() => patch((c) => c, true)}
            />
          )}

          {sheet === 'mask' && activeVisualClip && (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-2">
                {MASK_PRESETS.map((m) => {
                  const active = (activeVisualClip.mask?.shape || 'none') === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        patchVisual(
                          (c) => ({
                            ...c,
                            mask: {
                              shape: m.id,
                              scale: c.mask?.scale ?? 0.85,
                            },
                          }),
                          true
                        )
                      }
                      className={`min-h-[54px] px-2 rounded-2xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer ${
                        active
                          ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <span className="truncate max-w-full">{lang === 'ar' ? m.nameAr : m.nameEn}</span>
                    </button>
                  );
                })}
              </div>
              {activeVisualClip.mask && activeVisualClip.mask.shape !== 'none' && (
                <TouchSlider
                  label={t(lang, 'maskScaleLabel')}
                  value={Math.round((activeVisualClip.mask.scale ?? 0.85) * 100)}
                  min={30}
                  max={130}
                  unit="%"
                  onChange={(v) =>
                    patchVisual((c) => ({
                      ...c,
                      mask: { shape: c.mask?.shape || 'circle', scale: v / 100 },
                    }))
                  }
                  onCommit={() => patchVisual((c) => c, true)}
                />
              )}
            </div>
          )}

          {sheet === 'retouch' && activeVisualClip && (
            <TouchSlider
              label={t(lang, 'retouchLabel')}
              value={activeVisualClip.retouch ?? 0}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => patchVisual((c) => ({ ...c, retouch: v }))}
              onCommit={() => patchVisual((c) => c, true)}
            />
          )}

          {sheet === 'motion_blur' && activeVisualClip && (
            <TouchSlider
              label={t(lang, 'motionBlurLabel')}
              value={activeVisualClip.motionBlur ?? 0}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => patchVisual((c) => ({ ...c, motionBlur: v }))}
              onCommit={() => patchVisual((c) => c, true)}
            />
          )}

          {sheet === 'beats' && selectedClip && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-neutral-300">
                <span>{t(lang, 'beatsCountLabel')}</span>
                <span className="font-mono-tabular font-bold text-amber-400">
                  {selectedClip.beats?.length || 0}
                </span>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-neutral-400 block">
                  {t(lang, 'beatsSensitivity')}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['low', t(lang, 'beatsLow')],
                      ['medium', t(lang, 'beatsMedium')],
                      ['high', t(lang, 'beatsHigh')],
                    ] as const
                  ).map(([level, label]) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setBeatSensitivity(level)}
                      className={`min-h-[36px] rounded-xl border text-[11px] font-bold cursor-pointer ${
                        beatSensitivity === level
                          ? 'bg-amber-500/18 border-amber-400 text-amber-300'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={detectingBeats}
                onClick={async () => {
                  setDetectingBeats(true);
                  try {
                    const detected = await audioEngine.detectBeatsForClip(selectedClip, beatSensitivity);
                    if (detected.length > 0) {
                      patch((c) => ({ ...c, beats: detected }), true);
                    }
                  } finally {
                    setDetectingBeats(false);
                  }
                }}
                className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-[#0d0e11] text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <AudioWaveform className="w-4 h-4" />
                <span>{detectingBeats ? t(lang, 'beatsDetecting') : t(lang, 'beatsAutoDetect')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const localOffset = Number(
                    Math.max(0, Math.min(selectedClip.duration, currentTime - selectedClip.start)).toFixed(2)
                  );
                  patch((c) => {
                    const existing = c.beats || [];
                    if (existing.some((b) => Math.abs(b - localOffset) < 0.08)) return c;
                    return { ...c, beats: [...existing, localOffset].sort((a, b) => a - b) };
                  }, true);
                }}
                className="w-full min-h-[44px] rounded-2xl bg-[#d92b3a] text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'beatsAddAtPlayhead')}</span>
              </button>

              {selectedClip.beats && selectedClip.beats.length > 0 && (
                <>
                  <p className="text-[11px] text-neutral-400">{t(lang, 'beatsTapHint')}</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto" dir="ltr">
                    {selectedClip.beats.map((b, idx) => (
                      <div
                        key={`${b}-${idx}`}
                        className="inline-flex items-center rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-mono-tabular overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => onSeek?.(Number((selectedClip.start + b).toFixed(2)))}
                          className="px-2 py-1 hover:bg-amber-500/20 cursor-pointer"
                        >
                          {b.toFixed(2)}s
                        </button>
                        <button
                          type="button"
                          aria-label="Remove beat"
                          onClick={() =>
                            patch(
                              (c) => ({
                                ...c,
                                beats: (c.beats || []).filter((_, i) => i !== idx),
                              }),
                              true
                            )
                          }
                          className="px-1.5 py-1 text-amber-200/70 hover:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => patch((c) => ({ ...c, beats: [] }), true)}
                    className="w-full min-h-[40px] rounded-xl bg-[#1a1e28] border border-white/10 text-xs text-neutral-300 cursor-pointer"
                  >
                    {t(lang, 'beatsClear')}
                  </button>
                </>
              )}
            </div>
          )}

          {sheet === 'audio_fx' && selectedClip && renderAudioDspSection(audioFxFocus === 'effects')}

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
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, fitMode: 'contain' }), true)}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                        (selectedClip.fitMode || 'contain') === 'contain'
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {t(lang, 'fitContain')}
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, fitMode: 'cover' }), true)}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                        (selectedClip.fitMode || 'contain') === 'cover'
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {t(lang, 'fitCover')}
                    </button>
                  </div>

                  {(selectedClip.fitMode || 'contain') === 'contain' && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          ['black', t(lang, 'bgBlack')],
                          ['blur', t(lang, 'bgBlur')],
                          ['white', t(lang, 'bgWhite')],
                          ['redfox', t(lang, 'bgRedFox')],
                        ] as [CanvasBgMode, string][]
                      ).map(([bg, label]) => (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => patch((c) => ({ ...c, canvasBg: bg }), true)}
                          className={`min-h-[36px] rounded-xl border text-[11px] font-medium cursor-pointer ${
                            (selectedClip.canvasBg || 'black') === bg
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
                        min={0.5}
                        max={2}
                        step={0.1}
                        unit="x"
                        onChange={(v) => patch((c) => applyClipSpeed(c, v))}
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
                        <span>
                          {selectedClip.muted
                            ? lang === 'ar'
                              ? 'تم كتم الصوت الأصلي'
                              : 'Original Audio Muted'
                            : lang === 'ar'
                            ? 'كتم الصوت الأصلي'
                            : 'Mute Original Audio'}
                        </span>
                      </button>
                      <div className="pt-3 border-t border-white/[0.08]">
                        {renderAudioDspSection()}
                      </div>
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
                            fitMode: 'contain',
                            canvasBg: 'black',
                            effectId: 'none',
                            retouch: 0,
                            motionBlur: 0,
                            videoQualityHd: false,
                            stabilize: false,
                            reversed: false,
                            mask: { shape: 'none', scale: 0.85 },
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

              {inspectorTab === 'color' && renderColorAdjustSliders(selectedClip, patch)}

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
                dir={
                  selectedClip.text.direction === 'ltr'
                    ? 'ltr'
                    : selectedClip.text.direction === 'rtl' ||
                      containsArabicText(selectedClip.text.content) ||
                      lang === 'ar'
                    ? 'rtl'
                    : 'ltr'
                }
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

              <div className="grid grid-cols-3 gap-1.5">
                {ARABIC_TEXT_STYLE_PRESETS.map((preset) => {
                  const active = selectedClip.text?.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        patch(
                          (c) =>
                            c.text
                              ? { ...c, text: { ...c.text, ...preset.patch, presetId: preset.id } }
                              : c,
                          true
                        )
                      }
                      className={`min-h-[44px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                        active ? 'border-[#f24957] bg-[#f24957]/12' : 'border-white/10 bg-[#1a1e28]'
                      }`}
                    >
                      <span
                        dir="rtl"
                        className="px-2 py-0.5 rounded-full text-xs font-extrabold leading-tight"
                        style={{
                          backgroundColor: preset.previewBg,
                          color: preset.previewText,
                          WebkitTextStroke: preset.previewBorder
                            ? `0.7px ${preset.previewBorder}`
                            : undefined,
                        }}
                      >
                        أب
                      </span>
                      <span className="text-[10px] text-neutral-300 truncate max-w-full">
                        {lang === 'ar' ? preset.labelAr : preset.labelEn}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(['rtl', 'ltr'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.text ? { ...c, text: { ...c.text, direction: dir } } : c), true)
                    }
                    className={`min-h-[38px] rounded-xl border text-xs font-bold cursor-pointer ${
                      (selectedClip.text?.direction ??
                        (containsArabicText(selectedClip.text?.content || '') ? 'rtl' : 'ltr')) ===
                      dir
                        ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {dir === 'rtl'
                      ? lang === 'ar'
                        ? 'يمين ← يسار (RTL)'
                        : 'RTL (Arabic)'
                      : lang === 'ar'
                      ? 'يسار → يمين (LTR)'
                      : 'LTR'}
                  </button>
                ))}
              </div>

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

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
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
                <label
                  title={lang === 'ar' ? 'اختر لوناً مخصصاً' : 'Custom color'}
                  className="w-8 h-8 rounded-full border-2 border-dashed border-white/40 shrink-0 cursor-pointer overflow-hidden relative flex items-center justify-center text-[10px] font-bold text-white"
                  style={{ backgroundColor: selectedClip.text.color }}
                >
                  <input
                    type="color"
                    value={selectedClip.text.color}
                    onChange={(e) =>
                      patch(
                        (c) => (c.text ? { ...c, text: { ...c.text, color: e.target.value } } : c),
                        true
                      )
                    }
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  +
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['none', lang === 'ar' ? 'بدون خلفية' : 'No BG'],
                    ['box', lang === 'ar' ? 'مربع' : 'Box'],
                    ['pill', lang === 'ar' ? 'كبسولة' : 'Pill'],
                  ] as const
                ).map(([bgStyle, label]) => (
                  <button
                    key={bgStyle}
                    type="button"
                    onClick={() =>
                      patch(
                        (c) =>
                          c.text
                            ? {
                                ...c,
                                text: {
                                  ...c.text,
                                  backgroundStyle: bgStyle,
                                  backgroundOpacity:
                                    bgStyle === 'none'
                                      ? 0
                                      : c.text.backgroundOpacity > 0.05
                                      ? c.text.backgroundOpacity
                                      : 0.72,
                                },
                              }
                            : c,
                        true
                      )
                    }
                    className={`min-h-[36px] rounded-xl border text-[11px] font-semibold cursor-pointer ${
                      (selectedClip.text?.backgroundStyle ??
                        ((selectedClip.text?.backgroundOpacity ?? 0) > 0.05 ? 'box' : 'none')) === bgStyle
                        ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                    }`}
                  >
                    {label}
                  </button>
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
              <TouchSlider
                label={lang === 'ar' ? 'ظل النص' : 'Drop Shadow'}
                value={selectedClip.text.shadowBlur ?? 10}
                min={0}
                max={28}
                unit="px"
                onChange={(v) =>
                  patch((c) =>
                    c.text
                      ? {
                          ...c,
                          text: {
                            ...c.text,
                            glow: false,
                            shadowBlur: v,
                            shadowOffsetY: Math.round(v * 0.3),
                            shadowColor: c.text.shadowColor || 'rgba(0,0,0,0.8)',
                          },
                        }
                      : c
                  )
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

          {sheet === 'inspector' && selectedClip && selectedClip.kind === 'draw' && (
            <div className="space-y-4">
              <TouchSlider
                label={t(lang, 'scale')}
                value={Math.round(selectedClip.scale * 100)}
                min={25}
                max={300}
                unit="%"
                onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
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
                  value={Math.min(2, selectedClip.fadeIn)}
                  min={0}
                  max={2}
                  step={0.1}
                  unit="s"
                  onChange={(v) => patch((c) => ({ ...c, fadeIn: v }))}
                  onCommit={() => patch((c) => c, true)}
                />
                <TouchSlider
                  label={t(lang, 'fadeOut')}
                  value={Math.min(2, selectedClip.fadeOut)}
                  min={0}
                  max={2}
                  step={0.1}
                  unit="s"
                  onChange={(v) => patch((c) => ({ ...c, fadeOut: v }))}
                  onCommit={() => patch((c) => c, true)}
                />
                <div className="grid grid-cols-4 gap-1.5 pt-1" dir="ltr">
                  {CLIP_SPEED_PRESETS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => patch((c) => applyClipSpeed(c, spd), true)}
                      className={`min-h-[38px] rounded-xl border text-xs font-mono-tabular font-bold cursor-pointer ${
                        Math.abs(selectedClip.speed - spd) < 0.05
                          ? 'bg-[#f24957]/18 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-300'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
                <TouchSlider
                  label={t(lang, 'speed')}
                  value={selectedClip.speed}
                  min={0.5}
                  max={2}
                  step={0.1}
                  unit="x"
                  onChange={(v) => patch((c) => applyClipSpeed(c, v))}
                  onCommit={() => patch((c) => c, true)}
                />
              </div>

              <div className="pt-3 border-t border-white/[0.08]">
                {renderAudioDspSection()}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

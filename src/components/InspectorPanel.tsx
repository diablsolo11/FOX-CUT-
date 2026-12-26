import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AudioWaveform,
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  VolumeX,
} from 'lucide-react';
import {
  ASPECT_RATIO_OPTIONS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_AUDIO_FX,
  TEXT_FONT_OPTIONS,
  VOICE_EFFECT_OPTIONS,
} from '../data/presets';
import { applyClipSpeed, formatTimecode } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  CanvasBgMode,
  EditorProject,
  Language,
  MotionPreset,
  TextAnimation,
  TextFontFamily,
  TimelineClip,
} from '../types/editor';
import { TextAnimPreviewBadge } from './EffectPreviews';

interface InspectorPanelProps {
  project: EditorProject;
  lang: Language;
  totalDuration: number;
  selectedClip: TimelineClip | null;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit?: boolean) => void;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeFps: (fps: 30 | 60) => void;
}

const SWATCH_COLORS = [
  '#ffffff',
  '#fef08a',
  '#f24957',
  '#fbbf24',
  '#10b981',
  '#38bdf8',
  '#c084fc',
  '#0d0e11',
];

function SliderRow({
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
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-neutral-300">{label}</span>
        <span className="font-mono-tabular text-neutral-200">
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
        className="studio-slider w-full"
      />
    </div>
  );
}

export function InspectorPanel({
  project,
  lang,
  totalDuration,
  selectedClip,
  onUpdateClip,
  onChangeAspectRatio,
  onChangeFps,
}: InspectorPanelProps) {
  const [visualSubTab, setVisualSubTab] = useState<'basic' | 'color' | 'motion'>('basic');

  if (!selectedClip) {
    return (
      <aside className="w-[292px] shrink-0 bg-[#13151b] border-s border-white/[0.08] flex flex-col overflow-hidden select-none">
        <div className="h-10 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="text-xs font-semibold text-neutral-100">
            {t(lang, 'projectSettings')}
          </h2>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <div className="space-y-2">
            <label className="text-[11px] font-medium text-neutral-400 block">
              {t(lang, 'canvasFormat')}
            </label>
            <div className="grid grid-cols-2 gap-1.5" dir="ltr">
              {ASPECT_RATIO_OPTIONS.map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => onChangeAspectRatio(ar.id)}
                  className={`py-2 px-2 rounded-md text-xs border transition-colors cursor-pointer flex items-center justify-between ${
                    project.aspectRatio === ar.id
                      ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                      : 'bg-[#181b23] border-white/[0.07] text-neutral-300 hover:border-white/20'
                  }`}
                >
                  <span className="font-mono-tabular">{ar.id}</span>
                  <span className="text-[10px] opacity-75 truncate">
                    {lang === 'ar' ? ar.labelAr.split('/')[0] : ar.labelEn.split('/')[0]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-medium text-neutral-400 block">
              {t(lang, 'frameRate')}
            </label>
            <div className="grid grid-cols-2 gap-1.5" dir="ltr">
              {([30, 60] as const).map((fps) => (
                <button
                  key={fps}
                  type="button"
                  onClick={() => onChangeFps(fps)}
                  className={`py-2 rounded-md text-xs font-mono-tabular border transition-colors cursor-pointer ${
                    project.fps === fps
                      ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                      : 'bg-[#181b23] border-white/[0.07] text-neutral-300 hover:border-white/20'
                  }`}
                >
                  {fps} FPS
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-white/[0.07] pt-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-neutral-400">{t(lang, 'totalDuration')}</span>
              <span className="font-mono-tabular text-neutral-100">
                {formatTimecode(totalDuration)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-neutral-400">{t(lang, 'clipCount')}</span>
              <span className="font-mono-tabular text-neutral-100">
                {project.clips.length}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-neutral-500 leading-relaxed pt-2">
            {t(lang, 'dragHint')}
          </p>
        </div>
      </aside>
    );
  }

  const patch = (updater: (c: TimelineClip) => TimelineClip, commit = false) => {
    onUpdateClip(selectedClip.id, updater, commit);
  };

  const renderAudioDspSection = () => {
    const fx = selectedClip.audioFx || DEFAULT_AUDIO_FX;
    const denoiseStrength = fx.denoiseStrength ?? 82;
    return (
      <div className="border-t border-white/[0.08] pt-4 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200">
          <AudioWaveform className="w-3.5 h-3.5 text-[#f24957]" />
          <span>{t(lang, 'audioFiltersTitle')}</span>
        </div>

        <div className="space-y-1.5">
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
            className={`w-full px-3 py-2 rounded-md border text-[11px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              fx.denoise
                ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-300 font-semibold'
                : 'bg-[#181b23] border-white/[0.08] text-neutral-300 hover:border-white/20'
            }`}
          >
            <span className="flex items-center gap-1.5 text-start min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate">{t(lang, 'audioDenoise')}</span>
                <span className="block text-[9px] font-normal text-neutral-400 truncate">
                  {t(lang, 'audioDenoiseDesc')}
                </span>
              </span>
            </span>
            <span className="text-[10px] font-mono-tabular shrink-0">{fx.denoise ? 'ON' : 'OFF'}</span>
          </button>

          {fx.denoise && (
            <div className="px-2.5 py-2 rounded-md bg-emerald-500/8 border border-emerald-400/25">
              <SliderRow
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

          {(
            [
              ['voiceEnhance', t(lang, 'audioVoiceClarity')],
              ['bassBoost', t(lang, 'audioBassBoost')],
            ] as const
          ).map(([flag, label]) => {
            const active = Boolean(fx[flag]);
            return (
              <button
                key={flag}
                type="button"
                onClick={() =>
                  patch(
                    (c) => ({
                      ...c,
                      audioFx: {
                        ...(c.audioFx || DEFAULT_AUDIO_FX),
                        [flag]: !active,
                      },
                    }),
                    true
                  )
                }
                className={`w-full px-3 py-2 rounded-md border text-[11px] flex items-center justify-between cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#f24957]/15 border-[#f24957]/70 text-[#ff8a94] font-semibold'
                    : 'bg-[#181b23] border-white/[0.08] text-neutral-300 hover:border-white/20'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </span>
                <span className="text-[10px] font-mono-tabular">{active ? 'ON' : 'OFF'}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5 pt-1">
          <span className="text-[11px] text-neutral-300 block">
            {t(lang, 'audioVoiceEffect')}
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {VOICE_EFFECT_OPTIONS.map((opt) => {
              const active = (fx.voiceEffect || 'none') === opt.id;
              const isFeatured = Boolean(opt.featured);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    patch(
                      (c) => ({
                        ...c,
                        audioFx: {
                          ...(c.audioFx || DEFAULT_AUDIO_FX),
                          voiceEffect: opt.id,
                        },
                      }),
                      true
                    )
                  }
                  className={`py-1.5 px-2 rounded-md border text-[11px] cursor-pointer transition-colors truncate ${
                    active
                      ? isFeatured
                        ? 'bg-gradient-to-r from-[#d92b3a] to-[#b91c1c] border-amber-300 text-white font-bold'
                        : 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                      : isFeatured
                      ? 'bg-[#26141a] border-[#f24957]/50 text-amber-200 font-semibold hover:border-[#f24957]'
                      : 'bg-[#181b23] border-white/[0.08] text-neutral-300 hover:border-white/20'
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
    <aside className="w-[292px] shrink-0 bg-[#13151b] border-s border-white/[0.08] flex flex-col overflow-hidden select-none">
      <div className="h-10 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-neutral-100 truncate">
          {selectedClip.name}
        </h2>
        <span className="text-[10px] font-mono-tabular text-neutral-400 shrink-0">
          {selectedClip.duration.toFixed(1)}s
        </span>
      </div>

      {(selectedClip.kind === 'video' || selectedClip.kind === 'image') && (
        <>
          <div className="px-3 pt-2.5 pb-1.5 border-b border-white/[0.06] flex items-center gap-1">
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
                onClick={() => setVisualSubTab(id)}
                className={`flex-1 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  visualSubTab === id
                    ? 'bg-[#222631] text-[#f24957]'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {visualSubTab === 'basic' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-200">
                    {t(lang, 'transform')}
                  </span>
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
                    className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t(lang, 'resetAll')}</span>
                  </button>
                </div>

                {/* Fit / Blurred Backdrop */}
                <div className="space-y-1.5">
                  <span className="text-[11px] text-neutral-300 block">{t(lang, 'fitModeLabel')}</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, fitMode: 'cover' }), true)}
                      className={`py-1.5 rounded-md border text-[11px] cursor-pointer ${
                        (selectedClip.fitMode || 'contain') === 'cover'
                          ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                          : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                      }`}
                    >
                      {t(lang, 'fitCover')}
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, fitMode: 'contain' }), true)}
                      className={`py-1.5 rounded-md border text-[11px] cursor-pointer ${
                        (selectedClip.fitMode || 'contain') === 'contain'
                          ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                          : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                      }`}
                    >
                      {t(lang, 'fitContain')}
                    </button>
                  </div>
                </div>

                {(selectedClip.fitMode || 'contain') === 'contain' && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] text-neutral-300 block">{t(lang, 'canvasBgLabel')}</span>
                    <div className="grid grid-cols-4 gap-1">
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
                          className={`py-1.5 rounded border text-[10px] cursor-pointer ${
                            (selectedClip.canvasBg || 'black') === bg
                              ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957]'
                              : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <SliderRow
                  label={t(lang, 'scale')}
                  value={Math.round(selectedClip.scale * 100)}
                  min={20}
                  max={250}
                  unit="%"
                  onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
                  onCommit={() => patch((c) => c, true)}
                />

                <SliderRow
                  label={t(lang, 'positionX')}
                  value={Math.round((selectedClip.x - 0.5) * 200)}
                  min={-100}
                  max={100}
                  unit="%"
                  onChange={(v) => patch((c) => ({ ...c, x: 0.5 + v / 200 }))}
                  onCommit={() => patch((c) => c, true)}
                />

                <SliderRow
                  label={t(lang, 'positionY')}
                  value={Math.round((selectedClip.y - 0.5) * 200)}
                  min={-100}
                  max={100}
                  unit="%"
                  onChange={(v) => patch((c) => ({ ...c, y: 0.5 + v / 200 }))}
                  onCommit={() => patch((c) => c, true)}
                />

                <SliderRow
                  label={t(lang, 'rotation')}
                  value={selectedClip.rotation}
                  min={-180}
                  max={180}
                  unit="°"
                  onChange={(v) => patch((c) => ({ ...c, rotation: v }))}
                  onCommit={() => patch((c) => c, true)}
                />

                <SliderRow
                  label={t(lang, 'opacity')}
                  value={Math.round(selectedClip.opacity * 100)}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) => patch((c) => ({ ...c, opacity: v / 100 }))}
                  onCommit={() => patch((c) => c, true)}
                />

                {selectedClip.track === 'pip' && (
                  <SliderRow
                    label={t(lang, 'cornerRadius')}
                    value={selectedClip.borderRadius ?? 22}
                    min={0}
                    max={90}
                    unit="px"
                    onChange={(v) => patch((c) => ({ ...c, borderRadius: v }))}
                    onCommit={() => patch((c) => c, true)}
                  />
                )}

                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] text-neutral-300 block">{t(lang, 'flip')}</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, rotation: ((c.rotation + 90 + 180) % 360) - 180 }), true)}
                      className="py-1.5 rounded-md border bg-[#181b23] border-white/[0.08] text-neutral-300 text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipH: !c.flipH }), true)}
                      className={`py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                        selectedClip.flipH
                          ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957]'
                          : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                      }`}
                    >
                      <FlipHorizontal className="w-3.5 h-3.5" />
                      <span>{t(lang, 'flipH')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipV: !c.flipV }), true)}
                      className={`py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                        selectedClip.flipV
                          ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957]'
                          : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                      }`}
                    >
                      <FlipVertical className="w-3.5 h-3.5" />
                      <span>{t(lang, 'flipV')}</span>
                    </button>
                  </div>
                </div>

                {selectedClip.kind === 'video' && (
                  <div className="border-t border-white/[0.07] pt-4 space-y-3">
                    <span className="text-xs font-semibold text-neutral-200 block">
                      {t(lang, 'speedAndAudio')}
                    </span>
                    <SliderRow
                      label={t(lang, 'speed')}
                      value={selectedClip.speed}
                      min={0.5}
                      max={2}
                      step={0.1}
                      unit="x"
                      onChange={(v) => patch((c) => applyClipSpeed(c, v))}
                      onCommit={() => patch((c) => c, true)}
                    />
                    <SliderRow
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
                      className={`w-full py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1.5 cursor-pointer ${
                        selectedClip.muted
                          ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                          : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                      }`}
                    >
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>{t(lang, 'muteClipAudio')}</span>
                    </button>
                    {renderAudioDspSection()}
                  </div>
                )}
              </>
            )}

            {visualSubTab === 'color' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-200">
                    {t(lang, 'colorGrading')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      patch(
                        (c) => ({
                          ...c,
                          filterId: 'none',
                          adjustments: { ...DEFAULT_ADJUSTMENTS },
                        }),
                        true
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t(lang, 'resetAll')}</span>
                  </button>
                </div>

                <SliderRow
                  label={t(lang, 'brightness')}
                  value={selectedClip.adjustments.brightness}
                  min={-60}
                  max={60}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, brightness: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'contrast')}
                  value={selectedClip.adjustments.contrast}
                  min={-60}
                  max={60}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, contrast: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'saturation')}
                  value={selectedClip.adjustments.saturation}
                  min={-100}
                  max={100}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, saturation: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'exposure')}
                  value={selectedClip.adjustments.exposure || 0}
                  min={-60}
                  max={60}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, exposure: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'highlights')}
                  value={selectedClip.adjustments.highlights || 0}
                  min={-60}
                  max={60}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, highlights: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'shadows')}
                  value={selectedClip.adjustments.shadows || 0}
                  min={-60}
                  max={60}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, shadows: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'sharpness')}
                  value={selectedClip.adjustments.sharpness || 0}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, sharpness: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'warmth')}
                  value={selectedClip.adjustments.warmth}
                  min={-60}
                  max={80}
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, warmth: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'hue')}
                  value={selectedClip.adjustments.hue || 0}
                  min={-180}
                  max={180}
                  unit="°"
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, hue: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'vignette')}
                  value={selectedClip.adjustments.vignette || 0}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, vignette: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'fadeMatte')}
                  value={selectedClip.adjustments.fade || 0}
                  min={0}
                  max={60}
                  unit="%"
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, fade: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
                <SliderRow
                  label={t(lang, 'blur')}
                  value={selectedClip.adjustments.blur}
                  min={0}
                  max={16}
                  step={0.5}
                  unit="px"
                  onChange={(v) =>
                    patch((c) => ({ ...c, adjustments: { ...c.adjustments, blur: v } }))
                  }
                  onCommit={() => patch((c) => c, true)}
                />
              </>
            )}

            {visualSubTab === 'motion' && (
              <div className="space-y-2.5">
                <span className="text-xs font-semibold text-neutral-200 block">
                  {t(lang, 'cameraMotion')}
                </span>
                <div className="space-y-1.5">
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
                      className={`w-full px-3 py-2 rounded-md border text-xs text-start transition-colors cursor-pointer ${
                        selectedClip.motion === id
                          ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                          : 'bg-[#181b23] border-white/[0.07] text-neutral-200 hover:border-white/20'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {selectedClip.kind === 'text' && selectedClip.text && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] text-neutral-300 block">
              {t(lang, 'textContent')}
            </label>
            <textarea
              rows={3}
              value={selectedClip.text.content}
              onChange={(e) =>
                patch(
                  (c) =>
                    c.text
                      ? { ...c, name: e.target.value.slice(0, 24) || c.name, text: { ...c.text, content: e.target.value } }
                      : c,
                  true
                )
              }
              className="w-full rounded-md bg-[#181b23] border border-white/10 focus:border-[#f24957] focus:outline-none p-2.5 text-sm text-white resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] text-neutral-300 block">
              {t(lang, 'fontFamily')}
            </label>
            <select
              value={selectedClip.text.fontFamily}
              onChange={(e) =>
                patch(
                  (c) =>
                    c.text
                      ? {
                          ...c,
                          text: {
                            ...c.text,
                            fontFamily: e.target.value as TextFontFamily,
                          },
                        }
                      : c,
                  true
                )
              }
              className="w-full rounded-md bg-[#181b23] border border-white/10 focus:border-[#f24957] focus:outline-none px-2.5 py-2 text-xs text-white"
            >
              {TEXT_FONT_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <SliderRow
            label={t(lang, 'fontSize')}
            value={selectedClip.text.fontSize}
            min={24}
            max={140}
            unit="px"
            onChange={(v) =>
              patch((c) => (c.text ? { ...c, text: { ...c.text, fontSize: v } } : c))
            }
            onCommit={() => patch((c) => c, true)}
          />

          <div className="space-y-1.5">
            <span className="text-[11px] text-neutral-300 block">{t(lang, 'textColor')}</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {SWATCH_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() =>
                    patch((c) => (c.text ? { ...c, text: { ...c.text, color: col } } : c), true)
                  }
                  style={{ backgroundColor: col }}
                  className={`w-6 h-6 rounded-full border cursor-pointer ${
                    selectedClip.text?.color === col
                      ? 'border-[#f24957] ring-2 ring-[#f24957]/60'
                      : 'border-white/25'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-neutral-300 block">{t(lang, 'bgColor')}</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {SWATCH_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() =>
                    patch(
                      (c) =>
                        c.text
                          ? {
                              ...c,
                              text: {
                                ...c.text,
                                backgroundColor: col,
                                backgroundOpacity: c.text.backgroundOpacity === 0 ? 0.78 : c.text.backgroundOpacity,
                              },
                            }
                          : c,
                      true
                    )
                  }
                  style={{ backgroundColor: col }}
                  className={`w-6 h-6 rounded-full border cursor-pointer ${
                    selectedClip.text?.backgroundColor === col
                      ? 'border-[#f24957] ring-2 ring-[#f24957]/60'
                      : 'border-white/25'
                  }`}
                />
              ))}
            </div>
          </div>

          <SliderRow
            label={t(lang, 'bgOpacity')}
            value={Math.round(selectedClip.text.backgroundOpacity * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(v) =>
              patch((c) =>
                c.text ? { ...c, text: { ...c.text, backgroundOpacity: v / 100 } } : c
              )
            }
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'strokeWidth')}
            value={selectedClip.text.strokeWidth}
            min={0}
            max={10}
            unit="px"
            onChange={(v) =>
              patch((c) => (c.text ? { ...c, text: { ...c.text, strokeWidth: v } } : c))
            }
            onCommit={() => patch((c) => c, true)}
          />

          <button
            type="button"
            onClick={() =>
              patch((c) => (c.text ? { ...c, text: { ...c.text, glow: !c.text.glow } } : c), true)
            }
            className={`w-full py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1.5 cursor-pointer ${
              selectedClip.text.glow
                ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t(lang, 'textGlow')}</span>
          </button>

          <div className="space-y-1.5">
            <span className="text-[11px] text-neutral-300 block">{t(lang, 'alignment')}</span>
            <div className="grid grid-cols-3 gap-1.5" dir="ltr">
              {(
                [
                  ['left', <AlignLeft key="l" className="w-3.5 h-3.5" />],
                  ['center', <AlignCenter key="c" className="w-3.5 h-3.5" />],
                  ['right', <AlignRight key="r" className="w-3.5 h-3.5" />],
                ] as const
              ).map(([align, icon]) => (
                <button
                  key={align}
                  type="button"
                  onClick={() =>
                    patch((c) => (c.text ? { ...c, text: { ...c.text, align } } : c), true)
                  }
                  className={`py-1.5 rounded border flex items-center justify-center cursor-pointer ${
                    selectedClip.text?.align === align
                      ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957]'
                      : 'bg-[#181b23] border-white/[0.08] text-neutral-300'
                  }`}
                >
                  {icon}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-neutral-300 block">{t(lang, 'entranceAnim')}</span>
            <div className="grid grid-cols-3 gap-1.5">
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
                  className={`py-1.5 px-1.5 rounded border text-[10px] flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    selectedClip.text?.animation === anim
                      ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                      : 'bg-[#181b23] border-white/[0.07] text-neutral-300'
                  }`}
                >
                  <TextAnimPreviewBadge anim={anim} />
                  <span className="truncate max-w-full">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <SliderRow
            label={t(lang, 'rotation')}
            value={selectedClip.rotation}
            min={-45}
            max={45}
            unit="°"
            onChange={(v) => patch((c) => ({ ...c, rotation: v }))}
            onCommit={() => patch((c) => c, true)}
          />
        </div>
      )}

      {selectedClip.kind === 'sticker' && selectedClip.sticker && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <p className="text-[11px] text-neutral-400 bg-white/[0.04] border border-white/[0.07] rounded-md px-2.5 py-2">
            {t(lang, 'resizeHint')}
          </p>

          <div className="space-y-1.5">
            <span className="text-[11px] text-neutral-300 block">{t(lang, 'accentColor')}</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {SWATCH_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() =>
                    patch(
                      (c) => (c.sticker ? { ...c, sticker: { ...c.sticker, accentColor: col } } : c),
                      true
                    )
                  }
                  style={{ backgroundColor: col }}
                  className={`w-6 h-6 rounded-full border cursor-pointer ${
                    selectedClip.sticker?.accentColor === col
                      ? 'border-[#f24957] ring-2 ring-[#f24957]/60'
                      : 'border-white/25'
                  }`}
                />
              ))}
            </div>
          </div>

          <SliderRow
            label={t(lang, 'scale')}
            value={Math.round(selectedClip.scale * 100)}
            min={25}
            max={350}
            unit="%"
            onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'rotation')}
            value={selectedClip.rotation}
            min={-180}
            max={180}
            unit="°"
            onChange={(v) => patch((c) => ({ ...c, rotation: v }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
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

      {selectedClip.kind === 'audio' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <SliderRow
            label={t(lang, 'volume')}
            value={Math.round(selectedClip.volume * 100)}
            min={0}
            max={200}
            unit="%"
            onChange={(v) => patch((c) => ({ ...c, volume: v / 100 }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'fadeIn')}
            value={Math.min(2, selectedClip.fadeIn)}
            min={0}
            max={2}
            step={0.1}
            unit="s"
            onChange={(v) => patch((c) => ({ ...c, fadeIn: v }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'fadeOut')}
            value={Math.min(2, selectedClip.fadeOut)}
            min={0}
            max={2}
            step={0.1}
            unit="s"
            onChange={(v) => patch((c) => ({ ...c, fadeOut: v }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'speed')}
            value={selectedClip.speed}
            min={0.5}
            max={2}
            step={0.1}
            unit="x"
            onChange={(v) => patch((c) => applyClipSpeed(c, v))}
            onCommit={() => patch((c) => c, true)}
          />

          {renderAudioDspSection()}
        </div>
      )}
    </aside>
  );
}

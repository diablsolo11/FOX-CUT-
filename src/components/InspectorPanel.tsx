import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
} from 'lucide-react';
import { DEFAULT_ADJUSTMENTS } from '../data/presets';
import { formatTimecode } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  EditorProject,
  Language,
  MotionPreset,
  TextAnimation,
  TimelineClip,
} from '../types/editor';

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
  '#fb7185',
  '#f97316',
  '#38bdf8',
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

  // Empty selection: Project Settings
  if (!selectedClip) {
    return (
      <aside className="w-[288px] shrink-0 bg-[#13151b] border-s border-white/[0.08] flex flex-col overflow-hidden select-none">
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
              {(['16:9', '9:16', '1:1', '4:5'] as AspectRatio[]).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => onChangeAspectRatio(ar)}
                  className={`py-2 rounded-md text-xs font-mono-tabular border transition-colors cursor-pointer ${
                    project.aspectRatio === ar
                      ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                      : 'bg-[#181b23] border-white/[0.07] text-neutral-300 hover:border-white/20'
                  }`}
                >
                  {ar}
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

  return (
    <aside className="w-[288px] shrink-0 bg-[#13151b] border-s border-white/[0.08] flex flex-col overflow-hidden select-none">
      {/* Header */}
      <div className="h-10 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-neutral-100 truncate">
          {selectedClip.name}
        </h2>
        <span className="text-[10px] font-mono-tabular text-neutral-400 shrink-0">
          {selectedClip.duration.toFixed(1)}s
        </span>
      </div>

      {/* Video / Image Inspector */}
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

                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] text-neutral-300 block">{t(lang, 'flip')}</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipH: !c.flipH }), true)}
                      className={`py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1.5 cursor-pointer ${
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
                      className={`py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1.5 cursor-pointer ${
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
                      min={0.25}
                      max={3}
                      step={0.25}
                      unit="x"
                      onChange={(v) => patch((c) => ({ ...c, speed: v }))}
                      onCommit={() => patch((c) => c, true)}
                    />
                    <SliderRow
                      label={t(lang, 'volume')}
                      value={Math.round(selectedClip.volume * 100)}
                      min={0}
                      max={150}
                      unit="%"
                      onChange={(v) => patch((c) => ({ ...c, volume: v / 100 }))}
                      onCommit={() => patch((c) => c, true)}
                    />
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

      {/* Text Inspector */}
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
                            fontFamily: e.target.value as 'Cairo' | 'IBM Plex Sans Arabic' | 'JetBrains Mono',
                          },
                        }
                      : c,
                  true
                )
              }
              className="w-full rounded-md bg-[#181b23] border border-white/10 focus:border-[#f24957] focus:outline-none px-2.5 py-2 text-xs text-white"
            >
              <option value="Cairo">Cairo (Display)</option>
              <option value="IBM Plex Sans Arabic">IBM Plex Sans Arabic</option>
              <option value="JetBrains Mono">JetBrains Mono</option>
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
            <div className="flex items-center gap-1.5">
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
            <div className="flex items-center gap-1.5">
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
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['none', t(lang, 'animNone')],
                  ['fade', t(lang, 'animFade')],
                  ['pop', t(lang, 'animPop')],
                  ['slide-up', t(lang, 'animSlideUp')],
                  ['typewriter', t(lang, 'animTypewriter')],
                ] as [TextAnimation, string][]
              ).map(([anim, label]) => (
                <button
                  key={anim}
                  type="button"
                  onClick={() =>
                    patch((c) => (c.text ? { ...c, text: { ...c.text, animation: anim } } : c), true)
                  }
                  className={`py-1.5 px-2 rounded border text-[11px] cursor-pointer ${
                    selectedClip.text?.animation === anim
                      ? 'bg-[#f24957]/15 border-[#f24957] text-[#f24957] font-semibold'
                      : 'bg-[#181b23] border-white/[0.07] text-neutral-300'
                  }`}
                >
                  {label}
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

      {/* Sticker Inspector */}
      {selectedClip.kind === 'sticker' && selectedClip.sticker && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] text-neutral-300 block">
              {t(lang, 'stickerLabel')}
            </label>
            <input
              type="text"
              value={selectedClip.sticker.label}
              onChange={(e) =>
                patch(
                  (c) =>
                    c.sticker
                      ? { ...c, name: e.target.value || c.name, sticker: { ...c.sticker, label: e.target.value } }
                      : c,
                  true
                )
              }
              className="w-full rounded-md bg-[#181b23] border border-white/10 focus:border-[#f24957] focus:outline-none px-2.5 py-2 text-xs text-white"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-neutral-300 block">{t(lang, 'accentColor')}</span>
            <div className="flex items-center gap-1.5">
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
            min={40}
            max={220}
            unit="%"
            onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'rotation')}
            value={selectedClip.rotation}
            min={-90}
            max={90}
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

      {/* Audio Inspector */}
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
            value={selectedClip.fadeIn}
            min={0}
            max={4}
            step={0.1}
            unit="s"
            onChange={(v) => patch((c) => ({ ...c, fadeIn: v }))}
            onCommit={() => patch((c) => c, true)}
          />

          <SliderRow
            label={t(lang, 'fadeOut')}
            value={selectedClip.fadeOut}
            min={0}
            max={4}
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
            onChange={(v) => patch((c) => ({ ...c, speed: v }))}
            onCommit={() => patch((c) => c, true)}
          />
        </div>
      )}
    </aside>
  );
}

import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowRightLeft,
  Check,
  Film,
  FlipHorizontal,
  FlipVertical,
  Play,
  Plus,
  RotateCcw,
  Square,
  Upload,
} from 'lucide-react';
import {
  BUILTIN_AUDIO_ASSETS,
  DEFAULT_ADJUSTMENTS,
  FILTER_PRESETS,
  STARTER_VISUAL_ASSETS,
  STICKER_PRESETS,
  TEXT_PRESET_TEMPLATES,
  TRANSITION_PRESETS,
} from '../data/presets';
import { audioEngine } from '../engine/audioSynth';
import { requestPhoneMediaPermissions } from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  EditorProject,
  Language,
  MediaAsset,
  MotionPreset,
  StickerType,
  TextAnimation,
  TimelineClip,
  TransitionType,
} from '../types/editor';

export type MobileSheetType =
  | null
  | 'media'
  | 'audio'
  | 'text'
  | 'filters'
  | 'transitions'
  | 'stickers'
  | 'format'
  | 'inspector';

interface MobileBottomSheetProps {
  sheet: MobileSheetType;
  lang: Language;
  project: EditorProject;
  uploadedAssets: MediaAsset[];
  selectedClip: TimelineClip | null;
  onClose: () => void;
  onImportFiles: (files: FileList | null) => void;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onAddTextPreset: (templateId: string) => void;
  onAddSticker: (type: StickerType) => void;
  onApplyFilter: (filterId: string) => void;
  onApplyTransition: (transition: TransitionType) => void;
  onChangeTransitionDuration: (duration: number) => void;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeFps: (fps: 30 | 60) => void;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit?: boolean) => void;
}

const SWATCHES = ['#ffffff', '#fef08a', '#f24957', '#fb7185', '#f97316', '#38bdf8', '#0d0e11'];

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
  lang,
  project,
  uploadedAssets,
  selectedClip,
  onClose,
  onImportFiles,
  onAddMediaToTimeline,
  onAddTextPreset,
  onAddSticker,
  onApplyFilter,
  onApplyTransition,
  onChangeTransitionDuration,
  onChangeAspectRatio,
  onChangeFps,
  onUpdateClip,
}: MobileBottomSheetProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [previewAudioId, setPreviewAudioId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'basic' | 'color' | 'motion'>('basic');

  if (!sheet) return null;

  const titles: Record<Exclude<MobileSheetType, null>, string> = {
    media: t(lang, 'tabMedia'),
    audio: t(lang, 'tabAudio'),
    text: t(lang, 'tabText'),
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

  const patch = (updater: (c: TimelineClip) => TimelineClip, commit = false) => {
    if (!selectedClip) return;
    onUpdateClip(selectedClip.id, updater, commit);
  };

  const selectedVisual = selectedClip && selectedClip.track === 'video' ? selectedClip : null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col justify-end pointer-events-none">
      {/* Translucent CapCut Mobile half-sheet keeping video preview visible above! */}
      <div className="pointer-events-auto w-full max-h-[54vh] bg-[#14171f]/95 backdrop-blur-xl border-t border-white/12 rounded-t-3xl shadow-2xl flex flex-col overflow-hidden pb-safe">
        {/* Grab handle */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Sheet Header */}
        <div className="px-4 pb-2.5 border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
          <h3 className="font-display text-sm font-bold text-white truncate">
            {titles[sheet]}
          </h3>
          <button
            type="button"
            onClick={() => {
              audioEngine.stopPreview();
              setPreviewAudioId(null);
              onClose();
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#d92b3a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shrink-0"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{t(lang, 'mobileDone')}</span>
          </button>
        </div>

        {/* Sheet Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {sheet === 'media' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,image/*,audio/*"
                className="hidden"
                onChange={(e) => {
                  onImportFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={async () => {
                  await requestPhoneMediaPermissions();
                  fileInputRef.current?.click();
                }}
                className="w-full min-h-[52px] rounded-2xl bg-[#f24957]/14 border border-[#f24957]/50 text-[#f24957] text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <Upload className="w-4 h-4" />
                <span>{t(lang, 'importMedia')}</span>
              </button>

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
                            onAddMediaToTimeline(asset);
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
                          onAddMediaToTimeline(asset);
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
                  onImportFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={async () => {
                  await requestPhoneMediaPermissions();
                  audioInputRef.current?.click();
                }}
                className="w-full min-h-[48px] rounded-2xl bg-[#1b202b] border border-white/12 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#f24957]" />
                <span>{t(lang, 'importAudio')}</span>
              </button>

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
                  className="w-full min-h-[60px] p-3.5 rounded-2xl bg-[#1a1e28] border border-white/[0.08] active:border-[#f24957] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="text-start min-w-0">
                    <div className="text-[11px] text-neutral-400 mb-1">
                      {t(lang, tpl.labelKey)}
                    </div>
                    <div
                      className="text-sm font-bold truncate"
                      style={{ color: tpl.style.color, fontFamily: tpl.style.fontFamily }}
                    >
                      {lang === 'ar' ? tpl.previewAr : tpl.previewEn}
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
              <div className="grid grid-cols-3 gap-2.5">
                {TRANSITION_PRESETS.map((tr) => {
                  const active = selectedVisual?.transitionIn === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onApplyTransition(tr.id)}
                      className={`min-h-[68px] p-3 rounded-2xl border flex flex-col items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-transform ${
                        active
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <ArrowRightLeft className="w-4 h-4" />
                      <span className="text-[11px] font-medium text-center leading-tight">
                        {t(lang, tr.labelKey)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {sheet === 'stickers' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {STICKER_PRESETS.map((st) => (
                <button
                  key={st.type}
                  type="button"
                  onClick={() => {
                    onAddSticker(st.type);
                    onClose();
                  }}
                  className="min-h-[68px] p-3.5 rounded-2xl bg-[#1a1e28] border border-white/10 active:border-[#f24957] text-start flex flex-col justify-between gap-2 cursor-pointer"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-sm"
                    style={{ backgroundColor: st.accentColor }}
                  />
                  <div>
                    <div className="text-xs font-bold text-white truncate">
                      {lang === 'ar' ? st.nameAr : st.nameEn}
                    </div>
                    <div className="text-[11px] text-neutral-400 truncate">
                      {lang === 'ar' ? st.defaultLabelAr : st.defaultLabelEn}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {sheet === 'format' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-semibold text-neutral-300 block">
                  {t(lang, 'canvasFormat')}
                </span>
                <div className="grid grid-cols-4 gap-2" dir="ltr">
                  {(['9:16', '16:9', '1:1', '4:5'] as AspectRatio[]).map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      onClick={() => onChangeAspectRatio(ar)}
                      className={`min-h-[54px] rounded-2xl border text-xs font-mono-tabular font-semibold cursor-pointer ${
                        project.aspectRatio === ar
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      {ar}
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
                  {selectedClip.kind === 'video' && (
                    <>
                      <TouchSlider
                        label={t(lang, 'speed')}
                        value={selectedClip.speed}
                        min={0.25}
                        max={3}
                        step={0.25}
                        unit="x"
                        onChange={(v) => patch((c) => ({ ...c, speed: v }))}
                        onCommit={() => patch((c) => c, true)}
                      />
                      <TouchSlider
                        label={t(lang, 'volume')}
                        value={Math.round(selectedClip.volume * 100)}
                        min={0}
                        max={150}
                        unit="%"
                        onChange={(v) => patch((c) => ({ ...c, volume: v / 100 }))}
                        onCommit={() => patch((c) => c, true)}
                      />
                    </>
                  )}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipH: !c.flipH }), true)}
                      className={`min-h-[44px] rounded-xl border text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                        selectedClip.flipH
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <FlipHorizontal className="w-4 h-4" />
                      <span>{t(lang, 'flipH')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => patch((c) => ({ ...c, flipV: !c.flipV }), true)}
                      className={`min-h-[44px] rounded-xl border text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                        selectedClip.flipV
                          ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957]'
                          : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                      }`}
                    >
                      <FlipVertical className="w-4 h-4" />
                      <span>{t(lang, 'flipV')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          (c) => ({ ...c, scale: 1, x: 0.5, y: 0.5, rotation: 0, flipH: false, flipV: false, opacity: 1 }),
                          true
                        )
                      }
                      className="min-h-[44px] rounded-xl border border-white/10 bg-[#1a1e28] text-xs text-neutral-300 flex items-center justify-center gap-1.5 cursor-pointer"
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
              <div className="flex items-center justify-between gap-2">
                {SWATCHES.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.text ? { ...c, text: { ...c.text, color: col } } : c), true)
                    }
                    style={{ backgroundColor: col }}
                    className={`w-9 h-9 rounded-full border-2 cursor-pointer ${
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
                    className={`min-h-[42px] rounded-xl border text-xs cursor-pointer ${
                      selectedClip.text?.animation === anim
                        ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957] font-semibold'
                        : 'bg-[#1a1e28] border-white/10 text-neutral-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {sheet === 'inspector' && selectedClip && selectedClip.kind === 'sticker' && selectedClip.sticker && (
            <div className="space-y-4">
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
                className="w-full min-h-[46px] rounded-2xl bg-[#0e1015] border border-white/12 px-3.5 text-sm text-white"
              />
              <div className="flex items-center justify-between gap-2">
                {SWATCHES.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      patch((c) => (c.sticker ? { ...c, sticker: { ...c.sticker, accentColor: col } } : c), true)
                    }
                    style={{ backgroundColor: col }}
                    className={`w-9 h-9 rounded-full border-2 cursor-pointer ${
                      selectedClip.sticker?.accentColor === col ? 'border-[#f24957] scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>
              <TouchSlider
                label={t(lang, 'scale')}
                value={Math.round(selectedClip.scale * 100)}
                min={40}
                max={220}
                unit="%"
                onChange={(v) => patch((c) => ({ ...c, scale: v / 100 }))}
                onCommit={() => patch((c) => c, true)}
              />
            </div>
          )}

          {sheet === 'inspector' && selectedClip && selectedClip.kind === 'audio' && (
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
          )}
        </div>
      </div>
    </div>
  );
}

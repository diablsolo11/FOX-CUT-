import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Captions,
  ChevronRight,
  Copy,
  Download,
  FolderOpen,
  Maximize2,
  Monitor,
  Music,
  Palette,
  Pause,
  Play,
  Ratio,
  Redo2,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaCache, renderFrameToCanvas } from '../engine/canvasRenderer';
import { formatTimecode, getCanvasDimensions } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  EditorProject,
  Language,
  MediaAsset,
  StickerType,
  TimelineClip,
  TrackType,
  TransitionType,
} from '../types/editor';
import { CaptionSegment, CaptionStyleId } from './AutoCaptionsPanel';
import { MobileBottomSheet, MobileSheetType } from './MobileBottomSheet';
import { MobileTimeline } from './MobileTimeline';
import { RedFoxLogo } from './RedFoxLogo';

interface MobileStudioProps {
  project: EditorProject;
  lang: Language;
  currentTime: number;
  totalDuration: number;
  isPlaying: boolean;
  isMuted: boolean;
  selectedClip: TimelineClip | null;
  selectedClipId: string | null;
  uploadedAssets: MediaAsset[];
  mediaCache: MediaCache;
  mediaVersion: number;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  snapEnabled: boolean;
  showDesktopSwitch: boolean;
  onGoHome: () => void;
  onSwitchToDesktop: () => void;
  onToggleLang: () => void;
  onOpenProjects: () => void;
  onOpenExport: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onToggleSnap: () => void;
  onChangeZoom: (zoom: number) => void;
  onAlignClips: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSelectClip: (clipId: string | null) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onImportFiles: (
    files: FileList | null,
    autoAddToTimeline?: boolean,
    targetTrack?: 'video' | 'pip',
    targetLane?: number
  ) => void;
  onAddRecordedAudio: (blob: Blob, targetLane?: number) => void;
  onAddMediaToTimeline: (asset: MediaAsset, targetLane?: number) => void;
  onAddMediaAsPip: (asset: MediaAsset, targetLane?: number) => void;
  onAddTrackLane: (track: 'pip' | 'audio') => void;
  onRemoveTrackLane: (track: 'pip' | 'audio', laneIndex: number) => void;
  onAddTextPreset: (templateId: string) => void;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  onAddSticker: (type: StickerType) => void;
  onApplyFilter: (filterId: string) => void;
  onApplyTransition: (transition: TransitionType) => void;
  onChangeTransitionDuration: (duration: number) => void;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeFps: (fps: 30 | 60) => void;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit?: boolean) => void;
  onUpdateClipTiming: (
    clipId: string,
    patch: { start?: number; duration?: number; trimStart?: number; track?: TrackType; laneIndex?: number },
    commit?: boolean
  ) => void;
  closeSheetRef?: { current: (() => boolean) | null };
}

export function MobileStudio({
  project,
  lang,
  currentTime,
  totalDuration,
  isPlaying,
  isMuted,
  selectedClip,
  selectedClipId,
  uploadedAssets,
  mediaCache,
  mediaVersion,
  canUndo,
  canRedo,
  zoom,
  snapEnabled,
  showDesktopSwitch,
  onGoHome,
  onSwitchToDesktop,
  onToggleLang,
  onOpenProjects,
  onOpenExport,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onToggleSnap,
  onChangeZoom,
  onAlignClips,
  onUndo,
  onRedo,
  onSelectClip,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onImportFiles,
  onAddRecordedAudio,
  onAddMediaToTimeline,
  onAddMediaAsPip,
  onAddTrackLane,
  onRemoveTrackLane,
  onAddTextPreset,
  onAddCaptions,
  onAddSticker,
  onApplyFilter,
  onApplyTransition,
  onChangeTransitionDuration,
  onChangeAspectRatio,
  onChangeFps,
  onUpdateClip,
  onUpdateClipTiming,
  closeSheetRef,
}: MobileStudioProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 320, h: 320 });
  const [activeSheet, setActiveSheet] = useState<MobileSheetType>(null);
  const [mediaPipMode, setMediaPipMode] = useState(false);

  useEffect(() => {
    if (!closeSheetRef) return;
    closeSheetRef.current = () => {
      if (activeSheet !== null) {
        setActiveSheet(null);
        return true;
      }
      return false;
    };
    return () => {
      closeSheetRef.current = null;
    };
  }, [activeSheet, closeSheetRef]);
  const [targetLane, setTargetLane] = useState<number>(0);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    clipId: string;
    startDist: number;
    origScale: number;
  } | null>(null);
  const [dragState, setDragState] = useState<{
    clipId: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origScale: number;
    startDist: number;
    snapX: boolean;
    snapY: boolean;
  } | null>(null);

  const dims = getCanvasDimensions(project.aspectRatio, 'preview');

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const pad = 16;
      setStageSize({
        w: Math.max(120, el.clientWidth - pad),
        h: Math.max(120, el.clientHeight - pad),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const targetRatio = dims.width / dims.height;
  let fittedW = stageSize.w;
  let fittedH = fittedW / targetRatio;
  if (fittedH > stageSize.h) {
    fittedH = stageSize.h;
    fittedW = fittedH * targetRatio;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) return;

    renderFrameToCanvas(ctx, project, currentTime, dims.width, dims.height, mediaCache, {
      selectedClipId,
      showGuides: Boolean(dragState && dragState.mode === 'move'),
      snapGuideX: dragState?.snapX,
      snapGuideY: dragState?.snapY,
    });
  }, [project, currentTime, dims.width, dims.height, mediaCache, mediaVersion, selectedClipId, dragState]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-zoom on selected sticker / text / PiP clip
    if (activePointersRef.current.size === 2) {
      const targetClip =
        selectedClip && (selectedClip.track === 'overlay' || selectedClip.track === 'pip')
          ? selectedClip
          : null;
      if (targetClip && !project.tracks[targetClip.track]?.locked) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStateRef.current = {
          clipId: targetClip.id,
          startDist: Math.max(20, dist),
          origScale: targetClip.scale,
        };
        setDragState(null);
        return;
      }
    }

    const normX = (e.clientX - rect.left) / rect.width;
    const normY = (e.clientY - rect.top) / rect.height;

    // 1. Check bottom-right resize handle of currently selected overlay/PiP clip
    if (
      selectedClip &&
      (selectedClip.track === 'overlay' || selectedClip.track === 'pip') &&
      !project.tracks[selectedClip.track]?.locked &&
      currentTime >= selectedClip.start &&
      currentTime < selectedClip.start + selectedClip.duration
    ) {
      const cx = rect.left + selectedClip.x * rect.width;
      const cy = rect.top + selectedClip.y * rect.height;
      const minSide = Math.min(rect.width, rect.height);
      const halfBoxX =
        selectedClip.kind === 'sticker'
          ? minSide * 0.11 * selectedClip.scale + 10
          : selectedClip.track === 'pip'
          ? minSide * 0.45 * selectedClip.scale
          : rect.width * 0.2 * selectedClip.scale + 10;
      const halfBoxY =
        selectedClip.kind === 'sticker'
          ? minSide * 0.11 * selectedClip.scale + 10
          : selectedClip.track === 'pip'
          ? minSide * 0.34 * selectedClip.scale
          : rect.height * 0.08 * selectedClip.scale + 10;
      const handleX = cx + halfBoxX;
      const handleY = cy + halfBoxY;

      if (Math.hypot(e.clientX - handleX, e.clientY - handleY) < 34) {
        canvas.setPointerCapture(e.pointerId);
        const startDist = Math.max(18, Math.hypot(e.clientX - cx, e.clientY - cy));
        setDragState({
          clipId: selectedClip.id,
          mode: 'resize',
          startX: e.clientX,
          startY: e.clientY,
          origX: selectedClip.x,
          origY: selectedClip.y,
          origScale: selectedClip.scale,
          startDist,
          snapX: false,
          snapY: false,
        });
        return;
      }
    }

    const hitOverlay = project.clips
      .filter(
        (c) =>
          c.track === 'overlay' &&
          !project.tracks.overlay.hidden &&
          !project.tracks.overlay.locked &&
          currentTime >= c.start &&
          currentTime < c.start + c.duration
      )
      .reverse()
      .find(
        (c) =>
          Math.abs(normX - c.x) < 0.24 * Math.max(0.75, c.scale) &&
          Math.abs(normY - c.y) < 0.16 * Math.max(0.75, c.scale)
      );

    const hitPip =
      hitOverlay ||
      project.clips
        .filter(
          (c) =>
            c.track === 'pip' &&
            !project.tracks.pip?.hidden &&
            !project.tracks.pip?.locked &&
            currentTime >= c.start &&
            currentTime < c.start + c.duration
        )
        .reverse()
        .find((c) => {
          const hitR = Math.max(0.2, 0.44 * c.scale);
          return Math.abs(normX - c.x) < hitR && Math.abs(normY - c.y) < hitR;
        });

    if (hitPip) {
      onSelectClip(hitPip.id);
      canvas.setPointerCapture(e.pointerId);
      setDragState({
        clipId: hitPip.id,
        mode: 'move',
        startX: e.clientX,
        startY: e.clientY,
        origX: hitPip.x,
        origY: hitPip.y,
        origScale: hitPip.scale,
        startDist: 1,
        snapX: false,
        snapY: false,
      });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Active 2-finger pinch scaling
    if (pinchStateRef.current && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchStateRef.current.startDist;
      const nextScale = Number(
        Math.max(0.25, Math.min(3.5, pinchStateRef.current.origScale * ratio)).toFixed(2)
      );
      onUpdateClip(pinchStateRef.current.clipId, (c) => ({ ...c, scale: nextScale }), false);
      return;
    }

    if (!dragState) return;
    const rect = canvasRef.current.getBoundingClientRect();

    if (dragState.mode === 'resize') {
      const cx = rect.left + dragState.origX * rect.width;
      const cy = rect.top + dragState.origY * rect.height;
      const currDist = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
      const nextScale = Number(
        Math.max(0.25, Math.min(3.5, dragState.origScale * (currDist / dragState.startDist))).toFixed(2)
      );
      onUpdateClip(dragState.clipId, (c) => ({ ...c, scale: nextScale }), false);
      return;
    }

    const dx = (e.clientX - dragState.startX) / rect.width;
    const dy = (e.clientY - dragState.startY) / rect.height;
    let nextX = Math.max(0.05, Math.min(0.95, dragState.origX + dx));
    let nextY = Math.max(0.05, Math.min(0.95, dragState.origY + dy));
    let snapX = false;
    let snapY = false;
    if (snapEnabled) {
      if (Math.abs(nextX - 0.5) < 0.03) {
        nextX = 0.5;
        snapX = true;
      }
      if (Math.abs(nextY - 0.5) < 0.03) {
        nextY = 0.5;
        snapY = true;
      }
    }
    setDragState((prev) => (prev ? { ...prev, snapX, snapY } : null));
    onUpdateClip(dragState.clipId, (c) => ({ ...c, x: nextX, y: nextY }), false);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);

    if (pinchStateRef.current && activePointersRef.current.size < 2) {
      const clip = project.clips.find((c) => c.id === pinchStateRef.current?.clipId);
      if (clip) {
        onUpdateClip(clip.id, (c) => ({ ...c, scale: clip.scale }), true);
      }
      pinchStateRef.current = null;
    }

    if (dragState) {
      const clip = project.clips.find((c) => c.id === dragState.clipId);
      if (clip) {
        onUpdateClip(clip.id, (c) => ({ ...c, x: clip.x, y: clip.y, scale: clip.scale }), true);
      }
      setDragState(null);
    }

    if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
  };

  const handleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (el.requestFullscreen) {
      void el.requestFullscreen();
    }
  };

  const canSplit = Boolean(
    selectedClip &&
      !project.tracks[selectedClip.track].locked &&
      currentTime > selectedClip.start + 0.15 &&
      currentTime < selectedClip.start + selectedClip.duration - 0.15
  );

  // Main bottom toolbar items (thumb-zone 48px targets with Captions & Transitions directly reachable)
  const rootTools: { id: MobileSheetType; label: string; icon: React.ReactNode }[] = [
    { id: 'media', label: t(lang, 'tabMedia'), icon: <FolderOpen className="w-5 h-5" /> },
    { id: 'audio', label: t(lang, 'tabAudio'), icon: <Music className="w-5 h-5" /> },
    { id: 'text', label: t(lang, 'tabText'), icon: <Type className="w-5 h-5" /> },
    { id: 'captions', label: t(lang, 'tabCaptions'), icon: <Captions className="w-5 h-5" /> },
    { id: 'filters', label: t(lang, 'tabFilters'), icon: <Palette className="w-5 h-5" /> },
    { id: 'transitions', label: t(lang, 'tabTransitions'), icon: <ArrowRightLeft className="w-5 h-5" /> },
    { id: 'stickers', label: t(lang, 'tabStickers'), icon: <Sparkles className="w-5 h-5" /> },
    { id: 'format', label: t(lang, 'mobileFormat'), icon: <Ratio className="w-5 h-5" /> },
  ];

  return (
    <div className="h-[100dvh] w-full max-w-[100vw] flex flex-col bg-[#0b0a0d] text-white overflow-hidden select-none">
      {/* Compact CapCut Mobile Top Bar (safe-area aware) */}
      <header className="shrink-0 pt-safe bg-[#131116]/95 backdrop-blur-md border-b border-white/[0.08] z-30">
        <div className="h-12 px-2.5 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-0.5 min-w-0">
            <button
              type="button"
              onClick={onGoHome}
              title={t(lang, 'homeBack')}
              className="min-h-[44px] px-2 rounded-xl text-neutral-200 hover:bg-white/[0.06] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RedFoxLogo className="w-7 h-7 rounded-full shrink-0" />
              <span className="font-display text-base font-extrabold text-white whitespace-nowrap">
                Fox<span className="text-[#f24957]">Cut</span>
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenProjects}
              className="min-h-[40px] px-2 rounded-xl text-[11px] font-medium text-neutral-400 hover:text-white cursor-pointer whitespace-nowrap"
            >
              {t(lang, 'navProjects')}
            </button>
            <button
              type="button"
              onClick={onToggleLang}
              className="min-h-[40px] min-w-[34px] px-1.5 rounded-xl text-[11px] font-mono-tabular text-neutral-400 hover:text-white cursor-pointer"
            >
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {showDesktopSwitch && (
              <button
                type="button"
                onClick={onSwitchToDesktop}
                title={t(lang, 'modeDesktop')}
                className="min-h-[38px] px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-neutral-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Monitor className="w-3.5 h-3.5 text-[#f24957]" />
                <span className="hidden sm:inline">{t(lang, 'modeDesktop')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSheet('format')}
              className="min-h-[38px] px-2 rounded-xl bg-white/[0.06] text-[11px] font-mono-tabular text-neutral-200 cursor-pointer"
            >
              {project.aspectRatio}
            </button>
            <button
              type="button"
              onClick={onOpenExport}
              className="min-h-[38px] px-3 rounded-xl bg-[#d92b3a] hover:bg-[#ec3a49] active:scale-95 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-transform whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t(lang, 'exportBtn')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Live Video Preview Viewport */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 w-full flex items-center justify-center p-2 bg-[#08070a] relative overflow-hidden"
      >
        <div
          className="relative flex items-center justify-center bg-black shadow-2xl ring-1 ring-white/10 overflow-hidden rounded-sm"
          style={{
            width: `${Math.round(fittedW)}px`,
            height: `${Math.round(fittedH)}px`,
          }}
        >
          <canvas
            ref={canvasRef}
            width={dims.width}
            height={dims.height}
            style={{ touchAction: 'none' }}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className="w-full h-full block"
          />
        </div>
      </div>

      {/* Slim CapCut Mobile Playback & Quick History Strip */}
      <div
        className="h-11 shrink-0 px-3 bg-[#100e13] border-t border-white/[0.06] flex items-center justify-between gap-2"
        dir="ltr"
      >
        <div className="flex items-center gap-1 font-mono-tabular text-[11px] min-w-[112px]">
          <span className="text-[#f24957] font-semibold">{formatTimecode(currentTime)}</span>
          <span className="text-neutral-600">/</span>
          <span className="text-neutral-400">{formatTimecode(totalDuration)}</span>
        </div>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? t(lang, 'pause') : t(lang, 'play')}
          className="w-11 h-11 -my-1 rounded-full flex items-center justify-center text-white hover:text-[#f24957] active:scale-90 transition-transform cursor-pointer"
        >
          {isPlaying ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex items-center gap-0.5 min-w-[112px] justify-end">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-neutral-300 disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-neutral-300 disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-neutral-300 cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            className="hidden sm:flex w-10 h-10 rounded-xl items-center justify-center text-neutral-300 cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Touch-Optimized Multi-Track Timeline */}
      <MobileTimeline
        project={project}
        lang={lang}
        currentTime={currentTime}
        totalDuration={totalDuration}
        selectedClipId={selectedClipId}
        zoom={zoom}
        snapEnabled={snapEnabled}
        onSelectClip={onSelectClip}
        onSeek={onSeek}
        onOpenAddMedia={(lane) => {
          setTargetLane(lane ?? 0);
          setMediaPipMode(false);
          setActiveSheet('media');
        }}
        onOpenAddPip={(lane) => {
          setTargetLane(lane ?? 0);
          setMediaPipMode(true);
          setActiveSheet('media');
        }}
        onOpenAddAudio={(lane) => {
          setTargetLane(lane ?? 0);
          setActiveSheet('audio');
        }}
        onAddTrackLane={onAddTrackLane}
        onRemoveTrackLane={onRemoveTrackLane}
        onToggleSnap={onToggleSnap}
        onChangeZoom={onChangeZoom}
        onAlignClips={onAlignClips}
        onUpdateClipTiming={onUpdateClipTiming}
      />

      {/* CapCut Mobile Thumb-Zone Bottom Tool Bar */}
      <nav className="h-16 shrink-0 bg-[#131116]/95 backdrop-blur-md border-t border-white/[0.08] px-2 pb-safe flex items-center overflow-x-auto no-scrollbar z-30">
        {!selectedClip ? (
          <div className="flex items-center justify-start sm:justify-around gap-1 min-w-full">
            {rootTools.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTargetLane(0);
                  if (item.id === 'media') setMediaPipMode(false);
                  setActiveSheet(item.id);
                }}
                className={`min-w-[56px] min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer active:scale-95 shrink-0 ${
                  activeSheet === item.id
                    ? 'text-[#f24957]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {item.icon}
                <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="w-full flex items-center justify-start sm:justify-around gap-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveSheet(null);
                onSelectClip(null);
              }}
              className="min-w-[52px] min-h-[48px] px-2 rounded-xl bg-white/[0.06] text-neutral-200 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer"
            >
              <ChevronRight className={`w-5 h-5 ${lang === 'en' ? 'rotate-180' : ''}`} />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {t(lang, 'mobileBack')}
              </span>
            </button>

            <button
              type="button"
              onClick={onSplitAtPlayhead}
              disabled={!canSplit}
              className="min-w-[56px] min-h-[48px] px-2 rounded-xl text-neutral-100 disabled:opacity-35 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95"
            >
              <Scissors className="w-5 h-5 text-[#f24957]" />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {t(lang, 'split').split(' ')[0]}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSheet('inspector')}
              className="min-w-[56px] min-h-[48px] px-2 rounded-xl text-neutral-100 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95"
            >
              <SlidersHorizontal className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {t(lang, 'mobileEdit')}
              </span>
            </button>

            {(selectedClip.track === 'video' || selectedClip.track === 'pip') && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveSheet('filters')}
                  className="min-w-[56px] min-h-[48px] px-2 rounded-xl text-neutral-100 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95"
                >
                  <Palette className="w-5 h-5" />
                  <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                    {t(lang, 'tabFilters')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSheet('transitions')}
                  className="min-w-[56px] min-h-[48px] px-2 rounded-xl text-neutral-100 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95"
                >
                  <ArrowRightLeft className="w-5 h-5" />
                  <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                    {t(lang, 'tabTransitions')}
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onDuplicateSelected}
              className="min-w-[56px] min-h-[48px] px-2 rounded-xl text-neutral-100 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95"
            >
              <Copy className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {t(lang, 'duplicate')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSheet(null);
                onDeleteSelected();
              }}
              className="min-w-[56px] min-h-[48px] px-2 rounded-xl text-rose-400 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95"
            >
              <Trash2 className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {t(lang, 'deleteClip')}
              </span>
            </button>
          </div>
        )}
      </nav>

      {/* Translucent Slide-Up Bottom Sheet */}
      <MobileBottomSheet
        sheet={activeSheet}
        mediaPipMode={mediaPipMode}
        onChangeMediaPipMode={setMediaPipMode}
        lang={lang}
        project={project}
        uploadedAssets={uploadedAssets}
        selectedClip={selectedClip}
        currentTime={currentTime}
        onClose={() => setActiveSheet(null)}
        onImportFiles={(files, autoAdd, track) => onImportFiles(files, autoAdd, track, targetLane)}
        onAddRecordedAudio={(blob) => onAddRecordedAudio(blob, targetLane)}
        onAddMediaToTimeline={(asset) => onAddMediaToTimeline(asset, targetLane)}
        onAddMediaAsPip={(asset) => onAddMediaAsPip(asset, targetLane)}
        onAddTextPreset={onAddTextPreset}
        onAddCaptions={onAddCaptions}
        onAddSticker={onAddSticker}
        onApplyFilter={onApplyFilter}
        onApplyTransition={onApplyTransition}
        onChangeTransitionDuration={onChangeTransitionDuration}
        onChangeAspectRatio={onChangeAspectRatio}
        onChangeFps={onChangeFps}
        onUpdateClip={onUpdateClip}
      />
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Brush,
  Captions,
  Check,
  ChevronRight,
  Copy,
  Crop,
  Download,
  Droplets,
  Film,
  Flame,
  Gauge,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Mic,
  Monitor,
  Move,
  Music,
  Palette,
  Pause,
  Play,
  Ratio,
  Redo2,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  UserCheck,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { BG_SWATCH_COLORS, DEFAULT_AUDIO_FX } from '../data/presets';
import { MediaCache, renderFrameToCanvas } from '../engine/canvasRenderer';
import { formatTimecode, getCanvasDimensions } from '../engine/mediaUtils';
import { triggerHaptic } from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import {
  AspectRatio,
  CanvasBgMode,
  DrawStroke,
  EditorProject,
  Language,
  MediaAsset,
  StickerType,
  TimelineClip,
  TrackType,
  TransitionType,
} from '../types/editor';
import { CaptionSegment, CaptionStyleId } from './AutoCaptionsPanel';
import { EffectsCategoryTab, MobileBottomSheet, MobileSheetType } from './MobileBottomSheet';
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
  onToggleMuteVideoTrack: () => void;
  onCaptureCover: () => string | null;
  onSetCoverImage: (file: File) => Promise<string | null>;
  subscribePlaybackTime?: (cb: (time: number) => void) => () => void;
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
  onReplaceClipWithFiles: (files: FileList | null) => void;
  onReplaceClipWithAsset: (asset: MediaAsset) => void;
  onToggleSelectedOverlay: () => 'video' | 'pip' | null;
  onExtractAudioFromActive: () => boolean;
  onFreezeFrameAtPlayhead: () => boolean;
  onSaveDrawStrokes: (strokes: DrawStroke[]) => void;
  onAddRecordedAudio: (blob: Blob, targetLane?: number) => void;
  onAddTtsAudio: (text: string, speechLang: 'ar' | 'en' | 'fr', tone?: 'neutral' | 'deep' | 'bright') => void;
  onAddMediaToTimeline: (asset: MediaAsset, targetLane?: number) => void;
  onAddMediaAsPip: (asset: MediaAsset, targetLane?: number) => void;
  onAddTrackLane: (track: 'pip' | 'audio') => void;
  onRemoveTrackLane: (track: 'pip' | 'audio', laneIndex: number) => void;
  onAddTextPreset: (templateId: string, customContent?: string) => void;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  onAddSticker: (type: StickerType) => void;
  onImportCustomSticker?: (file: File) => void;
  onAddTimelineEffect?: (effectId: string, intensity?: number) => void;
  onApplyFilter: (filterId: string) => void;
  onApplyTransition: (transition: TransitionType) => void;
  onApplyTransitionToAll?: (transition: TransitionType, duration: number) => void;
  onChangeTransitionDuration: (duration: number) => void;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeFps: (fps: 30 | 60) => void;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit?: boolean) => void;
  onUpdateClipTiming: (
    clipId: string,
    patch: { start?: number; duration?: number; trimStart?: number; track?: TrackType; laneIndex?: number },
    commit?: boolean
  ) => void;
  onApplyBackgroundToAll: (
    fitMode: 'contain' | 'cover',
    canvasBg: CanvasBgMode,
    customBgColor?: string
  ) => void;
  closeSheetRef?: { current: (() => boolean) | null };
}

type RootSubmenu = null | 'audio' | 'text' | 'effects';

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
  onToggleMuteVideoTrack,
  onCaptureCover,
  onSetCoverImage,
  subscribePlaybackTime,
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
  onReplaceClipWithFiles,
  onReplaceClipWithAsset,
  onToggleSelectedOverlay,
  onExtractAudioFromActive,
  onFreezeFrameAtPlayhead,
  onSaveDrawStrokes,
  onAddRecordedAudio,
  onAddTtsAudio,
  onAddMediaToTimeline,
  onAddMediaAsPip,
  onAddTrackLane,
  onRemoveTrackLane,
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
  onUpdateClipTiming,
  onApplyBackgroundToAll,
  closeSheetRef,
}: MobileStudioProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 320, h: 320 });
  const [activeSheet, setActiveSheet] = useState<MobileSheetType>(null);
  const [effectsTab, setEffectsTab] = useState<EffectsCategoryTab>('all');
  const [audioFxFocus, setAudioFxFocus] = useState<'noise' | 'effects'>('noise');
  const [rootSubmenu, setRootSubmenu] = useState<RootSubmenu>(null);
  const [targetLane, setTargetLane] = useState<number>(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Interactive Draw mode state
  const [isDrawMode, setIsDrawMode] = useState(false);
  const [drawColor, setDrawColor] = useState('#f24957');
  const [drawSize, setDrawSize] = useState(8);
  const [drawStrokes, setDrawStrokes] = useState<DrawStroke[]>([]);
  const activeStrokeRef = useRef<DrawStroke | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2200);
  };

  useEffect(() => {
    if (!closeSheetRef) return;
    closeSheetRef.current = () => {
      if (isDrawMode) {
        setIsDrawMode(false);
        setDrawStrokes([]);
        return true;
      }
      if (activeSheet !== null) {
        setActiveSheet(null);
        return true;
      }
      if (rootSubmenu !== null) {
        setRootSubmenu(null);
        return true;
      }
      return false;
    };
    return () => {
      closeSheetRef.current = null;
    };
  }, [activeSheet, isDrawMode, rootSubmenu, closeSheetRef]);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    clipId: string;
    startDist: number;
    startAngle: number;
    startMidX: number;
    startMidY: number;
    origScale: number;
    origRotation: number;
    origX: number;
    origY: number;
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
      const pad = 12;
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

  const latestRenderArgsRef = useRef({
    project,
    width: dims.width,
    height: dims.height,
    mediaCache,
    selectedClipId,
    dragState,
  });
  latestRenderArgsRef.current = {
    project,
    width: dims.width,
    height: dims.height,
    mediaCache,
    selectedClipId,
    dragState,
  };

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

  useEffect(() => {
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime((tSec) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
        if (ctx) {
          const args = latestRenderArgsRef.current;
          renderFrameToCanvas(ctx, args.project, tSec, args.width, args.height, args.mediaCache, {
            selectedClipId: args.selectedClipId,
            showGuides: Boolean(args.dragState && args.dragState.mode === 'move'),
            snapGuideX: args.dragState?.snapX,
            snapGuideY: args.dragState?.snapY,
          });
        }
      }
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecode(tSec);
      }
    });
  }, [subscribePlaybackTime]);

  // Render live drawing preview canvas when in Draw Mode
  useEffect(() => {
    const dc = drawCanvasRef.current;
    if (!dc || !isDrawMode) return;
    const ctx = dc.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, dc.width, dc.height);
    const minSide = Math.min(dc.width, dc.height);
    const renderStroke = (stroke: DrawStroke) => {
      if (stroke.points.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = Math.max(2, (stroke.size / 720) * minSide);
      if (stroke.points.length === 1) {
        const p = stroke.points[0];
        ctx.beginPath();
        ctx.arc(p.x * dc.width, p.y * dc.height, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x * dc.width, stroke.points[0].y * dc.height);
        for (let i = 1; i < stroke.points.length - 1; i++) {
          const p0 = stroke.points[i];
          const p1 = stroke.points[i + 1];
          const mx = ((p0.x + p1.x) / 2) * dc.width;
          const my = ((p0.y + p1.y) / 2) * dc.height;
          ctx.quadraticCurveTo(p0.x * dc.width, p0.y * dc.height, mx, my);
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x * dc.width, last.y * dc.height);
        ctx.stroke();
      }
      ctx.restore();
    };
    drawStrokes.forEach(renderStroke);
    if (activeStrokeRef.current) renderStroke(activeStrokeRef.current);
  }, [drawStrokes, isDrawMode, dims.width, dims.height]);

  const activeMainVideoClip =
    project.clips.find(
      (c) =>
        c.track === 'video' &&
        !project.tracks.video.hidden &&
        currentTime >= c.start &&
        currentTime < c.start + c.duration
    ) || null;

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || isDrawMode) return;
    const rect = canvas.getBoundingClientRect();
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-resize & two-finger pan for ANY active clip (including main V1 video!)
    if (activePointersRef.current.size === 2) {
      const targetClip =
        (selectedClip &&
        (selectedClip.track === 'overlay' || selectedClip.track === 'pip' || selectedClip.track === 'video') &&
        currentTime >= selectedClip.start &&
        currentTime < selectedClip.start + selectedClip.duration
          ? selectedClip
          : null) || activeMainVideoClip;

      if (targetClip && !project.tracks[targetClip.track]?.locked) {
        onSelectClip(targetClip.id);
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const angle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        pinchStateRef.current = {
          clipId: targetClip.id,
          startDist: Math.max(20, dist),
          startAngle: angle,
          startMidX: midX,
          startMidY: midY,
          origScale: targetClip.scale,
          origRotation: targetClip.rotation || 0,
          origX: targetClip.x,
          origY: targetClip.y,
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
          Math.abs(normX - c.x) < (c.kind === 'draw' ? 0.45 : 0.24 * Math.max(0.75, c.scale)) &&
          Math.abs(normY - c.y) < (c.kind === 'draw' ? 0.45 : 0.16 * Math.max(0.75, c.scale))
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

    const hitTarget = hitPip || (!project.tracks.video.locked ? activeMainVideoClip : null);

    if (hitTarget) {
      onSelectClip(hitTarget.id);
      canvas.setPointerCapture(e.pointerId);
      setDragState({
        clipId: hitTarget.id,
        mode: 'move',
        startX: e.clientX,
        startY: e.clientY,
        origX: hitTarget.x,
        origY: hitTarget.y,
        origScale: hitTarget.scale,
        startDist: 1,
        snapX: false,
        snapY: false,
      });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || isDrawMode) return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const rect = canvasRef.current.getBoundingClientRect();

    // Active 2-finger pinch scaling, rotation, and smooth two-finger pan
    if (pinchStateRef.current && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const angle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const ratio = dist / pinchStateRef.current.startDist;
      const nextScale = Number(
        Math.max(0.25, Math.min(3.5, pinchStateRef.current.origScale * ratio)).toFixed(2)
      );
      let deltaAngle = angle - pinchStateRef.current.startAngle;
      if (deltaAngle > 180) deltaAngle -= 360;
      if (deltaAngle < -180) deltaAngle += 360;
      let nextRot = Math.round(pinchStateRef.current.origRotation + deltaAngle);
      if (snapEnabled) {
        for (const snapDeg of [-180, -90, 0, 90, 180]) {
          if (Math.abs(nextRot - snapDeg) <= 4) {
            nextRot = snapDeg;
            break;
          }
        }
      }
      let nextX = Math.max(
        0.05,
        Math.min(0.95, pinchStateRef.current.origX + (midX - pinchStateRef.current.startMidX) / rect.width)
      );
      let nextY = Math.max(
        0.05,
        Math.min(0.95, pinchStateRef.current.origY + (midY - pinchStateRef.current.startMidY) / rect.height)
      );
      if (snapEnabled) {
        if (Math.abs(nextX - 0.5) < 0.025) nextX = 0.5;
        if (Math.abs(nextY - 0.5) < 0.025) nextY = 0.5;
      }
      onUpdateClip(
        pinchStateRef.current.clipId,
        (c) => ({ ...c, scale: nextScale, rotation: nextRot, x: nextX, y: nextY }),
        false
      );
      return;
    }

    if (!dragState) return;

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
    setDragState((prev) =>
      prev && (prev.snapX !== snapX || prev.snapY !== snapY) ? { ...prev, snapX, snapY } : prev
    );
    onUpdateClip(dragState.clipId, (c) => ({ ...c, x: nextX, y: nextY }), false);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);

    if (pinchStateRef.current && activePointersRef.current.size < 2) {
      const clip = project.clips.find((c) => c.id === pinchStateRef.current?.clipId);
      if (clip) {
        onUpdateClip(
          clip.id,
          (c) => ({ ...c, scale: clip.scale, rotation: clip.rotation, x: clip.x, y: clip.y }),
          true
        );
        triggerHaptic('light');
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

  // Interactive finger draw handlers
  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dc = drawCanvasRef.current;
    if (!dc) return;
    dc.setPointerCapture(e.pointerId);
    const rect = dc.getBoundingClientRect();
    const pt = {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
    activeStrokeRef.current = { color: drawColor, size: drawSize, points: [pt] };
    setDrawStrokes((s) => [...s]);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dc = drawCanvasRef.current;
    if (!dc || !activeStrokeRef.current) return;
    const rect = dc.getBoundingClientRect();
    const pt = {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
    activeStrokeRef.current.points.push(pt);
    setDrawStrokes((s) => [...s]);
  };

  const handleDrawPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      setDrawStrokes((prev) => [...prev, finished]);
    }
    if (drawCanvasRef.current?.hasPointerCapture(e.pointerId)) {
      drawCanvasRef.current.releasePointerCapture(e.pointerId);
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

  const openEffectsCategory = (cat: EffectsCategoryTab) => {
    setEffectsTab(cat);
    setActiveSheet('effects');
  };

  const toggleFlagWithToast = (
    clip: TimelineClip,
    updater: (c: TimelineClip) => TimelineClip,
    msg: string
  ) => {
    onUpdateClip(clip.id, updater, true);
    showToast(msg);
  };

  // CapCut Root Bottom Toolbar items (exact match to CapCut screenshots)
  const rootBarItems: { id: string; label: string; icon: React.ReactNode; onClick: () => void }[] = [
    {
      id: 'edit',
      label: t(lang, 'capEdit'),
      icon: <Scissors className="w-5 h-5" />,
      onClick: () => {
        if (activeMainVideoClip) {
          onSelectClip(activeMainVideoClip.id);
        } else {
          setActiveSheet('media');
        }
      },
    },
    {
      id: 'audio',
      label: t(lang, 'capAudio'),
      icon: <Music className="w-5 h-5" />,
      onClick: () => setRootSubmenu('audio'),
    },
    {
      id: 'text',
      label: t(lang, 'capText'),
      icon: <Type className="w-5 h-5" />,
      onClick: () => setRootSubmenu('text'),
    },
    {
      id: 'effects',
      label: t(lang, 'capEffects'),
      icon: <Sparkles className="w-5 h-5" />,
      onClick: () => setRootSubmenu('effects'),
    },
    {
      id: 'overlay',
      label: t(lang, 'capOverlay'),
      icon: <Layers className="w-5 h-5" />,
      onClick: () => setActiveSheet('overlay_media'),
    },
    {
      id: 'filters',
      label: t(lang, 'capFilters'),
      icon: <Palette className="w-5 h-5" />,
      onClick: () => setActiveSheet('filters'),
    },
    {
      id: 'adjust',
      label: t(lang, 'capAdjust'),
      icon: <SlidersHorizontal className="w-5 h-5" />,
      onClick: () => setActiveSheet('adjust'),
    },
    {
      id: 'stickers',
      label: t(lang, 'capStickers'),
      icon: <Flame className="w-5 h-5" />,
      onClick: () => setActiveSheet('stickers'),
    },
    {
      id: 'aspect',
      label: t(lang, 'capAspectRatio'),
      icon: <Ratio className="w-5 h-5" />,
      onClick: () => setActiveSheet('format'),
    },
    {
      id: 'background',
      label: t(lang, 'capBackground'),
      icon: <Square className="w-5 h-5" />,
      onClick: () => setActiveSheet('background'),
    },
  ];

  const renderToolBtn = (
    key: string,
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    options?: { active?: boolean; disabled?: boolean; danger?: boolean }
  ) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      disabled={options?.disabled}
      className={`min-w-[58px] min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer active:scale-95 shrink-0 disabled:opacity-35 ${
        options?.danger
          ? 'text-rose-400'
          : options?.active
          ? 'text-[#22d3ee]'
          : 'text-neutral-200 hover:text-white'
      }`}
    >
      {icon}
      <span className="text-[10px] font-medium leading-none whitespace-nowrap">{label}</span>
    </button>
  );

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
              className="min-h-[38px] px-3 rounded-xl bg-[#22d3ee] hover:bg-[#38bdf8] active:scale-95 text-[#081014] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-transform whitespace-nowrap"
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
        className="flex-1 min-h-0 w-full flex items-center justify-center p-1.5 bg-[#08070a] relative overflow-hidden"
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

          {/* CapCut-style 9:16 Two-Finger Pinch Resize Hint at top of portrait frame */}
          {project.aspectRatio === '9:16' && activeMainVideoClip && !isDrawMode && (
            <div className="absolute top-2 inset-x-2 text-center pointer-events-none z-10">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-black/45 text-[10px] font-medium text-white/90 tracking-tight drop-shadow">
                {t(lang, 'resizeVideoHint')}
              </span>
            </div>
          )}

          {/* Live Draw Overlay Canvas when in Draw Mode */}
          {isDrawMode && (
            <canvas
              ref={drawCanvasRef}
              width={dims.width}
              height={dims.height}
              style={{ touchAction: 'none' }}
              onPointerDown={handleDrawPointerDown}
              onPointerMove={handleDrawPointerMove}
              onPointerUp={handleDrawPointerUp}
              onPointerCancel={handleDrawPointerUp}
              className="absolute inset-0 w-full h-full z-20 cursor-crosshair"
            />
          )}
        </div>

        {/* Non-blocking Toast Confirmation */}
        {toastMsg && (
          <div className="absolute bottom-3 inset-x-0 flex justify-center pointer-events-none z-30">
            <div className="px-3.5 py-1.5 rounded-full bg-[#151822]/95 border border-[#22d3ee]/40 text-xs font-bold text-white shadow-xl">
              {toastMsg}
            </div>
          </div>
        )}
      </div>

      {/* Slim CapCut Mobile Playback & Quick History Strip */}
      <div
        className="h-11 shrink-0 px-3 bg-[#100e13] border-t border-white/[0.06] flex items-center justify-between gap-2"
        dir="ltr"
      >
        <div className="flex items-center gap-1 font-mono-tabular text-[11px] min-w-[112px]">
          <span ref={timecodeRef} className="text-[#f24957] font-semibold">
            {formatTimecode(currentTime)}
          </span>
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

      {/* Draw Brush Controls Bar OR Touch Multi-Track Timeline */}
      {isDrawMode ? (
        <div className="shrink-0 bg-[#14161e] border-t border-white/10 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-white">{t(lang, 'drawHint')}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrawStrokes((s) => s.slice(0, -1))}
                disabled={drawStrokes.length === 0}
                className="px-2.5 h-8 rounded-lg bg-white/[0.08] text-xs font-semibold text-neutral-200 disabled:opacity-35 cursor-pointer"
              >
                {t(lang, 'drawUndo')}
              </button>
              <button
                type="button"
                onClick={() => setDrawStrokes([])}
                disabled={drawStrokes.length === 0}
                className="px-2.5 h-8 rounded-lg bg-white/[0.08] text-xs font-semibold text-neutral-200 disabled:opacity-35 cursor-pointer"
              >
                {t(lang, 'drawClear')}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            {BG_SWATCH_COLORS.map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setDrawColor(col)}
                style={{ backgroundColor: col }}
                className={`w-7 h-7 rounded-full border-2 shrink-0 cursor-pointer ${
                  drawColor === col ? 'border-[#22d3ee] scale-110' : 'border-white/25'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-neutral-300 shrink-0">{t(lang, 'drawBrushSize')}</span>
            <input
              type="range"
              min={3}
              max={24}
              value={drawSize}
              onChange={(e) => setDrawSize(Number(e.target.value))}
              className="studio-slider flex-1"
            />
            <button
              type="button"
              onClick={() => {
                setIsDrawMode(false);
                setDrawStrokes([]);
              }}
              className="px-3 h-9 rounded-xl bg-white/[0.08] text-xs font-bold text-neutral-200 cursor-pointer inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t(lang, 'cancel')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (drawStrokes.length > 0) {
                  onSaveDrawStrokes(drawStrokes);
                }
                setIsDrawMode(false);
                setDrawStrokes([]);
              }}
              className="px-3.5 h-9 rounded-xl bg-[#22d3ee] text-[#081014] text-xs font-extrabold cursor-pointer inline-flex items-center gap-1"
            >
              <Check className="w-4 h-4" />
              <span>{t(lang, 'drawDone')}</span>
            </button>
          </div>
        </div>
      ) : (
        <MobileTimeline
          project={project}
          lang={lang}
          currentTime={currentTime}
          subscribePlaybackTime={subscribePlaybackTime}
          totalDuration={totalDuration}
          selectedClipId={selectedClipId}
          zoom={zoom}
          snapEnabled={snapEnabled}
          onSelectClip={(id) => {
            onSelectClip(id);
            if (id) setRootSubmenu(null);
          }}
          onSeek={onSeek}
          onOpenAddMedia={(lane) => {
            setTargetLane(lane ?? 0);
            setActiveSheet('media');
          }}
          onOpenAddPip={(lane) => {
            setTargetLane(lane ?? 0);
            setActiveSheet('overlay_media');
          }}
          onOpenAddAudio={(lane) => {
            setTargetLane(lane ?? 0);
            setActiveSheet('audio');
          }}
          onOpenAddText={() => setActiveSheet('text')}
          onToggleMuteVideoTrack={onToggleMuteVideoTrack}
          onCaptureCover={() => {
            if (!project.coverThumbnail) {
              onCaptureCover();
            }
            setActiveSheet('cover');
          }}
          onAddTrackLane={onAddTrackLane}
          onRemoveTrackLane={onRemoveTrackLane}
          onToggleSnap={onToggleSnap}
          onChangeZoom={onChangeZoom}
          onAlignClips={onAlignClips}
          onSplitAtPlayhead={onSplitAtPlayhead}
          canSplit={canSplit}
          onOpenTransitionForClip={(clipId) => {
            onSelectClip(clipId);
            setRootSubmenu(null);
            setActiveSheet('transitions');
          }}
          onUpdateClipTiming={onUpdateClipTiming}
        />
      )}

      {/* CapCut Multi-Level Thumb-Zone Bottom Tool Bar */}
      <nav className="h-16 shrink-0 bg-[#131116]/95 backdrop-blur-md border-t border-white/[0.08] px-2 pb-safe flex items-center overflow-x-auto no-scrollbar z-30">
        {!selectedClip ? (
          rootSubmenu === null ? (
            <div className="flex items-center justify-start sm:justify-around gap-1 min-w-full">
              {rootBarItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTargetLane(0);
                    item.onClick();
                  }}
                  className="min-w-[58px] min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer active:scale-95 shrink-0 text-neutral-200 hover:text-white"
                >
                  {item.icon}
                  <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-start sm:justify-around gap-1.5 min-w-full">
              <button
                type="button"
                onClick={() => setRootSubmenu(null)}
                className="min-w-[50px] min-h-[48px] px-2 rounded-xl bg-white/[0.06] text-neutral-200 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer"
              >
                <ChevronRight className={`w-5 h-5 ${lang === 'en' ? 'rotate-180' : ''}`} />
                <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                  {t(lang, 'mobileBack')}
                </span>
              </button>

              {rootSubmenu === 'audio' && (
                <>
                  {renderToolBtn('sounds', t(lang, 'capSounds'), <Music className="w-5 h-5" />, () =>
                    setActiveSheet('audio')
                  )}
                  {renderToolBtn('sfx', t(lang, 'capSoundFx'), <AudioWaveform className="w-5 h-5" />, () =>
                    setActiveSheet('audio_sfx')
                  )}
                  {renderToolBtn('extract', t(lang, 'capExtract'), <Film className="w-5 h-5" />, () => {
                    if (onExtractAudioFromActive()) showToast(t(lang, 'audioExtractedToast'));
                  })}
                  {renderToolBtn('record', t(lang, 'capRecord'), <Mic className="w-5 h-5 text-[#f24957]" />, () =>
                    setActiveSheet('record')
                  )}
                  {renderToolBtn(
                    'tts',
                    t(lang, 'capTextToAudio'),
                    <Volume2 className="w-5 h-5" />,
                    () => setActiveSheet('text_to_audio')
                  )}
                </>
              )}

              {rootSubmenu === 'text' && (
                <>
                  {renderToolBtn('add-text', t(lang, 'capAddText'), <Type className="w-5 h-5" />, () =>
                    setActiveSheet('text')
                  )}
                  {renderToolBtn(
                    'auto-cap',
                    t(lang, 'capAutoCaptions'),
                    <Captions className="w-5 h-5" />,
                    () => setActiveSheet('captions')
                  )}
                  {renderToolBtn('stickers', t(lang, 'capStickers'), <Flame className="w-5 h-5" />, () =>
                    setActiveSheet('stickers')
                  )}
                  {renderToolBtn('draw', t(lang, 'capDraw'), <Brush className="w-5 h-5 text-[#22d3ee]" />, () =>
                    setIsDrawMode(true)
                  )}
                  {renderToolBtn('text-tpl', t(lang, 'capTextTemplate'), <Sparkles className="w-5 h-5" />, () =>
                    setActiveSheet('text_template')
                  )}
                  {renderToolBtn('text-fx', t(lang, 'capTextFx'), <Wand2 className="w-5 h-5" />, () =>
                    setActiveSheet('text_fx')
                  )}
                  {renderToolBtn(
                    'text-tts',
                    t(lang, 'capTextToAudio'),
                    <Volume2 className="w-5 h-5" />,
                    () => setActiveSheet('text_to_audio')
                  )}
                </>
              )}

              {rootSubmenu === 'effects' && (
                <>
                  {renderToolBtn(
                    'vfx',
                    t(lang, 'capVideoEffects'),
                    <Sparkles className="w-5 h-5" />,
                    () => openEffectsCategory('video')
                  )}
                  {renderToolBtn(
                    'bfx',
                    t(lang, 'capBodyEffects'),
                    <UserCheck className="w-5 h-5" />,
                    () => openEffectsCategory('body')
                  )}
                  {renderToolBtn(
                    'pfx',
                    t(lang, 'capPhotoEffects'),
                    <ImageIcon className="w-5 h-5" />,
                    () => openEffectsCategory('photo')
                  )}
                  {renderToolBtn('aifx', t(lang, 'capAiEffects'), <Wand2 className="w-5 h-5" />, () =>
                    openEffectsCategory('ai')
                  )}
                  {renderToolBtn('ef-filters', t(lang, 'capFilters'), <Palette className="w-5 h-5" />, () =>
                    setActiveSheet('filters')
                  )}
                </>
              )}
            </div>
          )
        ) : (
          <div className="flex items-center justify-start gap-1.5 min-w-full">
            <button
              type="button"
              onClick={() => {
                setActiveSheet(null);
                onSelectClip(null);
              }}
              className="min-w-[50px] min-h-[48px] px-2 rounded-xl bg-white/[0.06] text-neutral-200 flex flex-col items-center justify-center gap-1 shrink-0 cursor-pointer"
            >
              <ChevronRight className={`w-5 h-5 ${lang === 'en' ? 'rotate-180' : ''}`} />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {t(lang, 'mobileBack')}
              </span>
            </button>

            {(selectedClip.kind === 'video' || selectedClip.kind === 'image') && (
              <>
                {renderToolBtn('split', t(lang, 'capSplit'), <Scissors className="w-5 h-5 text-[#f24957]" />, onSplitAtPlayhead, {
                  disabled: !canSplit,
                })}
                {selectedClip.kind === 'video' &&
                  renderToolBtn('vol', t(lang, 'capVolume'), <Volume2 className="w-5 h-5" />, () =>
                    setActiveSheet('volume')
                  )}
                {selectedClip.kind === 'video' &&
                  renderToolBtn('clip-cap', t(lang, 'capAutoCaptions'), <Captions className="w-5 h-5 text-[#22d3ee]" />, () =>
                    setActiveSheet('captions')
                  )}
                {renderToolBtn('anim', t(lang, 'capAnimations'), <Activity className="w-5 h-5" />, () =>
                  setActiveSheet('animations')
                )}
                {renderToolBtn('fx', t(lang, 'capEffects'), <Sparkles className="w-5 h-5" />, () =>
                  openEffectsCategory('all')
                )}
                {renderToolBtn(
                  'del',
                  t(lang, 'capDelete'),
                  <Trash2 className="w-5 h-5" />,
                  () => {
                    setActiveSheet(null);
                    onDeleteSelected();
                  },
                  { danger: true }
                )}
                {renderToolBtn('spd', t(lang, 'capSpeed'), <Gauge className="w-5 h-5" />, () =>
                  setActiveSheet('speed')
                )}
                {renderToolBtn('beats', t(lang, 'capBeats'), <AudioWaveform className="w-5 h-5" />, () =>
                  setActiveSheet('beats')
                )}
                {renderToolBtn(
                  'crop',
                  t(lang, 'capCrop'),
                  <Crop className="w-5 h-5" />,
                  () => setActiveSheet('crop'),
                  {
                    active: Boolean(
                      selectedClip.crop &&
                        (selectedClip.crop.top > 0 ||
                          selectedClip.crop.bottom > 0 ||
                          selectedClip.crop.left > 0 ||
                          selectedClip.crop.right > 0)
                    ),
                  }
                )}
                {renderToolBtn('dup', t(lang, 'capDuplicate'), <Copy className="w-5 h-5" />, onDuplicateSelected)}
                {renderToolBtn('rep', t(lang, 'capReplace'), <RefreshCw className="w-5 h-5" />, () =>
                  setActiveSheet('replace_media')
                )}
                {renderToolBtn(
                  'ovl',
                  t(lang, 'capOverlay'),
                  <Layers className="w-5 h-5" />,
                  () => {
                    const nextTrack = onToggleSelectedOverlay();
                    if (nextTrack) {
                      showToast(
                        nextTrack === 'pip'
                          ? t(lang, 'movedToOverlayToast')
                          : t(lang, 'movedToMainToast')
                      );
                    }
                  },
                  { active: selectedClip.track === 'pip' }
                )}
                {renderToolBtn('adj', t(lang, 'capAdjust'), <SlidersHorizontal className="w-5 h-5" />, () =>
                  setActiveSheet('adjust')
                )}
                {renderToolBtn('flt', t(lang, 'capFilters'), <Palette className="w-5 h-5" />, () =>
                  setActiveSheet('filters')
                )}
                {renderToolBtn('retouch', t(lang, 'capRetouch'), <Wand2 className="w-5 h-5" />, () =>
                  setActiveSheet('retouch')
                )}
                {renderToolBtn(
                  'hd',
                  t(lang, 'capVideoQuality'),
                  <Sparkles className="w-5 h-5" />,
                  () =>
                    toggleFlagWithToast(
                      selectedClip,
                      (c) => ({ ...c, videoQualityHd: !c.videoQualityHd }),
                      t(lang, 'hdQualityLabel')
                    ),
                  { active: Boolean(selectedClip.videoQualityHd) }
                )}
                {renderToolBtn(
                  'rmbg',
                  t(lang, 'capRemoveBg'),
                  <UserCheck className="w-5 h-5" />,
                  () => setActiveSheet('remove_bg'),
                  { active: Boolean(selectedClip.chromaKey?.enabled) }
                )}
                {renderToolBtn('opac', t(lang, 'capOpacity'), <Droplets className="w-5 h-5" />, () =>
                  setActiveSheet('opacity')
                )}
                {renderToolBtn('mblur', t(lang, 'capMotionBlur'), <Activity className="w-5 h-5" />, () =>
                  setActiveSheet('motion_blur')
                )}
                {renderToolBtn('trans', t(lang, 'capTransform'), <Move className="w-5 h-5" />, () =>
                  setActiveSheet('transform')
                )}
                {renderToolBtn(
                  'stab',
                  t(lang, 'capStabilize'),
                  <ShieldCheck className="w-5 h-5" />,
                  () =>
                    toggleFlagWithToast(
                      selectedClip,
                      (c) => ({ ...c, stabilize: !c.stabilize }),
                      t(lang, 'stabilizeActive')
                    ),
                  { active: Boolean(selectedClip.stabilize) }
                )}
                {selectedClip.kind === 'video' && (
                  <>
                    {renderToolBtn(
                      'ext-aud',
                      t(lang, 'capExtractAudio'),
                      <Music className="w-5 h-5" />,
                      () => {
                        if (onExtractAudioFromActive()) showToast(t(lang, 'audioExtractedToast'));
                      }
                    )}
                    {renderToolBtn(
                      'iso-v',
                      t(lang, 'capIsolateVoice'),
                      <ShieldCheck className="w-5 h-5" />,
                      () => {
                        const nextVal = !selectedClip.audioFx?.denoise;
                        onUpdateClip(
                          selectedClip.id,
                          (c) => ({
                            ...c,
                            audioFx: {
                              ...(c.audioFx || DEFAULT_AUDIO_FX),
                              denoise: nextVal,
                              denoiseStrength: c.audioFx?.denoiseStrength ?? 82,
                            },
                          }),
                          true
                        );
                        if (nextVal) showToast(t(lang, 'voiceIsolateOnToast'));
                      },
                      { active: Boolean(selectedClip.audioFx?.denoise) }
                    )}
                    {renderToolBtn(
                      'red-n',
                      t(lang, 'capReduceNoise'),
                      <AudioWaveform className="w-5 h-5" />,
                      () => {
                        setAudioFxFocus('noise');
                        setActiveSheet('audio_fx');
                      },
                      { active: Boolean(selectedClip.audioFx?.denoise) }
                    )}
                    {renderToolBtn(
                      'aud-fx',
                      t(lang, 'capAudioEffects'),
                      <Wand2 className="w-5 h-5" />,
                      () => {
                        setAudioFxFocus('effects');
                        setActiveSheet('audio_fx');
                      },
                      { active: Boolean(selectedClip.audioFx?.voiceEffect && selectedClip.audioFx.voiceEffect !== 'none') }
                    )}
                    {renderToolBtn(
                      'enh-v',
                      t(lang, 'capEnhanceVoice'),
                      <Mic className="w-5 h-5" />,
                      () => {
                        const nextVal = !selectedClip.audioFx?.voiceEnhance;
                        onUpdateClip(
                          selectedClip.id,
                          (c) => ({
                            ...c,
                            audioFx: {
                              ...(c.audioFx || DEFAULT_AUDIO_FX),
                              voiceEnhance: nextVal,
                            },
                          }),
                          true
                        );
                        if (nextVal) showToast(t(lang, 'voiceEnhanceOnToast'));
                      },
                      { active: Boolean(selectedClip.audioFx?.voiceEnhance) }
                    )}
                  </>
                )}
                {renderToolBtn('freeze', t(lang, 'capFreeze'), <Snowflake className="w-5 h-5" />, () => {
                  if (onFreezeFrameAtPlayhead()) showToast(t(lang, 'freezeCreatedToast'));
                })}
                {renderToolBtn(
                  'rev',
                  t(lang, 'capReverse'),
                  <RotateCcw className="w-5 h-5" />,
                  () =>
                    toggleFlagWithToast(
                      selectedClip,
                      (c) => ({ ...c, reversed: !c.reversed }),
                      t(lang, 'reverseActive')
                    ),
                  { active: Boolean(selectedClip.reversed) }
                )}
                {renderToolBtn(
                  'mask',
                  t(lang, 'capMask'),
                  <Square className="w-5 h-5" />,
                  () => setActiveSheet('mask'),
                  { active: Boolean(selectedClip.mask && selectedClip.mask.shape !== 'none') }
                )}
              </>
            )}

            {selectedClip.kind === 'text' && (
              <>
                {renderToolBtn('split', t(lang, 'capSplit'), <Scissors className="w-5 h-5 text-[#f24957]" />, onSplitAtPlayhead, {
                  disabled: !canSplit,
                })}
                {renderToolBtn('edit-txt', t(lang, 'capEdit'), <SlidersHorizontal className="w-5 h-5" />, () =>
                  setActiveSheet('inspector')
                )}
                {renderToolBtn('txt-fx', t(lang, 'capTextFx'), <Wand2 className="w-5 h-5" />, () =>
                  setActiveSheet('text_fx')
                )}
                {renderToolBtn('dup', t(lang, 'capDuplicate'), <Copy className="w-5 h-5" />, onDuplicateSelected)}
                {renderToolBtn(
                  'del',
                  t(lang, 'capDelete'),
                  <Trash2 className="w-5 h-5" />,
                  () => {
                    setActiveSheet(null);
                    onDeleteSelected();
                  },
                  { danger: true }
                )}
              </>
            )}

            {selectedClip.kind === 'effect' && (
              <>
                {renderToolBtn('split', t(lang, 'capSplit'), <Scissors className="w-5 h-5 text-[#f24957]" />, onSplitAtPlayhead, {
                  disabled: !canSplit,
                })}
                {renderToolBtn('edit-fx', t(lang, 'capEffects'), <Sparkles className="w-5 h-5 text-violet-400" />, () =>
                  openEffectsCategory('all')
                )}
                {renderToolBtn('dup', t(lang, 'capDuplicate'), <Copy className="w-5 h-5" />, onDuplicateSelected)}
                {renderToolBtn(
                  'del',
                  t(lang, 'capDelete'),
                  <Trash2 className="w-5 h-5" />,
                  () => {
                    setActiveSheet(null);
                    onDeleteSelected();
                  },
                  { danger: true }
                )}
              </>
            )}

            {(selectedClip.kind === 'sticker' || selectedClip.kind === 'draw') && (
              <>
                {renderToolBtn('split', t(lang, 'capSplit'), <Scissors className="w-5 h-5 text-[#f24957]" />, onSplitAtPlayhead, {
                  disabled: !canSplit,
                })}
                {renderToolBtn('edit-st', t(lang, 'capEdit'), <SlidersHorizontal className="w-5 h-5" />, () =>
                  setActiveSheet('inspector')
                )}
                {renderToolBtn('opac', t(lang, 'capOpacity'), <Droplets className="w-5 h-5" />, () =>
                  setActiveSheet('opacity')
                )}
                {renderToolBtn('dup', t(lang, 'capDuplicate'), <Copy className="w-5 h-5" />, onDuplicateSelected)}
                {renderToolBtn(
                  'del',
                  t(lang, 'capDelete'),
                  <Trash2 className="w-5 h-5" />,
                  () => {
                    setActiveSheet(null);
                    onDeleteSelected();
                  },
                  { danger: true }
                )}
              </>
            )}

            {selectedClip.kind === 'audio' && (
              <>
                {renderToolBtn('split', t(lang, 'capSplit'), <Scissors className="w-5 h-5 text-[#f24957]" />, onSplitAtPlayhead, {
                  disabled: !canSplit,
                })}
                {renderToolBtn('vol', t(lang, 'capVolume'), <Volume2 className="w-5 h-5" />, () =>
                  setActiveSheet('volume')
                )}
                {renderToolBtn('spd', t(lang, 'capSpeed'), <Gauge className="w-5 h-5" />, () =>
                  setActiveSheet('speed')
                )}
                {renderToolBtn('beats', t(lang, 'capBeats'), <AudioWaveform className="w-5 h-5" />, () =>
                  setActiveSheet('beats')
                )}
                {renderToolBtn(
                  'aud-fx',
                  t(lang, 'capAudioEffects'),
                  <ShieldCheck className="w-5 h-5" />,
                  () => {
                    setAudioFxFocus('effects');
                    setActiveSheet('audio_fx');
                  }
                )}
                {renderToolBtn('dup', t(lang, 'capDuplicate'), <Copy className="w-5 h-5" />, onDuplicateSelected)}
                {renderToolBtn(
                  'del',
                  t(lang, 'capDelete'),
                  <Trash2 className="w-5 h-5" />,
                  () => {
                    setActiveSheet(null);
                    onDeleteSelected();
                  },
                  { danger: true }
                )}
              </>
            )}
          </div>
        )}
      </nav>

      {/* Translucent Slide-Up Bottom Sheet */}
      <MobileBottomSheet
        sheet={activeSheet}
        effectsInitialTab={effectsTab}
        audioFxFocus={audioFxFocus}
        lang={lang}
        project={project}
        uploadedAssets={uploadedAssets}
        selectedClip={selectedClip}
        currentTime={currentTime}
        onSeek={onSeek}
        onCaptureCover={() => {
          const thumb = onCaptureCover();
          if (thumb) showToast(t(lang, 'coverSavedToast'));
          return thumb;
        }}
        onSetCoverImage={async (file) => {
          const thumb = await onSetCoverImage(file);
          if (thumb) showToast(t(lang, 'coverSavedToast'));
          return thumb;
        }}
        onClose={() => setActiveSheet(null)}
        onImportFiles={(files, autoAdd, track) => onImportFiles(files, autoAdd, track, targetLane)}
        onReplaceClipWithFiles={onReplaceClipWithFiles}
        onReplaceClipWithAsset={onReplaceClipWithAsset}
        onAddRecordedAudio={(blob) => onAddRecordedAudio(blob, targetLane)}
        onAddTtsAudio={onAddTtsAudio}
        onAddMediaToTimeline={(asset) => onAddMediaToTimeline(asset, targetLane)}
        onAddMediaAsPip={(asset) => onAddMediaAsPip(asset, targetLane)}
        onAddTextPreset={onAddTextPreset}
        onAddCaptions={onAddCaptions}
        onAddSticker={onAddSticker}
        onImportCustomSticker={onImportCustomSticker}
        onAddTimelineEffect={(effectId, intensity) => {
          onAddTimelineEffect?.(effectId, intensity);
          showToast(t(lang, 'effectSpanAdded'));
        }}
        onApplyFilter={onApplyFilter}
        onApplyTransition={onApplyTransition}
        onApplyTransitionToAll={(tr, dur) => {
          onApplyTransitionToAll?.(tr, dur);
          showToast(t(lang, 'appliedToAllCutsToast'));
        }}
        onSwitchSheet={(nextSheet) => setActiveSheet(nextSheet)}
        onChangeTransitionDuration={onChangeTransitionDuration}
        onChangeAspectRatio={onChangeAspectRatio}
        onChangeFps={onChangeFps}
        onUpdateClip={onUpdateClip}
        onApplyBackgroundToAll={onApplyBackgroundToAll}
      />
    </div>
  );
}

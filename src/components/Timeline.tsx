import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyStart,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  Layers,
  Lock,
  Magnet,
  Maximize,
  Music,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatShortTime } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import { EditorProject, Language, TimelineClip, TrackType } from '../types/editor';

interface TimelineProps {
  project: EditorProject;
  lang: Language;
  currentTime: number;
  totalDuration: number;
  selectedClipId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  snapEnabled: boolean;
  zoom: number; // pixels per second (20..180)
  onSelectClip: (clipId: string | null) => void;
  onSeek: (time: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onToggleSnap: () => void;
  onAlignClips: () => void;
  onAddTrackLane: (track: 'pip' | 'audio') => void;
  onRemoveTrackLane: (track: 'pip' | 'audio', laneIndex: number) => void;
  onChangeZoom: (zoom: number) => void;
  onUpdateClipTiming: (
    clipId: string,
    patch: { start?: number; duration?: number; trimStart?: number; track?: TrackType; laneIndex?: number },
    commit?: boolean
  ) => void;
  onToggleTrackFlag: (track: TrackType, flag: 'muted' | 'hidden' | 'locked') => void;
}

type DragMode = 'move' | 'trim-left' | 'trim-right';

interface DesktopLane {
  key: string;
  track: TrackType;
  laneIndex: number;
  label: string;
  short: string;
  heightClass: string;
  icon: React.ReactNode;
  removable: boolean;
}

export function Timeline({
  project,
  lang,
  currentTime,
  totalDuration,
  selectedClipId,
  canUndo,
  canRedo,
  snapEnabled,
  zoom,
  onSelectClip,
  onSeek,
  onUndo,
  onRedo,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onToggleSnap,
  onAlignClips,
  onAddTrackLane,
  onRemoveTrackLane,
  onChangeZoom,
  onUpdateClipTiming,
  onToggleTrackFlag,
}: TimelineProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const headersScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [activeSnapSec, setActiveSnapSec] = useState<number | null>(null);
  const [hoverLaneKey, setHoverLaneKey] = useState<string | null>(null);
  const [dragInfo, setDragInfo] = useState<{
    clipId: string;
    mode: DragMode;
    startClientX: number;
    startClientY: number;
    origStart: number;
    origDuration: number;
    origTrimStart: number;
    mediaDuration: number;
    kind: TimelineClip['kind'];
    track: TrackType;
    origLaneIndex: number;
    startPipCount: number;
    startAudioCount: number;
  } | null>(null);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onChangeZoomRef = useRef(onChangeZoom);
  onChangeZoomRef.current = onChangeZoom;

  // Alt + Mouse Wheel (and trackpad pinch Ctrl/Meta + Wheel) cursor-anchored zoom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.altKey && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = Math.exp(-e.deltaY * 0.0022);
      const nextZoom = Math.max(16, Math.min(240, Math.round(prevZoom * factor)));
      if (nextZoom === prevZoom) return;
      const rect = el.getBoundingClientRect();
      const offsetPx = e.clientX - rect.left;
      const anchorTime = Math.max(0, (el.scrollLeft + offsetPx) / prevZoom);
      onChangeZoomRef.current(nextZoom);
      requestAnimationFrame(() => {
        el.scrollLeft = Math.max(0, anchorTime * nextZoom - offsetPx);
      });
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const timelineSeconds = Math.max(24, Math.ceil(totalDuration + 10));
  const timelineWidthPx = Math.max(960, Math.round(timelineSeconds * zoom));

  const tickStep = zoom >= 120 ? 1 : zoom >= 55 ? 2 : 5;
  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let s = 0; s <= timelineSeconds; s += tickStep) arr.push(s);
    return arr;
  }, [timelineSeconds, tickStep]);

  // Smoothly auto-follow playhead horizontally during playback
  useEffect(() => {
    if (scrubbing || dragInfo) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const playheadPx = currentTime * zoom;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    if (playheadPx > viewRight - 64) {
      el.scrollLeft = Math.max(0, playheadPx - el.clientWidth * 0.35);
    } else if (playheadPx < viewLeft + 24 && viewLeft > 0) {
      el.scrollLeft = Math.max(0, playheadPx - 64);
    }
  }, [currentTime, zoom, scrubbing, dragInfo]);

  const pipLaneCount = useMemo(() => {
    const maxUsed = project.clips
      .filter((c) => c.track === 'pip')
      .reduce((m, c) => Math.max(m, (c.laneIndex ?? 0) + 1), 0);
    return Math.max(0, project.trackCounts?.pip ?? 0, maxUsed);
  }, [project.clips, project.trackCounts?.pip]);

  const audioLaneCount = useMemo(() => {
    const maxUsed = project.clips
      .filter((c) => c.track === 'audio')
      .reduce((m, c) => Math.max(m, (c.laneIndex ?? 0) + 1), 1);
    return Math.max(1, project.trackCounts?.audio ?? 1, maxUsed);
  }, [project.clips, project.trackCounts?.audio]);

  const getTimeFromClientX = (clientX: number): number => {
    const el = scrollContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const xInTracks = clientX - rect.left + el.scrollLeft;
    return Math.max(0, Math.min(timelineSeconds, xInTracks / zoom));
  };

  // Magnetic snapping for the red playhead to clip starts, cuts, and exact video end
  const snapPlayheadTime = (rawTime: number): { time: number; snappedTo: number | null } => {
    if (!snapEnabled) return { time: rawTime, snappedTo: null };
    const thresholdSec = 12 / zoom;
    const targets = new Set<number>([0]);
    if (totalDuration > 0) targets.add(Number(totalDuration.toFixed(3)));
    project.clips.forEach((c) => {
      targets.add(Number(c.start.toFixed(3)));
      targets.add(Number((c.start + c.duration).toFixed(3)));
    });
    let best = rawTime;
    let bestDist = thresholdSec;
    let snappedTo: number | null = null;
    targets.forEach((target) => {
      const dist = Math.abs(rawTime - target);
      if (dist < bestDist) {
        bestDist = dist;
        best = target;
        snappedTo = target;
      }
    });
    return { time: best, snappedTo };
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    const snapped = snapPlayheadTime(getTimeFromClientX(e.clientX));
    setActiveSnapSec(snapped.snappedTo);
    onSeek(snapped.time);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    e.stopPropagation();
    const snapped = snapPlayheadTime(getTimeFromClientX(e.clientX));
    setActiveSnapSec(snapped.snappedTo);
    onSeek(snapped.time);
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    e.stopPropagation();
    setScrubbing(false);
    setActiveSnapSec(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const getSnapTargets = (excludeClipId: string): number[] => {
    const targets = [0, currentTime];
    project.clips.forEach((c) => {
      if (c.id === excludeClipId) return;
      targets.push(c.start, c.start + c.duration);
    });
    return targets;
  };

  const findSnap = (val: number, excludeClipId: string): { value: number; snappedTo: number | null } => {
    if (!snapEnabled) return { value: val, snappedTo: null };
    const thresholdSec = 10 / zoom;
    const targets = getSnapTargets(excludeClipId);
    let best = val;
    let bestDist = thresholdSec;
    let snappedTo: number | null = null;
    for (const target of targets) {
      const dist = Math.abs(val - target);
      if (dist < bestDist) {
        bestDist = dist;
        best = target;
        snappedTo = target;
      }
    }
    return { value: best, snappedTo };
  };

  const startClipDrag = (
    e: React.PointerEvent<HTMLElement>,
    clip: TimelineClip,
    mode: DragMode
  ) => {
    e.stopPropagation();
    if (project.tracks[clip.track]?.locked) {
      onSelectClip(clip.id);
      return;
    }
    onSelectClip(clip.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragInfo({
      clipId: clip.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: clip.start,
      origDuration: clip.duration,
      origTrimStart: clip.trimStart,
      mediaDuration: clip.mediaDuration,
      kind: clip.kind,
      track: clip.track,
      origLaneIndex: clip.laneIndex ?? 0,
      startPipCount: pipLaneCount,
      startAudioCount: audioLaneCount,
    });
  };

  const handleClipPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragInfo) return;
    e.stopPropagation();
    const deltaSec = (e.clientX - dragInfo.startClientX) / zoom;
    const deltaY = e.clientY - dragInfo.startClientY;
    const minDur = 0.4;

    if (dragInfo.mode === 'move') {
      let nextStart = Math.max(0, dragInfo.origStart + deltaSec);
      const startSnap = findSnap(nextStart, dragInfo.clipId);
      if (startSnap.snappedTo !== null) {
        nextStart = startSnap.value;
        setActiveSnapSec(startSnap.snappedTo);
      } else {
        const endSnap = findSnap(nextStart + dragInfo.origDuration, dragInfo.clipId);
        if (endSnap.snappedTo !== null) {
          nextStart = Math.max(0, endSnap.value - dragInfo.origDuration);
          setActiveSnapSec(endSnap.snappedTo);
        } else {
          setActiveSnapSec(null);
        }
      }

      let targetTrack: TrackType | undefined;
      let targetLaneIndex: number | undefined;
      if (dragInfo.kind === 'video' || dragInfo.kind === 'image') {
        const origLevel = dragInfo.track === 'video' ? 0 : dragInfo.origLaneIndex + 1;
        const deltaLevels = Math.round(-deltaY / 42);
        const maxTargetLevel = Math.min(12, dragInfo.startPipCount + 1);
        const nextLevel = Math.max(0, Math.min(maxTargetLevel, origLevel + deltaLevels));
        if (nextLevel === 0) {
          targetTrack = 'video';
          targetLaneIndex = 0;
          setHoverLaneKey(origLevel !== 0 ? 'video-0' : null);
        } else {
          targetTrack = 'pip';
          targetLaneIndex = nextLevel - 1;
          setHoverLaneKey(nextLevel !== origLevel ? `pip-${nextLevel - 1}` : null);
        }
      } else if (dragInfo.kind === 'audio') {
        const deltaLanes = Math.round(deltaY / 42);
        const maxAudioLane = Math.min(11, dragInfo.startAudioCount);
        const nextAudioLane = Math.max(0, Math.min(maxAudioLane, dragInfo.origLaneIndex + deltaLanes));
        targetTrack = 'audio';
        targetLaneIndex = nextAudioLane;
        setHoverLaneKey(nextAudioLane !== dragInfo.origLaneIndex ? `audio-${nextAudioLane}` : null);
      }

      onUpdateClipTiming(
        dragInfo.clipId,
        {
          start: Number(nextStart.toFixed(3)),
          ...(targetTrack ? { track: targetTrack } : {}),
          ...(targetLaneIndex !== undefined ? { laneIndex: targetLaneIndex } : {}),
        },
        false
      );
    } else if (dragInfo.mode === 'trim-right') {
      let nextEnd = dragInfo.origStart + Math.max(minDur, dragInfo.origDuration + deltaSec);
      const endSnap = findSnap(nextEnd, dragInfo.clipId);
      nextEnd = endSnap.value;
      setActiveSnapSec(endSnap.snappedTo);
      let nextDur = Math.max(minDur, nextEnd - dragInfo.origStart);
      if (dragInfo.kind === 'video') {
        const maxAvailable = Math.max(minDur, dragInfo.mediaDuration - dragInfo.origTrimStart);
        nextDur = Math.min(nextDur, maxAvailable);
      }
      onUpdateClipTiming(dragInfo.clipId, { duration: Number(nextDur.toFixed(3)) }, false);
    } else if (dragInfo.mode === 'trim-left') {
      const origEnd = dragInfo.origStart + dragInfo.origDuration;
      let nextStart = Math.max(0, Math.min(origEnd - minDur, dragInfo.origStart + deltaSec));
      const startSnap = findSnap(nextStart, dragInfo.clipId);
      nextStart = Math.max(0, Math.min(origEnd - minDur, startSnap.value));
      setActiveSnapSec(startSnap.snappedTo);
      const shift = nextStart - dragInfo.origStart;
      let nextTrim = Math.max(0, dragInfo.origTrimStart + shift);
      if (dragInfo.origTrimStart + shift < 0 && dragInfo.kind === 'video') {
        nextStart = dragInfo.origStart - dragInfo.origTrimStart;
        nextTrim = 0;
      }
      const nextDur = Math.max(minDur, origEnd - nextStart);
      onUpdateClipTiming(
        dragInfo.clipId,
        {
          start: Number(nextStart.toFixed(3)),
          duration: Number(nextDur.toFixed(3)),
          trimStart: Number(nextTrim.toFixed(3)),
        },
        false
      );
    }
  };

  const handleClipPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragInfo) return;
    e.stopPropagation();
    const clip = project.clips.find((c) => c.id === dragInfo.clipId);
    if (clip) {
      onUpdateClipTiming(
        clip.id,
        {
          start: clip.start,
          duration: clip.duration,
          trimStart: clip.trimStart,
          track: clip.track,
          laneIndex: clip.laneIndex ?? 0,
        },
        true
      );
      // Clean up temporary auto-created lane if user dragged clip back down before releasing
      if (
        (dragInfo.kind === 'video' || dragInfo.kind === 'image') &&
        pipLaneCount > dragInfo.startPipCount &&
        !(clip.track === 'pip' && (clip.laneIndex ?? 0) === dragInfo.startPipCount)
      ) {
        onRemoveTrackLane('pip', dragInfo.startPipCount);
      } else if (
        dragInfo.kind === 'audio' &&
        audioLaneCount > dragInfo.startAudioCount &&
        !(clip.track === 'audio' && (clip.laneIndex ?? 0) === dragInfo.startAudioCount)
      ) {
        onRemoveTrackLane('audio', dragInfo.startAudioCount);
      }
    }
    setDragInfo(null);
    setActiveSnapSec(null);
    setHoverLaneKey(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleFitTimeline = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const usableWidth = Math.max(300, el.clientWidth - 48);
    const dur = Math.max(8, totalDuration + 2);
    const nextZoom = Math.max(16, Math.min(200, Math.round(usableWidth / dur)));
    onChangeZoom(nextZoom);
  };

  const canSplit = Boolean(
    selectedClipId &&
      project.clips.some(
        (c) =>
          c.id === selectedClipId &&
          !project.tracks[c.track].locked &&
          currentTime > c.start + 0.15 &&
          currentTime < c.start + c.duration - 0.15
      )
  );

  const isDraggingVideo =
    dragInfo?.mode === 'move' && (dragInfo.kind === 'video' || dragInfo.kind === 'image');
  const isDraggingAudio = dragInfo?.mode === 'move' && dragInfo.kind === 'audio';
  const showAutoVideoDropZone = Boolean(
    isDraggingVideo && dragInfo && pipLaneCount === dragInfo.startPipCount && pipLaneCount < 12
  );
  const showAutoAudioDropZone = Boolean(
    isDraggingAudio && dragInfo && audioLaneCount === dragInfo.startAudioCount && audioLaneCount < 12
  );

  const lanes: DesktopLane[] = useMemo(() => {
    const list: DesktopLane[] = [
      {
        key: 'overlay-0',
        track: 'overlay',
        laneIndex: 0,
        label: t(lang, 'trackOverlay'),
        short: 'T1',
        heightClass: 'h-10',
        icon: <Type className="w-3.5 h-3.5 text-amber-400" />,
        removable: false,
      },
    ];

    for (let i = pipLaneCount - 1; i >= 0; i--) {
      const hasClips = project.clips.some((c) => c.track === 'pip' && (c.laneIndex ?? 0) === i);
      list.push({
        key: `pip-${i}`,
        track: 'pip',
        laneIndex: i,
        label: `${t(lang, 'trackPip')} V${i + 2}`,
        short: `V${i + 2}`,
        heightClass: 'h-11',
        icon: <Layers className="w-3.5 h-3.5 text-sky-400" />,
        removable: !hasClips,
      });
    }

    list.push({
      key: 'video-0',
      track: 'video',
      laneIndex: 0,
      label: `${t(lang, 'trackVideo')} V1`,
      short: 'V1',
      heightClass: 'h-14',
      icon: <Film className="w-3.5 h-3.5 text-[#f24957]" />,
      removable: false,
    });

    for (let i = 0; i < audioLaneCount; i++) {
      const hasClips = project.clips.some((c) => c.track === 'audio' && (c.laneIndex ?? 0) === i);
      list.push({
        key: `audio-${i}`,
        track: 'audio',
        laneIndex: i,
        label: `${t(lang, 'trackAudio')} A${i + 1}`,
        short: `A${i + 1}`,
        heightClass: 'h-11',
        icon: <Music className="w-3.5 h-3.5 text-orange-400" />,
        removable: i > 0 && !hasClips,
      });
    }

    return list;
  }, [lang, pipLaneCount, audioLaneCount, project.clips]);

  return (
    <section className="h-[310px] shrink-0 bg-[#111318] border-t border-white/[0.08] flex flex-col select-none">
      {/* Timeline Action Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-white/[0.07] bg-[#15181f] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={`${t(lang, 'undo')} (Ctrl+Z)`}
            className="w-8 h-7 rounded flex items-center justify-center text-neutral-300 hover:bg-white/[0.07] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={`${t(lang, 'redo')} (Ctrl+Y)`}
            className="w-8 h-7 rounded flex items-center justify-center text-neutral-300 hover:bg-white/[0.07] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/10 mx-1" />

          <button
            type="button"
            onClick={onSplitAtPlayhead}
            disabled={!canSplit}
            title={`${t(lang, 'split')} (S)`}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium text-neutral-200 hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5 text-[#f24957]" />
            <span>{t(lang, 'split')}</span>
          </button>

          <button
            type="button"
            onClick={onDuplicateSelected}
            disabled={!selectedClipId}
            title={`${t(lang, 'duplicate')} (Ctrl+D)`}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium text-neutral-300 hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t(lang, 'duplicate')}</span>
          </button>

          <button
            type="button"
            onClick={onDeleteSelected}
            disabled={!selectedClipId}
            title={`${t(lang, 'deleteClip')} (Del)`}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium text-rose-400 hover:bg-rose-500/15 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t(lang, 'deleteClip')}</span>
          </button>

          <div className="w-px h-4 bg-white/10 mx-1" />

          <button
            type="button"
            onClick={() => onAddTrackLane('pip')}
            title={t(lang, 'addVideoLane')}
            className="inline-flex items-center gap-1 px-2 h-7 rounded text-[11px] font-bold text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3 h-3" />
            <span>V{pipLaneCount + 2}</span>
          </button>

          <button
            type="button"
            onClick={() => onAddTrackLane('audio')}
            title={t(lang, 'addAudioLane')}
            className="inline-flex items-center gap-1 px-2 h-7 rounded text-[11px] font-bold text-orange-300 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-400/30 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3 h-3" />
            <span>A{audioLaneCount + 1}</span>
          </button>
        </div>

        {/* Snap ON/OFF, Pack & Zoom controls */}
        <div className="flex items-center gap-2" dir="ltr">
          <button
            type="button"
            onClick={onAlignClips}
            title={t(lang, 'alignClips')}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded text-[11px] font-medium text-emerald-300 bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <AlignHorizontalJustifyStart className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t(lang, 'alignClipsShort')}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSnap}
            title={snapEnabled ? t(lang, 'snapOn') : t(lang, 'snapOff')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              snapEnabled
                ? 'bg-[#d92b3a] border-[#f24957] text-white'
                : 'bg-white/[0.04] border-white/[0.08] text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>{t(lang, 'snapLabel')}</span>
            <span className="text-[9px] font-mono-tabular opacity-90">{snapEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <div className="w-px h-4 bg-white/10" />

          <button
            type="button"
            onClick={() => onChangeZoom(Math.max(16, zoom - 16))}
            title={t(lang, 'scZoom')}
            className="w-7 h-7 rounded flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={16}
            max={240}
            value={zoom}
            onChange={(e) => onChangeZoom(Number(e.target.value))}
            title={t(lang, 'scZoom')}
            className="studio-slider w-24"
            aria-label="Timeline Zoom"
          />
          <button
            type="button"
            onClick={() => onChangeZoom(Math.min(240, zoom + 16))}
            title={t(lang, 'scZoom')}
            className="w-7 h-7 rounded flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitTimeline}
            title={t(lang, 'fitTimeline')}
            className="w-7 h-7 rounded flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <Maximize className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tracks + Scrollable Timeline Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden" dir="ltr">
        {/* Track Headers Column (synced vertical scroll with lanes) */}
        <div className="w-[164px] shrink-0 bg-[#14171e] border-r border-white/[0.08] flex flex-col">
          <div className="h-7 shrink-0 border-b border-white/[0.07] px-3 flex items-center justify-between text-[11px] font-mono-tabular text-neutral-500">
            <span>{project.fps} FPS</span>
            <span>{lanes.length} TRK</span>
          </div>

          <div
            ref={headersScrollRef}
            className="flex-1 overflow-y-hidden flex flex-col gap-1.5 py-2"
          >
            {lanes.map((lane) => {
              const state = project.tracks[lane.track];
              return (
                <React.Fragment key={lane.key}>
                  {/* Phantom Header Row for Auto-Creating Next Video Track (above highest video track) */}
                  {showAutoVideoDropZone &&
                    ((pipLaneCount > 0 && lane.key === `pip-${pipLaneCount - 1}`) ||
                      (pipLaneCount === 0 && lane.key === 'video-0')) && (
                      <div className="h-10 shrink-0 px-2.5 flex items-center gap-2 border-y border-dashed border-sky-400/60 bg-sky-500/12 text-sky-300">
                        <ArrowUp className="w-3.5 h-3.5 animate-bounce shrink-0" />
                        <span className="text-[11px] font-bold truncate">
                          + V{pipLaneCount + 2}
                        </span>
                      </div>
                    )}

                  <div
                    className={`${lane.heightClass} shrink-0 px-2.5 flex items-center justify-between border-y border-white/[0.04] bg-[#171a22]/60`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="shrink-0">{lane.icon}</span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-neutral-200 truncate">
                          {lane.label}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {lane.removable && (
                        <button
                          type="button"
                          onClick={() => onRemoveTrackLane(lane.track as 'pip' | 'audio', lane.laneIndex)}
                          title={t(lang, 'removeLane')}
                          className="w-5 h-5 rounded flex items-center justify-center text-neutral-500 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                      {lane.laneIndex === 0 && (
                        <>
                          {lane.track === 'audio' ? (
                            <button
                              type="button"
                              onClick={() => onToggleTrackFlag(lane.track, 'muted')}
                              title={t(lang, 'muteTrack')}
                              className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                                state.muted
                                  ? 'text-rose-400 bg-rose-500/15'
                                  : 'text-neutral-500 hover:text-neutral-200'
                              }`}
                            >
                              {state.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onToggleTrackFlag(lane.track, 'hidden')}
                              title={t(lang, 'hideTrack')}
                              className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                                state.hidden
                                  ? 'text-amber-400 bg-amber-500/15'
                                  : 'text-neutral-500 hover:text-neutral-200'
                              }`}
                            >
                              {state.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onToggleTrackFlag(lane.track, 'locked')}
                            title={t(lang, 'lockTrack')}
                            className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                              state.locked
                                ? 'text-amber-400 bg-amber-500/15'
                                : 'text-neutral-500 hover:text-neutral-200'
                            }`}
                          >
                            {state.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {/* Phantom Header Row for Auto-Creating Next Audio Track (below bottom audio track) */}
            {showAutoAudioDropZone && (
              <div className="h-10 shrink-0 px-2.5 flex items-center gap-2 border-y border-dashed border-orange-400/60 bg-orange-500/12 text-orange-300">
                <ArrowDown className="w-3.5 h-3.5 animate-bounce shrink-0" />
                <span className="text-[11px] font-bold truncate">
                  + A{audioLaneCount + 1}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Ruler & Track Lanes (X + Y scroll with sticky ruler) */}
        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            if (headersScrollRef.current) {
              headersScrollRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          className="flex-1 overflow-auto relative bg-[#0e1014]"
          onClick={() => onSelectClip(null)}
        >
          <div style={{ width: `${timelineWidthPx}px`, minHeight: '100%' }} className="relative flex flex-col">
            {/* Sticky Time Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              className="sticky top-0 z-30 h-7 shrink-0 border-b border-white/[0.08] bg-[#13161d]/95 backdrop-blur-xs relative cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <React.Fragment key={sec}>
                  <div
                    style={{ left: `${sec * zoom}px` }}
                    className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                  >
                    <span className="text-[10px] font-mono-tabular text-neutral-400 pl-1.5 leading-none mb-1">
                      {formatShortTime(sec)}
                    </span>
                    <div className="w-px h-2.5 bg-neutral-500" />
                  </div>
                  {sec + tickStep / 2 <= timelineSeconds && (
                    <div
                      style={{ left: `${(sec + tickStep / 2) * zoom}px` }}
                      className="absolute bottom-0 w-px h-1.5 bg-neutral-700/80 pointer-events-none"
                    />
                  )}
                </React.Fragment>
              ))}
            </div>

            {/* Track Lanes Container */}
            <div className="flex-1 flex flex-col gap-1.5 py-2 relative">
              {lanes.map((lane) => {
                const trackClips = project.clips
                  .filter((c) => c.track === lane.track && (c.laneIndex ?? 0) === lane.laneIndex)
                  .sort((a, b) => a.start - b.start);
                const trackLocked = project.tracks[lane.track].locked;

                const isDropTarget = hoverLaneKey === lane.key;

                return (
                  <React.Fragment key={lane.key}>
                    {/* Auto-Create New Video Track Drop Zone above highest video track */}
                    {showAutoVideoDropZone &&
                      ((pipLaneCount > 0 && lane.key === `pip-${pipLaneCount - 1}`) ||
                        (pipLaneCount === 0 && lane.key === 'video-0')) && (
                        <div className="h-10 shrink-0 relative border-y border-dashed border-sky-400/75 bg-sky-500/14 flex items-center">
                          <div className="sticky left-3 inline-flex items-center gap-2 text-xs font-semibold text-sky-300 pointer-events-none">
                            <ArrowUp className="w-3.5 h-3.5 animate-bounce" />
                            <span>{t(lang, 'dropToPipHint')} (V{pipLaneCount + 2})</span>
                          </div>
                        </div>
                      )}

                    <div
                      className={`${lane.heightClass} shrink-0 relative border-y transition-colors ${
                        isDropTarget
                          ? lane.track === 'audio'
                            ? 'border-orange-400 bg-orange-500/15 border-dashed'
                            : 'border-sky-400 bg-sky-500/15 border-dashed'
                          : 'border-white/[0.04] bg-[#13151b]/70'
                      } ${trackLocked ? 'opacity-60' : ''}`}
                    >
                      {trackClips.map((clip) => {
                        const leftPx = clip.start * zoom;
                        const widthPx = Math.max(24, clip.duration * zoom);
                        const isSelected = clip.id === selectedClipId;

                        const isCaption = clip.id.startsWith('cap-');
                        const baseColor =
                          clip.track === 'video'
                            ? 'bg-[#2c171b] border-[#5f2b35]'
                            : clip.track === 'pip'
                            ? 'bg-[#15243b] border-[#315b96]'
                            : clip.track === 'overlay'
                            ? isCaption
                              ? 'bg-[#3c2a10] border-amber-400/55'
                              : 'bg-[#352514] border-[#6b4823]'
                            : 'bg-[#24191e] border-orange-400/40';

                        return (
                          <div
                            key={clip.id}
                            style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                            onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                            onPointerMove={handleClipPointerMove}
                            onPointerUp={handleClipPointerUp}
                            onPointerCancel={handleClipPointerUp}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectClip(clip.id);
                            }}
                            className={`absolute top-1 bottom-1 rounded-md border overflow-hidden group cursor-grab active:cursor-grabbing transition-shadow ${baseColor} ${
                              isSelected
                                ? 'ring-2 ring-[#f24957] border-transparent z-10'
                                : 'hover:border-white/30'
                            }`}
                          >
                            {(clip.track === 'video' || clip.track === 'pip') && clip.thumbnail && (
                              <div
                                className="absolute inset-0 opacity-65 pointer-events-none"
                                style={{
                                  backgroundImage: `url("${clip.thumbnail}")`,
                                  backgroundRepeat: 'repeat-x',
                                  backgroundSize: 'auto 100%',
                                }}
                              />
                            )}

                            {(clip.track === 'video' || clip.track === 'pip') && (
                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/35 pointer-events-none" />
                            )}

                            {clip.track === 'audio' && clip.waveform && (
                              <div className="absolute inset-x-1 bottom-1 top-3 flex items-end gap-[2px] opacity-75 pointer-events-none">
                                {clip.waveform.map((peak, idx) => (
                                  <div
                                    key={idx}
                                    className="flex-1 bg-orange-400/75 rounded-t-[1px]"
                                    style={{ height: `${Math.max(12, Math.round(peak * 100))}%` }}
                                  />
                                ))}
                              </div>
                            )}

                            {(clip.track === 'video' || clip.track === 'pip') && clip.transitionIn !== 'none' && (
                              <div
                                title={clip.transitionIn}
                                className="absolute left-1.5 top-1.5 w-3 h-3 rotate-45 bg-[#f24957] border border-[#0c0b0e] z-10 pointer-events-none"
                              />
                            )}

                            <div className="relative z-10 h-full px-2.5 py-1 flex flex-col justify-between pointer-events-none">
                              <span className="text-[11px] font-semibold text-white truncate drop-shadow">
                                {clip.kind === 'text' ? clip.text?.content || clip.name : clip.name}
                              </span>
                              <span className="text-[10px] font-mono-tabular text-neutral-300/85">
                                {clip.duration.toFixed(1)}s
                                {clip.speed !== 1 ? ` · ${clip.speed}x` : ''}
                              </span>
                            </div>

                            <div
                              onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                              onPointerMove={handleClipPointerMove}
                              onPointerUp={handleClipPointerUp}
                              onPointerCancel={handleClipPointerUp}
                              className={`absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-20 flex items-center justify-center ${
                                isSelected ? 'bg-[#f24957]' : 'bg-white/0 group-hover:bg-white/25'
                              }`}
                            >
                              <div className="w-[2px] h-4 rounded-full bg-white/80" />
                            </div>

                            <div
                              onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                              onPointerMove={handleClipPointerMove}
                              onPointerUp={handleClipPointerUp}
                              onPointerCancel={handleClipPointerUp}
                              className={`absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-20 flex items-center justify-center ${
                                isSelected ? 'bg-[#f24957]' : 'bg-white/0 group-hover:bg-white/25'
                              }`}
                            >
                              <div className="w-[2px] h-4 rounded-full bg-white/80" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </React.Fragment>
                );
              })}

              {/* Auto-Create New Audio Track Drop Zone below bottom audio track */}
              {showAutoAudioDropZone && (
                <div className="h-10 shrink-0 relative border-y border-dashed border-orange-400/75 bg-orange-500/14 flex items-center">
                  <div className="sticky left-3 inline-flex items-center gap-2 text-xs font-semibold text-orange-300 pointer-events-none">
                    <ArrowDown className="w-3.5 h-3.5 animate-bounce" />
                    <span>{t(lang, 'dropToAudioHint')} (A{audioLaneCount + 1})</span>
                  </div>
                </div>
              )}
            </div>

            {/* Live Magnetic Snap Guide Line */}
            {snapEnabled && activeSnapSec !== null && (
              <div
                style={{ transform: `translateX(${activeSnapSec * zoom}px)` }}
                className="absolute top-0 bottom-0 left-0 w-[2px] bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.95)] pointer-events-none z-40"
              />
            )}

            {/* Magnetic Draggable Red Playhead Needle */}
            <div
              style={{ transform: `translateX(${currentTime * zoom}px)` }}
              className="absolute top-0 bottom-0 left-0 pointer-events-none z-35"
            >
              <div
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                onPointerUp={handleRulerPointerUp}
                onPointerCancel={handleRulerPointerUp}
                className={`pointer-events-auto cursor-ew-resize w-5 h-5 -ml-[9.5px] flex items-start justify-center group`}
              >
                <div
                  className={`w-3.5 h-3.5 rounded-b-sm shadow transition-all ${
                    scrubbing && activeSnapSec !== null
                      ? 'bg-amber-400 ring-2 ring-[#f24957] scale-110'
                      : 'bg-[#f24957] group-hover:scale-110'
                  }`}
                />
              </div>
              {scrubbing && (
                <div
                  className={`absolute top-1 left-3 px-1.5 py-0.5 rounded text-[9px] font-mono-tabular font-bold shadow whitespace-nowrap ${
                    activeSnapSec !== null
                      ? 'bg-amber-400 text-[#0b0a0d]'
                      : 'bg-[#f24957] text-white'
                  }`}
                >
                  {formatShortTime(activeSnapSec ?? currentTime)}
                </div>
              )}
              <div
                className={`w-[2px] -ml-[0.5px] h-full -mt-1.5 transition-colors ${
                  scrubbing && activeSnapSec !== null
                    ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                    : 'bg-[#f24957]'
                }`}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

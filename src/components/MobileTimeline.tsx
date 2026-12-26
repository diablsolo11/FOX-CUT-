import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyStart,
  ArrowDown,
  ArrowUp,
  Film,
  Image as ImageIcon,
  Layers,
  Magnet,
  Maximize,
  Music,
  Pencil,
  Plus,
  Scissors,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { containsArabicText } from '../engine/arabicFonts';
import { formatShortTime } from '../engine/mediaUtils';
import { triggerHaptic } from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import { EditorProject, Language, TimelineClip, TrackType } from '../types/editor';

interface MobileTimelineProps {
  project: EditorProject;
  lang: Language;
  currentTime: number;
  totalDuration: number;
  selectedClipId: string | null;
  zoom: number;
  snapEnabled: boolean;
  subscribePlaybackTime?: (cb: (time: number) => void) => () => void;
  onSelectClip: (clipId: string | null) => void;
  onSeek: (time: number) => void;
  onOpenAddMedia: (targetLane?: number) => void;
  onOpenAddPip: (targetLane?: number) => void;
  onOpenAddAudio: (targetLane?: number) => void;
  onOpenAddText: () => void;
  onToggleMuteVideoTrack: () => void;
  onCaptureCover: () => void;
  onAddTrackLane: (track: 'pip' | 'audio') => void;
  onRemoveTrackLane: (track: 'pip' | 'audio', laneIndex: number) => void;
  onToggleSnap: () => void;
  onChangeZoom: (zoom: number) => void;
  onAlignClips: () => void;
  onSplitAtPlayhead?: () => void;
  canSplit?: boolean;
  onOpenTransitionForClip?: (clipId: string) => void;
  onUpdateClipTiming: (
    clipId: string,
    patch: { start?: number; duration?: number; trimStart?: number; track?: TrackType; laneIndex?: number },
    commit?: boolean
  ) => void;
}

const AudioWaveformSvg = React.memo(function AudioWaveformSvg({ waveform }: { waveform: number[] }) {
  const pts = useMemo(() => {
    const n = waveform.length;
    if (n === 0) return '';
    const step = 100 / Math.max(1, n);
    let coords = '0,100 ';
    for (let i = 0; i < n; i++) {
      const h = Math.max(14, Math.round(waveform[i] * 92));
      const x1 = (i * step).toFixed(2);
      const x2 = ((i + 0.72) * step).toFixed(2);
      const y = (100 - h).toFixed(0);
      coords += `${x1},${y} ${x2},${y} ${x2},100 `;
    }
    coords += '100,100';
    return coords;
  }, [waveform]);

  if (!pts) return null;
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-x-1 bottom-0.5 top-2 w-[calc(100%-8px)] h-[calc(100%-10px)] opacity-85 pointer-events-none"
    >
      <polygon points={pts} fill="rgba(251, 146, 60, 0.85)" />
    </svg>
  );
});

type DragMode = 'move' | 'trim-left' | 'trim-right';

interface RenderedLane {
  key: string;
  track: TrackType;
  laneIndex: number;
  short: string;
  height: string;
  icon: React.ReactNode;
  accentBg: string;
  removable: boolean;
}

export const MobileTimeline = React.memo(function MobileTimeline({
  project,
  lang,
  currentTime,
  totalDuration,
  selectedClipId,
  zoom,
  snapEnabled,
  subscribePlaybackTime,
  onSelectClip,
  onSeek,
  onOpenAddMedia,
  onOpenAddPip,
  onOpenAddAudio,
  onOpenAddText,
  onToggleMuteVideoTrack,
  onCaptureCover,
  onAddTrackLane,
  onRemoveTrackLane,
  onToggleSnap,
  onChangeZoom,
  onAlignClips,
  onSplitAtPlayhead,
  canSplit = false,
  onOpenTransitionForClip,
  onUpdateClipTiming,
}: MobileTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const lastSnapRef = useRef<number | null>(null);
  const scrubRafRef = useRef<number | null>(null);
  const pendingScrubXRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragRef = useRef<{ clientX: number; clientY: number } | null>(null);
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
    origTrack: TrackType;
    origLaneIndex: number;
    startPipCount: number;
    startAudioCount: number;
  } | null>(null);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onChangeZoomRef = useRef(onChangeZoom);
  onChangeZoomRef.current = onChangeZoom;
  const pinchZoomRef = useRef<{
    startDist: number;
    startZoom: number;
    anchorTime: number;
  } | null>(null);

  // Native two-finger pinch-to-zoom (like Photos) + Alt+Mouse Wheel zoom anchored at pointer/midpoint
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const LEFT_PAD = 80; // pl-20

    const onWheel = (e: WheelEvent) => {
      if (!e.altKey && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = Math.exp(-e.deltaY * 0.0022);
      const nextZoom = Math.max(16, Math.min(240, Math.round(prevZoom * factor)));
      if (nextZoom === prevZoom) return;
      const rect = el.getBoundingClientRect();
      const offsetPx = e.clientX - rect.left - LEFT_PAD;
      const anchorTime = Math.max(0, (el.scrollLeft + offsetPx) / prevZoom);
      onChangeZoomRef.current(nextZoom);
      requestAnimationFrame(() => {
        el.scrollLeft = Math.max(0, anchorTime * nextZoom - offsetPx);
      });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(20, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const rect = el.getBoundingClientRect();
        const offsetPx = midX - rect.left - LEFT_PAD;
        const startZoom = zoomRef.current;
        pinchZoomRef.current = {
          startDist: dist,
          startZoom,
          anchorTime: Math.max(0, (el.scrollLeft + offsetPx) / startZoom),
        };
        setScrubbing(false);
        setDragInfo(null);
        setActiveSnapSec(null);
        setHoverLaneKey(null);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinchZoomRef.current || e.touches.length !== 2) return;
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.max(20, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const ratio = dist / pinchZoomRef.current.startDist;
      const nextZoom = Math.max(16, Math.min(240, Math.round(pinchZoomRef.current.startZoom * ratio)));
      const midX = (t0.clientX + t1.clientX) / 2;
      const rect = el.getBoundingClientRect();
      const offsetPx = midX - rect.left - LEFT_PAD;
      const targetScroll = Math.max(0, pinchZoomRef.current.anchorTime * nextZoom - offsetPx);

      if (nextZoom !== zoomRef.current) {
        onChangeZoomRef.current(nextZoom);
      }
      requestAnimationFrame(() => {
        el.scrollLeft = targetScroll;
      });
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchZoomRef.current = null;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      if (scrubRafRef.current !== null) cancelAnimationFrame(scrubRafRef.current);
      if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
    };
  }, []);

  const timelineSeconds = Math.max(20, Math.ceil(totalDuration + 8));
  const timelineWidthPx = Math.max(760, Math.round(timelineSeconds * zoom));
  const tickStep = zoom >= 100 ? 1 : zoom >= 48 ? 2 : 5;

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let s = 0; s <= timelineSeconds; s += tickStep) arr.push(s);
    return arr;
  }, [timelineSeconds, tickStep]);

  // GPU-accelerated 60fps playhead needle tracking + smooth auto-follow during playback
  const interactionActiveRef = useRef(false);
  interactionActiveRef.current = Boolean(scrubbing || dragInfo || pinchZoomRef.current);

  useEffect(() => {
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime((tSec) => {
      const z = zoomRef.current;
      if (playheadRef.current) {
        playheadRef.current.style.transform = `translate3d(${tSec * z}px, 0, 0)`;
      }
      if (interactionActiveRef.current || pinchZoomRef.current) return;
      const el = scrollRef.current;
      if (!el) return;
      const playheadPx = tSec * z + 80;
      const viewLeft = el.scrollLeft;
      const viewRight = viewLeft + el.clientWidth;
      if (playheadPx > viewRight - 48) {
        el.scrollLeft = Math.max(0, playheadPx - el.clientWidth * 0.35);
      } else if (playheadPx < viewLeft + 24 && viewLeft > 0) {
        el.scrollLeft = Math.max(0, playheadPx - 60);
      }
    });
  }, [subscribePlaybackTime]);

  useEffect(() => {
    if (playheadRef.current) {
      playheadRef.current.style.transform = `translate3d(${currentTime * zoom}px, 0, 0)`;
    }
    if (scrubbing || dragInfo || pinchZoomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const playheadPx = currentTime * zoom + 80;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    if (playheadPx > viewRight - 48) {
      el.scrollLeft = Math.max(0, playheadPx - el.clientWidth * 0.35);
    } else if (playheadPx < viewLeft + 24 && viewLeft > 0) {
      el.scrollLeft = Math.max(0, playheadPx - 60);
    }
  }, [currentTime, zoom, scrubbing, dragInfo]);

  // Compute dynamic unlimited lane counts: start clean with ONLY V1 (pip=0) & A1 (audio=1)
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
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - 80;
    return Math.max(0, Math.min(timelineSeconds, x / zoom));
  };

  const notifySnapFeedback = (snappedTo: number | null) => {
    setActiveSnapSec(snappedTo);
    if (snappedTo !== null && snappedTo !== lastSnapRef.current) {
      triggerHaptic('light');
    }
    lastSnapRef.current = snappedTo;
  };

  // Magnetic snapping (10px threshold) for red playhead to clip starts, cuts, and exact end of video
  const snapPlayheadTime = (rawTime: number): { time: number; snappedTo: number | null } => {
    if (!snapEnabled) return { time: rawTime, snappedTo: null };
    const thresholdSec = 10 / Math.max(1, zoomRef.current);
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
    const thresholdSec = 10 / Math.max(1, zoomRef.current);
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

  const flushScrub = () => {
    scrubRafRef.current = null;
    if (pendingScrubXRef.current === null) return;
    const clientX = pendingScrubXRef.current;
    pendingScrubXRef.current = null;
    const snapped = snapPlayheadTime(getTimeFromClientX(clientX));
    notifySnapFeedback(snapped.snappedTo);
    onSeek(snapped.time);
  };

  const handleRulerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchZoomRef.current) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    const snapped = snapPlayheadTime(getTimeFromClientX(e.clientX));
    notifySnapFeedback(snapped.snappedTo);
    onSeek(snapped.time);
  };

  const handleRulerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing || pinchZoomRef.current) return;
    e.stopPropagation();
    pendingScrubXRef.current = e.clientX;
    if (scrubRafRef.current === null) {
      scrubRafRef.current = requestAnimationFrame(flushScrub);
    }
  };

  const handleRulerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    e.stopPropagation();
    if (scrubRafRef.current !== null) {
      cancelAnimationFrame(scrubRafRef.current);
      flushScrub();
    }
    setScrubbing(false);
    lastSnapRef.current = null;
    setActiveSnapSec(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startDrag = (
    e: React.PointerEvent<HTMLElement>,
    clip: TimelineClip,
    mode: DragMode
  ) => {
    if (pinchZoomRef.current) return;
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
      origTrack: clip.track,
      origLaneIndex: clip.laneIndex ?? 0,
      startPipCount: pipLaneCount,
      startAudioCount: audioLaneCount,
    });
  };

  const applyDragPoint = (clientX: number, clientY: number) => {
    if (!dragInfo) return;
    const deltaSec = (clientX - dragInfo.startClientX) / Math.max(1, zoomRef.current);
    const deltaY = clientY - dragInfo.startClientY;
    const minDur = 0.4;

    if (dragInfo.mode === 'move') {
      let nextStart = Math.max(0, dragInfo.origStart + deltaSec);
      const startSnap = findSnap(nextStart, dragInfo.clipId);
      if (startSnap.snappedTo !== null) {
        nextStart = startSnap.value;
        notifySnapFeedback(startSnap.snappedTo);
      } else {
        const endSnap = findSnap(nextStart + dragInfo.origDuration, dragInfo.clipId);
        if (endSnap.snappedTo !== null) {
          nextStart = Math.max(0, endSnap.value - dragInfo.origDuration);
          notifySnapFeedback(endSnap.snappedTo);
        } else {
          notifySnapFeedback(null);
        }
      }

      // Vertical multi-lane drag:
      // Video/Image: V1 (level 0) <-> V2 (level 1 = pip lane 0) <-> V3 (level 2 = pip lane 1) <-> ...
      let targetTrack: TrackType | undefined;
      let targetLaneIndex: number | undefined;

      if (dragInfo.kind === 'video' || dragInfo.kind === 'image') {
        const origLevel = dragInfo.origTrack === 'video' ? 0 : dragInfo.origLaneIndex + 1;
        const laneStepPx = 32;
        const deltaLevels = Math.round(-deltaY / laneStepPx); // Up = positive level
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
        // Audio: A1 (lane 0) <-> A2 (lane 1) <-> A3 (lane 2)...
        const laneStepPx = 34;
        const deltaLanes = Math.round(deltaY / laneStepPx); // Down = higher A index
        const maxAudioLane = Math.min(11, dragInfo.startAudioCount);
        const nextAudioLane = Math.max(0, Math.min(maxAudioLane, dragInfo.origLaneIndex + deltaLanes));
        targetTrack = 'audio';
        targetLaneIndex = nextAudioLane;
        setHoverLaneKey(nextAudioLane !== dragInfo.origLaneIndex ? `audio-${nextAudioLane}` : null);
      }

      onUpdateClipTiming(
        dragInfo.clipId,
        {
          start: Number(nextStart.toFixed(2)),
          ...(targetTrack ? { track: targetTrack } : {}),
          ...(targetLaneIndex !== undefined ? { laneIndex: targetLaneIndex } : {}),
        },
        false
      );
    } else if (dragInfo.mode === 'trim-right') {
      let nextEnd = dragInfo.origStart + Math.max(minDur, dragInfo.origDuration + deltaSec);
      const endSnap = findSnap(nextEnd, dragInfo.clipId);
      nextEnd = endSnap.value;
      notifySnapFeedback(endSnap.snappedTo);
      let nextDur = Math.max(minDur, nextEnd - dragInfo.origStart);
      if (dragInfo.kind === 'video') {
        nextDur = Math.min(nextDur, Math.max(minDur, dragInfo.mediaDuration - dragInfo.origTrimStart));
      }
      onUpdateClipTiming(dragInfo.clipId, { duration: Number(nextDur.toFixed(2)) }, false);
    } else if (dragInfo.mode === 'trim-left') {
      const origEnd = dragInfo.origStart + dragInfo.origDuration;
      let nextStart = Math.max(0, Math.min(origEnd - minDur, dragInfo.origStart + deltaSec));
      const startSnap = findSnap(nextStart, dragInfo.clipId);
      nextStart = Math.max(0, Math.min(origEnd - minDur, startSnap.value));
      notifySnapFeedback(startSnap.snappedTo);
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
          start: Number(nextStart.toFixed(2)),
          duration: Number(nextDur.toFixed(2)),
          trimStart: Number(nextTrim.toFixed(2)),
        },
        false
      );
    }
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragInfo) return;
    e.stopPropagation();
    pendingDragRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        if (pendingDragRef.current) {
          const { clientX, clientY } = pendingDragRef.current;
          pendingDragRef.current = null;
          applyDragPoint(clientX, clientY);
        }
      });
    }
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragInfo) return;
    e.stopPropagation();
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
      if (pendingDragRef.current) {
        applyDragPoint(pendingDragRef.current.clientX, pendingDragRef.current.clientY);
        pendingDragRef.current = null;
      }
    }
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
    lastSnapRef.current = null;
    setActiveSnapSec(null);
    setHoverLaneKey(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleFitZoom = () => {
    const el = scrollRef.current;
    if (!el) return;
    const usable = Math.max(240, el.clientWidth - 64);
    const dur = Math.max(8, totalDuration + 2);
    onChangeZoom(Math.max(16, Math.min(200, Math.round(usable / dur))));
  };

  const isDraggingVideo =
    dragInfo?.mode === 'move' && (dragInfo.kind === 'video' || dragInfo.kind === 'image');
  const isDraggingAudio = dragInfo?.mode === 'move' && dragInfo.kind === 'audio';
  const showAutoVideoDropZone = Boolean(
    isDraggingVideo && dragInfo && pipLaneCount === dragInfo.startPipCount && pipLaneCount < 12
  );
  const showAutoAudioDropZone = Boolean(
    isDraggingAudio && dragInfo && audioLaneCount === dragInfo.startAudioCount && audioLaneCount < 12
  );

  // Pre-group & sort clips once per project.clips update so lane rendering does zero repeated filter/sort passes
  const clipsByLane = useMemo(() => {
    const map = new Map<string, TimelineClip[]>();
    project.clips.forEach((c) => {
      const idx = c.track === 'video' || c.track === 'overlay' ? 0 : (c.laneIndex ?? 0);
      const key = `${c.track}-${idx}`;
      const list = map.get(key);
      if (list) list.push(c);
      else map.set(key, [c]);
    });
    map.forEach((list) => list.sort((a, b) => a.start - b.start));
    return map;
  }, [project.clips]);

  // Build ordered dynamic lanes: T1, Vn..V2 (only when present), V1, A1..An
  const lanes: RenderedLane[] = useMemo(() => {
    const list: RenderedLane[] = [
      {
        key: 'overlay-0',
        track: 'overlay',
        laneIndex: 0,
        short: 'T1',
        height: 'h-7',
        icon: <Type className="w-3 h-3 text-amber-400" />,
        accentBg: 'bg-amber-500/10 border-amber-500/20',
        removable: false,
      },
    ];

    // Upper video layers V(n)..V2 stacked with highest layer at top (none by default!)
    for (let i = pipLaneCount - 1; i >= 0; i--) {
      const hasClips = (clipsByLane.get(`pip-${i}`)?.length ?? 0) > 0;
      list.push({
        key: `pip-${i}`,
        track: 'pip',
        laneIndex: i,
        short: `V${i + 2}`,
        height: hoverLaneKey === `pip-${i}` || isDraggingVideo ? 'h-10' : 'h-8',
        icon: <Layers className="w-3 h-3 text-sky-400" />,
        accentBg: 'bg-sky-500/10 border-sky-500/25',
        removable: !hasClips,
      });
    }

    // Main video lane V1
    list.push({
      key: 'video-0',
      track: 'video',
      laneIndex: 0,
      short: 'V1',
      height: 'h-12',
      icon: <Film className="w-3.5 h-3.5 text-[#f24957]" />,
      accentBg: 'bg-[#d92b3a]/15 border-[#f24957]/30',
      removable: false,
    });

    // Unlimited Audio lanes A1, A2, A3...
    for (let i = 0; i < audioLaneCount; i++) {
      const hasClips = (clipsByLane.get(`audio-${i}`)?.length ?? 0) > 0;
      list.push({
        key: `audio-${i}`,
        track: 'audio',
        laneIndex: i,
        short: `A${i + 1}`,
        height: 'h-9',
        icon: <Music className="w-3 h-3 text-orange-400" />,
        accentBg: 'bg-orange-500/15 border-orange-400/30',
        removable: i > 0 && !hasClips,
      });
    }

    return list;
  }, [pipLaneCount, audioLaneCount, clipsByLane, hoverLaneKey, isDraggingVideo]);

  return (
    <div
      className="h-[clamp(236px,34dvh,296px)] shrink-0 bg-[#100e13] border-t border-white/[0.08] flex flex-col select-none relative"
      dir="ltr"
    >
      {/* Compact Timeline Controls Bar: Clear Snap ON/OFF, Pack, +V Layer, +A Layer, Zoom */}
      <div className="h-8 shrink-0 px-2 bg-[#141118] border-b border-white/[0.07] flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 shrink-0">
          {/* Clear Toggleable Magnetic Snap / Alignment Switch */}
          <button
            type="button"
            onClick={onToggleSnap}
            title={snapEnabled ? t(lang, 'snapOn') : t(lang, 'snapOff')}
            className={`inline-flex items-center gap-1 px-2 h-6 rounded-md text-[10px] font-bold transition-colors cursor-pointer shrink-0 ${
              snapEnabled
                ? 'bg-[#d92b3a] text-white border border-[#f24957]'
                : 'bg-white/[0.05] text-neutral-400 border border-white/[0.08]'
            }`}
          >
            <Magnet className="w-3 h-3" />
            <span>{t(lang, 'snapLabel')}</span>
            <span className="text-[8px] font-mono-tabular opacity-90">
              {snapEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={onAlignClips}
            title={t(lang, 'alignClips')}
            className="inline-flex items-center gap-1 px-1.5 h-6 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[10px] font-semibold text-neutral-200 cursor-pointer shrink-0"
          >
            <AlignHorizontalJustifyStart className="w-3 h-3 text-emerald-400" />
            <span>{t(lang, 'alignClipsShort')}</span>
          </button>

          {/* Unlimited +V Video Track Button */}
          <button
            type="button"
            onClick={() => onAddTrackLane('pip')}
            title={t(lang, 'addVideoLane')}
            className="inline-flex items-center gap-0.5 px-2 h-6 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[10px] font-bold text-sky-300 cursor-pointer shrink-0 active:scale-95"
          >
            <Plus className="w-3 h-3" />
            <span>V{pipLaneCount + 2}</span>
          </button>

          {/* Unlimited +A Audio Track Button */}
          <button
            type="button"
            onClick={() => onAddTrackLane('audio')}
            title={t(lang, 'addAudioLane')}
            className="inline-flex items-center gap-0.5 px-2 h-6 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-400/35 text-[10px] font-bold text-orange-300 cursor-pointer shrink-0 active:scale-95"
          >
            <Plus className="w-3 h-3" />
            <span>A{audioLaneCount + 1}</span>
          </button>
          {/* Quick Split at Playhead button on timeline toolbar */}
          {onSplitAtPlayhead && (
            <button
              type="button"
              disabled={!canSplit}
              onClick={() => {
                triggerHaptic('medium');
                onSplitAtPlayhead();
              }}
              title={t(lang, 'capSplit')}
              className={`inline-flex items-center gap-1 px-2 h-6 rounded-md text-[10px] font-bold transition-colors shrink-0 ${
                canSplit
                  ? 'bg-[#f24957]/20 border border-[#f24957] text-[#ff8a94] cursor-pointer active:scale-95'
                  : 'bg-white/[0.03] border border-white/[0.06] text-neutral-600 cursor-not-allowed'
              }`}
            >
              <Scissors className="w-3 h-3" />
              <span>{t(lang, 'capSplit')}</span>
            </button>
          )}
        </div>

        {/* Zoom - / Slider / + / Fit */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onChangeZoom(Math.max(16, zoom - 16))}
            aria-label="Zoom Out"
            className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.12] flex items-center justify-center text-neutral-300 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={16}
            max={240}
            step={2}
            value={zoom}
            aria-label="Timeline Zoom"
            onChange={(e) => onChangeZoom(Number(e.target.value))}
            className="studio-slider w-14 sm:w-20 h-1.5"
          />
          <button
            type="button"
            onClick={() => onChangeZoom(Math.min(240, zoom + 16))}
            aria-label="Zoom In"
            className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.12] flex items-center justify-center text-neutral-300 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="text-[9px] font-mono-tabular text-neutral-400 w-7 text-center hidden sm:inline">
            {Math.round((zoom / 54) * 100)}%
          </span>
          <button
            type="button"
            onClick={handleFitZoom}
            title={t(lang, 'fitTimeline')}
            className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.12] flex items-center justify-center text-neutral-300 cursor-pointer"
          >
            <Maximize className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Scrollable both X and Y so ALL unlimited V & A tracks are always reachable */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto relative no-scrollbar"
        onClick={() => onSelectClip(null)}
      >
        <div
          style={{ width: `${timelineWidthPx + 180}px`, minHeight: '100%' }}
          className="relative flex flex-col pl-20 pr-24 pb-3"
        >
          {/* Sticky touch-friendly scrubbable time ruler */}
          <div
            onPointerDown={handleRulerDown}
            onPointerMove={handleRulerMove}
            onPointerUp={handleRulerUp}
            style={{ touchAction: 'none' }}
            className="sticky top-0 z-30 h-5.5 shrink-0 bg-[#100e13] border-b border-white/[0.08] relative cursor-ew-resize"
          >
            {ticks.map((sec) => (
              <React.Fragment key={sec}>
                <div
                  style={{ left: `${sec * zoom}px` }}
                  className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                >
                  <span className="text-[9px] font-mono-tabular text-neutral-400 pl-1 leading-none mb-0.5">
                    {formatShortTime(sec)}
                  </span>
                  <div className="w-px h-2 bg-neutral-500" />
                </div>
                {sec + tickStep / 2 <= timelineSeconds && (
                  <div
                    style={{ left: `${(sec + tickStep / 2) * zoom}px` }}
                    className="absolute bottom-0 w-px h-1 bg-neutral-700/80 pointer-events-none"
                  />
                )}
              </React.Fragment>
            ))}
          </div>

          {/* Unlimited Track Lanes */}
          <div className="flex-1 flex flex-col justify-start gap-1.5 pt-1.5 relative">
            {lanes.map((lane) => {
              const clips = clipsByLane.get(lane.key) || [];
              const laneEnd = clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);

              const isPipDropActive =
                lane.track === 'pip' && (hoverLaneKey === lane.key || isDraggingVideo);
              const isVideoDropActive = lane.track === 'video' && hoverLaneKey === lane.key;
              const isAudioDropActive = lane.track === 'audio' && hoverLaneKey === lane.key;

              return (
                <React.Fragment key={lane.key}>
                  {/* Auto-Create New Video Track Drop Zone directly above top video track */}
                  {showAutoVideoDropZone &&
                    ((pipLaneCount > 0 && lane.key === `pip-${pipLaneCount - 1}`) ||
                      (pipLaneCount === 0 && lane.key === 'video-0')) && (
                      <div className="h-9 relative rounded-md border border-dashed border-sky-400 bg-sky-500/18 shadow-[inset_0_0_14px_rgba(56,189,248,0.22)] transition-all">
                        <div className="sticky -left-[74px] top-0 h-full w-[68px] -ml-[74px] float-left rounded-md border border-sky-400/50 bg-sky-500/20 flex flex-col items-center justify-center gap-0.5 z-20 text-sky-300">
                          <Plus className="w-3 h-3" />
                          <span className="text-[8px] font-mono-tabular font-bold leading-none">
                            V{pipLaneCount + 2}
                          </span>
                        </div>
                        <div className="sticky left-2 top-0 h-full inline-flex items-center gap-1.5 px-2 text-[10px] font-semibold text-sky-300 pointer-events-none">
                          <ArrowUp className="w-3 h-3 animate-bounce" />
                          <span>{t(lang, 'dropToPipHint')} (V{pipLaneCount + 2})</span>
                        </div>
                      </div>
                    )}

                  <div
                    className={`${lane.height} relative rounded-md border transition-all duration-150 ${
                      isPipDropActive
                        ? 'bg-sky-500/18 border-sky-400 border-dashed shadow-[inset_0_0_14px_rgba(56,189,248,0.2)]'
                        : isVideoDropActive
                        ? 'bg-[#d92b3a]/15 border-[#f24957] border-dashed'
                        : isAudioDropActive
                        ? 'bg-orange-500/18 border-orange-400 border-dashed'
                        : lane.track === 'audio'
                        ? 'bg-[#1a1419]/85 border-orange-400/15'
                        : 'bg-[#151820]/75 border-white/[0.05]'
                    }`}
                  >
                    {/* Sticky Left Track Controls (V1 shows CapCut Mute + Cover!) */}
                    {lane.track === 'video' ? (
                      <div className="sticky -left-[76px] top-0 h-full w-[72px] -ml-[76px] float-left flex items-center gap-1 z-20">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleMuteVideoTrack();
                          }}
                          title={t(lang, 'capMuteClip')}
                          className={`w-[34px] h-full rounded-md border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                            project.tracks.video.muted
                              ? 'bg-rose-500/20 border-rose-400/60 text-rose-300'
                              : 'bg-[#18161d] border-white/10 text-neutral-300 hover:text-white'
                          }`}
                        >
                          {project.tracks.video.muted ? (
                            <VolumeX className="w-3.5 h-3.5" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span className="text-[7px] font-semibold leading-none truncate max-w-[30px]">
                            {t(lang, 'capMuteClip').split(' ')[0]}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCaptureCover();
                          }}
                          title={t(lang, 'capCover')}
                          className="w-[34px] h-full rounded-md border border-white/15 bg-[#1b1822] overflow-hidden relative flex flex-col items-center justify-center cursor-pointer group"
                        >
                          {(project.coverThumbnail || clips[0]?.thumbnail) ? (
                            <img
                              src={project.coverThumbnail || clips[0]?.thumbnail}
                              alt="Cover"
                              className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-75"
                            />
                          ) : (
                            <ImageIcon className="w-3 h-3 text-neutral-400 mb-2" />
                          )}
                          <div className="relative z-10 flex flex-col items-center justify-center drop-shadow">
                            <Pencil className="w-2.5 h-2.5 text-white" />
                            <span className="text-[7px] font-bold text-white leading-none mt-0.5">
                              {t(lang, 'capCover')}
                            </span>
                          </div>
                        </button>
                      </div>
                    ) : (
                      <div
                        className={`sticky -left-[74px] top-0 h-full w-[68px] -ml-[74px] float-left rounded-md border flex flex-col items-center justify-center gap-0.5 z-20 ${lane.accentBg}`}
                      >
                        {lane.removable ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveTrackLane(lane.track as 'pip' | 'audio', lane.laneIndex);
                            }}
                            title={t(lang, 'removeLane')}
                            className="w-full h-full flex items-center justify-center gap-1 text-neutral-300 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                            <span className="text-[9px] font-mono-tabular font-bold leading-none">
                              {lane.short}
                            </span>
                          </button>
                        ) : (
                          <div className="flex items-center justify-center gap-1 pointer-events-none">
                            {lane.icon}
                            <span className="text-[9px] font-mono-tabular font-bold text-neutral-200 leading-none">
                              {lane.short}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Interactive Drop Zone Prompt when dragging video upward */}
                    {lane.track === 'pip' && isPipDropActive && clips.length === 0 && (
                      <div className="sticky left-2 top-0 h-full inline-flex items-center gap-1.5 px-2 text-[10px] font-semibold text-sky-300 pointer-events-none">
                        <ArrowUp className="w-3 h-3 animate-bounce" />
                        <span>{t(lang, 'dropToPipHint')}</span>
                      </div>
                    )}

                    {clips.map((clip, clipIdx) => {
                      const leftPx = clip.start * zoom;
                      const widthPx = Math.max(36, clip.duration * zoom);
                      const isSelected = clip.id === selectedClipId;

                      const isCaption = clip.id.startsWith('cap-');
                      const isEffect = clip.kind === 'effect';
                      const tone =
                        clip.track === 'video'
                          ? 'bg-[#2c171b] border-[#5f2b35]'
                          : clip.track === 'pip'
                          ? 'bg-[#15243b] border-[#315b96]'
                          : clip.track === 'overlay'
                          ? isEffect
                            ? 'bg-violet-950/90 border-violet-400/65'
                            : isCaption
                            ? 'bg-[#3c2a10] border-amber-400/55'
                            : 'bg-[#352514] border-[#6b4823]'
                          : 'bg-[#2a1920] border-orange-400/45';

                      const prevClip = clipIdx > 0 ? clips[clipIdx - 1] : null;
                      const hasAdjacentCut =
                        lane.track === 'video' &&
                        Boolean(prevClip) &&
                        Math.abs(clip.start - (prevClip!.start + prevClip!.duration)) < 0.25;
                      const hasTransition = clip.transitionIn !== 'none';

                      return (
                        <React.Fragment key={clip.id}>
                          <div
                            style={{
                              left: `${leftPx}px`,
                              width: `${widthPx}px`,
                              touchAction: isSelected ? 'none' : 'pan-x',
                            }}
                            onPointerDown={(e) => {
                              if (isSelected) {
                                startDrag(e, clip, 'move');
                              } else {
                                e.stopPropagation();
                                onSelectClip(clip.id);
                              }
                            }}
                            onPointerMove={handleDragMove}
                            onPointerUp={handleDragEnd}
                            onPointerCancel={handleDragEnd}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectClip(clip.id);
                            }}
                            className={`absolute top-0.5 bottom-0.5 rounded-lg border overflow-hidden ${tone} ${
                              isSelected
                                ? 'ring-2 ring-white border-transparent z-20 shadow-lg'
                                : 'z-10'
                            }`}
                          >
                            {(clip.track === 'video' || clip.track === 'pip') && clip.thumbnail && (
                              <div
                                className="absolute inset-0 opacity-75 pointer-events-none"
                                style={{
                                  backgroundImage: `url("${clip.thumbnail}")`,
                                  backgroundRepeat: 'repeat-x',
                                  backgroundSize: 'auto 100%',
                                }}
                              />
                            )}
                            {(clip.track === 'video' || clip.track === 'pip') && (
                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30 pointer-events-none" />
                            )}

                            {clip.track === 'audio' && clip.waveform && (
                              <AudioWaveformSvg waveform={clip.waveform} />
                            )}

                            {clip.track === 'pip' && hasTransition && (
                              <div className="absolute left-1.5 top-1 w-2.5 h-2.5 rotate-45 bg-[#f24957] border border-[#0c0b0e] z-10 pointer-events-none" />
                            )}

                            {/* Beat markers along clip */}
                            {clip.beats &&
                              clip.beats.map((bOff, idx) => (
                                <div
                                  key={idx}
                                  style={{ left: `${bOff * zoom}px` }}
                                  className="absolute bottom-1 w-2 h-2 -ml-1 rotate-45 bg-amber-400 border border-black z-20 pointer-events-none"
                                />
                              ))}

                            <div className="relative z-10 h-full px-2.5 py-0.5 flex items-center justify-between gap-1 pointer-events-none">
                              <span
                                dir={
                                  clip.kind === 'text'
                                    ? clip.text?.direction === 'ltr'
                                      ? 'ltr'
                                      : clip.text?.direction === 'rtl' || containsArabicText(clip.text?.content || clip.name)
                                      ? 'rtl'
                                      : 'auto'
                                    : undefined
                                }
                                className="text-[10px] font-semibold text-white truncate drop-shadow inline-flex items-center gap-1"
                              >
                                {isEffect && <Sparkles className="w-3 h-3 text-violet-300 shrink-0" />}
                                <span className="truncate">
                                  {clip.kind === 'text' ? clip.text?.content || clip.name : clip.name}
                                </span>
                              </span>
                              <span className="text-[9px] font-mono-tabular text-neutral-200/90 shrink-0">
                                {isEffect ? `${clip.effectIntensity ?? 75}%` : `${clip.duration.toFixed(1)}s`}
                              </span>
                            </div>

                            {isSelected && (
                              <>
                                <div
                                  style={{ touchAction: 'none' }}
                                  onPointerDown={(e) => startDrag(e, clip, 'trim-left')}
                                  onPointerMove={handleDragMove}
                                  onPointerUp={handleDragEnd}
                                  onPointerCancel={handleDragEnd}
                                  className="absolute left-0 top-0 bottom-0 w-5 bg-white text-[#0d0e11] flex items-center justify-center cursor-ew-resize z-30"
                                >
                                  <div className="w-[2.5px] h-4 rounded-full bg-[#0d0e11]" />
                                </div>
                                <div
                                  style={{ touchAction: 'none' }}
                                  onPointerDown={(e) => startDrag(e, clip, 'trim-right')}
                                  onPointerMove={handleDragMove}
                                  onPointerUp={handleDragEnd}
                                  onPointerCancel={handleDragEnd}
                                  className="absolute right-0 top-0 bottom-0 w-5 bg-white text-[#0d0e11] flex items-center justify-center cursor-ew-resize z-30"
                                >
                                  <div className="w-[2.5px] h-4 rounded-full bg-[#0d0e11]" />
                                </div>
                              </>
                            )}
                          </div>

                          {/* Tappable CapCut-style Cut Junction Transition Badge between adjacent video clips */}
                          {hasAdjacentCut && onOpenTransitionForClip && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic('light');
                                onOpenTransitionForClip(clip.id);
                              }}
                              style={{ left: `${leftPx}px` }}
                              aria-label={t(lang, 'tabTransitions')}
                              title={t(lang, 'tabTransitions')}
                              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center z-30 cursor-pointer group"
                            >
                              <span
                                className={`w-6 h-6 rounded-md border flex items-center justify-center shadow-md transition-transform group-active:scale-90 ${
                                  hasTransition
                                    ? 'bg-[#f24957] border-white text-white shadow-[#f24957]/40'
                                    : 'bg-[#171923]/95 border-white/35 text-neutral-200 hover:border-white'
                                }`}
                              >
                                {hasTransition ? (
                                  <Sparkles className="w-3 h-3" />
                                ) : (
                                  <span className="w-2.5 h-2.5 border-l-2 border-r-2 border-current rounded-[1px]" />
                                )}
                              </span>
                            </button>
                          )}
                        </React.Fragment>
                      );
                    })}

                    {/* Inline '+' Add Video button at end of V1 */}
                    {lane.track === 'video' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenAddMedia(0);
                        }}
                        style={{ left: `${laneEnd * zoom + 8}px` }}
                        title={t(lang, 'mobileAddClip')}
                        className="absolute top-1 bottom-1 w-10 rounded-lg bg-[#d92b3a] text-white hover:bg-[#ec3a49] flex items-center justify-center shadow-md z-20 cursor-pointer active:scale-95 transition-transform"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    )}

                    {/* Inline '+ V2/V3...' button directly inside EVERY PiP video lane */}
                    {lane.track === 'pip' && !isPipDropActive && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenAddPip(lane.laneIndex);
                        }}
                        style={{ left: `${laneEnd * zoom + (clips.length > 0 ? 8 : 4)}px` }}
                        title={t(lang, 'addPipOverlay')}
                        className="absolute top-1 bottom-1 px-2 rounded-lg bg-sky-500/18 hover:bg-sky-500/30 border border-sky-400/35 text-sky-300 text-[10px] font-bold inline-flex items-center gap-1 z-20 cursor-pointer active:scale-95 transition-transform whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{lane.short}</span>
                      </button>
                    )}

                    {/* Inline '+ Text' button in T1 */}
                    {lane.track === 'overlay' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenAddText();
                        }}
                        style={{ left: `${laneEnd * zoom + (clips.length > 0 ? 8 : 4)}px` }}
                        className="absolute top-0.5 bottom-0.5 px-2.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 z-20 cursor-pointer active:scale-95 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{t(lang, 'addTextTimelineBar')}</span>
                      </button>
                    )}

                    {/* Inline '+ Audio' button directly inside EVERY Audio lane (A1, A2, A3...) */}
                    {lane.track === 'audio' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenAddAudio(lane.laneIndex);
                        }}
                        style={{ left: `${laneEnd * zoom + (clips.length > 0 ? 8 : 4)}px` }}
                        title={t(lang, 'tabAudio')}
                        className="absolute top-1 bottom-1 px-2.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/35 text-orange-300 text-[10px] font-bold inline-flex items-center gap-1 z-20 cursor-pointer active:scale-95 transition-transform whitespace-nowrap"
                      >
                        <Music className="w-3 h-3" />
                        <span>{t(lang, 'addAudioTimelineBar')}</span>
                      </button>
                    )}
                  </div>
                </React.Fragment>
              );
            })}

            {/* Auto-Create New Audio Track Drop Zone directly below bottom audio track */}
            {showAutoAudioDropZone && (
              <div className="h-9 relative rounded-md border border-dashed border-orange-400 bg-orange-500/18 shadow-[inset_0_0_14px_rgba(251,146,60,0.22)] transition-all">
                <div className="sticky -left-[74px] top-0 h-full w-[68px] -ml-[74px] float-left rounded-md border border-orange-400/50 bg-orange-500/20 flex items-center justify-center gap-1 z-20 text-orange-300">
                  <Plus className="w-3 h-3" />
                  <span className="text-[9px] font-mono-tabular font-bold leading-none">
                    A{audioLaneCount + 1}
                  </span>
                </div>
                <div className="sticky left-2 top-0 h-full inline-flex items-center gap-1.5 px-2 text-[10px] font-semibold text-orange-300 pointer-events-none">
                  <ArrowDown className="w-3 h-3 animate-bounce" />
                  <span>{t(lang, 'dropToAudioHint')} (A{audioLaneCount + 1})</span>
                </div>
              </div>
            )}
          </div>

          {/* Live Magnetic Snap Guide Line (only appears when Snap is ON) */}
          {snapEnabled && activeSnapSec !== null && (
            <div
              style={{ transform: `translateX(${activeSnapSec * zoom}px)` }}
              className="absolute top-0 bottom-0 left-20 w-[2px] bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.95)] pointer-events-none z-40"
            />
          )}

          {/* Magnetic Draggable Red Playhead Needle (GPU translate3d @ 60fps) */}
          <div
            ref={playheadRef}
            style={{
              transform: `translate3d(${currentTime * zoom}px, 0, 0)`,
              willChange: 'transform',
            }}
            className="absolute top-0 bottom-0 left-20 pointer-events-none z-35"
          >
            <div
              style={{ touchAction: 'none' }}
              onPointerDown={handleRulerDown}
              onPointerMove={handleRulerMove}
              onPointerUp={handleRulerUp}
              onPointerCancel={handleRulerUp}
              className="pointer-events-auto cursor-ew-resize w-7 h-6 -ml-[13px] flex items-start justify-center"
            >
              <div
                className={`w-3.5 h-3.5 rounded-b-sm shadow transition-all ${
                  scrubbing && activeSnapSec !== null
                    ? 'bg-amber-400 ring-2 ring-[#f24957] scale-115'
                    : 'bg-[#f24957]'
                }`}
              />
            </div>
            {scrubbing && (
              <div
                className={`absolute top-0.5 left-3 px-1.5 py-0.5 rounded text-[9px] font-mono-tabular font-bold shadow whitespace-nowrap ${
                  activeSnapSec !== null
                    ? 'bg-amber-400 text-[#0b0a0d]'
                    : 'bg-[#f24957] text-white'
                }`}
              >
                {formatShortTime(activeSnapSec ?? currentTime)}
              </div>
            )}
            <div
              className={`w-[2px] -ml-[0.5px] h-full -mt-2.5 transition-colors ${
                scrubbing && activeSnapSec !== null
                  ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                  : 'bg-[#f24957]'
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
});

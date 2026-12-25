import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  SkipBack,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaCache, renderFrameToCanvas } from '../engine/canvasRenderer';
import { formatTimecode, getCanvasDimensions } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import { AspectRatio, EditorProject, Language, TimelineClip } from '../types/editor';

interface PreviewPlayerProps {
  project: EditorProject;
  lang: Language;
  currentTime: number;
  totalDuration: number;
  isPlaying: boolean;
  isMuted: boolean;
  snapEnabled?: boolean;
  selectedClipId: string | null;
  mediaCache: MediaCache;
  mediaVersion: number;
  subscribePlaybackTime?: (cb: (time: number) => void) => () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  onChangeProjectName: (name: string) => void;
  onSelectClip: (clipId: string | null) => void;
  onUpdateClipPosition: (clipId: string, x: number, y: number, commit?: boolean) => void;
  onUpdateClipScale: (clipId: string, scale: number, commit?: boolean) => void;
}

const ASPECT_RATIOS: AspectRatio[] = ['9:16', '16:9', '1:1', '4:5', '4:3', '3:4', '21:9'];

export function PreviewPlayer({
  project,
  lang,
  currentTime,
  totalDuration,
  isPlaying,
  isMuted,
  snapEnabled = true,
  selectedClipId,
  mediaCache,
  mediaVersion,
  subscribePlaybackTime,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onChangeAspectRatio,
  onChangeProjectName,
  onSelectClip,
  onUpdateClipPosition,
  onUpdateClipScale,
}: PreviewPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const [dragState, setDragState] = useState<{
    clipId: string;
    mode: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origScale: number;
    startDist: number;
    snapX: boolean;
    snapY: boolean;
  } | null>(null);

  const dims = getCanvasDimensions(project.aspectRatio, 'preview');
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

  // Render frame whenever time, project, selection, or media loads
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

  // 60fps direct playback subscription (bypasses React tree renders for buttery-smooth FPS)
  useEffect(() => {
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime((tSec) => {
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecode(tSec);
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (!ctx) return;
      const args = latestRenderArgsRef.current;
      renderFrameToCanvas(ctx, args.project, tSec, args.width, args.height, args.mediaCache, {
        selectedClipId: args.selectedClipId,
        showGuides: Boolean(args.dragState && args.dragState.mode === 'move'),
        snapGuideX: args.dragState?.snapX,
        snapGuideY: args.dragState?.snapY,
      });
    });
  }, [subscribePlaybackTime]);

  const findHitOverlay = (normX: number, normY: number): TimelineClip | null => {
    // 1. Check top Text/Sticker overlay track first
    const activeOverlays = project.clips
      .filter(
        (c) =>
          c.track === 'overlay' &&
          !project.tracks.overlay.hidden &&
          !project.tracks.overlay.locked &&
          currentTime >= c.start &&
          currentTime < c.start + c.duration
      )
      .reverse();

    for (const clip of activeOverlays) {
      const dx = Math.abs(normX - clip.x);
      const dy = Math.abs(normY - clip.y);
      if (dx < 0.24 * Math.max(0.7, clip.scale) && dy < 0.14 * Math.max(0.7, clip.scale)) {
        return clip;
      }
    }

    // 2. Check PiP video/photo layer underneath
    const activePips = project.clips
      .filter(
        (c) =>
          c.track === 'pip' &&
          !project.tracks.pip?.hidden &&
          !project.tracks.pip?.locked &&
          currentTime >= c.start &&
          currentTime < c.start + c.duration
      )
      .reverse();

    for (const clip of activePips) {
      const dx = Math.abs(normX - clip.x);
      const dy = Math.abs(normY - clip.y);
      const hitRadius = Math.max(0.18, 0.42 * clip.scale);
      if (dx < hitRadius && dy < hitRadius) {
        return clip;
      }
    }
    return null;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / rect.width;
    const normY = (e.clientY - rect.top) / rect.height;

    const selectedClip = selectedClipId
      ? project.clips.find((c) => c.id === selectedClipId) || null
      : null;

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

      if (Math.hypot(e.clientX - (cx + halfBoxX), e.clientY - (cy + halfBoxY)) < 26) {
        canvas.setPointerCapture(e.pointerId);
        const startDist = Math.max(16, Math.hypot(e.clientX - cx, e.clientY - cy));
        setDragState({
          clipId: selectedClip.id,
          mode: 'resize',
          startClientX: e.clientX,
          startClientY: e.clientY,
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

    const activeMainVideo =
      project.clips.find(
        (c) =>
          c.track === 'video' &&
          !project.tracks.video.hidden &&
          !project.tracks.video.locked &&
          currentTime >= c.start &&
          currentTime < c.start + c.duration
      ) || null;

    const hit = findHitOverlay(normX, normY) || activeMainVideo;
    if (hit) {
      onSelectClip(hit.id);
      canvas.setPointerCapture(e.pointerId);
      setDragState({
        clipId: hit.id,
        mode: 'move',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: hit.x,
        origY: hit.y,
        origScale: hit.scale,
        startDist: 1,
        snapX: false,
        snapY: false,
      });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragState || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();

    if (dragState.mode === 'resize') {
      const cx = rect.left + dragState.origX * rect.width;
      const cy = rect.top + dragState.origY * rect.height;
      const currDist = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
      const nextScale = Number(
        Math.max(0.25, Math.min(3.5, dragState.origScale * (currDist / dragState.startDist))).toFixed(2)
      );
      onUpdateClipScale(dragState.clipId, nextScale, false);
      return;
    }

    const deltaX = (e.clientX - dragState.startClientX) / rect.width;
    const deltaY = (e.clientY - dragState.startClientY) / rect.height;

    let nextX = Math.max(0.05, Math.min(0.95, dragState.origX + deltaX));
    let nextY = Math.max(0.05, Math.min(0.95, dragState.origY + deltaY));

    let snapX = false;
    let snapY = false;
    if (snapEnabled) {
      if (Math.abs(nextX - 0.5) < 0.025) {
        nextX = 0.5;
        snapX = true;
      }
      if (Math.abs(nextY - 0.5) < 0.025) {
        nextY = 0.5;
        snapY = true;
      }
    }

    setDragState((prev) => (prev ? { ...prev, snapX, snapY } : null));
    onUpdateClipPosition(dragState.clipId, nextX, nextY, false);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragState) return;
    const clip = project.clips.find((c) => c.id === dragState.clipId);
    if (clip) {
      if (dragState.mode === 'resize') {
        onUpdateClipScale(clip.id, clip.scale, true);
      } else {
        onUpdateClipPosition(clip.id, clip.x, clip.y, true);
      }
    }
    setDragState(null);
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

  const stepSeconds = 1 / project.fps;
  const hasVisualClips = project.clips.some(
    (c) => c.track === 'video' || c.track === 'pip' || c.track === 'overlay'
  );

  return (
    <section className="flex-1 min-w-0 flex flex-col bg-[#0d0e11] select-none overflow-hidden">
      {/* Compact studio monitor sub-header: project title + aspect ratio switcher */}
      <div className="h-10 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-4 bg-[#101217]">
        <input
          type="text"
          value={project.name}
          onChange={(e) => onChangeProjectName(e.target.value)}
          aria-label={t(lang, 'untitledProject')}
          className="bg-transparent text-sm font-semibold text-neutral-100 hover:bg-white/[0.04] focus:bg-white/[0.06] focus:outline-none rounded px-2 py-1 max-w-[240px] truncate transition-colors"
        />

        <div className="flex items-center gap-1 p-0.5 bg-[#171a21] rounded-md border border-white/[0.06]" dir="ltr">
          {ASPECT_RATIOS.map((ar) => (
            <button
              key={ar}
              type="button"
              onClick={() => onChangeAspectRatio(ar)}
              className={`px-2 py-0.5 text-[11px] font-mono-tabular rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                project.aspectRatio === ar
                  ? 'bg-[#2a2026] text-[#f24957] font-semibold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {ar}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 flex items-center justify-center p-4 relative overflow-hidden bg-[#0a0b0e]"
      >
        <div
          className="relative flex items-center justify-center shadow-2xl ring-1 ring-white/10 bg-black overflow-hidden"
          style={{
            aspectRatio: `${dims.width} / ${dims.height}`,
            maxWidth: '100%',
            maxHeight: '100%',
            height: project.aspectRatio === '16:9' ? 'auto' : '100%',
            width: project.aspectRatio === '16:9' ? '100%' : 'auto',
          }}
        >
          <canvas
            ref={canvasRef}
            width={dims.width}
            height={dims.height}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            className={`w-full h-full block ${dragState ? 'cursor-grabbing' : 'cursor-default'}`}
          />

          {!hasVisualClips && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 pointer-events-none">
              <p className="text-sm text-neutral-400 max-w-xs leading-relaxed">
                {t(lang, 'emptyCanvas')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Transport control bar */}
      <div
        className="h-11 shrink-0 px-4 border-t border-white/[0.06] bg-[#12141a] flex items-center justify-between gap-4"
        dir="ltr"
      >
        {/* Timecode readout */}
        <div className="flex items-center gap-1.5 font-mono-tabular text-xs min-w-[140px]">
          <span ref={timecodeRef} className="text-[#f24957] font-semibold">
            {formatTimecode(currentTime)}
          </span>
          <span className="text-neutral-600">/</span>
          <span className="text-neutral-400">{formatTimecode(totalDuration)}</span>
        </div>

        {/* Center playback controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSeek(0)}
            title={t(lang, 'toStart')}
            className="w-8 h-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSeek(Math.max(0, currentTime - stepSeconds))}
            title={t(lang, 'prevFrame')}
            className="w-8 h-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? t(lang, 'pause') : t(lang, 'play')}
            className="w-9 h-9 mx-1 rounded-full flex items-center justify-center bg-white text-[#0c0b0e] hover:bg-[#d92b3a] hover:text-white transition-colors cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSeek(Math.min(Math.max(totalDuration, 0.1), currentTime + stepSeconds))}
            title={t(lang, 'nextFrame')}
            className="w-8 h-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right monitor utilities */}
        <div className="flex items-center gap-1 min-w-[140px] justify-end">
          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? t(lang, 'unmutePreview') : t(lang, 'mutePreview')}
            className="w-8 h-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            title={t(lang, 'fullscreen')}
            className="w-8 h-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}

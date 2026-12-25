import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Film,
  Lock,
  Magnet,
  Maximize,
  Music,
  Redo2,
  Scissors,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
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
  onChangeZoom: (zoom: number) => void;
  onUpdateClipTiming: (
    clipId: string,
    patch: { start?: number; duration?: number; trimStart?: number },
    commit?: boolean
  ) => void;
  onToggleTrackFlag: (track: TrackType, flag: 'muted' | 'hidden' | 'locked') => void;
}

type DragMode = 'move' | 'trim-left' | 'trim-right';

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
  onChangeZoom,
  onUpdateClipTiming,
  onToggleTrackFlag,
}: TimelineProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [dragInfo, setDragInfo] = useState<{
    clipId: string;
    mode: DragMode;
    startClientX: number;
    origStart: number;
    origDuration: number;
    origTrimStart: number;
    mediaDuration: number;
    kind: TimelineClip['kind'];
    track: TrackType;
  } | null>(null);

  const timelineSeconds = Math.max(24, Math.ceil(totalDuration + 10));
  const timelineWidthPx = Math.max(960, Math.round(timelineSeconds * zoom));

  // Ruler tick spacing based on zoom level
  const tickStep = zoom >= 110 ? 1 : zoom >= 55 ? 2 : 5;
  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let s = 0; s <= timelineSeconds; s += tickStep) {
      arr.push(s);
    }
    return arr;
  }, [timelineSeconds, tickStep]);

  const getTimeFromClientX = (clientX: number): number => {
    const el = scrollContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const xInTracks = clientX - rect.left + el.scrollLeft;
    return Math.max(0, Math.min(timelineSeconds, xInTracks / zoom));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    onSeek(getTimeFromClientX(e.clientX));
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    onSeek(getTimeFromClientX(e.clientX));
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setScrubbing(false);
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

  const snapTime = (val: number, excludeClipId: string): number => {
    if (!snapEnabled) return val;
    const thresholdSec = 10 / zoom;
    const targets = getSnapTargets(excludeClipId);
    let best = val;
    let bestDist = thresholdSec;
    for (const target of targets) {
      const dist = Math.abs(val - target);
      if (dist < bestDist) {
        bestDist = dist;
        best = target;
      }
    }
    return best;
  };

  const startClipDrag = (
    e: React.PointerEvent<HTMLElement>,
    clip: TimelineClip,
    mode: DragMode
  ) => {
    e.stopPropagation();
    if (project.tracks[clip.track].locked) {
      onSelectClip(clip.id);
      return;
    }
    onSelectClip(clip.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragInfo({
      clipId: clip.id,
      mode,
      startClientX: e.clientX,
      origStart: clip.start,
      origDuration: clip.duration,
      origTrimStart: clip.trimStart,
      mediaDuration: clip.mediaDuration,
      kind: clip.kind,
      track: clip.track,
    });
  };

  const handleClipPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragInfo) return;
    e.stopPropagation();
    const deltaSec = (e.clientX - dragInfo.startClientX) / zoom;
    const minDur = 0.4;

    if (dragInfo.mode === 'move') {
      let nextStart = Math.max(0, dragInfo.origStart + deltaSec);
      const snappedStart = snapTime(nextStart, dragInfo.clipId);
      if (snappedStart !== nextStart) {
        nextStart = snappedStart;
      } else {
        const endSnapped = snapTime(nextStart + dragInfo.origDuration, dragInfo.clipId);
        if (endSnapped !== nextStart + dragInfo.origDuration) {
          nextStart = Math.max(0, endSnapped - dragInfo.origDuration);
        }
      }
      onUpdateClipTiming(dragInfo.clipId, { start: Number(nextStart.toFixed(3)) }, false);
    } else if (dragInfo.mode === 'trim-right') {
      let nextEnd = dragInfo.origStart + Math.max(minDur, dragInfo.origDuration + deltaSec);
      nextEnd = snapTime(nextEnd, dragInfo.clipId);
      let nextDur = Math.max(minDur, nextEnd - dragInfo.origStart);
      if (dragInfo.kind === 'video') {
        const maxAvailable = Math.max(minDur, dragInfo.mediaDuration - dragInfo.origTrimStart);
        nextDur = Math.min(nextDur, maxAvailable);
      }
      onUpdateClipTiming(dragInfo.clipId, { duration: Number(nextDur.toFixed(3)) }, false);
    } else if (dragInfo.mode === 'trim-left') {
      const origEnd = dragInfo.origStart + dragInfo.origDuration;
      let nextStart = Math.max(0, Math.min(origEnd - minDur, dragInfo.origStart + deltaSec));
      nextStart = snapTime(nextStart, dragInfo.clipId);
      nextStart = Math.max(0, Math.min(origEnd - minDur, nextStart));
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
        { start: clip.start, duration: clip.duration, trimStart: clip.trimStart },
        true
      );
    }
    setDragInfo(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleFitTimeline = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const usableWidth = Math.max(300, el.clientWidth - 48);
    const dur = Math.max(8, totalDuration + 2);
    const nextZoom = Math.max(24, Math.min(140, Math.round(usableWidth / dur)));
    onChangeZoom(nextZoom);
  };

  const canSplit = Boolean(
    selectedClipId &&
      project.clips.some(
        (c) =>
          c.id === selectedClipId &&
          !project.tracks[c.track].locked &&
          currentTime > c.start + 0.25 &&
          currentTime < c.start + c.duration - 0.25
      )
  );

  const trackConfigs: {
    id: TrackType;
    label: string;
    short: string;
    heightClass: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'overlay',
      label: t(lang, 'trackOverlay'),
      short: 'T',
      heightClass: 'h-12',
      icon: <Type className="w-3.5 h-3.5 text-amber-400" />,
    },
    {
      id: 'video',
      label: t(lang, 'trackVideo'),
      short: 'V1',
      heightClass: 'h-16',
      icon: <Film className="w-3.5 h-3.5 text-[#f24957]" />,
    },
    {
      id: 'audio',
      label: t(lang, 'trackAudio'),
      short: 'A1',
      heightClass: 'h-13',
      icon: <Music className="w-3.5 h-3.5 text-orange-400" />,
    },
  ];

  return (
    <section className="h-[268px] shrink-0 bg-[#111318] border-t border-white/[0.08] flex flex-col select-none">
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
        </div>

        {/* Snap & Zoom controls */}
        <div className="flex items-center gap-2" dir="ltr">
          <button
            type="button"
            onClick={onToggleSnap}
            title={snapEnabled ? t(lang, 'snapOn') : t(lang, 'snapOff')}
            className={`inline-flex items-center gap-1.5 px-2 h-7 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              snapEnabled
                ? 'bg-[#d92b3a]/18 text-[#f24957]'
                : 'text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.06]'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/10" />

          <button
            type="button"
            onClick={() => onChangeZoom(Math.max(24, zoom - 15))}
            className="w-7 h-7 rounded flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={24}
            max={160}
            value={zoom}
            onChange={(e) => onChangeZoom(Number(e.target.value))}
            className="studio-slider w-24"
            aria-label="Timeline Zoom"
          />
          <button
            type="button"
            onClick={() => onChangeZoom(Math.min(160, zoom + 15))}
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

      {/* Tracks + Scrollable Timeline Body (always LTR so time moves left -> right) */}
      <div className="flex-1 min-h-0 flex overflow-hidden" dir="ltr">
        {/* Track Headers Column */}
        <div className="w-[152px] shrink-0 bg-[#14171e] border-r border-white/[0.08] flex flex-col">
          {/* Corner cell aligned with ruler */}
          <div className="h-7 shrink-0 border-b border-white/[0.07] px-3 flex items-center text-[11px] font-mono-tabular text-neutral-500">
            {project.fps} FPS
          </div>

          <div className="flex-1 flex flex-col justify-center gap-1.5 py-2">
            {trackConfigs.map((tr) => {
              const state = project.tracks[tr.id];
              return (
                <div
                  key={tr.id}
                  className={`${tr.heightClass} px-2.5 flex items-center justify-between border-y border-white/[0.04] bg-[#171a22]/60`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0">{tr.icon}</span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-neutral-200 truncate">
                        {tr.label}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {tr.id === 'audio' ? (
                      <button
                        type="button"
                        onClick={() => onToggleTrackFlag(tr.id, 'muted')}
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
                        onClick={() => onToggleTrackFlag(tr.id, 'hidden')}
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
                      onClick={() => onToggleTrackFlag(tr.id, 'locked')}
                      title={t(lang, 'lockTrack')}
                      className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                        state.locked
                          ? 'text-amber-400 bg-amber-500/15'
                          : 'text-neutral-500 hover:text-neutral-200'
                      }`}
                    >
                      {state.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable Ruler & Track Lanes */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[#0e1014]"
          onClick={() => onSelectClip(null)}
        >
          <div style={{ width: `${timelineWidthPx}px` }} className="h-full relative flex flex-col">
            {/* Time Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              className="h-7 shrink-0 border-b border-white/[0.08] bg-[#13161d] relative cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: `${sec * zoom}px` }}
                  className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                >
                  <span className="text-[10px] font-mono-tabular text-neutral-500 pl-1.5 leading-none mb-1">
                    {formatShortTime(sec)}
                  </span>
                  <div className="w-px h-2 bg-neutral-600" />
                </div>
              ))}
            </div>

            {/* Track Lanes Container */}
            <div className="flex-1 flex flex-col justify-center gap-1.5 py-2 relative">
              {trackConfigs.map((tr) => {
                const trackClips = project.clips
                  .filter((c) => c.track === tr.id)
                  .sort((a, b) => a.start - b.start);
                const trackLocked = project.tracks[tr.id].locked;

                return (
                  <div
                    key={tr.id}
                    className={`${tr.heightClass} relative border-y border-white/[0.04] bg-[#13151b]/70 ${
                      trackLocked ? 'opacity-60' : ''
                    }`}
                  >
                    {trackClips.map((clip) => {
                      const leftPx = clip.start * zoom;
                      const widthPx = Math.max(24, clip.duration * zoom);
                      const isSelected = clip.id === selectedClipId;

                      const baseColor =
                        clip.track === 'video'
                          ? 'bg-[#2c171b] border-[#52272f]'
                          : clip.track === 'overlay'
                          ? 'bg-[#352514] border-[#5f4020]'
                          : 'bg-[#24191e] border-[#422a34]';

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                          onPointerMove={handleClipPointerMove}
                          onPointerUp={handleClipPointerUp}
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
                          {/* Video/Image thumbnail filmstrip background */}
                          {clip.track === 'video' && clip.thumbnail && (
                            <div
                              className="absolute inset-0 opacity-65 pointer-events-none"
                              style={{
                                backgroundImage: `url("${clip.thumbnail}")`,
                                backgroundRepeat: 'repeat-x',
                                backgroundSize: 'auto 100%',
                              }}
                            />
                          )}

                          {/* Scrim for legible clip label */}
                          {clip.track === 'video' && (
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/35 pointer-events-none" />
                          )}

                          {/* Audio Waveform Bars */}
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

                          {/* Transition indicator diamond on left edge of video clips */}
                          {clip.track === 'video' && clip.transitionIn !== 'none' && (
                            <div
                              title={clip.transitionIn}
                              className="absolute left-1.5 top-1.5 w-3 h-3 rotate-45 bg-[#f24957] border border-[#0c0b0e] z-10 pointer-events-none"
                            />
                          )}

                          {/* Clip Label & Duration */}
                          <div className="relative z-10 h-full px-2.5 py-1 flex flex-col justify-between pointer-events-none">
                            <span className="text-[11px] font-semibold text-white truncate drop-shadow">
                              {clip.kind === 'text' ? clip.text?.content || clip.name : clip.name}
                            </span>
                            <span className="text-[10px] font-mono-tabular text-neutral-300/85">
                              {clip.duration.toFixed(1)}s
                              {clip.speed !== 1 ? ` · ${clip.speed}x` : ''}
                            </span>
                          </div>

                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                            onPointerMove={handleClipPointerMove}
                            onPointerUp={handleClipPointerUp}
                            className={`absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-20 flex items-center justify-center ${
                              isSelected ? 'bg-[#f24957]' : 'bg-white/0 group-hover:bg-white/25'
                            }`}
                          >
                            <div className="w-[2px] h-4 rounded-full bg-white/80" />
                          </div>

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                            onPointerMove={handleClipPointerMove}
                            onPointerUp={handleClipPointerUp}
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
                );
              })}
            </div>

            {/* Playhead Needle */}
            <div
              style={{ transform: `translateX(${currentTime * zoom}px)` }}
              className="absolute top-0 bottom-0 left-0 pointer-events-none z-30"
            >
              <div className="w-3 h-3 -ml-[5.5px] bg-[#f24957] rounded-b-sm shadow" />
              <div className="w-[1.5px] -ml-[0.5px] h-full bg-[#f24957]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

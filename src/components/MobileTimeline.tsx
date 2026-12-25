import React, { useMemo, useRef, useState } from 'react';
import { Film, Music, Plus, Type } from 'lucide-react';
import { formatShortTime } from '../engine/mediaUtils';
import { t } from '../i18n/translations';
import { EditorProject, Language, TimelineClip, TrackType } from '../types/editor';

interface MobileTimelineProps {
  project: EditorProject;
  lang: Language;
  currentTime: number;
  totalDuration: number;
  selectedClipId: string | null;
  zoom: number;
  onSelectClip: (clipId: string | null) => void;
  onSeek: (time: number) => void;
  onOpenAddMedia: () => void;
  onUpdateClipTiming: (
    clipId: string,
    patch: { start?: number; duration?: number; trimStart?: number },
    commit?: boolean
  ) => void;
}

type DragMode = 'move' | 'trim-left' | 'trim-right';

export function MobileTimeline({
  project,
  lang,
  currentTime,
  totalDuration,
  selectedClipId,
  zoom,
  onSelectClip,
  onSeek,
  onOpenAddMedia,
  onUpdateClipTiming,
}: MobileTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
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
  } | null>(null);

  const timelineSeconds = Math.max(20, Math.ceil(totalDuration + 8));
  const timelineWidthPx = Math.max(760, Math.round(timelineSeconds * zoom));
  const tickStep = zoom >= 90 ? 1 : zoom >= 48 ? 2 : 5;

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let s = 0; s <= timelineSeconds; s += tickStep) arr.push(s);
    return arr;
  }, [timelineSeconds, tickStep]);

  const getTimeFromClientX = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - 16;
    return Math.max(0, Math.min(timelineSeconds, x / zoom));
  };

  const handleRulerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    onSeek(getTimeFromClientX(e.clientX));
  };

  const handleRulerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    onSeek(getTimeFromClientX(e.clientX));
  };

  const handleRulerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setScrubbing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startDrag = (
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
    });
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragInfo) return;
    e.stopPropagation();
    const deltaSec = (e.clientX - dragInfo.startClientX) / zoom;
    const minDur = 0.4;

    if (dragInfo.mode === 'move') {
      const nextStart = Math.max(0, dragInfo.origStart + deltaSec);
      onUpdateClipTiming(dragInfo.clipId, { start: Number(nextStart.toFixed(2)) }, false);
    } else if (dragInfo.mode === 'trim-right') {
      let nextDur = Math.max(minDur, dragInfo.origDuration + deltaSec);
      if (dragInfo.kind === 'video') {
        nextDur = Math.min(nextDur, Math.max(minDur, dragInfo.mediaDuration - dragInfo.origTrimStart));
      }
      onUpdateClipTiming(dragInfo.clipId, { duration: Number(nextDur.toFixed(2)) }, false);
    } else if (dragInfo.mode === 'trim-left') {
      const origEnd = dragInfo.origStart + dragInfo.origDuration;
      let nextStart = Math.max(0, Math.min(origEnd - minDur, dragInfo.origStart + deltaSec));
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

  const handleDragEnd = (e: React.PointerEvent<HTMLElement>) => {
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

  const videoClips = project.clips
    .filter((c) => c.track === 'video')
    .sort((a, b) => a.start - b.start);
  const videoEnd = videoClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);

  const tracks: { id: TrackType; height: string; icon: React.ReactNode }[] = [
    { id: 'overlay', height: 'h-8 sm:h-9', icon: <Type className="w-3 h-3 text-amber-400" /> },
    { id: 'video', height: 'h-12 sm:h-14', icon: <Film className="w-3.5 h-3.5 text-[#f24957]" /> },
    { id: 'audio', height: 'h-9 sm:h-10', icon: <Music className="w-3 h-3 text-orange-400" /> },
  ];

  return (
    <div
      className="h-[clamp(154px,24dvh,204px)] shrink-0 bg-[#100e13] border-t border-white/[0.08] flex flex-col select-none relative"
      dir="ltr"
    >
      <div
        ref={scrollRef}
        className="flex-1 overflow-x-auto overflow-y-hidden relative no-scrollbar"
        onClick={() => onSelectClip(null)}
      >
        <div
          style={{ width: `${timelineWidthPx + 96}px` }}
          className="h-full relative flex flex-col pl-4 pr-16"
        >
          {/* Touch-friendly scrubbable time ruler */}
          <div
            onPointerDown={handleRulerDown}
            onPointerMove={handleRulerMove}
            onPointerUp={handleRulerUp}
            style={{ touchAction: 'none' }}
            className="h-7 shrink-0 border-b border-white/[0.07] relative cursor-ew-resize"
          >
            {ticks.map((sec) => (
              <div
                key={sec}
                style={{ left: `${sec * zoom}px` }}
                className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
              >
                <span className="text-[10px] font-mono-tabular text-neutral-500 pl-1 leading-none mb-1">
                  {formatShortTime(sec)}
                </span>
                <div className="w-px h-2 bg-neutral-600" />
              </div>
            ))}
          </div>

          {/* Track lanes */}
          <div className="flex-1 flex flex-col justify-center gap-1.5 py-2 relative">
            {tracks.map((tr) => {
              const clips = project.clips
                .filter((c) => c.track === tr.id)
                .sort((a, b) => a.start - b.start);

              return (
                <div
                  key={tr.id}
                  className={`${tr.height} relative rounded-md bg-[#151820]/70 border border-white/[0.04]`}
                >
                  {/* Subtle leading track badge */}
                  <div className="sticky left-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded bg-[#0d0e11]/85 border border-white/10 flex items-center justify-center z-20 pointer-events-none float-left mt-1.5">
                    {tr.icon}
                  </div>

                  {clips.map((clip) => {
                    const leftPx = clip.start * zoom;
                    const widthPx = Math.max(36, clip.duration * zoom);
                    const isSelected = clip.id === selectedClipId;

                    const tone =
                      clip.track === 'video'
                        ? 'bg-[#2c171b] border-[#52272f]'
                        : clip.track === 'overlay'
                        ? 'bg-[#352514] border-[#5f4020]'
                        : 'bg-[#24191e] border-[#422a34]';

                    return (
                      <div
                        key={clip.id}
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
                        {clip.track === 'video' && clip.thumbnail && (
                          <div
                            className="absolute inset-0 opacity-75 pointer-events-none"
                            style={{
                              backgroundImage: `url("${clip.thumbnail}")`,
                              backgroundRepeat: 'repeat-x',
                              backgroundSize: 'auto 100%',
                            }}
                          />
                        )}
                        {clip.track === 'video' && (
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30 pointer-events-none" />
                        )}

                        {clip.track === 'audio' && clip.waveform && (
                          <div className="absolute inset-x-1 bottom-0.5 top-2 flex items-end gap-[2px] opacity-80 pointer-events-none">
                            {clip.waveform.map((p, idx) => (
                              <div
                                key={idx}
                                className="flex-1 bg-orange-400/80 rounded-t-[1px]"
                                style={{ height: `${Math.max(14, Math.round(p * 100))}%` }}
                              />
                            ))}
                          </div>
                        )}

                        {clip.track === 'video' && clip.transitionIn !== 'none' && (
                          <div className="absolute left-1.5 top-1.5 w-3 h-3 rotate-45 bg-[#f24957] border border-[#0c0b0e] z-10 pointer-events-none" />
                        )}

                        <div className="relative z-10 h-full px-3 py-1 flex items-center justify-between gap-1 pointer-events-none">
                          <span className="text-[11px] font-semibold text-white truncate drop-shadow">
                            {clip.kind === 'text' ? clip.text?.content || clip.name : clip.name}
                          </span>
                          <span className="text-[10px] font-mono-tabular text-neutral-200/90 shrink-0">
                            {clip.duration.toFixed(1)}s
                          </span>
                        </div>

                        {/* Wide 20px thumb-friendly trim handles when selected */}
                        {isSelected && (
                          <>
                            <div
                              style={{ touchAction: 'none' }}
                              onPointerDown={(e) => startDrag(e, clip, 'trim-left')}
                              onPointerMove={handleDragMove}
                              onPointerUp={handleDragEnd}
                              className="absolute left-0 top-0 bottom-0 w-5 bg-white text-[#0d0e11] flex items-center justify-center cursor-ew-resize z-30"
                            >
                              <div className="w-[2.5px] h-5 rounded-full bg-[#0d0e11]" />
                            </div>
                            <div
                              style={{ touchAction: 'none' }}
                              onPointerDown={(e) => startDrag(e, clip, 'trim-right')}
                              onPointerMove={handleDragMove}
                              onPointerUp={handleDragEnd}
                              className="absolute right-0 top-0 bottom-0 w-5 bg-white text-[#0d0e11] flex items-center justify-center cursor-ew-resize z-30"
                            >
                              <div className="w-[2.5px] h-5 rounded-full bg-[#0d0e11]" />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* CapCut-style inline '+' Add Media button at end of Video track */}
                  {tr.id === 'video' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAddMedia();
                      }}
                      style={{ left: `${videoEnd * zoom + 10}px` }}
                      title={t(lang, 'mobileAddClip')}
                      className="absolute top-1.5 bottom-1.5 w-11 rounded-lg bg-[#d92b3a] text-white hover:bg-[#ec3a49] flex items-center justify-center shadow-md z-20 cursor-pointer active:scale-95 transition-transform"
                    >
                      <Plus className="w-5 h-5 stroke-[2.5]" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Playhead needle */}
          <div
            style={{ transform: `translateX(${currentTime * zoom}px)` }}
            className="absolute top-0 bottom-0 left-4 pointer-events-none z-30"
          >
            <div className="w-3.5 h-3.5 -ml-[6.5px] bg-[#f24957] rounded-b-sm shadow" />
            <div className="w-[2px] -ml-[0.5px] h-full bg-[#f24957]" />
          </div>
        </div>
      </div>
    </div>
  );
}

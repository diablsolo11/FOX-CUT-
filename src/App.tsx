import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExportModal } from './components/ExportModal';
import { HomeScreen } from './components/HomeScreen';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftSidebar } from './components/LeftSidebar';
import { MobileStudio } from './components/MobileStudio';
import { PreviewPlayer } from './components/PreviewPlayer';
import { SplashScreen } from './components/SplashScreen';
import { ProjectsModal, ShortcutsModal } from './components/StudioModals';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import {
  createBaseClip,
  createBlankProject,
  STARTER_VISUAL_ASSETS,
  STICKER_PRESETS,
  TEXT_PRESET_TEMPLATES,
} from './data/presets';
import { CaptionSegment, CaptionStyleId } from './components/AutoCaptionsPanel';
import { audioEngine } from './engine/audioSynth';
import { MediaCache } from './engine/canvasRenderer';
import { createAudioAssetFromBlob, createMediaAssetFromFile, getProjectDuration } from './engine/mediaUtils';
import { requestPhoneMediaPermissions } from './engine/nativeBridge';
import {
  AspectRatio,
  EditorProject,
  Language,
  MediaAsset,
  SidebarTab,
  StickerType,
  TimelineClip,
  TrackType,
  TransitionType,
} from './types/editor';

const STORAGE_KEY = 'redfox_foxcut_projects_v1';

function normalizeProject(p: EditorProject): EditorProject {
  const maxPip = (p.clips || [])
    .filter((c) => c.track === 'pip')
    .reduce((m, c) => Math.max(m, (c.laneIndex ?? 0) + 1), 0);
  const maxAudio = (p.clips || [])
    .filter((c) => c.track === 'audio')
    .reduce((m, c) => Math.max(m, (c.laneIndex ?? 0) + 1), 1);
  return {
    ...p,
    tracks: {
      overlay: p.tracks?.overlay || { muted: false, hidden: false, locked: false },
      pip: p.tracks?.pip || { muted: false, hidden: false, locked: false },
      video: p.tracks?.video || { muted: false, hidden: false, locked: false },
      audio: p.tracks?.audio || { muted: false, hidden: false, locked: false },
    },
    trackCounts: {
      pip: maxPip,
      audio: Math.max(1, p.trackCounts?.audio ?? 1, maxAudio),
      overlay: Math.max(1, p.trackCounts?.overlay ?? 1),
    },
  };
}

function loadSavedProjects(): EditorProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as EditorProject[];
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((p) => p && typeof p.id === 'string' && !p.id.startsWith('proj-starter-'))
          .map(normalizeProject);
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
        }
        return cleaned;
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export default function App() {
  const [lang, setLang] = useState<Language>('ar');
  const [savedProjects, setSavedProjects] = useState<EditorProject[]>(() => loadSavedProjects());
  const [project, setProject] = useState<EditorProject>(
    () => loadSavedProjects()[0] || createBlankProject('ar')
  );

  const [historyPast, setHistoryPast] = useState<EditorProject[]>([]);
  const [historyFuture, setHistoryFuture] = useState<EditorProject[]>([]);

  const [activeTab, setActiveTab] = useState<SidebarTab>('media');
  const [uploadedAssets, setUploadedAssets] = useState<MediaAsset[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [zoom, setZoom] = useState(56);

  const [showSplash, setShowSplash] = useState(true);
  const [appView, setAppView] = useState<'home' | 'editor'>('home');

  const [showExport, setShowExport] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const [isSmallViewport, setIsSmallViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [layoutMode, setLayoutMode] = useState<'mobile' | 'desktop'>('mobile');

  useEffect(() => {
    const onResize = () => setIsSmallViewport(window.innerWidth < 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const useMobileUI = isSmallViewport || layoutMode === 'mobile';

  // Shared media element cache for fast Canvas drawing
  const mediaCacheRef = useRef<MediaCache>({
    images: new Map(),
    videos: new Map(),
  });
  const [mediaVersion, setMediaVersion] = useState(0);

  const totalDuration = useMemo(() => getProjectDuration(project.clips), [project.clips]);
  const selectedClip = useMemo(
    () => project.clips.find((c) => c.id === selectedClipId) || null,
    [project.clips, selectedClipId]
  );

  // Sync HTML dir/lang attribute
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Autosave active project to localStorage once the user opens/edits in studio
  useEffect(() => {
    if (appView !== 'editor' && project.clips.length === 0) return;
    setSavedProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === project.id);
      const updatedProject = { ...project, updatedAt: Date.now() };
      const next =
        idx >= 0
          ? prev.map((p, i) => (i === idx ? updatedProject : p))
          : [updatedProject, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, 12)));
      } catch {
        // quota exceeded
      }
      return next;
    });
  }, [project, appView]);

  // Preload images and videos referenced by starter assets and active project clips
  useEffect(() => {
    const cache = mediaCacheRef.current;
    const neededImages = new Set<string>();
    const neededVideos = new Set<string>();

    STARTER_VISUAL_ASSETS.forEach((a) => neededImages.add(a.src));
    project.clips.forEach((clip) => {
      if (!clip.src) return;
      if (clip.kind === 'image') neededImages.add(clip.src);
      if (clip.kind === 'video') neededVideos.add(clip.src);
    });

    neededImages.forEach((src) => {
      if (cache.images.has(src)) return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => setMediaVersion((v) => v + 1);
      img.src = src;
      cache.images.set(src, img);
    });

    neededVideos.forEach((src) => {
      if (cache.videos.has(src)) return;
      const video = document.createElement('video');
      video.src = src;
      video.preload = 'auto';
      video.playsInline = true;
      video.crossOrigin = 'anonymous';
      video.onloadeddata = () => setMediaVersion((v) => v + 1);
      video.onseeked = () => setMediaVersion((v) => v + 1);
      cache.videos.set(src, video);
    });
  }, [project.clips]);

  // Commit state change with undo history
  const commitProject = useCallback(
    (next: EditorProject | ((prev: EditorProject) => EditorProject)) => {
      setProject((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (resolved === prev) return prev;
        setHistoryPast((past) => [...past.slice(-39), prev]);
        setHistoryFuture([]);
        return resolved;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setHistoryFuture((fut) => [project, ...fut.slice(0, 39)]);
      setProject(previous);
      return past.slice(0, -1);
    });
  }, [project]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const next = fut[0];
      setHistoryPast((past) => [...past.slice(-39), project]);
      setProject(next);
      return fut.slice(1);
    });
  }, [project]);

  // Sync HTMLVideoElements to a specific timeline time
  const syncVideosToTime = useCallback(
    (time: number, playing: boolean) => {
      const cache = mediaCacheRef.current;
      const activeSrcs = new Set<string>();

      project.clips
        .filter((c) => c.kind === 'video' && c.src)
        .forEach((clip) => {
          const video = cache.videos.get(clip.src || '');
          if (!video) return;

          const isActive = time >= clip.start && time < clip.start + clip.duration;
          if (isActive) {
            activeSrcs.add(clip.src || '');
            const localTime = (clip.trimStart || 0) + (time - clip.start) * clip.speed;
            const bounded = Math.max(0, Math.min((video.duration || localTime) - 0.02, localTime));
            const effectiveMuted = isMuted || clip.muted || Boolean(project.tracks[clip.track]?.muted);
            const routed =
              (playing || audioEngine.hasActiveAudioFx(clip.audioFx)) &&
              audioEngine.syncVideoAudioFx(video, clip, effectiveMuted);
            if (!routed) {
              video.muted = effectiveMuted;
              video.volume = Math.max(0, Math.min(1, clip.volume));
            }
            video.playbackRate = Math.max(0.25, Math.min(4, clip.speed));

            if (playing) {
              if (video.paused) {
                video.currentTime = bounded;
                void video.play().catch(() => {});
              } else if (Math.abs(video.currentTime - bounded) > 0.3) {
                video.currentTime = bounded;
              }
            } else {
              if (!video.paused) video.pause();
              if (Math.abs(video.currentTime - bounded) > 0.04) {
                video.currentTime = bounded;
              }
            }
          }
        });

      cache.videos.forEach((video, src) => {
        if (!activeSrcs.has(src) && !video.paused) {
          video.pause();
        }
      });
    },
    [project.clips, project.tracks, isMuted]
  );

  // Main real-time playback loop
  const playbackRef = useRef<{ startWall: number; startTimeline: number } | null>(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    playbackRef.current = null;
    audioEngine.stopTimelineAudio();
    mediaCacheRef.current.videos.forEach((v) => {
      if (!v.paused) v.pause();
    });
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (totalDuration <= 0.05) return;

    const startFrom =
      currentTimeRef.current >= totalDuration - 0.05 ? 0 : currentTimeRef.current;
    setCurrentTime(startFrom);
    currentTimeRef.current = startFrom;
    playbackRef.current = { startWall: performance.now(), startTimeline: startFrom };
    audioEngine.stopPreview();
    audioEngine.setMuted(isMuted);
    void audioEngine.startTimelineAudio(project.clips, project.tracks, startFrom);
    syncVideosToTime(startFrom, true);
    setIsPlaying(true);
  }, [isPlaying, totalDuration, stopPlayback, isMuted, project.clips, project.tracks, syncVideosToTime]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = (now: number) => {
      const pb = playbackRef.current;
      if (!pb) return;
      const elapsed = (now - pb.startWall) / 1000;
      const nextTime = pb.startTimeline + elapsed;

      if (nextTime >= totalDuration) {
        setCurrentTime(totalDuration);
        stopPlayback();
        return;
      }

      setCurrentTime(nextTime);
      syncVideosToTime(nextTime, true);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, stopPlayback, syncVideosToTime]);

  const handleSeek = useCallback(
    (time: number) => {
      const clamped = Math.max(0, time);
      setCurrentTime(clamped);
      currentTimeRef.current = clamped;
      if (isPlaying) {
        playbackRef.current = { startWall: performance.now(), startTimeline: clamped };
        void audioEngine.startTimelineAudio(project.clips, project.tracks, clamped);
        syncVideosToTime(clamped, true);
      } else {
        syncVideosToTime(clamped, false);
      }
    },
    [isPlaying, project.clips, project.tracks, syncVideosToTime]
  );

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      return next;
    });
  }, []);

  // Add media asset to appropriate track & target lane
  const handleAddMediaToTimeline = useCallback(
    (asset: MediaAsset, targetLane?: number) => {
      const track: TrackType = asset.kind === 'audio' ? 'audio' : 'video';
      const dur = Number(Math.max(0.6, asset.duration).toFixed(2));
      let laneIndex = track === 'audio' ? Math.max(0, targetLane ?? 0) : 0;

      const laneClips = project.clips.filter(
        (c) => c.track === track && (c.laneIndex ?? 0) === laneIndex
      );
      const endOfLane = laneClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);

      let insertStart = endOfLane;
      if (track === 'audio') {
        const wantsPlayhead =
          targetLane !== undefined || asset.id.startsWith('sfx-') || asset.id.startsWith('voice-');
        if (wantsPlayhead) {
          const overlapsAtPlayhead = (lIdx: number) =>
            project.clips.some(
              (c) =>
                c.track === 'audio' &&
                (c.laneIndex ?? 0) === lIdx &&
                currentTime < c.start + c.duration - 0.05 &&
                currentTime + dur > c.start + 0.05
            );
          if (targetLane !== undefined) {
            insertStart = overlapsAtPlayhead(laneIndex) ? endOfLane : currentTime;
          } else {
            // Auto-stack onto the first free audio lane at playhead if A1 is occupied
            let freeLane = 0;
            while (freeLane < 11 && overlapsAtPlayhead(freeLane)) {
              freeLane += 1;
            }
            laneIndex = freeLane;
            insertStart = currentTime;
          }
        }
      }

      const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
      const newClip = createBaseClip({
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        track,
        laneIndex,
        kind: asset.kind,
        name: displayName,
        assetId: asset.id,
        src: asset.src,
        thumbnail: asset.thumbnail,
        synthPresetId: asset.synthPresetId,
        waveform: asset.waveform,
        start: Number(insertStart.toFixed(2)),
        duration: dur,
        mediaDuration: asset.kind === 'image' ? 30 : asset.duration,
        motion: asset.kind === 'image' ? 'zoom-in' : 'none',
        transitionIn: track === 'video' && laneClips.length > 0 ? 'crossfade' : 'none',
      });

      commitProject((prev) => {
        const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
        return {
          ...prev,
          clips: [...prev.clips, newClip],
          trackCounts:
            track === 'audio'
              ? { ...counts, audio: Math.max(counts.audio ?? 1, laneIndex + 1) }
              : counts,
        };
      });
      setSelectedClipId(newClip.id);
    },
    [project.clips, currentTime, lang, commitProject]
  );

  // Add visual asset as a floating Picture-in-Picture (PiP) video overlay layer above main video (V2, V3, V4...)
  const handleAddMediaAsPip = useCallback(
    (asset: MediaAsset, targetLane?: number) => {
      if (asset.kind === 'audio') {
        handleAddMediaToTimeline(asset, targetLane);
        return;
      }
      const dur = Number(Math.max(0.6, asset.duration).toFixed(2));
      let laneIndex = targetLane ?? 0;
      if (targetLane === undefined) {
        // Automatically stack onto the first non-overlapping PiP lane if V2 is occupied at playhead
        const overlapsPip = (lIdx: number) =>
          project.clips.some(
            (c) =>
              c.track === 'pip' &&
              (c.laneIndex ?? 0) === lIdx &&
              currentTime < c.start + c.duration - 0.05 &&
              currentTime + dur > c.start + 0.05
          );
        while (laneIndex < 11 && overlapsPip(laneIndex)) {
          laneIndex += 1;
        }
      }
      const displayName = lang === 'ar' ? asset.nameAr || asset.name : asset.name;
      const newClip = createBaseClip({
        id: `pip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        track: 'pip',
        laneIndex,
        kind: asset.kind,
        name: displayName,
        assetId: asset.id,
        src: asset.src,
        thumbnail: asset.thumbnail,
        start: Number(currentTime.toFixed(2)),
        duration: dur,
        mediaDuration: asset.kind === 'image' ? 30 : asset.duration,
        x: 0.5,
        y: Math.max(0.24, 0.45 - laneIndex * 0.05),
        scale: 0.48,
        borderRadius: 24,
        transitionIn: 'zoom-in',
        transitionDuration: 0.45,
      });

      commitProject((prev) => {
        const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
        return {
          ...prev,
          clips: [...prev.clips, newClip],
          trackCounts: {
            ...counts,
            pip: Math.max(counts.pip ?? 0, laneIndex + 1),
          },
        };
      });
      setSelectedClipId(newClip.id);
    },
    [project.clips, currentTime, lang, commitProject, handleAddMediaToTimeline]
  );

  // Add/Remove unlimited V (PiP) and A (Audio) lanes (V starts at 0 extra lanes -> only V1; A starts at 1 -> A1)
  const handleAddTrackLane = useCallback(
    (track: 'pip' | 'audio') => {
      commitProject((prev) => {
        const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
        const minCount = track === 'pip' ? 0 : 1;
        const maxUsed = prev.clips
          .filter((c) => c.track === track)
          .reduce((m, c) => Math.max(m, (c.laneIndex ?? 0) + 1), minCount);
        const currentCount = Math.max(counts[track] ?? minCount, maxUsed);
        const nextCount = Math.min(12, currentCount + 1);
        return {
          ...prev,
          trackCounts: {
            ...counts,
            [track]: nextCount,
          },
        };
      });
    },
    [commitProject]
  );

  const handleRemoveTrackLane = useCallback(
    (track: 'pip' | 'audio', laneIndex: number) => {
      commitProject((prev) => {
        const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
        const minCount = track === 'pip' ? 0 : 1;
        const hasClips = prev.clips.some(
          (c) => c.track === track && (c.laneIndex ?? 0) === laneIndex
        );
        if (hasClips) return prev;
        const nextClips = prev.clips.map((c) =>
          c.track === track && (c.laneIndex ?? 0) > laneIndex
            ? { ...c, laneIndex: (c.laneIndex ?? 0) - 1 }
            : c
        );
        const maxUsed = nextClips
          .filter((c) => c.track === track)
          .reduce((m, c) => Math.max(m, (c.laneIndex ?? 0) + 1), minCount);
        const nextCount = Math.max(minCount, maxUsed, (counts[track] ?? minCount) - 1);
        return {
          ...prev,
          clips: nextClips,
          trackCounts: {
            ...counts,
            [track]: nextCount,
          },
        };
      });
    },
    [commitProject]
  );

  // File import handler (real local videos, photos, audio from phone; supports Main Track, PiP Lanes, and Audio Lanes)
  const handleImportFiles = useCallback(
    async (
      files: FileList | null,
      autoAddToTimeline = false,
      targetTrack: 'video' | 'pip' = 'video',
      targetLane?: number
    ) => {
      if (!files || files.length === 0) return;
      const created: MediaAsset[] = [];
      for (const file of Array.from(files)) {
        const asset = await createMediaAssetFromFile(file);
        if (asset) created.push(asset);
      }
      if (created.length > 0) {
        setUploadedAssets((prev) => [...created, ...prev]);
        if (autoAddToTimeline) {
          const resolvedLane = Math.max(0, targetLane ?? 0);
          let videoCursor =
            targetTrack === 'pip'
              ? currentTime
              : project.clips
                  .filter((c) => c.track === 'video')
                  .reduce((m, c) => Math.max(m, c.start + c.duration), 0);
          let audioCursor =
            created.every((a) => a.kind === 'audio')
              ? currentTime
              : project.clips
                  .filter((c) => c.track === 'audio' && (c.laneIndex ?? 0) === resolvedLane)
                  .reduce((m, c) => Math.max(m, c.start + c.duration), 0);

          const addedClips: TimelineClip[] = created.map((asset, idx) => {
            const isAudio = asset.kind === 'audio';
            const isPip = !isAudio && targetTrack === 'pip';
            const start = isAudio ? audioCursor : videoCursor;
            const dur = Number(Math.max(0.6, asset.duration).toFixed(2));
            if (isAudio) audioCursor += dur;
            else videoCursor += dur;

            return createBaseClip({
              id: `${isPip ? 'pip' : 'clip'}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
              track: isAudio ? 'audio' : isPip ? 'pip' : 'video',
              laneIndex: isAudio || isPip ? resolvedLane : 0,
              kind: asset.kind,
              name: asset.name,
              assetId: asset.id,
              src: asset.src,
              thumbnail: asset.thumbnail,
              waveform: asset.waveform,
              start: Number(start.toFixed(2)),
              duration: dur,
              mediaDuration: asset.kind === 'image' ? 30 : asset.duration,
              scale: isPip ? 0.48 : 1,
              y: isPip ? 0.45 : 0.5,
              borderRadius: isPip ? 24 : 0,
              motion: !isPip && asset.kind === 'image' ? 'zoom-in' : 'none',
              transitionIn: isPip
                ? 'zoom-in'
                : !isAudio && (videoCursor > dur || idx > 0)
                ? 'crossfade'
                : 'none',
            });
          });

          commitProject((prev) => {
            const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
            const hasPipAdded = addedClips.some((c) => c.track === 'pip');
            const hasAudioAdded = addedClips.some((c) => c.track === 'audio');
            return {
              ...prev,
              clips: [...prev.clips, ...addedClips],
              trackCounts: {
                ...counts,
                pip: hasPipAdded ? Math.max(counts.pip ?? 0, resolvedLane + 1) : (counts.pip ?? 0),
                audio: hasAudioAdded ? Math.max(counts.audio ?? 1, resolvedLane + 1) : (counts.audio ?? 1),
              },
            };
          });
          if (addedClips[0]) setSelectedClipId(addedClips[0].id);
        }
      }
    },
    [project.clips, currentTime, commitProject]
  );

  // Align clips sequentially edge-to-edge on the active track & lane (close all gaps after splitting/deleting/trimming)
  const handleAlignTrackClips = useCallback(() => {
    const targetTrack: TrackType = selectedClip ? selectedClip.track : 'video';
    const targetLaneIdx = selectedClip ? selectedClip.laneIndex ?? 0 : 0;
    if (project.tracks[targetTrack]?.locked) return;

    commitProject((prev) => {
      const sortedTrack = prev.clips
        .filter((c) => c.track === targetTrack && (c.laneIndex ?? 0) === targetLaneIdx)
        .sort((a, b) => a.start - b.start);
      if (sortedTrack.length === 0) return prev;

      let cursor = targetTrack === 'video' ? 0 : sortedTrack[0].start;

      const startById = new Map<string, number>();
      sortedTrack.forEach((c) => {
        startById.set(c.id, Number(cursor.toFixed(3)));
        cursor += c.duration;
      });

      return {
        ...prev,
        clips: prev.clips.map((c) =>
          startById.has(c.id) ? { ...c, start: startById.get(c.id)! } : c
        ),
      };
    });
  }, [selectedClip, project.tracks, commitProject]);

  // Add recorded microphone voiceover directly to the audio track at playhead
  const handleAddRecordedAudio = useCallback(
    async (blob: Blob, targetLane?: number) => {
      const label = lang === 'ar' ? 'تعليق صوتي' : 'Voiceover';
      const asset = await createAudioAssetFromBlob(blob, `${label} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
      setUploadedAssets((prev) => [asset, ...prev]);
      handleAddMediaToTimeline(asset, targetLane);
    },
    [lang, handleAddMediaToTimeline]
  );

  // Add Text overlay preset at playhead
  const handleAddTextPreset = useCallback(
    (templateId: string) => {
      const tpl = TEXT_PRESET_TEMPLATES.find((t) => t.id === templateId);
      if (!tpl) return;
      const defaultContent = lang === 'ar' ? tpl.previewAr : tpl.previewEn;
      const newClip = createBaseClip({
        id: `text-${Date.now()}`,
        track: 'overlay',
        kind: 'text',
        name: defaultContent.slice(0, 22),
        start: Number(currentTime.toFixed(2)),
        duration: 3.5,
        mediaDuration: 30,
        x: 0.5,
        y: tpl.defaultY,
        text: {
          ...tpl.style,
          content: defaultContent,
        },
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
      setSelectedClipId(newClip.id);
    },
    [currentTime, lang, commitProject]
  );

  // Add Arabic / English / French Speech-to-Text Auto Captions sequence (synced to video timestamps or playhead)
  const handleAddCaptions = useCallback(
    (segments: CaptionSegment[], style: CaptionStyleId) => {
      if (segments.length === 0) return;
      let cursor = Number(currentTime.toFixed(2));
      const newClips: TimelineClip[] = segments.map((seg, idx) => {
        const start = seg.start !== undefined ? Number(Math.max(0, seg.start).toFixed(2)) : cursor;
        cursor = Number((start + seg.duration + 0.08).toFixed(2));
        const textStyle =
          style === 'reels'
            ? {
                fontFamily: 'Cairo' as const,
                fontSize: 54,
                fontWeight: 800 as const,
                color: '#fef08a',
                backgroundColor: '#0b0a0e',
                backgroundOpacity: 0.82,
                strokeColor: '#000000',
                strokeWidth: 4,
                align: 'center' as const,
                animation: 'pop' as const,
              }
            : style === 'redfox'
            ? {
                fontFamily: 'Cairo' as const,
                fontSize: 48,
                fontWeight: 800 as const,
                color: '#ffffff',
                backgroundColor: '#d92b3a',
                backgroundOpacity: 0.92,
                strokeColor: '#000000',
                strokeWidth: 0,
                align: 'center' as const,
                animation: 'slide-up' as const,
              }
            : {
                fontFamily: 'Tajawal' as const,
                fontSize: 42,
                fontWeight: 700 as const,
                color: '#ffffff',
                backgroundColor: '#000000',
                backgroundOpacity: 0.68,
                strokeColor: '#000000',
                strokeWidth: 0,
                align: 'center' as const,
                animation: 'fade' as const,
              };

        return createBaseClip({
          id: `cap-${Date.now()}-${idx}`,
          track: 'overlay',
          kind: 'text',
          name: seg.text.slice(0, 22),
          start,
          duration: seg.duration,
          mediaDuration: 30,
          x: 0.5,
          y: 0.82,
          text: {
            ...textStyle,
            content: seg.text,
          },
        });
      });

      commitProject((prev) => ({
        ...prev,
        tracks: {
          ...prev.tracks,
          overlay: { ...prev.tracks.overlay, hidden: false },
        },
        clips: [...prev.clips, ...newClips],
      }));
      if (newClips[0]) {
        setSelectedClipId(newClips[0].id);
        const visibleTime = Number(
          (newClips[0].start + Math.min(0.35, newClips[0].duration * 0.4)).toFixed(2)
        );
        currentTimeRef.current = visibleTime;
        setCurrentTime(visibleTime);
      }
    },
    [currentTime, commitProject]
  );

  // Add pure icon-only Sticker overlay centered at playhead (user resizes freely on canvas or slider)
  const handleAddSticker = useCallback(
    (type: StickerType) => {
      const preset = STICKER_PRESETS.find((s) => s.type === type);
      if (!preset) return;
      const clipName = lang === 'ar' ? preset.nameAr : preset.nameEn;
      const newClip = createBaseClip({
        id: `sticker-${Date.now()}`,
        track: 'overlay',
        kind: 'sticker',
        name: clipName,
        start: Number(currentTime.toFixed(2)),
        duration: 3.5,
        mediaDuration: 30,
        x: 0.5,
        y: 0.5,
        scale: 1,
        sticker: {
          stickerType: type,
          label: '',
          accentColor: preset.accentColor,
          animation: 'pop',
        },
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
      setSelectedClipId(newClip.id);
    },
    [currentTime, lang, commitProject]
  );

  // Split selected clip at exact playhead position (keeps red playhead dead-aligned to the cut)
  const handleSplitAtPlayhead = useCallback(() => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip || project.tracks[clip.track].locked) return;
    const splitTime = Number(currentTime.toFixed(3));
    if (splitTime <= clip.start + 0.15 || splitTime >= clip.start + clip.duration - 0.15) return;

    const firstDur = Number((splitTime - clip.start).toFixed(3));
    const secondDur = Number((clip.start + clip.duration - splitTime).toFixed(3));

    const firstHalf: TimelineClip = { ...clip, duration: firstDur };
    const secondHalf: TimelineClip = {
      ...clip,
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      start: splitTime,
      duration: secondDur,
      trimStart: Number((clip.trimStart + firstDur * clip.speed).toFixed(3)),
      transitionIn: 'none',
    };

    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.flatMap((c) => (c.id === clip.id ? [firstHalf, secondHalf] : [c])),
    }));
    setCurrentTime(splitTime);
    currentTimeRef.current = splitTime;
    setSelectedClipId(secondHalf.id);
  }, [selectedClipId, project.clips, project.tracks, currentTime, commitProject]);

  // Duplicate selected clip
  const handleDuplicateSelected = useCallback(() => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip) return;
    const clone: TimelineClip = {
      ...clip,
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      start: Number((clip.start + clip.duration).toFixed(2)),
      adjustments: { ...clip.adjustments },
      text: clip.text ? { ...clip.text } : undefined,
      sticker: clip.sticker ? { ...clip.sticker } : undefined,
    };
    commitProject((prev) => ({ ...prev, clips: [...prev.clips, clone] }));
    setSelectedClipId(clone.id);
  }, [selectedClipId, project.clips, commitProject]);

  // Delete selected clip
  const handleDeleteSelected = useCallback(() => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip || project.tracks[clip.track].locked) return;
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.filter((c) => c.id !== selectedClipId),
    }));
    setSelectedClipId(null);
  }, [selectedClipId, project.clips, project.tracks, commitProject]);

  // Update clip fields (live preview during slider drag, commit history on release)
  const handleUpdateClip = useCallback(
    (clipId: string, updater: (clip: TimelineClip) => TimelineClip, commit = false) => {
      const fn = (prev: EditorProject): EditorProject => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? updater(c) : c)),
      });
      if (commit) {
        commitProject(fn);
      } else {
        setProject(fn);
      }
    },
    [commitProject]
  );

  // Update clip timing & support vertical drag across unlimited V (V1, V2, V3...) and A (A1, A2, A3...) lanes
  const handleUpdateClipTiming = useCallback(
    (
      clipId: string,
      patch: { start?: number; duration?: number; trimStart?: number; track?: TrackType; laneIndex?: number },
      commit = false
    ) => {
      const fn = (prev: EditorProject): EditorProject => {
        const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
        let nextPipCount = counts.pip ?? 0;
        let nextAudioCount = counts.audio ?? 1;

        const nextClips: TimelineClip[] = prev.clips.map((c): TimelineClip => {
          if (c.id !== clipId) return c;
          const nextTrack = patch.track ?? c.track;
          const nextLane =
            nextTrack === 'video'
              ? 0
              : Math.max(0, Math.min(11, patch.laneIndex ?? c.laneIndex ?? 0));

          if (nextTrack === 'pip') {
            nextPipCount = Math.max(nextPipCount, nextLane + 1);
          } else if (nextTrack === 'audio') {
            nextAudioCount = Math.max(nextAudioCount, nextLane + 1);
          }

          if (patch.track && patch.track !== c.track) {
            if (patch.track === 'pip' && c.track === 'video') {
              return {
                ...c,
                ...patch,
                track: 'pip',
                laneIndex: nextLane,
                scale: c.scale === 1 ? 0.54 : c.scale,
                y: c.y === 0.5 ? 0.44 : c.y,
                borderRadius: c.borderRadius ? c.borderRadius : 22,
              };
            }
            if (patch.track === 'video' && c.track === 'pip') {
              return {
                ...c,
                ...patch,
                track: 'video',
                laneIndex: 0,
                scale: 1,
                x: 0.5,
                y: 0.5,
                borderRadius: 0,
              };
            }
          }
          return { ...c, ...patch, laneIndex: nextLane };
        });

        return {
          ...prev,
          clips: nextClips,
          trackCounts:
            nextPipCount !== counts.pip || nextAudioCount !== counts.audio
              ? { ...counts, pip: nextPipCount, audio: nextAudioCount }
              : counts,
        };
      };

      if (commit) {
        commitProject(fn);
      } else {
        setProject(fn);
      }
    },
    [commitProject]
  );

  // Filter / transition helpers from left sidebar (works on Video & PiP layers)
  const handleApplyFilter = useCallback(
    (filterId: string) => {
      const target =
        (selectedClip && (selectedClip.track === 'video' || selectedClip.track === 'pip')
          ? selectedClip
          : null) ||
        project.clips.find((c) => c.track === 'video' && currentTime >= c.start && currentTime < c.start + c.duration) ||
        project.clips.find((c) => c.track === 'video');
      if (!target) return;
      setSelectedClipId(target.id);
      handleUpdateClip(target.id, (c) => ({ ...c, filterId }), true);
    },
    [selectedClip, project.clips, currentTime, handleUpdateClip]
  );

  const handleApplyTransition = useCallback(
    (transitionIn: TransitionType) => {
      const target =
        (selectedClip && (selectedClip.track === 'video' || selectedClip.track === 'pip')
          ? selectedClip
          : null) ||
        project.clips.find((c) => c.track === 'video' && currentTime >= c.start && currentTime < c.start + c.duration) ||
        project.clips.find((c) => c.track === 'video');
      if (!target) return;
      setSelectedClipId(target.id);
      handleUpdateClip(target.id, (c) => ({ ...c, transitionIn }), true);
    },
    [selectedClip, project.clips, currentTime, handleUpdateClip]
  );

  const handleChangeTransitionDuration = useCallback(
    (duration: number) => {
      if (!selectedClip || (selectedClip.track !== 'video' && selectedClip.track !== 'pip')) return;
      handleUpdateClip(selectedClip.id, (c) => ({ ...c, transitionDuration: duration }), false);
    },
    [selectedClip, handleUpdateClip]
  );

  const handleToggleTrackFlag = useCallback(
    (track: TrackType, flag: 'muted' | 'hidden' | 'locked') => {
      commitProject((prev) => ({
        ...prev,
        tracks: {
          ...prev.tracks,
          [track]: {
            ...prev.tracks[track],
            [flag]: !prev.tracks[track][flag],
          },
        },
      }));
    },
    [commitProject]
  );

  const handleCreateBlank = useCallback(
    (aspectRatio?: AspectRatio) => {
      stopPlayback();
      const blank = createBlankProject(lang);
      if (aspectRatio) blank.aspectRatio = aspectRatio;
      setProject(blank);
      setHistoryPast([]);
      setHistoryFuture([]);
      setCurrentTime(0);
      setSelectedClipId(null);
      setAppView('editor');
    },
    [lang, stopPlayback]
  );

  const handleCreateProjectWithFiles = useCallback(
    async (files: FileList | null, aspectRatio: AspectRatio) => {
      if (!files || files.length === 0) return;
      stopPlayback();
      const createdAssets: MediaAsset[] = [];
      for (const file of Array.from(files)) {
        const asset = await createMediaAssetFromFile(file);
        if (asset) createdAssets.push(asset);
      }
      if (createdAssets.length === 0) return;

      setUploadedAssets((prev) => [...createdAssets, ...prev]);

      let videoCursor = 0;
      let audioCursor = 0;
      const newClips: TimelineClip[] = createdAssets.map((asset, idx) => {
        const isAudio = asset.kind === 'audio';
        const start = isAudio ? audioCursor : videoCursor;
        const dur = Number(Math.max(0.6, asset.duration).toFixed(2));
        if (isAudio) audioCursor += dur;
        else videoCursor += dur;

        return createBaseClip({
          id: `clip-${Date.now()}-${idx}`,
          track: isAudio ? 'audio' : 'video',
          kind: asset.kind,
          name: asset.name,
          assetId: asset.id,
          src: asset.src,
          thumbnail: asset.thumbnail,
          waveform: asset.waveform,
          start: Number(start.toFixed(2)),
          duration: dur,
          mediaDuration: asset.kind === 'image' ? 30 : asset.duration,
          motion: asset.kind === 'image' ? 'zoom-in' : 'none',
          transitionIn: !isAudio && idx > 0 ? 'crossfade' : 'none',
        });
      });

      const newProj: EditorProject = {
        ...createBlankProject(lang),
        name: createdAssets[0].name.replace(/\.[^/.]+$/, '').slice(0, 26) || (lang === 'ar' ? 'مشروع جديد' : 'New Edit'),
        aspectRatio,
        clips: newClips,
        updatedAt: Date.now(),
      };

      setProject(newProj);
      setHistoryPast([]);
      setHistoryFuture([]);
      setCurrentTime(0);
      setSelectedClipId(newClips[0]?.id || null);
      setAppView('editor');
    },
    [lang, stopPlayback]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (showExport || showProjects || showShortcuts) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(Math.max(0, currentTimeRef.current - 1 / project.fps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeek(Math.min(Math.max(totalDuration, 0.1), currentTimeRef.current + 1 / project.fps));
      } else if (e.key === '=' || e.key === '+') {
        setZoom((z) => Math.min(240, z + 16));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(16, z - 16));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showExport,
    showProjects,
    showShortcuts,
    handleTogglePlay,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleSplitAtPlayhead,
    handleDeleteSelected,
    handleSeek,
    project.fps,
    totalDuration,
  ]);

  return (
    <>
      {showSplash && (
        <SplashScreen lang={lang} onFinish={() => setShowSplash(false)} />
      )}

      {appView === 'home' ? (
        <HomeScreen
          lang={lang}
          projects={savedProjects}
          showDesktopSwitch={!isSmallViewport}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onSwitchToDesktop={() => {
            setLayoutMode('desktop');
            setAppView('editor');
          }}
          onCreateNewProject={(ar) => handleCreateBlank(ar)}
          onCreateProjectWithFiles={(files, ar) => void handleCreateProjectWithFiles(files, ar)}
          onOpenProject={(p) => {
            stopPlayback();
            setProject(normalizeProject(p));
            setHistoryPast([]);
            setHistoryFuture([]);
            setCurrentTime(0);
            setSelectedClipId(p.clips[0]?.id || null);
            setAppView('editor');
          }}
          onDeleteProject={(id) => {
            setSavedProjects((prev) => {
              const next = prev.filter((p) => p.id !== id);
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
              } catch {
                // ignore
              }
              if (id === project.id) {
                setProject(next[0] || createBlankProject(lang));
              }
              return next;
            });
          }}
          onRequestStoragePermission={requestPhoneMediaPermissions}
        />
      ) : useMobileUI ? (
        <MobileStudio
          project={project}
          lang={lang}
          currentTime={currentTime}
          totalDuration={totalDuration}
          isPlaying={isPlaying}
          isMuted={isMuted}
          selectedClip={selectedClip}
          selectedClipId={selectedClipId}
          uploadedAssets={uploadedAssets}
          mediaCache={mediaCacheRef.current}
          mediaVersion={mediaVersion}
          canUndo={historyPast.length > 0}
          canRedo={historyFuture.length > 0}
          zoom={zoom}
          snapEnabled={snapEnabled}
          showDesktopSwitch={!isSmallViewport}
          onGoHome={() => {
            stopPlayback();
            setAppView('home');
          }}
          onSwitchToDesktop={() => setLayoutMode('desktop')}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onOpenProjects={() => setShowProjects(true)}
          onOpenExport={() => {
            stopPlayback();
            setShowExport(true);
          }}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onToggleMute={handleToggleMute}
          onToggleSnap={() => setSnapEnabled((s) => !s)}
          onChangeZoom={setZoom}
          onAlignClips={handleAlignTrackClips}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSelectClip={setSelectedClipId}
          onSplitAtPlayhead={handleSplitAtPlayhead}
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={handleDeleteSelected}
          onImportFiles={(files, autoAdd, target, lane) => void handleImportFiles(files, autoAdd, target, lane)}
          onAddRecordedAudio={(blob, lane) => void handleAddRecordedAudio(blob, lane)}
          onAddMediaToTimeline={handleAddMediaToTimeline}
          onAddMediaAsPip={handleAddMediaAsPip}
          onAddTrackLane={handleAddTrackLane}
          onRemoveTrackLane={handleRemoveTrackLane}
          onAddTextPreset={handleAddTextPreset}
          onAddCaptions={handleAddCaptions}
          onAddSticker={handleAddSticker}
          onApplyFilter={handleApplyFilter}
          onApplyTransition={handleApplyTransition}
          onChangeTransitionDuration={handleChangeTransitionDuration}
          onChangeAspectRatio={(ar: AspectRatio) =>
            commitProject((prev) => ({ ...prev, aspectRatio: ar }))
          }
          onChangeFps={(fps) => commitProject((prev) => ({ ...prev, fps }))}
          onUpdateClip={handleUpdateClip}
          onUpdateClipTiming={handleUpdateClipTiming}
        />
      ) : (
        <div className="h-screen w-screen flex flex-col bg-[#0c0b0e] text-[#f3f4f6] overflow-hidden">
          <TopBar
            lang={lang}
            onGoHome={() => {
              stopPlayback();
              setAppView('home');
            }}
            onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
            onOpenProjects={() => setShowProjects(true)}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onSwitchToMobile={() => setLayoutMode('mobile')}
            onOpenExport={() => {
              stopPlayback();
              setShowExport(true);
            }}
          />

          {/* Main 3-column Studio Workspace */}
          <main className="flex-1 min-h-0 flex overflow-hidden">
            <LeftSidebar
              lang={lang}
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              uploadedAssets={uploadedAssets}
              projectClips={project.clips}
              selectedClip={selectedClip}
              currentTime={currentTime}
              onImportFiles={(files, autoAdd, target) => void handleImportFiles(files, autoAdd, target)}
              onAddRecordedAudio={(blob) => void handleAddRecordedAudio(blob)}
              onAddMediaToTimeline={handleAddMediaToTimeline}
              onAddMediaAsPip={handleAddMediaAsPip}
              onAddTextPreset={handleAddTextPreset}
              onAddCaptions={handleAddCaptions}
              onAddSticker={handleAddSticker}
              onApplyFilter={handleApplyFilter}
              onApplyTransition={handleApplyTransition}
              onChangeTransitionDuration={handleChangeTransitionDuration}
            />

            <PreviewPlayer
              project={project}
              lang={lang}
              currentTime={currentTime}
              totalDuration={totalDuration}
              isPlaying={isPlaying}
              isMuted={isMuted}
              snapEnabled={snapEnabled}
              selectedClipId={selectedClipId}
              mediaCache={mediaCacheRef.current}
              mediaVersion={mediaVersion}
              onTogglePlay={handleTogglePlay}
              onSeek={handleSeek}
              onToggleMute={handleToggleMute}
              onChangeAspectRatio={(ar: AspectRatio) =>
                commitProject((prev) => ({ ...prev, aspectRatio: ar }))
              }
              onChangeProjectName={(name) =>
                setProject((prev) => ({ ...prev, name }))
              }
              onSelectClip={setSelectedClipId}
              onUpdateClipPosition={(clipId, x, y, commit) =>
                handleUpdateClip(clipId, (c) => ({ ...c, x, y }), commit)
              }
              onUpdateClipScale={(clipId, scale, commit) =>
                handleUpdateClip(clipId, (c) => ({ ...c, scale }), commit)
              }
            />

            <InspectorPanel
              project={project}
              lang={lang}
              totalDuration={totalDuration}
              selectedClip={selectedClip}
              onUpdateClip={handleUpdateClip}
              onChangeAspectRatio={(ar: AspectRatio) =>
                commitProject((prev) => ({ ...prev, aspectRatio: ar }))
              }
              onChangeFps={(fps) => commitProject((prev) => ({ ...prev, fps }))}
            />
          </main>

          {/* Bottom Multi-Track Precision Timeline */}
          <Timeline
            project={project}
            lang={lang}
            currentTime={currentTime}
            totalDuration={totalDuration}
            selectedClipId={selectedClipId}
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            snapEnabled={snapEnabled}
            zoom={zoom}
            onSelectClip={setSelectedClipId}
            onSeek={handleSeek}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
            onToggleSnap={() => setSnapEnabled((s) => !s)}
            onAlignClips={handleAlignTrackClips}
            onAddTrackLane={handleAddTrackLane}
            onRemoveTrackLane={handleRemoveTrackLane}
            onChangeZoom={setZoom}
            onUpdateClipTiming={handleUpdateClipTiming}
            onToggleTrackFlag={handleToggleTrackFlag}
          />
        </div>
      )}

      {/* Modals */}
      <ExportModal
        open={showExport}
        project={project}
        lang={lang}
        totalDuration={totalDuration}
        mediaCache={mediaCacheRef.current}
        onClose={() => setShowExport(false)}
      />

      <ProjectsModal
        open={showProjects}
        lang={lang}
        currentProjectId={project.id}
        projects={savedProjects}
        onClose={() => setShowProjects(false)}
        onOpenProject={(p) => {
          stopPlayback();
          setProject(normalizeProject(p));
          setHistoryPast([]);
          setHistoryFuture([]);
          setCurrentTime(0);
          setSelectedClipId(p.clips[0]?.id || null);
        }}
        onCreateBlank={handleCreateBlank}
        onDeleteProject={(id) => {
          setSavedProjects((prev) => {
            const next = prev.filter((p) => p.id !== id);
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            } catch {
              // ignore
            }
            if (id === project.id) {
              setProject(next[0] || createBlankProject(lang));
            }
            return next;
          });
        }}
      />

      <ShortcutsModal
        open={showShortcuts}
        lang={lang}
        onClose={() => setShowShortcuts(false)}
      />
    </>
  );
}

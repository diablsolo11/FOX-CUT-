import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, Film, HardDrive, ShieldAlert, Sparkles, Sun, Type } from 'lucide-react';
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
import { AppUpdaterModal } from './components/AppUpdaterModal';
import {
  createBaseClip,
  createBlankProject,
  STARTER_VISUAL_ASSETS,
  STICKER_PRESETS,
  TEXT_PRESET_TEMPLATES,
  VIDEO_EFFECT_PRESETS,
} from './data/presets';
import { CaptionSegment, CaptionStyleId } from './components/AutoCaptionsPanel';
import { ensureOfflineArabicFontsLoaded } from './engine/arabicFonts';
import { audioEngine } from './engine/audioSynth';
import { MediaCache, pruneRendererCaches, renderFrameToCanvas } from './engine/canvasRenderer';
import {
  BackgroundDownloadState,
  enforceNonOverlappingSegments,
  formatBytesMB,
  getBackgroundDownloadState,
  subscribeBackgroundDownload,
} from './engine/localTranscriber';
import {
  hydrateProjectMedia,
  loadVaultMediaAssets,
  pruneOrphanedVaultMedia,
} from './engine/mediaStorage';
import {
  createAudioAssetFromBlob,
  createMediaAssetFromFile,
  extractWaveformFromBuffer,
  getCanvasDimensions,
  getClipFadeGain,
  getProjectDuration,
} from './engine/mediaUtils';
import {
  exitNativeApp,
  registerBackNavigationListener,
  requestPhoneMediaPermissions,
  setScreenKeepAwake,
  triggerHaptic,
} from './engine/nativeBridge';
import { t } from './i18n/translations';
import {
  AspectRatio,
  CanvasBgMode,
  DrawStroke,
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

function buildSpeechCadenceWavBlob(
  text: string,
  tone: 'neutral' | 'deep' | 'bright' = 'neutral'
): Blob {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const durationSec = Math.max(1.6, Math.min(24, words.length * 0.36 + 0.4));
  const sampleRate = 22050;
  const numSamples = Math.floor(durationSec * sampleRate);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const basePitch = tone === 'deep' ? 98 : tone === 'bright' ? 196 : 138;
  const brightHarm = tone === 'bright' ? 0.24 : tone === 'deep' ? 0.08 : 0.14;

  let phase = 0;
  for (let i = 0; i < numSamples; i++) {
    const tSec = i / sampleRate;
    const wordIdx = Math.min(words.length - 1, Math.floor((tSec / durationSec) * Math.max(1, words.length)));
    const charSeed = words[wordIdx]?.charCodeAt(0) || 140;
    const f0 = basePitch + (charSeed % 48);
    const localPhase = ((tSec * words.length) / durationSec) % 1;
    const env = Math.sin(Math.min(1, localPhase / 0.85) * Math.PI) * (localPhase < 0.85 ? 1 : 0.08);
    phase += (2 * Math.PI * f0) / sampleRate;
    const wave =
      0.55 * Math.sin(phase) +
      0.28 * Math.sin(phase * 2.02) +
      brightHarm * Math.sin(phase * 3.01);
    const sample = Math.max(-1, Math.min(1, wave * env * 0.48));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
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
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState<boolean>(() => {
    try {
      return localStorage.getItem('foxcut_seen_whats_new_v2_6') !== '1';
    } catch {
      return true;
    }
  });
  const [bgDownload, setBgDownload] = useState<BackgroundDownloadState>(() =>
    getBackgroundDownloadState()
  );
  const mobileCloseSheetRef = useRef<(() => boolean) | null>(null);
  const homeCloseGalleryRef = useRef<(() => boolean) | null>(null);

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

  // Keep phone screen awake continuously while using/editing in FoxCut until user explicitly exits!
  useEffect(() => {
    void setScreenKeepAwake(true);
    const reacquireOnGesture = () => {
      void setScreenKeepAwake(true);
    };
    window.addEventListener('pointerdown', reacquireOnGesture, { once: true });
    const unsubDownload = subscribeBackgroundDownload((st) => setBgDownload(st));

    return () => {
      window.removeEventListener('pointerdown', reacquireOnGesture);
      unsubDownload();
    };
  }, []);

  // On app launch: pre-request Android gallery/media permission cleanly and restore all persisted offline media blobs from IndexedDB
  useEffect(() => {
    let mounted = true;
    void requestPhoneMediaPermissions();
    void ensureOfflineArabicFontsLoaded().then(() => {
      if (mounted) {
        setMediaVersion((v) => v + 1);
      }
    });

    void (async () => {
      const vaultAssets = await loadVaultMediaAssets();
      if (mounted && vaultAssets.length > 0) {
        setUploadedAssets((prev) => {
          const existing = new Set(prev.map((a) => a.mediaStorageId || a.id));
          const fresh = vaultAssets.filter((a) => !existing.has(a.mediaStorageId || a.id));
          return [...prev, ...fresh];
        });
      }

      const rawSaved = loadSavedProjects();
      if (rawSaved.length > 0) {
        const hydratedList = await Promise.all(rawSaved.map((p) => hydrateProjectMedia(p)));
        if (mounted) {
          setSavedProjects(hydratedList);
          setProject((curr) => {
            const match = hydratedList.find((p) => p.id === curr.id);
            return match ? normalizeProject(match) : curr;
          });
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Debounced autosave to localStorage so slider drags, pinches & scrubs never stall the main thread
  const pendingPersistRef = useRef<EditorProject | null>(null);
  const persistTimerRef = useRef<number | null>(null);

  const flushProjectToStorage = useCallback((targetProj: EditorProject) => {
    setSavedProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === targetProj.id);
      const updatedProject = { ...targetProj, updatedAt: Date.now() };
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
  }, []);

  useEffect(() => {
    if (appView !== 'editor' && project.clips.length === 0) return;
    pendingPersistRef.current = project;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      if (pendingPersistRef.current) {
        const toSave = pendingPersistRef.current;
        pendingPersistRef.current = null;
        flushProjectToStorage(toSave);
      }
    }, 750);
  }, [project, appView, flushProjectToStorage]);

  useEffect(() => {
    const flushNow = () => {
      if (pendingPersistRef.current) {
        const toSave = pendingPersistRef.current;
        pendingPersistRef.current = null;
        if (persistTimerRef.current !== null) {
          window.clearTimeout(persistTimerRef.current);
          persistTimerRef.current = null;
        }
        flushProjectToStorage(toSave);
      }
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisChange);
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
    };
  }, [flushProjectToStorage]);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const videoPlayPendingRef = useRef<WeakSet<HTMLVideoElement>>(new WeakSet());
  const videoLastSeekMsRef = useRef<WeakMap<HTMLVideoElement, number>>(new WeakMap());

  // Preload images and videos referenced by starter assets and active project clips
  useEffect(() => {
    const cache = mediaCacheRef.current;
    const neededImages = new Set<string>();
    const neededVideos = new Set<string>();

    STARTER_VISUAL_ASSETS.forEach((a) => neededImages.add(a.src));
    const activeClipIds = new Set<string>();
    project.clips.forEach((clip) => {
      activeClipIds.add(clip.id);
      if (clip.kind === 'sticker' && clip.sticker?.customImageSrc) {
        neededImages.add(clip.sticker.customImageSrc);
      }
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
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      video.disableRemotePlayback = true;
      video.crossOrigin = 'anonymous';
      video.onloadeddata = () => setMediaVersion((v) => v + 1);
      video.onseeked = () => {
        // Only trigger React redraw when paused/scrubbing (rAF loop already renders every frame during playback)
        if (!isPlayingRef.current) {
          setMediaVersion((v) => v + 1);
        }
      };
      cache.videos.set(src, video);
    });

    // Promptly release unused video decoders, image bitmaps, and offscreen GPU caches on low/mid-tier devices
    cache.videos.forEach((video, src) => {
      if (!neededVideos.has(src)) {
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore cleanup errors
        }
        cache.videos.delete(src);
      }
    });
    cache.images.forEach((_img, src) => {
      if (!neededImages.has(src)) {
        cache.images.delete(src);
      }
    });
    pruneRendererCaches(activeClipIds, neededImages);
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

  // Smooth zero-stutter HTMLVideoElement synchronization (prevents Android MediaCodec seek storms)
  const syncVideosToTime = useCallback(
    (time: number, playing: boolean) => {
      const cache = mediaCacheRef.current;
      const activeSrcs = new Set<string>();
      const nowMs = performance.now();
      const videoClips = project.clips.filter((c) => c.kind === 'video' && c.src);

      videoClips.forEach((clip) => {
        const video = cache.videos.get(clip.src || '');
        if (!video) return;

        const isActive = time >= clip.start && time < clip.start + clip.duration;
        if (isActive) {
          activeSrcs.add(clip.src || '');
          const maxRawDur =
            Number.isFinite(video.duration) && video.duration > 0
              ? video.duration
              : (clip.trimStart || 0) + clip.duration * clip.speed + 0.1;
          const elapsedMedia = (time - clip.start) * clip.speed;
          const localTime = clip.reversed
            ? Math.max(
                clip.trimStart || 0,
                Math.min(maxRawDur - 0.03, (clip.trimStart || 0) + clip.duration * clip.speed) - elapsedMedia
              )
            : (clip.trimStart || 0) + elapsedMedia;
          const bounded = Math.max(0, Math.min(maxRawDur - 0.02, localTime));
          const effectiveMuted = isMuted || clip.muted || Boolean(project.tracks[clip.track]?.muted);
          const routed =
            (playing || audioEngine.hasActiveAudioFx(clip.audioFx)) &&
            audioEngine.syncVideoAudioFx(video, clip, effectiveMuted, undefined, time);
          if (!routed) {
            video.muted = effectiveMuted;
            video.volume = Math.max(0, Math.min(1, getClipFadeGain(clip, time, effectiveMuted)));
          }
          const targetRate = Math.max(0.25, Math.min(4, clip.speed));
          if (Math.abs(video.playbackRate - targetRate) > 0.01) {
            video.playbackRate = targetRate;
          }

          if (playing && !clip.reversed) {
            const playPending = videoPlayPendingRef.current.has(video);
            if (video.paused && !playPending) {
              if (!video.seeking && Math.abs(video.currentTime - bounded) > 0.12) {
                video.currentTime = bounded;
                videoLastSeekMsRef.current.set(video, nowMs);
              }
              videoPlayPendingRef.current.add(video);
              void video
                .play()
                .catch(() => {})
                .finally(() => {
                  videoPlayPendingRef.current.delete(video);
                });
            } else if (!video.paused && !video.seeking) {
              // Gentle drift guard with 600ms cooldown so Android hardware decoder never flushes mid-playback
              const lastSeek = videoLastSeekMsRef.current.get(video) || 0;
              if (Math.abs(video.currentTime - bounded) > 0.55 && nowMs - lastSeek > 600) {
                video.currentTime = bounded;
                videoLastSeekMsRef.current.set(video, nowMs);
              }
            }
          } else if (playing && clip.reversed) {
            if (!video.paused) video.pause();
            const lastSeek = videoLastSeekMsRef.current.get(video) || 0;
            if (!video.seeking && Math.abs(video.currentTime - bounded) > 0.05 && nowMs - lastSeek > 85) {
              const maybeFastSeek = (video as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek;
              if (typeof maybeFastSeek === 'function') {
                maybeFastSeek.call(video, bounded);
              } else {
                video.currentTime = bounded;
              }
              videoLastSeekMsRef.current.set(video, nowMs);
            }
          } else {
            if (!video.paused) video.pause();
            if (!video.seeking && Math.abs(video.currentTime - bounded) > 0.05) {
              video.currentTime = bounded;
            }
          }
        }
      });

      // Pre-cue upcoming video clip 0.45s before cut point (different src) so scene transitions have zero black flash
      if (playing) {
        videoClips.forEach((clip) => {
          if (!clip.src || activeSrcs.has(clip.src)) return;
          const timeUntilStart = clip.start - time;
          if (timeUntilStart > 0 && timeUntilStart <= 0.45) {
            const video = cache.videos.get(clip.src);
            if (video && video.paused && !video.seeking && video.readyState >= 1) {
              const targetStart = Math.max(0, clip.trimStart || 0);
              if (Math.abs(video.currentTime - targetStart) > 0.1) {
                video.currentTime = targetStart;
              }
            }
          }
        });
      }

      cache.videos.forEach((video, src) => {
        if (!activeSrcs.has(src) && !video.paused) {
          video.pause();
        }
      });
    },
    [project.clips, project.tracks, isMuted]
  );

  // Main real-time playback loop with 60fps direct subscriber channel (avoids 60fps full-React re-renders)
  const playbackRef = useRef<{ startWall: number; startTimeline: number } | null>(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const playbackListenersRef = useRef<Set<(t: number) => void>>(new Set());

  const subscribePlaybackTime = useCallback((cb: (t: number) => void) => {
    playbackListenersRef.current.add(cb);
    return () => {
      playbackListenersRef.current.delete(cb);
    };
  }, []);

  const notifyPlaybackListeners = useCallback((time: number) => {
    playbackListenersRef.current.forEach((cb) => cb(time));
  }, []);

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    playbackRef.current = null;
    audioEngine.stopTimelineAudio();
    mediaCacheRef.current.videos.forEach((v) => {
      if (!v.paused) v.pause();
    });
    setCurrentTime(currentTimeRef.current);
    notifyPlaybackListeners(currentTimeRef.current);
  }, [notifyPlaybackListeners]);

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
    notifyPlaybackListeners(startFrom);
    playbackRef.current = { startWall: performance.now(), startTimeline: startFrom };
    audioEngine.stopPreview();
    audioEngine.setMuted(isMuted);
    void audioEngine.startTimelineAudio(project.clips, project.tracks, startFrom);
    syncVideosToTime(startFrom, true);
    setIsPlaying(true);
  }, [isPlaying, totalDuration, stopPlayback, notifyPlaybackListeners, isMuted, project.clips, project.tracks, syncVideosToTime]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastReactSyncMs = performance.now();

    const tick = (now: number) => {
      const pb = playbackRef.current;
      if (!pb) return;
      const elapsed = (now - pb.startWall) / 1000;
      const nextTime = pb.startTimeline + elapsed;

      if (nextTime >= totalDuration) {
        currentTimeRef.current = totalDuration;
        notifyPlaybackListeners(totalDuration);
        setCurrentTime(totalDuration);
        stopPlayback();
        return;
      }

      currentTimeRef.current = nextTime;
      notifyPlaybackListeners(nextTime);
      syncVideosToTime(nextTime, true);

      // Throttle full React tree currentTime state updates during playback (~10Hz) while canvas & playhead run at 60fps!
      if (now - lastReactSyncMs >= 105) {
        lastReactSyncMs = now;
        setCurrentTime(nextTime);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, stopPlayback, notifyPlaybackListeners, syncVideosToTime]);

  const handleSeek = useCallback(
    (time: number) => {
      const clamped = Math.max(0, time);
      currentTimeRef.current = clamped;
      notifyPlaybackListeners(clamped);
      setCurrentTime(clamped);
      if (isPlaying) {
        playbackRef.current = { startWall: performance.now(), startTimeline: clamped };
        void audioEngine.startTimelineAudio(project.clips, project.tracks, clamped);
        syncVideosToTime(clamped, true);
      } else {
        syncVideosToTime(clamped, false);
      }
    },
    [isPlaying, project.clips, project.tracks, syncVideosToTime, notifyPlaybackListeners]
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
        mediaStorageId: asset.mediaStorageId || (asset.isBuiltIn ? undefined : asset.id),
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
        mediaStorageId: asset.mediaStorageId || (asset.isBuiltIn ? undefined : asset.id),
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
    (templateId: string, customContent?: string) => {
      const tpl = TEXT_PRESET_TEMPLATES.find((t) => t.id === templateId);
      if (!tpl) return;
      const defaultContent = customContent || (lang === 'ar' ? tpl.previewAr : tpl.previewEn);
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

  // Add AI Auto-Captions & Translated Subtitles (strictly non-overlapping, RTL/LTR aware, full textOverlayExporter parity)
  const handleAddCaptions = useCallback(
    (segments: CaptionSegment[], style: CaptionStyleId) => {
      if (segments.length === 0) return;

      let cursor = Number(currentTime.toFixed(2));
      const timedRaw = segments.map((seg) => {
        const start = seg.start !== undefined ? Number(Math.max(0, seg.start).toFixed(2)) : cursor;
        const duration = Number(Math.max(0.18, seg.duration).toFixed(2));
        cursor = Number((start + duration + 0.02).toFixed(2));
        return { text: seg.text, start, duration, direction: seg.direction };
      });
      const cleanSegments = enforceNonOverlappingSegments(timedRaw, 0.18, 0.02);
      if (cleanSegments.length === 0) return;

      // Preserve per-segment direction hint if present, else auto-detect Arabic vs Latin script
      const dirByStart = new Map<number, 'rtl' | 'ltr'>();
      for (const item of timedRaw) {
        if (item.direction === 'rtl' || item.direction === 'ltr') {
          dirByStart.set(item.start, item.direction);
        }
      }

      const resolvePresetStyle = (isRtl: boolean) => {
        const arabicFont = isRtl ? ('Cairo' as const) : ('Montserrat' as const);
        const softFont = isRtl ? ('Tajawal' as const) : ('Poppins' as const);

        if (style === 'reels') {
          return {
            fontFamily: arabicFont,
            fontSize: 54,
            fontWeight: 800 as const,
            color: '#fef08a',
            backgroundColor: '#0b0a0e',
            backgroundOpacity: 0.82,
            backgroundStyle: 'pill' as const,
            strokeColor: '#000000',
            strokeWidth: 4,
            shadowColor: 'rgba(0,0,0,0.75)',
            shadowBlur: 10,
            shadowOffsetY: 3,
            align: 'center' as const,
            animation: 'pop' as const,
            presetId: 'reels',
          };
        }
        if (style === 'outline-bold') {
          return {
            fontFamily: arabicFont,
            fontSize: 56,
            fontWeight: 800 as const,
            color: '#ffffff',
            backgroundColor: '#000000',
            backgroundOpacity: 0,
            backgroundStyle: 'none' as const,
            strokeColor: '#000000',
            strokeWidth: 6,
            shadowColor: 'rgba(0,0,0,0.85)',
            shadowBlur: 10,
            shadowOffsetY: 4,
            align: 'center' as const,
            animation: 'pop' as const,
            presetId: 'outline-bold',
          };
        }
        if (style === 'pill-dark' || style === 'cinema') {
          return {
            fontFamily: softFont,
            fontSize: 44,
            fontWeight: 700 as const,
            color: '#ffffff',
            backgroundColor: '#090b10',
            backgroundOpacity: 0.78,
            backgroundStyle: 'pill' as const,
            strokeColor: '#000000',
            strokeWidth: 0,
            shadowColor: 'rgba(0,0,0,0.45)',
            shadowBlur: 10,
            shadowOffsetY: 3,
            align: 'center' as const,
            animation: 'fade' as const,
            presetId: 'pill-dark',
          };
        }
        if (style === 'redfox' || style === 'redfox-pill') {
          return {
            fontFamily: arabicFont,
            fontSize: 48,
            fontWeight: 800 as const,
            color: '#ffffff',
            backgroundColor: '#d92b3a',
            backgroundOpacity: 0.92,
            backgroundStyle: 'pill' as const,
            strokeColor: '#000000',
            strokeWidth: 0,
            shadowColor: 'rgba(217,43,58,0.45)',
            shadowBlur: 14,
            shadowOffsetY: 4,
            align: 'center' as const,
            animation: 'slide-up' as const,
            presetId: 'redfox-pill',
          };
        }
        if (style === 'gold-shadow') {
          return {
            fontFamily: isRtl ? ('Amiri' as const) : ('Playfair Display' as const),
            fontSize: 50,
            fontWeight: 700 as const,
            color: '#fbbf24',
            backgroundColor: '#120d04',
            backgroundOpacity: 0.45,
            backgroundStyle: 'pill' as const,
            strokeColor: '#1f1305',
            strokeWidth: 2,
            shadowColor: 'rgba(0,0,0,0.85)',
            shadowBlur: 14,
            shadowOffsetY: 4,
            align: 'center' as const,
            animation: 'fade' as const,
            presetId: 'gold-shadow',
          };
        }
        if (style === 'glass-rtl') {
          return {
            fontFamily: isRtl ? ('Almarai' as const) : ('Poppins' as const),
            fontSize: 44,
            fontWeight: 700 as const,
            color: '#ffffff',
            backgroundColor: '#1f2937',
            backgroundOpacity: 0.56,
            backgroundStyle: 'pill' as const,
            strokeColor: '#000000',
            strokeWidth: 1,
            shadowColor: 'rgba(0,0,0,0.5)',
            shadowBlur: 10,
            shadowOffsetY: 3,
            align: 'center' as const,
            animation: 'fade' as const,
            presetId: 'glass-rtl',
          };
        }
        // shadow-clean
        return {
          fontFamily: isRtl ? ('Almarai' as const) : ('Montserrat' as const),
          fontSize: 48,
          fontWeight: 800 as const,
          color: '#ffffff',
          backgroundColor: '#000000',
          backgroundOpacity: 0,
          backgroundStyle: 'none' as const,
          strokeColor: '#000000',
          strokeWidth: 0,
          shadowColor: 'rgba(0,0,0,0.9)',
          shadowBlur: 18,
          shadowOffsetY: 6,
          align: 'center' as const,
          animation: 'fade' as const,
          presetId: 'shadow-clean',
        };
      };

      const stamp = Date.now();
      const newClips: TimelineClip[] = cleanSegments.map((seg, idx) => {
        const hasArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(seg.text);
        const dir: 'rtl' | 'ltr' = dirByStart.get(seg.start) || (hasArabic ? 'rtl' : 'ltr');
        const textStyle = resolvePresetStyle(dir === 'rtl');
        return createBaseClip({
          id: `cap-${stamp}-${idx}`,
          track: 'overlay',
          kind: 'text',
          name: seg.text.slice(0, 22),
          start: seg.start,
          duration: seg.duration,
          mediaDuration: 30,
          x: 0.5,
          y: 0.82,
          text: {
            ...textStyle,
            direction: dir,
            content: seg.text,
          },
        });
      });

      const spanStart = cleanSegments[0].start - 0.15;
      const lastSeg = cleanSegments[cleanSegments.length - 1];
      const spanEnd = lastSeg.start + lastSeg.duration + 0.15;

      commitProject((prev) => {
        // Remove previous auto-captions inside the same time range so captions NEVER stack on top of each other
        const keptClips = prev.clips.filter((c) => {
          if (c.kind === 'text' && c.id.startsWith('cap-')) {
            const cEnd = c.start + c.duration;
            const overlapsSpan = c.start < spanEnd && cEnd > spanStart;
            return !overlapsSpan;
          }
          return true;
        });

        return {
          ...prev,
          tracks: {
            ...prev.tracks,
            overlay: { ...prev.tracks.overlay, hidden: false },
          },
          clips: [...keptClips, ...newClips],
        };
      });

      if (newClips[0]) {
        setSelectedClipId(newClips[0].id);
        const visibleTime = Number(
          (newClips[0].start + Math.min(0.08, newClips[0].duration * 0.25)).toFixed(2)
        );
        currentTimeRef.current = visibleTime;
        setCurrentTime(visibleTime);
      }
    },
    [currentTime, commitProject]
  );

  // Add pure icon-only or emoji Sticker overlay centered at playhead (user resizes/rotates freely on canvas)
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
          emoji: preset.emoji,
        },
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
      setSelectedClipId(newClip.id);
      triggerHaptic('light');
    },
    [currentTime, lang, commitProject]
  );

  // Import custom transparent PNG/WebP sticker from device gallery (persisted in IndexedDB vault)
  const handleImportCustomSticker = useCallback(
    async (file: File) => {
      try {
        const asset = await createMediaAssetFromFile(file);
        if (!asset || asset.kind !== 'image') return;
        const storageId = asset.mediaStorageId || asset.id;
        const cleanName = asset.name.replace(/\.[^/.]+$/, '').slice(0, 22) || t(lang, 'customPngSticker');

        // Pre-warm image directly in mediaCache for instant first-frame visibility
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => setMediaVersion((v) => v + 1);
        img.src = asset.src;
        mediaCacheRef.current.images.set(asset.src, img);

        const newClip = createBaseClip({
          id: `sticker-png-${Date.now()}`,
          track: 'overlay',
          kind: 'sticker',
          name: cleanName,
          assetId: asset.id,
          mediaStorageId: storageId,
          src: asset.src,
          thumbnail: asset.src,
          start: Number(currentTime.toFixed(2)),
          duration: 3.5,
          mediaDuration: 30,
          x: 0.5,
          y: 0.5,
          scale: 1.05,
          sticker: {
            stickerType: 'custom-png',
            label: '',
            accentColor: '#ffffff',
            animation: 'pop',
            customImageSrc: asset.src,
            mediaStorageId: storageId,
          },
        });
        commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
        setSelectedClipId(newClip.id);
        triggerHaptic('medium');
      } catch {
        // ignore malformed file
      }
    },
    [currentTime, lang, commitProject]
  );

  // Add a draggable/resizable lightweight Effect span to the timeline at playhead
  const handleAddTimelineEffect = useCallback(
    (effectId: string, intensity = 75) => {
      if (!effectId || effectId === 'none') return;
      const preset = VIDEO_EFFECT_PRESETS.find((e) => e.id === effectId);
      const label = preset ? (lang === 'ar' ? preset.nameAr : preset.nameEn) : effectId;
      const remaining = Math.max(1.2, totalDuration - currentTime);
      const spanDur = Number(Math.min(3.5, remaining > 0.5 ? remaining : 3.0).toFixed(2));
      const newClip = createBaseClip({
        id: `fx-${Date.now()}`,
        track: 'overlay',
        kind: 'effect',
        name: label,
        start: Number(currentTime.toFixed(2)),
        duration: spanDur,
        mediaDuration: 60,
        effectId,
        effectIntensity: Math.max(0, Math.min(100, Math.round(intensity))),
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
      setSelectedClipId(newClip.id);
      triggerHaptic('light');
    },
    [currentTime, totalDuration, lang, commitProject]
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
    triggerHaptic('medium');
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
      let updatedForAudioSync: EditorProject | null = null;
      let updatedIsAudio = false;
      const fn = (prev: EditorProject): EditorProject => {
        const nextClips = prev.clips.map((c) => {
          if (c.id !== clipId) return c;
          const next = updater(c);
          if (next.track === 'audio') updatedIsAudio = true;
          return next;
        });
        const resolved = { ...prev, clips: nextClips };
        updatedForAudioSync = resolved;
        return resolved;
      };
      if (commit) {
        commitProject(fn);
        if (isPlayingRef.current) {
          window.setTimeout(() => {
            if (updatedForAudioSync && updatedIsAudio && isPlayingRef.current) {
              void audioEngine.startTimelineAudio(
                updatedForAudioSync.clips,
                updatedForAudioSync.tracks,
                currentTimeRef.current
              );
            }
          }, 0);
        }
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
      triggerHaptic('light');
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
      triggerHaptic('light');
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

  const handleApplyTransitionToAll = useCallback(
    (transitionIn: TransitionType, duration = 0.5) => {
      const clampedDur = Number(Math.max(0.2, Math.min(1.5, duration)).toFixed(2));
      commitProject((prev) => {
        const videoIdsSorted = prev.clips
          .filter((c) => c.track === 'video')
          .sort((a, b) => a.start - b.start)
          .map((c) => c.id);
        const cutClipIds = new Set(videoIdsSorted.slice(1));
        return {
          ...prev,
          clips: prev.clips.map((c) =>
            cutClipIds.has(c.id)
              ? { ...c, transitionIn, transitionDuration: clampedDur }
              : c
          ),
        };
      });
      triggerHaptic('medium');
    },
    [commitProject]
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

  // Replace selected clip media while keeping placement, filters, and effects
  const handleReplaceClipWithAsset = useCallback(
    (asset: MediaAsset) => {
      if (asset.kind === 'audio') return;
      const target =
        (selectedClip && (selectedClip.track === 'video' || selectedClip.track === 'pip')
          ? selectedClip
          : null) ||
        project.clips.find(
          (c) => c.track === 'video' && currentTime >= c.start && currentTime < c.start + c.duration
        ) ||
        project.clips.find((c) => c.track === 'video');
      if (!target) return;

      handleUpdateClip(
        target.id,
        (c) => ({
          ...c,
          kind: asset.kind,
          name: asset.name,
          assetId: asset.id,
          mediaStorageId: asset.mediaStorageId || (asset.isBuiltIn ? undefined : asset.id),
          src: asset.src,
          thumbnail: asset.thumbnail,
          trimStart: 0,
          mediaDuration: asset.kind === 'image' ? 30 : asset.duration,
          duration:
            asset.kind === 'video'
              ? Number(Math.max(0.6, Math.min(c.duration, asset.duration)).toFixed(2))
              : c.duration,
        }),
        true
      );
      setSelectedClipId(target.id);
    },
    [selectedClip, project.clips, currentTime, handleUpdateClip]
  );

  const handleReplaceClipWithFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const asset = await createMediaAssetFromFile(files[0]);
      if (!asset || asset.kind === 'audio') return;
      setUploadedAssets((prev) => [asset, ...prev]);
      handleReplaceClipWithAsset(asset);
    },
    [handleReplaceClipWithAsset]
  );

  // Switch selected clip between Main Video (V1) and Overlay PiP (V2)
  const handleToggleSelectedOverlay = useCallback((): 'video' | 'pip' | null => {
    if (!selectedClip || (selectedClip.track !== 'video' && selectedClip.track !== 'pip')) {
      return null;
    }
    const nextTrack: 'video' | 'pip' = selectedClip.track === 'video' ? 'pip' : 'video';
    handleUpdateClipTiming(
      selectedClip.id,
      {
        track: nextTrack,
        laneIndex: 0,
      },
      true
    );
    return nextTrack;
  }, [selectedClip, handleUpdateClipTiming]);

  // Extract audio from active video clip onto its own Audio track, mute source clip, and decode true waveform
  const handleExtractAudioFromActive = useCallback((): boolean => {
    const target =
      (selectedClip && selectedClip.kind === 'video' ? selectedClip : null) ||
      project.clips.find(
        (c) => c.kind === 'video' && currentTime >= c.start && currentTime < c.start + c.duration
      ) ||
      project.clips.find((c) => c.kind === 'video');
    if (!target || !target.src) return false;

    const overlaps = (lIdx: number) =>
      project.clips.some(
        (c) =>
          c.track === 'audio' &&
          (c.laneIndex ?? 0) === lIdx &&
          target.start < c.start + c.duration - 0.05 &&
          target.start + target.duration > c.start + 0.05
      );
    let freeLane = 0;
    while (freeLane < 11 && overlaps(freeLane)) freeLane += 1;

    const audioId = `ext-aud-${Date.now()}`;
    const placeholderWave = Array.from({ length: 48 }, (_, i) => 0.25 + ((i * 23) % 65) / 100);
    const audioClip = createBaseClip({
      id: audioId,
      track: 'audio',
      laneIndex: freeLane,
      kind: 'audio',
      name: `${target.name} (${lang === 'ar' ? 'صوت' : 'Audio'})`,
      assetId: target.assetId,
      mediaStorageId: target.mediaStorageId,
      src: target.src,
      waveform: placeholderWave,
      start: target.start,
      duration: target.duration,
      trimStart: target.trimStart,
      mediaDuration: target.mediaDuration,
      speed: target.speed,
      volume: target.volume,
      audioFx: target.audioFx ? { ...target.audioFx } : undefined,
    });

    commitProject((prev) => {
      const counts = prev.trackCounts || { pip: 0, audio: 1, overlay: 1 };
      return {
        ...prev,
        clips: [
          ...prev.clips.map((c) => (c.id === target.id ? { ...c, muted: true } : c)),
          audioClip,
        ],
        trackCounts: {
          ...counts,
          audio: Math.max(counts.audio ?? 1, freeLane + 1),
        },
      };
    });
    setSelectedClipId(audioClip.id);

    // Asynchronously decode true AudioBuffer waveform for extracted track
    void audioEngine.getBufferForClip({ src: target.src }).then((buf) => {
      if (!buf) return;
      const realWave = extractWaveformFromBuffer(buf, 64);
      setProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === audioId ? { ...c, waveform: realWave } : c)),
      }));
    });
    return true;
  }, [selectedClip, project.clips, currentTime, lang, commitProject]);

  // Capture current video/image frame as a 3s Freeze Frame image clip at playhead
  const handleFreezeFrameAtPlayhead = useCallback((): boolean => {
    const target =
      (selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image')
        ? selectedClip
        : null) ||
      project.clips.find(
        (c) =>
          (c.track === 'video' || c.track === 'pip') &&
          currentTime >= c.start &&
          currentTime < c.start + c.duration
      );
    if (!target || !target.src) return false;

    const el =
      target.kind === 'video'
        ? mediaCacheRef.current.videos.get(target.src)
        : mediaCacheRef.current.images.get(target.src);
    if (!el) return false;

    const srcW = el instanceof HTMLVideoElement ? el.videoWidth || 1280 : el.naturalWidth || 1280;
    const srcH = el instanceof HTMLVideoElement ? el.videoHeight || 720 : el.naturalHeight || 720;
    const snap = document.createElement('canvas');
    snap.width = Math.min(1280, srcW);
    snap.height = Math.max(2, Math.round((snap.width * srcH) / Math.max(1, srcW)));
    const sCtx = snap.getContext('2d');
    if (!sCtx) return false;
    sCtx.drawImage(el, 0, 0, snap.width, snap.height);
    const dataUrl = snap.toDataURL('image/png');

    const freezeDur = 3.0;
    const insertStart = Number(currentTime.toFixed(2));
    const freezeClip = createBaseClip({
      id: `freeze-${Date.now()}`,
      track: target.track,
      laneIndex: target.laneIndex ?? 0,
      kind: 'image',
      name: lang === 'ar' ? 'إطار مجمّد' : 'Freeze',
      src: dataUrl,
      thumbnail: dataUrl,
      start: insertStart,
      duration: freezeDur,
      mediaDuration: 30,
      x: target.x,
      y: target.y,
      scale: target.scale,
      rotation: target.rotation,
      fitMode: target.fitMode || 'contain',
      canvasBg: target.canvasBg || 'black',
      customBgColor: target.customBgColor,
      filterId: target.filterId,
      adjustments: { ...target.adjustments },
    });

    commitProject((prev) => {
      const updated: TimelineClip[] = [];
      prev.clips.forEach((c) => {
        if (c.track === target.track && (c.laneIndex ?? 0) === (target.laneIndex ?? 0)) {
          if (c.id === target.id && insertStart > c.start + 0.15 && insertStart < c.start + c.duration - 0.15) {
            const firstDur = Number((insertStart - c.start).toFixed(2));
            const secondDur = Number((c.start + c.duration - insertStart).toFixed(2));
            updated.push({ ...c, duration: firstDur });
            updated.push(freezeClip);
            updated.push({
              ...c,
              id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              start: Number((insertStart + freezeDur).toFixed(2)),
              duration: secondDur,
              trimStart: Number((c.trimStart + firstDur * c.speed).toFixed(2)),
              transitionIn: 'none',
            });
            return;
          }
          if (c.start >= insertStart - 0.05) {
            updated.push({ ...c, start: Number((c.start + freezeDur).toFixed(2)) });
            return;
          }
        }
        updated.push(c);
      });
      if (!updated.some((u) => u.id === freezeClip.id)) {
        updated.push(freezeClip);
      }
      return { ...prev, clips: updated };
    });
    setSelectedClipId(freezeClip.id);
    return true;
  }, [selectedClip, project.clips, currentTime, lang, commitProject]);

  // Save finger-drawn strokes as a real overlay 'draw' clip
  const handleSaveDrawStrokes = useCallback(
    (strokes: DrawStroke[]) => {
      if (strokes.length === 0) return;
      const newClip = createBaseClip({
        id: `draw-${Date.now()}`,
        track: 'overlay',
        kind: 'draw',
        name: lang === 'ar' ? 'رسم حر' : 'Drawing',
        start: Number(currentTime.toFixed(2)),
        duration: 4.0,
        mediaDuration: 30,
        x: 0.5,
        y: 0.5,
        scale: 1,
        draw: { strokes },
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
      setSelectedClipId(newClip.id);
    },
    [currentTime, lang, commitProject]
  );

  // Synthesize Text-to-Audio WAV track + SpeechSynthesis preview and insert onto timeline
  const handleAddTtsAudio = useCallback(
    async (
      text: string,
      speechLang: 'ar' | 'en' | 'fr',
      tone: 'neutral' | 'deep' | 'bright' = 'neutral'
    ) => {
      if (!text.trim()) return;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utt = new SpeechSynthesisUtterance(text);
          utt.lang = speechLang === 'ar' ? 'ar-SA' : speechLang === 'fr' ? 'fr-FR' : 'en-US';
          utt.pitch = tone === 'deep' ? 0.78 : tone === 'bright' ? 1.24 : 1.0;
          window.speechSynthesis.speak(utt);
        } catch {
          // ignore
        }
      }
      const wavBlob = buildSpeechCadenceWavBlob(text, tone);
      const asset = await createAudioAssetFromBlob(wavBlob, `TTS: ${text.slice(0, 18)}`);
      setUploadedAssets((prev) => [asset, ...prev]);
      handleAddMediaToTimeline(asset);
    },
    [handleAddMediaToTimeline]
  );

  // Capture current composite frame as crisp 480px project Cover Thumbnail
  const handleCaptureCover = useCallback((): string | null => {
    const dims = getCanvasDimensions(project.aspectRatio, 'preview');
    const thumbW = 480;
    const thumbH = Math.max(120, Math.round((thumbW * dims.height) / dims.width));
    const c = document.createElement('canvas');
    c.width = thumbW;
    c.height = thumbH;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    renderFrameToCanvas(ctx, project, currentTime, thumbW, thumbH, mediaCacheRef.current, {
      isExporting: true,
    });
    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    commitProject((prev) => ({ ...prev, coverThumbnail: dataUrl }));
    return dataUrl;
  }, [project, currentTime, commitProject]);

  // Upload custom cover image file from phone gallery
  const handleSetCoverImage = useCallback(
    async (file: File): Promise<string | null> => {
      try {
        const readerUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
          r.onerror = () => reject(new Error('read error'));
          r.readAsDataURL(file);
        });
        if (!readerUrl) return null;
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = () => reject(new Error('img error'));
          i.src = readerUrl;
        });
        const maxW = 480;
        const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
        const cw = Math.max(120, Math.round(img.naturalWidth * scale));
        const ch = Math.max(120, Math.round(img.naturalHeight * scale));
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, cw, ch);
        const compressed = c.toDataURL('image/jpeg', 0.85);
        commitProject((prev) => ({ ...prev, coverThumbnail: compressed }));
        return compressed;
      } catch {
        return null;
      }
    },
    [commitProject]
  );

  // Apply frame fit and canvas background across all visual clips
  const handleApplyBackgroundToAll = useCallback(
    (fitMode: 'contain' | 'cover', canvasBg: CanvasBgMode, customBgColor?: string) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.kind === 'video' || c.kind === 'image'
            ? { ...c, fitMode, canvasBg, customBgColor }
            : c
        ),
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

  const handleCreateProjectWithAssets = useCallback(
    (createdAssets: MediaAsset[], aspectRatio: AspectRatio) => {
      if (!createdAssets || createdAssets.length === 0) return;
      stopPlayback();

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
          mediaStorageId: asset.mediaStorageId || asset.id,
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

  const handleCreateProjectWithFiles = useCallback(
    async (files: FileList | File[] | null, aspectRatio: AspectRatio) => {
      if (!files || files.length === 0) return;
      stopPlayback();
      const createdAssets: MediaAsset[] = [];
      for (const file of Array.from(files)) {
        const asset = await createMediaAssetFromFile(file);
        if (asset) createdAssets.push(asset);
      }
      if (createdAssets.length === 0) return;

      setUploadedAssets((prev) => [...createdAssets, ...prev]);
      handleCreateProjectWithAssets(createdAssets, aspectRatio);
    },
    [handleCreateProjectWithAssets, stopPlayback]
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

  // Hydrate persisted IndexedDB blobs whenever opening any saved project
  const handleOpenSavedProject = useCallback(
    async (p: EditorProject) => {
      stopPlayback();
      const hydrated = normalizeProject(await hydrateProjectMedia(p));
      setProject(hydrated);
      setSavedProjects((prev) => prev.map((item) => (item.id === hydrated.id ? hydrated : item)));
      setHistoryPast([]);
      setHistoryFuture([]);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      setSelectedClipId(hydrated.clips[0]?.id || null);
      setAppView('editor');
    },
    [stopPlayback]
  );

  const handleDeleteSavedProject = useCallback(
    (id: string) => {
      setSavedProjects((prev) => {
        const next = prev.filter((p) => p.id !== id);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        if (id === project.id) {
          setProject(next[0] ? normalizeProject(next[0]) : createBlankProject(lang));
        }
        void pruneOrphanedVaultMedia(next);
        return next;
      });
    },
    [project.id, lang]
  );

  // Hierarchical Android hardware back button & browser back handler:
  // Strictly locks Exit confirmation until user taps Yes/No!
  useEffect(() => {
    return registerBackNavigationListener(() => {
      if (showExitConfirm) {
        // Strictly block exiting via Back button while exit warning is displayed; user must choose Yes or No!
        return;
      }
      if (showWhatsNew && !showSplash) {
        try {
          localStorage.setItem('foxcut_seen_whats_new_v2_6', '1');
        } catch {
          // ignore
        }
        setShowWhatsNew(false);
        return;
      }
      if (showExport) {
        setShowExport(false);
        return;
      }
      if (showProjects) {
        setShowProjects(false);
        return;
      }
      if (showShortcuts) {
        setShowShortcuts(false);
        return;
      }
      if (mobileCloseSheetRef.current && mobileCloseSheetRef.current()) {
        return;
      }
      if (homeCloseGalleryRef.current && homeCloseGalleryRef.current()) {
        return;
      }
      if (appView === 'editor') {
        stopPlayback();
        setAppView('home');
        return;
      }
      // On Home Screen: show strict Exit Confirmation dialog (blocks exit until explicit Yes/No!)
      setShowExitConfirm(true);
    });
  }, [showExitConfirm, showWhatsNew, showSplash, showExport, showProjects, showShortcuts, appView, stopPlayback]);

  const dismissWhatsNew = () => {
    try {
      localStorage.setItem('foxcut_seen_whats_new_v2_6', '1');
    } catch {
      // ignore
    }
    setShowWhatsNew(false);
  };

  return (
    <>
      {showSplash && (
        <SplashScreen lang={lang} onFinish={() => setShowSplash(false)} />
      )}

      {/* Floating Global Background Download Indicator (stays visible across all screens/sheets) */}
      {!showSplash && (bgDownload.active || bgDownload.justCompleted) && (
        <div
          className="fixed top-2 inset-x-0 z-[75] flex justify-center px-3 pointer-events-none"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <div className="pointer-events-auto w-full max-w-sm rounded-2xl bg-[#141722]/95 backdrop-blur-xl border border-[#f24957]/40 shadow-2xl px-3.5 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-white flex items-center gap-1.5 truncate">
                {bgDownload.justCompleted ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#f24957] animate-bounce shrink-0" />
                )}
                <span className="truncate">
                  {bgDownload.justCompleted
                    ? t(lang, 'bgDownloadComplete')
                    : bgDownload.stage === 'transcribing'
                    ? t(lang, 'captionsLocalTranscribing')
                    : bgDownload.stage === 'downloading'
                    ? t(lang, 'bgDownloadRunning')
                    : t(lang, 'captionsLoadingFromCache')}
                </span>
              </span>
              {!bgDownload.justCompleted && (
                <span dir="ltr" className="font-mono-tabular text-[#f24957] font-extrabold shrink-0">
                  {bgDownload.stage === 'downloading' ? `${bgDownload.progress}%` : '...'}
                </span>
              )}
            </div>
            {!bgDownload.justCompleted && (
              <>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r from-[#d92b3a] to-[#ff7b86] transition-all duration-200 ${
                      bgDownload.stage !== 'downloading' ? 'animate-pulse w-full' : ''
                    }`}
                    style={
                      bgDownload.stage !== 'downloading'
                        ? undefined
                        : { width: `${Math.max(4, bgDownload.progress)}%` }
                    }
                  />
                </div>
                {bgDownload.stage === 'downloading' && bgDownload.totalBytes > 0 && (
                  <div className="flex items-center justify-between text-[10px] text-neutral-300">
                    <span dir="ltr" className="font-mono-tabular">
                      {formatBytesMB(bgDownload.loadedBytes)} / {formatBytesMB(bgDownload.totalBytes)}
                    </span>
                    <span className="font-mono-tabular text-amber-300">
                      {t(lang, 'downloadRemaining')}: <span dir="ltr">{formatBytesMB(bgDownload.remainingBytes)}</span>
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {appView === 'home' ? (
        <HomeScreen
          lang={lang}
          projects={savedProjects}
          showDesktopSwitch={!isSmallViewport}
          closeGalleryRef={homeCloseGalleryRef}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onSwitchToDesktop={() => {
            setLayoutMode('desktop');
            setAppView('editor');
          }}
          onCreateNewProject={(ar) => handleCreateBlank(ar)}
          onCreateProjectWithFiles={(files, ar) => void handleCreateProjectWithFiles(files, ar)}
          onOpenProject={(p) => void handleOpenSavedProject(p)}
          onDeleteProject={handleDeleteSavedProject}
          onOpenWhatsNew={() => setShowWhatsNew(true)}
          onRequestExit={() => setShowExitConfirm(true)}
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
          closeSheetRef={mobileCloseSheetRef}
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
          onToggleMuteVideoTrack={() => handleToggleTrackFlag('video', 'muted')}
          onCaptureCover={handleCaptureCover}
          onSetCoverImage={(file) => handleSetCoverImage(file)}
          subscribePlaybackTime={subscribePlaybackTime}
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
          onReplaceClipWithFiles={(files) => void handleReplaceClipWithFiles(files)}
          onReplaceClipWithAsset={handleReplaceClipWithAsset}
          onToggleSelectedOverlay={handleToggleSelectedOverlay}
          onExtractAudioFromActive={handleExtractAudioFromActive}
          onFreezeFrameAtPlayhead={handleFreezeFrameAtPlayhead}
          onSaveDrawStrokes={handleSaveDrawStrokes}
          onAddRecordedAudio={(blob, lane) => void handleAddRecordedAudio(blob, lane)}
          onAddTtsAudio={(text, speechLang, tone) => void handleAddTtsAudio(text, speechLang, tone)}
          onAddMediaToTimeline={handleAddMediaToTimeline}
          onAddMediaAsPip={handleAddMediaAsPip}
          onAddTrackLane={handleAddTrackLane}
          onRemoveTrackLane={handleRemoveTrackLane}
          onAddTextPreset={handleAddTextPreset}
          onAddCaptions={handleAddCaptions}
          onAddSticker={handleAddSticker}
          onImportCustomSticker={(file) => void handleImportCustomSticker(file)}
          onAddTimelineEffect={handleAddTimelineEffect}
          onApplyFilter={handleApplyFilter}
          onApplyTransition={handleApplyTransition}
          onApplyTransitionToAll={handleApplyTransitionToAll}
          onChangeTransitionDuration={handleChangeTransitionDuration}
          onChangeAspectRatio={(ar: AspectRatio) =>
            commitProject((prev) => ({ ...prev, aspectRatio: ar }))
          }
          onChangeFps={(fps) => commitProject((prev) => ({ ...prev, fps }))}
          onUpdateClip={handleUpdateClip}
          onUpdateClipTiming={handleUpdateClipTiming}
          onApplyBackgroundToAll={handleApplyBackgroundToAll}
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
              onImportCustomSticker={(file) => void handleImportCustomSticker(file)}
              onApplyFilter={handleApplyFilter}
              onApplyTransition={handleApplyTransition}
              onApplyTransitionToAll={handleApplyTransitionToAll}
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
              subscribePlaybackTime={subscribePlaybackTime}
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
        onOpenProject={(p) => void handleOpenSavedProject(p)}
        onCreateBlank={handleCreateBlank}
        onDeleteProject={handleDeleteSavedProject}
      />

      <ShortcutsModal
        open={showShortcuts}
        lang={lang}
        onClose={() => setShowShortcuts(false)}
      />

      {/* What's New in This Update Modal (Shown on app startup for new updates & accessible from Home) */}
      {!showSplash && showWhatsNew && (
        <div
          className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={dismissWhatsNew}
        >
          <div
            className="w-full max-w-md max-h-[86dvh] rounded-3xl bg-[#131218] border border-white/12 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-br from-[#d92b3a] via-[#a71c29] to-[#240b10] px-5 py-5 text-start relative">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/30 border border-white/20 text-[10px] font-bold text-white/95 mb-2.5">
                <Sparkles className="w-3 h-3 text-amber-300" />
                <span>{t(lang, 'whatsNewBadge')}</span>
              </div>
              <h2 className="font-display text-xl font-extrabold text-white leading-tight">
                {t(lang, 'whatsNewTitle')}
              </h2>
              <p className="text-xs text-white/85 mt-1 leading-relaxed">
                {t(lang, 'whatsNewSubtitle')}
              </p>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {(
                [
                  {
                    icon: <Type className="w-4 h-4 text-[#f24957]" />,
                    title: t(lang, 'whatsNewItem1Title'),
                    desc: t(lang, 'whatsNewItem1Desc'),
                  },
                  {
                    icon: <Film className="w-4 h-4 text-sky-400" />,
                    title: t(lang, 'whatsNewItem2Title'),
                    desc: t(lang, 'whatsNewItem2Desc'),
                  },
                  {
                    icon: <HardDrive className="w-4 h-4 text-emerald-400" />,
                    title: t(lang, 'whatsNewItem3Title'),
                    desc: t(lang, 'whatsNewItem3Desc'),
                  },
                  {
                    icon: <Sun className="w-4 h-4 text-amber-400" />,
                    title: t(lang, 'whatsNewItem4Title'),
                    desc: t(lang, 'whatsNewItem4Desc'),
                  },
                  {
                    icon: <ShieldAlert className="w-4 h-4 text-rose-400" />,
                    title: t(lang, 'whatsNewItem5Title'),
                    desc: t(lang, 'whatsNewItem5Desc'),
                  },
                ] as const
              ).map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-2xl bg-[#1a1c24] border border-white/[0.07] flex items-start gap-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-extrabold text-white leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 border-t border-white/[0.08] bg-[#100f14]">
              <button
                type="button"
                onClick={dismissWhatsNew}
                className="w-full min-h-[48px] rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white font-extrabold text-xs cursor-pointer transition-colors shadow-lg shadow-[#d92b3a]/30"
              >
                {t(lang, 'whatsNewGotIt')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Strict Home Exit Confirmation Warning Dialog — Blocks Exit Until User Explicitly Chooses Yes or No */}
      {showExitConfirm && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[95] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-[#141319] border border-[#f24957]/40 shadow-2xl p-6 space-y-5 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#d92b3a]/15 border border-[#f24957]/35 flex items-center justify-center">
              <img
                src="/foxcut-logo.png"
                alt="RED FOX"
                className="w-10 h-10 object-contain"
              />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-extrabold text-white">
                {t(lang, 'exitConfirmTitle')}
              </h3>
              <p className="text-xs text-neutral-300 leading-relaxed">
                {t(lang, 'exitConfirmDesc')}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="min-h-[48px] rounded-2xl bg-[#1d202a] hover:bg-[#262a37] border border-white/15 text-white font-bold text-xs cursor-pointer transition-colors"
              >
                {t(lang, 'exitNo')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  exitNativeApp();
                }}
                className="min-h-[48px] rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white font-extrabold text-xs cursor-pointer transition-colors shadow-lg shadow-[#d92b3a]/30"
              >
                {t(lang, 'exitYes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App APK / OTA Self-Update Modal & Background Checker */}
      <AppUpdaterModal readyToShow={!showSplash} />
    </>
  );
}

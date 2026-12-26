import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, HardDrive, Loader2, Share2, Sun, X } from 'lucide-react';
import { audioEngine } from '../engine/audioSynth';
import { MediaCache, renderFrameToCanvas } from '../engine/canvasRenderer';
import { formatTimecode, getCanvasDimensions } from '../engine/mediaUtils';
import {
  checkNativeExportStorage,
  ExportDeviceCapabilities,
  getNativeExportCapabilities,
  saveNativeExportManifest,
  saveVideoToPhone,
  setScreenKeepAwake,
} from '../engine/nativeBridge';
import { prepareExportTextOverlays, ExportOverlayBundle } from '../engine/textOverlayExporter';
import { patchWebmDuration } from '../engine/webmDurationFix';
import { t } from '../i18n/translations';
import { EditorProject, Language } from '../types/editor';

interface ExportModalProps {
  open: boolean;
  project: EditorProject;
  lang: Language;
  totalDuration: number;
  mediaCache: MediaCache;
  onClose: () => void;
}

function pickHardwareEncoderMime(): { mimeType: string; ext: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  // Prefer hardware-accelerated H.264/AVC + AAC MP4 for smooth native Android playback
  const candidates: Array<{ mime: string; ext: 'mp4' | 'webm' }> = [
    { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=h264,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) {
        return { mimeType: c.mime, ext: c.ext };
      }
    } catch {
      // ignore unsupported query
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export function ExportModal({
  open,
  project,
  lang,
  totalDuration,
  mediaCache,
  onClose,
}: ExportModalProps) {
  const [capabilities, setCapabilities] = useState<ExportDeviceCapabilities>(() =>
    getNativeExportCapabilities()
  );
  const [fileName, setFileName] = useState(project.name || 'redfox-video');
  const [resolution, setResolution] = useState<'720p' | '1080p' | '2k'>(() =>
    getNativeExportCapabilities().recommendedResolution
  );
  const [fps, setFps] = useState<30 | 60>(() => getNativeExportCapabilities().recommendedFps);
  const [status, setStatus] = useState<'idle' | 'rendering' | 'saving' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [saveProgress, setSaveProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [exportedBlob, setExportedBlob] = useState<Blob | null>(null);
  const [downloadExt, setDownloadExt] = useState<'webm' | 'mp4'>('mp4');
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const cancelledRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      const caps = getNativeExportCapabilities();
      setCapabilities(caps);
      setFileName(project.name || 'redfox-video');
      setResolution(caps.recommendedResolution);
      const preferredFps: 30 | 60 =
        caps.supports60Fps && project.fps === 60 ? 60 : caps.recommendedFps;
      setFps(preferredFps);
      setStatus('idle');
      setProgress(0);
      setSaveProgress(0);
      setErrorMsg('');
      setSavedNotice('');
      setExportedBlob(null);
      setDownloadUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
    return () => {
      cancelledRef.current = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      audioEngine.stopTimelineAudio();
      audioEngine.resetVideoAudioRoutes();
    };
  }, [open, project.name, project.fps]);

  if (!open) return null;

  const allowedResolutions: Array<'720p' | '1080p' | '2k'> =
    capabilities.maxResolution === '2k'
      ? ['720p', '1080p', '2k']
      : capabilities.maxResolution === '1080p'
      ? ['720p', '1080p']
      : ['720p'];
  const effectiveResolution: '720p' | '1080p' | '2k' = allowedResolutions.includes(resolution)
    ? resolution
    : capabilities.recommendedResolution;
  const effectiveFps: 30 | 60 =
    fps === 60 && capabilities.supports60Fps ? 60 : 30;
  const dims = getCanvasDimensions(
    project.aspectRatio,
    effectiveResolution,
    capabilities.widthAlignment,
    capabilities.heightAlignment
  );
  const adaptiveBitrate =
    effectiveResolution === '2k'
      ? 12_000_000
      : effectiveResolution === '1080p'
      ? effectiveFps === 60
        ? 11_500_000
        : 8_500_000
      : capabilities.tier === 'low'
      ? 4_000_000
      : 4_500_000;

  const handleSaveExportedBlob = async (blob: Blob, ext: 'webm' | 'mp4', durationMs: number) => {
    setSaveProgress(2);
    const res = await saveVideoToPhone(
      blob,
      fileName,
      ext,
      (pct) => {
        setSaveProgress(pct);
      },
      durationMs
    );
    if (res.savedPath) {
      setSavedNotice(res.savedPath);
    }
  };

  const handleStartExport = async () => {
    if (totalDuration <= 0.1) return;
    cancelledRef.current = false;
    setStatus('rendering');
    setProgress(0);
    setSaveProgress(0);
    setErrorMsg('');
    setSavedNotice('');

    // Keep phone screen awake throughout export
    await setScreenKeepAwake(true);

    let canvasStream: MediaStream | null = null;
    let audioDest: MediaStreamAudioDestinationNode | null = null;
    let exportCanvas: HTMLCanvasElement | null = null;
    let overlayBundle: ExportOverlayBundle | null = null;
    let silentClockOsc: OscillatorNode | null = null;
    let silentClockGain: GainNode | null = null;

    try {
      // Preflight free storage (StatFs on Android / StorageManager on web) before rendering
      const estimatedBytes = Math.round(((adaptiveBitrate + 128_000) / 8) * Math.max(1, totalDuration));
      const storageCheck = await checkNativeExportStorage(estimatedBytes);
      if (!storageCheck.ok) {
        throw new Error(
          storageCheck.message ||
            'Not enough free storage on device to export this video. Free up space and try again.'
        );
      }

      exportCanvas = document.createElement('canvas');
      exportCanvas.width = dims.width;
      exportCanvas.height = dims.height;
      const ctx = exportCanvas.getContext('2d', { alpha: false, desynchronized: true });
      if (!ctx) throw new Error('Canvas 2D context unavailable');

      const audioCtx = audioEngine.ensureContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }

      // Pre-render & cache transparent text + sticker overlays ONCE before the frame loop
      try {
        overlayBundle = await prepareExportTextOverlays(project, effectiveResolution, effectiveFps, {
          maxCachedOverlays: capabilities.maxOverlayCacheCount,
          widthAlignment: capabilities.widthAlignment,
          heightAlignment: capabilities.heightAlignment,
          mediaCache,
        });
        saveNativeExportManifest(JSON.stringify(overlayBundle.manifest));
      } catch {
        overlayBundle = null;
      }

      const cachedTextOverlays = overlayBundle?.bitmapCache;
      const cachedStickerOverlays = overlayBundle?.stickerBitmapCache;

      // Pre-warm unique video elements cleanly before recording begins (prevent duplicate src conflicts!)
      const videoClips = project.clips.filter((c) => c.kind === 'video' && c.src);
      const uniqueFirstClipBySrc = new Map<string, (typeof videoClips)[number]>();
      videoClips
        .slice()
        .sort((a, b) => a.start - b.start)
        .forEach((c) => {
          if (c.src && !uniqueFirstClipBySrc.has(c.src)) {
            uniqueFirstClipBySrc.set(c.src, c);
          }
        });

      // Pre-warm unique video elements & await t=0 frame decode BEFORE starting recorder/audio
      const prewarmPromises: Promise<void>[] = [];
      uniqueFirstClipBySrc.forEach((c, src) => {
        const v = mediaCache.videos.get(src);
        if (!v) return;
        if (!v.paused) v.pause();
        const speed = Math.max(0.25, Math.min(4, c.speed || 1));
        if (Math.abs(v.playbackRate - speed) > 0.01) {
          v.playbackRate = speed;
        }
        const targetStart = Math.max(0, c.trimStart || 0);
        if (v.readyState >= 1 && Math.abs(v.currentTime - targetStart) > 0.04) {
          prewarmPromises.push(
            new Promise<void>((resolve) => {
              let done = false;
              const finish = () => {
                if (done) return;
                done = true;
                v.removeEventListener('seeked', finish);
                v.removeEventListener('loadeddata', finish);
                resolve();
              };
              v.addEventListener('seeked', finish, { once: true });
              v.addEventListener('loadeddata', finish, { once: true });
              window.setTimeout(finish, 450);
              try {
                v.currentTime = targetStart;
              } catch {
                finish();
              }
            })
          );
        }
      });
      if (prewarmPromises.length > 0) {
        await Promise.all(prewarmPromises);
      }

      // Draw initial clean t=0 frame before captureStream starts
      renderFrameToCanvas(ctx, project, 0, dims.width, dims.height, mediaCache, {
        isExporting: false,
        cachedTextOverlays,
        cachedStickerOverlays,
      });

      // Prefer manual 1:1 requestFrame() pacing to eliminate async captureStream phase judder
      const probeStream = exportCanvas.captureStream(0);
      const probeVideoTrack = probeStream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      const useManualFramePush = typeof probeVideoTrack?.requestFrame === 'function';
      if (useManualFramePush) {
        canvasStream = probeStream;
      } else {
        probeStream.getTracks().forEach((tr) => tr.stop());
        canvasStream = exportCanvas.captureStream(effectiveFps);
      }
      const captureVideoTrack = canvasStream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;

      audioDest = audioCtx.createMediaStreamDestination();

      // Pre-wire t=0 active video clip WebAudio routes BEFORE recorder.start()
      const initialVideoClips = videoClips.filter((c) => 0 >= c.start && 0 < c.start + c.duration && !c.reversed);
      initialVideoClips.forEach((c) => {
        const v = mediaCache.videos.get(c.src || '');
        if (!v) return;
        const isClipMuted = c.muted || Boolean(project.tracks[c.track]?.muted);
        audioEngine.syncVideoAudioFx(v, c, isClipMuted, audioDest!, 0);
      });

      // Continuous 0-gain silent clock bed keeps MediaRecorder's audio track streaming smoothly
      // during muted clips, gaps, or photo slideshows so audio NEVER stalls the video track.
      try {
        silentClockOsc = audioCtx.createOscillator();
        silentClockGain = audioCtx.createGain();
        silentClockGain.gain.value = 0;
        silentClockOsc.connect(silentClockGain);
        silentClockGain.connect(audioDest);
        silentClockOsc.start();
      } catch {
        silentClockOsc = null;
        silentClockGain = null;
      }

      const combinedTracks: MediaStreamTrack[] = [
        ...canvasStream.getVideoTracks(),
        ...audioDest.stream.getAudioTracks(),
      ];
      const combinedStream = new MediaStream(combinedTracks);

      const { mimeType: supportedMime, ext } = pickHardwareEncoderMime();
      setDownloadExt(ext);

      // Adaptive mobile bitrate from device capability profile (4-5 Mbps 720p, 8.5-11.5 Mbps 1080p)
      const bitrate = adaptiveBitrate;

      const recorder = new MediaRecorder(
        combinedStream,
        supportedMime
          ? { mimeType: supportedMime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 128_000 }
          : { videoBitsPerSecond: bitrate }
      );
      recorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const recordingComplete = new Promise<Blob>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve(new Blob(chunks, { type: supportedMime || (ext === 'mp4' ? 'video/mp4' : 'video/webm') }));
        };
        recorder.onstop = finish;
        recorder.onerror = finish;
      });

      // Pre-decode all timeline audio buffers BEFORE starting recorder so t=0 video & audio start synchronously
      const preparedTimelineAudio = await audioEngine.prepareTimelineAudio(project.clips, project.tracks, 0);
      if (cancelledRef.current) {
        setStatus('idle');
        return;
      }

      const playPending = new WeakSet<HTMLVideoElement>();
      const lastSeekMs = new WeakMap<HTMLVideoElement, number>();

      // Start recorder, push frame 0, kick off t=0 video playback, schedule audio, and capture t=0 wall clock TOGETHER
      recorder.start();
      if (useManualFramePush) {
        captureVideoTrack?.requestFrame?.();
      }
      initialVideoClips.forEach((c) => {
        const v = mediaCache.videos.get(c.src || '');
        if (!v || !v.paused) return;
        playPending.add(v);
        void v
          .play()
          .catch(() => {})
          .finally(() => {
            playPending.delete(v);
          });
      });
      audioEngine.schedulePreparedTimelineAudio(preparedTimelineAudio, 0, audioDest);

      const startWall = performance.now();
      const totalExpectedFrames = Math.max(1, Math.round(totalDuration * effectiveFps));
      let lastRenderedFrameIdx = 0;
      let lastProgressPct = -1;

      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          if (cancelledRef.current) {
            resolve();
            return;
          }
          const elapsed = Math.max(0, (now - startWall) / 1000);
          const targetFrameIdx = Math.min(totalExpectedFrames, Math.floor(elapsed * effectiveFps));
          const isFinalFrame = elapsed >= totalDuration;

          if (targetFrameIdx > lastRenderedFrameIdx || isFinalFrame) {
            lastRenderedFrameIdx = targetFrameIdx;
            // Align logical timestamp cleanly to constant target frame grid (e.g. n / 30s)
            const frameTime = isFinalFrame
              ? totalDuration
              : Math.min(totalDuration, targetFrameIdx / effectiveFps);

            // Track active video sources so split clips sharing the same src NEVER pause each other
            const activeSrcs = new Set<string>();

            for (let i = 0; i < videoClips.length; i++) {
              const c = videoClips[i];
              const src = c.src || '';
              const v = mediaCache.videos.get(src);
              if (!v) continue;

              const isActive = frameTime >= c.start && frameTime < c.start + c.duration;
              if (!isActive) continue;

              activeSrcs.add(src);
              const speed = Math.max(0.25, Math.min(4, c.speed || 1));
              const maxDur =
                Number.isFinite(v.duration) && v.duration > 0
                  ? v.duration
                  : (c.trimStart || 0) + c.duration * speed + 0.1;
              const elapsedMedia = (frameTime - c.start) * speed;
              const targetVideoTime = c.reversed
                ? Math.max(
                    c.trimStart || 0,
                    Math.min(maxDur - 0.03, (c.trimStart || 0) + c.duration * speed) - elapsedMedia
                  )
                : (c.trimStart || 0) + elapsedMedia;
              const bounded = Math.max(0, Math.min(maxDur - 0.02, targetVideoTime));
              const isClipMuted = c.muted || Boolean(project.tracks[c.track]?.muted);

              if (audioDest) {
                audioEngine.syncVideoAudioFx(v, c, isClipMuted, audioDest, frameTime);
              }

              if (Math.abs(v.playbackRate - speed) > 0.01) {
                v.playbackRate = speed;
              }

              if (c.reversed) {
                if (!v.paused) v.pause();
                const prevSeek = lastSeekMs.get(v) || 0;
                if (!v.seeking && Math.abs(v.currentTime - bounded) > 0.04 && now - prevSeek > 55) {
                  v.currentTime = bounded;
                  lastSeekMs.set(v, now);
                }
              } else if (v.paused && !playPending.has(v)) {
                if (!v.seeking && Math.abs(v.currentTime - bounded) > 0.08) {
                  v.currentTime = bounded;
                  lastSeekMs.set(v, now);
                }
                playPending.add(v);
                void v
                  .play()
                  .catch(() => {})
                  .finally(() => {
                    playPending.delete(v);
                  });
              } else if (!v.paused && !v.seeking) {
                const prevSeek = lastSeekMs.get(v) || 0;
                if (Math.abs(v.currentTime - bounded) > 0.16 && now - prevSeek > 280) {
                  v.currentTime = bounded;
                  lastSeekMs.set(v, now);
                }
              }
            }

            // Pre-cue upcoming clip 0.45s ahead (different src) so scene cuts have zero black flash
            for (let i = 0; i < videoClips.length; i++) {
              const c = videoClips[i];
              const src = c.src || '';
              if (!src || activeSrcs.has(src)) continue;
              const timeUntil = c.start - frameTime;
              if (timeUntil > 0 && timeUntil <= 0.45) {
                const v = mediaCache.videos.get(src);
                if (v && v.paused && !v.seeking && v.readyState >= 1) {
                  const targetStart = Math.max(0, c.trimStart || 0);
                  if (Math.abs(v.currentTime - targetStart) > 0.1) {
                    v.currentTime = targetStart;
                  }
                }
              }
            }

            // Pause videos whose src is NOT active at this timestamp
            mediaCache.videos.forEach((v, src) => {
              if (!activeSrcs.has(src)) {
                if (!v.paused) v.pause();
              }
            });

            renderFrameToCanvas(ctx, project, frameTime, dims.width, dims.height, mediaCache, {
              isExporting: false,
              cachedTextOverlays,
              cachedStickerOverlays,
            });

            // Push 1 exact captured frame per rendered slot (native CFR pipeline holds dropped slots at exact PTS)
            if (useManualFramePush) {
              captureVideoTrack?.requestFrame?.();
            }

            const pct = Math.min(99, Math.round((frameTime / totalDuration) * 100));
            if (pct !== lastProgressPct) {
              lastProgressPct = pct;
              setProgress(pct);
            }
          }

          if (isFinalFrame) {
            resolve();
            return;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      });

      audioEngine.stopTimelineAudio();
      mediaCache.videos.forEach((v) => {
        if (!v.paused) v.pause();
      });

      if (recorder.state !== 'inactive') {
        try {
          recorder.requestData();
        } catch {
          // ignore
        }
        recorder.stop();
      }

      if (cancelledRef.current) {
        setStatus('idle');
        return;
      }

      // Guard against Android WebView onstop stall with a 3.5s safety race
      const rawBlob = await Promise.race([
        recordingComplete,
        new Promise<Blob>((resolve) =>
          window.setTimeout(
            () =>
              resolve(
                new Blob(chunks, {
                  type: supportedMime || (ext === 'mp4' ? 'video/mp4' : 'video/webm'),
                })
              ),
            3500
          )
        ),
      ]);

      if (!rawBlob || rawBlob.size === 0) {
        throw new Error('EMPTY_EXPORT_BLOB');
      }

      const exportedDurationMs = Math.max(500, Math.round(totalDuration * 1000));
      const blob = ext === 'webm' ? await patchWebmDuration(rawBlob, exportedDurationMs) : rawBlob;

      setProgress(100);
      setExportedBlob(blob);
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);

      // Stage 2: Remux / CFR-normalize cleanly & stream into Phone Gallery (Movies/FoxCut)
      setStatus('saving');
      await handleSaveExportedBlob(blob, ext, exportedDurationMs);
      setStatus('done');
    } catch (err) {
      audioEngine.stopTimelineAudio();
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      try {
        silentClockOsc?.stop();
        silentClockOsc?.disconnect();
        silentClockGain?.disconnect();
      } catch {
        // ignore
      }
      overlayBundle?.dispose();
      audioEngine.resetVideoAudioRoutes();
      canvasStream?.getTracks().forEach((tr) => tr.stop());
      audioDest?.stream.getTracks().forEach((tr) => tr.stop());
      if (exportCanvas) {
        exportCanvas.width = 1;
        exportCanvas.height = 1;
      }
    }
  };

  const handleCancel = () => {
    cancelledRef.current = true;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    audioEngine.stopTimelineAudio();
    audioEngine.resetVideoAudioRoutes();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#151820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-white">
            {t(lang, 'exportTitle')}
          </h2>
          <button
            type="button"
            onClick={handleCancel}
            className="w-7 h-7 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {totalDuration <= 0.1 ? (
            <p className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
              {t(lang, 'emptyExportWarning')}
            </p>
          ) : status === 'idle' ? (
            <>
              <p className="text-xs text-neutral-400 leading-relaxed">
                {t(lang, 'exportDesc')}
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-300 block">
                  {t(lang, 'fileName')}
                </label>
                <input
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="w-full rounded-md bg-[#100e13] border border-white/10 focus:border-[#f24957] focus:outline-none px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-neutral-300 block">
                    {t(lang, 'resolution')}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5" dir="ltr">
                    {(['720p', '1080p', '2k'] as const).map((res) => {
                      const supported = allowedResolutions.includes(res);
                      return (
                        <button
                          key={res}
                          type="button"
                          disabled={!supported}
                          onClick={() => supported && setResolution(res)}
                          className={`py-2 rounded-md border text-xs font-mono-tabular uppercase ${
                            effectiveResolution === res
                              ? 'bg-[#d92b3a]/18 border-[#f24957] text-[#f24957] font-semibold cursor-pointer'
                              : supported
                              ? 'bg-[#100e13] border-white/10 text-neutral-300 cursor-pointer'
                              : 'bg-[#100e13]/40 border-white/5 text-neutral-600 cursor-not-allowed'
                          }`}
                        >
                          {res}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-neutral-300 block">
                    {t(lang, 'exportFps')}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                    {([30, 60] as const).map((f) => {
                      const supported = f === 30 || capabilities.supports60Fps;
                      return (
                        <button
                          key={f}
                          type="button"
                          disabled={!supported}
                          onClick={() => supported && setFps(f)}
                          className={`py-2 rounded-md border text-xs font-mono-tabular ${
                            effectiveFps === f
                              ? 'bg-[#d92b3a]/18 border-[#f24957] text-[#f24957] font-semibold cursor-pointer'
                              : supported
                              ? 'bg-[#100e13] border-white/10 text-neutral-300 cursor-pointer'
                              : 'bg-[#100e13]/40 border-white/5 text-neutral-600 cursor-not-allowed'
                          }`}
                        >
                          {f} FPS
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-neutral-400 border-t border-white/[0.07] pt-3 font-mono-tabular" dir="ltr">
                <span>{dims.width} × {dims.height} · {(adaptiveBitrate / 1_000_000).toFixed(1)} Mbps</span>
                <span>{project.aspectRatio} · {formatTimecode(totalDuration)}</span>
              </div>
            </>
          ) : status === 'rendering' ? (
            <div className="py-5 space-y-4 text-center">
              <Loader2 className="w-8 h-8 text-[#f24957] animate-spin mx-auto" />
              <div className="text-sm font-semibold text-white">
                {t(lang, 'exporting')}
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden" dir="ltr">
                <div
                  className="h-full bg-gradient-to-r from-[#d92b3a] to-[#ff6b78] transition-all duration-150"
                  style={{ width: `${Math.max(2, progress)}%` }}
                />
              </div>
              <div className="font-mono-tabular text-xs font-bold text-[#f24957]">
                {progress}%
              </div>
              <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-1.5">
                <Sun className="w-3.5 h-3.5 shrink-0" />
                <span>{t(lang, 'keepScreenAwakeActive')}</span>
              </div>
            </div>
          ) : status === 'saving' ? (
            <div className="py-5 space-y-4 text-center">
              <HardDrive className="w-8 h-8 text-emerald-400 animate-pulse mx-auto" />
              <div className="text-sm font-semibold text-white">
                {t(lang, 'exportSavingToGallery')}
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden" dir="ltr">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-150"
                  style={{ width: `${Math.max(5, saveProgress)}%` }}
                />
              </div>
              <div className="font-mono-tabular text-xs font-bold text-emerald-400">
                {saveProgress}%
              </div>
            </div>
          ) : status === 'done' ? (
            <div className="py-4 space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <div className="text-sm font-semibold text-white">
                {t(lang, 'exportDone')}
              </div>
              {savedNotice && (
                <div className="text-[11px] font-mono-tabular text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-1.5 inline-block" dir="ltr">
                  {savedNotice}
                </div>
              )}
              {downloadUrl && (
                <video
                  src={downloadUrl}
                  controls
                  playsInline
                  className="w-full max-h-48 rounded-lg bg-black border border-white/10 mx-auto"
                />
              )}
              {exportedBlob && (
                <button
                  type="button"
                  onClick={() =>
                    void handleSaveExportedBlob(
                      exportedBlob,
                      downloadExt,
                      Math.max(500, Math.round(totalDuration * 1000))
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-bold cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'saveToPhone')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="py-4 space-y-2 text-center">
              <p className="text-sm text-rose-400">{errorMsg}</p>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#110f14] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="px-3.5 py-2 rounded-md text-xs font-medium text-neutral-300 hover:bg-white/[0.07] cursor-pointer"
          >
            {status === 'done' ? t(lang, 'close') : t(lang, 'cancel')}
          </button>
          {status === 'idle' && totalDuration > 0.1 && (
            <button
              type="button"
              onClick={() => void handleStartExport()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t(lang, 'startExport')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

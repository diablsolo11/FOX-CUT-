import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, Share2, Sun, X } from 'lucide-react';
import { audioEngine } from '../engine/audioSynth';
import { MediaCache, renderFrameToCanvas } from '../engine/canvasRenderer';
import { formatTimecode, getCanvasDimensions } from '../engine/mediaUtils';
import { saveVideoToPhone, setScreenKeepAwake } from '../engine/nativeBridge';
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

export function ExportModal({
  open,
  project,
  lang,
  totalDuration,
  mediaCache,
  onClose,
}: ExportModalProps) {
  const [fileName, setFileName] = useState(project.name || 'redfox-video');
  const [resolution, setResolution] = useState<'720p' | '1080p' | '2k'>('1080p');
  const [fps, setFps] = useState<30 | 60>(project.fps);
  const [status, setStatus] = useState<'idle' | 'rendering' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [exportedBlob, setExportedBlob] = useState<Blob | null>(null);
  const [downloadExt, setDownloadExt] = useState<'webm' | 'mp4'>('webm');
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const cancelledRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setFileName(project.name || 'redfox-video');
      setFps(project.fps);
      setStatus('idle');
      setProgress(0);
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
        recorderRef.current.stop();
      }
      audioEngine.stopTimelineAudio();
      audioEngine.resetVideoAudioRoutes();
      void setScreenKeepAwake(false);
    };
  }, [open, project.name, project.fps]);

  if (!open) return null;

  const dims = getCanvasDimensions(project.aspectRatio, resolution);

  const handleSaveExportedBlob = async (blob: Blob, ext: 'webm' | 'mp4') => {
    const res = await saveVideoToPhone(blob, fileName, ext);
    if (res.savedPath) {
      setSavedNotice(res.savedPath);
    }
  };

  const handleStartExport = async () => {
    if (totalDuration <= 0.1) return;
    cancelledRef.current = false;
    setStatus('rendering');
    setProgress(0);
    setErrorMsg('');

    // Keep phone screen awake during export (Android FLAG_KEEP_SCREEN_ON + Web Wake Lock)
    await setScreenKeepAwake(true);

    let canvasStream: MediaStream | null = null;
    let audioDest: MediaStreamAudioDestinationNode | null = null;
    let exportCanvas: HTMLCanvasElement | null = null;

    try {
      exportCanvas = document.createElement('canvas');
      exportCanvas.width = dims.width;
      exportCanvas.height = dims.height;
      const ctx = exportCanvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas 2D context unavailable');

      // Pre-warm first frame and video elements before recorder starts
      const videoClips = project.clips.filter((c) => c.kind === 'video' && c.src);
      videoClips.forEach((c) => {
        const v = mediaCache.videos.get(c.src || '');
        if (v) {
          v.muted = true;
          v.currentTime = c.trimStart || 0;
        }
      });

      renderFrameToCanvas(ctx, project, 0, dims.width, dims.height, mediaCache, {
        isExporting: true,
      });

      canvasStream = exportCanvas.captureStream(fps);
      const audioCtx = audioEngine.ensureContext();
      audioDest = audioCtx.createMediaStreamDestination();

      const combinedStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioDest.stream.getAudioTracks(),
      ]);

      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ];
      const supportedMime =
        mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';

      const ext: 'webm' | 'mp4' = supportedMime.includes('mp4') ? 'mp4' : 'webm';
      setDownloadExt(ext);

      const bitrate = resolution === '2k' ? 11_000_000 : resolution === '1080p' ? 7_500_000 : 4_200_000;
      const recorder = new MediaRecorder(
        combinedStream,
        supportedMime
          ? { mimeType: supportedMime, videoBitsPerSecond: bitrate }
          : undefined
      );
      recorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const recordingComplete = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: supportedMime || 'video/webm' }));
        };
      });

      await audioEngine.startTimelineAudio(project.clips, project.tracks, 0, audioDest);
      recorder.start(250);

      const startWall = performance.now();
      const frameIntervalMs = 1000 / fps;
      let lastDrawWall = -frameIntervalMs;
      let lastProgressPct = -1;

      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          if (cancelledRef.current) {
            resolve();
            return;
          }
          const elapsed = (now - startWall) / 1000;
          const clamped = Math.min(totalDuration, elapsed);

          // Pace canvas draws to target FPS so mobile GPU isn't overloaded on 120Hz displays
          if (now - lastDrawWall >= frameIntervalMs * 0.85 || elapsed >= totalDuration) {
            lastDrawWall = now;

            videoClips.forEach((c) => {
              const v = mediaCache.videos.get(c.src || '');
              if (!v) return;
              const isActive = clamped >= c.start && clamped < c.start + c.duration;
              if (isActive) {
                const targetVideoTime = (c.trimStart || 0) + (clamped - c.start) * c.speed;
                const isClipMuted = c.muted || Boolean(project.tracks[c.track]?.muted);
                if (audioDest) {
                  audioEngine.syncVideoAudioFx(v, c, isClipMuted, audioDest);
                }
                if (v.paused) {
                  v.playbackRate = c.speed;
                  void v.play().catch(() => {});
                }
                if (Math.abs(v.currentTime - targetVideoTime) > 0.28) {
                  v.currentTime = Math.min(v.duration || targetVideoTime, targetVideoTime);
                }
              } else {
                if (audioDest) {
                  audioEngine.syncVideoAudioFx(v, c, true, audioDest);
                }
                if (!v.paused) {
                  v.pause();
                }
              }
            });

            renderFrameToCanvas(ctx, project, clamped, dims.width, dims.height, mediaCache, {
              isExporting: true,
            });

            const pct = Math.min(100, Math.round((clamped / totalDuration) * 100));
            if (pct !== lastProgressPct) {
              lastProgressPct = pct;
              setProgress(pct);
            }
          }

          if (elapsed >= totalDuration) {
            resolve();
            return;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      });

      audioEngine.stopTimelineAudio();
      videoClips.forEach((c) => {
        const v = mediaCache.videos.get(c.src || '');
        if (v && !v.paused) v.pause();
      });

      if (recorder.state !== 'inactive') {
        recorder.stop();
      }

      if (cancelledRef.current) {
        setStatus('idle');
        await setScreenKeepAwake(false);
        return;
      }

      const blob = await recordingComplete;
      const url = URL.createObjectURL(blob);
      setExportedBlob(blob);
      setDownloadUrl(url);
      setProgress(100);
      setStatus('done');
      await setScreenKeepAwake(false);
      await handleSaveExportedBlob(blob, ext);
    } catch (err) {
      audioEngine.stopTimelineAudio();
      await setScreenKeepAwake(false);
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      // Restore live preview video audio routing & release GPU/media tracks promptly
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
      recorderRef.current.stop();
    }
    audioEngine.stopTimelineAudio();
    audioEngine.resetVideoAudioRoutes();
    void setScreenKeepAwake(false);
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
                    {(['720p', '1080p', '2k'] as const).map((res) => (
                      <button
                        key={res}
                        type="button"
                        onClick={() => setResolution(res)}
                        className={`py-2 rounded-md border text-xs font-mono-tabular cursor-pointer uppercase ${
                          resolution === res
                            ? 'bg-[#d92b3a]/18 border-[#f24957] text-[#f24957] font-semibold'
                            : 'bg-[#100e13] border-white/10 text-neutral-300'
                        }`}
                      >
                        {res}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-neutral-300 block">
                    {t(lang, 'exportFps')}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                    {([30, 60] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFps(f)}
                        className={`py-2 rounded-md border text-xs font-mono-tabular cursor-pointer ${
                          fps === f
                            ? 'bg-[#d92b3a]/18 border-[#f24957] text-[#f24957] font-semibold'
                            : 'bg-[#100e13] border-white/10 text-neutral-300'
                        }`}
                      >
                        {f} FPS
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-neutral-400 border-t border-white/[0.07] pt-3 font-mono-tabular" dir="ltr">
                <span>{dims.width} × {dims.height}</span>
                <span>{project.aspectRatio} · {formatTimecode(totalDuration)}</span>
              </div>
            </>
          ) : status === 'rendering' ? (
            <div className="py-5 space-y-4 text-center">
              <Loader2 className="w-8 h-8 text-[#f24957] animate-spin mx-auto" />
              <div className="text-sm font-semibold text-white">
                {t(lang, 'exporting')}
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden" dir="ltr">
                <div
                  className="h-full bg-[#e63946] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="font-mono-tabular text-xs text-neutral-300">
                {progress}%
              </div>
              <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-1.5">
                <Sun className="w-3.5 h-3.5 shrink-0" />
                <span>{t(lang, 'keepScreenAwakeActive')}</span>
              </div>
            </div>
          ) : status === 'done' ? (
            <div className="py-4 space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <div className="text-sm font-semibold text-white">
                {t(lang, 'exportDone')}
              </div>
              {savedNotice && (
                <div className="text-[11px] font-mono-tabular text-neutral-300 bg-white/[0.05] rounded-lg px-3 py-1.5 inline-block" dir="ltr">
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
                  onClick={() => void handleSaveExportedBlob(exportedBlob, downloadExt)}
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

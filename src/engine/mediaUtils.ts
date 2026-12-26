import { AspectRatio, MediaAsset, TimelineClip } from '../types/editor';
import { registerLiveMediaUrl, saveMediaRecordToVault } from './mediaStorage';

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  quality: 'preview' | '720p' | '1080p' | '2k' = 'preview',
  widthAlignment = 2,
  heightAlignment = 2
): { width: number; height: number } {
  const scale =
    quality === '2k' ? 1.3333 : quality === '1080p' ? 1 : quality === '720p' ? 0.6667 : 0.5;
  const align = (n: number, stepRaw: number) => {
    const safeStep = Math.max(2, Math.min(16, stepRaw % 2 === 0 ? stepRaw : stepRaw * 2));
    const rounded = Math.max(16, Math.round(n / safeStep) * safeStep);
    return rounded - (rounded % 2);
  };

  switch (aspectRatio) {
    case '16:9':
      return { width: align(1920 * scale, widthAlignment), height: align(1080 * scale, heightAlignment) };
    case '9:16':
      return { width: align(1080 * scale, widthAlignment), height: align(1920 * scale, heightAlignment) };
    case '1:1':
      return { width: align(1080 * scale, widthAlignment), height: align(1080 * scale, heightAlignment) };
    case '4:5':
      return { width: align(1080 * scale, widthAlignment), height: align(1350 * scale, heightAlignment) };
    case '4:3':
      return { width: align(1440 * scale, widthAlignment), height: align(1080 * scale, heightAlignment) };
    case '3:4':
      return { width: align(1080 * scale, widthAlignment), height: align(1440 * scale, heightAlignment) };
    case '21:9':
      return { width: align(2100 * scale, widthAlignment), height: align(900 * scale, heightAlignment) };
  }
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatShortTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getProjectDuration(clips: TimelineClip[]): number {
  if (clips.length === 0) return 0;
  return clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
}

export const CLIP_SPEED_PRESETS = [0.5, 1, 1.5, 2] as const;

/**
 * Updates clip speed while keeping the same source media range and recalculating
 * the timeline clip duration cleanly (e.g. 2x halves duration, 0.5x doubles it).
 */
export function applyClipSpeed(clip: TimelineClip, nextSpeedRaw: number): TimelineClip {
  const nextSpeed = Number(Math.max(0.25, Math.min(4, nextSpeedRaw)).toFixed(2));
  const prevSpeed = Math.max(0.25, clip.speed || 1);

  if (clip.kind !== 'video' && clip.kind !== 'audio') {
    return { ...clip, speed: nextSpeed };
  }

  const trimStart = Math.max(0, clip.trimStart || 0);
  const currentSourceSpan = Math.max(0.25, clip.duration * prevSpeed);
  const maxSourceSpan =
    Number.isFinite(clip.mediaDuration) && clip.mediaDuration > trimStart
      ? Math.max(0.25, clip.mediaDuration - trimStart)
      : currentSourceSpan;
  const clampedSourceSpan = Math.min(currentSourceSpan, maxSourceSpan);
  const nextDuration = Number(Math.max(0.25, clampedSourceSpan / nextSpeed).toFixed(2));

  return {
    ...clip,
    speed: nextSpeed,
    duration: nextDuration,
    fadeIn: Math.min(clip.fadeIn || 0, nextDuration * 0.45),
    fadeOut: Math.min(clip.fadeOut || 0, nextDuration * 0.45),
  };
}

/**
 * Computes real-time smooth volume multiplier (0..2) including clip mute, track mute,
 * and 0..2s fade-in / fade-out envelope for both audio and video clips.
 */
export function getClipFadeGain(
  clip: TimelineClip,
  timelineTime: number,
  effectiveMuted: boolean
): number {
  if (effectiveMuted) return 0;
  const baseVol = Math.max(0, Math.min(2, clip.volume ?? 1));
  const dur = Math.max(0.05, clip.duration);
  const local = Math.max(0, Math.min(dur, timelineTime - clip.start));
  const fadeIn = Math.max(0, Math.min(2, clip.fadeIn || 0, dur * 0.45));
  const fadeOut = Math.max(0, Math.min(2, clip.fadeOut || 0, dur * 0.45));

  let env = 1;
  if (fadeIn > 0.01 && local < fadeIn) {
    env = Math.min(env, local / fadeIn);
  }
  if (fadeOut > 0.01 && dur - local < fadeOut) {
    env = Math.min(env, Math.max(0, (dur - local) / fadeOut));
  }
  return baseVol * Math.max(0, Math.min(1, env));
}

export function extractWaveformFromBuffer(buffer: AudioBuffer, bars = 64): number[] {
  const data = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(data.length / bars));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    let sum = 0;
    const end = Math.min(data.length, start + blockSize);
    for (let j = start; j < end; j++) {
      sum += Math.abs(data[j]);
    }
    const avg = sum / Math.max(1, end - start);
    peaks.push(avg);
    if (avg > maxPeak) maxPeak = avg;
  }

  return peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
}

export async function createAudioAssetFromBlob(blob: Blob, name: string): Promise<MediaAsset> {
  const url = URL.createObjectURL(blob);
  const id = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  registerLiveMediaUrl(id, url);
  try {
    const arrayBuf = await blob.arrayBuffer();
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    const waveform = extractWaveformFromBuffer(decoded, 64);
    await ctx.close();
    const duration = Math.max(0.6, decoded.duration || 3);
    void saveMediaRecordToVault({ id, blob, name, kind: 'audio', duration, waveform });
    return {
      id,
      mediaStorageId: id,
      name,
      kind: 'audio',
      src: url,
      duration,
      waveform,
    };
  } catch {
    const waveform = Array.from({ length: 48 }, (_, i) => 0.25 + ((i * 19) % 70) / 100);
    void saveMediaRecordToVault({ id, blob, name, kind: 'audio', duration: 5, waveform });
    return {
      id,
      mediaStorageId: id,
      name,
      kind: 'audio',
      src: url,
      duration: 5,
      waveform,
    };
  }
}

export async function createMediaAssetFromFile(file: File): Promise<MediaAsset | null> {
  const url = URL.createObjectURL(file);
  const id = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const lower = file.name.toLowerCase();

  const isVideo =
    file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|3gp)$/.test(lower);
  const isImage =
    file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp|avif)$/.test(lower);
  const isAudio =
    file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac|opus|wma)$/.test(lower);

  registerLiveMediaUrl(id, url);

  if (isVideo) {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.src = url;

      const cleanup = () => {
        video.onloadedmetadata = null;
        video.onseeked = null;
        video.onerror = null;
      };

      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
        video.currentTime = Math.min(0.4, dur * 0.1);
      };

      video.onseeked = () => {
        let thumbnail = '';
        try {
          const canvas = document.createElement('canvas');
          const ratio = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
          canvas.width = 240;
          canvas.height = Math.max(80, Math.round(240 / ratio));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            thumbnail = canvas.toDataURL('image/jpeg', 0.72);
          }
        } catch {
          thumbnail = '';
        }
        const duration =
          Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, 300) : 5;
        const width = video.videoWidth || 1280;
        const height = video.videoHeight || 720;
        cleanup();
        void saveMediaRecordToVault({
          id,
          blob: file,
          name: file.name,
          kind: 'video',
          duration,
          width,
          height,
          thumbnail,
        });
        resolve({
          id,
          mediaStorageId: id,
          name: file.name,
          kind: 'video',
          src: url,
          thumbnail,
          duration,
          width,
          height,
        });
      };

      video.onerror = () => {
        cleanup();
        resolve(null);
      };
    });
  }

  if (isImage) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const width = img.naturalWidth || 1280;
        const height = img.naturalHeight || 720;
        void saveMediaRecordToVault({
          id,
          blob: file,
          name: file.name,
          kind: 'image',
          duration: 4,
          width,
          height,
        });
        resolve({
          id,
          mediaStorageId: id,
          name: file.name,
          kind: 'image',
          src: url,
          thumbnail: url,
          duration: 4,
          width,
          height,
        });
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  if (isAudio) {
    try {
      const arrayBuf = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const waveform = extractWaveformFromBuffer(decoded, 64);
      await ctx.close();
      const duration = decoded.duration || 10;
      void saveMediaRecordToVault({
        id,
        blob: file,
        name: file.name,
        kind: 'audio',
        duration,
        waveform,
      });
      return {
        id,
        mediaStorageId: id,
        name: file.name,
        kind: 'audio',
        src: url,
        duration,
        waveform,
      };
    } catch {
      const waveform = Array.from({ length: 48 }, (_, i) => 0.25 + ((i * 19) % 70) / 100);
      void saveMediaRecordToVault({
        id,
        blob: file,
        name: file.name,
        kind: 'audio',
        duration: 10,
        waveform,
      });
      return {
        id,
        mediaStorageId: id,
        name: file.name,
        kind: 'audio',
        src: url,
        duration: 10,
        waveform,
      };
    }
  }

  return null;
}

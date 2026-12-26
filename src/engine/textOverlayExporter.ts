import {
  AspectRatio,
  ClipExportConfig,
  EditorProject,
  ExportOverlayAsset,
  ProjectExportConfig,
  TimelineClip,
} from '../types/editor';
import { ensureOfflineArabicFontsLoaded } from './arabicFonts';
import { drawTextOverlay } from './canvasRenderer';
import { getCanvasDimensions, getProjectDuration } from './mediaUtils';

/**
 * Renders a single text overlay clip onto an offscreen transparent HTML5 Canvas
 * at the exact target export aspect ratio & resolution so native Android MediaMuxer
 * can composite crisp Arabic/RTL glyphs identically without broken shaping.
 */
export async function renderTextOverlayToPng(
  clip: TimelineClip,
  aspectRatio: AspectRatio,
  resolution: '720p' | '1080p' | '2k' = '1080p'
): Promise<ExportOverlayAsset | null> {
  if (clip.kind !== 'text' || !clip.text || !clip.text.content.trim()) {
    return null;
  }

  await ensureOfflineArabicFontsLoaded();

  const { width, height } = getCanvasDimensions(aspectRatio, resolution);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);

  // Sample midpoint of clip so entrance/exit fades don't clip the static PNG overlay
  const staticSampleTime = clip.start + clip.duration * 0.5;
  const neutralClip: TimelineClip =
    clip.text.animation === 'typewriter'
      ? { ...clip, text: { ...clip.text, animation: 'none' } }
      : clip;

  drawTextOverlay(ctx, neutralClip, staticSampleTime, width, height, false);

  const pngDataUrl = canvas.toDataURL('image/png');
  // Release GPU backing store promptly on mobile devices
  canvas.width = 1;
  canvas.height = 1;

  return {
    clipId: clip.id,
    startTime: Number(clip.start.toFixed(3)),
    endTime: Number((clip.start + clip.duration).toFixed(3)),
    width,
    height,
    x: clip.x,
    y: clip.y,
    pngDataUrl,
  };
}

/**
 * Builds the full export configuration manifest (per-clip speed/volume/fade/mute
 * + transparent PNG assets for all active text overlays) for native MediaMuxer parity.
 */
export async function exportActiveTextOverlaysManifest(
  project: EditorProject,
  resolution: '720p' | '1080p' | '2k' = '1080p'
): Promise<ProjectExportConfig> {
  await ensureOfflineArabicFontsLoaded();
  const { width, height } = getCanvasDimensions(project.aspectRatio, resolution);
  const totalDuration = getProjectDuration(project.clips);

  const textClips = project.clips.filter(
    (c) =>
      c.kind === 'text' &&
      c.text &&
      c.text.content.trim().length > 0 &&
      !project.tracks[c.track]?.hidden
  );

  const overlays: ExportOverlayAsset[] = [];
  for (const clip of textClips) {
    try {
      const asset = await renderTextOverlayToPng(clip, project.aspectRatio, resolution);
      if (asset) overlays.push(asset);
    } catch {
      // Skip failing overlay cleanly rather than blocking export
    }
  }

  const clips: ClipExportConfig[] = project.clips.map((c) => {
    const trackMuted = Boolean(project.tracks[c.track]?.muted);
    return {
      clipId: c.id,
      track: c.track,
      kind: c.kind,
      startTime: Number(c.start.toFixed(3)),
      endTime: Number((c.start + c.duration).toFixed(3)),
      trimStart: Number((c.trimStart || 0).toFixed(3)),
      speed: Number(Math.max(0.25, Math.min(4, c.speed || 1)).toFixed(2)),
      volume: Number(Math.max(0, Math.min(2, c.volume ?? 1)).toFixed(2)),
      muted: Boolean(c.muted || trackMuted),
      fadeIn: Number(Math.max(0, Math.min(2, c.fadeIn || 0)).toFixed(2)),
      fadeOut: Number(Math.max(0, Math.min(2, c.fadeOut || 0)).toFixed(2)),
    };
  });

  return {
    aspectRatio: project.aspectRatio,
    width,
    height,
    fps: project.fps,
    duration: Number(totalDuration.toFixed(3)),
    clips,
    textOverlays: overlays,
  };
}

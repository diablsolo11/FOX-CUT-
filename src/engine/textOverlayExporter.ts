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

export interface ExportOverlayBundle {
  manifest: ProjectExportConfig;
  /** Pre-rendered transparent overlay canvases keyed by clipId for zero-allocation export blitting. */
  bitmapCache: Map<string, HTMLCanvasElement>;
  /** Releases GPU backing memory for all cached overlay canvases. */
  dispose: () => void;
}

/**
 * Renders a single text overlay clip into an offscreen transparent canvas at full opacity
 * (static neutral state so entrance/exit animations can be applied cheaply via alpha/transform).
 */
function renderStaticTextOverlayCanvas(
  clip: TimelineClip,
  width: number,
  height: number,
  targetCanvas?: HTMLCanvasElement
): HTMLCanvasElement | null {
  if (clip.kind !== 'text' || !clip.text || !clip.text.content.trim()) {
    return null;
  }
  const canvas = targetCanvas || document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);

  // Sample midpoint of clip with neutral animation so entrance/exit fades don't dim the cached PNG
  const staticSampleTime = clip.start + clip.duration * 0.5;
  const neutralClip: TimelineClip = {
    ...clip,
    opacity: 1,
    text: {
      ...clip.text,
      animation: 'none',
    },
  };

  drawTextOverlay(ctx, neutralClip, staticSampleTime, width, height, false);
  return canvas;
}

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
  const canvas = renderStaticTextOverlayCanvas(clip, width, height);
  if (!canvas) return null;

  const pngDataUrl = canvas.toDataURL('image/png');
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

export interface PrepareOverlayOptions {
  maxCachedOverlays?: number;
  widthAlignment?: number;
  heightAlignment?: number;
}

/**
 * Builds the full export configuration manifest AND keeps pre-rendered transparent
 * overlay canvases cached in memory once before the export frame loop so the exporter
 * never re-shapes Arabic text, re-computes shadowBlur, or re-decodes PNGs per frame.
 */
export async function prepareExportTextOverlays(
  project: EditorProject,
  resolution: '720p' | '1080p' | '2k' = '1080p',
  targetFps: 30 | 60 = project.fps,
  options?: PrepareOverlayOptions
): Promise<ExportOverlayBundle> {
  await ensureOfflineArabicFontsLoaded();
  const { width, height } = getCanvasDimensions(
    project.aspectRatio,
    resolution,
    options?.widthAlignment ?? 2,
    options?.heightAlignment ?? 2
  );
  const totalDuration = getProjectDuration(project.clips);

  const textClips = project.clips.filter(
    (c) =>
      c.kind === 'text' &&
      c.text &&
      c.text.content.trim().length > 0 &&
      !project.tracks[c.track]?.hidden
  );

  const overlays: ExportOverlayAsset[] = [];
  const bitmapCache = new Map<string, HTMLCanvasElement>();

  // Adapt cached transparent canvas budget to device RAM tier to prevent GPU OOM
  const maxCachedOverlays = Math.max(8, Math.min(48, options?.maxCachedOverlays ?? 48));
  let reusableScratch: HTMLCanvasElement | null = null;

  for (const clip of textClips) {
    try {
      const anim = clip.text?.animation || 'none';
      const shouldCache =
        anim !== 'typewriter' && anim !== 'glitch' && bitmapCache.size < maxCachedOverlays;

      if (!shouldCache && !reusableScratch) {
        reusableScratch = document.createElement('canvas');
      }

      const canvas = renderStaticTextOverlayCanvas(
        clip,
        width,
        height,
        shouldCache ? undefined : reusableScratch || undefined
      );
      if (!canvas) continue;

      const pngDataUrl = canvas.toDataURL('image/png');
      overlays.push({
        clipId: clip.id,
        startTime: Number(clip.start.toFixed(3)),
        endTime: Number((clip.start + clip.duration).toFixed(3)),
        width,
        height,
        x: clip.x,
        y: clip.y,
        pngDataUrl,
      });

      if (shouldCache) {
        bitmapCache.set(clip.id, canvas);
      }
    } catch {
      // Skip failing overlay cleanly rather than blocking export
    }
  }

  if (reusableScratch) {
    reusableScratch.width = 1;
    reusableScratch.height = 1;
    reusableScratch = null;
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

  const manifest: ProjectExportConfig = {
    aspectRatio: project.aspectRatio,
    width,
    height,
    fps: targetFps,
    duration: Number(totalDuration.toFixed(3)),
    clips,
    textOverlays: overlays,
  };

  const dispose = () => {
    bitmapCache.forEach((canvas) => {
      canvas.width = 1;
      canvas.height = 1;
    });
    bitmapCache.clear();
  };

  return { manifest, bitmapCache, dispose };
}

/**
 * Builds only the serializable ProjectExportConfig manifest (disposing temporary canvases).
 */
export async function exportActiveTextOverlaysManifest(
  project: EditorProject,
  resolution: '720p' | '1080p' | '2k' = '1080p',
  targetFps: 30 | 60 = project.fps
): Promise<ProjectExportConfig> {
  const bundle = await prepareExportTextOverlays(project, resolution, targetFps);
  bundle.dispose();
  return bundle.manifest;
}

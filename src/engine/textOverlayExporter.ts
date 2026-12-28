import { FILTER_PRESETS } from '../data/presets';
import {
  AspectRatio,
  ClipExportConfig,
  EditorProject,
  ExportEffectSpanConfig,
  ExportOverlayAsset,
  ExportTransitionConfig,
  ProjectExportConfig,
  TimelineClip,
} from '../types/editor';
import { ensureOfflineArabicFontsLoaded } from './arabicFonts';
import { drawStickerOverlay, drawTextOverlay, MediaCache, scaleFilterCss } from './canvasRenderer';
import { getCanvasDimensions, getProjectDuration } from './mediaUtils';

const FILTER_MAP = new Map(FILTER_PRESETS.map((f) => [f.id, f]));

export interface ExportOverlayBundle {
  manifest: ProjectExportConfig;
  /** Pre-rendered transparent text overlay canvases keyed by clipId for zero-allocation export blitting. */
  bitmapCache: Map<string, HTMLCanvasElement>;
  /** Pre-rendered transparent sticker overlay canvases keyed by clipId for zero-allocation export blitting. */
  stickerBitmapCache: Map<string, HTMLCanvasElement>;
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
 * Renders a single sticker overlay clip (built-in vector, emoji, or custom transparent PNG)
 * into an offscreen transparent canvas once before the export frame loop.
 */
function renderStaticStickerOverlayCanvas(
  clip: TimelineClip,
  width: number,
  height: number,
  mediaCache?: MediaCache,
  targetCanvas?: HTMLCanvasElement
): HTMLCanvasElement | null {
  if (clip.kind !== 'sticker' || !clip.sticker) {
    return null;
  }
  const canvas = targetCanvas || document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);

  const staticSampleTime = clip.start + clip.duration * 0.5;
  const neutralClip: TimelineClip = {
    ...clip,
    opacity: 1,
    sticker: {
      ...clip.sticker,
      animation: 'none',
    },
  };

  drawStickerOverlay(ctx, neutralClip, staticSampleTime, width, height, false, mediaCache);
  return canvas;
}

/**
 * Ensures any custom PNG sticker image is decoded before pre-rendering into the export cache.
 */
async function ensureCustomStickerImagesLoaded(
  stickerClips: TimelineClip[],
  mediaCache?: MediaCache
): Promise<void> {
  const loaders: Promise<void>[] = [];
  for (const clip of stickerClips) {
    const src = clip.sticker?.customImageSrc;
    if (!src) continue;
    const existing = mediaCache?.images.get(src);
    if (existing && existing.complete && existing.naturalWidth > 0) continue;

    loaders.push(
      new Promise<void>((resolve) => {
        const img = existing || new Image();
        img.crossOrigin = 'anonymous';
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          if (mediaCache && img.naturalWidth > 0) {
            mediaCache.images.set(src, img);
          }
          resolve();
        };
        img.onload = done;
        img.onerror = done;
        window.setTimeout(done, 1500);
        if (!existing) img.src = src;
        if (img.complete && img.naturalWidth > 0) done();
      })
    );
  }
  if (loaders.length > 0) {
    await Promise.all(loaders);
  }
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
    kind: 'text',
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
  mediaCache?: MediaCache;
}

/**
 * Builds the full export configuration manifest (clips + filters + adjustments + transitions +
 * timeline effects + pre-rendered text & sticker PNG overlays) AND keeps transparent overlay
 * canvases cached in memory once before the export frame loop (within device RAM limits).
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

  const stickerClips = project.clips.filter(
    (c) => c.kind === 'sticker' && c.sticker && !project.tracks[c.track]?.hidden
  );

  if (stickerClips.length > 0) {
    await ensureCustomStickerImagesLoaded(stickerClips, options?.mediaCache);
  }

  const textOverlays: ExportOverlayAsset[] = [];
  const stickerOverlays: ExportOverlayAsset[] = [];
  const bitmapCache = new Map<string, HTMLCanvasElement>();
  const stickerBitmapCache = new Map<string, HTMLCanvasElement>();

  // Adapt total cached transparent canvas budget to device RAM tier to prevent GPU OOM
  const maxCachedOverlays = Math.max(8, Math.min(48, options?.maxCachedOverlays ?? 48));
  let totalCachedCount = 0;
  let manifestDataBytes = 0;
  const MAX_MANIFEST_PNG_BYTES = 7 * 1024 * 1024; // stay safely under 12MB Android bridge cap
  let reusableScratch: HTMLCanvasElement | null = null;

  // 1. Pre-render & cache Arabic/RTL text overlays
  for (const clip of textClips) {
    try {
      const anim = clip.text?.animation || 'none';
      const shouldCache =
        anim !== 'typewriter' && anim !== 'glitch' && totalCachedCount < maxCachedOverlays;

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

      if (manifestDataBytes < MAX_MANIFEST_PNG_BYTES) {
        const pngDataUrl = canvas.toDataURL('image/png');
        manifestDataBytes += pngDataUrl.length;
        textOverlays.push({
          clipId: clip.id,
          kind: 'text',
          startTime: Number(clip.start.toFixed(3)),
          endTime: Number((clip.start + clip.duration).toFixed(3)),
          width,
          height,
          x: clip.x,
          y: clip.y,
          pngDataUrl,
        });
      }

      if (shouldCache) {
        bitmapCache.set(clip.id, canvas);
        totalCachedCount++;
      }
    } catch {
      // Skip failing overlay cleanly rather than blocking export
    }
  }

  // 2. Pre-render & cache built-in vector, emoji, and custom PNG sticker overlays
  for (const clip of stickerClips) {
    try {
      const stType = clip.sticker?.stickerType;
      // Blinking REC/LIVE dot animates per frame; all others cache cleanly as static transparent PNGs
      const shouldCache =
        stType !== 'rec' && stType !== 'live' && totalCachedCount < maxCachedOverlays;

      if (!shouldCache && !reusableScratch) {
        reusableScratch = document.createElement('canvas');
      }

      const canvas = renderStaticStickerOverlayCanvas(
        clip,
        width,
        height,
        options?.mediaCache,
        shouldCache ? undefined : reusableScratch || undefined
      );
      if (!canvas) continue;

      if (manifestDataBytes < MAX_MANIFEST_PNG_BYTES) {
        const pngDataUrl = canvas.toDataURL('image/png');
        manifestDataBytes += pngDataUrl.length;
        stickerOverlays.push({
          clipId: clip.id,
          kind: 'sticker',
          startTime: Number(clip.start.toFixed(3)),
          endTime: Number((clip.start + clip.duration).toFixed(3)),
          width,
          height,
          x: clip.x,
          y: clip.y,
          pngDataUrl,
        });
      }

      if (shouldCache) {
        stickerBitmapCache.set(clip.id, canvas);
        totalCachedCount++;
      }
    } catch {
      // Skip failing sticker cleanly
    }
  }

  if (reusableScratch) {
    reusableScratch.width = 1;
    reusableScratch.height = 1;
    reusableScratch = null;
  }

  // 3. Serialize clip timings, audio, color filters/adjustments, and per-clip effects
  const clips: ClipExportConfig[] = project.clips.map((c) => {
    const trackMuted = Boolean(project.tracks[c.track]?.muted);
    const preset = c.filterId && c.filterId !== 'none' ? FILTER_MAP.get(c.filterId) : undefined;
    const base: ClipExportConfig = {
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

    if (c.kind === 'video' || c.kind === 'image') {
      const intensity = Math.round(Math.max(0, Math.min(100, c.filterIntensity ?? 100)));
      base.filterId = c.filterId || 'none';
      base.filterIntensity = intensity;
      if (preset && preset.cssFilter !== 'none' && intensity > 0) {
        base.filterCss = scaleFilterCss(preset.cssFilter, intensity);
        if (preset.tintColor) base.tintColor = preset.tintColor;
        if (preset.tintAlpha) {
          base.tintAlpha = Number((preset.tintAlpha * (intensity / 100)).toFixed(3));
        }
      }
      base.adjustments = {
        brightness: c.adjustments.brightness || 0,
        contrast: c.adjustments.contrast || 0,
        saturation: c.adjustments.saturation || 0,
        exposure: c.adjustments.exposure || 0,
        highlights: c.adjustments.highlights || 0,
        shadows: c.adjustments.shadows || 0,
        sharpness: c.adjustments.sharpness || 0,
        warmth: c.adjustments.warmth || 0,
        blur: c.adjustments.blur || 0,
        vignette: c.adjustments.vignette || 0,
        hue: c.adjustments.hue || 0,
        fade: c.adjustments.fade || 0,
      };
      if (c.effectId && c.effectId !== 'none') {
        base.effectId = c.effectId;
        base.effectIntensity = Math.round(c.effectIntensity ?? 75);
      }
      if (c.transitionIn && c.transitionIn !== 'none') {
        base.transitionIn = c.transitionIn;
        base.transitionDuration = Number(Math.max(0.2, Math.min(1.5, c.transitionDuration || 0.5)).toFixed(2));
      }
    } else if (c.kind === 'effect' && c.effectId && c.effectId !== 'none') {
      base.effectId = c.effectId;
      base.effectIntensity = Math.round(c.effectIntensity ?? 75);
    }

    return base;
  });

  // 4. Serialize transitions between adjacent main-track video clips (preserving monotonic PTS)
  const transitions: ExportTransitionConfig[] = [];
  const mainVideoClips = project.clips
    .filter((c) => c.track === 'video')
    .sort((a, b) => a.start - b.start);

  for (let i = 1; i < mainVideoClips.length; i++) {
    const prev = mainVideoClips[i - 1];
    const curr = mainVideoClips[i];
    if (curr.transitionIn && curr.transitionIn !== 'none') {
      transitions.push({
        fromClipId: prev.id,
        toClipId: curr.id,
        type: curr.transitionIn,
        duration: Number(
          Math.min(
            Math.max(0.2, Math.min(1.5, curr.transitionDuration || 0.5)),
            curr.duration * 0.5
          ).toFixed(3)
        ),
        cutTime: Number(curr.start.toFixed(3)),
      });
    }
  }

  // 5. Serialize timeline effect spans & per-clip effects
  const effects: ExportEffectSpanConfig[] = [];
  project.clips.forEach((c) => {
    if (project.tracks[c.track]?.hidden) return;
    if (c.effectId && c.effectId !== 'none') {
      effects.push({
        clipId: c.id,
        effectId: c.effectId,
        intensity: Math.round(Math.max(0, Math.min(100, c.effectIntensity ?? 75))),
        startTime: Number(c.start.toFixed(3)),
        endTime: Number((c.start + c.duration).toFixed(3)),
      });
    }
  });

  const manifest: ProjectExportConfig = {
    aspectRatio: project.aspectRatio,
    width,
    height,
    fps: targetFps,
    duration: Number(totalDuration.toFixed(3)),
    clips,
    textOverlays,
    stickerOverlays,
    transitions,
    effects,
  };

  const dispose = () => {
    bitmapCache.forEach((canvas) => {
      canvas.width = 1;
      canvas.height = 1;
    });
    bitmapCache.clear();
    stickerBitmapCache.forEach((canvas) => {
      canvas.width = 1;
      canvas.height = 1;
    });
    stickerBitmapCache.clear();
  };

  return { manifest, bitmapCache, stickerBitmapCache, dispose };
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

import { FILTER_PRESETS } from '../data/presets';
import { EditorProject, TimelineClip } from '../types/editor';
import { getCanvasFontStack, resolveTextDirection } from './arabicFonts';

export interface MediaCache {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
}

export interface RenderOptions {
  selectedClipId?: string | null;
  showGuides?: boolean;
  isExporting?: boolean;
  snapGuideX?: boolean;
  snapGuideY?: boolean;
  /** Pre-rendered transparent text overlay bitmaps keyed by clipId for fast zero-allocation export blitting. */
  cachedTextOverlays?: Map<string, HTMLCanvasElement | HTMLImageElement>;
  /** Pre-rendered transparent sticker overlay bitmaps keyed by clipId for fast zero-allocation export blitting. */
  cachedStickerOverlays?: Map<string, HTMLCanvasElement | HTMLImageElement>;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function easeInOutQuad(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

function easeOutBounce(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x - 1.5 / d1) * (x - 1.5 / d1) + 0.75;
  if (x < 2.5 / d1) return n1 * (x - 2.25 / d1) * (x - 2.25 / d1) + 0.9375;
  return n1 * (x - 2.625 / d1) * (x - 2.625 / d1) + 0.984375;
}

const FILTER_PRESET_MAP = new Map(FILTER_PRESETS.map((f) => [f.id, f]));

/**
 * Mathematically interpolates a preset CSS filter string by intensity (0..100%).
 * 0% returns 'none', 100% returns the full preset strength.
 */
export function scaleFilterCss(cssFilter: string, intensityPct = 100): string {
  const k = Math.max(0, Math.min(1, intensityPct / 100));
  if (!cssFilter || cssFilter === 'none' || k <= 0.005) return 'none';
  if (k >= 0.995) return cssFilter;
  return cssFilter.replace(
    /(brightness|contrast|saturate|sepia|grayscale|hue-rotate)\(([-+]?[\d.]+)(deg|%)?\)/g,
    (_match, fn: string, numStr: string, unit?: string) => {
      const val = parseFloat(numStr);
      if (!Number.isFinite(val)) return _match;
      const neutral = fn === 'brightness' || fn === 'contrast' || fn === 'saturate' ? 1 : 0;
      const scaled = neutral + (val - neutral) * k;
      if (fn === 'hue-rotate') {
        return `${fn}(${Math.round(scaled)}${unit || 'deg'})`;
      }
      return `${fn}(${scaled.toFixed(2)}${unit || ''})`;
    }
  );
}

function buildFilterString(clip: TimelineClip): {
  filter: string;
  tintColor?: string;
  tintAlpha?: number;
  vignette: number;
  fade: number;
  highlights: number;
  shadows: number;
  sharpness: number;
} {
  const adj = clip.adjustments;
  const preset =
    clip.filterId === 'none' ? undefined : FILTER_PRESET_MAP.get(clip.filterId);
  const filterIntensity = Math.max(0, Math.min(100, clip.filterIntensity ?? 100));
  const scaledPresetCss =
    preset && preset.cssFilter !== 'none'
      ? scaleFilterCss(preset.cssFilter, filterIntensity)
      : 'none';
  const scaledTintAlpha =
    preset?.tintAlpha && filterIntensity > 0
      ? Number((preset.tintAlpha * (filterIntensity / 100)).toFixed(3))
      : undefined;

  // Fast path: skip array allocation when untouched
  const retouch = clip.retouch || 0;
  const isHd = Boolean(clip.videoQualityHd);
  const fxId = clip.effectId || 'none';
  const fxIntensity = Math.max(0, Math.min(1, (clip.effectIntensity ?? 75) / 100));
  const exposure = adj.exposure || 0;
  const highlights = adj.highlights || 0;
  const shadows = adj.shadows || 0;
  const sharpness = adj.sharpness || 0;
  if (
    scaledPresetCss === 'none' &&
    adj.brightness === 0 &&
    adj.contrast === 0 &&
    adj.saturation === 0 &&
    exposure === 0 &&
    highlights === 0 &&
    shadows === 0 &&
    sharpness === 0 &&
    adj.warmth === 0 &&
    (!adj.hue || adj.hue === 0) &&
    adj.blur === 0 &&
    retouch === 0 &&
    !isHd &&
    fxId !== 'noir-grain' &&
    fxId !== 'soft-focus' &&
    fxId !== 'duotone-red'
  ) {
    return {
      filter: 'none',
      tintColor: scaledTintAlpha ? preset?.tintColor : undefined,
      tintAlpha: scaledTintAlpha,
      vignette: adj.vignette || 0,
      fade: adj.fade || 0,
      highlights: 0,
      shadows: 0,
      sharpness: 0,
    };
  }

  const parts: string[] = [];

  if (scaledPresetCss !== 'none') {
    parts.push(scaledPresetCss);
  }

  // Exposure scales luminance perceptually (like stops); highlights/shadows/sharpness refine tone & clarity
  const exposureFactor = exposure !== 0 ? Math.pow(2, exposure / 110) : 1;
  const brightnessVal =
    (1 + adj.brightness / 100 + retouch * 0.0014 + (isHd ? 0.03 : 0) + (shadows * 0.0022) + (highlights * 0.0012)) *
    exposureFactor;
  const contrastVal =
    1 +
    adj.contrast / 100 +
    (isHd ? 0.18 : 0) -
    retouch * 0.0008 +
    sharpness * 0.0026 +
    (highlights - shadows) * 0.0015;
  const saturateVal =
    1 + adj.saturation / 100 + (isHd ? 0.14 : 0) + retouch * 0.0006 + sharpness * 0.0008;

  if (Math.abs(brightnessVal - 1) > 0.01) parts.push(`brightness(${Math.max(0.25, Math.min(2.6, brightnessVal)).toFixed(2)})`);
  if (Math.abs(contrastVal - 1) > 0.01) parts.push(`contrast(${Math.max(0.2, Math.min(2.4, contrastVal)).toFixed(2)})`);
  if (Math.abs(saturateVal - 1) > 0.01) parts.push(`saturate(${Math.max(0, Math.min(2.6, saturateVal)).toFixed(2)})`);
  if (adj.warmth > 0) parts.push(`sepia(${(adj.warmth / 140).toFixed(2)})`);
  if (adj.warmth < 0) parts.push(`hue-rotate(${Math.round(adj.warmth * 0.25)}deg)`);
  if (adj.hue && adj.hue !== 0) parts.push(`hue-rotate(${Math.round(adj.hue)}deg)`);
  const totalBlur =
    adj.blur +
    (retouch > 20 ? retouch * 0.012 : 0) +
    (fxId === 'soft-focus' ? Math.max(0.4, 3.2 * fxIntensity) : 0);
  if (totalBlur > 0.05) parts.push(`blur(${totalBlur.toFixed(1)}px)`);
  if (fxId === 'noir-grain') parts.push('grayscale(1) contrast(1.22)');
  if (fxId === 'duotone-red') parts.push('grayscale(1) contrast(1.24)');

  return {
    filter: parts.length > 0 ? parts.join(' ') : 'none',
    tintColor: scaledTintAlpha ? preset?.tintColor : undefined,
    tintAlpha: scaledTintAlpha,
    vignette: adj.vignette || 0,
    fade: adj.fade || 0,
    highlights,
    shadows,
    sharpness,
  };
}

function getCroppedSourceRect(srcW: number, srcH: number, crop?: TimelineClip['crop']) {
  if (!crop) return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  const l = Math.max(0, Math.min(45, crop.left || 0)) / 100;
  const r = Math.max(0, Math.min(45, crop.right || 0)) / 100;
  const t = Math.max(0, Math.min(45, crop.top || 0)) / 100;
  const b = Math.max(0, Math.min(45, crop.bottom || 0)) / 100;
  if (l === 0 && r === 0 && t === 0 && b === 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  }
  const sx = Math.round(srcW * l);
  const sy = Math.round(srcH * t);
  const sw = Math.max(4, Math.round(srcW * Math.max(0.08, 1 - l - r)));
  const sh = Math.max(4, Math.round(srcH * Math.max(0.08, 1 - t - b)));
  return { sx, sy, sw, sh };
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 177;
    const b = parseInt(clean[2] + clean[2], 16) || 64;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [Number.isFinite(r) ? r : 0, Number.isFinite(g) ? g : 177, Number.isFinite(b) ? b : 64];
  }
  return [0, 177, 64];
}

const chromaCanvasCache = new Map<
  string,
  { canvas: HTMLCanvasElement; sig: string; lastMs: number }
>();

function applyChromaKeyIfNeeded(
  clip: TimelineClip,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  isExporting: boolean
): { drawable: CanvasImageSource; sx: number; sy: number; sw: number; sh: number } {
  const ck = clip.chromaKey;
  if (!ck || !ck.enabled) {
    return { drawable: source, sx, sy, sw, sh };
  }

  const maxSide = isExporting ? 960 : 380;
  const scale = Math.min(1, maxSide / Math.max(1, Math.max(sw, sh)));
  const cw = Math.max(4, Math.round(sw * scale));
  const ch = Math.max(4, Math.round(sh * scale));

  const sig = `${ck.color}|${ck.threshold}|${ck.softness}|${sx},${sy},${sw},${sh}|${cw}x${ch}`;
  const now = performance.now();
  const cached = chromaCanvasCache.get(clip.id);
  const refreshInterval = clip.kind === 'video' ? (isExporting ? 0 : 85) : Infinity;

  if (cached && cached.sig === sig && now - cached.lastMs < refreshInterval) {
    return { drawable: cached.canvas, sx: 0, sy: 0, sw: cw, sh: ch };
  }

  const canvas = cached ? cached.canvas : document.createElement('canvas');
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const cctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!cctx) {
    return { drawable: source, sx, sy, sw, sh };
  }

  try {
    cctx.clearRect(0, 0, cw, ch);
    cctx.drawImage(source, sx, sy, sw, sh, 0, 0, cw, ch);
    const imgData = cctx.getImageData(0, 0, cw, ch);
    const d = imgData.data;

    const [kr, kg, kb] = parseHexColor(ck.color || '#00b140');
    const thresh = Math.max(0.05, Math.min(0.95, (ck.threshold ?? 38) / 100));
    const soft = Math.max(0.02, Math.min(0.45, (ck.softness ?? 14) / 100));
    const isLumaDark = kr + kg + kb < 60;
    const isLumaBright = kr > 225 && kg > 225 && kb > 225;

    // Precompute thresholds in squared / normalized Euclidean RGB space
    const tLow = thresh * (isLumaDark || isLumaBright ? 255 : 220);
    const tHigh = tLow + soft * 180;
    const invSpan = 1 / Math.max(1, tHigh - tLow);

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      let dist: number;
      if (isLumaDark) {
        dist = 0.299 * r + 0.587 * g + 0.114 * b;
      } else if (isLumaBright) {
        dist = 255 - (0.299 * r + 0.587 * g + 0.114 * b);
      } else {
        const dr = r - kr;
        const dg = g - kg;
        const db = b - kb;
        dist = Math.sqrt(dr * dr * 0.85 + dg * dg * 1.15 + db * db * 0.9);
      }

      if (dist <= tLow) {
        d[i + 3] = 0;
      } else if (dist < tHigh) {
        const alphaRatio = (dist - tLow) * invSpan;
        d[i + 3] = Math.round(d[i + 3] * alphaRatio);
      }
    }

    cctx.putImageData(imgData, 0, 0);
    if (chromaCanvasCache.size > 24 && !cached) {
      const firstKey = chromaCanvasCache.keys().next().value;
      if (firstKey) chromaCanvasCache.delete(firstKey);
    }
    chromaCanvasCache.set(clip.id, { canvas, sig, lastMs: now });
    return { drawable: canvas, sx: 0, sy: 0, sw: cw, sh: ch };
  } catch {
    return { drawable: source, sx, sy, sw, sh };
  }
}

const lastVideoFrameCache = new WeakMap<
  HTMLVideoElement,
  { canvas: HTMLCanvasElement; lastCapturedMs: number }
>();

function captureVideoFallbackFrame(video: HTMLVideoElement) {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0 || video.seeking) {
    return;
  }
  const now = performance.now();
  const existing = lastVideoFrameCache.get(video);
  if (existing && now - existing.lastCapturedMs < 180) return;

  const targetW = Math.min(640, video.videoWidth);
  const targetH = Math.max(2, Math.round((targetW / video.videoWidth) * video.videoHeight));
  const canvas = existing ? existing.canvas : document.createElement('canvas');
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const cctx = canvas.getContext('2d');
  if (cctx) {
    try {
      cctx.drawImage(video, 0, 0, targetW, targetH);
      lastVideoFrameCache.set(video, { canvas, lastCapturedMs: now });
    } catch {
      // ignore transient decode errors
    }
  }
}

function resolveDrawableSource(
  clip: TimelineClip,
  mediaCache: MediaCache
): { drawable: CanvasImageSource; srcW: number; srcH: number } | null {
  if (clip.kind === 'video') {
    const video = mediaCache.videos.get(clip.src || '');
    if (video) {
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        captureVideoFallbackFrame(video);
        return { drawable: video, srcW: video.videoWidth, srcH: video.videoHeight };
      }
      // Mid-seek or Android MediaCodec momentary stall: draw last clean frame instead of flashing black!
      const cached = lastVideoFrameCache.get(video);
      if (cached && cached.canvas.width > 0) {
        return { drawable: cached.canvas, srcW: cached.canvas.width, srcH: cached.canvas.height };
      }
    }
    // Fallback to clip thumbnail while first video frame decodes
    if (clip.thumbnail) {
      let thumbImg = mediaCache.images.get(clip.thumbnail);
      if (!thumbImg) {
        thumbImg = new Image();
        thumbImg.src = clip.thumbnail;
        mediaCache.images.set(clip.thumbnail, thumbImg);
      }
      if (thumbImg.complete && thumbImg.naturalWidth > 0) {
        return { drawable: thumbImg, srcW: thumbImg.naturalWidth, srcH: thumbImg.naturalHeight };
      }
    }
    return null;
  }

  const img = mediaCache.images.get(clip.src || '');
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  return { drawable: img, srcW: img.naturalWidth, srcH: img.naturalHeight };
}

function applyMaskClip(
  ctx: CanvasRenderingContext2D,
  drawW: number,
  drawH: number,
  mask?: TimelineClip['mask']
) {
  if (!mask || mask.shape === 'none') return;
  const s = Math.max(0.25, Math.min(1.5, mask.scale ?? 0.85));
  const minD = Math.min(drawW, drawH) * s;

  ctx.beginPath();
  if (mask.shape === 'circle') {
    ctx.arc(0, 0, minD * 0.46, 0, Math.PI * 2);
  } else if (mask.shape === 'rect') {
    const rw = drawW * 0.78 * s;
    const rh = drawH * 0.78 * s;
    drawRoundedRect(ctx, -rw / 2, -rh / 2, rw, rh, Math.min(rw, rh) * 0.14);
  } else if (mask.shape === 'cinema') {
    const rh = drawH * 0.56 * s;
    ctx.rect(-drawW / 2, -rh / 2, drawW, rh);
  } else if (mask.shape === 'split-h') {
    ctx.rect(-drawW / 2, -drawH * 0.48 * s, drawW, drawH * 0.48 * s);
  } else if (mask.shape === 'split-v') {
    ctx.rect(-drawW * 0.48 * s, -drawH / 2, drawW * 0.48 * s, drawH);
  } else if (mask.shape === 'heart') {
    const r = minD * 0.25;
    ctx.moveTo(0, r * 1.75);
    ctx.bezierCurveTo(-r * 2.25, r * 0.28, -r * 2.1, -r * 1.8, 0, -r * 0.52);
    ctx.bezierCurveTo(r * 2.1, -r * 1.8, r * 2.25, r * 0.28, 0, r * 1.75);
  } else if (mask.shape === 'star') {
    const outerR = minD * 0.48;
    const innerR = outerR * 0.44;
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  ctx.clip();
}

const blurredBackdropCache = new Map<
  string,
  { canvas: HTMLCanvasElement; lastUpdatedMs: number; srcKey: string }
>();

const stickerImageCache = new Map<string, HTMLImageElement>();
let effectScratchCanvas: HTMLCanvasElement | null = null;

/**
 * Releases GPU backing buffers for offscreen canvases belonging to deleted/inactive clips.
 * Call when clips are deleted or projects switch to prevent OOM on low/mid-tier Android devices.
 */
export function pruneRendererCaches(activeClipIds: Set<string>, activeImageSrcs?: Set<string>): void {
  chromaCanvasCache.forEach((entry, clipId) => {
    if (!activeClipIds.has(clipId)) {
      entry.canvas.width = 1;
      entry.canvas.height = 1;
      chromaCanvasCache.delete(clipId);
    }
  });
  blurredBackdropCache.forEach((entry, clipId) => {
    if (!activeClipIds.has(clipId)) {
      entry.canvas.width = 1;
      entry.canvas.height = 1;
      blurredBackdropCache.delete(clipId);
    }
  });
  if (activeImageSrcs) {
    stickerImageCache.forEach((_img, src) => {
      if (!activeImageSrcs.has(src)) {
        stickerImageCache.delete(src);
      }
    });
  }
  if (activeClipIds.size === 0 && effectScratchCanvas) {
    effectScratchCanvas.width = 1;
    effectScratchCanvas.height = 1;
    effectScratchCanvas = null;
  }
}

function drawCanvasBackdrop(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  coverW: number,
  coverH: number,
  width: number,
  height: number,
  extraAlpha: number,
  isExporting = false
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
  const bgMode = clip.canvasBg || 'black';
  if (bgMode === 'blur') {
    if (isExporting) {
      ctx.filter = 'blur(26px) brightness(0.65)';
      ctx.drawImage(source, sx, sy, sw, sh, (width - coverW) / 2, (height - coverH) / 2, coverW, coverH);
      ctx.filter = 'none';
    } else {
      // Fast cached downscaled offscreen blur canvas (~160px wide) so 9:16 blur runs at locked 60fps
      const now = performance.now();
      const cacheKey = clip.id;
      const srcKey = `${clip.src || ''}|${sx},${sy},${sw},${sh}`;
      let entry = blurredBackdropCache.get(cacheKey);
      const staleMs = clip.kind === 'video' ? 95 : Infinity;

      if (!entry || entry.srcKey !== srcKey || now - entry.lastUpdatedMs >= staleMs) {
        const tinyW = 160;
        const tinyH = Math.max(2, Math.round((height / Math.max(1, width)) * tinyW));
        const off = entry ? entry.canvas : document.createElement('canvas');
        if (off.width !== tinyW || off.height !== tinyH) {
          off.width = tinyW;
          off.height = tinyH;
        }
        const octx = off.getContext('2d');
        if (octx) {
          const scaleX = tinyW / width;
          const scaleY = tinyH / height;
          octx.clearRect(0, 0, tinyW, tinyH);
          octx.filter = 'blur(8px) brightness(0.65)';
          octx.drawImage(
            source,
            sx,
            sy,
            sw,
            sh,
            ((width - coverW) / 2) * scaleX,
            ((height - coverH) / 2) * scaleY,
            coverW * scaleX,
            coverH * scaleY
          );
          octx.filter = 'none';
          if (blurredBackdropCache.size > 16 && !entry) {
            const firstKey = blurredBackdropCache.keys().next().value;
            if (firstKey) blurredBackdropCache.delete(firstKey);
          }
          entry = { canvas: off, lastUpdatedMs: now, srcKey };
          blurredBackdropCache.set(cacheKey, entry);
        }
      }

      if (entry && entry.canvas.width > 0) {
        ctx.drawImage(entry.canvas, 0, 0, width, height);
      } else {
        ctx.fillStyle = '#09090b';
        ctx.fillRect(0, 0, width, height);
      }
    }
  } else if (bgMode === 'white') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);
  } else if (bgMode === 'redfox') {
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, '#2a0b12');
    g.addColorStop(1, '#0b0a0e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (bgMode === 'custom' && clip.customBgColor) {
    ctx.fillStyle = clip.customBgColor;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function drawClipEffectsOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  width: number,
  height: number,
  extraAlpha: number
) {
  const fx = clip.effectId || 'none';
  if (fx === 'none') return;
  const intensity = Math.max(0.15, Math.min(1, (clip.effectIntensity ?? 75) / 100));

  ctx.save();
  if (fx === 'cinema-bars') {
    const barH = Math.round(height * 0.11 * intensity);
    ctx.fillStyle = '#000000';
    ctx.globalAlpha = extraAlpha;
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
  } else if (fx === 'vhs') {
    ctx.globalAlpha = 0.16 * intensity * extraAlpha;
    ctx.fillStyle = '#ffffff';
    const step = Math.max(4, Math.round(height / 140));
    for (let y = 0; y < height; y += step * 2) {
      ctx.fillRect(0, y, width, 1);
    }
    const barY = ((localTime * 190) % (height + 80)) - 40;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.fillRect(0, barY, width, height * 0.015);
  } else if (fx === 'glitch') {
    const bandY = ((localTime * 520) % height);
    ctx.globalAlpha = 0.25 * intensity * extraAlpha;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, bandY, width, height * 0.025);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, (bandY + height * 0.33) % height, width, height * 0.018);
  } else if (fx === 'flash') {
    const pulse = Math.max(0, Math.sin(localTime * 10));
    if (pulse > 0.72) {
      ctx.globalAlpha = (pulse - 0.72) * 1.4 * intensity * extraAlpha;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
  } else if (fx === 'vignette-dark') {
    const grad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.22,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.68
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(0.75 * intensity * extraAlpha).toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (fx === 'neon-glow') {
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, `rgba(168, 85, 247, ${(0.22 * intensity * extraAlpha).toFixed(2)})`);
    g.addColorStop(1, `rgba(6, 182, 212, ${(0.22 * intensity * extraAlpha).toFixed(2)})`);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (fx === 'warm-halation') {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.35, 0, width * 0.5, height * 0.5, Math.max(width, height) * 0.65);
    g.addColorStop(0, `rgba(251, 146, 60, ${(0.24 * intensity * extraAlpha).toFixed(2)})`);
    g.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (fx === 'noir-grain') {
    ctx.globalAlpha = 0.08 * intensity * extraAlpha;
    for (let i = 0; i < 45; i++) {
      const gx = ((Math.sin(localTime * 31.7 + i * 19.3) * 0.5 + 0.5) * width);
      const gy = ((Math.cos(localTime * 27.1 + i * 11.9) * 0.5 + 0.5) * height);
      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
      ctx.fillRect(gx, gy, 2, 2);
    }
  } else if (fx === 'retro-grain') {
    // Lightweight warm analog film grain + subtle warm corner wash (zero pixel readback)
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = `rgba(217, 165, 102, ${(0.18 * intensity * extraAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.14 * intensity * extraAlpha;
    const speckSize = Math.max(1.5, Math.round(Math.min(width, height) * 0.0028));
    for (let i = 0; i < 64; i++) {
      const gx = (Math.sin(localTime * 29.3 + i * 17.7) * 0.5 + 0.5) * width;
      const gy = (Math.cos(localTime * 23.9 + i * 13.1) * 0.5 + 0.5) * height;
      ctx.fillStyle = i % 3 === 0 ? '#fef3c7' : i % 3 === 1 ? '#1c1917' : '#d6d3d1';
      ctx.fillRect(gx, gy, speckSize, speckSize);
    }
    if (Math.sin(localTime * 7.3) > 0.86) {
      const scratchX = ((Math.sin(localTime * 11.2) * 0.5 + 0.5) * width);
      ctx.globalAlpha = 0.12 * intensity * extraAlpha;
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(scratchX, 0, 1.5, height);
    }
  } else if (fx === 'film-burn') {
    ctx.globalCompositeOperation = 'screen';
    const sweep = 0.25 + Math.sin(localTime * 1.9) * 0.2;
    const g = ctx.createRadialGradient(
      width * sweep,
      height * 0.18,
      0,
      width * sweep,
      height * 0.28,
      Math.max(width, height) * 0.72
    );
    g.addColorStop(0, `rgba(255, 165, 64, ${(0.52 * intensity * extraAlpha).toFixed(2)})`);
    g.addColorStop(0.45, `rgba(239, 68, 68, ${(0.34 * intensity * extraAlpha).toFixed(2)})`);
    g.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (fx === 'polaroid-glow') {
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      Math.min(width, height) * 0.1,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.7
    );
    g.addColorStop(0, `rgba(255, 244, 214, ${(0.22 * intensity * extraAlpha).toFixed(2)})`);
    g.addColorStop(1, 'rgba(255, 244, 214, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'source-over';
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.3,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(44, 28, 16, ${(0.36 * intensity * extraAlpha).toFixed(2)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  } else if (fx === 'duotone-red') {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(217, 43, 58, ${(0.42 * intensity * extraAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(38, 12, 24, ${(0.32 * intensity * extraAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function drawVisualClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number,
  mediaCache: MediaCache,
  extraAlpha = 1,
  offsetX = 0,
  offsetY = 0,
  extraScale = 1,
  extraRotation = 0,
  isSelected = false,
  isExporting = false
) {
  const resolved = resolveDrawableSource(clip, mediaCache);
  if (!resolved) return;

  const { drawable: rawSource, srcW: rawSrcW, srcH: rawSrcH } = resolved;
  const cropRect = getCroppedSourceRect(rawSrcW, rawSrcH, clip.crop);
  const keyed = applyChromaKeyIfNeeded(
    clip,
    rawSource,
    cropRect.sx,
    cropRect.sy,
    cropRect.sw,
    cropRect.sh,
    isExporting
  );
  const source = keyed.drawable;
  const { sx, sy, sw: srcW, sh: srcH } = keyed;

  const localTime = Math.max(0, time - clip.start);
  const rawProgress = Math.min(1, localTime / Math.max(0.01, clip.duration));
  const progress = clip.reversed ? 1 - rawProgress : rawProgress;

  // Ken Burns & camera motion presets
  let motionScale = clip.stabilize ? 1.07 : 1;
  let motionOffsetX = 0;
  let motionOffsetY = 0;
  let motionRot = 0;
  if (clip.motion === 'zoom-in') {
    motionScale *= 1 + 0.14 * progress;
  } else if (clip.motion === 'zoom-out') {
    motionScale *= 1.14 - 0.14 * progress;
  } else if (clip.motion === 'pan-left') {
    motionScale *= 1.12;
    motionOffsetX = width * (0.04 - 0.08 * progress);
  } else if (clip.motion === 'pan-right') {
    motionScale *= 1.12;
    motionOffsetX = width * (-0.04 + 0.08 * progress);
  } else if (clip.motion === 'pan-up') {
    motionScale *= 1.12;
    motionOffsetY = height * (0.04 - 0.08 * progress);
  } else if (clip.motion === 'pan-down') {
    motionScale *= 1.12;
    motionOffsetY = height * (-0.04 + 0.08 * progress);
  } else if (clip.motion === 'handheld') {
    motionScale *= 1.07;
    motionOffsetX = Math.sin(localTime * 2.1) * width * 0.012;
    motionOffsetY = Math.cos(localTime * 1.7) * height * 0.012;
    motionRot = Math.sin(localTime * 1.4) * 1.1;
  }

  // Video/Body effect motion modifiers
  const fx = clip.effectId || 'none';
  const fxIntensity = Math.max(0, Math.min(1, (clip.effectIntensity ?? 75) / 100));
  if (fx === 'slow-zoom') {
    motionScale *= 1 + 0.16 * progress * fxIntensity;
  } else if (fx === 'zoom-pulse') {
    motionScale *= 1 + Math.abs(Math.sin(localTime * 4.5)) * 0.08 * fxIntensity;
  } else if (fx === 'shake') {
    motionScale *= 1 + 0.05 * fxIntensity;
    motionOffsetX += Math.sin(localTime * 28) * width * 0.012 * fxIntensity;
    motionOffsetY += Math.cos(localTime * 23) * height * 0.01 * fxIntensity;
    motionRot += Math.sin(localTime * 19) * 1.4 * fxIntensity;
  } else if (fx === 'glitch') {
    if (Math.sin(localTime * 31) > 0.78) {
      motionOffsetX += Math.sin(localTime * 91) * width * 0.016 * fxIntensity;
    }
  }

  // Electronic Stabilization: dampens jitter/shake by 82% + counter-smooths micro drift inside crop margin
  if (clip.stabilize) {
    motionOffsetX *= 0.18;
    motionOffsetY *= 0.18;
    motionRot *= 0.15;
    motionOffsetX -= Math.sin(localTime * 1.2) * width * 0.002;
    motionOffsetY -= Math.cos(localTime * 0.9) * height * 0.002;
  }

  const canvasRatio = width / height;
  const srcRatio = srcW / srcH;

  // Cover-fit dimensions
  let coverW = width;
  let coverH = height;
  if (srcRatio > canvasRatio) {
    coverH = height;
    coverW = height * srcRatio;
  } else {
    coverW = width;
    coverH = width / srcRatio;
  }

  // Contain-fit dimensions (CapCut 9:16 default: fits full width cleanly without cropping!)
  let containW = width;
  let containH = height;
  if (srcRatio > canvasRatio) {
    containW = width;
    containH = width / srcRatio;
  } else {
    containH = height;
    containW = height * srcRatio;
  }

  const isContain = (clip.fitMode || 'contain') === 'contain';
  const drawW = isContain ? containW : coverW;
  const drawH = isContain ? containH : coverH;

  const { filter, tintColor, tintAlpha, vignette, fade, highlights, shadows, sharpness } = buildFilterString(clip);

  // Render backdrop whenever contain OR chromaKey OR zoomed/moved/masked/rotated
  const hasBackdropExposed =
    isContain ||
    Boolean(clip.chromaKey?.enabled) ||
    Math.abs(clip.scale - 1) > 0.01 ||
    Math.abs(clip.x - 0.5) > 0.004 ||
    Math.abs(clip.y - 0.5) > 0.004 ||
    Math.abs(clip.rotation) > 0.1 ||
    Boolean(clip.mask && clip.mask.shape !== 'none');

  if (hasBackdropExposed) {
    drawCanvasBackdrop(
      ctx,
      clip,
      rawSource,
      cropRect.sx,
      cropRect.sy,
      cropRect.sw,
      cropRect.sh,
      coverW,
      coverH,
      width,
      height,
      extraAlpha,
      isExporting
    );
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
  ctx.translate(clip.x * width + offsetX + motionOffsetX, clip.y * height + offsetY + motionOffsetY);
  ctx.rotate(((clip.rotation + extraRotation + motionRot) * Math.PI) / 180);
  const finalScale = clip.scale * motionScale * extraScale;
  ctx.scale(finalScale * (clip.flipH ? -1 : 1), finalScale * (clip.flipV ? -1 : 1));

  // Apply mask clip if set
  if (clip.mask && clip.mask.shape !== 'none') {
    applyMaskClip(ctx, drawW, drawH, clip.mask);
  }

  // Velocity-aware directional Motion Blur trail pass
  if ((clip.motionBlur || 0) > 5) {
    const mbAmt = Math.min(1, (clip.motionBlur || 0) / 100);
    let trailDx = Math.cos(localTime * 3.2) * 3.5;
    let trailDy = 0;
    if (clip.motion === 'pan-left') trailDx = -12;
    else if (clip.motion === 'pan-right') trailDx = 12;
    else if (clip.motion === 'pan-up') {
      trailDx = 0;
      trailDy = -12;
    } else if (clip.motion === 'pan-down') {
      trailDx = 0;
      trailDy = 12;
    } else if (clip.motion === 'handheld' || fx === 'shake') {
      trailDx = motionOffsetX * 0.45 + 6;
      trailDy = motionOffsetY * 0.45 + 2;
    } else if (clip.motion === 'zoom-in' || clip.motion === 'zoom-out') {
      trailDx = 0;
      trailDy = 0;
    }
    const stepX = trailDx * mbAmt;
    const stepY = trailDy * mbAmt;
    const zoomStep = (clip.motion === 'zoom-in' || clip.motion === 'zoom-out') ? 0.025 * mbAmt : 0;

    ctx.save();
    if (filter !== 'none') ctx.filter = filter;
    ctx.globalAlpha = Math.min(0.24, mbAmt * 0.24) * clip.opacity * extraAlpha;
    ctx.drawImage(
      source,
      sx,
      sy,
      srcW,
      srcH,
      (-drawW / 2) * (1 + zoomStep) - stepX,
      (-drawH / 2) * (1 + zoomStep) - stepY,
      drawW * (1 + zoomStep),
      drawH * (1 + zoomStep)
    );
    ctx.globalAlpha = Math.min(0.14, mbAmt * 0.14) * clip.opacity * extraAlpha;
    ctx.drawImage(
      source,
      sx,
      sy,
      srcW,
      srcH,
      (-drawW / 2) * (1 + zoomStep * 2) - stepX * 1.8,
      (-drawH / 2) * (1 + zoomStep * 2) - stepY * 1.8,
      drawW * (1 + zoomStep * 2),
      drawH * (1 + zoomStep * 2)
    );
    ctx.restore();
  }

  if (filter !== 'none') {
    ctx.filter = filter;
  }

  if (fx === 'mirror-split') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-drawW / 2, -drawH / 2, drawW / 2, drawH);
    ctx.clip();
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, -drawH / 2, drawW / 2, drawH);
    ctx.clip();
    ctx.scale(-1, 1);
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  } else {
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.filter = 'none';

  // Dedicated photo effects involving split layers (Prism Split & Chromatic Aberration)
  if (fx === 'prism-split') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.28 * fxIntensity * clip.opacity * extraAlpha;
    const shift = Math.max(8, drawW * 0.032 * fxIntensity);
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2 - shift, -drawH / 2 + shift * 0.4, drawW, drawH);
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2 + shift, -drawH / 2 - shift * 0.4, drawW, drawH);
    ctx.restore();
  } else if (fx === 'chromatic-ab') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.26 * fxIntensity * clip.opacity * extraAlpha;
    const abShift = Math.max(5, drawW * 0.018 * fxIntensity);
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2 - abShift, -drawH / 2, drawW, drawH);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2 + abShift, -drawH / 2, drawW, drawH);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  // Subtle film tint overlay
  if (tintColor && tintAlpha) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = tintColor;
    ctx.globalAlpha = tintAlpha * clip.opacity * extraAlpha * 2.2;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  // HD clarity micro-punch
  if (clip.videoQualityHd) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  // Retouch soft glow pass
  if ((clip.retouch || 0) > 10) {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(255, 224, 210, ${(((clip.retouch || 0) / 100) * 0.14).toFixed(3)})`;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  // Highlights & Shadows selective tonal passes (lightweight composite blending)
  if (Math.abs(highlights) > 2) {
    ctx.globalCompositeOperation = highlights > 0 ? 'screen' : 'multiply';
    ctx.fillStyle =
      highlights > 0
        ? `rgba(255, 252, 245, ${((highlights / 60) * 0.16).toFixed(3)})`
        : `rgba(195, 198, 206, ${((Math.abs(highlights) / 60) * 0.22).toFixed(3)})`;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }
  if (Math.abs(shadows) > 2) {
    ctx.globalCompositeOperation = shadows > 0 ? 'screen' : 'multiply';
    ctx.fillStyle =
      shadows > 0
        ? `rgba(68, 72, 86, ${((shadows / 60) * 0.34).toFixed(3)})`
        : `rgba(12, 14, 20, ${((Math.abs(shadows) / 60) * 0.28).toFixed(3)})`;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }
  // Crisp micro-clarity pass when Sharpness > 0 (avoids expensive per-pixel convolution on mobile)
  if (sharpness > 4) {
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = `rgba(128, 128, 128, 0)`;
    ctx.globalAlpha = Math.min(0.22, (sharpness / 100) * 0.2) * clip.opacity * extraAlpha;
    ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
  }

  // Matte fade lift
  if (fade > 0) {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(38, 36, 44, ${(fade / 100).toFixed(2)})`;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  ctx.restore();

  // Video/Photo effect overlays
  drawClipEffectsOverlay(ctx, clip, localTime, width, height, extraAlpha);

  // Cinematic vignette overlay
  if (vignette > 0) {
    ctx.save();
    const grad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.25,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${((vignette / 100) * 0.85 * extraAlpha).toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // CapCut-style crisp cyan selection outline around active video clip in preview (NEVER exported!)
  if (isSelected) {
    ctx.save();
    ctx.translate(clip.x * width + offsetX + motionOffsetX, clip.y * height + offsetY + motionOffsetY);
    ctx.rotate(((clip.rotation + extraRotation + motionRot) * Math.PI) / 180);
    const boxW = drawW * finalScale;
    const boxH = drawH * finalScale;
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(2.5, width * 0.0032);
    ctx.strokeRect(-boxW / 2 + 1.5, -boxH / 2 + 1.5, boxW - 3, boxH - 3);
    ctx.restore();
  }
}

function drawPipVisualClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number,
  mediaCache: MediaCache,
  isSelected: boolean,
  isExporting = false
) {
  const resolved = resolveDrawableSource(clip, mediaCache);
  if (!resolved) return;

  const { drawable: rawSource, srcW: rawSrcW, srcH: rawSrcH } = resolved;
  const cropRect = getCroppedSourceRect(rawSrcW, rawSrcH, clip.crop);
  const keyed = applyChromaKeyIfNeeded(
    clip,
    rawSource,
    cropRect.sx,
    cropRect.sy,
    cropRect.sw,
    cropRect.sh,
    isExporting
  );
  const source = keyed.drawable;
  const { sx, sy, sw: srcW, sh: srcH } = keyed;

  const localTime = Math.max(0, time - clip.start);
  const trDur = Math.min(clip.transitionDuration || 0.45, clip.duration * 0.4);
  const trP =
    clip.transitionIn !== 'none' && trDur > 0.01 && localTime < trDur
      ? easeOutCubic(localTime / trDur)
      : 1;

  let extraAlpha = 1;
  let extraScale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let extraRot = 0;

  if (trP < 1) {
    switch (clip.transitionIn) {
      case 'crossfade':
      case 'fade-black':
      case 'fade-white':
      case 'flash':
      case 'flash-red':
      case 'blur-dissolve':
        extraAlpha = trP;
        break;
      case 'zoom-in':
        extraAlpha = trP;
        extraScale = 0.55 + 0.45 * trP;
        break;
      case 'zoom-out':
        extraAlpha = trP;
        extraScale = 1.45 - 0.45 * trP;
        break;
      case 'slide-left':
      case 'push':
        offsetX = width * 0.42 * (1 - trP);
        extraAlpha = trP;
        break;
      case 'slide-right':
        offsetX = -width * 0.4 * (1 - trP);
        extraAlpha = trP;
        break;
      case 'slide-up':
        offsetY = height * 0.35 * (1 - trP);
        extraAlpha = trP;
        break;
      case 'slide-down':
        offsetY = -height * 0.35 * (1 - trP);
        extraAlpha = trP;
        break;
      case 'spin':
        extraAlpha = trP;
        extraScale = 0.7 + 0.3 * trP;
        extraRot = -(1 - trP) * 40;
        break;
      case 'shake':
        extraAlpha = Math.min(1, trP * 1.4);
        offsetX = Math.sin(localTime * 68) * width * 0.025 * (1 - trP);
        offsetY = Math.cos(localTime * 54) * height * 0.018 * (1 - trP);
        extraRot = Math.sin(localTime * 62) * 3.5 * (1 - trP);
        break;
      default:
        extraAlpha = trP;
        break;
    }
  }

  // Fit naturally inside canvas box before applying clip.scale
  const srcRatio = srcW / srcH;
  const baseShort = Math.min(width, height);
  let drawW = baseShort;
  let drawH = baseShort / srcRatio;
  if (drawH > height * 0.92) {
    drawH = height * 0.92;
    drawW = drawH * srcRatio;
  }

  const { filter, tintColor, tintAlpha } = buildFilterString(clip);
  const radius = ((clip.borderRadius ?? 22) / 1080) * Math.min(width, height);
  const hasKeyedBg = Boolean(clip.chromaKey?.enabled);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
  ctx.translate(clip.x * width + offsetX, clip.y * height + offsetY);
  ctx.rotate(((clip.rotation + extraRot) * Math.PI) / 180);
  const finalScale = clip.scale * extraScale;
  ctx.scale(finalScale * (clip.flipH ? -1 : 1), finalScale * (clip.flipV ? -1 : 1));

  // Subtle floating drop shadow for layered depth (omit dark backing fill when chroma key is active)
  if (!hasKeyedBg) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = Math.max(12, Math.min(width, height) * 0.028);
    ctx.shadowOffsetY = Math.max(4, Math.min(width, height) * 0.008);
    ctx.fillStyle = '#09090b';
    drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, radius);
    ctx.fill();
    ctx.restore();
  }

  // Clip rounded corners (or mask) and draw media
  ctx.save();
  if (clip.mask && clip.mask.shape !== 'none') {
    applyMaskClip(ctx, drawW, drawH, clip.mask);
  } else {
    drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, radius);
    ctx.clip();
  }

  if (filter !== 'none') {
    ctx.filter = filter;
  }
  ctx.drawImage(source, sx, sy, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.filter = 'none';

  if (tintColor && tintAlpha) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = tintColor;
    ctx.globalAlpha = tintAlpha * clip.opacity * extraAlpha * 2;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.restore();

  // Clean hairline border around PiP frame + corner resize handle when selected
  if (!hasKeyedBg || isSelected) {
    ctx.strokeStyle = isSelected ? '#f24957' : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = isSelected ? Math.max(3, width * 0.004) : Math.max(1.5, width * 0.002);
    if (isSelected) ctx.setLineDash([10, 6]);
    drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, radius);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (isSelected) {
    const handleR = Math.max(10, Math.min(width, height) * 0.018) / Math.max(0.35, finalScale);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2.5, width * 0.003) / Math.max(0.35, finalScale);
    ctx.beginPath();
    ctx.arc(drawW / 2, drawH / 2, handleR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number,
  isSelected: boolean
) {
  const tp = clip.text;
  if (!tp || !tp.content.trim()) return;

  const isAutoCaption = clip.id.startsWith('cap-');
  const localTime = Math.max(0, time - clip.start);
  const animDur = isAutoCaption
    ? Math.min(0.08, clip.duration * 0.2)
    : Math.min(0.45, clip.duration * 0.35);
  const animP = animDur > 0 ? Math.min(1, localTime / animDur) : 1;

  let alpha = clip.opacity;
  let animScale = 1;
  let animOffsetY = 0;
  let animOffsetX = 0;
  let visibleText = tp.content;

  if (isAutoCaption) {
    // Instant crisp appearance on exact spoken millisecond (zero lag behind speech!)
    const p = easeOutCubic(animP);
    alpha *= 0.72 + 0.28 * p;
    if (tp.animation === 'pop') {
      animScale = 0.92 + 0.08 * p;
    } else if (tp.animation === 'slide-up') {
      animOffsetY = (1 - p) * (height * 0.015);
    }
  } else if (tp.animation === 'fade') {
    alpha *= easeOutCubic(animP);
  } else if (tp.animation === 'pop') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animScale = 0.72 + 0.28 * (p < 0.8 ? p * 1.15 : 1.0 - (p - 0.8) * 0.4);
  } else if (tp.animation === 'bounce') {
    const p = easeOutBounce(animP);
    alpha *= Math.min(1, animP * 2);
    animScale = 0.45 + 0.55 * p;
  } else if (tp.animation === 'slide-up') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animOffsetY = (1 - p) * (height * 0.055);
  } else if (tp.animation === 'slide-down') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animOffsetY = -(1 - p) * (height * 0.055);
  } else if (tp.animation === 'pulse') {
    alpha *= easeOutCubic(animP);
    animScale = 1 + Math.sin(localTime * 5.2) * 0.045;
  } else if (tp.animation === 'glitch') {
    alpha *= easeOutCubic(animP);
    if (animP < 0.9 || Math.sin(localTime * 19) > 0.88) {
      animOffsetX = (Math.sin(localTime * 80) * width) * 0.008;
    }
  } else if (tp.animation === 'typewriter') {
    const typeDur = Math.min(1.4, clip.duration * 0.65);
    const charRatio = Math.min(1, localTime / Math.max(0.1, typeDur));
    const charCount = Math.max(1, Math.ceil(tp.content.length * charRatio));
    visibleText = tp.content.slice(0, charCount);
  }

  // Smooth exit fade (ultra-short 0.05s for auto-captions so words stay readable until speaker finishes)
  const remaining = clip.start + clip.duration - time;
  const exitFadeSec = isAutoCaption ? 0.05 : 0.22;
  if (remaining < exitFadeSec && clip.duration > exitFadeSec * 2.5) {
    alpha *= Math.max(0, remaining / exitFadeSec);
  }

  const fontSizePx = Math.max(16, (tp.fontSize / 1080) * height);
  const lineHeight = fontSizePx * 1.32;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(clip.x * width + animOffsetX, clip.y * height + animOffsetY);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(clip.scale * animScale, clip.scale * animScale);

  ctx.font = `${tp.fontWeight} ${fontSizePx}px ${getCanvasFontStack(tp.fontFamily)}`;
  ctx.direction = resolveTextDirection(visibleText, tp.direction);
  ctx.textAlign = tp.align;
  ctx.textBaseline = 'middle';

  // Auto-wrap long caption lines so text never overflows vertical 9:16 video edges
  const maxWrapWidth = (width * 0.86) / Math.max(0.25, clip.scale || 1);
  const lines: string[] = [];
  for (const rawLine of visibleText.split('\n')) {
    if (ctx.measureText(rawLine).width <= maxWrapWidth || !rawLine.includes(' ')) {
      lines.push(rawLine);
      continue;
    }
    const words = rawLine.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(candidate).width > maxWrapWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }

  let maxLineWidth = 0;
  lines.forEach((line) => {
    const m = ctx.measureText(line);
    if (m.width > maxLineWidth) maxLineWidth = m.width;
  });

  const bgStyle = tp.backgroundStyle ?? 'box';
  const isPill = bgStyle === 'pill';
  const padX = fontSizePx * (isPill ? 0.62 : 0.48);
  const padY = fontSizePx * (isPill ? 0.30 : 0.28);
  const boxW = maxLineWidth + padX * 2;
  const boxH = lines.length * lineHeight + padY * 2;

  // Background box / pill
  if (bgStyle !== 'none' && tp.backgroundOpacity > 0.01) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha * tp.backgroundOpacity));
    ctx.fillStyle = tp.backgroundColor;
    const radius = isPill ? boxH / 2 : fontSizePx * 0.22;
    drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();
  }

  const startY = -((lines.length - 1) * lineHeight) / 2;
  const textX =
    tp.align === 'left'
      ? -maxLineWidth / 2
      : tp.align === 'right'
      ? maxLineWidth / 2
      : 0;

  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;

    // Glitch RGB chromatic offset
    if (tp.animation === 'glitch') {
      ctx.save();
      ctx.fillStyle = 'rgba(242, 73, 87, 0.7)';
      ctx.fillText(line, textX - fontSizePx * 0.05, y);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.fillText(line, textX + fontSizePx * 0.05, y);
      ctx.restore();
    }

    if (tp.glow) {
      ctx.shadowColor = tp.color;
      ctx.shadowBlur = fontSizePx * 0.42;
      ctx.shadowOffsetY = 0;
    } else if (tp.shadowBlur !== undefined && tp.shadowBlur <= 0) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = tp.shadowColor || 'rgba(0, 0, 0, 0.62)';
      ctx.shadowBlur =
        tp.shadowBlur !== undefined
          ? (tp.shadowBlur / 1080) * height * 1.4
          : fontSizePx * 0.18;
      ctx.shadowOffsetY =
        tp.shadowOffsetY !== undefined
          ? (tp.shadowOffsetY / 1080) * height * 1.4
          : fontSizePx * 0.05;
    }

    if (tp.strokeWidth > 0) {
      ctx.lineWidth = (tp.strokeWidth / 1080) * height * 1.4;
      ctx.strokeStyle = tp.strokeColor;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, textX, y);
    }

    ctx.fillStyle = tp.color;
    ctx.fillText(line, textX, y);
  });

  // Selection outline + bottom-right resize handle in preview
  if (isSelected) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2, width * 0.0022);
    ctx.setLineDash([8, 6]);
    drawRoundedRect(ctx, -boxW / 2 - 10, -boxH / 2 - 10, boxW + 20, boxH + 20, 10);
    ctx.stroke();
    ctx.setLineDash([]);

    const handleR = Math.max(9, Math.min(width, height) * 0.016) / Math.max(0.35, clip.scale * animScale);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2, width * 0.0025) / Math.max(0.35, clip.scale * animScale);
    ctx.beginPath();
    ctx.arc(boxW / 2 + 10, boxH / 2 + 10, handleR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawCachedTextOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  bitmap: HTMLCanvasElement | HTMLImageElement,
  time: number,
  width: number,
  height: number
) {
  const tp = clip.text;
  if (!tp) return;

  const isAutoCaption = clip.id.startsWith('cap-');
  const localTime = Math.max(0, time - clip.start);
  const animDur = isAutoCaption
    ? Math.min(0.08, clip.duration * 0.2)
    : Math.min(0.45, clip.duration * 0.35);
  const animP = animDur > 0 ? Math.min(1, localTime / animDur) : 1;

  let alpha = clip.opacity;
  let animScale = 1;
  let animOffsetY = 0;

  if (isAutoCaption) {
    const p = easeOutCubic(animP);
    alpha *= 0.72 + 0.28 * p;
    if (tp.animation === 'pop') {
      animScale = 0.92 + 0.08 * p;
    } else if (tp.animation === 'slide-up') {
      animOffsetY = (1 - p) * (height * 0.015);
    }
  } else if (tp.animation === 'fade') {
    alpha *= easeOutCubic(animP);
  } else if (tp.animation === 'pop') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animScale = 0.72 + 0.28 * (p < 0.8 ? p * 1.15 : 1.0 - (p - 0.8) * 0.4);
  } else if (tp.animation === 'bounce') {
    const p = easeOutBounce(animP);
    alpha *= Math.min(1, animP * 2);
    animScale = 0.45 + 0.55 * p;
  } else if (tp.animation === 'slide-up') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animOffsetY = (1 - p) * (height * 0.055);
  } else if (tp.animation === 'slide-down') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animOffsetY = -(1 - p) * (height * 0.055);
  } else if (tp.animation === 'pulse') {
    alpha *= easeOutCubic(animP);
    animScale = 1 + Math.sin(localTime * 5.2) * 0.045;
  }

  const remaining = clip.start + clip.duration - time;
  const exitFadeSec = isAutoCaption ? 0.05 : 0.22;
  if (remaining < exitFadeSec && clip.duration > exitFadeSec * 2.5) {
    alpha *= Math.max(0, remaining / exitFadeSec);
  }

  if (alpha <= 0.005) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  if (Math.abs(animScale - 1) > 0.001 || Math.abs(animOffsetY) > 0.2) {
    const pivotX = clip.x * width;
    const pivotY = clip.y * height;
    ctx.translate(pivotX, pivotY + animOffsetY);
    ctx.scale(animScale, animScale);
    ctx.translate(-pivotX, -pivotY);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  ctx.restore();
}

function drawCachedStickerOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  bitmap: HTMLCanvasElement | HTMLImageElement,
  time: number,
  width: number,
  height: number
) {
  const st = clip.sticker;
  if (!st) return;

  const localTime = Math.max(0, time - clip.start);
  const animP = Math.min(1, localTime / 0.35);
  let alpha = clip.opacity;
  let animScale = 1;

  if (st.animation === 'fade') alpha *= easeOutCubic(animP);
  if (st.animation === 'pop' || st.animation === 'bounce') {
    const p = st.animation === 'bounce' ? easeOutBounce(animP) : easeOutCubic(animP);
    alpha *= Math.min(1, animP * 2);
    animScale = 0.65 + 0.35 * p;
  }
  if (st.animation === 'pulse') {
    animScale = 1 + Math.sin(localTime * 5) * 0.06;
  }

  if (alpha <= 0.005) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  if (Math.abs(animScale - 1) > 0.001) {
    const pivotX = clip.x * width;
    const pivotY = clip.y * height;
    ctx.translate(pivotX, pivotY);
    ctx.scale(animScale, animScale);
    ctx.translate(-pivotX, -pivotY);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  ctx.restore();
}

export function drawStickerOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number,
  isSelected: boolean,
  mediaCache?: MediaCache
) {
  const st = clip.sticker;
  if (!st) return;

  const localTime = Math.max(0, time - clip.start);
  const animP = Math.min(1, localTime / 0.35);
  let alpha = clip.opacity;
  let animScale = 1;

  if (st.animation === 'fade') alpha *= easeOutCubic(animP);
  if (st.animation === 'pop' || st.animation === 'bounce') {
    const p = st.animation === 'bounce' ? easeOutBounce(animP) : easeOutCubic(animP);
    alpha *= Math.min(1, animP * 2);
    animScale = 0.65 + 0.35 * p;
  }
  if (st.animation === 'pulse') {
    animScale = 1 + Math.sin(localTime * 5) * 0.06;
  }

  // Crisp pure icon-only sticker sizing (NO text labels rendered on video!)
  const iconR = Math.min(width, height) * 0.095;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(clip.x * width, clip.y * height);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  const finalScale = clip.scale * animScale;
  ctx.scale(finalScale, finalScale);

  let boundsW = iconR * 2.15;
  let boundsH = iconR * 2.15;

  // Soft elevation shadow so pure icons pop clearly over any video frame
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = Math.max(10, iconR * 0.25);
  ctx.shadowOffsetY = Math.max(3, iconR * 0.08);
  ctx.fillStyle = st.accentColor;
  ctx.strokeStyle = st.accentColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (st.stickerType === 'custom-png' && st.customImageSrc) {
    let img = mediaCache?.images.get(st.customImageSrc) || stickerImageCache.get(st.customImageSrc);
    if (!img && typeof Image !== 'undefined') {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = st.customImageSrc;
      stickerImageCache.set(st.customImageSrc, img);
    }
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const maxDim = iconR * 2.55;
      const ratio = img.naturalWidth / img.naturalHeight;
      const drawW = ratio >= 1 ? maxDim : maxDim * ratio;
      const drawH = ratio >= 1 ? maxDim / ratio : maxDim;
      boundsW = drawW;
      boundsH = drawH;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    }
  } else if (st.emoji) {
    const fontSize = Math.round(iconR * 1.95);
    ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.emoji, 0, fontSize * 0.05);
  } else if (st.stickerType === 'yt-subscribe') {
    const bw = iconR * 3.55;
    const bh = iconR * 1.18;
    boundsW = bw;
    boundsH = bh;
    const grad = ctx.createLinearGradient(-bw / 2, -bh / 2, bw / 2, bh / 2);
    grad.addColorStop(0, '#ff2a3c');
    grad.addColorStop(1, '#c81224');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh * 0.48);
    ctx.fill();
    ctx.lineWidth = Math.max(2, iconR * 0.04);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.stroke();

    // Play circle icon on left
    ctx.shadowColor = 'transparent';
    const px = -bw * 0.31;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, 0, bh * 0.31, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e11d2f';
    ctx.beginPath();
    ctx.moveTo(px - bh * 0.08, -bh * 0.14);
    ctx.lineTo(px + bh * 0.15, 0);
    ctx.lineTo(px - bh * 0.08, bh * 0.14);
    ctx.closePath();
    ctx.fill();

    // Crisp SUBSCRIBE label
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(bh * 0.4)}px "Montserrat", "Cairo", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SUBSCRIBE', bw * 0.12, bh * 0.03);
  } else if (st.stickerType === 'tiktok-follow') {
    const bw = iconR * 3.15;
    const bh = iconR * 1.14;
    boundsW = bw;
    boundsH = bh;
    // Cyan/Rose chromatic offset glow layers
    ctx.fillStyle = '#22d3ee';
    drawRoundedRect(ctx, -bw / 2 - iconR * 0.07, -bh / 2 - iconR * 0.04, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.fillStyle = '#f43f5e';
    drawRoundedRect(ctx, -bw / 2 + iconR * 0.07, -bh / 2 + iconR * 0.04, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.fillStyle = '#0c0d12';
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(bh * 0.43)}px "Montserrat", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FOLLOW +', 0, bh * 0.03);
  } else if (st.stickerType === 'badge-new' || st.stickerType === 'badge-trending') {
    const isHot = st.stickerType === 'badge-trending';
    const bw = iconR * 2.55;
    const bh = iconR * 1.08;
    boundsW = bw;
    boundsH = bh;
    ctx.save();
    ctx.rotate((-7 * Math.PI) / 180);
    const grad = ctx.createLinearGradient(-bw / 2, -bh / 2, bw / 2, bh / 2);
    if (isHot) {
      grad.addColorStop(0, '#f97316');
      grad.addColorStop(1, '#e11d48');
    } else {
      grad.addColorStop(0, '#f43f5e');
      grad.addColorStop(1, '#ec4899');
    }
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh * 0.28);
    ctx.fill();
    ctx.lineWidth = Math.max(2.5, iconR * 0.055);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(bh * 0.5)}px "Montserrat", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isHot ? 'HOT #1' : 'NEW ★', 0, bh * 0.04);
    ctx.restore();
  } else if (st.stickerType === 'badge-wait') {
    const bw = iconR * 3.75;
    const bh = iconR * 1.15;
    boundsW = bw;
    boundsH = bh;
    ctx.fillStyle = '#facc15';
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh * 0.22);
    ctx.fill();
    ctx.lineWidth = Math.max(3, iconR * 0.065);
    ctx.strokeStyle = '#09090b';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#09090b';
    ctx.font = `900 ${Math.round(bh * 0.43)}px "Montserrat", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WAIT FOR IT...', 0, bh * 0.04);
  } else if (st.stickerType === 'glow-arrow') {
    const r = iconR * 1.15;
    boundsW = r * 2.5;
    boundsH = r * 1.6;
    ctx.shadowColor = st.accentColor;
    ctx.shadowBlur = Math.max(18, iconR * 0.45);
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = st.accentColor;
    ctx.lineWidth = Math.max(6, iconR * 0.22);
    ctx.beginPath();
    ctx.moveTo(-r * 1.05, r * 0.48);
    ctx.quadraticCurveTo(-r * 0.2, -r * 0.55, r * 0.9, -r * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r * 0.42, -r * 0.58);
    ctx.lineTo(r * 0.98, -r * 0.12);
    ctx.lineTo(r * 0.46, r * 0.36);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2.5, iconR * 0.075);
    ctx.beginPath();
    ctx.moveTo(-r * 1.05, r * 0.48);
    ctx.quadraticCurveTo(-r * 0.2, -r * 0.55, r * 0.9, -r * 0.12);
    ctx.stroke();
  } else if (st.stickerType === 'speech-bubble') {
    const bw = iconR * 2.95;
    const bh = iconR * 1.7;
    boundsW = bw;
    boundsH = bh * 1.25;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(3.5, iconR * 0.075);
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh * 0.35);
    ctx.fill();
    ctx.stroke();
    // Tail pointer
    ctx.beginPath();
    ctx.moveTo(-bw * 0.22, bh * 0.46);
    ctx.lineTo(-bw * 0.34, bh * 0.78);
    ctx.lineTo(-bw * 0.02, bh * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Accent dots inside bubble
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#f24957';
    [-0.22, 0, 0.22].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(bw * dx, 0, bh * 0.1, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (st.stickerType === 'neon-frame') {
    const fw = width * 0.88;
    const fh = height * 0.86;
    boundsW = fw;
    boundsH = fh;
    const rad = Math.min(width, height) * 0.04;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = Math.max(20, Math.min(width, height) * 0.032);
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(4, height * 0.0055);
    drawRoundedRect(ctx, -fw / 2, -fh / 2, fw, fh, rad);
    ctx.stroke();
    ctx.shadowColor = '#f43f5e';
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = Math.max(2.5, height * 0.003);
    drawRoundedRect(ctx, -fw / 2 + 6, -fh / 2 + 6, fw - 12, fh - 12, Math.max(6, rad - 4));
    ctx.stroke();
  } else if (st.stickerType === 'cinema-frame') {
    const fw = width * 0.88;
    const fh = height * 0.86;
    const corner = Math.min(width, height) * 0.075;
    boundsW = fw;
    boundsH = fh;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, height * 0.0042);
    const x1 = -fw / 2;
    const y1 = -fh / 2;
    const x2 = fw / 2;
    const y2 = fh / 2;
    const corners: [number, number, number, number, number, number][] = [
      [x1, y1 + corner, x1, y1, x1 + corner, y1],
      [x2 - corner, y1, x2, y1, x2, y1 + corner],
      [x1, y2 - corner, x1, y2, x1 + corner, y2],
      [x2 - corner, y2, x2, y2, x2, y2 - corner],
    ];
    corners.forEach(([ax, ay, bx, by, cx, cy]) => {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.stroke();
    });
    // REC dot top-left
    const recR = Math.max(5, Math.min(width, height) * 0.012);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(x1 + corner * 0.55, y1 + corner * 0.55, recR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(recR * 2.1)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('REC', x1 + corner * 0.55 + recR * 1.6, y1 + corner * 0.55);
  } else if (st.stickerType === 'polaroid-frame') {
    const fw = width * 0.86;
    const fh = height * 0.86;
    boundsW = fw;
    boundsH = fh;
    const sidePad = Math.min(width, height) * 0.045;
    const bottomPad = Math.min(width, height) * 0.13;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    // Top, left, right, and wide bottom Polaroid border strips
    ctx.fillRect(-fw / 2, -fh / 2, fw, sidePad);
    ctx.fillRect(-fw / 2, fh / 2 - bottomPad, fw, bottomPad);
    ctx.fillRect(-fw / 2, -fh / 2 + sidePad, sidePad, fh - sidePad - bottomPad);
    ctx.fillRect(fw / 2 - sidePad, -fh / 2 + sidePad, sidePad, fh - sidePad - bottomPad);
  } else if (st.stickerType === 'frame') {
    const fw = width * 0.86;
    const fh = height * 0.84;
    const corner = Math.min(width, height) * 0.065;
    boundsW = fw;
    boundsH = fh;
    ctx.strokeStyle = st.accentColor;
    ctx.lineWidth = Math.max(3, height * 0.0042);
    const x1 = -fw / 2;
    const y1 = -fh / 2;
    const x2 = fw / 2;
    const y2 = fh / 2;

    const corners: [number, number, number, number, number, number][] = [
      [x1, y1 + corner, x1, y1, x1 + corner, y1],
      [x2 - corner, y1, x2, y1, x2, y1 + corner],
      [x1, y2 - corner, x1, y2, x1 + corner, y2],
      [x2 - corner, y2, x2, y2, x2, y2 - corner],
    ];
    corners.forEach(([ax, ay, bx, by, cx, cy]) => {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.stroke();
    });
  } else if (st.stickerType === 'redfox') {
    // Bold geometric RED FOX emblem icon only
    const r = iconR;
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, -r * 0.88);
    ctx.lineTo(-r * 0.26, -r * 0.28);
    ctx.lineTo(r * 0.26, -r * 0.28);
    ctx.lineTo(r * 0.92, -r * 0.88);
    ctx.lineTo(r * 0.78, r * 0.18);
    ctx.lineTo(0, r * 0.98);
    ctx.lineTo(-r * 0.78, r * 0.18);
    ctx.closePath();
    ctx.fill();
    // Subtle inner geometric eyes/facets
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0b10';
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, -r * 0.04);
    ctx.lineTo(-r * 0.16, r * 0.08);
    ctx.lineTo(-r * 0.36, r * 0.18);
    ctx.closePath();
    ctx.moveTo(r * 0.48, -r * 0.04);
    ctx.lineTo(r * 0.16, r * 0.08);
    ctx.lineTo(r * 0.36, r * 0.18);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'rec' || st.stickerType === 'live') {
    const blink = Math.floor(time * 2.4) % 2 === 0 ? 1 : 0.35;
    ctx.lineWidth = Math.max(3.5, iconR * 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, iconR * 0.82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha *= blink;
    ctx.beginPath();
    ctx.arc(0, 0, iconR * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (st.stickerType === 'subscribe') {
    const w = iconR * 1.9;
    const h = iconR * 1.32;
    boundsW = w * 1.1;
    boundsH = h * 1.1;
    drawRoundedRect(ctx, -w / 2, -h / 2, w, h, h * 0.28);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-iconR * 0.24, -iconR * 0.34);
    ctx.lineTo(iconR * 0.42, 0);
    ctx.lineTo(-iconR * 0.24, iconR * 0.34);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'like') {
    const r = iconR * 0.92;
    // Cuff on left
    drawRoundedRect(ctx, -r * 0.92, -r * 0.1, r * 0.38, r * 0.98, r * 0.12);
    ctx.fill();
    // Thumb & hand
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 0.08);
    ctx.lineTo(-r * 0.05, -r * 0.92);
    ctx.quadraticCurveTo(r * 0.24, -r * 0.92, r * 0.2, -r * 0.45);
    ctx.lineTo(r * 0.18, -r * 0.15);
    ctx.lineTo(r * 0.72, -r * 0.15);
    ctx.quadraticCurveTo(r * 0.98, -r * 0.15, r * 0.92, r * 0.15);
    ctx.lineTo(r * 0.78, r * 0.72);
    ctx.quadraticCurveTo(r * 0.72, r * 0.9, r * 0.46, r * 0.9);
    ctx.lineTo(-r * 0.4, r * 0.9);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'bell') {
    const r = iconR * 0.88;
    ctx.beginPath();
    ctx.arc(0, -r * 0.16, r * 0.62, Math.PI, 0);
    ctx.lineTo(r * 0.78, r * 0.56);
    ctx.lineTo(-r * 0.78, r * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, r * 0.82, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'verified') {
    ctx.beginPath();
    ctx.arc(0, 0, iconR * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(4, iconR * 0.18);
    ctx.beginPath();
    ctx.moveTo(-iconR * 0.34, iconR * 0.02);
    ctx.lineTo(-iconR * 0.08, iconR * 0.28);
    ctx.lineTo(iconR * 0.38, -iconR * 0.26);
    ctx.stroke();
  } else if (st.stickerType === 'location') {
    const r = iconR * 0.88;
    ctx.beginPath();
    ctx.arc(0, -r * 0.22, r * 0.65, Math.PI * 0.85, Math.PI * 0.15, false);
    ctx.lineTo(0, r * 0.96);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    ctx.beginPath();
    ctx.arc(0, -r * 0.22, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'heart') {
    const r = iconR * 0.48;
    ctx.beginPath();
    ctx.moveTo(0, r * 1.75);
    ctx.bezierCurveTo(-r * 2.25, r * 0.28, -r * 2.1, -r * 1.8, 0, -r * 0.52);
    ctx.bezierCurveTo(r * 2.1, -r * 1.8, r * 2.25, r * 0.28, 0, r * 1.75);
    ctx.fill();
  } else if (st.stickerType === 'star' || st.stickerType === 'sparkle' || st.stickerType === 'new-tag') {
    const spikes = st.stickerType === 'sparkle' ? 4 : st.stickerType === 'new-tag' ? 10 : 5;
    const outerR = iconR * 0.92;
    const innerR = iconR * (st.stickerType === 'sparkle' ? 0.28 : st.stickerType === 'new-tag' ? 0.62 : 0.42);
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const ang = (i * Math.PI) / spikes - Math.PI / 2;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'crown') {
    const r = iconR * 0.92;
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, r * 0.65);
    ctx.lineTo(-r * 0.92, -r * 0.45);
    ctx.lineTo(-r * 0.38, r * 0.08);
    ctx.lineTo(0, -r * 0.72);
    ctx.lineTo(r * 0.38, r * 0.08);
    ctx.lineTo(r * 0.92, -r * 0.45);
    ctx.lineTo(r * 0.92, r * 0.65);
    ctx.closePath();
    ctx.fill();
    drawRoundedRect(ctx, -r * 0.92, r * 0.74, r * 1.84, r * 0.2, r * 0.08);
    ctx.fill();
  } else if (st.stickerType === 'lightning') {
    const r = iconR * 0.96;
    ctx.beginPath();
    ctx.moveTo(r * 0.16, -r);
    ctx.lineTo(-r * 0.68, r * 0.08);
    ctx.lineTo(-r * 0.06, r * 0.08);
    ctx.lineTo(-r * 0.26, r);
    ctx.lineTo(r * 0.68, -r * 0.12);
    ctx.lineTo(r * 0.06, -r * 0.12);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'fire' || st.stickerType === 'hot') {
    const r = iconR * 0.95;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 0.95, -r * 0.15, r * 0.78, r * 0.95, 0, r);
    ctx.bezierCurveTo(-r * 0.78, r * 0.95, -r * 0.95, -r * 0.15, 0, -r);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.22);
    ctx.bezierCurveTo(r * 0.42, r * 0.18, r * 0.36, r * 0.74, 0, r * 0.78);
    ctx.bezierCurveTo(-r * 0.36, r * 0.74, -r * 0.42, r * 0.18, 0, -r * 0.22);
    ctx.fill();
  } else if (st.stickerType === 'music') {
    const r = iconR * 0.86;
    ctx.lineWidth = Math.max(4, iconR * 0.16);
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, r * 0.6);
    ctx.lineTo(-r * 0.25, -r * 0.65);
    ctx.lineTo(r * 0.68, -r * 0.88);
    ctx.lineTo(r * 0.68, r * 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-r * 0.48, r * 0.6, r * 0.28, 0, Math.PI * 2);
    ctx.arc(r * 0.44, r * 0.35, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'trophy') {
    const r = iconR * 0.9;
    ctx.beginPath();
    ctx.moveTo(-r * 0.76, -r * 0.8);
    ctx.lineTo(r * 0.76, -r * 0.8);
    ctx.quadraticCurveTo(r * 0.6, r * 0.35, 0, r * 0.45);
    ctx.quadraticCurveTo(-r * 0.6, r * 0.35, -r * 0.76, -r * 0.8);
    ctx.fill();
    ctx.fillRect(-r * 0.12, r * 0.38, r * 0.24, r * 0.3);
    drawRoundedRect(ctx, -r * 0.5, r * 0.64, r, r * 0.24, r * 0.08);
    ctx.fill();
  } else if (st.stickerType === 'arrow') {
    const r = iconR * 0.92;
    ctx.lineWidth = Math.max(5, iconR * 0.2);
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, 0);
    ctx.lineTo(r * 0.75, 0);
    ctx.moveTo(r * 0.15, -r * 0.55);
    ctx.lineTo(r * 0.8, 0);
    ctx.lineTo(r * 0.15, r * 0.55);
    ctx.stroke();
  } else if (st.stickerType === 'arrow-up') {
    const r = iconR * 0.92;
    ctx.lineWidth = Math.max(5, iconR * 0.2);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.85);
    ctx.lineTo(0, -r * 0.75);
    ctx.moveTo(-r * 0.55, -r * 0.15);
    ctx.lineTo(0, -r * 0.8);
    ctx.lineTo(r * 0.55, -r * 0.15);
    ctx.stroke();
  } else if (st.stickerType === 'arrow-down') {
    const r = iconR * 0.92;
    ctx.lineWidth = Math.max(5, iconR * 0.2);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(0, r * 0.75);
    ctx.moveTo(-r * 0.55, r * 0.15);
    ctx.lineTo(0, r * 0.8);
    ctx.lineTo(r * 0.55, r * 0.15);
    ctx.stroke();
  } else if (st.stickerType === 'arrow-curved') {
    const r = iconR * 0.92;
    ctx.lineWidth = Math.max(5, iconR * 0.18);
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.7);
    ctx.quadraticCurveTo(-r * 0.45, -r * 0.65, r * 0.75, -r * 0.5);
    ctx.moveTo(r * 0.2, -r * 0.9);
    ctx.lineTo(r * 0.78, -r * 0.5);
    ctx.lineTo(r * 0.28, -r * 0.05);
    ctx.stroke();
  } else if (st.stickerType === 'target') {
    const r = iconR * 0.9;
    ctx.lineWidth = Math.max(3.5, iconR * 0.13);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(0, -r * 0.58);
    ctx.moveTo(0, r * 0.58);
    ctx.lineTo(0, r);
    ctx.moveTo(-r, 0);
    ctx.lineTo(-r * 0.58, 0);
    ctx.moveTo(r * 0.58, 0);
    ctx.lineTo(r, 0);
    ctx.stroke();
  } else if (st.stickerType === 'circle-mark') {
    const r = iconR * 1.1;
    boundsW = r * 2.2;
    boundsH = r * 1.8;
    ctx.lineWidth = Math.max(5, iconR * 0.18);
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.78, -0.14, 0, Math.PI * 2);
    ctx.stroke();
  } else if (st.stickerType === 'pointer-hand') {
    const r = iconR * 0.95;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.85);
    ctx.lineTo(r * 0.85, r * 0.02);
    ctx.lineTo(r * 0.15, r * 0.22);
    ctx.lineTo(-r * 0.12, r * 0.88);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'dislike') {
    ctx.save();
    ctx.scale(1, -1);
    const r = iconR * 0.92;
    drawRoundedRect(ctx, -r * 0.92, -r * 0.1, r * 0.38, r * 0.98, r * 0.12);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 0.08);
    ctx.lineTo(-r * 0.05, -r * 0.92);
    ctx.quadraticCurveTo(r * 0.24, -r * 0.92, r * 0.2, -r * 0.45);
    ctx.lineTo(r * 0.18, -r * 0.15);
    ctx.lineTo(r * 0.72, -r * 0.15);
    ctx.quadraticCurveTo(r * 0.98, -r * 0.15, r * 0.92, r * 0.15);
    ctx.lineTo(r * 0.78, r * 0.72);
    ctx.quadraticCurveTo(r * 0.72, r * 0.9, r * 0.46, r * 0.9);
    ctx.lineTo(-r * 0.4, r * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (st.stickerType === 'comment') {
    const r = iconR * 0.9;
    ctx.beginPath();
    ctx.arc(0, -r * 0.05, r * 0.82, Math.PI * 0.75, Math.PI * 2.55);
    ctx.lineTo(-r * 0.88, r * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    [-0.36, 0, 0.36].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(dx * r, -r * 0.05, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (st.stickerType === 'share') {
    const r = iconR * 0.9;
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -r * 0.75);
    ctx.lineTo(r * 0.9, -r * 0.05);
    ctx.lineTo(r * 0.15, r * 0.65);
    ctx.lineTo(r * 0.15, r * 0.22);
    ctx.quadraticCurveTo(-r * 0.48, r * 0.2, -r * 0.85, r * 0.8);
    ctx.quadraticCurveTo(-r * 0.72, -r * 0.25, r * 0.15, -r * 0.32);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'bookmark') {
    const r = iconR * 0.88;
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, -r * 0.9);
    ctx.lineTo(r * 0.62, -r * 0.9);
    ctx.lineTo(r * 0.62, r * 0.9);
    ctx.lineTo(0, r * 0.42);
    ctx.lineTo(-r * 0.62, r * 0.9);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'eye-views') {
    const r = iconR * 0.96;
    ctx.lineWidth = Math.max(4, iconR * 0.16);
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.quadraticCurveTo(0, -r * 0.95, r, 0);
    ctx.quadraticCurveTo(0, r * 0.95, -r, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'play-btn') {
    ctx.beginPath();
    ctx.arc(0, 0, iconR * 0.88, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-iconR * 0.22, -iconR * 0.38);
    ctx.lineTo(iconR * 0.44, 0);
    ctx.lineTo(-iconR * 0.22, iconR * 0.38);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'pause-btn') {
    ctx.lineWidth = Math.max(4, iconR * 0.15);
    ctx.beginPath();
    ctx.arc(0, 0, iconR * 0.88, 0, Math.PI * 2);
    ctx.stroke();
    drawRoundedRect(ctx, -iconR * 0.34, -iconR * 0.4, iconR * 0.24, iconR * 0.8, iconR * 0.08);
    ctx.fill();
    drawRoundedRect(ctx, iconR * 0.1, -iconR * 0.4, iconR * 0.24, iconR * 0.8, iconR * 0.08);
    ctx.fill();
  } else if (st.stickerType === 'clapper') {
    const r = iconR * 0.9;
    drawRoundedRect(ctx, -r * 0.85, -r * 0.15, r * 1.7, r * 0.95, r * 0.14);
    ctx.fill();
    ctx.save();
    ctx.rotate(-0.2);
    drawRoundedRect(ctx, -r * 0.85, -r * 0.65, r * 1.7, r * 0.36, r * 0.1);
    ctx.fill();
    ctx.restore();
  } else if (st.stickerType === 'camera') {
    const r = iconR * 0.92;
    drawRoundedRect(ctx, -r * 0.9, -r * 0.48, r * 1.8, r * 1.2, r * 0.2);
    ctx.fill();
    drawRoundedRect(ctx, -r * 0.4, -r * 0.75, r * 0.8, r * 0.32, r * 0.1);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    ctx.beginPath();
    ctx.arc(0, r * 0.12, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'mic') {
    const r = iconR * 0.88;
    ctx.lineWidth = Math.max(4, iconR * 0.14);
    drawRoundedRect(ctx, -r * 0.34, -r * 0.9, r * 0.68, r * 1.05, r * 0.34);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -r * 0.08, r * 0.62, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, r * 0.54);
    ctx.lineTo(0, r * 0.92);
    ctx.moveTo(-r * 0.38, r * 0.92);
    ctx.lineTo(r * 0.38, r * 0.92);
    ctx.stroke();
  } else if (st.stickerType === 'headphones') {
    const r = iconR * 0.9;
    ctx.lineWidth = Math.max(4.5, iconR * 0.16);
    ctx.beginPath();
    ctx.arc(0, r * 0.05, r * 0.76, Math.PI, 0);
    ctx.stroke();
    drawRoundedRect(ctx, -r * 0.92, r * 0.02, r * 0.36, r * 0.72, r * 0.16);
    ctx.fill();
    drawRoundedRect(ctx, r * 0.56, r * 0.02, r * 0.36, r * 0.72, r * 0.16);
    ctx.fill();
  } else if (st.stickerType === 'volume-mute') {
    const r = iconR * 0.9;
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, -r * 0.32);
    ctx.lineTo(-r * 0.35, -r * 0.32);
    ctx.lineTo(r * 0.15, -r * 0.78);
    ctx.lineTo(r * 0.15, r * 0.78);
    ctx.lineTo(-r * 0.35, r * 0.32);
    ctx.lineTo(-r * 0.85, r * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = Math.max(4.5, iconR * 0.16);
    ctx.beginPath();
    ctx.moveTo(r * 0.42, -r * 0.32);
    ctx.lineTo(r * 0.95, r * 0.32);
    ctx.moveTo(r * 0.95, -r * 0.32);
    ctx.lineTo(r * 0.42, r * 0.32);
    ctx.stroke();
  } else if (st.stickerType === 'timer') {
    const r = iconR * 0.88;
    ctx.lineWidth = Math.max(4, iconR * 0.15);
    ctx.beginPath();
    ctx.arc(0, r * 0.12, r * 0.74, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, r * 0.12);
    ctx.lineTo(0, -r * 0.32);
    ctx.moveTo(-r * 0.28, -r * 0.85);
    ctx.lineTo(r * 0.28, -r * 0.85);
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(0, -r * 0.62);
    ctx.stroke();
  } else if (st.stickerType === 'battery-low') {
    const r = iconR * 0.95;
    boundsW = r * 2.2;
    boundsH = r * 1.4;
    ctx.lineWidth = Math.max(4, iconR * 0.14);
    drawRoundedRect(ctx, -r * 0.95, -r * 0.5, r * 1.68, r, r * 0.18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r * 0.92, -r * 0.22);
    ctx.lineTo(r * 0.92, r * 0.22);
    ctx.stroke();
    drawRoundedRect(ctx, -r * 0.74, -r * 0.28, r * 0.36, r * 0.56, r * 0.06);
    ctx.fill();
  } else if (st.stickerType === 'wifi') {
    const r = iconR * 0.9;
    ctx.lineWidth = Math.max(4.5, iconR * 0.16);
    [0.88, 0.56, 0.28].forEach((mult) => {
      ctx.beginPath();
      ctx.arc(0, r * 0.55, r * mult * 1.15, Math.PI * 1.22, Math.PI * 1.78);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.arc(0, r * 0.68, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'check-green') {
    const r = iconR * 0.92;
    ctx.lineWidth = Math.max(6, iconR * 0.24);
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.05);
    ctx.lineTo(-r * 0.2, r * 0.62);
    ctx.lineTo(r * 0.82, -r * 0.58);
    ctx.stroke();
  } else if (st.stickerType === 'red-x') {
    const r = iconR * 0.82;
    ctx.lineWidth = Math.max(6, iconR * 0.24);
    ctx.beginPath();
    ctx.moveTo(-r, -r);
    ctx.lineTo(r, r);
    ctx.moveTo(r, -r);
    ctx.lineTo(-r, r);
    ctx.stroke();
  } else if (st.stickerType === 'warning') {
    const r = iconR * 0.94;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(r * 0.95, r * 0.8);
    ctx.lineTo(-r * 0.95, r * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    drawRoundedRect(ctx, -r * 0.11, -r * 0.34, r * 0.22, r * 0.66, r * 0.1);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, r * 0.54, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'stop-sign') {
    const r = iconR * 0.86;
    ctx.lineWidth = Math.max(5.5, iconR * 0.2);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, -r * 0.7);
    ctx.lineTo(r * 0.7, r * 0.7);
    ctx.stroke();
  } else if (st.stickerType === 'skull') {
    const r = iconR * 0.9;
    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 0.78, Math.PI * 0.8, Math.PI * 0.2, false);
    ctx.lineTo(r * 0.44, r * 0.82);
    ctx.lineTo(-r * 0.44, r * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    ctx.beginPath();
    ctx.arc(-r * 0.3, -r * 0.08, r * 0.22, 0, Math.PI * 2);
    ctx.arc(r * 0.3, -r * 0.08, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-r * 0.16, r * 0.48, r * 0.09, r * 0.34);
    ctx.fillRect(r * 0.07, r * 0.48, r * 0.09, r * 0.34);
  } else if (st.stickerType === 'cool-shades') {
    const r = iconR * 1.05;
    boundsW = r * 2.2;
    boundsH = r * 1.1;
    drawRoundedRect(ctx, -r * 0.98, -r * 0.34, r * 1.96, r * 0.22, r * 0.06);
    ctx.fill();
    drawRoundedRect(ctx, -r * 0.9, -r * 0.2, r * 0.78, r * 0.62, r * 0.22);
    ctx.fill();
    drawRoundedRect(ctx, r * 0.12, -r * 0.2, r * 0.78, r * 0.62, r * 0.22);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    drawRoundedRect(ctx, -r * 0.8, -r * 0.1, r * 0.58, r * 0.42, r * 0.14);
    ctx.fill();
    drawRoundedRect(ctx, r * 0.22, -r * 0.1, r * 0.58, r * 0.42, r * 0.14);
    ctx.fill();
  } else if (st.stickerType === 'exclamation') {
    const r = iconR * 0.95;
    drawRoundedRect(ctx, -r * 0.18, -r * 0.9, r * 0.36, r * 1.16, r * 0.18);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, r * 0.65, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'question') {
    const r = iconR * 0.92;
    ctx.lineWidth = Math.max(5.5, iconR * 0.22);
    ctx.beginPath();
    ctx.arc(0, -r * 0.35, r * 0.38, Math.PI, Math.PI * 0.35);
    ctx.quadraticCurveTo(0, r * 0.12, 0, r * 0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, r * 0.72, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.stickerType === 'hundred') {
    const r = iconR * 0.96;
    ctx.font = `900 ${Math.round(r * 1.05)}px "Montserrat", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('100', 0, -r * 0.12);
    ctx.lineWidth = Math.max(4, iconR * 0.14);
    ctx.beginPath();
    ctx.moveTo(-r * 0.78, r * 0.5);
    ctx.lineTo(r * 0.78, r * 0.5);
    ctx.moveTo(-r * 0.6, r * 0.78);
    ctx.lineTo(r * 0.6, r * 0.78);
    ctx.stroke();
  } else if (st.stickerType === 'diamond') {
    const r = iconR * 0.92;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.75);
    ctx.lineTo(r * 0.55, -r * 0.75);
    ctx.lineTo(r * 0.95, -r * 0.2);
    ctx.lineTo(0, r * 0.92);
    ctx.lineTo(-r * 0.95, -r * 0.2);
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'rocket') {
    const r = iconR * 0.95;
    ctx.save();
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.56, -r * 0.2, r * 0.38, r * 0.62);
    ctx.lineTo(-r * 0.38, r * 0.62);
    ctx.quadraticCurveTo(-r * 0.56, -r * 0.2, 0, -r);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#0d0e11';
    ctx.beginPath();
    ctx.arc(0, -r * 0.16, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (st.stickerType === 'boom') {
    const spikes = 11;
    const outerR = iconR * 0.98;
    const innerR = iconR * 0.52;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const ang = (i * Math.PI) / spikes - Math.PI / 2;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (st.stickerType === 'dollar') {
    const r = iconR * 1.05;
    ctx.font = `900 ${Math.round(r * 1.65)}px "Montserrat", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, r * 0.06);
  }

  // Dashed selection frame + interactive bottom-right corner resize handle
  if (isSelected) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2, width * 0.0024) / Math.max(0.35, finalScale);
    ctx.setLineDash([8 / Math.max(0.35, finalScale), 6 / Math.max(0.35, finalScale)]);
    drawRoundedRect(ctx, -boundsW / 2 - 10, -boundsH / 2 - 10, boundsW + 20, boundsH + 20, 12);
    ctx.stroke();
    ctx.setLineDash([]);

    const handleR = Math.max(10, Math.min(width, height) * 0.018) / Math.max(0.35, finalScale);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2.5, width * 0.003) / Math.max(0.35, finalScale);
    ctx.beginPath();
    ctx.arc(boundsW / 2 + 10, boundsH / 2 + 10, handleR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawDrawOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  width: number,
  height: number,
  isSelected: boolean
) {
  const strokes = clip.draw?.strokes;
  if (!strokes || strokes.length === 0) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity));
  ctx.translate(clip.x * width, clip.y * height);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(clip.scale, clip.scale);
  ctx.translate(-width / 2, -height / 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = Math.max(2, (stroke.size / 1080) * Math.min(width, height));

    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x * width, stroke.points[0].y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
    for (let i = 1; i < stroke.points.length; i++) {
      const prev = stroke.points[i - 1];
      const curr = stroke.points[i];
      const mx = ((prev.x + curr.x) / 2) * width;
      const my = ((prev.y + curr.y) / 2) * height;
      ctx.quadraticCurveTo(prev.x * width, prev.y * height, mx, my);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
  }

  if (isSelected) {
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(2, width * 0.0022);
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(12, 12, width - 24, height - 24);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

function drawTimelineEffectSpan(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number
) {
  const fx = clip.effectId || 'none';
  if (fx === 'none') return;
  const localTime = Math.max(0, time - clip.start);
  const progress = Math.min(1, localTime / Math.max(0.01, clip.duration));
  const intensity = Math.max(0, Math.min(1, (clip.effectIntensity ?? 75) / 100));
  if (intensity <= 0.01) return;

  // Smooth 0.15s feather in/out on timeline effect spans so cuts feel cinematic
  const fadeEdge = Math.min(0.15, clip.duration * 0.25);
  let spanAlpha = clip.opacity;
  if (fadeEdge > 0.01) {
    if (localTime < fadeEdge) spanAlpha *= localTime / fadeEdge;
    else if (clip.duration - localTime < fadeEdge) {
      spanAlpha *= Math.max(0, (clip.duration - localTime) / fadeEdge);
    }
  }
  const effIntensity = intensity * spanAlpha;
  if (effIntensity <= 0.01) return;

  // Frame-transform effects reuse one scratch canvas cleanly (no per-frame allocation)
  const needsFrameCopy =
    fx === 'slow-zoom' ||
    fx === 'shake' ||
    fx === 'soft-focus' ||
    fx === 'chromatic-ab' ||
    fx === 'zoom-pulse';

  if (needsFrameCopy) {
    if (!effectScratchCanvas) {
      effectScratchCanvas = document.createElement('canvas');
    }
    if (effectScratchCanvas.width !== width || effectScratchCanvas.height !== height) {
      effectScratchCanvas.width = width;
      effectScratchCanvas.height = height;
    }
    const sctx = effectScratchCanvas.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(ctx.canvas, 0, 0, width, height);

      ctx.save();
      if (fx === 'slow-zoom' || fx === 'zoom-pulse' || fx === 'shake') {
        let scale = 1;
        let ox = 0;
        let oy = 0;
        let rot = 0;
        if (fx === 'slow-zoom') {
          scale = 1 + 0.16 * progress * effIntensity;
        } else if (fx === 'zoom-pulse') {
          scale = 1 + Math.abs(Math.sin(localTime * 4.5)) * 0.09 * effIntensity;
        } else if (fx === 'shake') {
          scale = 1 + 0.06 * effIntensity;
          ox = Math.sin(localTime * 28) * width * 0.013 * effIntensity;
          oy = Math.cos(localTime * 23) * height * 0.011 * effIntensity;
          rot = Math.sin(localTime * 19) * 1.5 * effIntensity;
        }
        ctx.translate(width / 2 + ox, height / 2 + oy);
        ctx.rotate((rot * Math.PI) / 180);
        ctx.scale(scale, scale);
        ctx.drawImage(effectScratchCanvas, -width / 2, -height / 2, width, height);
      } else if (fx === 'soft-focus') {
        ctx.filter = `blur(${Math.max(0.5, 3.6 * effIntensity).toFixed(1)}px)`;
        ctx.drawImage(effectScratchCanvas, 0, 0, width, height);
        ctx.filter = 'none';
      } else if (fx === 'chromatic-ab') {
        const shift = Math.max(4, width * 0.016 * effIntensity);
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.34 * effIntensity;
        ctx.drawImage(effectScratchCanvas, -shift, 0, width, height);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(effectScratchCanvas, shift, 0, width, height);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
    return;
  }

  drawClipEffectsOverlay(ctx, clip, localTime, width, height, spanAlpha);
}

export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  time: number,
  width: number,
  height: number,
  mediaCache: MediaCache,
  options: RenderOptions = {}
): void {
  // GPU-friendly smoothing quality: medium in live preview for high FPS, high during export
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = options.isExporting ? 'high' : 'medium';

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // 1. Render main Video/Photo track with 22 smooth transitions
  if (!project.tracks.video.hidden) {
    const videoClips = project.clips
      .filter((c) => c.track === 'video')
      .sort((a, b) => a.start - b.start);

    const activeIdx = videoClips.findIndex(
      (c) => time >= c.start && time < c.start + c.duration
    );

    if (activeIdx !== -1) {
      const current = videoClips[activeIdx];
      const prev = activeIdx > 0 ? videoClips[activeIdx - 1] : null;
      const prevEnd = prev ? prev.start + prev.duration - 0.01 : 0;
      const localTime = time - current.start;
      const trDur = Math.min(current.transitionDuration || 0.6, current.duration * 0.5);
      const inTransition = current.transitionIn !== 'none' && localTime < trDur;

      if (inTransition && trDur > 0.01) {
        const p = easeInOutQuad(localTime / trDur);
        const tr = current.transitionIn;

        if (tr === 'crossfade') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 1, 0, false, Boolean(options.isExporting));
        } else if (tr === 'fade-black') {
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p * 2, 0, 0, 1, 0, false, Boolean(options.isExporting));
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, prev ? (p - 0.5) * 2 : p, 0, 0, 1, 0, false, Boolean(options.isExporting));
          }
        } else if (tr === 'fade-white' || tr === 'flash-red') {
          const flashRgb = tr === 'flash-red' ? '230,57,70' : '255,255,255';
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
            ctx.fillStyle = `rgba(${flashRgb},${(p * 2).toFixed(2)})`;
            ctx.fillRect(0, 0, width, height);
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
            const flashAlpha = prev ? Math.max(0, 1 - (p - 0.5) * 2) : Math.max(0, 1 - p);
            ctx.fillStyle = `rgba(${flashRgb},${flashAlpha.toFixed(2)})`;
            ctx.fillRect(0, 0, width, height);
          }
        } else if (tr === 'blur-dissolve') {
          const blurPx = Math.sin(p * Math.PI) * (options.isExporting ? 16 : 9);
          ctx.save();
          if (blurPx > 0.5) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 + (1 - p) * 0.05, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 1.05 - p * 0.05, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'slide-left') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, -width * p, 0, 1, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, width * (1 - p), 0, 1, 0, false, Boolean(options.isExporting));
        } else if (tr === 'slide-right') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, width * p, 0, 1, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, -width * (1 - p), 0, 1, 0, false, Boolean(options.isExporting));
        } else if (tr === 'slide-up') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, -height * p, 1, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, height * (1 - p), 1, 0, false, Boolean(options.isExporting));
        } else if (tr === 'slide-down') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, height * p, 1, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, -height * (1 - p), 1, 0, false, Boolean(options.isExporting));
        } else if (tr === 'zoom-in') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 + p * 0.35, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 0.8 + 0.2 * p, 0, false, Boolean(options.isExporting));
        } else if (tr === 'zoom-out') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 - p * 0.25, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 1.35 - 0.35 * p, 0, false, Boolean(options.isExporting));
        } else if (tr === 'wipe-right') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width * p, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'wipe-left') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.save();
          ctx.beginPath();
          ctx.rect(width * (1 - p), 0, width * p, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'wipe-diagonal') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          const span = (width + height) * p;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(span, 0);
          ctx.lineTo(0, span);
          ctx.closePath();
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'circle-open') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          const maxR = Math.hypot(width, height) * 0.55;
          ctx.save();
          ctx.beginPath();
          ctx.arc(width / 2, height / 2, maxR * p, 0, Math.PI * 2);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'diamond-open') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          const r = (width + height) * 0.55 * p;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(width / 2, height / 2 - r);
          ctx.lineTo(width / 2 + r, height / 2);
          ctx.lineTo(width / 2, height / 2 + r);
          ctx.lineTo(width / 2 - r, height / 2);
          ctx.closePath();
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'split-h') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          const halfW = (width / 2) * p;
          ctx.save();
          ctx.beginPath();
          ctx.rect(width / 2 - halfW, 0, halfW * 2, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'split-v') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          const halfH = (height / 2) * p;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, height / 2 - halfH, width, halfH * 2);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'blinds') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          const stripes = 6;
          const stripeW = width / stripes;
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < stripes; i++) {
            ctx.rect(i * stripeW, 0, stripeW * p, height);
          }
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'flash') {
          const glowPeak = Math.pow(Math.sin(p * Math.PI), 1.6);
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, 0, 1 + p * 0.08, 0, false, Boolean(options.isExporting));
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1.08 - p * 0.08, 0, false, Boolean(options.isExporting));
          }
          ctx.save();
          const radGrad = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.8);
          radGrad.addColorStop(0, `rgba(255,255,255,${Math.min(1, glowPeak * 1.15).toFixed(2)})`);
          radGrad.addColorStop(0.65, `rgba(255,244,214,${Math.min(0.92, glowPeak * 0.92).toFixed(2)})`);
          radGrad.addColorStop(1, `rgba(255,255,255,${Math.min(0.8, glowPeak * 0.78).toFixed(2)})`);
          ctx.fillStyle = radGrad;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        } else if (tr === 'push') {
          const pushP = easeOutCubic(localTime / trDur);
          const blurPx = Math.sin(pushP * Math.PI) * (options.isExporting ? 8 : 4);
          ctx.save();
          if (blurPx > 0.6) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, -width * pushP, 0, 1 - pushP * 0.06, 0, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, width * (1 - pushP), 0, 0.94 + pushP * 0.06, 0, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'shake') {
          const env = Math.sin(p * Math.PI);
          const sx = Math.sin(localTime * 72) * width * 0.042 * env;
          const sy = Math.cos(localTime * 58) * height * 0.032 * env;
          const rot = Math.sin(localTime * 64) * 4.2 * env;
          if (prev && p < 0.5) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, sx, sy, 1 + 0.1 * env, rot, false, Boolean(options.isExporting));
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1, -sx, -sy, 1 + 0.1 * env, -rot, false, Boolean(options.isExporting));
          }
        } else if (tr === 'spin') {
          const spinBlur = Math.sin(p * Math.PI) * (options.isExporting ? 10 : 5);
          ctx.save();
          if (spinBlur > 0.5) ctx.filter = `blur(${spinBlur.toFixed(1)}px)`;
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 + p * 0.28, p * 55, false, Boolean(options.isExporting));
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 0.82 + 0.18 * p, -(1 - p) * 55, false, Boolean(options.isExporting));
          ctx.restore();
        } else if (tr === 'glitch') {
          const jitter = Math.sin(localTime * 95) * width * 0.03 * (1 - p);
          if (prev && p < 0.5) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, jitter, 0, 1, 0, false, Boolean(options.isExporting));
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1, -jitter, 0, 1, 0, false, Boolean(options.isExporting));
          }
          ctx.save();
          ctx.globalAlpha = 0.28 * (1 - p);
          ctx.fillStyle = '#f24957';
          ctx.fillRect(0, (localTime * 800) % height, width, height * 0.06);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(0, (localTime * 1150 + 200) % height, width, height * 0.04);
          ctx.restore();
        } else {
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, !options.isExporting && options.selectedClipId === current.id, Boolean(options.isExporting));
        }
      } else {
        drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, 0, 1, 0, !options.isExporting && options.selectedClipId === current.id, Boolean(options.isExporting));
      }
    }
  }

  // 2. Render PiP (Picture-in-Picture / Multi-Lane Video Layers V2, V3, V4... stacked by laneIndex)
  if (!project.tracks.pip?.hidden) {
    const pipClips = project.clips
      .filter((c) => c.track === 'pip' && time >= c.start && time < c.start + c.duration)
      .sort((a, b) => (a.laneIndex ?? 0) - (b.laneIndex ?? 0) || a.start - b.start);

    pipClips.forEach((clip) => {
      const isSelected = !options.isExporting && options.selectedClipId === clip.id;
      drawPipVisualClip(ctx, clip, time, width, height, mediaCache, isSelected, Boolean(options.isExporting));
    });
  }

  // 3. Render Timeline Effect Spans & Overlay track (Effect spans first, then Text, Stickers, and Draw)
  if (!project.tracks.overlay.hidden) {
    const activeOverlays = project.clips
      .filter((c) => c.track === 'overlay' && time >= c.start && time < c.start + c.duration)
      .sort((a, b) => a.start - b.start);

    // 3a. Standalone lightweight timeline effect spans affect video + PiP underneath text/stickers
    activeOverlays.forEach((clip) => {
      if (clip.kind === 'effect') {
        drawTimelineEffectSpan(ctx, clip, time, width, height);
      }
    });

    const activeCaptions = activeOverlays.filter((c) => c.kind === 'text' && c.id.startsWith('cap-'));
    const latestCaptionId =
      activeCaptions.length > 0 ? activeCaptions[activeCaptions.length - 1].id : null;

    // 3b. Text, Stickers, and Freehand Draw stay crisp above video & effects
    activeOverlays.forEach((clip) => {
      if (clip.kind === 'effect') return;
      if (clip.kind === 'text' && clip.id.startsWith('cap-') && clip.id !== latestCaptionId) {
        return;
      }
      const isSelected = !options.isExporting && options.selectedClipId === clip.id;
      if (clip.kind === 'text') {
        const cachedBitmap = !isSelected ? options.cachedTextOverlays?.get(clip.id) : undefined;
        if (cachedBitmap && clip.text) {
          drawCachedTextOverlay(ctx, clip, cachedBitmap, time, width, height);
        } else {
          drawTextOverlay(ctx, clip, time, width, height, isSelected);
        }
      } else if (clip.kind === 'sticker') {
        const cachedSticker = !isSelected ? options.cachedStickerOverlays?.get(clip.id) : undefined;
        if (cachedSticker && clip.sticker) {
          drawCachedStickerOverlay(ctx, clip, cachedSticker, time, width, height);
        } else {
          drawStickerOverlay(ctx, clip, time, width, height, isSelected, mediaCache);
        }
      } else if (clip.kind === 'draw') {
        drawDrawOverlay(ctx, clip, width, height, isSelected);
      }
    });
  }

  // 3. Center magnetic snap guides when dragging overlays in preview
  if (!options.isExporting && options.showGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 73, 87, 0.88)';
    ctx.lineWidth = Math.max(1.5, width * 0.0015);
    ctx.setLineDash([6, 6]);
    if (options.snapGuideX) {
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.stroke();
    }
    if (options.snapGuideY) {
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

import { FILTER_PRESETS } from '../data/presets';
import { EditorProject, TimelineClip } from '../types/editor';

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

function buildFilterString(clip: TimelineClip): {
  filter: string;
  tintColor?: string;
  tintAlpha?: number;
  vignette: number;
  fade: number;
} {
  const adj = clip.adjustments;
  const preset =
    clip.filterId === 'none' ? undefined : FILTER_PRESETS.find((f) => f.id === clip.filterId);

  // Fast path: skip array allocation when untouched
  if (
    (!preset || preset.cssFilter === 'none') &&
    adj.brightness === 0 &&
    adj.contrast === 0 &&
    adj.saturation === 0 &&
    adj.warmth === 0 &&
    (!adj.hue || adj.hue === 0) &&
    adj.blur === 0
  ) {
    return {
      filter: 'none',
      tintColor: preset?.tintColor,
      tintAlpha: preset?.tintAlpha,
      vignette: adj.vignette || 0,
      fade: adj.fade || 0,
    };
  }

  const parts: string[] = [];

  if (preset && preset.cssFilter !== 'none') {
    parts.push(preset.cssFilter);
  }

  if (adj.brightness !== 0) parts.push(`brightness(${(1 + adj.brightness / 100).toFixed(2)})`);
  if (adj.contrast !== 0) parts.push(`contrast(${(1 + adj.contrast / 100).toFixed(2)})`);
  if (adj.saturation !== 0) parts.push(`saturate(${(1 + adj.saturation / 100).toFixed(2)})`);
  if (adj.warmth > 0) parts.push(`sepia(${(adj.warmth / 140).toFixed(2)})`);
  if (adj.warmth < 0) parts.push(`hue-rotate(${Math.round(adj.warmth * 0.25)}deg)`);
  if (adj.hue && adj.hue !== 0) parts.push(`hue-rotate(${Math.round(adj.hue)}deg)`);
  if (adj.blur > 0) parts.push(`blur(${adj.blur.toFixed(1)}px)`);

  return {
    filter: parts.length > 0 ? parts.join(' ') : 'none',
    tintColor: preset?.tintColor,
    tintAlpha: preset?.tintAlpha,
    vignette: adj.vignette || 0,
    fade: adj.fade || 0,
  };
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
  extraRotation = 0
) {
  const resolved = resolveDrawableSource(clip, mediaCache);
  if (!resolved) return;

  const { drawable: source, srcW, srcH } = resolved;

  const localTime = Math.max(0, time - clip.start);
  const progress = Math.min(1, localTime / Math.max(0.01, clip.duration));

  // Ken Burns & camera motion presets
  let motionScale = 1;
  let motionOffsetX = 0;
  let motionOffsetY = 0;
  let motionRot = 0;
  if (clip.motion === 'zoom-in') {
    motionScale = 1 + 0.14 * progress;
  } else if (clip.motion === 'zoom-out') {
    motionScale = 1.14 - 0.14 * progress;
  } else if (clip.motion === 'pan-left') {
    motionScale = 1.12;
    motionOffsetX = width * (0.04 - 0.08 * progress);
  } else if (clip.motion === 'pan-right') {
    motionScale = 1.12;
    motionOffsetX = width * (-0.04 + 0.08 * progress);
  } else if (clip.motion === 'pan-up') {
    motionScale = 1.12;
    motionOffsetY = height * (0.04 - 0.08 * progress);
  } else if (clip.motion === 'pan-down') {
    motionScale = 1.12;
    motionOffsetY = height * (-0.04 + 0.08 * progress);
  } else if (clip.motion === 'handheld') {
    motionScale = 1.07;
    motionOffsetX = Math.sin(localTime * 2.1) * width * 0.012;
    motionOffsetY = Math.cos(localTime * 1.7) * height * 0.012;
    motionRot = Math.sin(localTime * 1.4) * 1.1;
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

  // Contain-fit dimensions
  let containW = width;
  let containH = height;
  if (srcRatio > canvasRatio) {
    containW = width;
    containH = width / srcRatio;
  } else {
    containH = height;
    containW = height * srcRatio;
  }

  const isContain = clip.fitMode === 'contain';
  const drawW = isContain ? containW : coverW;
  const drawH = isContain ? containH : coverH;

  const { filter, tintColor, tintAlpha, vignette, fade } = buildFilterString(clip);

  // Canvas backdrop when using Fit/Contain mode (CapCut signature blurred fill!)
  if (isContain) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
    const bgMode = clip.canvasBg || 'blur';
    if (bgMode === 'blur') {
      ctx.filter = 'blur(26px) brightness(0.65)';
      ctx.drawImage(source, (width - coverW) / 2, (height - coverH) / 2, coverW, coverH);
      ctx.filter = 'none';
    } else if (bgMode === 'white') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, width, height);
    } else if (bgMode === 'redfox') {
      const g = ctx.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, '#2a0b12');
      g.addColorStop(1, '#0b0a0e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle = '#07080a';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
  ctx.translate(clip.x * width + offsetX + motionOffsetX, clip.y * height + offsetY + motionOffsetY);
  ctx.rotate(((clip.rotation + extraRotation + motionRot) * Math.PI) / 180);
  const finalScale = clip.scale * motionScale * extraScale;
  ctx.scale(finalScale * (clip.flipH ? -1 : 1), finalScale * (clip.flipV ? -1 : 1));

  if (filter !== 'none') {
    ctx.filter = filter;
  }

  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.filter = 'none';

  // Subtle film tint overlay
  if (tintColor && tintAlpha) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = tintColor;
    ctx.globalAlpha = tintAlpha * clip.opacity * extraAlpha * 2.2;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  // Matte fade lift
  if (fade > 0) {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(38, 36, 44, ${(fade / 100).toFixed(2)})`;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  ctx.restore();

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
}

function drawPipVisualClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number,
  mediaCache: MediaCache,
  isSelected: boolean
) {
  const resolved = resolveDrawableSource(clip, mediaCache);
  if (!resolved) return;

  const { drawable: source, srcW, srcH } = resolved;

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
        offsetX = width * 0.4 * (1 - trP);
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

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
  ctx.translate(clip.x * width + offsetX, clip.y * height + offsetY);
  ctx.rotate(((clip.rotation + extraRot) * Math.PI) / 180);
  const finalScale = clip.scale * extraScale;
  ctx.scale(finalScale * (clip.flipH ? -1 : 1), finalScale * (clip.flipV ? -1 : 1));

  // Subtle floating drop shadow for layered depth
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = Math.max(12, Math.min(width, height) * 0.028);
  ctx.shadowOffsetY = Math.max(4, Math.min(width, height) * 0.008);
  ctx.fillStyle = '#09090b';
  drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, radius);
  ctx.fill();
  ctx.restore();

  // Clip rounded corners and draw media
  ctx.save();
  drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, radius);
  ctx.clip();

  if (filter !== 'none') {
    ctx.filter = filter;
  }
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.filter = 'none';

  if (tintColor && tintAlpha) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = tintColor;
    ctx.globalAlpha = tintAlpha * clip.opacity * extraAlpha * 2;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.restore();

  // Clean hairline border around PiP frame + corner resize handle when selected
  ctx.strokeStyle = isSelected ? '#f24957' : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = isSelected ? Math.max(3, width * 0.004) : Math.max(1.5, width * 0.002);
  if (isSelected) ctx.setLineDash([10, 6]);
  drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, radius);
  ctx.stroke();
  ctx.setLineDash([]);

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

function drawTextOverlay(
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

  ctx.font = `${tp.fontWeight} ${fontSizePx}px "${tp.fontFamily}", "Cairo", "IBM Plex Sans Arabic", sans-serif`;
  ctx.direction = /[\u0600-\u06FF]/.test(visibleText) ? 'rtl' : 'ltr';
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

  const padX = fontSizePx * 0.48;
  const padY = fontSizePx * 0.28;
  const boxW = maxLineWidth + padX * 2;
  const boxH = lines.length * lineHeight + padY * 2;

  // Background box
  if (tp.backgroundOpacity > 0.01) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha * tp.backgroundOpacity));
    ctx.fillStyle = tp.backgroundColor;
    drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, fontSizePx * 0.22);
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
    } else {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
      ctx.shadowBlur = fontSizePx * 0.18;
      ctx.shadowOffsetY = fontSizePx * 0.05;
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

function drawStickerOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  time: number,
  width: number,
  height: number,
  isSelected: boolean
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

  if (st.stickerType === 'frame') {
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

  ctx.fillStyle = '#07080a';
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
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p);
          drawVisualClip(ctx, current, time, width, height, mediaCache, p);
        } else if (tr === 'fade-black') {
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p * 2);
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, prev ? (p - 0.5) * 2 : p);
          }
        } else if (tr === 'fade-white' || tr === 'flash-red') {
          const flashRgb = tr === 'flash-red' ? '230,57,70' : '255,255,255';
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
            ctx.fillStyle = `rgba(${flashRgb},${(p * 2).toFixed(2)})`;
            ctx.fillRect(0, 0, width, height);
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
            const flashAlpha = prev ? Math.max(0, 1 - (p - 0.5) * 2) : Math.max(0, 1 - p);
            ctx.fillStyle = `rgba(${flashRgb},${flashAlpha.toFixed(2)})`;
            ctx.fillRect(0, 0, width, height);
          }
        } else if (tr === 'blur-dissolve') {
          const blurPx = Math.sin(p * Math.PI) * (options.isExporting ? 16 : 9);
          ctx.save();
          if (blurPx > 0.5) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 + (1 - p) * 0.05);
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 1.05 - p * 0.05);
          ctx.restore();
        } else if (tr === 'slide-left') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, -width * p, 0);
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, width * (1 - p), 0);
        } else if (tr === 'slide-right') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, width * p, 0);
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, -width * (1 - p), 0);
        } else if (tr === 'slide-up') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, -height * p);
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, height * (1 - p));
        } else if (tr === 'slide-down') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, 0, height * p);
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, 0, -height * (1 - p));
        } else if (tr === 'zoom-in') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 + p * 0.35);
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 0.8 + 0.2 * p);
        } else if (tr === 'zoom-out') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 - p * 0.25);
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 1.35 - 0.35 * p);
        } else if (tr === 'wipe-right') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width * p, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'wipe-left') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          ctx.save();
          ctx.beginPath();
          ctx.rect(width * (1 - p), 0, width * p, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'wipe-diagonal') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const span = (width + height) * p;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(span, 0);
          ctx.lineTo(0, span);
          ctx.closePath();
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'circle-open') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const maxR = Math.hypot(width, height) * 0.55;
          ctx.save();
          ctx.beginPath();
          ctx.arc(width / 2, height / 2, maxR * p, 0, Math.PI * 2);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'diamond-open') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const r = (width + height) * 0.55 * p;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(width / 2, height / 2 - r);
          ctx.lineTo(width / 2 + r, height / 2);
          ctx.lineTo(width / 2, height / 2 + r);
          ctx.lineTo(width / 2 - r, height / 2);
          ctx.closePath();
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'split-h') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const halfW = (width / 2) * p;
          ctx.save();
          ctx.beginPath();
          ctx.rect(width / 2 - halfW, 0, halfW * 2, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'split-v') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const halfH = (height / 2) * p;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, height / 2 - halfH, width, halfH * 2);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'blinds') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const stripes = 6;
          const stripeW = width / stripes;
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < stripes; i++) {
            ctx.rect(i * stripeW, 0, stripeW * p, height);
          }
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
          ctx.restore();
        } else if (tr === 'spin') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1 - p, 0, 0, 1 + p * 0.25, p * 45);
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0, 0.85 + 0.15 * p, -(1 - p) * 45);
        } else if (tr === 'glitch') {
          const jitter = Math.sin(localTime * 95) * width * 0.03 * (1 - p);
          if (prev && p < 0.5) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1, jitter, 0);
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1, -jitter, 0);
          }
          ctx.save();
          ctx.globalAlpha = 0.28 * (1 - p);
          ctx.fillStyle = '#f24957';
          ctx.fillRect(0, (localTime * 800) % height, width, height * 0.06);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(0, (localTime * 1150 + 200) % height, width, height * 0.04);
          ctx.restore();
        } else {
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
        }
      } else {
        drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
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
      drawPipVisualClip(ctx, clip, time, width, height, mediaCache, isSelected);
    });
  }

  // 3. Render Overlay track (Text & Stickers; enforce single active auto-caption per frame to prevent stacking)
  if (!project.tracks.overlay.hidden) {
    const activeOverlays = project.clips
      .filter((c) => c.track === 'overlay' && time >= c.start && time < c.start + c.duration)
      .sort((a, b) => a.start - b.start);

    const activeCaptions = activeOverlays.filter((c) => c.kind === 'text' && c.id.startsWith('cap-'));
    const latestCaptionId =
      activeCaptions.length > 0 ? activeCaptions[activeCaptions.length - 1].id : null;

    activeOverlays.forEach((clip) => {
      if (clip.kind === 'text' && clip.id.startsWith('cap-') && clip.id !== latestCaptionId) {
        return;
      }
      const isSelected = !options.isExporting && options.selectedClipId === clip.id;
      if (clip.kind === 'text') {
        drawTextOverlay(ctx, clip, time, width, height, isSelected);
      } else if (clip.kind === 'sticker') {
        drawStickerOverlay(ctx, clip, time, width, height, isSelected);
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

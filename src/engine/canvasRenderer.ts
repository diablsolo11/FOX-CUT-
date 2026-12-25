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
  const preset = FILTER_PRESETS.find((f) => f.id === clip.filterId);
  const parts: string[] = [];

  if (preset && preset.cssFilter !== 'none') {
    parts.push(preset.cssFilter);
  }

  const adj = clip.adjustments;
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
  const source =
    clip.kind === 'video'
      ? mediaCache.videos.get(clip.src || '')
      : mediaCache.images.get(clip.src || '');

  if (!source) return;

  let srcW = 1920;
  let srcH = 1080;
  if (source instanceof HTMLVideoElement) {
    if (source.readyState < 2) return;
    srcW = source.videoWidth || 1920;
    srcH = source.videoHeight || 1080;
  } else {
    if (!source.complete || source.naturalWidth === 0) return;
    srcW = source.naturalWidth;
    srcH = source.naturalHeight;
  }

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

  const localTime = Math.max(0, time - clip.start);
  const animDur = Math.min(0.45, clip.duration * 0.35);
  const animP = animDur > 0 ? Math.min(1, localTime / animDur) : 1;

  let alpha = clip.opacity;
  let animScale = 1;
  let animOffsetY = 0;
  let animOffsetX = 0;
  let visibleText = tp.content;

  if (tp.animation === 'fade') {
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

  // Smooth exit fade in final 0.22s
  const remaining = clip.start + clip.duration - time;
  if (remaining < 0.22 && clip.duration > 0.6) {
    alpha *= Math.max(0, remaining / 0.22);
  }

  const fontSizePx = Math.max(16, (tp.fontSize / 1080) * height);
  const lines = visibleText.split('\n');
  const lineHeight = fontSizePx * 1.32;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(clip.x * width + animOffsetX, clip.y * height + animOffsetY);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(clip.scale * animScale, clip.scale * animScale);

  ctx.font = `${tp.fontWeight} ${fontSizePx}px "${tp.fontFamily}", "Cairo", "IBM Plex Sans Arabic", sans-serif`;
  ctx.textAlign = tp.align;
  ctx.textBaseline = 'middle';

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

  // Selection outline in preview
  if (isSelected) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2, width * 0.0022);
    ctx.setLineDash([8, 6]);
    drawRoundedRect(ctx, -boxW / 2 - 10, -boxH / 2 - 10, boxW + 20, boxH + 20, 10);
    ctx.stroke();
    ctx.setLineDash([]);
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

  const baseUnit = height * 0.054;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(clip.x * width, clip.y * height);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(clip.scale * animScale, clip.scale * animScale);

  let boundsW = baseUnit * 5.2;
  let boundsH = baseUnit * 1.45;

  if (st.stickerType === 'frame') {
    const fw = width * 0.86;
    const fh = height * 0.84;
    const corner = baseUnit * 0.85;
    boundsW = fw;
    boundsH = fh;
    ctx.strokeStyle = st.accentColor;
    ctx.lineWidth = Math.max(2.5, height * 0.003);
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

    ctx.font = `600 ${baseUnit * 0.42}px "JetBrains Mono", monospace`;
    ctx.fillStyle = st.accentColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(st.label || '24 FPS · RAW', x1 + corner * 0.35, y1 + corner * 0.35);
  } else {
    ctx.font = `700 ${baseUnit * 0.46}px "Cairo", "IBM Plex Sans Arabic", sans-serif`;
    const textW = ctx.measureText(st.label || '').width;
    const iconSlot = baseUnit * 0.9;
    boundsW = Math.max(baseUnit * 3.2, textW + iconSlot + baseUnit * 0.95);
    boundsH = baseUnit * 1.25;

    ctx.fillStyle =
      st.stickerType === 'live' || st.stickerType === 'hot'
        ? st.accentColor
        : 'rgba(13, 12, 16, 0.86)';
    ctx.strokeStyle = st.accentColor;
    ctx.lineWidth = Math.max(2, height * 0.0024);
    drawRoundedRect(ctx, -boundsW / 2, -boundsH / 2, boundsW, boundsH, boundsH * 0.28);
    ctx.fill();
    ctx.stroke();

    const gx = -boundsW / 2 + baseUnit * 0.62;
    const iconColor =
      st.stickerType === 'live' || st.stickerType === 'hot' ? '#ffffff' : st.accentColor;
    ctx.fillStyle = iconColor;
    ctx.strokeStyle = iconColor;

    if (st.stickerType === 'rec' || st.stickerType === 'live') {
      const blink = Math.floor(time * 2.4) % 2 === 0 ? 1 : 0.3;
      ctx.save();
      ctx.globalAlpha *= blink;
      ctx.beginPath();
      ctx.arc(gx, 0, baseUnit * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (st.stickerType === 'redfox') {
      // Sharp geometric fox head glyph
      const r = baseUnit * 0.28;
      ctx.beginPath();
      ctx.moveTo(gx - r, -r * 0.9);
      ctx.lineTo(gx - r * 0.25, -r * 0.25);
      ctx.lineTo(gx + r * 0.25, -r * 0.25);
      ctx.lineTo(gx + r, -r * 0.9);
      ctx.lineTo(gx + r * 0.8, r * 0.15);
      ctx.lineTo(gx, r);
      ctx.lineTo(gx - r * 0.8, r * 0.15);
      ctx.closePath();
      ctx.fill();
    } else if (st.stickerType === 'location') {
      ctx.beginPath();
      ctx.arc(gx, -baseUnit * 0.08, baseUnit * 0.2, Math.PI, 0);
      ctx.lineTo(gx, baseUnit * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0d0e11';
      ctx.beginPath();
      ctx.arc(gx, -baseUnit * 0.08, baseUnit * 0.075, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.stickerType === 'heart') {
      const r = baseUnit * 0.14;
      ctx.beginPath();
      ctx.moveTo(gx, r * 1.6);
      ctx.bezierCurveTo(gx - r * 2.2, r * 0.2, gx - r * 2.0, -r * 1.8, gx, -r * 0.5);
      ctx.bezierCurveTo(gx + r * 2.0, -r * 1.8, gx + r * 2.2, r * 0.2, gx, r * 1.6);
      ctx.fill();
    } else if (st.stickerType === 'star' || st.stickerType === 'sparkle') {
      const spikes = st.stickerType === 'sparkle' ? 4 : 5;
      const outerR = baseUnit * 0.26;
      const innerR = baseUnit * (st.stickerType === 'sparkle' ? 0.08 : 0.11);
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const rad = i % 2 === 0 ? outerR : innerR;
        const ang = (i * Math.PI) / spikes - Math.PI / 2;
        const px = gx + Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else if (st.stickerType === 'crown') {
      const r = baseUnit * 0.26;
      ctx.beginPath();
      ctx.moveTo(gx - r, r * 0.7);
      ctx.lineTo(gx - r, -r * 0.5);
      ctx.lineTo(gx - r * 0.4, r * 0.1);
      ctx.lineTo(gx, -r * 0.75);
      ctx.lineTo(gx + r * 0.4, r * 0.1);
      ctx.lineTo(gx + r, -r * 0.5);
      ctx.lineTo(gx + r, r * 0.7);
      ctx.closePath();
      ctx.fill();
    } else if (st.stickerType === 'lightning') {
      const r = baseUnit * 0.28;
      ctx.beginPath();
      ctx.moveTo(gx + r * 0.15, -r);
      ctx.lineTo(gx - r * 0.65, r * 0.08);
      ctx.lineTo(gx - r * 0.05, r * 0.08);
      ctx.lineTo(gx - r * 0.25, r);
      ctx.lineTo(gx + r * 0.65, -r * 0.12);
      ctx.lineTo(gx + r * 0.05, -r * 0.12);
      ctx.closePath();
      ctx.fill();
    } else if (st.stickerType === 'fire' || st.stickerType === 'hot') {
      const r = baseUnit * 0.26;
      ctx.beginPath();
      ctx.moveTo(gx, -r);
      ctx.bezierCurveTo(gx + r * 0.9, -r * 0.2, gx + r * 0.75, r * 0.9, gx, r);
      ctx.bezierCurveTo(gx - r * 0.75, r * 0.9, gx - r * 0.9, -r * 0.2, gx, -r);
      ctx.fill();
    } else if (st.stickerType === 'verified') {
      ctx.beginPath();
      ctx.arc(gx, 0, baseUnit * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, height * 0.0025);
      ctx.beginPath();
      ctx.moveTo(gx - baseUnit * 0.1, 0);
      ctx.lineTo(gx - baseUnit * 0.02, baseUnit * 0.09);
      ctx.lineTo(gx + baseUnit * 0.12, -baseUnit * 0.09);
      ctx.stroke();
    } else if (st.stickerType === 'bell') {
      const r = baseUnit * 0.24;
      ctx.beginPath();
      ctx.arc(gx, -r * 0.1, r * 0.7, Math.PI, 0);
      ctx.lineTo(gx + r * 0.9, r * 0.65);
      ctx.lineTo(gx - r * 0.9, r * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(gx, r * 0.85, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.stickerType === 'music') {
      const r = baseUnit * 0.24;
      ctx.lineWidth = Math.max(2.2, height * 0.0028);
      ctx.beginPath();
      ctx.moveTo(gx - r * 0.2, r * 0.6);
      ctx.lineTo(gx - r * 0.2, -r * 0.7);
      ctx.lineTo(gx + r * 0.65, -r * 0.9);
      ctx.lineTo(gx + r * 0.65, r * 0.35);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gx - r * 0.4, r * 0.6, r * 0.26, 0, Math.PI * 2);
      ctx.arc(gx + r * 0.45, r * 0.35, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.stickerType === 'like') {
      const r = baseUnit * 0.24;
      drawRoundedRect(ctx, gx - r * 0.7, -r * 0.2, r * 1.4, r * 1.0, r * 0.25);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(gx - r * 0.2, -r * 0.2);
      ctx.lineTo(gx + r * 0.1, -r * 0.95);
      ctx.lineTo(gx + r * 0.45, -r * 0.2);
      ctx.closePath();
      ctx.fill();
    } else if (st.stickerType === 'trophy') {
      const r = baseUnit * 0.24;
      ctx.beginPath();
      ctx.moveTo(gx - r * 0.75, -r * 0.8);
      ctx.lineTo(gx + r * 0.75, -r * 0.8);
      ctx.quadraticCurveTo(gx + r * 0.6, r * 0.35, gx, r * 0.45);
      ctx.quadraticCurveTo(gx - r * 0.6, r * 0.35, gx - r * 0.75, -r * 0.8);
      ctx.fill();
      ctx.fillRect(gx - r * 0.45, r * 0.55, r * 0.9, r * 0.28);
    } else if (st.stickerType === 'arrow') {
      ctx.lineWidth = Math.max(2.5, height * 0.003);
      ctx.beginPath();
      ctx.moveTo(gx - baseUnit * 0.22, 0);
      ctx.lineTo(gx + baseUnit * 0.2, 0);
      ctx.moveTo(gx + baseUnit * 0.05, -baseUnit * 0.16);
      ctx.lineTo(gx + baseUnit * 0.22, 0);
      ctx.lineTo(gx + baseUnit * 0.05, baseUnit * 0.16);
      ctx.stroke();
    } else {
      // Subscribe / NEW play triangle
      ctx.beginPath();
      ctx.moveTo(gx - baseUnit * 0.14, -baseUnit * 0.2);
      ctx.lineTo(gx + baseUnit * 0.24, 0);
      ctx.lineTo(gx - baseUnit * 0.14, baseUnit * 0.2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.label, gx + baseUnit * 0.48, 0);
  }

  if (isSelected) {
    ctx.strokeStyle = '#f24957';
    ctx.lineWidth = Math.max(2, width * 0.0022);
    ctx.setLineDash([8, 6]);
    drawRoundedRect(ctx, -boundsW / 2 - 10, -boundsH / 2 - 10, boundsW + 20, boundsH + 20, 10);
    ctx.stroke();
    ctx.setLineDash([]);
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
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#07080a';
  ctx.fillRect(0, 0, width, height);

  // 1. Render main Video/Photo track with 15 transitions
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
        } else if (tr === 'fade-white') {
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
            ctx.fillStyle = `rgba(255,255,255,${(p * 2).toFixed(2)})`;
            ctx.fillRect(0, 0, width, height);
          } else {
            drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
            const flashAlpha = prev ? Math.max(0, 1 - (p - 0.5) * 2) : Math.max(0, 1 - p);
            ctx.fillStyle = `rgba(255,255,255,${flashAlpha.toFixed(2)})`;
            ctx.fillRect(0, 0, width, height);
          }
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
        } else if (tr === 'circle-open') {
          if (prev) drawVisualClip(ctx, prev, prevEnd, width, height, mediaCache, 1);
          const maxR = Math.hypot(width, height) * 0.55;
          ctx.save();
          ctx.beginPath();
          ctx.arc(width / 2, height / 2, maxR * p, 0, Math.PI * 2);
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
          // Horizontal RGB glitch bars
          ctx.save();
          ctx.globalAlpha = 0.28 * (1 - p);
          ctx.fillStyle = '#f24957';
          ctx.fillRect(0, ((localTime * 800) % height), width, height * 0.06);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(0, ((localTime * 1150 + 200) % height), width, height * 0.04);
          ctx.restore();
        } else {
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
        }
      } else {
        drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
      }
    }
  }

  // 2. Render Overlay track (Text & Stickers)
  if (!project.tracks.overlay.hidden) {
    const overlays = project.clips
      .filter((c) => c.track === 'overlay' && time >= c.start && time < c.start + c.duration)
      .sort((a, b) => a.start - b.start);

    overlays.forEach((clip) => {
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

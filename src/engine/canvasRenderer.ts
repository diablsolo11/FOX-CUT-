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

function buildFilterString(clip: TimelineClip): { filter: string; tintColor?: string; tintAlpha?: number } {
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
  if (adj.blur > 0) parts.push(`blur(${adj.blur.toFixed(1)}px)`);

  return {
    filter: parts.length > 0 ? parts.join(' ') : 'none',
    tintColor: preset?.tintColor,
    tintAlpha: preset?.tintAlpha,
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
  extraScale = 1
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

  // Ken Burns motion offsets
  let motionScale = 1;
  let motionOffsetX = 0;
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
  }

  // Cover-fit calculation
  const canvasRatio = width / height;
  const srcRatio = srcW / srcH;
  let drawW = width;
  let drawH = height;
  if (srcRatio > canvasRatio) {
    drawH = height;
    drawW = height * srcRatio;
  } else {
    drawW = width;
    drawH = width / srcRatio;
  }

  const { filter, tintColor, tintAlpha } = buildFilterString(clip);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * extraAlpha));
  ctx.translate(clip.x * width + offsetX + motionOffsetX, clip.y * height);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  const finalScale = clip.scale * motionScale * extraScale;
  ctx.scale(finalScale * (clip.flipH ? -1 : 1), finalScale * (clip.flipV ? -1 : 1));

  if (filter !== 'none') {
    ctx.filter = filter;
  }

  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);

  ctx.filter = 'none';

  // Subtle film tint overlay if defined on filter preset
  if (tintColor && tintAlpha) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = tintColor;
    ctx.globalAlpha = tintAlpha * clip.opacity * extraAlpha * 2.2;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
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

  const localTime = Math.max(0, time - clip.start);
  const animDur = Math.min(0.45, clip.duration * 0.35);
  const animP = animDur > 0 ? Math.min(1, localTime / animDur) : 1;

  let alpha = clip.opacity;
  let animScale = 1;
  let animOffsetY = 0;
  let visibleText = tp.content;

  if (tp.animation === 'fade') {
    alpha *= easeOutCubic(animP);
  } else if (tp.animation === 'pop') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animScale = 0.72 + 0.28 * (p < 0.8 ? p * 1.15 : 1.0 - (p - 0.8) * 0.4);
  } else if (tp.animation === 'slide-up') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animOffsetY = (1 - p) * (height * 0.05);
  } else if (tp.animation === 'typewriter') {
    const typeDur = Math.min(1.4, clip.duration * 0.65);
    const charRatio = Math.min(1, localTime / Math.max(0.1, typeDur));
    const charCount = Math.max(1, Math.ceil(tp.content.length * charRatio));
    visibleText = tp.content.slice(0, charCount);
  }

  // Smooth exit fade in final 0.25s
  const remaining = clip.start + clip.duration - time;
  if (remaining < 0.25 && clip.duration > 0.6) {
    alpha *= Math.max(0, remaining / 0.25);
  }

  const fontSizePx = Math.max(16, (tp.fontSize / 1080) * height);
  const lines = visibleText.split('\n');
  const lineHeight = fontSizePx * 1.32;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(clip.x * width, clip.y * height + animOffsetY);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(clip.scale * animScale, clip.scale * animScale);

  ctx.font = `${tp.fontWeight} ${fontSizePx}px "${tp.fontFamily}", "IBM Plex Sans Arabic", sans-serif`;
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
    // Soft cinematic drop shadow for legibility on bright frames
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = fontSizePx * 0.18;
    ctx.shadowOffsetY = fontSizePx * 0.05;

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
  if (st.animation === 'pop') {
    const p = easeOutCubic(animP);
    alpha *= p;
    animScale = 0.65 + 0.35 * p;
  }
  if (st.animation === 'slide-up') {
    alpha *= easeOutCubic(animP);
  }

  const baseUnit = height * 0.055;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(clip.x * width, clip.y * height);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(clip.scale * animScale, clip.scale * animScale);

  let boundsW = baseUnit * 5.2;
  let boundsH = baseUnit * 1.45;

  if (st.stickerType === 'frame') {
    // Full-frame camera viewfinder corners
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
    ctx.font = `700 ${baseUnit * 0.48}px "Cairo", "IBM Plex Sans Arabic", sans-serif`;
    const textW = ctx.measureText(st.label || '').width;
    const iconSlot = baseUnit * 0.9;
    boundsW = Math.max(baseUnit * 3.2, textW + iconSlot + baseUnit * 0.9);
    boundsH = baseUnit * 1.25;

    // Clean studio badge backing
    ctx.fillStyle = 'rgba(13, 14, 17, 0.82)';
    ctx.strokeStyle = st.accentColor;
    ctx.lineWidth = Math.max(2, height * 0.0024);
    drawRoundedRect(ctx, -boundsW / 2, -boundsH / 2, boundsW, boundsH, boundsH * 0.28);
    ctx.fill();
    ctx.stroke();

    // Vector glyph on left
    const gx = -boundsW / 2 + baseUnit * 0.62;
    ctx.fillStyle = st.accentColor;
    ctx.strokeStyle = st.accentColor;

    if (st.stickerType === 'rec') {
      const blink = Math.floor(time * 2) % 2 === 0 ? 1 : 0.35;
      ctx.save();
      ctx.globalAlpha *= blink;
      ctx.beginPath();
      ctx.arc(gx, 0, baseUnit * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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
    } else if (st.stickerType === 'star') {
      const spikes = 5;
      const outerR = baseUnit * 0.26;
      const innerR = baseUnit * 0.11;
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
      // Subscribe play triangle
      ctx.beginPath();
      ctx.moveTo(gx - baseUnit * 0.14, -baseUnit * 0.2);
      ctx.lineTo(gx + baseUnit * 0.24, 0);
      ctx.lineTo(gx - baseUnit * 0.14, baseUnit * 0.2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#f8fafc';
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

  // 1. Render main Video/Photo track with transitions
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
      const localTime = time - current.start;
      const trDur = Math.min(current.transitionDuration || 0.6, current.duration * 0.5);
      const inTransition = current.transitionIn !== 'none' && localTime < trDur;

      if (inTransition && trDur > 0.01) {
        const p = easeInOutQuad(localTime / trDur);

        if (current.transitionIn === 'crossfade') {
          if (prev) {
            drawVisualClip(ctx, prev, prev.start + prev.duration - 0.01, width, height, mediaCache, 1 - p);
          }
          drawVisualClip(ctx, current, time, width, height, mediaCache, p);
        } else if (current.transitionIn === 'fade-black') {
          if (p < 0.5 && prev) {
            drawVisualClip(ctx, prev, prev.start + prev.duration - 0.01, width, height, mediaCache, 1 - p * 2);
          } else {
            const inAlpha = prev ? (p - 0.5) * 2 : p;
            drawVisualClip(ctx, current, time, width, height, mediaCache, inAlpha);
          }
        } else if (current.transitionIn === 'slide-left') {
          if (prev) {
            drawVisualClip(ctx, prev, prev.start + prev.duration - 0.01, width, height, mediaCache, 1, -width * p);
          }
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1, width * (1 - p));
        } else if (current.transitionIn === 'zoom-in') {
          if (prev) {
            drawVisualClip(ctx, prev, prev.start + prev.duration - 0.01, width, height, mediaCache, 1 - p, 0, 1 + p * 0.25);
          }
          drawVisualClip(ctx, current, time, width, height, mediaCache, p, 0, 0.85 + 0.15 * p);
        } else if (current.transitionIn === 'wipe-right') {
          if (prev) {
            drawVisualClip(ctx, prev, prev.start + prev.duration - 0.01, width, height, mediaCache, 1);
          }
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width * p, height);
          ctx.clip();
          drawVisualClip(ctx, current, time, width, height, mediaCache, 1);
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

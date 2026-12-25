export interface SpeechRegion {
  start: number;
  end: number;
}

export interface ExtractedVideoAudio {
  audioBase64: string;
  mimeType: 'audio/wav';
  durationSec: number;
  speechRegions: SpeechRegion[];
}

export interface TimedCaptionChunk {
  text: string;
  start: number;
  duration: number;
}

const TARGET_SAMPLE_RATE = 16000;
const MAX_TRANSCRIBE_SECONDS = 180;

function writeAscii(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeMono16BitWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

/**
 * Energy-based Voice Activity Detection on 16kHz mono audio to find spoken windows
 * so subtitles synchronize tightly with actual speech and skip silences.
 */
function detectSpeechRegions(samples: Float32Array, sampleRate: number): SpeechRegion[] {
  const frameSize = Math.round(sampleRate * 0.025); // 25ms
  const frameCount = Math.floor(samples.length / frameSize);
  const totalSec = samples.length / sampleRate;
  if (frameCount <= 0) return totalSec > 0 ? [{ start: 0, end: totalSec }] : [];

  const rmsArr = new Float32Array(frameCount);
  const sortedRms = new Float32Array(frameCount);
  let maxRms = 0;

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[start + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    rmsArr[f] = rms;
    sortedRms[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  sortedRms.sort();
  const noiseFloor = sortedRms[Math.floor(frameCount * 0.2)] || 0.002;
  const speechThreshold = Math.max(noiseFloor * 2.4, maxRms * 0.085, 0.008);

  const hangoverFrames = Math.round(0.28 / 0.025); // 280ms hangover
  const active = new Uint8Array(frameCount);
  let hang = 0;
  for (let f = 0; f < frameCount; f++) {
    if (rmsArr[f] >= speechThreshold) {
      active[f] = 1;
      hang = hangoverFrames;
    } else if (hang > 0) {
      active[f] = 1;
      hang--;
    }
  }

  const rawRegions: SpeechRegion[] = [];
  let inSpeech = false;
  let regionStart = 0;
  for (let f = 0; f < frameCount; f++) {
    if (active[f] && !inSpeech) {
      inSpeech = true;
      regionStart = Math.max(0, f * 0.025 - 0.05);
    } else if (!active[f] && inSpeech) {
      inSpeech = false;
      const regionEnd = Math.min(totalSec, f * 0.025);
      if (regionEnd - regionStart >= 0.18) {
        rawRegions.push({ start: regionStart, end: regionEnd });
      }
    }
  }
  if (inSpeech) {
    rawRegions.push({ start: regionStart, end: totalSec });
  }

  if (rawRegions.length === 0) {
    return [{ start: 0, end: totalSec }];
  }

  // Merge regions separated by very short pauses (< 0.25s)
  const merged: SpeechRegion[] = [rawRegions[0]];
  for (let i = 1; i < rawRegions.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = rawRegions[i];
    if (curr.start - prev.end < 0.25) {
      prev.end = curr.end;
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

async function decodeAndPrepareAudio(
  arrayBuffer: ArrayBuffer,
  options?: { trimStart?: number; duration?: number; speed?: number }
): Promise<ExtractedVideoAudio> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    throw new Error('NO_AUDIO_TRACK');
  } finally {
    void ctx.close().catch(() => {});
  }

  const speed = Math.max(0.25, Math.min(4, options?.speed ?? 1));
  const trimStart = Math.max(0, Math.min(decoded.duration - 0.1, options?.trimStart ?? 0));
  const availableSrcDur = Math.max(0.1, decoded.duration - trimStart);
  const requestedTimelineDur = options?.duration
    ? Math.min(options.duration, availableSrcDur / speed)
    : availableSrcDur / speed;
  const timelineDur = Math.min(MAX_TRANSCRIBE_SECONDS, Math.max(0.25, requestedTimelineDur));
  const srcSliceDur = Math.min(availableSrcDur, timelineDur * speed);

  const targetFrames = Math.max(1600, Math.ceil(timelineDur * TARGET_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, targetFrames, TARGET_SAMPLE_RATE);

  const srcNode = offline.createBufferSource();
  srcNode.buffer = decoded;
  srcNode.playbackRate.value = speed;

  // Mild high-pass filter (75Hz) to strip wind/handling rumble before transcription
  const hpf = offline.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 75;
  hpf.Q.value = 0.7;

  srcNode.connect(hpf);
  hpf.connect(offline.destination);
  srcNode.start(0, trimStart, srcSliceDur);

  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);

  // Check peak energy & normalize gently to -1dBFS for crisp ASR accuracy
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.0015) {
    throw new Error('SILENT_AUDIO');
  }

  const normalized = new Float32Array(mono.length);
  const gain = peak > 0 ? Math.min(6, 0.88 / peak) : 1;
  for (let i = 0; i < mono.length; i++) {
    normalized[i] = Math.max(-1, Math.min(1, mono[i] * gain));
  }

  const speechRegions = detectSpeechRegions(normalized, TARGET_SAMPLE_RATE);
  const wavBytes = encodeMono16BitWav(normalized, TARGET_SAMPLE_RATE);
  const audioBase64 = uint8ToBase64(wavBytes);

  return {
    audioBase64,
    mimeType: 'audio/wav',
    durationSec: Number(timelineDur.toFixed(2)),
    speechRegions,
  };
}

/**
 * Extract the audio track from any video or audio clip URL (blob: or http:)
 * into compact 16kHz mono WAV + detected spoken speech windows.
 */
export async function extractAudioFromMediaUrl(
  src: string,
  options?: { trimStart?: number; duration?: number; speed?: number }
): Promise<ExtractedVideoAudio> {
  const resp = await fetch(src);
  if (!resp.ok) {
    throw new Error('MEDIA_FETCH_FAILED');
  }
  const arrayBuffer = await resp.arrayBuffer();
  return decodeAndPrepareAudio(arrayBuffer, options);
}

/**
 * Extract the audio track directly from a local File (video or audio) selected from the phone.
 */
export async function extractAudioFromFile(file: File): Promise<ExtractedVideoAudio> {
  const arrayBuffer = await file.arrayBuffer();
  return decodeAndPrepareAudio(arrayBuffer);
}

/**
 * Align plain transcript text proportionally across detected spoken speech regions
 * (jumping automatically over silent gaps) and offset by clipTimelineStart.
 */
export function alignTranscriptToSpeechRegions(
  rawText: string,
  speechRegions: SpeechRegion[],
  totalDuration: number,
  clipTimelineStart = 0,
  maxWordsPerCaption = 5
): TimedCaptionChunk[] {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?؟،\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const phrases: string[] = [];
  for (const sentence of sentences) {
    const words = sentence.split(' ').filter(Boolean);
    for (let i = 0; i < words.length; i += maxWordsPerCaption) {
      phrases.push(words.slice(i, i + maxWordsPerCaption).join(' '));
    }
  }
  if (phrases.length === 0) return [];

  const regions =
    speechRegions.length > 0
      ? speechRegions
      : [{ start: 0, end: Math.max(1, totalDuration) }];

  const totalSpeechSec = regions.reduce((sum, r) => sum + Math.max(0.1, r.end - r.start), 0);
  const weights = phrases.map((p) => Math.max(4, p.replace(/\s+/g, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  // Helper: map spoken offset [0..totalSpeechSec] onto actual clip time (skipping silences)
  const spokenOffsetToClipTime = (offset: number): number => {
    let remaining = Math.max(0, Math.min(totalSpeechSec, offset));
    for (const r of regions) {
      const len = Math.max(0.1, r.end - r.start);
      if (remaining <= len) {
        return r.start + remaining;
      }
      remaining -= len;
    }
    return regions[regions.length - 1].end;
  };

  const chunks: TimedCaptionChunk[] = [];
  let accWeight = 0;

  for (let i = 0; i < phrases.length; i++) {
    const wStart = (accWeight / totalWeight) * totalSpeechSec;
    accWeight += weights[i];
    const wEnd = (accWeight / totalWeight) * totalSpeechSec;

    const localStart = spokenOffsetToClipTime(wStart);
    const localEnd = spokenOffsetToClipTime(wEnd);
    const dur = Math.max(0.75, Math.min(5.0, localEnd - localStart));

    chunks.push({
      text: phrases[i],
      start: Number((clipTimelineStart + localStart).toFixed(2)),
      duration: Number(dur.toFixed(2)),
    });
  }

  // Ensure strictly non-overlapping sequential captions
  for (let i = 0; i < chunks.length - 1; i++) {
    const nextStart = chunks[i + 1].start;
    if (chunks[i].start + chunks[i].duration > nextStart - 0.04) {
      chunks[i].duration = Number(Math.max(0.55, nextStart - chunks[i].start - 0.04).toFixed(2));
    }
  }

  return chunks;
}

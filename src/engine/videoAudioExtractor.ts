export interface SpeechRegion {
  start: number;
  end: number;
}

export interface ExtractedVideoAudio {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  speechRegions: SpeechRegion[];
  pcm16k?: Float32Array;
}

export interface TimedCaptionChunk {
  text: string;
  start: number;
  duration: number;
}

const MAX_TRANSCRIBE_SECONDS = 180;
const MAX_RAW_FALLBACK_BYTES = 22 * 1024 * 1024; // 22 MB raw video/audio direct upload fallback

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
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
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
 * Safe phase-aware stereo-to-mono downmix:
 * Prevents voice cancellation on inverted-phase stereo phone/social videos.
 */
function downmixToMono(decoded: AudioBuffer): Float32Array {
  const len = decoded.length;
  const ch0 = decoded.getChannelData(0);
  if (decoded.numberOfChannels < 2) {
    return new Float32Array(ch0);
  }
  const ch1 = decoded.getChannelData(1);

  // Measure energy of L, R, and L+R on a sample stride to detect phase inversion
  const step = Math.max(1, Math.floor(len / 8000));
  let sumL = 0;
  let sumR = 0;
  let sumMid = 0;
  for (let i = 0; i < len; i += step) {
    const l = ch0[i];
    const r = ch1[i];
    const m = 0.5 * (l + r);
    sumL += l * l;
    sumR += r * r;
    sumMid += m * m;
  }

  const out = new Float32Array(len);
  const maxChan = Math.max(sumL, sumR);
  if (maxChan > 0 && sumMid < maxChan * 0.25) {
    // Phase-inverted stereo or single-channel mic: pick the louder channel directly!
    const src = sumL >= sumR ? ch0 : ch1;
    out.set(src);
  } else {
    for (let i = 0; i < len; i++) {
      out[i] = 0.5 * (ch0[i] + ch1[i]);
    }
  }
  return out;
}

/**
 * Energy-based Voice Activity Detection to align plain transcripts to spoken bursts.
 */
function detectSpeechRegions(samples: Float32Array, sampleRate: number): SpeechRegion[] {
  const frameSize = Math.round(sampleRate * 0.025);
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
  const noiseFloor = sortedRms[Math.floor(frameCount * 0.2)] || 0.001;
  const speechThreshold = Math.max(noiseFloor * 2.1, maxRms * 0.075, 0.005);

  const hangoverFrames = Math.round(0.28 / 0.025);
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
      if (regionEnd - regionStart >= 0.16) {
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

function guessMediaMime(rawType: string | null | undefined, fileName?: string): string {
  const lower = (rawType || '').split(';')[0].trim().toLowerCase();
  if (lower.startsWith('video/') || lower.startsWith('audio/')) return lower;
  const name = (fileName || '').toLowerCase();
  if (name.endsWith('.webm')) return 'video/webm';
  if (name.endsWith('.mov')) return 'video/quicktime';
  if (name.endsWith('.mp3')) return 'audio/mpeg';
  if (name.endsWith('.wav')) return 'audio/wav';
  if (name.endsWith('.m4a')) return 'audio/mp4';
  if (name.endsWith('.ogg')) return 'audio/ogg';
  return 'video/mp4';
}

async function decodeAndPrepareAudio(
  arrayBuffer: ArrayBuffer,
  fallbackMime: string,
  options?: { trimStart?: number; duration?: number; speed?: number }
): Promise<ExtractedVideoAudio> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  let decoded: AudioBuffer | null = null;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    decoded = null;
  } finally {
    void ctx.close().catch(() => {});
  }

  // Fallback: if the browser Web Audio decoder can't decode this phone video container/codec
  // directly (e.g., HEVC/MOV/AAC-HE), send the raw media directly to Gemini server-side!
  if (!decoded) {
    if (arrayBuffer.byteLength > 0 && arrayBuffer.byteLength <= MAX_RAW_FALLBACK_BYTES) {
      const rawBytes = new Uint8Array(arrayBuffer);
      const dur = Math.max(1, options?.duration ?? 30);
      return {
        audioBase64: uint8ToBase64(rawBytes),
        mimeType: fallbackMime,
        durationSec: Number(dur.toFixed(2)),
        speechRegions: [{ start: 0, end: dur }],
      };
    }
    throw new Error('NO_AUDIO_TRACK');
  }

  const speed = Math.max(0.25, Math.min(4, options?.speed ?? 1));
  const trimStart = Math.max(0, Math.min(Math.max(0, decoded.duration - 0.1), options?.trimStart ?? 0));
  const availableSrcDur = Math.max(0.1, decoded.duration - trimStart);
  const requestedTimelineDur = options?.duration
    ? Math.min(options.duration, availableSrcDur / speed)
    : availableSrcDur / speed;
  const timelineDur = Math.min(MAX_TRANSCRIBE_SECONDS, Math.max(0.25, requestedTimelineDur));
  const srcSliceDur = Math.min(availableSrcDur, timelineDur * speed);

  // Always resample to 16kHz mono (native rate for both on-device Whisper AI & server ASR)
  const targetSampleRate = 16000;

  // Phase-safe mono downmix into a fresh 1-channel buffer before resampling
  // Use offline.createBuffer (works on all iOS Safari & Android WebViews, unlike new AudioBuffer)
  const targetFrames = Math.max(1600, Math.ceil(timelineDur * targetSampleRate));
  const offline = new OfflineAudioContext(1, targetFrames, targetSampleRate);

  const monoSource = downmixToMono(decoded);
  const monoBuffer = offline.createBuffer(1, monoSource.length, decoded.sampleRate);
  monoBuffer.getChannelData(0).set(monoSource);

  const srcNode = offline.createBufferSource();
  srcNode.buffer = monoBuffer;
  srcNode.playbackRate.value = speed;

  // Voice-clarity front-end: remove low wind rumble + gentle vocal presence lift
  const hpf = offline.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 70;
  hpf.Q.value = 0.7;

  const presence = offline.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2600;
  presence.Q.value = 0.9;
  presence.gain.value = 3.0;

  srcNode.connect(hpf);
  hpf.connect(presence);
  presence.connect(offline.destination);
  srcNode.start(0, trimStart, srcSliceDur);

  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);

  // Measure peak + RMS; only reject genuinely dead-silent audio (not quiet phone recordings!)
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
    sumSq += mono[i] * mono[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, mono.length));

  if (peak < 0.0001) {
    // If decoded PCM came out zeroed (can happen on certain WebView codecs), try raw media fallback!
    if (arrayBuffer.byteLength > 0 && arrayBuffer.byteLength <= MAX_RAW_FALLBACK_BYTES) {
      return {
        audioBase64: uint8ToBase64(new Uint8Array(arrayBuffer)),
        mimeType: fallbackMime,
        durationSec: Number(timelineDur.toFixed(2)),
        speechRegions: [{ start: 0, end: timelineDur }],
      };
    }
    throw new Error('SILENT_AUDIO');
  }

  // Broadcast auto-leveling: boost quiet recordings up to -1 dBFS with smooth soft-clipping
  const normalized = new Float32Array(mono.length);
  const rmsTargetGain = rms > 0 ? 0.16 / rms : 1;
  const peakSafeGain = 0.92 / peak;
  const gain = Math.max(1, Math.min(28, Math.max(peakSafeGain, Math.min(rmsTargetGain, peakSafeGain * 2.5))));
  for (let i = 0; i < mono.length; i++) {
    normalized[i] = Math.tanh(mono[i] * gain);
  }

  const speechRegions = detectSpeechRegions(normalized, targetSampleRate);
  const wavBytes = encodeMono16BitWav(normalized, targetSampleRate);
  const audioBase64 = uint8ToBase64(wavBytes);

  return {
    audioBase64,
    mimeType: 'audio/wav',
    durationSec: Number(timelineDur.toFixed(2)),
    speechRegions,
    pcm16k: normalized,
  };
}

/**
 * Extract the audio track from any video or audio clip URL (blob: or http:)
 * into compact 16kHz/12kHz mono WAV + detected spoken speech windows,
 * with automatic raw video fallback if browser decoding isn't supported.
 */
export async function extractAudioFromMediaUrl(
  src: string,
  options?: { trimStart?: number; duration?: number; speed?: number }
): Promise<ExtractedVideoAudio> {
  const resp = await fetch(src);
  if (!resp.ok) {
    throw new Error('MEDIA_FETCH_FAILED');
  }
  const contentType = resp.headers.get('content-type');
  const arrayBuffer = await resp.arrayBuffer();
  return decodeAndPrepareAudio(arrayBuffer, guessMediaMime(contentType), options);
}

/**
 * Extract the audio track directly from a local File (video or audio) selected from the phone.
 */
export async function extractAudioFromFile(file: File): Promise<ExtractedVideoAudio> {
  const arrayBuffer = await file.arrayBuffer();
  return decodeAndPrepareAudio(arrayBuffer, guessMediaMime(file.type, file.name));
}

/**
 * Extract and normalize audio from a recorded Blob (e.g. MediaRecorder voice recording).
 */
export async function extractAudioFromBlob(
  blob: Blob,
  options?: { duration?: number }
): Promise<ExtractedVideoAudio> {
  const arrayBuffer = await blob.arrayBuffer();
  const mime = guessMediaMime(blob.type || 'audio/webm');
  return decodeAndPrepareAudio(arrayBuffer, mime, options);
}

/**
 * Normalize and encode raw mono Float32 PCM captured from microphone directly into 16kHz WAV.
 */
export function encodePcmToAudioPayload(
  pcmSamples: Float32Array,
  sampleRate: number
): ExtractedVideoAudio {
  const durationSec = Math.max(0.25, pcmSamples.length / Math.max(8000, sampleRate));
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < pcmSamples.length; i++) {
    const a = Math.abs(pcmSamples[i]);
    if (a > peak) peak = a;
    sumSq += pcmSamples[i] * pcmSamples[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, pcmSamples.length));
  if (peak < 0.0001) {
    throw new Error('SILENT_AUDIO');
  }
  const normalized = new Float32Array(pcmSamples.length);
  const rmsTargetGain = rms > 0 ? 0.16 / rms : 1;
  const peakSafeGain = 0.92 / peak;
  const gain = Math.max(1, Math.min(28, Math.max(peakSafeGain, Math.min(rmsTargetGain, peakSafeGain * 2.5))));
  for (let i = 0; i < pcmSamples.length; i++) {
    normalized[i] = Math.tanh(pcmSamples[i] * gain);
  }
  const speechRegions = detectSpeechRegions(normalized, sampleRate);
  const wavBytes = encodeMono16BitWav(normalized, sampleRate);
  return {
    audioBase64: uint8ToBase64(wavBytes),
    mimeType: 'audio/wav',
    durationSec: Number(durationSec.toFixed(2)),
    speechRegions,
    pcm16k: normalized,
  };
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

  for (let i = 0; i < chunks.length - 1; i++) {
    const nextStart = chunks[i + 1].start;
    if (chunks[i].start + chunks[i].duration > nextStart - 0.04) {
      chunks[i].duration = Number(Math.max(0.55, nextStart - chunks[i].start - 0.04).toFixed(2));
    }
  }

  return chunks;
}

export interface TimelineAudioClipInput {
  id: string;
  kind: string;
  src?: string;
  synthPresetId?: string;
  start: number;
  duration: number;
  trimStart: number;
  speed: number;
  volume: number;
  muted: boolean;
}

/**
 * Mixes all non-muted audio/video clips on the timeline into a single 16kHz mono WAV
 * aligned to timeline time (t = 0 .. totalDuration) so AI Auto-Captions can transcribe
 * multi-clip timelines in one pass with exact start/end sync.
 */
export async function extractTimelineAudioMix(
  clips: TimelineAudioClipInput[]
): Promise<{ audio: ExtractedVideoAudio; timelineOffsetStart: number }> {
  const activeClips = clips.filter(
    (c) =>
      !c.muted &&
      (c.volume ?? 1) > 0.01 &&
      (c.kind === 'video' || (c.kind === 'audio' && !c.synthPresetId)) &&
      Boolean(c.src && !c.src.startsWith('synth:')) &&
      c.duration > 0.1
  );

  if (activeClips.length === 0) {
    throw new Error('NO_AUDIO_TRACK');
  }

  // If only one clip exists, reuse the direct single-clip path (includes raw video fallback!)
  if (activeClips.length === 1) {
    const only = activeClips[0];
    const audio = await extractAudioFromMediaUrl(only.src!, {
      trimStart: only.trimStart,
      duration: only.duration,
      speed: only.speed,
    });
    return { audio, timelineOffsetStart: only.start };
  }

  const minStart = Math.min(...activeClips.map((c) => Math.max(0, c.start)));
  const maxEnd = Math.max(...activeClips.map((c) => Math.max(0, c.start) + c.duration));
  const spanDur = Math.min(MAX_TRANSCRIBE_SECONDS, Math.max(0.3, maxEnd - minStart));
  const targetSampleRate = 16000;
  const totalSamples = Math.max(1600, Math.ceil(spanDur * targetSampleRate));
  const mixed = new Float32Array(totalSamples);

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  let decodedCount = 0;

  for (const clip of activeClips) {
    if (!clip.src) continue;
    const relStart = Math.max(0, clip.start - minStart);
    if (relStart >= spanDur) continue;

    try {
      const resp = await fetch(clip.src);
      if (!resp.ok) continue;
      const arrBuf = await resp.arrayBuffer();
      const ctx = new AudioCtx();
      let decoded: AudioBuffer | null = null;
      try {
        decoded = await ctx.decodeAudioData(arrBuf.slice(0));
      } catch {
        decoded = null;
      } finally {
        void ctx.close().catch(() => {});
      }
      if (!decoded) continue;

      const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
      const trimStart = Math.max(0, Math.min(Math.max(0, decoded.duration - 0.1), clip.trimStart || 0));
      const availSrc = Math.max(0.1, decoded.duration - trimStart);
      const clipOutDur = Math.min(spanDur - relStart, clip.duration, availSrc / speed);
      if (clipOutDur <= 0.05) continue;

      const clipFrames = Math.max(800, Math.ceil(clipOutDur * targetSampleRate));
      const offline = new OfflineAudioContext(1, clipFrames, targetSampleRate);
      const monoSrc = downmixToMono(decoded);
      const monoBuf = offline.createBuffer(1, monoSrc.length, decoded.sampleRate);
      monoBuf.getChannelData(0).set(monoSrc);

      const node = offline.createBufferSource();
      node.buffer = monoBuf;
      node.playbackRate.value = speed;

      const gainNode = offline.createGain();
      gainNode.gain.value = Math.max(0, Math.min(2, clip.volume ?? 1));

      node.connect(gainNode);
      gainNode.connect(offline.destination);
      node.start(0, trimStart, Math.min(availSrc, clipOutDur * speed));

      const rendered = await offline.startRendering();
      const ch = rendered.getChannelData(0);
      const dstOffset = Math.floor(relStart * targetSampleRate);
      const copyLen = Math.min(ch.length, totalSamples - dstOffset);
      for (let i = 0; i < copyLen; i++) {
        mixed[dstOffset + i] += ch[i];
      }
      decodedCount++;
    } catch {
      // Skip unreadable clip and continue mixing remaining clips
    }
  }

  if (decodedCount === 0) {
    // Fallback to first clip if none decoded via WebAudio
    const first = activeClips[0];
    const audio = await extractAudioFromMediaUrl(first.src!, {
      trimStart: first.trimStart,
      duration: first.duration,
      speed: first.speed,
    });
    return { audio, timelineOffsetStart: first.start };
  }

  const audio = encodePcmToAudioPayload(mixed, targetSampleRate);
  return { audio, timelineOffsetStart: minStart };
}

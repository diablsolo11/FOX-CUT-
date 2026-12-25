import { TimedCaptionChunk } from './videoAudioExtractor';

export type OfflineModelTier = 'pro' | 'lite';

export interface LocalTranscribeProgress {
  stage: 'loading' | 'downloading' | 'transcribing';
  progress: number;
}

export interface LocalTranscribeResult {
  transcript: string;
  segments: TimedCaptionChunk[];
}

interface WorkerChunk {
  text?: string;
  timestamp?: [number | null, number | null];
}

interface WorkerResponse {
  id: number;
  type: 'progress' | 'done' | 'error';
  stage?: 'loading' | 'downloading' | 'transcribing';
  progress?: number;
  tier?: OfflineModelTier;
  text?: string;
  chunks?: WorkerChunk[];
  error?: string;
}

const OFFLINE_CACHE_FLAG_PREFIX = 'foxcut_whisper_offline_ready_';
let sharedWorker: Worker | null = null;
let nextRequestId = 1;

function getWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('./whisperWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return sharedWorker;
}

function mapSpeechLangToWhisper(speechLang: string): string | undefined {
  if (speechLang.startsWith('ar')) return 'arabic';
  if (speechLang.startsWith('en')) return 'english';
  if (speechLang.startsWith('fr')) return 'french';
  return undefined;
}

export function markOfflineModelReady(tier: OfflineModelTier) {
  try {
    localStorage.setItem(`${OFFLINE_CACHE_FLAG_PREFIX}${tier}`, '1');
  } catch {
    // ignore
  }
}

export async function isOfflineSpeechModelCached(tier: OfflineModelTier): Promise<boolean> {
  const modelKey = tier === 'pro' ? 'whisper-small' : 'whisper-base';
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open('transformers-cache');
      const keys = await cache.keys();
      const hasOnnx = keys.some(
        (req) => req.url.includes(modelKey) && req.url.endsWith('.onnx')
      );
      if (hasOnnx) {
        markOfflineModelReady(tier);
        return true;
      }
    }
  } catch {
    // fallback to localStorage flag
  }
  try {
    return localStorage.getItem(`${OFFLINE_CACHE_FLAG_PREFIX}${tier}`) === '1';
  } catch {
    return false;
  }
}

/**
 * Clean Whisper hallucination duplicates & normalize whitespace/punctuation.
 */
function cleanPhraseText(raw: string): string {
  return raw
    .replace(/\[.*?\]|\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strictly enforce monotonic, zero-overlap caption segments across the entire timeline.
 */
export function enforceNonOverlappingSegments(
  input: TimedCaptionChunk[],
  minDuration = 0.55,
  gapSec = 0.06
): TimedCaptionChunk[] {
  if (input.length === 0) return [];

  // 1. Sort strictly by start time and remove empty or consecutive identical phrases
  const sorted = [...input]
    .filter((s) => s.text && s.text.trim().length > 0)
    .sort((a, b) => a.start - b.start);

  const deduped: TimedCaptionChunk[] = [];
  for (const seg of sorted) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.text.trim() === seg.text.trim() &&
      Math.abs(seg.start - prev.start) < 2.0
    ) {
      continue;
    }
    deduped.push({ ...seg });
  }

  // 2. Push start times forward whenever overlapping previous segment, and trim durations cleanly
  const out: TimedCaptionChunk[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const curr = deduped[i];
    const prev = out[out.length - 1];

    let start = Math.max(0, curr.start);
    let end = Math.max(start + minDuration, curr.start + Math.max(minDuration, curr.duration));

    if (prev) {
      const prevEnd = prev.start + prev.duration;
      if (start < prevEnd + gapSec) {
        // First try shortening the previous caption slightly if it still stays readable
        const desiredPrevDur = start - gapSec - prev.start;
        if (desiredPrevDur >= minDuration) {
          prev.duration = Number(desiredPrevDur.toFixed(2));
        } else {
          // Otherwise shift current caption strictly after previous caption ends (zero visual stacking!)
          start = prev.start + prev.duration + gapSec;
          end = Math.max(start + minDuration, end);
        }
      }
    }

    const duration = Math.max(minDuration, Math.min(5.2, end - start));
    out.push({
      text: curr.text.trim(),
      start: Number(start.toFixed(2)),
      duration: Number(duration.toFixed(2)),
    });
  }

  return out;
}

function splitChunkIntoCaptions(
  text: string,
  startSec: number,
  endSec: number,
  timelineOffsetStart: number,
  maxWords = 4
): TimedCaptionChunk[] {
  const cleaned = cleanPhraseText(text);
  if (!cleaned) return [];

  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.65, endSec);
  const words = cleaned.split(' ').filter(Boolean);

  if (words.length <= maxWords) {
    return [
      {
        text: cleaned,
        start: Number((timelineOffsetStart + safeStart).toFixed(2)),
        duration: Number(Math.max(0.65, Math.min(5.2, safeEnd - safeStart)).toFixed(2)),
      },
    ];
  }

  const totalDur = safeEnd - safeStart;
  const groups: string[] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    groups.push(words.slice(i, i + maxWords).join(' '));
  }

  const weights = groups.map((g) => Math.max(3, g.replace(/\s+/g, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  const out: TimedCaptionChunk[] = [];
  let acc = 0;
  for (let i = 0; i < groups.length; i++) {
    const segStart = safeStart + (acc / totalWeight) * totalDur;
    acc += weights[i];
    const segEnd = safeStart + (acc / totalWeight) * totalDur;
    out.push({
      text: groups[i],
      start: Number((timelineOffsetStart + segStart).toFixed(2)),
      duration: Number(Math.max(0.55, Math.min(4.8, segEnd - segStart - 0.04)).toFixed(2)),
    });
  }
  return out;
}

/**
 * Explicitly download & cache the offline Whisper speech model onto the phone so it works with zero internet.
 */
export function preloadOfflineSpeechModel(
  tier: OfflineModelTier = 'pro',
  onProgress?: (p: LocalTranscribeProgress) => void
): Promise<OfflineModelTier> {
  return new Promise((resolve, reject) => {
    const worker = getWorker();
    const reqId = nextRequestId++;

    const handleMessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (!msg || msg.id !== reqId) return;

      if (msg.type === 'progress') {
        onProgress?.({
          stage: msg.stage || 'downloading',
          progress: typeof msg.progress === 'number' ? msg.progress : 0,
        });
        return;
      }

      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);

      if (msg.type === 'error') {
        reject(new Error(msg.error || 'LOCAL_MODEL_DOWNLOAD_ERROR'));
        return;
      }

      const actualTier = msg.tier || tier;
      markOfflineModelReady(actualTier);
      resolve(actualTier);
    };

    const handleError = (err: ErrorEvent) => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      sharedWorker = null;
      reject(new Error(err.message || 'LOCAL_WHISPER_WORKER_CRASH'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    worker.postMessage({ id: reqId, action: 'preload', tier });
  });
}

/**
 * Run 100% on-device Whisper speech-to-text inside a dedicated Web Worker (works completely offline in APK!).
 */
export function transcribeAudioOnDevice(
  pcm16k: Float32Array,
  durationSec: number,
  speechLang: string,
  timelineOffsetStart = 0,
  tier: OfflineModelTier = 'pro',
  onProgress?: (p: LocalTranscribeProgress) => void
): Promise<LocalTranscribeResult> {
  return new Promise((resolve, reject) => {
    const worker = getWorker();
    const reqId = nextRequestId++;

    const handleMessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (!msg || msg.id !== reqId) return;

      if (msg.type === 'progress') {
        onProgress?.({
          stage: msg.stage || 'loading',
          progress: typeof msg.progress === 'number' ? msg.progress : 0,
        });
        return;
      }

      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);

      if (msg.type === 'error') {
        reject(new Error(msg.error || 'LOCAL_WHISPER_ERROR'));
        return;
      }

      markOfflineModelReady(msg.tier || tier);

      const transcript = cleanPhraseText(msg.text || '');
      const rawChunks = Array.isArray(msg.chunks) ? msg.chunks : [];
      const rawSegments: TimedCaptionChunk[] = [];

      let cursor = 0;
      for (let i = 0; i < rawChunks.length; i++) {
        const ch = rawChunks[i];
        const chText = cleanPhraseText(ch.text || '');
        if (!chText) continue;

        const ts = ch.timestamp;
        const rawStart =
          ts && typeof ts[0] === 'number' && Number.isFinite(ts[0])
            ? Math.max(0, ts[0])
            : cursor;
        const nextStart = rawChunks[i + 1]?.timestamp?.[0];
        const rawEnd =
          ts && typeof ts[1] === 'number' && Number.isFinite(ts[1]) && ts[1] > rawStart + 0.1
            ? Math.min(Math.max(durationSec, rawStart + 0.7), ts[1])
            : typeof nextStart === 'number' && Number.isFinite(nextStart) && nextStart > rawStart + 0.1
            ? nextStart
            : Math.min(
                Math.max(durationSec, rawStart + 1.2),
                rawStart + Math.max(1.1, chText.split(' ').length * 0.45)
              );

        cursor = Math.max(cursor, rawEnd);
        rawSegments.push(...splitChunkIntoCaptions(chText, rawStart, rawEnd, timelineOffsetStart, 4));
      }

      const cleanSegments = enforceNonOverlappingSegments(rawSegments, 0.55, 0.06);

      resolve({
        transcript: transcript || cleanSegments.map((s) => s.text).join(' '),
        segments: cleanSegments,
      });
    };

    const handleError = (err: ErrorEvent) => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      sharedWorker = null;
      reject(new Error(err.message || 'LOCAL_WHISPER_WORKER_CRASH'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    const copy = new Float32Array(pcm16k);
    worker.postMessage(
      {
        id: reqId,
        action: 'transcribe',
        tier,
        audio: copy,
        language: mapSpeechLangToWhisper(speechLang),
      },
      [copy.buffer]
    );
  });
}

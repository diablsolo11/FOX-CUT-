import { TimedCaptionChunk } from './videoAudioExtractor';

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
  text?: string;
  chunks?: WorkerChunk[];
  error?: string;
}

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

function splitChunkIntoCaptions(
  text: string,
  startSec: number,
  endSec: number,
  timelineOffsetStart: number,
  maxWords = 5
): TimedCaptionChunk[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.65, endSec);
  const words = cleaned.split(' ').filter(Boolean);

  if (words.length <= maxWords) {
    return [
      {
        text: cleaned,
        start: Number((timelineOffsetStart + safeStart).toFixed(2)),
        duration: Number(Math.max(0.65, Math.min(5.5, safeEnd - safeStart)).toFixed(2)),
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
      duration: Number(Math.max(0.55, Math.min(5.0, segEnd - segStart)).toFixed(2)),
    });
  }
  return out;
}

/**
 * Run on-device Whisper speech-to-text inside a dedicated Web Worker (100% works in standalone Android APK).
 */
export function transcribeAudioOnDevice(
  pcm16k: Float32Array,
  durationSec: number,
  speechLang: string,
  timelineOffsetStart = 0,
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

      const transcript = (msg.text || '').replace(/\s+/g, ' ').trim();
      const rawChunks = Array.isArray(msg.chunks) ? msg.chunks : [];
      const segments: TimedCaptionChunk[] = [];

      for (let i = 0; i < rawChunks.length; i++) {
        const ch = rawChunks[i];
        const chText = (ch.text || '').replace(/\s+/g, ' ').trim();
        if (!chText) continue;

        const ts = ch.timestamp;
        const start =
          ts && typeof ts[0] === 'number' && Number.isFinite(ts[0])
            ? Math.max(0, ts[0])
            : i > 0
            ? Math.max(0, segments[segments.length - 1]?.start - timelineOffsetStart + (segments[segments.length - 1]?.duration || 0))
            : 0;
        const nextStart = rawChunks[i + 1]?.timestamp?.[0];
        const end =
          ts && typeof ts[1] === 'number' && Number.isFinite(ts[1])
            ? Math.min(Math.max(durationSec, start + 0.7), ts[1])
            : typeof nextStart === 'number' && Number.isFinite(nextStart) && nextStart > start
            ? nextStart
            : Math.min(Math.max(durationSec, start + 1.2), start + Math.max(1.2, chText.split(' ').length * 0.45));

        segments.push(...splitChunkIntoCaptions(chText, start, end, timelineOffsetStart, 5));
      }

      // Prevent overlapping adjacent captions
      for (let i = 0; i < segments.length - 1; i++) {
        const nextS = segments[i + 1].start;
        if (segments[i].start + segments[i].duration > nextS - 0.04) {
          segments[i].duration = Number(Math.max(0.45, nextS - segments[i].start - 0.04).toFixed(2));
        }
      }

      resolve({
        transcript: transcript || segments.map((s) => s.text).join(' '),
        segments,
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

    // Clone buffer so caller retains ownership if needed
    const copy = new Float32Array(pcm16k);
    worker.postMessage(
      {
        id: reqId,
        audio: copy,
        language: mapSpeechLangToWhisper(speechLang),
      },
      [copy.buffer]
    );
  });
}

import { TimedCaptionChunk } from './videoAudioExtractor';

export type OfflineModelTier = 'pro' | 'lite';

export interface LocalTranscribeProgress {
  stage: 'loading' | 'downloading' | 'transcribing';
  progress: number;
  loadedBytes?: number;
  totalBytes?: number;
  remainingBytes?: number;
  fileName?: string;
}

export interface BackgroundDownloadState {
  active: boolean;
  mode: 'preload' | 'transcribe' | null;
  tier: OfflineModelTier;
  stage: 'loading' | 'downloading' | 'transcribing';
  progress: number;
  loadedBytes: number;
  totalBytes: number;
  remainingBytes: number;
  fileName: string;
  justCompleted: boolean;
  error: string | null;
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
  loadedBytes?: number;
  totalBytes?: number;
  remainingBytes?: number;
  fileName?: string;
  tier?: OfflineModelTier;
  wordLevel?: boolean;
  text?: string;
  chunks?: WorkerChunk[];
  error?: string;
}

const OFFLINE_CACHE_FLAG_PREFIX = 'foxcut_whisper_ts_v3_ready_';
const MODEL_APPROX_BYTES: Record<OfflineModelTier, number> = {
  pro: 213 * 1024 * 1024,
  lite: 74 * 1024 * 1024,
};

let sharedWorker: Worker | null = null;
let nextRequestId = 1;
const activePreloadPromises = new Map<OfflineModelTier, Promise<OfflineModelTier>>();

let bgState: BackgroundDownloadState = {
  active: false,
  mode: null,
  tier: 'lite',
  stage: 'loading',
  progress: 0,
  loadedBytes: 0,
  totalBytes: MODEL_APPROX_BYTES.lite,
  remainingBytes: MODEL_APPROX_BYTES.lite,
  fileName: '',
  justCompleted: false,
  error: null,
};

const bgListeners = new Set<(state: BackgroundDownloadState) => void>();
let clearCompletedTimer: number | null = null;

function notifyBgListeners() {
  const snapshot = { ...bgState };
  bgListeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

function updateBgState(patch: Partial<BackgroundDownloadState>) {
  bgState = { ...bgState, ...patch };
  notifyBgListeners();
}

export function getBackgroundDownloadState(): BackgroundDownloadState {
  return { ...bgState };
}

export function subscribeBackgroundDownload(
  listener: (state: BackgroundDownloadState) => void
): () => void {
  bgListeners.add(listener);
  listener({ ...bgState });
  return () => {
    bgListeners.delete(listener);
  };
}

export function formatBytesMB(bytes: number): string {
  const safe = Math.max(0, bytes);
  const mb = safe / (1024 * 1024);
  if (mb >= 100) return `${mb.toFixed(0)} MB`;
  if (mb >= 10) return `${mb.toFixed(1)} MB`;
  return `${mb.toFixed(1)} MB`;
}

interface AndroidModelStoreBridge {
  getModelsDirUrl?: () => string;
  hasFile?: (safeName: string) => boolean;
  getFileSize?: (safeName: string) => number;
  readChunkBase64?: (safeName: string, offset: number, length: number) => string;
  downloadFile?: (url: string, safeName: string, txId: string) => void;
}

function getNativeModelStore(): AndroidModelStoreBridge | undefined {
  const store = (window as unknown as { AndroidModelStore?: AndroidModelStoreBridge })
    .AndroidModelStore;
  if (store?.hasFile && store?.downloadFile && store?.getModelsDirUrl) {
    return store;
  }
  return undefined;
}

function tierToNativeOnnxNames(tier: OfflineModelTier): [string, string] {
  if (tier === 'pro') {
    return [
      'onnx-community_whisper-small_timestamped_resolve_main_onnx_encoder_model_q4.onnx',
      'onnx-community_whisper-small_timestamped_resolve_main_onnx_decoder_model_merged_quantized.onnx',
    ];
  }
  return [
    'onnx-community_whisper-base_timestamped_resolve_main_onnx_encoder_model_quantized.onnx',
    'onnx-community_whisper-base_timestamped_resolve_main_onnx_decoder_model_merged_quantized.onnx',
  ];
}

const nativeDownloadCallbacks = new Map<
  string,
  {
    onProgress: (safeName: string, loaded: number, total: number) => void;
    resolve: (res: { ok: boolean; err: string; size: number }) => void;
  }
>();
let nativeCallbacksInstalled = false;

function ensureNativeModelCallbacks() {
  if (nativeCallbacksInstalled || typeof window === 'undefined') return;
  nativeCallbacksInstalled = true;
  const win = window as unknown as {
    __foxcutModelDownloadProgress?: (
      txId: string,
      safeName: string,
      loaded: number,
      total: number
    ) => void;
    __foxcutModelDownloadDone?: (
      txId: string,
      ok: boolean,
      err: string,
      size: number
    ) => void;
  };
  win.__foxcutModelDownloadProgress = (txId, safeName, loaded, total) => {
    nativeDownloadCallbacks.get(txId)?.onProgress(safeName, loaded, total);
  };
  win.__foxcutModelDownloadDone = (txId, ok, err, size) => {
    const entry = nativeDownloadCallbacks.get(txId);
    if (entry) {
      nativeDownloadCallbacks.delete(txId);
      entry.resolve({ ok, err, size });
    }
  };
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function readPermanentNativeModelFile(
  store: AndroidModelStoreBridge,
  safeName: string
): Promise<ArrayBuffer | null> {
  // 1. Fast path: read directly via Capacitor local file server (C++/Java stream, zero Base64!)
  try {
    const baseUrl = store.getModelsDirUrl?.() || '';
    if (baseUrl) {
      const res = await fetch(`${baseUrl}/${encodeURIComponent(safeName)}`);
      if (res.ok) {
        return await res.arrayBuffer();
      }
    }
  } catch {
    // fall back to chunked RandomAccessFile read
  }

  // 2. Guaranteed fallback: read chunks via AndroidModelStore.readChunkBase64
  try {
    if (!store.getFileSize || !store.readChunkBase64) return null;
    const total = store.getFileSize(safeName);
    if (!total || total <= 0) return null;
    const out = new Uint8Array(total);
    const CHUNK = 1024 * 1024; // 1 MB chunks
    let offset = 0;
    while (offset < total) {
      const len = Math.min(CHUNK, total - offset);
      const b64 = store.readChunkBase64(safeName, offset, len);
      if (!b64) return null;
      const bytes = base64ToUint8Array(b64);
      out.set(bytes, offset);
      offset += bytes.byteLength;
    }
    return out.buffer;
  } catch {
    return null;
  }
}

function handleNativeModelGetRequest(
  worker: Worker,
  txId: string,
  url: string,
  safeName: string
) {
  const store = getNativeModelStore();
  if (!store) {
    worker.postMessage({
      action: 'native-model-result',
      txId,
      ok: false,
      fromDisk: false,
      error: 'NO_NATIVE_STORE',
    });
    return;
  }

  ensureNativeModelCallbacks();

  void (async () => {
    try {
      let fromDisk = Boolean(store.hasFile?.(safeName));
      if (!fromDisk) {
        const dlRes = await new Promise<{ ok: boolean; err: string; size: number }>((resolve) => {
          nativeDownloadCallbacks.set(txId, {
            onProgress: (name, loaded, total) => {
              worker.postMessage({
                action: 'native-model-progress',
                txId,
                safeName: name,
                loaded,
                total,
              });
            },
            resolve,
          });
          store.downloadFile?.(url, safeName, txId);
        });
        if (!dlRes.ok) {
          worker.postMessage({
            action: 'native-model-result',
            txId,
            ok: false,
            fromDisk: false,
            error: dlRes.err || 'NATIVE_DOWNLOAD_FAILED',
          });
          return;
        }
      }

      const buf = await readPermanentNativeModelFile(store, safeName);
      if (!buf) {
        worker.postMessage({
          action: 'native-model-result',
          txId,
          ok: false,
          fromDisk,
          error: 'NATIVE_READ_FAILED',
        });
        return;
      }

      worker.postMessage(
        {
          action: 'native-model-result',
          txId,
          ok: true,
          fromDisk,
          buffer: buf,
        },
        [buf]
      );
    } catch (err) {
      worker.postMessage({
        action: 'native-model-result',
        txId,
        ok: false,
        fromDisk: false,
        error: err instanceof Error ? err.message : 'NATIVE_STORE_ERROR',
      });
    }
  })();
}

function getWorker(): Worker {
  if (!sharedWorker) {
    const w = new Worker(new URL('./whisperWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.addEventListener('message', (ev: MessageEvent) => {
      const msg = ev.data as {
        type?: string;
        txId?: string;
        url?: string;
        safeName?: string;
      };
      if (msg && msg.type === 'native-model-get' && msg.txId && msg.url && msg.safeName) {
        handleNativeModelGetRequest(w, msg.txId, msg.url, msg.safeName);
      }
    });
    sharedWorker = w;
  }
  return sharedWorker;
}

function mapSpeechLangToWhisper(speechLang: string): string | undefined {
  if (speechLang.startsWith('ar')) return 'arabic';
  if (speechLang.startsWith('en')) return 'english';
  if (speechLang.startsWith('fr')) return 'french';
  return undefined;
}

let persistenceRequested = false;

function ensurePersistentOfflineStorage() {
  if (persistenceRequested) return;
  persistenceRequested = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function markOfflineModelReady(tier: OfflineModelTier) {
  ensurePersistentOfflineStorage();
  try {
    localStorage.setItem(`${OFFLINE_CACHE_FLAG_PREFIX}${tier}`, '1');
  } catch {
    // ignore
  }
}

export async function isOfflineSpeechModelCached(tier: OfflineModelTier): Promise<boolean> {
  ensurePersistentOfflineStorage();

  // 1. Android APK permanent internal storage (/files/whisper_models) — 100% permanent forever!
  const nativeStore = getNativeModelStore();
  if (nativeStore?.hasFile) {
    try {
      const [encFile, decFile] = tierToNativeOnnxNames(tier);
      const ok = Boolean(nativeStore.hasFile(encFile) && nativeStore.hasFile(decFile));
      if (ok) {
        markOfflineModelReady(tier);
        return true;
      }
      try {
        localStorage.removeItem(`${OFFLINE_CACHE_FLAG_PREFIX}${tier}`);
      } catch {
        // ignore
      }
      return false;
    } catch {
      // fall through
    }
  }

  // 2. Web / PC Browser CacheStorage
  const modelKey = tier === 'pro' ? 'whisper-small_timestamped' : 'whisper-base_timestamped';
  const encoderHint =
    tier === 'pro' ? 'encoder_model_q4.onnx' : 'encoder_model_quantized.onnx';
  const decoderHint = 'decoder_model_merged_quantized.onnx';

  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open('transformers-cache');
      const keys = await cache.keys();
      const urls = keys.map((req) => req.url);
      const hasEncoder = urls.some((u) => u.includes(modelKey) && u.includes(encoderHint));
      const hasDecoder = urls.some((u) => u.includes(modelKey) && u.includes(decoderHint));
      if (hasEncoder && hasDecoder) {
        markOfflineModelReady(tier);
        return true;
      }
      try {
        localStorage.removeItem(`${OFFLINE_CACHE_FLAG_PREFIX}${tier}`);
      } catch {
        // ignore
      }
      return false;
    }
  } catch {
    // fallback to localStorage flag if Cache API is restricted
  }
  try {
    return localStorage.getItem(`${OFFLINE_CACHE_FLAG_PREFIX}${tier}`) === '1';
  } catch {
    return false;
  }
}

const SILENCE_HALLUCINATION_PATTERNS: RegExp[] = [
  /^thank you for watching\.?$/i,
  /^thanks for watching\.?$/i,
  /^subscribe\.?$/i,
  /^subtitles? by/i,
  /^amara\.org/i,
  /^اشترك(وا)? في القناة/u,
  /^ترجمة\s*(و|نانسي|محمد|فريق)?/u,
  /^شكراً? للمشاهدة/u,
  /^موسيقى$/u,
];

function cleanPhraseText(raw: string): string {
  return raw
    .replace(/\[.*?\]|\(.*?\)|♪|♫/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyHallucination(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) return true;
  if (/^[.,!?;:،؟\-–—\s]+$/.test(cleaned)) return true;
  return SILENCE_HALLUCINATION_PATTERNS.some((re) => re.test(cleaned));
}

/**
 * Filter stray non-target-script tokens when user explicitly picks Arabic, English, or French,
 * preventing scattered gibberish words in captions.
 */
function sanitizeTokenForLanguage(rawToken: string, speechLang: string): string {
  const cleaned = cleanPhraseText(rawToken);
  if (!cleaned) return '';

  if (speechLang.startsWith('ar')) {
    // Keep Arabic letters, Arabic diacritics, digits, and standard punctuation; drop stray CJK/Cyrillic/Latin hallucinations
    const stripped = cleaned.replace(
      /[^\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF0-9٠-٩\s.,!?؟،؛:"'()-]/g,
      ''
    );
    return stripped.replace(/\s+/g, ' ').trim();
  }

  if (speechLang.startsWith('en') || speechLang.startsWith('fr')) {
    // Keep Latin letters (including French accents), digits, and punctuation
    const stripped = cleaned.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9\s.,!?;:'"()-]/g, '');
    return stripped.replace(/\s+/g, ' ').trim();
  }

  return cleaned;
}

/**
 * Zero-delay non-overlapping normalizer:
 * NEVER shifts a caption's start time later than when the speaker actually says it!
 * If two captions touch, trims the PREVIOUS caption's end so the next spoken word appears on the exact millisecond.
 */
export function enforceNonOverlappingSegments(
  input: TimedCaptionChunk[],
  minDuration = 0.22,
  gapSec = 0.02
): TimedCaptionChunk[] {
  if (input.length === 0) return [];

  const sorted = [...input]
    .filter((s) => s.text && s.text.trim().length > 0 && !isLikelyHallucination(s.text))
    .sort((a, b) => a.start - b.start);

  const deduped: TimedCaptionChunk[] = [];
  for (const seg of sorted) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.text.trim() === seg.text.trim() &&
      Math.abs(seg.start - prev.start) < 1.2
    ) {
      continue;
    }
    deduped.push({ ...seg });
  }

  const out: TimedCaptionChunk[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const curr = deduped[i];
    const prev = out[out.length - 1];

    let start = Math.max(0, Number(curr.start.toFixed(2)));
    let duration = Math.max(minDuration, Math.min(4.8, Number(curr.duration.toFixed(2))));

    if (prev) {
      const prevEnd = prev.start + prev.duration;
      if (start < prevEnd + gapSec) {
        if (start > prev.start + 0.14) {
          // Trim previous caption cleanly so current caption stays 100% locked to exact spoken start time!
          prev.duration = Number(Math.max(0.14, start - gapSec - prev.start).toFixed(2));
        } else {
          // Same timestamp: merge words cleanly into previous caption instead of pushing delayed text
          prev.text = `${prev.text} ${curr.text.trim()}`.replace(/\s+/g, ' ').trim();
          const mergedEnd = Math.max(prevEnd, start + duration);
          prev.duration = Number(Math.min(4.8, mergedEnd - prev.start).toFixed(2));
          continue;
        }
      }
    }

    out.push({
      text: curr.text.trim(),
      start,
      duration,
    });
  }

  return out;
}

interface SpokenWord {
  text: string;
  start: number;
  end: number;
}

/**
 * Group exact word-level Whisper timestamps into tight, zero-delay 2-3 word captions.
 * Every caption starts at the EXACT millisecond the first word is spoken and ends when the last word ends.
 */
function buildSyncedCaptionsFromWords(
  rawChunks: WorkerChunk[],
  durationSec: number,
  timelineOffsetStart: number,
  speechLang: string
): TimedCaptionChunk[] {
  const words: SpokenWord[] = [];
  let lastEnd = 0;

  for (let i = 0; i < rawChunks.length; i++) {
    const ch = rawChunks[i];
    const token = sanitizeTokenForLanguage(ch.text || '', speechLang);
    if (!token) continue;

    const ts = ch.timestamp;
    const rawStart =
      ts && typeof ts[0] === 'number' && Number.isFinite(ts[0])
        ? Math.max(0, ts[0])
        : lastEnd;
    const nextValidStart = rawChunks[i + 1]?.timestamp?.[0];
    let rawEnd =
      ts && typeof ts[1] === 'number' && Number.isFinite(ts[1]) && ts[1] > rawStart + 0.04
        ? ts[1]
        : typeof nextValidStart === 'number' && Number.isFinite(nextValidStart) && nextValidStart > rawStart + 0.04
        ? nextValidStart
        : rawStart + 0.28;

    rawEnd = Math.min(Math.max(durationSec, rawStart + 0.25), rawEnd);
    if (rawEnd <= rawStart) rawEnd = rawStart + 0.2;

    // Whisper word chunks sometimes contain 2 words together; split proportionally only if needed
    const subWords = token.split(' ').filter(Boolean);
    if (subWords.length === 1) {
      words.push({ text: subWords[0], start: rawStart, end: rawEnd });
    } else {
      const totalChars = subWords.reduce((s, w) => s + Math.max(2, w.length), 0);
      let cursor = rawStart;
      const span = rawEnd - rawStart;
      for (const sw of subWords) {
        const frac = Math.max(2, sw.length) / totalChars;
        const wEnd = cursor + span * frac;
        words.push({ text: sw, start: cursor, end: wEnd });
        cursor = wEnd;
      }
    }
    lastEnd = Math.max(lastEnd, rawEnd);
  }

  if (words.length === 0) return [];

  const segments: TimedCaptionChunk[] = [];
  let bucket: SpokenWord[] = [];

  const flushBucket = (nextWordStart?: number) => {
    if (bucket.length === 0) return;
    const text = bucket.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
    if (!text || isLikelyHallucination(text)) {
      bucket = [];
      return;
    }

    const firstStart = bucket[0].start;
    const lastWordEnd = bucket[bucket.length - 1].end;
    // Keep exact spoken start; give only a tiny 0.05s readability tail if silence follows
    let segEnd = lastWordEnd + 0.05;
    if (nextWordStart !== undefined && segEnd > nextWordStart - 0.02) {
      segEnd = Math.max(firstStart + 0.16, nextWordStart - 0.02);
    }

    segments.push({
      text,
      start: Number((timelineOffsetStart + firstStart).toFixed(2)),
      duration: Number(Math.max(0.18, Math.min(3.8, segEnd - firstStart)).toFixed(2)),
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = bucket[bucket.length - 1];

    if (prev) {
      const gap = w.start - prev.end;
      const candidateText = [...bucket.map((b) => b.text), w.text].join(' ');
      const candidateDur = w.end - bucket[0].start;
      const prevEndsSentence = /[.!?؟،,؛]$/.test(prev.text);

      // Flush on natural speaker pause (> 0.30s), punctuation, 3 words, > 24 chars, or > 1.55s
      if (
        gap > 0.30 ||
        prevEndsSentence ||
        bucket.length >= 3 ||
        candidateText.length > 24 ||
        candidateDur > 1.55
      ) {
        flushBucket(w.start);
      }
    }

    bucket.push(w);
  }
  flushBucket(undefined);

  return enforceNonOverlappingSegments(segments, 0.18, 0.02);
}

function splitSentenceFallback(
  rawChunks: WorkerChunk[],
  durationSec: number,
  timelineOffsetStart: number,
  speechLang: string
): TimedCaptionChunk[] {
  const rawSegments: TimedCaptionChunk[] = [];
  let cursor = 0;

  for (let i = 0; i < rawChunks.length; i++) {
    const ch = rawChunks[i];
    const chText = sanitizeTokenForLanguage(ch.text || '', speechLang);
    if (!chText || isLikelyHallucination(chText)) continue;

    const ts = ch.timestamp;
    const rawStart =
      ts && typeof ts[0] === 'number' && Number.isFinite(ts[0])
        ? Math.max(0, ts[0])
        : cursor;
    const nextStart = rawChunks[i + 1]?.timestamp?.[0];
    const rawEnd =
      ts && typeof ts[1] === 'number' && Number.isFinite(ts[1]) && ts[1] > rawStart + 0.1
        ? Math.min(Math.max(durationSec, rawStart + 0.5), ts[1])
        : typeof nextStart === 'number' && Number.isFinite(nextStart) && nextStart > rawStart + 0.1
        ? nextStart
        : Math.min(
            Math.max(durationSec, rawStart + 0.9),
            rawStart + Math.max(0.8, chText.split(' ').length * 0.36)
          );

    cursor = Math.max(cursor, rawEnd);
    const words = chText.split(' ').filter(Boolean);
    const maxWords = 3;
    const groups: string[] = [];
    for (let k = 0; k < words.length; k += maxWords) {
      groups.push(words.slice(k, k + maxWords).join(' '));
    }

    const weights = groups.map((g) => Math.max(3, g.replace(/\s+/g, '').length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const totalDur = Math.max(0.3, rawEnd - rawStart);
    let acc = 0;

    for (let g = 0; g < groups.length; g++) {
      const segStart = rawStart + (acc / totalWeight) * totalDur;
      acc += weights[g];
      const segEnd = rawStart + (acc / totalWeight) * totalDur;
      rawSegments.push({
        text: groups[g],
        start: Number((timelineOffsetStart + segStart).toFixed(2)),
        duration: Number(Math.max(0.22, Math.min(3.8, segEnd - segStart - 0.02)).toFixed(2)),
      });
    }
  }

  return enforceNonOverlappingSegments(rawSegments, 0.2, 0.02);
}

/**
 * Download & cache the offline Whisper speech model onto the phone.
 * Runs in a persistent Web Worker so it CONTINUES DOWNLOADING IN THE BACKGROUND
 * even if the user closes the captions sheet, switches screens, or edits on the timeline!
 */
export function preloadOfflineSpeechModel(
  tier: OfflineModelTier = 'pro',
  onProgress?: (p: LocalTranscribeProgress) => void
): Promise<OfflineModelTier> {
  const existing = activePreloadPromises.get(tier);
  if (existing) {
    if (onProgress) {
      const unsub = subscribeBackgroundDownload((st) => {
        if (st.active) {
          onProgress({
            stage: st.stage,
            progress: st.progress,
            loadedBytes: st.loadedBytes,
            totalBytes: st.totalBytes,
            remainingBytes: st.remainingBytes,
            fileName: st.fileName,
          });
        }
      });
      existing.finally(() => unsub());
    }
    return existing;
  }

  if (clearCompletedTimer !== null) {
    window.clearTimeout(clearCompletedTimer);
    clearCompletedTimer = null;
  }

  const approx = MODEL_APPROX_BYTES[tier];
  updateBgState({
    active: true,
    mode: 'preload',
    tier,
    stage: 'downloading',
    progress: 1,
    loadedBytes: 0,
    totalBytes: approx,
    remainingBytes: approx,
    fileName: '',
    justCompleted: false,
    error: null,
  });

  const promise = new Promise<OfflineModelTier>((resolve, reject) => {
    const worker = getWorker();
    const reqId = nextRequestId++;

    const handleMessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (!msg || msg.id !== reqId) return;

      if (msg.type === 'progress') {
        const loadedBytes = msg.loadedBytes ?? bgState.loadedBytes;
        const totalBytes = msg.totalBytes ?? MODEL_APPROX_BYTES[msg.tier || tier];
        const remainingBytes = msg.remainingBytes ?? Math.max(0, totalBytes - loadedBytes);
        const prog: LocalTranscribeProgress = {
          stage: msg.stage || 'downloading',
          progress: typeof msg.progress === 'number' ? msg.progress : 0,
          loadedBytes,
          totalBytes,
          remainingBytes,
          fileName: msg.fileName || '',
        };
        updateBgState({
          active: true,
          mode: 'preload',
          tier: msg.tier || tier,
          stage: prog.stage,
          progress: prog.progress,
          loadedBytes,
          totalBytes,
          remainingBytes,
          fileName: prog.fileName || '',
          error: null,
        });
        onProgress?.(prog);
        return;
      }

      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      activePreloadPromises.delete(tier);

      if (msg.type === 'error') {
        updateBgState({
          active: false,
          mode: null,
          error: msg.error || 'LOCAL_MODEL_DOWNLOAD_ERROR',
          justCompleted: false,
        });
        reject(new Error(msg.error || 'LOCAL_MODEL_DOWNLOAD_ERROR'));
        return;
      }

      const actualTier = msg.tier || tier;
      const doneTotal = msg.totalBytes || MODEL_APPROX_BYTES[actualTier];
      markOfflineModelReady(actualTier);
      updateBgState({
        active: false,
        mode: null,
        tier: actualTier,
        progress: 100,
        loadedBytes: doneTotal,
        totalBytes: doneTotal,
        remainingBytes: 0,
        justCompleted: true,
        error: null,
      });
      clearCompletedTimer = window.setTimeout(() => {
        updateBgState({ justCompleted: false });
      }, 4500);
      resolve(actualTier);
    };

    const handleError = (err: ErrorEvent) => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      activePreloadPromises.delete(tier);
      sharedWorker = null;
      updateBgState({
        active: false,
        mode: null,
        error: err.message || 'LOCAL_WHISPER_WORKER_CRASH',
        justCompleted: false,
      });
      reject(new Error(err.message || 'LOCAL_WHISPER_WORKER_CRASH'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    const nativeStore = getNativeModelStore();
    const [encFile, decFile] = tierToNativeOnnxNames(tier);
    const nativeTierCached = Boolean(
      nativeStore?.hasFile && nativeStore.hasFile(encFile) && nativeStore.hasFile(decFile)
    );
    worker.postMessage({
      id: reqId,
      action: 'preload',
      tier,
      useNativeStore: Boolean(nativeStore),
      nativeTierCached,
    });
  });

  activePreloadPromises.set(tier, promise);
  return promise;
}

/**
 * Run 100% on-device word-timestamped Whisper speech-to-text inside the persistent Web Worker.
 */
export function transcribeAudioOnDevice(
  pcm16k: Float32Array,
  durationSec: number,
  speechLang: string,
  timelineOffsetStart = 0,
  tier: OfflineModelTier = 'lite',
  onProgress?: (p: LocalTranscribeProgress) => void
): Promise<LocalTranscribeResult> {
  if (clearCompletedTimer !== null) {
    window.clearTimeout(clearCompletedTimer);
    clearCompletedTimer = null;
  }

  updateBgState({
    active: true,
    mode: 'transcribe',
    tier,
    stage: 'loading',
    progress: 15,
    loadedBytes: 0,
    totalBytes: 0,
    remainingBytes: 0,
    fileName: '',
    justCompleted: false,
    error: null,
  });

  return new Promise((resolve, reject) => {
    const worker = getWorker();
    const reqId = nextRequestId++;

    const handleMessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (!msg || msg.id !== reqId) return;

      if (msg.type === 'progress') {
        const loadedBytes = msg.loadedBytes ?? bgState.loadedBytes;
        const totalBytes = msg.totalBytes ?? MODEL_APPROX_BYTES[msg.tier || tier];
        const remainingBytes = msg.remainingBytes ?? Math.max(0, totalBytes - loadedBytes);
        const prog: LocalTranscribeProgress = {
          stage: msg.stage || 'loading',
          progress: typeof msg.progress === 'number' ? msg.progress : 0,
          loadedBytes,
          totalBytes,
          remainingBytes,
          fileName: msg.fileName || '',
        };
        updateBgState({
          active: true,
          mode: 'transcribe',
          tier: msg.tier || tier,
          stage: prog.stage,
          progress: prog.progress,
          loadedBytes,
          totalBytes,
          remainingBytes,
          fileName: prog.fileName || '',
          error: null,
        });
        onProgress?.(prog);
        return;
      }

      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);

      if (msg.type === 'error') {
        updateBgState({
          active: false,
          mode: null,
          error: msg.error || 'LOCAL_WHISPER_ERROR',
          justCompleted: false,
        });
        reject(new Error(msg.error || 'LOCAL_WHISPER_ERROR'));
        return;
      }

      markOfflineModelReady(msg.tier || tier);
      updateBgState({
        active: false,
        mode: null,
        tier: msg.tier || tier,
        progress: 100,
        remainingBytes: 0,
        justCompleted: false,
        error: null,
      });

      const rawChunks = Array.isArray(msg.chunks) ? msg.chunks : [];
      const cleanSegments =
        msg.wordLevel !== false
          ? buildSyncedCaptionsFromWords(rawChunks, durationSec, timelineOffsetStart, speechLang)
          : splitSentenceFallback(rawChunks, durationSec, timelineOffsetStart, speechLang);

      const transcript =
        cleanSegments.map((s) => s.text).join(' ') ||
        sanitizeTokenForLanguage(msg.text || '', speechLang);

      resolve({
        transcript,
        segments: cleanSegments,
      });
    };

    const handleError = (err: ErrorEvent) => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      sharedWorker = null;
      updateBgState({
        active: false,
        mode: null,
        error: err.message || 'LOCAL_WHISPER_WORKER_CRASH',
        justCompleted: false,
      });
      reject(new Error(err.message || 'LOCAL_WHISPER_WORKER_CRASH'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    const copy = new Float32Array(pcm16k);
    const nativeStore = getNativeModelStore();
    const [encFile, decFile] = tierToNativeOnnxNames(tier);
    const nativeTierCached = Boolean(
      nativeStore?.hasFile && nativeStore.hasFile(encFile) && nativeStore.hasFile(decFile)
    );
    worker.postMessage(
      {
        id: reqId,
        action: 'transcribe',
        tier,
        audio: copy,
        language: mapSpeechLangToWhisper(speechLang),
        useNativeStore: Boolean(nativeStore),
        nativeTierCached,
      },
      [copy.buffer]
    );
  });
}

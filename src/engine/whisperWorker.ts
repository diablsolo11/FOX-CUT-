import { env, pipeline } from '@huggingface/transformers';

// Configure ONNX Runtime Web for 100% offline-capable Android APK & browser execution
env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

export type OfflineModelTier = 'pro' | 'lite';

type AsrOutput = {
  text?: string;
  chunks?: Array<{
    text?: string;
    timestamp?: [number | null, number | null];
  }>;
};

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<AsrOutput | AsrOutput[]>;

let cachedPipeline: AsrPipeline | null = null;
let loadedTier: OfflineModelTier | null = null;
let loadingPromise: Promise<AsrPipeline> | null = null;
let loadingTier: OfflineModelTier | null = null;

interface WorkerRequest {
  id: number;
  action: 'preload' | 'transcribe' | 'native-model-result' | 'native-model-progress';
  tier?: OfflineModelTier;
  audio?: Float32Array;
  language?: string;
  useNativeStore?: boolean;
  nativeTierCached?: boolean;
  // Native permanent Android storage RPC fields:
  txId?: string;
  ok?: boolean;
  found?: boolean;
  fromDisk?: boolean;
  buffer?: ArrayBuffer;
  error?: string;
  safeName?: string;
  loaded?: number;
  total?: number;
}

const MODEL_SPECS: Record<
  OfflineModelTier,
  {
    modelId: string;
    dtype: Record<string, 'q4' | 'q8' | 'fp32'>;
    encoderFileHint: string;
    decoderFileHint: string;
    expectedBytes: number;
  }
> = {
  // Fast Lite Multilingual with exact word timestamps (22.1 MB encoder + 51.2 MB decoder = ~73.3 MB total!)
  lite: {
    modelId: 'onnx-community/whisper-base_timestamped',
    dtype: {
      encoder_model: 'q8',
      decoder_model_merged: 'q8',
    },
    encoderFileHint: 'encoder_model_quantized.onnx',
    decoderFileHint: 'decoder_model_merged_quantized.onnx',
    expectedBytes: 74 * 1024 * 1024,
  },
  // Pro Multilingual Arabic with exact word timestamps (63.1 MB q4 encoder + 149.5 MB q8 decoder = ~212.6 MB total!)
  pro: {
    modelId: 'onnx-community/whisper-small_timestamped',
    dtype: {
      encoder_model: 'q4',
      decoder_model_merged: 'q8',
    },
    encoderFileHint: 'encoder_model_q4.onnx',
    decoderFileHint: 'decoder_model_merged_quantized.onnx',
    expectedBytes: 213 * 1024 * 1024,
  },
};

function urlToSafeModelName(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const cleaned = u.pathname.replace(/^\/+/, '').replace(/[^A-Za-z0-9._-]/g, '_');
    return cleaned.slice(0, 180);
  } catch {
    return urlStr.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 180);
  }
}

interface PendingNativeFetch {
  resolve: (res: { ok: boolean; fromDisk: boolean; buffer?: ArrayBuffer; error?: string }) => void;
}

const pendingNativeFetches = new Map<string, PendingNativeFetch>();
let nativeTxCounter = 1;
let activeNativeProgressCb: ((safeName: string, loaded: number, total: number) => void) | null = null;

function requestNativeModelFile(
  url: string
): Promise<{ ok: boolean; fromDisk: boolean; buffer?: ArrayBuffer; error?: string }> {
  const safeName = urlToSafeModelName(url);
  const txId = `nm_${Date.now()}_${nativeTxCounter++}`;
  return new Promise((resolve) => {
    pendingNativeFetches.set(txId, { resolve });
    self.postMessage({
      type: 'native-model-get',
      txId,
      url,
      safeName,
    });
  });
}

function configureNativePermanentCache(enabled: boolean) {
  if (!enabled) {
    env.useCustomCache = false;
    env.customCache = null;
    env.useBrowserCache = true;
    return;
  }

  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = {
    async match(request: RequestInfo | URL): Promise<Response | undefined> {
      const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
      if (!url || !url.startsWith('http')) return undefined;
      const result = await requestNativeModelFile(url);
      if (!result.ok || !result.buffer) {
        return undefined;
      }
      const isJson = url.endsWith('.json') || url.endsWith('.txt');
      return new Response(result.buffer, {
        status: 200,
        headers: {
          'content-length': String(result.buffer.byteLength),
          'content-type': isJson ? 'application/json' : 'application/octet-stream',
        },
      });
    },
    async put(): Promise<void> {
      // Already saved permanently in Android internal storage (/files/whisper_models) by Java!
    },
  };
}

async function isTierFullyCachedInBrowser(tier: OfflineModelTier): Promise<boolean> {
  try {
    if (typeof caches === 'undefined') return false;
    const spec = MODEL_SPECS[tier];
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    const urls = keys.map((req) => req.url);
    const hasEncoder = urls.some(
      (u) => u.includes(spec.modelId) && u.includes(spec.encoderFileHint)
    );
    const hasDecoder = urls.some(
      (u) => u.includes(spec.modelId) && u.includes(spec.decoderFileHint)
    );
    return hasEncoder && hasDecoder;
  } catch {
    return false;
  }
}

function loadPipelineForTier(
  requestId: number,
  tier: OfflineModelTier,
  useNativeStore: boolean,
  nativeTierCached: boolean
): Promise<AsrPipeline> {
  if (cachedPipeline && loadedTier === tier) {
    return Promise.resolve(cachedPipeline);
  }
  if (loadingPromise && loadingTier === tier) {
    return loadingPromise;
  }

  loadingTier = tier;
  loadingPromise = (async () => {
    configureNativePermanentCache(useNativeStore);

    const fileProgress = new Map<string, { loaded: number; total: number }>();
    let lastEmitMs = 0;

    const createProgressEmitter = (activeTier: OfflineModelTier, alreadyCached: boolean) => {
      const expected = MODEL_SPECS[activeTier].expectedBytes;
      let lastPct = 1;

      const emit = (fileName?: string, force = false) => {
        if (alreadyCached) {
          const now = performance.now();
          if (!force && now - lastEmitMs < 250) return;
          lastEmitMs = now;
          self.postMessage({
            id: requestId,
            type: 'progress',
            tier: activeTier,
            stage: 'loading',
            progress: 50,
            loadedBytes: 0,
            totalBytes: 0,
            remainingBytes: 0,
            fileName: fileName || '',
          });
          return;
        }

        const now = performance.now();
        if (!force && now - lastEmitMs < 120) return;
        lastEmitMs = now;

        let sumLoaded = 0;
        let sumTotal = 0;
        let onnxCount = 0;
        fileProgress.forEach((v, key) => {
          sumLoaded += v.loaded;
          sumTotal += v.total;
          if (key.endsWith('.onnx') || v.total > 5 * 1024 * 1024) {
            onnxCount += 1;
          }
        });

        const effectiveTotal =
          onnxCount >= 2 ? Math.max(sumTotal, sumLoaded) : Math.max(expected, sumTotal, sumLoaded);
        const safeLoaded = Math.min(sumLoaded, effectiveTotal);
        const remainingBytes = Math.max(0, effectiveTotal - safeLoaded);
        const rawPct =
          effectiveTotal > 0 ? Math.min(99, Math.max(1, Math.round((safeLoaded / effectiveTotal) * 100))) : 1;
        lastPct = Math.max(lastPct, rawPct);

        self.postMessage({
          id: requestId,
          type: 'progress',
          tier: activeTier,
          stage: 'downloading',
          progress: lastPct,
          loadedBytes: safeLoaded,
          totalBytes: effectiveTotal,
          remainingBytes,
          fileName: fileName || '',
        });
      };

      // Wire native Java download progress stream directly to this emitter
      if (useNativeStore && !alreadyCached) {
        activeNativeProgressCb = (safeName: string, loaded: number, total: number) => {
          const prev = fileProgress.get(safeName);
          const safeTotal = total > 0 ? total : Math.max(prev?.total || 0, loaded);
          fileProgress.set(safeName, { loaded, total: safeTotal });
          emit(safeName, safeTotal > 0 && loaded >= safeTotal);
        };
      } else {
        activeNativeProgressCb = null;
      }

      return (info: {
        status?: string;
        file?: string;
        progress?: number;
        loaded?: number;
        total?: number;
      }) => {
        if (alreadyCached) {
          if (info.status === 'initiate' || info.status === 'download' || info.status === 'done') {
            emit(info.file, false);
          }
          return;
        }

        // When native Android Java downloader handles network bytes, skip duplicate synthetic stream callbacks
        if (useNativeStore) return;

        if (
          info.file &&
          typeof info.loaded === 'number' &&
          typeof info.total === 'number' &&
          info.total > 0
        ) {
          fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
          emit(info.file, info.status === 'done');
        } else if (info.status === 'done' && info.file) {
          const prev = fileProgress.get(info.file);
          if (prev && prev.total > 0) {
            fileProgress.set(info.file, { loaded: prev.total, total: prev.total });
            emit(info.file, true);
          }
        } else if (info.status === 'initiate' && info.file) {
          emit(info.file, false);
        }
      };
    };

    const spec = MODEL_SPECS[tier];
    const primaryCached = useNativeStore
      ? nativeTierCached
      : await isTierFullyCachedInBrowser(tier);

    self.postMessage({
      id: requestId,
      type: 'progress',
      tier,
      stage: primaryCached ? 'loading' : 'downloading',
      progress: primaryCached ? 35 : 1,
      loadedBytes: 0,
      totalBytes: primaryCached ? 0 : spec.expectedBytes,
      remainingBytes: primaryCached ? 0 : spec.expectedBytes,
    });

    try {
      const pipe = await pipeline('automatic-speech-recognition', spec.modelId, {
        dtype: spec.dtype,
        device: 'wasm',
        progress_callback: createProgressEmitter(tier, primaryCached),
      });
      cachedPipeline = pipe as unknown as AsrPipeline;
      loadedTier = tier;
      return cachedPipeline;
    } catch (primaryErr) {
      if (tier === 'pro') {
        fileProgress.clear();
        const liteSpec = MODEL_SPECS.lite;
        const liteCached = useNativeStore ? false : await isTierFullyCachedInBrowser('lite');
        self.postMessage({
          id: requestId,
          type: 'progress',
          tier: 'lite',
          stage: liteCached ? 'loading' : 'downloading',
          progress: liteCached ? 35 : 1,
          loadedBytes: 0,
          totalBytes: liteCached ? 0 : liteSpec.expectedBytes,
          remainingBytes: liteCached ? 0 : liteSpec.expectedBytes,
        });
        const pipe = await pipeline('automatic-speech-recognition', liteSpec.modelId, {
          dtype: liteSpec.dtype,
          device: 'wasm',
          progress_callback: createProgressEmitter('lite', liteCached),
        });
        cachedPipeline = pipe as unknown as AsrPipeline;
        loadedTier = 'lite';
        return cachedPipeline;
      }
      throw primaryErr;
    } finally {
      activeNativeProgressCb = null;
      loadingPromise = null;
      loadingTier = null;
    }
  })();

  return loadingPromise;
}

self.addEventListener('message', async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (!msg) return;

  // Handle RPC replies from main thread's AndroidModelStore bridge
  if (msg.action === 'native-model-progress') {
    if (activeNativeProgressCb && msg.safeName) {
      activeNativeProgressCb(msg.safeName, msg.loaded || 0, msg.total || 0);
    }
    return;
  }

  if (msg.action === 'native-model-result' && msg.txId) {
    const pending = pendingNativeFetches.get(msg.txId);
    if (pending) {
      pendingNativeFetches.delete(msg.txId);
      pending.resolve({
        ok: Boolean(msg.ok),
        fromDisk: Boolean(msg.fromDisk),
        buffer: msg.buffer,
        error: msg.error,
      });
    }
    return;
  }

  const {
    id,
    action,
    tier = 'lite',
    audio,
    language,
    useNativeStore = false,
    nativeTierCached = false,
  } = msg;

  try {
    const transcriber = await loadPipelineForTier(id, tier, useNativeStore, nativeTierCached);

    if (action === 'preload') {
      const doneTier = loadedTier || tier;
      const doneBytes = MODEL_SPECS[doneTier].expectedBytes;
      self.postMessage({
        id,
        type: 'done',
        tier: doneTier,
        wordLevel: true,
        loadedBytes: doneBytes,
        totalBytes: doneBytes,
        text: '',
        chunks: [],
      });
      return;
    }

    if (!audio || audio.length === 0) {
      throw new Error('EMPTY_AUDIO');
    }

    self.postMessage({
      id,
      type: 'progress',
      tier: loadedTier || tier,
      stage: 'transcribing',
      progress: 100,
      loadedBytes: 0,
      totalBytes: 0,
      remainingBytes: 0,
    });

    const baseOptions: Record<string, unknown> = {
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      condition_on_prev_tokens: false,
      no_repeat_ngram_size: 3,
      repetition_penalty: 1.12,
    };
    if (language) {
      baseOptions.language = language;
    }

    let raw: AsrOutput | AsrOutput[];
    let wordLevel = true;
    try {
      raw = await transcriber(audio, {
        ...baseOptions,
        return_timestamps: 'word',
      });
    } catch {
      wordLevel = false;
      raw = await transcriber(audio, {
        ...baseOptions,
        return_timestamps: true,
      });
    }

    const result: AsrOutput = Array.isArray(raw) ? raw[0] || {} : raw || {};

    self.postMessage({
      id,
      type: 'done',
      tier: loadedTier || tier,
      wordLevel,
      text: typeof result.text === 'string' ? result.text.trim() : '',
      chunks: Array.isArray(result.chunks) ? result.chunks : [],
    });
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

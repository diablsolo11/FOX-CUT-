import { env, pipeline } from '@huggingface/transformers';

// Configure ONNX Runtime Web for 100% offline-capable Android WebView & browser execution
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
  action: 'preload' | 'transcribe';
  tier?: OfflineModelTier;
  audio?: Float32Array;
  language?: string;
}

const MODEL_SPECS: Record<
  OfflineModelTier,
  {
    modelId: string;
    dtype: Record<string, 'q4' | 'q8' | 'fp32'>;
    expectedBytes: number;
  }
> = {
  // Pro Multilingual with exact word-level cross-attention timestamps (~145 MB quantized q4, cached offline)
  pro: {
    modelId: 'onnx-community/whisper-small_timestamped',
    dtype: {
      encoder_model: 'q4',
      decoder_model_merged: 'q4',
    },
    expectedBytes: 145 * 1024 * 1024,
  },
  // Fast Lite with exact word-level cross-attention timestamps (~68 MB quantized q8/q4, cached offline)
  lite: {
    modelId: 'onnx-community/whisper-base_timestamped',
    dtype: {
      encoder_model: 'q8',
      decoder_model_merged: 'q4',
    },
    expectedBytes: 68 * 1024 * 1024,
  },
};

function loadPipelineForTier(requestId: number, tier: OfflineModelTier): Promise<AsrPipeline> {
  if (cachedPipeline && loadedTier === tier) {
    return Promise.resolve(cachedPipeline);
  }
  if (loadingPromise && loadingTier === tier) {
    return loadingPromise;
  }

  loadingTier = tier;
  loadingPromise = (async () => {
    const fileProgress = new Map<string, { loaded: number; total: number }>();
    let lastEmitMs = 0;

    const emitDownloadProgress = (activeTier: OfflineModelTier, fileName?: string, force = false) => {
      const now = performance.now();
      if (!force && now - lastEmitMs < 120) return;
      lastEmitMs = now;

      let sumLoaded = 0;
      let sumTotal = 0;
      let hasLargeOnnxFile = false;
      fileProgress.forEach((v, key) => {
        sumLoaded += v.loaded;
        sumTotal += v.total;
        if (key.endsWith('.onnx') || v.total > 5 * 1024 * 1024) {
          hasLargeOnnxFile = true;
        }
      });

      const expected = MODEL_SPECS[activeTier].expectedBytes;
      // Avoid misleading 99% jumps while only small tokenizer/config JSON files have started
      const effectiveTotal = hasLargeOnnxFile ? Math.max(sumTotal, sumLoaded) : Math.max(sumTotal, expected);
      const safeLoaded = Math.min(sumLoaded, effectiveTotal);
      const remainingBytes = Math.max(0, effectiveTotal - safeLoaded);
      const pct =
        effectiveTotal > 0 ? Math.min(99, Math.max(1, Math.round((safeLoaded / effectiveTotal) * 100))) : 1;

      self.postMessage({
        id: requestId,
        type: 'progress',
        tier: activeTier,
        stage: 'downloading',
        progress: pct,
        loadedBytes: safeLoaded,
        totalBytes: effectiveTotal,
        remainingBytes,
        fileName: fileName || '',
      });
    };

    const makeProgressCallback = (activeTier: OfflineModelTier) => (info: {
      status?: string;
      file?: string;
      progress?: number;
      loaded?: number;
      total?: number;
    }) => {
      if (
        info.file &&
        typeof info.loaded === 'number' &&
        typeof info.total === 'number' &&
        info.total > 0
      ) {
        fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
        emitDownloadProgress(activeTier, info.file, info.status === 'done');
      } else if (info.status === 'initiate' && info.file) {
        emitDownloadProgress(activeTier, info.file, false);
      } else if (typeof info.progress === 'number') {
        const expected = MODEL_SPECS[activeTier].expectedBytes;
        const pct = Math.min(99, Math.max(1, Math.round(info.progress)));
        const approxLoaded = Math.round((pct / 100) * expected);
        self.postMessage({
          id: requestId,
          type: 'progress',
          tier: activeTier,
          stage: 'downloading',
          progress: pct,
          loadedBytes: approxLoaded,
          totalBytes: expected,
          remainingBytes: Math.max(0, expected - approxLoaded),
          fileName: info.file || '',
        });
      }
    };

    const spec = MODEL_SPECS[tier];
    try {
      const pipe = await pipeline('automatic-speech-recognition', spec.modelId, {
        dtype: spec.dtype,
        device: 'wasm',
        progress_callback: makeProgressCallback(tier),
      });
      cachedPipeline = pipe as unknown as AsrPipeline;
      loadedTier = tier;
      return cachedPipeline;
    } catch (primaryErr) {
      if (tier === 'pro') {
        // Automatic fallback to lite word-timestamped model on low-RAM Android devices
        fileProgress.clear();
        const liteSpec = MODEL_SPECS.lite;
        const pipe = await pipeline('automatic-speech-recognition', liteSpec.modelId, {
          dtype: liteSpec.dtype,
          device: 'wasm',
          progress_callback: makeProgressCallback('lite'),
        });
        cachedPipeline = pipe as unknown as AsrPipeline;
        loadedTier = 'lite';
        return cachedPipeline;
      }
      throw primaryErr;
    } finally {
      loadingPromise = null;
      loadingTier = null;
    }
  })();

  return loadingPromise;
}

self.addEventListener('message', async (ev: MessageEvent<WorkerRequest>) => {
  const { id, action, tier = 'pro', audio, language } = ev.data;
  try {
    const expectedBytes = MODEL_SPECS[tier].expectedBytes;
    self.postMessage({
      id,
      type: 'progress',
      tier,
      stage: 'loading',
      progress: 2,
      loadedBytes: 0,
      totalBytes: expectedBytes,
      remainingBytes: expectedBytes,
    });

    const transcriber = await loadPipelineForTier(id, tier);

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
      loadedBytes: MODEL_SPECS[loadedTier || tier].expectedBytes,
      totalBytes: MODEL_SPECS[loadedTier || tier].expectedBytes,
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
      // Safe fallback to segment timestamps if a device throws during word-attention extraction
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

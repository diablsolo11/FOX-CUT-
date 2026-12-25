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
  }
> = {
  // Pro Arabic & Multilingual: Whisper Small (244M params, quantized q4 -> ~135MB cached offline)
  pro: {
    modelId: 'onnx-community/whisper-small',
    dtype: {
      encoder_model: 'q4',
      decoder_model_merged: 'q4',
    },
  },
  // Fast Lite: Whisper Base (74M params, quantized q8/q4 -> ~60MB cached offline)
  lite: {
    modelId: 'onnx-community/whisper-base',
    dtype: {
      encoder_model: 'q8',
      decoder_model_merged: 'q4',
    },
  },
};

async function getTranscriber(requestId: number, tier: OfflineModelTier): Promise<AsrPipeline> {
  if (cachedPipeline && loadedTier === tier) {
    return cachedPipeline;
  }

  const fileProgress = new Map<string, { loaded: number; total: number }>();
  const onProgress = (info: {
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
      let sumLoaded = 0;
      let sumTotal = 0;
      fileProgress.forEach((v) => {
        sumLoaded += v.loaded;
        sumTotal += v.total;
      });
      const pct = sumTotal > 0 ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100)) : 0;
      self.postMessage({ id: requestId, type: 'progress', stage: 'downloading', progress: pct });
    } else if (typeof info.progress === 'number') {
      self.postMessage({
        id: requestId,
        type: 'progress',
        stage: 'downloading',
        progress: Math.min(99, Math.round(info.progress)),
      });
    }
  };

  const spec = MODEL_SPECS[tier];
  try {
    const pipe = await pipeline('automatic-speech-recognition', spec.modelId, {
      dtype: spec.dtype,
      device: 'wasm',
      progress_callback: onProgress,
    });
    cachedPipeline = pipe as unknown as AsrPipeline;
    loadedTier = tier;
    return cachedPipeline;
  } catch (primaryErr) {
    if (tier === 'pro') {
      // Automatic fallback to lite model on low-RAM Android devices
      const liteSpec = MODEL_SPECS.lite;
      const pipe = await pipeline('automatic-speech-recognition', liteSpec.modelId, {
        dtype: liteSpec.dtype,
        device: 'wasm',
        progress_callback: onProgress,
      });
      cachedPipeline = pipe as unknown as AsrPipeline;
      loadedTier = 'lite';
      return cachedPipeline;
    }
    throw primaryErr;
  }
}

self.addEventListener('message', async (ev: MessageEvent<WorkerRequest>) => {
  const { id, action, tier = 'pro', audio, language } = ev.data;
  try {
    self.postMessage({ id, type: 'progress', stage: 'loading', progress: 4 });
    const transcriber = await getTranscriber(id, tier);

    if (action === 'preload') {
      self.postMessage({
        id,
        type: 'done',
        tier: loadedTier || tier,
        text: '',
        chunks: [],
      });
      return;
    }

    if (!audio || audio.length === 0) {
      throw new Error('EMPTY_AUDIO');
    }

    self.postMessage({ id, type: 'progress', stage: 'transcribing', progress: 100 });

    const options: Record<string, unknown> = {
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      condition_on_prev_tokens: false,
    };
    if (language) {
      options.language = language;
    }

    const raw = await transcriber(audio, options);
    const result: AsrOutput = Array.isArray(raw) ? raw[0] || {} : raw || {};

    self.postMessage({
      id,
      type: 'done',
      tier: loadedTier || tier,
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

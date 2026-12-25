import { env, pipeline } from '@huggingface/transformers';

// Configure ONNX Runtime Web for maximum stability on Android WebView & mobile browsers
// (No SharedArrayBuffer/COOP required; always load & cache models in browser Cache API)
env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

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
let loadedModelId = '';

interface WorkerRequest {
  id: number;
  audio: Float32Array;
  language?: string;
}

async function getTranscriber(requestId: number): Promise<AsrPipeline> {
  if (cachedPipeline) return cachedPipeline;

  const fileProgress = new Map<string, { loaded: number; total: number }>();
  const onProgress = (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    if (info.file && typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0) {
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

  try {
    // Multilingual Whisper Base quantized (q8 encoder + q4 decoder: ~60MB, high Arabic & English accuracy)
    loadedModelId = 'onnx-community/whisper-base';
    const pipe = await pipeline('automatic-speech-recognition', loadedModelId, {
      dtype: {
        encoder_model: 'q8',
        decoder_model_merged: 'q4',
      },
      device: 'wasm',
      progress_callback: onProgress,
    });
    cachedPipeline = pipe as unknown as AsrPipeline;
    return cachedPipeline;
  } catch {
    // Lightweight fallback for low-RAM devices
    loadedModelId = 'onnx-community/whisper-tiny';
    const pipe = await pipeline('automatic-speech-recognition', loadedModelId, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: onProgress,
    });
    cachedPipeline = pipe as unknown as AsrPipeline;
    return cachedPipeline;
  }
}

self.addEventListener('message', async (ev: MessageEvent<WorkerRequest>) => {
  const { id, audio, language } = ev.data;
  try {
    self.postMessage({ id, type: 'progress', stage: 'loading', progress: 5 });
    const transcriber = await getTranscriber(id);

    self.postMessage({ id, type: 'progress', stage: 'transcribing', progress: 100 });

    const options: Record<string, unknown> = {
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    };
    if (language) {
      options.language = language;
    }

    const raw = await transcriber(audio, options);
    const result: AsrOutput = Array.isArray(raw) ? raw[0] || {} : raw || {};

    self.postMessage({
      id,
      type: 'done',
      model: loadedModelId,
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

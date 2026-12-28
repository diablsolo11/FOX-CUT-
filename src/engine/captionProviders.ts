import { containsArabicText } from './arabicFonts';
import {
  LocalTranscribeProgress,
  OfflineModelTier,
  enforceNonOverlappingSegments,
  transcribeAudioOnDevice,
} from './localTranscriber';
import {
  ExtractedVideoAudio,
  alignTranscriptToSpeechRegions,
} from './videoAudioExtractor';

export type CaptionProviderId =
  | 'gemini_byok'
  | 'custom_endpoint'
  | 'offline_whisper'
  | 'ai_cloud';

export type CaptionTargetLanguage =
  | 'none'
  | 'ar'
  | 'ar-DZ'
  | 'en'
  | 'fr'
  | 'es'
  | 'tr'
  | 'de'
  | 'it';

export interface TimedSubtitleItem {
  startTime: number;
  endTime: number;
  text: string;
}

export interface CaptionProviderConfig {
  provider: CaptionProviderId;
  /** User-supplied Gemini Flash API key stored locally on device (never bundled). */
  geminiApiKey: string;
  /** Whisper-compatible HTTP transcription endpoint or self-hosted server URL. */
  customServerUrl: string;
  /** Optional Bearer token for custom Whisper-compatible endpoints. */
  customApiKey?: string;
}

export interface CaptionGenerationRequest {
  extracted: ExtractedVideoAudio;
  sourceLanguage: string;
  targetLanguage: CaptionTargetLanguage;
  timelineOffsetStart: number;
  offlineTier: OfflineModelTier;
  onProgress?: (progress: LocalTranscribeProgress) => void;
}

export interface CaptionGenerationResult {
  segments: Array<{ text: string; start: number; duration: number }>;
  transcript: string;
  translated: boolean;
  providerUsed: CaptionProviderId;
  warningCode?: 'TRANSLATE_OFFLINE_FALLBACK';
}

const PROVIDER_STORAGE_KEY = 'foxcut_caption_provider_cfg_v2';
const LEGACY_PROVIDER_STORAGE_KEY = 'foxcut_caption_provider_cfg_v1';

const RTL_LANG_PREFIXES = ['ar', 'he', 'fa', 'ur'];

export function isRtlCaptionOutput(
  targetLanguage: CaptionTargetLanguage,
  sourceLanguage: string,
  sampleText?: string
): boolean {
  if (targetLanguage !== 'none') {
    return RTL_LANG_PREFIXES.some(
      (p) => targetLanguage === p || targetLanguage.startsWith(`${p}-`)
    );
  }
  if (sampleText && sampleText.trim()) {
    return containsArabicText(sampleText);
  }
  return RTL_LANG_PREFIXES.some(
    (p) => sourceLanguage === p || sourceLanguage.startsWith(`${p}-`)
  );
}

export function isStandaloneNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  const hasNativeBridge = Boolean(
    (window as unknown as { AndroidMediaSaver?: unknown }).AndroidMediaSaver ||
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );
  return (
    hasNativeBridge ||
    proto === 'capacitor:' ||
    proto === 'file:' ||
    (proto === 'https:' && host === 'localhost')
  );
}

export function hasSavedProviderCredential(config: CaptionProviderConfig): boolean {
  if (config.provider === 'gemini_byok') {
    return config.geminiApiKey.trim().length >= 16;
  }
  if (config.provider === 'custom_endpoint') {
    return Boolean(normalizeServerBaseUrl(config.customServerUrl));
  }
  return true;
}

export function loadCaptionProviderConfig(): CaptionProviderConfig {
  const defaultProvider: CaptionProviderId = 'gemini_byok';
  try {
    const raw =
      window.localStorage.getItem(PROVIDER_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_PROVIDER_STORAGE_KEY);
    if (!raw) {
      return {
        provider: defaultProvider,
        geminiApiKey: '',
        customServerUrl: '',
        customApiKey: '',
      };
    }
    const parsed = JSON.parse(raw) as Partial<CaptionProviderConfig>;
    let provider: CaptionProviderId = defaultProvider;
    if (
      parsed.provider === 'gemini_byok' ||
      parsed.provider === 'offline_whisper' ||
      parsed.provider === 'custom_endpoint' ||
      parsed.provider === 'ai_cloud'
    ) {
      provider = parsed.provider === 'ai_cloud' ? 'gemini_byok' : parsed.provider;
    }
    return {
      provider,
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey.trim() : '',
      customServerUrl:
        typeof parsed.customServerUrl === 'string' ? parsed.customServerUrl.trim() : '',
      customApiKey: typeof parsed.customApiKey === 'string' ? parsed.customApiKey.trim() : '',
    };
  } catch {
    return {
      provider: defaultProvider,
      geminiApiKey: '',
      customServerUrl: '',
      customApiKey: '',
    };
  }
}

export function saveCaptionProviderConfig(cfg: CaptionProviderConfig): void {
  try {
    window.localStorage.setItem(
      PROVIDER_STORAGE_KEY,
      JSON.stringify({
        provider: cfg.provider,
        geminiApiKey: cfg.geminiApiKey.trim(),
        customServerUrl: cfg.customServerUrl.trim(),
        customApiKey: (cfg.customApiKey || '').trim(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function normalizeServerBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function buildSourceLanguagePromptHint(language: string): string {
  switch (language) {
    case 'ar-DZ':
      return 'The speaker is speaking Algerian / Maghrebi Arabic (Darija / العربية الجزائرية), possibly mixed with Arabic or French words.';
    case 'ar-SA':
    case 'ar':
      return 'The speaker is speaking Modern Standard Arabic (العربية الفصحى).';
    case 'ar-EG':
      return 'The speaker is speaking Egyptian Arabic (العربية المصرية).';
    case 'fr-FR':
    case 'fr':
      return 'The speaker is speaking French.';
    case 'en-US':
    case 'en-GB':
    case 'en':
      return 'The speaker is speaking English.';
    case 'es-ES':
    case 'es':
      return 'The speaker is speaking Spanish.';
    case 'tr-TR':
    case 'tr':
      return 'The speaker is speaking Turkish.';
    default:
      return 'Auto-detect the spoken language(s) (Algerian Darija, Arabic, English, French, Spanish, Turkish, or mixed).';
  }
}

function buildTargetLanguageLabel(targetLanguage: CaptionTargetLanguage): string | null {
  switch (targetLanguage) {
    case 'ar':
      return 'natural Modern Standard Arabic (العربية)';
    case 'ar-DZ':
      return 'natural Algerian Arabic / Darija in Arabic script (الدارجة الجزائرية)';
    case 'en':
      return 'natural English';
    case 'fr':
      return 'natural French (Français)';
    case 'es':
      return 'natural Spanish (Español)';
    case 'tr':
      return 'natural Turkish (Türkçe)';
    case 'de':
      return 'natural German (Deutsch)';
    case 'it':
      return 'natural Italian (Italiano)';
    default:
      return null;
  }
}

function parseStrictSubtitleJson(
  rawText: string,
  timelineOffsetStart: number
): Array<{ text: string; start: number; duration: number }> {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new Error('INVALID_JSON_RESPONSE');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    const candidate = arrMatch?.[0] || objMatch?.[0] || '';
    if (!candidate) {
      throw new Error('INVALID_JSON_RESPONSE');
    }
    try {
      parsed = JSON.parse(candidate);
    } catch {
      throw new Error('INVALID_JSON_RESPONSE');
    }
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { segments?: unknown }).segments)
    ? ((parsed as { segments: unknown[] }).segments)
    : null;

  if (!rawList) {
    throw new Error('INVALID_JSON_RESPONSE');
  }

  return normalizeRawSegmentsToTimeline(
    rawList as Array<{
      start?: number;
      end?: number;
      startTime?: number;
      endTime?: number;
      text?: string;
    }>,
    timelineOffsetStart
  );
}

function normalizeRawSegmentsToTimeline(
  rawSegments: Array<{
    start?: number;
    end?: number;
    startTime?: number;
    endTime?: number;
    text?: string;
  }>,
  timelineOffsetStart: number
): Array<{ text: string; start: number; duration: number }> {
  const mapped: Array<{ text: string; start: number; duration: number }> = [];
  for (const seg of rawSegments) {
    if (!seg || typeof seg !== 'object') continue;
    const text = (seg.text || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const rawStart = Number(seg.startTime ?? seg.start ?? 0);
    const rawEnd = Number(seg.endTime ?? seg.end ?? rawStart + 1.5);
    const safeStart = Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0;
    const safeEnd =
      Number.isFinite(rawEnd) && rawEnd > safeStart + 0.15
        ? rawEnd
        : safeStart + Math.max(0.85, Math.min(3.5, text.split(' ').length * 0.42));
    mapped.push({
      text,
      start: Number((timelineOffsetStart + safeStart).toFixed(2)),
      duration: Number(Math.max(0.25, safeEnd - safeStart).toFixed(2)),
    });
  }
  return enforceNonOverlappingSegments(mapped, 0.18, 0.02);
}

function extractGeminiRestText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const obj = payload as {
    output_text?: unknown;
    steps?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.steps)) {
    const parts: string[] = [];
    for (const step of obj.steps) {
      for (const block of step?.content || []) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
    }
    if (parts.length > 0) return parts.join(' ').trim();
  }
  if (Array.isArray(obj.candidates)) {
    const parts = obj.candidates[0]?.content?.parts || [];
    const txt = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    if (txt) return txt;
  }
  return '';
}

function mapGeminiHttpError(status: number, bodyText: string): Error {
  if (status === 400 || status === 401 || status === 403) {
    if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED/i.test(bodyText)) {
      return new Error('INVALID_API_KEY');
    }
    return status === 403 ? new Error('INVALID_API_KEY') : new Error(`HTTP_${status}`);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(bodyText)) {
    return new Error('RATE_LIMIT');
  }
  return new Error(`HTTP_${status}`);
}

/**
 * Direct BYOK Gemini Flash REST call (runs on user's own stored API key with zero backend cost).
 * Uses `gemini-helium` via Interactions REST endpoint first, then falls back cleanly to
 * `gemini-2.5-flash` generateContent REST for standard Google AI Studio user API keys.
 */
async function callGeminiByokDirect(
  apiKey: string,
  req: CaptionGenerationRequest
): Promise<CaptionGenerationResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('MISSING_API_KEY');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('NO_INTERNET');
  }

  req.onProgress?.({ stage: 'transcribing', progress: 30 });

  const langHint = buildSourceLanguagePromptHint(req.sourceLanguage);
  const targetLabel = buildTargetLanguageLabel(req.targetLanguage);
  const isVideoInput = (req.extracted.mimeType || '').startsWith('video/');

  const translationRule = targetLabel
    ? `Translate each subtitle segment naturally and concisely into ${targetLabel}, keeping every segment short (2 to 6 words) and locked to exact startTime and endTime of when the original speech happened.`
    : 'Do NOT translate; transcribe faithfully in the original spoken language and script.';

  const prompt = [
    'Listen carefully to the entire audio track and return ONLY a strict JSON array of short, punchy CapCut-style subtitle segments (2 to 6 words each): [{"startTime":0.0,"endTime":2.2,"text":"..."}].',
    langHint,
    `Total audio duration is ${req.extracted.durationSec.toFixed(2)} seconds. Keep every startTime >= 0 and endTime <= ${Math.max(0.5, req.extracted.durationSec).toFixed(2)}.`,
    translationRule,
    'If there is no audible human speech at all, return []. Do NOT include markdown fences or explanations.',
  ].join(' ');

  // Attempt 1: Gemini Interactions REST API (`gemini-helium`)
  let rawText = '';
  try {
    const intResp = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        model: 'gemini-helium',
        input: [
          isVideoInput
            ? { type: 'video', data: req.extracted.audioBase64, mime_type: req.extracted.mimeType }
            : { type: 'audio', data: req.extracted.audioBase64, mime_type: req.extracted.mimeType },
          { type: 'text', text: prompt },
        ],
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                startTime: { type: 'number' },
                endTime: { type: 'number' },
                text: { type: 'string' },
              },
              required: ['startTime', 'endTime', 'text'],
            },
          },
        },
        store: false,
      }),
    });

    if (intResp.ok) {
      const jsonPayload = await intResp.json();
      rawText = extractGeminiRestText(jsonPayload);
    } else if (intResp.status === 401 || intResp.status === 403 || intResp.status === 429) {
      const errText = await intResp.text();
      throw mapGeminiHttpError(intResp.status, errText);
    } else {
      const errText = await intResp.text();
      if (/API_KEY_INVALID|API key not valid/i.test(errText)) {
        throw new Error('INVALID_API_KEY');
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'INVALID_API_KEY' || err.message === 'RATE_LIMIT')
    ) {
      throw err;
    }
    // Fall through to standard Google AI Studio generateContent REST endpoint
  }

  req.onProgress?.({ stage: 'transcribing', progress: 60 });

  // Attempt 2: Standard Google AI Studio Gemini 2.5 Flash REST endpoint for personal BYOK keys
  if (!rawText) {
    let genResp: Response;
    try {
      genResp = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cleanKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: req.extracted.mimeType || 'audio/wav',
                      data: req.extracted.audioBase64,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1,
            },
          }),
        }
      );
    } catch {
      throw new Error('NETWORK_ERROR');
    }

    if (!genResp.ok) {
      const errBody = await genResp.text();
      throw mapGeminiHttpError(genResp.status, errBody);
    }

    const genJson = await genResp.json();
    rawText = extractGeminiRestText(genJson);
  }

  req.onProgress?.({ stage: 'transcribing', progress: 92 });

  const segments = parseStrictSubtitleJson(rawText, req.timelineOffsetStart);
  return {
    segments,
    transcript: segments.map((s) => s.text).join(' '),
    translated: req.targetLanguage !== 'none',
    providerUsed: 'gemini_byok',
  };
}

async function callServerTranscribeFallback(
  baseUrl: string,
  req: CaptionGenerationRequest
): Promise<CaptionGenerationResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('NO_INTERNET');
  }
  const endpoint = baseUrl ? `${baseUrl}/api/transcribe-video` : '/api/transcribe-video';
  req.onProgress?.({ stage: 'transcribing', progress: 35 });

  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: req.extracted.audioBase64,
        mimeType: req.extracted.mimeType,
        language: req.sourceLanguage,
        targetLanguage: req.targetLanguage,
        durationSec: req.extracted.durationSec,
      }),
    });
  } catch {
    throw new Error(isStandaloneNativeShell() && !baseUrl ? 'MISSING_API_KEY' : 'NETWORK_ERROR');
  }

  if (!resp.ok) {
    if ((resp.status === 404 || resp.status === 500) && !baseUrl) {
      throw new Error('MISSING_API_KEY');
    }
    let serverErr = '';
    try {
      const errJson = (await resp.json()) as { error?: string };
      serverErr = errJson.error || '';
    } catch {
      // ignore non-json
    }
    throw new Error(serverErr || `HTTP_${resp.status}`);
  }

  const data = (await resp.json()) as {
    transcript?: string;
    segments?: Array<{ start?: number; end?: number; startTime?: number; endTime?: number; text?: string }>;
  };

  req.onProgress?.({ stage: 'transcribing', progress: 92 });

  let segments = Array.isArray(data.segments)
    ? normalizeRawSegmentsToTimeline(data.segments, req.timelineOffsetStart)
    : [];

  const transcript = (data.transcript || '').trim();
  if (segments.length === 0 && transcript) {
    segments = enforceNonOverlappingSegments(
      alignTranscriptToSpeechRegions(
        transcript,
        req.extracted.speechRegions,
        req.extracted.durationSec,
        req.timelineOffsetStart,
        4
      ),
      0.18,
      0.02
    );
  }

  return {
    segments,
    transcript: transcript || segments.map((s) => s.text).join(' '),
    translated: req.targetLanguage !== 'none',
    providerUsed: baseUrl ? 'custom_endpoint' : 'gemini_byok',
  };
}

export async function translateSegmentsWithProvider(
  segments: Array<{ text: string; start: number; duration: number }>,
  targetLanguage: CaptionTargetLanguage,
  config: CaptionProviderConfig
): Promise<Array<{ text: string; start: number; duration: number }>> {
  if (targetLanguage === 'none' || segments.length === 0) return segments;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('NO_INTERNET');
  }

  const targetLabel = buildTargetLanguageLabel(targetLanguage);
  if (!targetLabel) return segments;

  const compact = segments.map((s) => ({
    startTime: Number(s.start.toFixed(2)),
    endTime: Number((s.start + s.duration).toFixed(2)),
    text: s.text,
  }));

  // 1. Direct BYOK Gemini Flash translation (zero backend cost)
  const cleanKey = config.geminiApiKey.trim();
  if (cleanKey) {
    const prompt = [
      `Translate each video subtitle segment below naturally and concisely into ${targetLabel}.`,
      'Return ONLY a strict JSON array keeping the exact same count, startTime, and endTime values:',
      JSON.stringify(compact),
    ].join('\n\n');

    const resp = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
      }
    );

    if (!resp.ok) {
      throw mapGeminiHttpError(resp.status, await resp.text());
    }
    const raw = extractGeminiRestText(await resp.json());
    const translated = parseStrictSubtitleJson(raw, 0);
    return segments.map((orig, idx) => ({
      ...orig,
      text: translated[idx]?.text || orig.text,
    }));
  }

  // 2. Fallback to FoxCut / custom server /api/translate-captions
  const baseUrl = normalizeServerBaseUrl(config.customServerUrl);
  if (isStandaloneNativeShell() && !baseUrl) {
    throw new Error('MISSING_API_KEY');
  }
  const endpoint = baseUrl ? `${baseUrl}/api/translate-captions` : '/api/translate-captions';

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      segments: compact,
      targetLanguage,
    }),
  });

  if (!resp.ok) {
    throw new Error(resp.status === 500 || resp.status === 404 ? 'MISSING_API_KEY' : `HTTP_${resp.status}`);
  }

  const data = (await resp.json()) as {
    segments?: Array<{ startTime?: number; endTime?: number; text?: string }>;
  };
  if (!Array.isArray(data.segments) || data.segments.length === 0) {
    return segments;
  }

  return segments.map((orig, idx) => ({
    ...orig,
    text: (data.segments?.[idx]?.text || orig.text).trim(),
  }));
}

async function callCustomWhisperEndpoint(
  config: CaptionProviderConfig,
  req: CaptionGenerationRequest
): Promise<CaptionGenerationResult> {
  const endpoint = normalizeServerBaseUrl(config.customServerUrl);
  if (!endpoint) {
    throw new Error('MISSING_CUSTOM_ENDPOINT');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('NO_INTERNET');
  }

  // If the user provided a FoxCut server base URL (not ending in /transcriptions), route to /api/transcribe-video
  if (!/transcrib|whisper|asr/i.test(endpoint)) {
    return callServerTranscribeFallback(endpoint, req);
  }

  req.onProgress?.({ stage: 'transcribing', progress: 35 });

  const form = new FormData();
  const audioBlob = base64ToBlob(req.extracted.audioBase64, req.extracted.mimeType || 'audio/wav');
  const ext = req.extracted.mimeType.includes('wav') ? 'wav' : 'webm';
  form.append('file', audioBlob, `audio.${ext}`);
  form.append('model', 'whisper-1');
  form.append('response_format', 'verbose_json');
  if (req.sourceLanguage && req.sourceLanguage !== 'auto') {
    form.append('language', req.sourceLanguage.split('-')[0]);
  }
  if (req.targetLanguage && req.targetLanguage !== 'none') {
    form.append('target_language', req.targetLanguage);
  }

  const headers: Record<string, string> = {};
  if (config.customApiKey && config.customApiKey.trim()) {
    headers.Authorization = `Bearer ${config.customApiKey.trim()}`;
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: form,
  });

  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error('INVALID_API_KEY');
    }
    throw new Error(`HTTP_${resp.status}`);
  }

  let data: {
    text?: string;
    transcript?: string;
    segments?: Array<{ start?: number; end?: number; startTime?: number; endTime?: number; text?: string }>;
  };
  try {
    const raw = await resp.json();
    data = Array.isArray(raw) ? { segments: raw } : (raw as typeof data);
  } catch {
    throw new Error('INVALID_JSON_RESPONSE');
  }

  req.onProgress?.({ stage: 'transcribing', progress: 92 });

  let segments = Array.isArray(data.segments)
    ? normalizeRawSegmentsToTimeline(data.segments, req.timelineOffsetStart)
    : [];

  const transcript = (data.text || data.transcript || '').trim();
  if (segments.length === 0 && transcript) {
    segments = enforceNonOverlappingSegments(
      alignTranscriptToSpeechRegions(
        transcript,
        req.extracted.speechRegions,
        req.extracted.durationSec,
        req.timelineOffsetStart,
        4
      ),
      0.18,
      0.02
    );
  }

  return {
    segments,
    transcript: transcript || segments.map((s) => s.text).join(' '),
    translated: false,
    providerUsed: 'custom_endpoint',
  };
}

/**
 * Pluggable BYOK AI Auto-Captions & Translation dispatcher.
 * Supports:
 * 1. `gemini_byok` — Direct Gemini Flash REST using the user's own local API key (zero backend cost)
 * 2. `custom_endpoint` — OpenAI/Whisper-compatible HTTP endpoint + optional Bearer key
 * 3. `offline_whisper` — 100% On-device Whisper Web Worker (+ optional BYOK translation if online)
 */
export async function runCaptionProvider(
  config: CaptionProviderConfig,
  req: CaptionGenerationRequest
): Promise<CaptionGenerationResult> {
  if (config.provider === 'gemini_byok' || config.provider === 'ai_cloud') {
    if (config.geminiApiKey.trim()) {
      return callGeminiByokDirect(config.geminiApiKey, req);
    }
    if (!isStandaloneNativeShell()) {
      return callServerTranscribeFallback('', req);
    }
    throw new Error('MISSING_API_KEY');
  }

  if (config.provider === 'custom_endpoint') {
    return callCustomWhisperEndpoint(config, req);
  }

  // Offline On-Device Whisper provider
  if (!req.extracted.pcm16k || req.extracted.pcm16k.length === 0) {
    throw new Error('NO_AUDIO_TRACK');
  }

  req.onProgress?.({ stage: 'loading', progress: 6 });

  const localRes = await transcribeAudioOnDevice(
    req.extracted.pcm16k,
    req.extracted.durationSec,
    req.sourceLanguage,
    req.timelineOffsetStart,
    req.offlineTier,
    req.onProgress
  );

  let finalSegments: Array<{ text: string; start: number; duration: number }> = [];
  if (localRes.segments.length > 0) {
    finalSegments = enforceNonOverlappingSegments(localRes.segments, 0.18, 0.02);
  } else if (localRes.transcript && localRes.transcript.trim()) {
    finalSegments = enforceNonOverlappingSegments(
      alignTranscriptToSpeechRegions(
        localRes.transcript,
        req.extracted.speechRegions,
        req.extracted.durationSec,
        req.timelineOffsetStart,
        3
      ),
      0.18,
      0.02
    );
  }

  let translated = false;
  let warningCode: CaptionGenerationResult['warningCode'];

  if (finalSegments.length > 0 && req.targetLanguage !== 'none') {
    try {
      finalSegments = await translateSegmentsWithProvider(
        finalSegments,
        req.targetLanguage,
        config
      );
      translated = true;
    } catch {
      warningCode = 'TRANSLATE_OFFLINE_FALLBACK';
    }
  }

  return {
    segments: finalSegments,
    transcript: finalSegments.map((s) => s.text).join(' '),
    translated,
    providerUsed: 'offline_whisper',
    warningCode,
  };
}

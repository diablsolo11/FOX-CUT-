import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared Gemini client (multimodal audio/video + structured JSON timestamps)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated module-scope v1beta client for Gemini 3.5 Audio Transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_MEDIA_MIMES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/3gpp',
  'video/x-matroska',
]);

interface CaptionSegmentResult {
  start: number;
  end: number;
  startTime: number;
  endTime: number;
  text: string;
}

async function runWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /429|503|502|UNAVAILABLE|RESOURCE_EXHAUSTED|timeout/i.test(msg);
      if (!retryable || attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

function buildLanguageHint(language: string): string {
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
    case 'de-DE':
    case 'de':
      return 'The speaker is speaking German.';
    default:
      return 'Auto-detect the spoken language(s) (Algerian Darija, Arabic, English, French, Spanish, Turkish, or mixed).';
  }
}

function resolveTargetLanguageLabel(targetLanguage: string): string | null {
  switch (targetLanguage) {
    case 'ar':
      return 'natural Modern Standard Arabic (العربية)';
    case 'ar-DZ':
      return 'natural Algerian Arabic / Darija written in Arabic script (الدارجة الجزائرية)';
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

function sanitizeSegments(
  rawSegments: unknown,
  maxDurationSec: number
): CaptionSegmentResult[] {
  if (!Array.isArray(rawSegments)) return [];
  const cleaned: CaptionSegmentResult[] = [];
  for (const item of rawSegments) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as {
      start?: unknown;
      end?: unknown;
      startTime?: unknown;
      endTime?: unknown;
      text?: unknown;
    };
    const text = typeof obj.text === 'string' ? obj.text.replace(/\s+/g, ' ').trim() : '';
    if (!text) continue;
    const rawStart = Number(obj.startTime ?? obj.start);
    const rawEnd = Number(obj.endTime ?? obj.end);
    const start = Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0;
    let end = Number.isFinite(rawEnd) ? rawEnd : start + Math.max(1.2, text.split(' ').length * 0.45);
    if (maxDurationSec > 0) {
      end = Math.min(maxDurationSec, end);
    }
    if (end <= start + 0.15) {
      end = start + Math.max(0.8, Math.min(4.0, text.split(' ').length * 0.45));
    }
    const fixedStart = Number(start.toFixed(2));
    const fixedEnd = Number(end.toFixed(2));
    cleaned.push({
      start: fixedStart,
      end: fixedEnd,
      startTime: fixedStart,
      endTime: fixedEnd,
      text,
    });
  }
  cleaned.sort((a, b) => a.startTime - b.startTime);
  return cleaned;
}

function extractTextFromInteraction(interaction: {
  output_text?: string | null;
  steps?: ReadonlyArray<unknown> | null;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction.steps)) {
    const parts: string[] = [];
    for (const step of interaction.steps) {
      if (step && typeof step === 'object' && 'content' in step) {
        const content = (step as { content?: unknown }).content;
        if (Array.isArray(content)) {
          for (const block of content) {
            if (
              block &&
              typeof block === 'object' &&
              (block as { type?: unknown }).type === 'text' &&
              typeof (block as { text?: unknown }).text === 'string'
            ) {
              parts.push((block as { text: string }).text);
            }
          }
        }
      }
    }
    return parts.join(' ').trim();
  }
  return '';
}

function extractJsonObject(raw: string): string {
  const stripped = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  return match ? match[0] : stripped;
}

async function translatePlainText(text: string, targetLabel: string): Promise<string> {
  const trInteraction = await runWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: `Translate the following video transcript naturally and concisely into ${targetLabel}. Return ONLY the translated text with no notes or explanations:\n\n${text}`,
      generation_config: { thinking_level: 'low' },
      store: false,
    })
  );
  return extractTextFromInteraction(trInteraction).replace(/\s+/g, ' ').trim() || text;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '36mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/transcribe-video', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const {
        audioBase64,
        mimeType = 'audio/wav',
        language = 'auto',
        targetLanguage = 'none',
        durationSec = 0,
      } = req.body as {
        audioBase64?: unknown;
        mimeType?: unknown;
        language?: unknown;
        targetLanguage?: unknown;
        durationSec?: unknown;
      };

      if (typeof audioBase64 !== 'string' || audioBase64.length < 64) {
        return res.status(400).json({ error: 'Invalid or empty media payload.' });
      }
      if (audioBase64.length > 34 * 1024 * 1024) {
        return res.status(413).json({ error: 'Media clip is too large for single-pass transcription.' });
      }

      // Strip codec suffixes such as "audio/webm;codecs=opus" before validation
      const baseMime =
        typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : 'audio/wav';
      const normalizedMime = ALLOWED_MEDIA_MIMES.has(baseMime) ? baseMime : 'audio/wav';
      const isVideoInput = normalizedMime.startsWith('video/');
      const safeLang = typeof language === 'string' ? language : 'auto';
      const safeTargetLang = typeof targetLanguage === 'string' ? targetLanguage : 'none';
      const targetLabel = resolveTargetLanguageLabel(safeTargetLang);
      const safeDuration =
        typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
          ? durationSec
          : 0;
      const langHint = buildLanguageHint(safeLang);

      let transcript = '';
      let segments: CaptionSegmentResult[] = [];

      // Tier 1: Gemini Helium multimodal transcription (+ optional translation) with strict JSON timestamps
      try {
        const translationInstruction = targetLabel
          ? `Translate every subtitle segment naturally and concisely into ${targetLabel}, keeping each segment short (2 to 6 words) and locked to the exact startTime and endTime of when the original phrase was spoken.`
          : 'Do NOT translate; transcribe every word faithfully in the exact original spoken language and script.';

        const prompt = [
          'Listen VERY carefully to the entire audio track and convert EVERY spoken word, voiceover, dialogue, or vocal phrase into short, readable, CapCut-style video subtitle segments (2 to 6 words per segment).',
          langHint,
          'Even if the voice is quiet, fast, emotional, or has background music or room noise, capture all audible human speech with accurate startTime and endTime timestamps in seconds.',
          translationInstruction,
          'Return strict JSON matching the schema.',
        ].join(' ');

        const heliumInteraction = await runWithRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            input: [
              isVideoInput
                ? { type: 'video', data: audioBase64, mime_type: normalizedMime }
                : { type: 'audio', data: audioBase64, mime_type: normalizedMime },
              { type: 'text', text: prompt },
            ],
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  transcript: {
                    type: 'string',
                    description: 'Full subtitle transcript in the requested output language.',
                  },
                  segments: {
                    type: 'array',
                    description: 'Chronological timed subtitle segments.',
                    items: {
                      type: 'object',
                      properties: {
                        startTime: { type: 'number', description: 'Segment start time in seconds.' },
                        endTime: { type: 'number', description: 'Segment end time in seconds.' },
                        text: { type: 'string', description: 'Short readable subtitle phrase.' },
                      },
                      required: ['startTime', 'endTime', 'text'],
                    },
                  },
                },
                required: ['transcript', 'segments'],
              },
            },
            store: false,
          })
        );

        const rawJson = extractJsonObject(extractTextFromInteraction(heliumInteraction));
        if (rawJson) {
          const parsed = JSON.parse(rawJson) as {
            transcript?: unknown;
            segments?: unknown;
          };
          segments = sanitizeSegments(parsed.segments, safeDuration);
          transcript =
            typeof parsed.transcript === 'string'
              ? parsed.transcript.replace(/\s+/g, ' ').trim()
              : segments.map((s) => s.text).join(' ');
          if (!transcript && segments.length > 0) {
            transcript = segments.map((s) => s.text).join(' ');
          }
        }
      } catch (stage1Err) {
        console.warn('[/api/transcribe-video] Tier 1 fallback triggered:', stage1Err);
      }

      // Tier 2: Dedicated Gemini 3.5 Transcribe ASR fallback for audio inputs
      if (!transcript && segments.length === 0 && !isVideoInput) {
        try {
          const asrInteraction = await runWithRetry(() =>
            audioAi.interactions.create({
              model: 'gemini-3.5-transcribe',
              input: [
                {
                  type: 'audio',
                  data: audioBase64,
                  mime_type: normalizedMime,
                },
                {
                  type: 'text',
                  text: `Transcribe every spoken word in this audio accurately. ${langHint}`,
                },
              ],
              store: false,
            })
          );

          transcript = extractTextFromInteraction(asrInteraction)
            .replace(/\s+/g, ' ')
            .trim();
          if (transcript && targetLabel) {
            transcript = await translatePlainText(transcript, targetLabel);
          }
        } catch (stage2Err) {
          console.warn('[/api/transcribe-video] Tier 2 fallback triggered:', stage2Err);
        }
      }

      // Tier 3: Plain-text Gemini Helium fallback for raw videos or very noisy/quiet speech
      if (!transcript && segments.length === 0) {
        try {
          const plainPrompt = targetLabel
            ? `Listen to this recording and write ONLY the spoken dialogue translated into ${targetLabel}, with no explanations or notes. ${langHint}`
            : `Write down ONLY the exact spoken words heard in this recording, with no explanations or notes. ${langHint}`;
          const plainInteraction = await runWithRetry(() =>
            ai.interactions.create({
              model: 'gemini-helium',
              input: [
                isVideoInput
                  ? { type: 'video', data: audioBase64, mime_type: normalizedMime }
                  : { type: 'audio', data: audioBase64, mime_type: normalizedMime },
                { type: 'text', text: plainPrompt },
              ],
              generation_config: { thinking_level: 'low' },
              store: false,
            })
          );
          transcript = extractTextFromInteraction(plainInteraction)
            .replace(/\s+/g, ' ')
            .trim();
        } catch (stage3Err) {
          console.warn('[/api/transcribe-video] Tier 3 failed:', stage3Err);
        }
      }

      return res.json({
        transcript,
        segments,
        targetLanguage: safeTargetLang,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Transcription failed';
      console.error('[/api/transcribe-video] Error:', err);
      const status = /API_KEY|PERMISSION_DENIED/i.test(message)
        ? 403
        : /RESOURCE_EXHAUSTED|429/i.test(message)
        ? 429
        : 500;
      return res.status(status).json({ error: message });
    }
  });

  // Translate existing timed subtitle segments (e.g., from offline Whisper or manual edits) while preserving exact timestamps
  app.post('/api/translate-captions', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const { segments: inputSegments, targetLanguage = 'en' } = req.body as {
        segments?: unknown;
        targetLanguage?: unknown;
      };

      const safeTargetLang = typeof targetLanguage === 'string' ? targetLanguage : 'en';
      const targetLabel = resolveTargetLanguageLabel(safeTargetLang);
      if (!targetLabel) {
        return res.status(400).json({ error: 'Unsupported target language.' });
      }

      const cleanInputs = sanitizeSegments(inputSegments, 0);
      if (cleanInputs.length === 0) {
        return res.status(400).json({ error: 'No caption segments provided.' });
      }

      const compactInput = cleanInputs.map((s) => ({
        startTime: s.startTime,
        endTime: s.endTime,
        text: s.text,
      }));

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          input: [
            `Translate each video subtitle segment below into concise, natural ${targetLabel}.`,
            'Keep the exact same number of segments and keep every startTime and endTime unchanged.',
            `Input JSON:\n${JSON.stringify(compactInput)}`,
          ].join('\n\n'),
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                segments: {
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
              required: ['segments'],
            },
          },
          store: false,
        })
      );

      const rawJson = extractJsonObject(extractTextFromInteraction(interaction));
      const parsed = rawJson ? (JSON.parse(rawJson) as { segments?: unknown }) : {};
      const translated = sanitizeSegments(parsed.segments, 0);

      // Lock original timestamps if model drifted slightly on numbers
      const aligned = cleanInputs.map((orig, idx) => ({
        start: orig.start,
        end: orig.end,
        startTime: orig.startTime,
        endTime: orig.endTime,
        text: translated[idx]?.text || orig.text,
      }));

      return res.json({ segments: aligned, targetLanguage: safeTargetLang });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Caption translation failed';
      console.error('[/api/translate-captions] Error:', err);
      const status = /API_KEY|PERMISSION_DENIED/i.test(message)
        ? 403
        : /RESOURCE_EXHAUSTED|429/i.test(message)
        ? 429
        : 500;
      return res.status(status).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FoxCut server listening on http://0.0.0.0:${PORT}`);
  });
}

void createApp();

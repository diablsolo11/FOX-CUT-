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
      return 'The speaker is speaking Algerian Arabic (Darija / العربية الجزائرية), possibly mixed with Arabic or French words. Write faithfully in natural Arabic script.';
    case 'ar-SA':
      return 'The speaker is speaking Arabic (العربية الفصحى). Write faithfully in Arabic script.';
    case 'ar-EG':
      return 'The speaker is speaking Egyptian Arabic (العربية المصرية). Write faithfully in Arabic script.';
    case 'fr-FR':
      return 'The speaker is speaking French. Write faithfully in French.';
    case 'en-US':
    case 'en-GB':
      return 'The speaker is speaking English. Write faithfully in English.';
    default:
      return 'Auto-detect the spoken language(s) (Algerian Darija, Arabic, English, French, or mixed) and transcribe every word in the exact original language spoken.';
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
    const obj = item as { start?: unknown; end?: unknown; text?: unknown };
    const text = typeof obj.text === 'string' ? obj.text.replace(/\s+/g, ' ').trim() : '';
    if (!text) continue;
    const rawStart = Number(obj.start);
    const rawEnd = Number(obj.end);
    const start = Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0;
    let end = Number.isFinite(rawEnd) ? rawEnd : start + Math.max(1.2, text.split(' ').length * 0.45);
    if (maxDurationSec > 0) {
      end = Math.min(maxDurationSec, end);
    }
    if (end <= start + 0.15) {
      end = start + Math.max(0.8, Math.min(4.0, text.split(' ').length * 0.45));
    }
    cleaned.push({
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text,
    });
  }
  cleaned.sort((a, b) => a.start - b.start);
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
        durationSec = 0,
      } = req.body as {
        audioBase64?: unknown;
        mimeType?: unknown;
        language?: unknown;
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
      const safeDuration =
        typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
          ? durationSec
          : 0;
      const langHint = buildLanguageHint(safeLang);

      let transcript = '';
      let segments: CaptionSegmentResult[] = [];

      // Tier 1: Gemini Helium multimodal transcription with exact JSON subtitle timestamps
      try {
        const prompt = [
          'Listen VERY carefully to the entire audio track and transcribe EVERY spoken word, voiceover, dialogue, or vocal phrase into short dynamic video subtitle segments (2 to 5 words per segment).',
          langHint,
          'Even if the voice is quiet, fast, emotional, or has background music or room noise, transcribe all audible human speech accurately with exact start and end timestamps in seconds.',
          'Do NOT translate unless spoken in that language. Return JSON matching the schema.',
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
                    description: 'Full verbatim spoken transcript.',
                  },
                  segments: {
                    type: 'array',
                    description: 'Chronological timed subtitle segments.',
                    items: {
                      type: 'object',
                      properties: {
                        start: { type: 'number', description: 'Start time in seconds.' },
                        end: { type: 'number', description: 'End time in seconds.' },
                        text: { type: 'string', description: 'Short spoken subtitle phrase.' },
                      },
                      required: ['start', 'end', 'text'],
                    },
                  },
                },
                required: ['transcript', 'segments'],
              },
            },
            store: false,
          })
        );

        let rawJson = extractTextFromInteraction(heliumInteraction)
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          rawJson = jsonMatch[0];
        }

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
        } catch (stage2Err) {
          console.warn('[/api/transcribe-video] Tier 2 fallback triggered:', stage2Err);
        }
      }

      // Tier 3: Plain-text Gemini Helium fallback (no JSON constraint) for raw videos or very noisy/quiet speech
      if (!transcript && segments.length === 0) {
        try {
          const plainInteraction = await runWithRetry(() =>
            ai.interactions.create({
              model: 'gemini-helium',
              input: [
                isVideoInput
                  ? { type: 'video', data: audioBase64, mime_type: normalizedMime }
                  : { type: 'audio', data: audioBase64, mime_type: normalizedMime },
                {
                  type: 'text',
                  text: `Write down ONLY the exact spoken words heard in this recording, with no explanations or notes. ${langHint}`,
                },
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

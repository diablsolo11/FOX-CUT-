import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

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

const ALLOWED_AUDIO_MIMES = new Set([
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
]);

interface ParsedSegment {
  start: number;
  end: number;
  text: string;
}

function parseTimestampToSeconds(raw: string): number {
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseTimestampedTranscript(rawText: string, maxDurationSec: number): ParsedSegment[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const segments: ParsedSegment[] = [];
  const lineRegex =
    /^\[?\s*(\d{1,2}:\d{2}(?:\.\d+)?)\s*(?:[-–—>]+|to)\s*(\d{1,2}:\d{2}(?:\.\d+)?)\s*\]?[:\s-]*(.+)$/i;

  for (const line of lines) {
    const match = line.match(lineRegex);
    if (!match) continue;
    const start = Math.max(0, parseTimestampToSeconds(match[1]));
    let end = parseTimestampToSeconds(match[2]);
    const text = match[3].trim();
    if (!text) continue;
    if (maxDurationSec > 0) {
      end = Math.min(maxDurationSec, end);
    }
    if (end <= start + 0.15) {
      end = start + Math.max(1.2, Math.min(4.0, text.split(/\s+/).length * 0.45));
    }
    segments.push({
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text,
    });
  }
  return segments;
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
      return 'The speech is in Algerian Arabic (Darija / العربية الجزائرية) possibly mixed with Arabic or French words. Transcribe faithfully in natural Arabic script.';
    case 'ar-SA':
      return 'The speech is in Arabic (العربية الفصحى). Transcribe accurately in Arabic script.';
    case 'ar-EG':
      return 'The speech is in Egyptian Arabic (العربية المصرية). Transcribe accurately in Arabic script.';
    case 'fr-FR':
      return 'The speech is in French. Transcribe accurately in French.';
    case 'en-US':
    case 'en-GB':
      return 'The speech is in English. Transcribe accurately in English.';
    default:
      return 'Auto-detect the spoken language(s) (Arabic, Algerian Darija, English, French, etc.) and transcribe faithfully in the original spoken language.';
  }
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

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
        return res.status(400).json({ error: 'Invalid or empty audio payload.' });
      }
      if (audioBase64.length > 22 * 1024 * 1024) {
        return res.status(413).json({ error: 'Audio clip is too long for single-pass transcription.' });
      }

      const normalizedMime =
        typeof mimeType === 'string' && ALLOWED_AUDIO_MIMES.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase()
          : 'audio/wav';
      const safeLang = typeof language === 'string' ? language : 'auto';
      const safeDuration =
        typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
          ? durationSec
          : 0;

      const langHint = buildLanguageHint(safeLang);
      const prompt = [
        'Transcribe all spoken words from this video audio accurately for video subtitles.',
        langHint,
        'Format each short spoken phrase (3 to 7 words) on its own line with exact timestamps like:',
        '[00:00.0 - 00:02.4] First phrase here',
        '[00:02.5 - 00:05.1] Next phrase here',
        'Do not add commentary, headers, markdown fences, or translations. If there is no speech, return an empty string.',
      ].join('\n');

      const interaction = await runWithRetry(() =>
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
              text: prompt,
            },
          ],
          store: false,
        })
      );

      const rawOutput = (interaction.output_text ?? '').trim();
      const cleanedRaw = rawOutput
        .replace(/^```[\w-]*\n?/g, '')
        .replace(/\n?```$/g, '')
        .trim();

      const segments = parseTimestampedTranscript(cleanedRaw, safeDuration);
      const plainTranscript =
        segments.length > 0
          ? segments.map((s) => s.text).join(' ')
          : cleanedRaw
              .replace(/\[?\d{1,2}:\d{2}(?:\.\d+)?(?:\s*[-–—>]+\s*\d{1,2}:\d{2}(?:\.\d+)?)?\]?[:\s-]*/g, '')
              .replace(/\s+/g, ' ')
              .trim();

      return res.json({
        transcript: plainTranscript,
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

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Languages, Mic, MicOff, Plus, Trash2 } from 'lucide-react';
import { requestMicrophonePermission } from '../engine/nativeBridge';
import { t } from '../i18n/translations';
import { Language } from '../types/editor';

export type CaptionStyleId = 'reels' | 'cinema' | 'redfox';

export interface CaptionSegment {
  text: string;
  duration: number;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface AutoCaptionsPanelProps {
  lang: Language;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  compact?: boolean;
}

const SPEECH_LANGS = [
  { code: 'ar-DZ', label: 'العربية (الجزائر)' },
  { code: 'ar-SA', label: 'العربية (الفصحى)' },
  { code: 'ar-EG', label: 'العربية (مصر)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
];

function splitTranscriptIntoCaptions(rawText: string): CaptionSegment[] {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  // Split by punctuation or newlines first, then chunk long phrases into ~5 words per caption
  const sentences = cleaned
    .split(/(?<=[.!?؟،\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: CaptionSegment[] = [];
  for (const sentence of sentences) {
    const words = sentence.split(' ').filter(Boolean);
    const maxWords = 5;
    for (let i = 0; i < words.length; i += maxWords) {
      const chunk = words.slice(i, i + maxWords).join(' ');
      const wordCount = Math.min(maxWords, words.length - i);
      const duration = Number(Math.max(1.4, Math.min(4.2, wordCount * 0.55 + 0.6)).toFixed(2));
      segments.push({ text: chunk, duration });
    }
  }
  return segments;
}

export function AutoCaptionsPanel({ lang, onAddCaptions, compact = false }: AutoCaptionsPanelProps) {
  const [speechLang, setSpeechLang] = useState(lang === 'ar' ? 'ar-DZ' : 'en-US');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleId>('reels');
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldRestartRef = useRef(false);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? (window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }).SpeechRecognition ||
        (window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }).webkitSpeechRecognition
      : undefined;

  useEffect(() => {
    return () => {
      shouldRestartRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const stopListening = () => {
    shouldRestartRef.current = false;
    setIsListening(false);
    setInterimText('');
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
  };

  const startListening = async () => {
    if (!SpeechRecognitionCtor) {
      setStatusMsg(t(lang, 'captionsNoSpeechSupport'));
      return;
    }

    setStatusMsg('');
    await requestMicrophonePermission();

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = speechLang;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || '';
        if (res.isFinal) {
          finalChunk += text + ' ';
        } else {
          interimChunk += text;
        }
      }
      if (finalChunk.trim()) {
        setTranscript((prev) => (prev ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()));
      }
      setInterimText(interimChunk);
    };

    recognition.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        shouldRestartRef.current = false;
        setIsListening(false);
        setStatusMsg(t(lang, 'captionsNoSpeechSupport'));
      }
    };

    recognition.onend = () => {
      if (shouldRestartRef.current) {
        try {
          recognition.start();
        } catch {
          setIsListening(false);
        }
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;
    shouldRestartRef.current = true;
    setIsListening(true);
    try {
      recognition.start();
    } catch {
      shouldRestartRef.current = false;
      setIsListening(false);
    }
  };

  const handleApplyToTimeline = () => {
    const combined = `${transcript} ${interimText}`.trim();
    const segments = splitTranscriptIntoCaptions(combined);
    if (segments.length === 0) return;
    stopListening();
    onAddCaptions(segments, captionStyle);
    setStatusMsg(t(lang, 'captionsAddedSuccess'));
  };

  const previewCount = splitTranscriptIntoCaptions(`${transcript} ${interimText}`.trim()).length;

  return (
    <div className="space-y-3">
      {!compact && (
        <div>
          <h3 className="text-xs font-semibold text-neutral-200">{t(lang, 'captionsTitle')}</h3>
          <p className="text-[11px] text-neutral-400 mt-1 leading-relaxed">
            {t(lang, 'captionsDesc')}
          </p>
        </div>
      )}

      {/* Language selector (Arabic dialects + English) */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-neutral-300 flex items-center gap-1.5">
          <Languages className="w-3.5 h-3.5 text-[#f24957]" />
          <span>{t(lang, 'captionsLangLabel')}</span>
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {SPEECH_LANGS.map((item) => (
            <button
              key={item.code}
              type="button"
              disabled={isListening}
              onClick={() => setSpeechLang(item.code)}
              className={`min-h-[38px] px-2.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                speechLang === item.code
                  ? 'bg-[#d92b3a]/18 border-[#f24957] text-[#f24957] font-semibold'
                  : 'bg-[#181b23] border-white/10 text-neutral-300 hover:border-white/25'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Speech-to-Text Mic Button */}
      <button
        type="button"
        onClick={() => (isListening ? stopListening() : void startListening())}
        className={`w-full min-h-[48px] px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] ${
          isListening
            ? 'bg-rose-600 text-white animate-pulse shadow-lg shadow-rose-600/25'
            : 'bg-[#d92b3a] hover:bg-[#ec3a49] text-white'
        }`}
      >
        {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        <span>{isListening ? t(lang, 'captionsStopMic') : t(lang, 'captionsStartMic')}</span>
      </button>

      {isListening && (
        <div className="text-[11px] text-[#f24957] font-medium text-center">
          {t(lang, 'captionsListening')}
        </div>
      )}

      {/* Editable Transcript Area */}
      <div className="space-y-1.5">
        <div className="relative">
          <textarea
            rows={compact ? 3 : 4}
            dir={speechLang.startsWith('ar') ? 'rtl' : 'ltr'}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder={t(lang, 'captionsPlaceholder')}
            className="w-full rounded-2xl bg-[#0e1015] border border-white/12 focus:border-[#f24957] focus:outline-none p-3 text-xs text-white leading-relaxed resize-none"
          />
          {transcript && (
            <button
              type="button"
              onClick={() => {
                setTranscript('');
                setInterimText('');
                setStatusMsg('');
              }}
              title={t(lang, 'captionsClear')}
              className="absolute bottom-2.5 end-2.5 w-7 h-7 rounded-lg bg-white/10 hover:bg-rose-500/25 text-neutral-300 hover:text-rose-300 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {interimText && (
          <div className="px-3 py-1.5 rounded-xl bg-white/[0.04] text-xs text-neutral-300 italic">
            {interimText}
          </div>
        )}
      </div>

      {/* Caption Visual Style Picker */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-neutral-300 block">
          {t(lang, 'captionsStyleLabel')}
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['reels', t(lang, 'captionsStyleReels')],
              ['cinema', t(lang, 'captionsStyleCinema')],
              ['redfox', t(lang, 'captionsStyleRedFox')],
            ] as [CaptionStyleId, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCaptionStyle(id)}
              className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-medium cursor-pointer ${
                captionStyle === id
                  ? 'bg-[#f24957]/16 border-[#f24957] text-[#f24957] font-semibold'
                  : 'bg-[#181b23] border-white/10 text-neutral-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Generate & Insert Timed Captions */}
      <button
        type="button"
        disabled={previewCount === 0}
        onClick={handleApplyToTimeline}
        className="w-full min-h-[46px] px-4 rounded-2xl bg-white text-[#100e13] hover:bg-neutral-100 disabled:opacity-40 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
      >
        <Plus className="w-4 h-4 text-[#d92b3a]" />
        <span>
          {t(lang, 'captionsAddToTimeline')}
          {previewCount > 0 ? ` (${previewCount})` : ''}
        </span>
      </button>

      {statusMsg && (
        <div className="flex items-center gap-2 text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
    </div>
  );
}

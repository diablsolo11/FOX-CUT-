import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Music,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatShortTime } from '../engine/mediaUtils';
import { requestMicrophonePermission, requestPhoneMediaPermissions } from '../engine/nativeBridge';
import {
  alignTranscriptToSpeechRegions,
  extractAudioFromFile,
  extractAudioFromMediaUrl,
} from '../engine/videoAudioExtractor';
import { t } from '../i18n/translations';
import { Language, TimelineClip } from '../types/editor';

export type CaptionStyleId = 'reels' | 'cinema' | 'redfox';

export interface CaptionSegment {
  text: string;
  duration: number;
  start?: number;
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
  clips?: TimelineClip[];
  selectedClip?: TimelineClip | null;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  compact?: boolean;
}

const SPEECH_LANGS = [
  { code: 'auto', labelAr: 'تلقائي (الكل)', labelEn: 'Auto Detect' },
  { code: 'ar-DZ', labelAr: 'العربية (الجزائر)', labelEn: 'Arabic (DZ)' },
  { code: 'ar-SA', labelAr: 'العربية (الفصحى)', labelEn: 'Arabic (MSA)' },
  { code: 'ar-EG', labelAr: 'العربية (مصر)', labelEn: 'Arabic (EG)' },
  { code: 'en-US', labelAr: 'English (US)', labelEn: 'English (US)' },
  { code: 'fr-FR', labelAr: 'Français', labelEn: 'Français' },
];

function splitTranscriptIntoCaptions(rawText: string): CaptionSegment[] {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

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

export function AutoCaptionsPanel({
  lang,
  clips = [],
  selectedClip = null,
  onAddCaptions,
  compact = false,
}: AutoCaptionsPanelProps) {
  const [mode, setMode] = useState<'video' | 'mic'>('video');
  const [speechLang, setSpeechLang] = useState<string>('auto');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleId>('reels');

  // Video-to-Text state
  const transcribableClips = useMemo(
    () =>
      clips.filter(
        (c) =>
          (c.kind === 'video' || (c.kind === 'audio' && !c.synthPresetId)) &&
          Boolean(c.src && !c.src.startsWith('synth:'))
      ),
    [clips]
  );

  const [targetClipId, setTargetClipId] = useState<string>('');
  const [videoPhase, setVideoPhase] = useState<'idle' | 'extracting' | 'transcribing'>('idle');
  const [videoSegments, setVideoSegments] = useState<CaptionSegment[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const directFileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync default selected video/audio clip automatically
  useEffect(() => {
    if (
      selectedClip &&
      transcribableClips.some((c) => c.id === selectedClip.id)
    ) {
      setTargetClipId(selectedClip.id);
      return;
    }
    if (!transcribableClips.some((c) => c.id === targetClipId)) {
      const firstVideo = transcribableClips.find((c) => c.kind === 'video');
      setTargetClipId(firstVideo?.id || transcribableClips[0]?.id || '');
    }
  }, [selectedClip, transcribableClips, targetClipId]);

  // Live Microphone Speech-to-Text state
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isListening, setIsListening] = useState(false);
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
      setErrorMsg(t(lang, 'captionsNoSpeechSupport'));
      return;
    }

    setErrorMsg('');
    setStatusMsg('');
    await requestMicrophonePermission();

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = speechLang === 'auto' ? (lang === 'ar' ? 'ar-DZ' : 'en-US') : speechLang;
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
        setErrorMsg(t(lang, 'captionsNoSpeechSupport'));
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

  const runServerTranscription = async (
    audioBase64: string,
    mimeType: string,
    durationSec: number,
    speechRegions: { start: number; end: number }[],
    timelineOffsetStart: number
  ) => {
    setVideoPhase('transcribing');
    const resp = await fetch('/api/transcribe-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        mimeType,
        language: speechLang,
        durationSec,
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      transcript?: string;
      segments?: { start: number; end: number; text: string }[];
      error?: string;
    };

    if (!resp.ok) {
      throw new Error(data.error || 'TRANSCRIBE_API_ERROR');
    }

    let finalSegments: CaptionSegment[] = [];
    if (Array.isArray(data.segments) && data.segments.length > 0) {
      finalSegments = data.segments
        .filter((s) => s.text && s.text.trim())
        .map((s) => ({
          text: s.text.trim(),
          start: Number((timelineOffsetStart + Math.max(0, s.start)).toFixed(2)),
          duration: Number(Math.max(0.6, Math.min(6, s.end - s.start)).toFixed(2)),
        }));
    } else if (data.transcript && data.transcript.trim()) {
      finalSegments = alignTranscriptToSpeechRegions(
        data.transcript,
        speechRegions,
        durationSec,
        timelineOffsetStart,
        5
      );
    }

    if (finalSegments.length === 0) {
      setErrorMsg(t(lang, 'captionsNoSpeechFound'));
      setVideoSegments([]);
      return;
    }

    setVideoSegments(finalSegments);
    setTranscript(finalSegments.map((s) => s.text).join(' '));
  };

  const handleTranscribeTimelineClip = async () => {
    const clip = transcribableClips.find((c) => c.id === targetClipId);
    if (!clip || !clip.src) return;

    setErrorMsg('');
    setStatusMsg('');
    setVideoPhase('extracting');

    try {
      const extracted = await extractAudioFromMediaUrl(clip.src, {
        trimStart: clip.trimStart,
        duration: clip.duration,
        speed: clip.speed,
      });

      await runServerTranscription(
        extracted.audioBase64,
        extracted.mimeType,
        extracted.durationSec,
        extracted.speechRegions,
        clip.start
      );
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'NO_AUDIO_TRACK') {
        setErrorMsg(t(lang, 'captionsNoAudioTrack'));
      } else if (code === 'SILENT_AUDIO') {
        setErrorMsg(t(lang, 'captionsSilentAudio'));
      } else {
        setErrorMsg(t(lang, 'captionsTranscribeError'));
      }
    } finally {
      setVideoPhase('idle');
    }
  };

  const handleTranscribeDirectFile = async (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setVideoPhase('extracting');

    try {
      const extracted = await extractAudioFromFile(file);
      await runServerTranscription(
        extracted.audioBase64,
        extracted.mimeType,
        extracted.durationSec,
        extracted.speechRegions,
        0
      );
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'NO_AUDIO_TRACK') {
        setErrorMsg(t(lang, 'captionsNoAudioTrack'));
      } else if (code === 'SILENT_AUDIO') {
        setErrorMsg(t(lang, 'captionsSilentAudio'));
      } else {
        setErrorMsg(t(lang, 'captionsTranscribeError'));
      }
    } finally {
      setVideoPhase('idle');
    }
  };

  const handleUpdateVideoSegmentText = (idx: number, text: string) => {
    setVideoSegments((prev) => prev.map((seg, i) => (i === idx ? { ...seg, text } : seg)));
  };

  const handleRemoveVideoSegment = (idx: number) => {
    setVideoSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleApplyVideoCaptions = () => {
    const valid = videoSegments.filter((s) => s.text.trim().length > 0);
    if (valid.length === 0) return;
    onAddCaptions(valid, captionStyle);
    setStatusMsg(t(lang, 'captionsAddedSuccess'));
  };

  const handleApplyMicCaptions = () => {
    const combined = `${transcript} ${interimText}`.trim();
    const segments = splitTranscriptIntoCaptions(combined);
    if (segments.length === 0) return;
    stopListening();
    onAddCaptions(segments, captionStyle);
    setStatusMsg(t(lang, 'captionsAddedSuccess'));
  };

  const micPreviewCount = splitTranscriptIntoCaptions(`${transcript} ${interimText}`.trim()).length;
  const videoValidCount = videoSegments.filter((s) => s.text.trim().length > 0).length;
  const isBusy = videoPhase !== 'idle';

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

      {/* Mode Switch: Transcribe From Video vs Live Microphone */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e1015] border border-white/[0.07]">
        <button
          type="button"
          onClick={() => {
            stopListening();
            setMode('video');
            setErrorMsg('');
          }}
          className={`min-h-[38px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            mode === 'video'
              ? 'bg-[#d92b3a] text-white shadow'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>{t(lang, 'captionsModeVideo')}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('mic');
            setErrorMsg('');
          }}
          className={`min-h-[38px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            mode === 'mic'
              ? 'bg-[#d92b3a] text-white shadow'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          <span>{t(lang, 'captionsModeMic')}</span>
        </button>
      </div>

      {/* Language selector (Auto + Arabic dialects + English + French) */}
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
              disabled={isListening || isBusy}
              onClick={() => setSpeechLang(item.code)}
              className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60 truncate ${
                speechLang === item.code
                  ? 'bg-[#d92b3a]/18 border-[#f24957] text-[#f24957] font-semibold'
                  : 'bg-[#181b23] border-white/10 text-neutral-300 hover:border-white/25'
              }`}
            >
              {lang === 'ar' ? item.labelAr : item.labelEn}
            </button>
          ))}
        </div>
      </div>

      {mode === 'video' ? (
        <div className="space-y-2.5">
          {/* Timeline Video/Audio Clip Selector */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-neutral-300 block">
              {t(lang, 'captionsSelectClip')}
            </span>

            {transcribableClips.length > 0 ? (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-0.5">
                {transcribableClips.map((clip) => {
                  const isTarget = clip.id === targetClipId;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setTargetClipId(clip.id)}
                      className={`w-full px-2.5 py-2 rounded-xl border text-start flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isTarget
                          ? 'bg-[#d92b3a]/15 border-[#f24957] text-white'
                          : 'bg-[#181b23] border-white/10 text-neutral-300 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {clip.kind === 'video' ? (
                          <Film className="w-3.5 h-3.5 text-[#f24957] shrink-0" />
                        ) : (
                          <Music className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        )}
                        <span className="text-xs font-medium truncate">{clip.name}</span>
                      </div>
                      <span className="text-[10px] font-mono-tabular text-neutral-400 shrink-0">
                        {clip.duration.toFixed(1)}s
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl bg-[#161922] border border-white/[0.08] px-3 py-2.5 text-[11px] text-neutral-400 leading-relaxed">
                {t(lang, 'captionsNoVideoClips')}
              </div>
            )}
          </div>

          {/* Primary Action: Transcribe Selected Timeline Video */}
          {transcribableClips.length > 0 && (
            <button
              type="button"
              disabled={!targetClipId || isBusy}
              onClick={() => void handleTranscribeTimelineClip()}
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#d92b3a] hover:bg-[#ec3a49] disabled:opacity-55 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]"
            >
              {isBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {videoPhase === 'extracting'
                  ? t(lang, 'captionsExtractingAudio')
                  : videoPhase === 'transcribing'
                  ? t(lang, 'captionsTranscribing')
                  : t(lang, 'captionsExtractBtn')}
              </span>
            </button>
          )}

          {/* Secondary Action: Pick a Video / Audio file directly from phone */}
          <input
            ref={directFileInputRef}
            type="file"
            accept="video/*,audio/*,.mp4,.mov,.webm,.mp3,.wav,.m4a"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              e.target.value = '';
              void handleTranscribeDirectFile(file);
            }}
          />
          <button
            type="button"
            disabled={isBusy}
            onClick={async () => {
              await requestPhoneMediaPermissions();
              directFileInputRef.current?.click();
            }}
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#181b23] hover:bg-[#1f2430] border border-white/12 text-neutral-200 font-semibold text-[11px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5 text-[#f24957]" />
            <span>{t(lang, 'captionsPickFileBtn')}</span>
          </button>

          {/* Editable Timed Captions Preview List */}
          {videoSegments.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-300">
                  {t(lang, 'captionsTimedPreview')} ({videoValidCount})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setVideoSegments([]);
                    setStatusMsg('');
                  }}
                  className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  {t(lang, 'captionsClear')}
                </button>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                {videoSegments.map((seg, idx) => {
                  const segStart = seg.start ?? 0;
                  const segEnd = segStart + seg.duration;
                  return (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 p-1.5 rounded-xl bg-[#0e1015] border border-white/10"
                    >
                      <span
                        dir="ltr"
                        className="text-[9px] font-mono-tabular text-[#f24957] bg-[#d92b3a]/12 px-1.5 py-1 rounded-lg shrink-0"
                      >
                        {formatShortTime(segStart)}–{formatShortTime(segEnd)}
                      </span>
                      <input
                        type="text"
                        dir={/[\u0600-\u06FF]/.test(seg.text) ? 'rtl' : 'ltr'}
                        value={seg.text}
                        onChange={(e) => handleUpdateVideoSegmentText(idx, e.target.value)}
                        className="flex-1 min-w-0 bg-transparent text-xs text-white focus:outline-none px-1"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveVideoSegment(idx)}
                        className="w-6 h-6 rounded-lg text-neutral-500 hover:text-rose-400 hover:bg-rose-500/15 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Live Speech-to-Text Mic Button */}
          <button
            type="button"
            onClick={() => (isListening ? stopListening() : void startListening())}
            className={`w-full min-h-[46px] px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] ${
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
                dir={speechLang.startsWith('ar') || speechLang === 'auto' ? 'rtl' : 'ltr'}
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
        </div>
      )}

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
        disabled={mode === 'video' ? videoValidCount === 0 : micPreviewCount === 0}
        onClick={mode === 'video' ? handleApplyVideoCaptions : handleApplyMicCaptions}
        className="w-full min-h-[46px] px-4 rounded-2xl bg-white text-[#100e13] hover:bg-neutral-100 disabled:opacity-40 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
      >
        <Plus className="w-4 h-4 text-[#d92b3a]" />
        <span>
          {t(lang, 'captionsAddToTimeline')}
          {(mode === 'video' ? videoValidCount : micPreviewCount) > 0
            ? ` (${mode === 'video' ? videoValidCount : micPreviewCount})`
            : ''}
        </span>
      </button>

      {errorMsg && (
        <div className="flex items-center gap-2 text-[11px] text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center gap-2 text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
    </div>
  );
}

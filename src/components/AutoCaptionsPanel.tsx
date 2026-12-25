import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Languages,
  Loader2,
  Mic,
  Music,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatShortTime } from '../engine/mediaUtils';
import { LocalTranscribeProgress, transcribeAudioOnDevice } from '../engine/localTranscriber';
import { requestMicrophonePermission, requestPhoneMediaPermissions } from '../engine/nativeBridge';
import {
  ExtractedVideoAudio,
  alignTranscriptToSpeechRegions,
  encodePcmToAudioPayload,
  extractAudioFromBlob,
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

interface AutoCaptionsPanelProps {
  lang: Language;
  clips?: TimelineClip[];
  selectedClip?: TimelineClip | null;
  currentTime?: number;
  onAddCaptions: (segments: CaptionSegment[], style: CaptionStyleId) => void;
  onAddRecordedAudio?: (blob: Blob) => void;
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

function isRunningInsideCapacitorApk(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  const proto = window.location.protocol;
  return proto === 'capacitor:' || proto === 'file:';
}

function splitTranscriptIntoCaptions(rawText: string, baseStart?: number): CaptionSegment[] {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?؟،\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: CaptionSegment[] = [];
  let cursor = baseStart ?? 0;
  for (const sentence of sentences) {
    const words = sentence.split(' ').filter(Boolean);
    const maxWords = 4;
    for (let i = 0; i < words.length; i += maxWords) {
      const chunk = words.slice(i, i + maxWords).join(' ');
      const wordCount = Math.min(maxWords, words.length - i);
      const duration = Number(Math.max(1.2, Math.min(3.8, wordCount * 0.52 + 0.55)).toFixed(2));
      segments.push(
        baseStart !== undefined
          ? { text: chunk, start: Number(cursor.toFixed(2)), duration }
          : { text: chunk, duration }
      );
      cursor += duration + 0.06;
    }
  }
  return segments;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

export function AutoCaptionsPanel({
  lang,
  clips = [],
  selectedClip = null,
  currentTime = 0,
  onAddCaptions,
  onAddRecordedAudio,
  compact = false,
}: AutoCaptionsPanelProps) {
  const transcribableClips = useMemo(
    () =>
      clips.filter(
        (c) =>
          (c.kind === 'video' || (c.kind === 'audio' && !c.synthPresetId)) &&
          Boolean(c.src && !c.src.startsWith('synth:'))
      ),
    [clips]
  );

  const [mode, setMode] = useState<'video' | 'mic'>(() =>
    transcribableClips.length > 0 ? 'video' : 'mic'
  );
  const [speechLang, setSpeechLang] = useState<string>('auto');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleId>('reels');
  const [autoApply, setAutoApply] = useState<boolean>(true);
  const [includeMicAudio, setIncludeMicAudio] = useState<boolean>(true);

  // Shared transcription state
  const [targetClipId, setTargetClipId] = useState<string>('');
  const [phase, setPhase] = useState<'idle' | 'extracting' | 'transcribing'>('idle');
  const [localProgress, setLocalProgress] = useState<LocalTranscribeProgress | null>(null);
  const [captionSegments, setCaptionSegments] = useState<CaptionSegment[]>([]);
  const [manualText, setManualText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const directFileInputRef = useRef<HTMLInputElement | null>(null);

  // Real microphone recorder state (works in iframes, Android WebView, iOS Safari, Desktop Chrome/FF)
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [micSeconds, setMicSeconds] = useState(0);
  const [micLevels, setMicLevels] = useState<number[]>(() => Array(12).fill(0.12));
  const [pendingVoiceBlob, setPendingVoiceBlob] = useState<Blob | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef<number>(16000);
  const levelRafRef = useRef<number>(0);
  const timerIntervalRef = useRef<number>(0);
  const recordStartTimeRef = useRef<number>(0);
  const recordTimelineAnchorRef = useRef<number>(0);

  // Keep default target video/audio clip synced
  useEffect(() => {
    if (selectedClip && transcribableClips.some((c) => c.id === selectedClip.id)) {
      setTargetClipId(selectedClip.id);
      return;
    }
    if (!transcribableClips.some((c) => c.id === targetClipId)) {
      const firstVideo = transcribableClips.find((c) => c.kind === 'video');
      setTargetClipId(firstVideo?.id || transcribableClips[0]?.id || '');
    }
  }, [selectedClip, transcribableClips, targetClipId]);

  const cleanupMicResources = () => {
    if (levelRafRef.current) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = 0;
    }
    if (timerIntervalRef.current) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = 0;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setMicLevels(Array(12).fill(0.12));
  };

  useEffect(() => {
    return () => {
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      cleanupMicResources();
    };
  }, []);

  const runServerTranscription = async (
    extracted: ExtractedVideoAudio,
    timelineOffsetStart: number,
    voiceBlobToAttach?: Blob | null
  ) => {
    setPhase('transcribing');
    setLocalProgress(null);

    let finalSegments: CaptionSegment[] = [];
    let usedServerJson = false;

    // Step 1: Try cloud backend when running on a hosted web server (never inside standalone Android APK)
    if (!isRunningInsideCapacitorApk()) {
      try {
        const resp = await fetch('/api/transcribe-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: extracted.audioBase64,
            mimeType: extracted.mimeType,
            language: speechLang,
            durationSec: extracted.durationSec,
          }),
        });

        const contentType = resp.headers.get('content-type') || '';
        if (resp.ok && contentType.includes('application/json')) {
          usedServerJson = true;
          const data = (await resp.json()) as {
            transcript?: string;
            segments?: { start: number; end: number; text: string }[];
          };
          if (Array.isArray(data.segments) && data.segments.length > 0) {
            finalSegments = data.segments
              .filter((s) => s.text && s.text.trim())
              .map((s) => ({
                text: s.text.trim(),
                start: Number((timelineOffsetStart + Math.max(0, s.start)).toFixed(2)),
                duration: Number(Math.max(0.65, Math.min(5.5, s.end - s.start)).toFixed(2)),
              }));
          } else if (data.transcript && data.transcript.trim()) {
            finalSegments = alignTranscriptToSpeechRegions(
              data.transcript,
              extracted.speechRegions,
              extracted.durationSec,
              timelineOffsetStart,
              4
            );
          }
        }
      } catch {
        usedServerJson = false;
      }
    }

    // Step 2: On-Device Whisper AI (primary engine inside standalone Android APK, and automatic fallback on web!)
    if (finalSegments.length === 0 && extracted.pcm16k && extracted.pcm16k.length > 0) {
      const localRes = await transcribeAudioOnDevice(
        extracted.pcm16k,
        extracted.durationSec,
        speechLang,
        timelineOffsetStart,
        (prog) => setLocalProgress(prog)
      );
      if (localRes.segments.length > 0) {
        finalSegments = localRes.segments;
      } else if (localRes.transcript && localRes.transcript.trim()) {
        finalSegments = alignTranscriptToSpeechRegions(
          localRes.transcript,
          extracted.speechRegions,
          extracted.durationSec,
          timelineOffsetStart,
          4
        );
      }
    } else if (!usedServerJson && finalSegments.length === 0) {
      throw new Error('TRANSCRIBE_API_ERROR');
    }

    setLocalProgress(null);

    if (finalSegments.length === 0) {
      setErrorMsg(t(lang, 'captionsNoSpeechFound'));
      setCaptionSegments([]);
      return;
    }

    setCaptionSegments(finalSegments);
    setManualText(finalSegments.map((s) => s.text).join(' '));

    if (autoApply) {
      if (voiceBlobToAttach && includeMicAudio && onAddRecordedAudio) {
        onAddRecordedAudio(voiceBlobToAttach);
        setPendingVoiceBlob(null);
      }
      onAddCaptions(finalSegments, captionStyle);
      setStatusMsg(t(lang, 'captionsAddedSuccess'));
    }
  };

  const handleTranscribeTimelineClip = async () => {
    const clip = transcribableClips.find((c) => c.id === targetClipId);
    if (!clip || !clip.src) return;

    setErrorMsg('');
    setStatusMsg('');
    setLocalProgress(null);
    setPhase('extracting');

    try {
      const extracted = await extractAudioFromMediaUrl(clip.src, {
        trimStart: clip.trimStart,
        duration: clip.duration,
        speed: clip.speed,
      });

      await runServerTranscription(extracted, clip.start);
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
      setPhase('idle');
      setLocalProgress(null);
    }
  };

  const handleTranscribeDirectFile = async (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setLocalProgress(null);
    setPhase('extracting');

    try {
      const extracted = await extractAudioFromFile(file);
      await runServerTranscription(extracted, 0);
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
      setPhase('idle');
      setLocalProgress(null);
    }
  };

  const startMicRecording = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setPendingVoiceBlob(null);
    await requestMicrophonePermission();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(t(lang, 'captionsNoSpeechSupport'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      mediaChunksRef.current = [];
      pcmChunksRef.current = [];
      recordStartTimeRef.current = performance.now();
      recordTimelineAnchorRef.current = Number(currentTime.toFixed(2));
      setMicSeconds(0);

      // Live audio visualizer + parallel PCM capture backup (guarantees audio even if MediaRecorder fails)
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      pcmSampleRateRef.current = audioCtx.sampleRate;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Capture raw mono PCM silently in parallel as a zero-failure backup
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);

      // Start MediaRecorder if supported
      if (typeof MediaRecorder !== 'undefined') {
        const mime = pickSupportedRecorderMime();
        const recorder = mime
          ? new MediaRecorder(stream, { mimeType: mime })
          : new MediaRecorder(stream);
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            mediaChunksRef.current.push(ev.data);
          }
        };
        mediaRecorderRef.current = recorder;
        recorder.start(250);
      } else {
        mediaRecorderRef.current = null;
      }

      // Live waveform meter animation
      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const tickMeter = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(freqData);
        const bars: number[] = [];
        for (let i = 0; i < 12; i++) {
          const idx = Math.min(freqData.length - 1, Math.floor((i * freqData.length) / 14));
          bars.push(Math.max(0.12, Math.min(1, freqData[idx] / 210)));
        }
        setMicLevels(bars);
        levelRafRef.current = requestAnimationFrame(tickMeter);
      };
      levelRafRef.current = requestAnimationFrame(tickMeter);

      timerIntervalRef.current = window.setInterval(() => {
        const elapsed = (performance.now() - recordStartTimeRef.current) / 1000;
        setMicSeconds(elapsed);
      }, 150);

      setIsRecordingMic(true);
    } catch {
      cleanupMicResources();
      setIsRecordingMic(false);
      setErrorMsg(t(lang, 'captionsMicPermissionError'));
    }
  };

  const stopMicAndTranscribe = async () => {
    if (!isRecordingMic) return;
    setIsRecordingMic(false);

    const elapsedSec = Math.max(0.2, (performance.now() - recordStartTimeRef.current) / 1000);
    const anchorTime = recordTimelineAnchorRef.current;

    // Wait for MediaRecorder to flush final audio chunk
    let recordedBlob: Blob | null = null;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recordedBlob = await new Promise<Blob | null>((resolve) => {
        recorder.onstop = () => {
          const mime = recorder.mimeType || 'audio/webm';
          const blob = new Blob(mediaChunksRef.current, { type: mime });
          resolve(blob.size > 0 ? blob : null);
        };
        try {
          recorder.stop();
        } catch {
          resolve(null);
        }
      });
    }
    mediaRecorderRef.current = null;

    // Copy raw PCM backup before closing AudioContext
    const pcmChunks = pcmChunksRef.current.slice();
    const pcmRate = pcmSampleRateRef.current;
    pcmChunksRef.current = [];
    cleanupMicResources();

    if (elapsedSec < 0.45) {
      setErrorMsg(t(lang, 'captionsMicTooShort'));
      return;
    }

    setErrorMsg('');
    setStatusMsg('');
    setPhase('extracting');

    try {
      let extracted;

      // Prefer clean raw PCM WAV payload if captured (instant, lossless, 100% browser-safe!)
      const totalPcmSamples = pcmChunks.reduce((sum, c) => sum + c.length, 0);
      if (totalPcmSamples >= Math.floor(pcmRate * 0.35)) {
        const merged = new Float32Array(totalPcmSamples);
        let offset = 0;
        for (const chunk of pcmChunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        // Downsample to 16kHz cleanly for compact fast upload
        const ratio = pcmRate / 16000;
        const outLen = Math.max(1600, Math.floor(merged.length / ratio));
        const resampled = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) {
          resampled[i] = merged[Math.min(merged.length - 1, Math.floor(i * ratio))];
        }
        extracted = encodePcmToAudioPayload(resampled, 16000);
      } else if (recordedBlob) {
        extracted = await extractAudioFromBlob(recordedBlob, { duration: elapsedSec });
      } else {
        throw new Error('SILENT_AUDIO');
      }

      if (recordedBlob) {
        setPendingVoiceBlob(recordedBlob);
      }

      await runServerTranscription(extracted, anchorTime, recordedBlob);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'SILENT_AUDIO') {
        setErrorMsg(t(lang, 'captionsSilentAudio'));
      } else {
        setErrorMsg(t(lang, 'captionsTranscribeError'));
      }
    } finally {
      setPhase('idle');
      setLocalProgress(null);
    }
  };

  const handleUpdateSegmentText = (idx: number, text: string) => {
    setCaptionSegments((prev) => prev.map((seg, i) => (i === idx ? { ...seg, text } : seg)));
  };

  const handleRemoveSegment = (idx: number) => {
    setCaptionSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleApplyCaptions = () => {
    const validTimed = captionSegments.filter((s) => s.text.trim().length > 0);
    const finalSegments =
      validTimed.length > 0
        ? validTimed
        : splitTranscriptIntoCaptions(manualText, Number(currentTime.toFixed(2)));
    if (finalSegments.length === 0) return;

    if (mode === 'mic' && pendingVoiceBlob && includeMicAudio && onAddRecordedAudio) {
      onAddRecordedAudio(pendingVoiceBlob);
      setPendingVoiceBlob(null);
    }

    onAddCaptions(finalSegments, captionStyle);
    setStatusMsg(t(lang, 'captionsAddedSuccess'));
  };

  const validTimedCount = captionSegments.filter((s) => s.text.trim().length > 0).length;
  const manualPreviewCount = splitTranscriptIntoCaptions(manualText).length;
  const totalReadyCount = validTimedCount > 0 ? validTimedCount : manualPreviewCount;
  const isBusy = phase !== 'idle';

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

      {/* Mode Switch: From Video/Audio vs Record Your Voice */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e1015] border border-white/[0.07]">
        <button
          type="button"
          disabled={isRecordingMic || isBusy}
          onClick={() => {
            setMode('video');
            setErrorMsg('');
          }}
          className={`min-h-[38px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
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
          disabled={isRecordingMic || isBusy}
          onClick={() => {
            setMode('mic');
            setErrorMsg('');
          }}
          className={`min-h-[38px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
            mode === 'mic'
              ? 'bg-[#d92b3a] text-white shadow'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          <span>{t(lang, 'captionsModeMic')}</span>
        </button>
      </div>

      {/* Language selector (Auto + Algerian Darija + Arabic + English + French) */}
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
              disabled={isRecordingMic || isBusy}
              onClick={() => setSpeechLang(item.code)}
              className={`min-h-[34px] px-2 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60 truncate ${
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

      {/* Caption Visual Style Picker (visible BEFORE converting so auto-apply uses your chosen style!) */}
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
              disabled={isRecordingMic || isBusy}
              onClick={() => setCaptionStyle(id)}
              className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-medium cursor-pointer disabled:opacity-60 ${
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

      {/* Auto-apply immediately onto video toggle */}
      <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#151821] border border-white/[0.08] cursor-pointer select-none">
        <span className="text-[11px] font-medium text-neutral-200 leading-snug">
          {t(lang, 'captionsAutoApply')}
        </span>
        <input
          type="checkbox"
          checked={autoApply}
          onChange={(e) => setAutoApply(e.target.checked)}
          className="w-4 h-4 accent-[#d92b3a] rounded cursor-pointer shrink-0"
        />
      </label>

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

          {/* Primary Action: Transcribe Selected Timeline Video / Audio */}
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
                {phase === 'extracting'
                  ? t(lang, 'captionsExtractingAudio')
                  : phase === 'transcribing'
                  ? t(lang, 'captionsTranscribing')
                  : t(lang, 'captionsExtractBtn')}
              </span>
            </button>
          )}

          {/* Secondary Action: Pick Video / Audio File Directly from Phone */}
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
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Option to also attach the recorded voice clip onto the timeline */}
          {onAddRecordedAudio && (
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#151821] border border-white/[0.08] cursor-pointer select-none">
              <span className="text-[11px] font-medium text-neutral-300 leading-snug">
                {t(lang, 'captionsIncludeMicAudio')}
              </span>
              <input
                type="checkbox"
                checked={includeMicAudio}
                disabled={isRecordingMic || isBusy}
                onChange={(e) => setIncludeMicAudio(e.target.checked)}
                className="w-4 h-4 accent-[#d92b3a] rounded cursor-pointer shrink-0"
              />
            </label>
          )}

          {/* Real Voice Recording -> AI Speech-to-Text Button */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() =>
              isRecordingMic ? void stopMicAndTranscribe() : void startMicRecording()
            }
            className={`w-full min-h-[50px] px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-60 ${
              isRecordingMic
                ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30 ring-2 ring-rose-400/50'
                : 'bg-[#d92b3a] hover:bg-[#ec3a49] text-white'
            }`}
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isRecordingMic ? (
              <Square className="w-4 h-4 fill-current" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
            <span>
              {isBusy
                ? t(lang, 'captionsConvertingVoice')
                : isRecordingMic
                ? t(lang, 'captionsStopMic')
                : t(lang, 'captionsStartMic')}
            </span>
          </button>

          {/* Live Voice Level Meter & Timer while recording */}
          {isRecordingMic && (
            <div className="rounded-2xl bg-[#141720] border border-rose-500/35 px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-rose-400 font-semibold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                  {t(lang, 'captionsListening')}
                </span>
                <span dir="ltr" className="font-mono-tabular text-white font-bold">
                  {formatShortTime(micSeconds)}
                </span>
              </div>
              <div className="h-8 flex items-center justify-center gap-1">
                {micLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className="w-1.5 rounded-full bg-gradient-to-t from-[#d92b3a] to-[#ff7b86] transition-all duration-75"
                    style={{ height: `${Math.round(Math.max(16, lvl * 100))}%` }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Optional Manual / Editable Script Area */}
          <div className="relative">
            <textarea
              rows={compact ? 2 : 3}
              dir={speechLang.startsWith('ar') || speechLang === 'auto' ? 'rtl' : 'ltr'}
              value={manualText}
              onChange={(e) => {
                setManualText(e.target.value);
                if (captionSegments.length > 0) setCaptionSegments([]);
              }}
              placeholder={t(lang, 'captionsPlaceholder')}
              className="w-full rounded-2xl bg-[#0e1015] border border-white/12 focus:border-[#f24957] focus:outline-none p-3 text-xs text-white leading-relaxed resize-none"
            />
            {manualText && (
              <button
                type="button"
                onClick={() => {
                  setManualText('');
                  setCaptionSegments([]);
                  setStatusMsg('');
                }}
                title={t(lang, 'captionsClear')}
                className="absolute bottom-2.5 end-2.5 w-7 h-7 rounded-lg bg-white/10 hover:bg-rose-500/25 text-neutral-300 hover:text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* On-Device AI Download / Processing Progress Bar (for standalone Android APK & offline mode) */}
      {isBusy && localProgress && (
        <div className="rounded-xl bg-[#151821] border border-[#f24957]/30 px-3 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-neutral-200 font-medium truncate">
              {localProgress.stage === 'transcribing'
                ? t(lang, 'captionsLocalTranscribing')
                : t(lang, 'captionsDownloadingEngine')}
            </span>
            <span dir="ltr" className="font-mono-tabular text-[#f24957] font-bold shrink-0">
              {localProgress.stage === 'transcribing' ? '...' : `${localProgress.progress}%`}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full bg-gradient-to-r from-[#d92b3a] to-[#ff6b78] transition-all duration-200 ${
                localProgress.stage === 'transcribing' ? 'animate-pulse w-full' : ''
              }`}
              style={
                localProgress.stage === 'transcribing'
                  ? undefined
                  : { width: `${Math.max(8, localProgress.progress)}%` }
              }
            />
          </div>
        </div>
      )}

      {/* Status & Error Alerts (placed prominently right below action buttons!) */}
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

      {/* Prominent Add-to-Video Action Button (always visible without scrolling past long lists) */}
      {totalReadyCount > 0 && (
        <button
          type="button"
          disabled={isBusy || isRecordingMic}
          onClick={handleApplyCaptions}
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white text-[#100e13] hover:bg-neutral-100 disabled:opacity-40 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all shadow-lg shadow-black/25"
        >
          <Plus className="w-4 h-4 text-[#d92b3a]" />
          <span>
            {t(lang, 'captionsAddToTimeline')} ({totalReadyCount})
          </span>
        </button>
      )}

      {/* Editable Timed Captions List (works for BOTH Video & Voice Mic modes!) */}
      {captionSegments.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-neutral-300">
              {t(lang, 'captionsTimedPreview')} ({validTimedCount})
            </span>
            <button
              type="button"
              onClick={() => {
                setCaptionSegments([]);
                setManualText('');
                setStatusMsg('');
              }}
              className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
            >
              {t(lang, 'captionsClear')}
            </button>
          </div>
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
            {captionSegments.map((seg, idx) => {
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
                    onChange={(e) => handleUpdateSegmentText(idx, e.target.value)}
                    className="flex-1 min-w-0 bg-transparent text-xs text-white focus:outline-none px-1"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveSegment(idx)}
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
  );
}

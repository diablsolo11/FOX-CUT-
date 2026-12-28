import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Film,
  Globe,
  HardDrive,
  KeyRound,
  Languages,
  Layers,
  Loader2,
  Mic,
  Music,
  Plus,
  Server,
  Sparkles,
  Square,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CaptionProviderConfig,
  CaptionProviderId,
  CaptionTargetLanguage,
  hasSavedProviderCredential,
  isRtlCaptionOutput,
  loadCaptionProviderConfig,
  runCaptionProvider,
  saveCaptionProviderConfig,
  translateSegmentsWithProvider,
} from '../engine/captionProviders';
import {
  BackgroundDownloadState,
  LocalTranscribeProgress,
  OfflineModelTier,
  enforceNonOverlappingSegments,
  formatBytesMB,
  getBackgroundDownloadState,
  isOfflineSpeechModelCached,
  preloadOfflineSpeechModel,
  subscribeBackgroundDownload,
} from '../engine/localTranscriber';
import { formatShortTime } from '../engine/mediaUtils';
import { requestMicrophonePermission, requestPhoneMediaPermissions } from '../engine/nativeBridge';
import {
  ExtractedVideoAudio,
  encodePcmToAudioPayload,
  extractAudioFromBlob,
  extractAudioFromFile,
  extractAudioFromMediaUrl,
  extractTimelineAudioMix,
} from '../engine/videoAudioExtractor';
import { t } from '../i18n/translations';
import { Language, TimelineClip } from '../types/editor';

export type CaptionStyleId =
  | 'reels'
  | 'outline-bold'
  | 'pill-dark'
  | 'redfox-pill'
  | 'shadow-clean'
  | 'gold-shadow'
  | 'glass-rtl'
  | 'cinema'
  | 'redfox';

export interface CaptionSegment {
  text: string;
  duration: number;
  start?: number;
  direction?: 'rtl' | 'ltr';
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

const FULL_TIMELINE_ID = '__FULL_TIMELINE__';

const SPEECH_LANGS = [
  { code: 'auto', labelAr: 'تلقائي (الكل)', labelEn: 'Auto Detect' },
  { code: 'ar-DZ', labelAr: 'جزائرية / مغاربية', labelEn: 'Algerian / Darija' },
  { code: 'ar-SA', labelAr: 'العربية (الفصحى)', labelEn: 'Arabic (MSA)' },
  { code: 'ar-EG', labelAr: 'العربية (مصر)', labelEn: 'Arabic (EG)' },
  { code: 'en-US', labelAr: 'English', labelEn: 'English' },
  { code: 'fr-FR', labelAr: 'Français', labelEn: 'Français' },
  { code: 'es-ES', labelAr: 'Español', labelEn: 'Español' },
  { code: 'tr-TR', labelAr: 'Türkçe', labelEn: 'Türkçe' },
];

const TARGET_LANGS: { code: CaptionTargetLanguage; labelAr: string; labelEn: string }[] = [
  { code: 'none', labelAr: 'بدون ترجمة', labelEn: 'Same Language' },
  { code: 'ar', labelAr: 'العربية', labelEn: 'Arabic' },
  { code: 'ar-DZ', labelAr: 'الدارجة الجزائرية', labelEn: 'Algerian Arabic' },
  { code: 'en', labelAr: 'الإنجليزية', labelEn: 'English' },
  { code: 'fr', labelAr: 'الفرنسية', labelEn: 'French' },
  { code: 'es', labelAr: 'الإسبانية', labelEn: 'Spanish' },
  { code: 'tr', labelAr: 'التركية', labelEn: 'Turkish' },
  { code: 'de', labelAr: 'الألمانية', labelEn: 'German' },
];

const CAPTION_STYLE_CARDS: {
  id: CaptionStyleId;
  labelAr: string;
  labelEn: string;
  sampleAr: string;
  sampleEn: string;
  bg: string;
  color: string;
  border?: string;
  shadow?: string;
}[] = [
  {
    id: 'reels',
    labelAr: 'ستايل ريلز',
    labelEn: 'Reels Pop',
    sampleAr: 'ريلز بارز',
    sampleEn: 'REELS POP',
    bg: 'rgba(11,10,14,0.88)',
    color: '#fef08a',
    border: '1px solid rgba(254,240,138,0.35)',
  },
  {
    id: 'outline-bold',
    labelAr: 'أبيض بحد أسود',
    labelEn: 'Bold Stroke',
    sampleAr: 'خط عريض',
    sampleEn: 'BOLD TEXT',
    bg: 'rgba(255,255,255,0.06)',
    color: '#ffffff',
    shadow: '0 2px 0 #000, 0 -1px 0 #000, 1px 0 0 #000, -1px 0 0 #000',
  },
  {
    id: 'pill-dark',
    labelAr: 'كبسولة داكنة',
    labelEn: 'Dark Pill',
    sampleAr: 'ترجمة ناعمة',
    sampleEn: 'Dark Pill',
    bg: 'rgba(9,11,16,0.86)',
    color: '#ffffff',
    border: '1px solid rgba(255,255,255,0.14)',
  },
  {
    id: 'redfox-pill',
    labelAr: 'كبسولة حمراء',
    labelEn: 'RED FOX Pill',
    sampleAr: 'أحمر مميز',
    sampleEn: 'RED FOX',
    bg: 'rgba(217,43,58,0.92)',
    color: '#ffffff',
  },
  {
    id: 'shadow-clean',
    labelAr: 'ظل سينمائي',
    labelEn: 'Clean Shadow',
    sampleAr: 'ظل احترافي',
    sampleEn: 'Clean Sub',
    bg: 'rgba(255,255,255,0.04)',
    color: '#ffffff',
    shadow: '0 3px 10px rgba(0,0,0,0.95)',
  },
  {
    id: 'gold-shadow',
    labelAr: 'ذهبي فاخر',
    labelEn: 'Gold Cinema',
    sampleAr: 'ذهبي فاخر',
    sampleEn: 'GOLD SUB',
    bg: 'rgba(20,14,4,0.72)',
    color: '#fbbf24',
    border: '1px solid rgba(251,191,36,0.32)',
  },
  {
    id: 'glass-rtl',
    labelAr: 'زجاجي شفاف',
    labelEn: 'Glass Pill',
    sampleAr: 'زجاجي شفاف',
    sampleEn: 'Glass Pill',
    bg: 'rgba(31,41,55,0.62)',
    color: '#ffffff',
    border: '1px solid rgba(255,255,255,0.2)',
  },
];

function splitTranscriptIntoCaptions(
  rawText: string,
  baseStart?: number,
  direction?: 'rtl' | 'ltr'
): CaptionSegment[] {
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
      const duration = Number(Math.max(1.1, Math.min(3.6, wordCount * 0.5 + 0.55)).toFixed(2));
      segments.push(
        baseStart !== undefined
          ? { text: chunk, start: Number(cursor.toFixed(2)), duration, direction }
          : { text: chunk, duration, direction }
      );
      cursor += duration + 0.08;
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

  const [providerCfg, setProviderCfg] = useState<CaptionProviderConfig>(() =>
    loadCaptionProviderConfig()
  );
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [modalProviderDraft, setModalProviderDraft] = useState<CaptionProviderId>(
    () => loadCaptionProviderConfig().provider
  );
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(
    () => loadCaptionProviderConfig().geminiApiKey
  );
  const [serverUrlDraft, setServerUrlDraft] = useState(
    () => loadCaptionProviderConfig().customServerUrl
  );
  const [customTokenDraft, setCustomTokenDraft] = useState(
    () => loadCaptionProviderConfig().customApiKey || ''
  );
  const [showGeminiKeyPlain, setShowGeminiKeyPlain] = useState(false);

  const [mode, setMode] = useState<'video' | 'mic'>(() =>
    transcribableClips.length > 0 ? 'video' : 'mic'
  );
  const [speechLang, setSpeechLang] = useState<string>('auto');
  const [targetLang, setTargetLang] = useState<CaptionTargetLanguage>('none');
  const [modelTier, setModelTier] = useState<OfflineModelTier>('lite');
  const [offlineCached, setOfflineCached] = useState<{ pro: boolean; lite: boolean }>({
    pro: false,
    lite: false,
  });
  const [isPreloadingModel, setIsPreloadingModel] = useState(
    () => getBackgroundDownloadState().active && getBackgroundDownloadState().mode === 'preload'
  );
  const [bgDownload, setBgDownload] = useState<BackgroundDownloadState>(() =>
    getBackgroundDownloadState()
  );

  const [captionStyle, setCaptionStyle] = useState<CaptionStyleId>('reels');
  const [autoApply, setAutoApply] = useState<boolean>(true);
  const [includeMicAudio, setIncludeMicAudio] = useState<boolean>(true);

  const [targetClipId, setTargetClipId] = useState<string>('');
  const [phase, setPhase] = useState<'idle' | 'extracting' | 'transcribing' | 'translating'>('idle');
  const [localProgress, setLocalProgress] = useState<LocalTranscribeProgress | null>(null);
  const [captionSegments, setCaptionSegments] = useState<CaptionSegment[]>([]);
  const [manualText, setManualText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [showOfflineFallbackCta, setShowOfflineFallbackCta] = useState(false);
  const [showMissingKeyCta, setShowMissingKeyCta] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const directFileInputRef = useRef<HTMLInputElement | null>(null);

  // Microphone recorder state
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

  const updateProvider = (nextProvider: CaptionProviderId) => {
    const next = { ...providerCfg, provider: nextProvider };
    setProviderCfg(next);
    saveCaptionProviderConfig(next);
    setErrorMsg('');
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
  };

  const openProviderKeyModal = () => {
    setModalProviderDraft(providerCfg.provider);
    setGeminiKeyDraft(providerCfg.geminiApiKey);
    setServerUrlDraft(providerCfg.customServerUrl);
    setCustomTokenDraft(providerCfg.customApiKey || '');
    setShowKeyModal(true);
  };

  const handleSaveProviderModal = () => {
    const next: CaptionProviderConfig = {
      provider: modalProviderDraft,
      geminiApiKey: geminiKeyDraft.trim(),
      customServerUrl: serverUrlDraft.trim(),
      customApiKey: customTokenDraft.trim(),
    };
    setProviderCfg(next);
    saveCaptionProviderConfig(next);
    setShowKeyModal(false);
    setErrorMsg('');
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
  };

  const handleClearKeys = () => {
    setGeminiKeyDraft('');
    setCustomTokenDraft('');
    const next: CaptionProviderConfig = {
      ...providerCfg,
      geminiApiKey: '',
      customApiKey: '',
    };
    setProviderCfg(next);
    saveCaptionProviderConfig(next);
  };

  // Check which offline Whisper speech models are already cached on the phone & stay synced with background downloads
  useEffect(() => {
    let active = true;
    const refreshCache = (autoPickCached = false) => {
      void Promise.all([
        isOfflineSpeechModelCached('pro'),
        isOfflineSpeechModelCached('lite'),
      ]).then(([pro, lite]) => {
        if (!active) return;
        setOfflineCached({ pro, lite });
        if (autoPickCached) {
          if (pro && !lite) setModelTier('pro');
          else if (lite) setModelTier('lite');
        }
      });
    };
    refreshCache(true);

    const unsub = subscribeBackgroundDownload((st) => {
      if (!active) return;
      setBgDownload(st);
      setIsPreloadingModel(st.active && st.mode === 'preload');
      if (st.justCompleted) {
        refreshCache();
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Keep default target video/audio clip (or Full Timeline Mix when multiple clips exist) synced
  useEffect(() => {
    if (targetClipId === FULL_TIMELINE_ID && transcribableClips.length > 0) {
      return;
    }
    if (selectedClip && transcribableClips.some((c) => c.id === selectedClip.id)) {
      setTargetClipId(selectedClip.id);
      return;
    }
    if (!transcribableClips.some((c) => c.id === targetClipId)) {
      if (transcribableClips.length > 1) {
        setTargetClipId(FULL_TIMELINE_ID);
      } else {
        const firstVideo = transcribableClips.find((c) => c.kind === 'video');
        setTargetClipId(firstVideo?.id || transcribableClips[0]?.id || '');
      }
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

  const handleDownloadOfflineEngine = async (tier: OfflineModelTier) => {
    setErrorMsg('');
    setStatusMsg('');
    setIsPreloadingModel(true);
    setLocalProgress({ stage: 'downloading', progress: 4 });
    try {
      const loaded = await preloadOfflineSpeechModel(tier, (prog) => setLocalProgress(prog));
      setOfflineCached((prev) => ({ ...prev, [loaded]: true }));
      setStatusMsg(t(lang, 'captionsOfflineDownloaded'));
    } catch {
      setErrorMsg(t(lang, 'captionsOfflineNeedInternetOnce'));
    } finally {
      setIsPreloadingModel(false);
      setLocalProgress(null);
    }
  };

  const mapErrorToMessage = (err: unknown) => {
    const code = err instanceof Error ? err.message : '';
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
    if (code === 'NO_AUDIO_TRACK') {
      setErrorMsg(t(lang, 'captionsNoAudioTrack'));
    } else if (code === 'SILENT_AUDIO') {
      setErrorMsg(t(lang, 'captionsSilentAudio'));
    } else if (code === 'NO_INTERNET') {
      setErrorMsg(t(lang, 'captionsNoInternetErr'));
      setShowOfflineFallbackCta(true);
    } else if (code === 'MISSING_API_KEY') {
      setErrorMsg(t(lang, 'captionsMissingKeyErr'));
      setShowMissingKeyCta(true);
      setShowOfflineFallbackCta(true);
    } else if (code === 'INVALID_API_KEY') {
      setErrorMsg(t(lang, 'captionsInvalidKeyErr'));
      setShowMissingKeyCta(true);
    } else if (code === 'RATE_LIMIT') {
      setErrorMsg(t(lang, 'captionsRateLimitErr'));
      setShowOfflineFallbackCta(true);
    } else if (code === 'INVALID_JSON_RESPONSE') {
      setErrorMsg(t(lang, 'captionsInvalidJsonErr'));
    } else if (code === 'CLOUD_REQUIRES_ENDPOINT') {
      setErrorMsg(t(lang, 'captionsApkCloudErr'));
      setShowMissingKeyCta(true);
      setShowOfflineFallbackCta(true);
    } else if (code === 'MISSING_CUSTOM_ENDPOINT') {
      setErrorMsg(t(lang, 'captionsMissingEndpointErr'));
      setShowMissingKeyCta(true);
    } else if (providerCfg.provider === 'offline_whisper' && !offlineCached[modelTier]) {
      setErrorMsg(t(lang, 'captionsOfflineNeedInternetOnce'));
    } else {
      setErrorMsg(t(lang, 'captionsTranscribeError'));
      if (providerCfg.provider !== 'offline_whisper') {
        setShowOfflineFallbackCta(true);
      }
    }
  };

  // Unified pluggable BYOK Transcription + Optional Translation pipeline
  const runTranscriptionPipeline = async (
    extracted: ExtractedVideoAudio,
    timelineOffsetStart: number,
    voiceBlobToAttach?: Blob | null
  ) => {
    setPhase('transcribing');
    setLocalProgress({ stage: 'transcribing', progress: 12 });

    const res = await runCaptionProvider(providerCfg, {
      extracted,
      sourceLanguage: speechLang,
      targetLanguage: targetLang,
      timelineOffsetStart,
      offlineTier: modelTier,
      onProgress: (prog) => setLocalProgress(prog),
    });

    if (res.providerUsed === 'offline_whisper') {
      setOfflineCached((prev) => ({ ...prev, [modelTier]: true }));
    }
    setLocalProgress(null);

    if (res.segments.length === 0) {
      setErrorMsg(t(lang, 'captionsNoSpeechFound'));
      setCaptionSegments([]);
      return;
    }

    const effectiveTarget: CaptionTargetLanguage = res.translated ? targetLang : 'none';
    const taggedSegments: CaptionSegment[] = res.segments.map((seg) => ({
      ...seg,
      direction: isRtlCaptionOutput(effectiveTarget, speechLang, seg.text) ? 'rtl' : 'ltr',
    }));

    setCaptionSegments(taggedSegments);
    setManualText(taggedSegments.map((s) => s.text).join(' '));

    if (res.warningCode === 'TRANSLATE_OFFLINE_FALLBACK') {
      setErrorMsg(t(lang, 'captionsTranslateOfflineWarn'));
    }

    if (autoApply) {
      if (voiceBlobToAttach && includeMicAudio && onAddRecordedAudio) {
        onAddRecordedAudio(voiceBlobToAttach);
        setPendingVoiceBlob(null);
      }
      onAddCaptions(taggedSegments, captionStyle);
      setStatusMsg(t(lang, 'captionsAddedSuccess'));
    }
  };

  const handleTranscribeTimelineClip = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
    setLocalProgress(null);
    setPhase('extracting');

    try {
      if (targetClipId === FULL_TIMELINE_ID) {
        const { audio, timelineOffsetStart } = await extractTimelineAudioMix(transcribableClips);
        await runTranscriptionPipeline(audio, timelineOffsetStart);
      } else {
        const clip = transcribableClips.find((c) => c.id === targetClipId);
        if (!clip || !clip.src) return;
        const extracted = await extractAudioFromMediaUrl(clip.src, {
          trimStart: clip.trimStart,
          duration: clip.duration,
          speed: clip.speed,
        });
        await runTranscriptionPipeline(extracted, clip.start);
      }
    } catch (err) {
      mapErrorToMessage(err);
    } finally {
      setPhase('idle');
      setLocalProgress(null);
    }
  };

  const handleTranscribeDirectFile = async (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
    setLocalProgress(null);
    setPhase('extracting');

    try {
      const extracted = await extractAudioFromFile(file);
      await runTranscriptionPipeline(extracted, 0);
    } catch (err) {
      mapErrorToMessage(err);
    } finally {
      setPhase('idle');
      setLocalProgress(null);
    }
  };

  const handleTranslateExistingSegments = async () => {
    if (targetLang === 'none' || captionSegments.length === 0) return;
    setErrorMsg('');
    setStatusMsg('');
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
    setPhase('translating');

    try {
      const normalized = captionSegments.map((s, idx) => ({
        text: s.text,
        start: s.start ?? idx * 2,
        duration: s.duration,
      }));
      const translated = await translateSegmentsWithProvider(
        normalized,
        targetLang,
        providerCfg
      );
      const tagged: CaptionSegment[] = translated.map((seg) => ({
        ...seg,
        direction: isRtlCaptionOutput(targetLang, speechLang, seg.text) ? 'rtl' : 'ltr',
      }));
      setCaptionSegments(tagged);
      setManualText(tagged.map((s) => s.text).join(' '));
      if (autoApply) {
        onAddCaptions(tagged, captionStyle);
        setStatusMsg(t(lang, 'captionsAddedSuccess'));
      }
    } catch (err) {
      mapErrorToMessage(err);
    } finally {
      setPhase('idle');
    }
  };

  const startMicRecording = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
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
    setShowOfflineFallbackCta(false);
    setShowMissingKeyCta(false);
    setPhase('extracting');

    try {
      let extracted: ExtractedVideoAudio;
      const totalPcmSamples = pcmChunks.reduce((sum, c) => sum + c.length, 0);
      if (totalPcmSamples >= Math.floor(pcmRate * 0.35)) {
        const merged = new Float32Array(totalPcmSamples);
        let offset = 0;
        for (const chunk of pcmChunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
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

      await runTranscriptionPipeline(extracted, anchorTime, recordedBlob);
    } catch (err) {
      mapErrorToMessage(err);
    } finally {
      setPhase('idle');
      setLocalProgress(null);
    }
  };

  const handleUpdateSegmentText = (idx: number, text: string) => {
    setCaptionSegments((prev) =>
      prev.map((seg, i) =>
        i === idx
          ? {
              ...seg,
              text,
              direction: isRtlCaptionOutput(targetLang, speechLang, text) ? 'rtl' : 'ltr',
            }
          : seg
      )
    );
  };

  const handleRemoveSegment = (idx: number) => {
    setCaptionSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleApplyCaptions = () => {
    const validTimed = captionSegments.filter((s) => s.text.trim().length > 0);
    const defaultDir: 'rtl' | 'ltr' = isRtlCaptionOutput(targetLang, speechLang, manualText)
      ? 'rtl'
      : 'ltr';

    const finalSegments: CaptionSegment[] =
      validTimed.length > 0
        ? enforceNonOverlappingSegments(
            validTimed.map((s) => ({
              text: s.text,
              start: s.start ?? currentTime,
              duration: s.duration,
            })),
            0.18,
            0.02
          ).map((s) => ({
            ...s,
            direction: isRtlCaptionOutput(targetLang, speechLang, s.text) ? 'rtl' : 'ltr',
          }))
        : splitTranscriptIntoCaptions(manualText, Number(currentTime.toFixed(2)), defaultDir);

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
  const isBusy = phase !== 'idle' || isPreloadingModel;
  const isCurrentTierCached = offlineCached[modelTier];
  const credentialSaved = hasSavedProviderCredential(providerCfg);
  const modalCredentialReady =
    modalProviderDraft === 'gemini_byok'
      ? geminiKeyDraft.trim().length >= 16
      : modalProviderDraft === 'custom_endpoint'
      ? /^https?:\/\//i.test(serverUrlDraft.trim())
      : true;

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

      {/* Pluggable BYOK Provider Switcher + Key Status Badge + Key Settings Modal Trigger */}
      <div className="rounded-2xl bg-[#141720] border border-white/[0.08] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#f24957] shrink-0" />
            <span className="text-[11px] font-bold text-neutral-200 truncate">
              {t(lang, 'captionsProviderLabel')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {providerCfg.provider !== 'offline_whisper' && (
              <span
                className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                  credentialSaved
                    ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-400'
                    : 'bg-amber-500/12 border-amber-500/30 text-amber-300'
                }`}
              >
                {credentialSaved ? t(lang, 'captionsKeySavedBadge') : t(lang, 'captionsKeyMissingBadge')}
              </span>
            )}
            <button
              type="button"
              disabled={isBusy || isRecordingMic}
              onClick={openProviderKeyModal}
              className="text-[10px] font-bold px-2 py-1 rounded-lg border bg-[#0e1015] border-white/12 text-neutral-200 hover:border-[#f24957] flex items-center gap-1 cursor-pointer transition-colors"
            >
              <KeyRound className="w-3 h-3 text-[#f24957]" />
              <span>{t(lang, 'captionsProviderSettings')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['gemini_byok', t(lang, 'captionsProviderCloud'), KeyRound],
              ['custom_endpoint', t(lang, 'captionsProviderCustom'), Server],
              ['offline_whisper', t(lang, 'captionsProviderOffline'), WifiOff],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              disabled={isBusy || isRecordingMic}
              onClick={() => updateProvider(id)}
              className={`min-h-[38px] px-1.5 py-1.5 rounded-xl border text-[10px] font-bold flex flex-col items-center justify-center gap-1 text-center transition-colors cursor-pointer disabled:opacity-60 ${
                providerCfg.provider === id || (id === 'gemini_byok' && providerCfg.provider === 'ai_cloud')
                  ? 'bg-[#d92b3a]/18 border-[#f24957] text-white'
                  : 'bg-[#0e1015] border-white/10 text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 ${
                  providerCfg.provider === id || (id === 'gemini_byok' && providerCfg.provider === 'ai_cloud')
                    ? 'text-[#f24957]'
                    : 'text-neutral-400'
                }`}
              />
              <span className="leading-tight truncate max-w-full">{label}</span>
            </button>
          ))}
        </div>

        {/* Offline Speech Library Card (shown when Offline On-Device provider is active) */}
        {providerCfg.provider === 'offline_whisper' && (
          <div className="pt-2 border-t border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-neutral-300 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[#f24957]" />
                <span>{t(lang, 'captionsOfflineLibTitle')}</span>
              </span>
              {isCurrentTierCached ? (
                <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/12 border border-emerald-500/25 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <WifiOff className="w-3 h-3" />
                  <span>{t(lang, 'captionsOfflineReady')}</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isBusy || isRecordingMic}
                  onClick={() => void handleDownloadOfflineEngine(modelTier)}
                  className="text-[10px] font-bold text-white bg-[#d92b3a] hover:bg-[#ec3a49] disabled:opacity-50 px-2.5 py-1 rounded-full flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>{t(lang, 'captionsDownloadOfflineBtn')}</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isBusy || isRecordingMic}
                onClick={() => setModelTier('pro')}
                className={`px-2 py-1.5 rounded-xl border text-[10px] font-bold text-start transition-colors cursor-pointer disabled:opacity-60 ${
                  modelTier === 'pro'
                    ? 'bg-[#d92b3a]/16 border-[#f24957] text-white'
                    : 'bg-[#0e1015] border-white/10 text-neutral-400'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span>{t(lang, 'captionsModelPro')}</span>
                  {offlineCached.pro && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                </div>
                <span className="text-[9px] text-neutral-400 font-normal block mt-0.5">
                  {t(lang, 'captionsModelProDesc')}
                </span>
              </button>
              <button
                type="button"
                disabled={isBusy || isRecordingMic}
                onClick={() => setModelTier('lite')}
                className={`px-2 py-1.5 rounded-xl border text-[10px] font-bold text-start transition-colors cursor-pointer disabled:opacity-60 ${
                  modelTier === 'lite'
                    ? 'bg-[#d92b3a]/16 border-[#f24957] text-white'
                    : 'bg-[#0e1015] border-white/10 text-neutral-400'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span>{t(lang, 'captionsModelLite')}</span>
                  {offlineCached.lite && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                </div>
                <span className="text-[9px] text-neutral-400 font-normal block mt-0.5">
                  {t(lang, 'captionsModelLiteDesc')}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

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

      {/* Source Language Selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-neutral-300 flex items-center gap-1.5">
          <Languages className="w-3.5 h-3.5 text-[#f24957]" />
          <span>{t(lang, 'captionsLangLabel')}</span>
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {SPEECH_LANGS.map((item) => (
            <button
              key={item.code}
              type="button"
              disabled={isRecordingMic || isBusy}
              onClick={() => setSpeechLang(item.code)}
              className={`min-h-[32px] px-2 rounded-xl border text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-60 truncate ${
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

      {/* Translate To Selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-neutral-300 flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-[#22d3ee]" />
          <span>{t(lang, 'captionsTranslateToLabel')}</span>
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {TARGET_LANGS.map((item) => (
            <button
              key={item.code}
              type="button"
              disabled={isRecordingMic || isBusy}
              onClick={() => setTargetLang(item.code)}
              className={`min-h-[32px] px-2 rounded-xl border text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-60 truncate ${
                targetLang === item.code
                  ? 'bg-[#22d3ee]/16 border-[#22d3ee] text-[#22d3ee] font-semibold'
                  : 'bg-[#181b23] border-white/10 text-neutral-300 hover:border-white/25'
              }`}
            >
              {lang === 'ar' ? item.labelAr : item.labelEn}
            </button>
          ))}
        </div>
      </div>

      {/* Caption Visual Style Picker (Reusing Arabic/Latin Text Overlay Presets) */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-neutral-300 block">
          {t(lang, 'captionsStyleLabel')}
        </span>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {CAPTION_STYLE_CARDS.map((card) => {
            const active = captionStyle === card.id;
            return (
              <button
                key={card.id}
                type="button"
                disabled={isRecordingMic || isBusy}
                onClick={() => setCaptionStyle(card.id)}
                className={`min-w-[92px] px-2 py-2 rounded-xl border flex flex-col items-center gap-1.5 shrink-0 cursor-pointer transition-all disabled:opacity-60 ${
                  active
                    ? 'bg-[#f24957]/14 border-[#f24957] ring-1 ring-[#f24957]/40'
                    : 'bg-[#141720] border-white/10 hover:border-white/25'
                }`}
              >
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap"
                  style={{
                    background: card.bg,
                    color: card.color,
                    border: card.border,
                    textShadow: card.shadow,
                  }}
                >
                  {lang === 'ar' ? card.sampleAr : card.sampleEn}
                </span>
                <span
                  className={`text-[9px] font-semibold truncate max-w-full ${
                    active ? 'text-[#f24957]' : 'text-neutral-400'
                  }`}
                >
                  {lang === 'ar' ? card.labelAr : card.labelEn}
                </span>
              </button>
            );
          })}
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
          {/* Timeline Video/Audio Clip or Full Timeline Mix Selector */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-neutral-300 block">
              {t(lang, 'captionsSelectClip')}
            </span>

            {transcribableClips.length > 0 ? (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                {transcribableClips.length > 1 && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setTargetClipId(FULL_TIMELINE_ID)}
                    className={`w-full px-2.5 py-2 rounded-xl border text-start flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      targetClipId === FULL_TIMELINE_ID
                        ? 'bg-[#22d3ee]/14 border-[#22d3ee] text-white'
                        : 'bg-[#181b23] border-white/10 text-neutral-300 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Layers className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
                      <span className="text-xs font-bold truncate">
                        {t(lang, 'captionsScopeFullTimeline')}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono-tabular text-[#22d3ee] shrink-0">
                      {transcribableClips.length}
                    </span>
                  </button>
                )}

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
                  : phase === 'translating'
                  ? t(lang, 'captionsTranslating')
                  : phase === 'transcribing'
                  ? providerCfg.provider === 'offline_whisper'
                    ? t(lang, 'captionsLocalTranscribing')
                    : t(lang, 'captionsTranscribing')
                  : t(lang, 'captionsExtractBtn')}
              </span>
            </button>
          )}

          {/* Direct Phone Gallery Picker */}
          <input
            ref={directFileInputRef}
            type="file"
            accept="video/*,audio/*"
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

          <div className="relative">
            <textarea
              rows={compact ? 2 : 3}
              dir={isRtlCaptionOutput(targetLang, speechLang, manualText) ? 'rtl' : 'ltr'}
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

      {/* Progress Bar (Extraction / BYOK AI / Offline Whisper Download & Transcription) */}
      {((isBusy && localProgress) || bgDownload.active) && (() => {
        const activeStage = bgDownload.active ? bgDownload.stage : localProgress?.stage || 'loading';
        const pct = bgDownload.active ? bgDownload.progress : localProgress?.progress || 0;
        const loadedBytes = bgDownload.active ? bgDownload.loadedBytes : localProgress?.loadedBytes || 0;
        const totalBytes = bgDownload.active ? bgDownload.totalBytes : localProgress?.totalBytes || 0;
        const remainingBytes = bgDownload.active
          ? bgDownload.remainingBytes
          : localProgress?.remainingBytes ?? Math.max(0, totalBytes - loadedBytes);
        const isDownloading = activeStage === 'downloading';
        const isTranscribing = activeStage === 'transcribing';

        return (
          <div className="rounded-xl bg-[#151821] border border-[#f24957]/35 px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-neutral-100 font-semibold truncate">
                {phase === 'translating'
                  ? t(lang, 'captionsTranslating')
                  : isTranscribing
                  ? providerCfg.provider === 'offline_whisper'
                    ? t(lang, 'captionsLocalTranscribing')
                    : t(lang, 'captionsTranscribing')
                  : isDownloading
                  ? t(lang, 'captionsDownloadingEngine')
                  : t(lang, 'captionsLoadingFromCache')}
              </span>
              <span dir="ltr" className="font-mono-tabular text-[#f24957] font-extrabold shrink-0">
                {isDownloading ? `${pct}%` : '...'}
              </span>
            </div>

            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-[#d92b3a] via-[#f24957] to-[#ff7b86] transition-all duration-200 ${
                  !isDownloading ? 'animate-pulse w-full' : ''
                }`}
                style={!isDownloading ? undefined : { width: `${Math.max(4, pct)}%` }}
              />
            </div>

            {isDownloading && totalBytes > 0 && (
              <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-300">
                <span dir="ltr" className="font-mono-tabular font-semibold text-white">
                  {formatBytesMB(loadedBytes)} / {formatBytesMB(totalBytes)}
                </span>
                <span className="font-mono-tabular text-amber-300 font-semibold">
                  {t(lang, 'downloadRemaining')}: <span dir="ltr">{formatBytesMB(remainingBytes)}</span>
                </span>
              </div>
            )}

            {isDownloading && (
              <div className="text-[10px] text-neutral-400 leading-snug flex items-center gap-1.5">
                <HardDrive className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>{t(lang, 'downloadBackgroundNote')}</span>
              </div>
            )}
          </div>
        );
      })()}

      {errorMsg && (
        <div className="space-y-2 text-[11px] text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2.5">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
          {(showMissingKeyCta || (showOfflineFallbackCta && providerCfg.provider !== 'offline_whisper')) && (
            <div className="flex gap-1.5">
              {showMissingKeyCta && (
                <button
                  type="button"
                  onClick={openProviderKeyModal}
                  className="flex-1 min-h-[32px] px-2 rounded-lg bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{t(lang, 'captionsOpenKeyModalBtn')}</span>
                </button>
              )}
              {showOfflineFallbackCta && providerCfg.provider !== 'offline_whisper' && (
                <button
                  type="button"
                  onClick={() => updateProvider('offline_whisper')}
                  className="flex-1 min-h-[32px] px-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <WifiOff className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t(lang, 'captionsSwitchOfflineBtn')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center gap-2 text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {captionSegments.length > 0 && targetLang !== 'none' && (
        <button
          type="button"
          disabled={isBusy || isRecordingMic}
          onClick={() => void handleTranslateExistingSegments()}
          className="w-full min-h-[40px] px-3 rounded-xl bg-[#22d3ee]/14 hover:bg-[#22d3ee]/22 border border-[#22d3ee]/40 text-[#22d3ee] font-bold text-[11px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
        >
          {phase === 'translating' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Globe className="w-3.5 h-3.5" />
          )}
          <span>{t(lang, 'captionsTranslateNowBtn')}</span>
        </button>
      )}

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
              const segDir =
                seg.direction || (/[\u0600-\u06FF]/.test(seg.text) ? 'rtl' : 'ltr');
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
                    dir={segDir}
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

      {/* Clean BYOK API Provider & Key Modal Dialog */}
      {showKeyModal && (
        <div
          className="fixed inset-0 z-[140] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowKeyModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#13151d] border border-white/12 shadow-2xl p-4 space-y-3.5 text-start"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#d92b3a]/20 text-[#f24957] flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-xs font-extrabold text-white truncate">
                    {t(lang, 'captionsModalTitle')}
                  </h4>
                  <span
                    className={`inline-block mt-0.5 text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                      modalCredentialReady
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-400'
                        : 'bg-amber-500/12 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    {modalCredentialReady
                      ? t(lang, 'captionsKeySavedBadge')
                      : t(lang, 'captionsKeyMissingBadge')}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/12 text-neutral-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['gemini_byok', t(lang, 'captionsProviderCloud')],
                  ['custom_endpoint', t(lang, 'captionsProviderCustom')],
                  ['offline_whisper', t(lang, 'captionsProviderOffline')],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setModalProviderDraft(id)}
                  className={`py-2 px-1.5 rounded-xl border text-[10px] font-bold text-center cursor-pointer transition-colors ${
                    modalProviderDraft === id
                      ? 'bg-[#d92b3a]/18 border-[#f24957] text-white'
                      : 'bg-[#0b0d12] border-white/10 text-neutral-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {modalProviderDraft === 'gemini_byok' && (
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-neutral-200 block">
                  {t(lang, 'captionsGeminiKeyLabel')}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type={showGeminiKeyPlain ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="off"
                    value={geminiKeyDraft}
                    onChange={(e) => setGeminiKeyDraft(e.target.value)}
                    placeholder={t(lang, 'captionsGeminiKeyPlaceholder')}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#0b0d12] border border-white/15 focus:border-[#f24957] focus:outline-none text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGeminiKeyPlain((v) => !v)}
                    className="w-10 h-10 rounded-xl bg-[#0b0d12] border border-white/12 text-neutral-300 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    {showGeminiKeyPlain ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {modalProviderDraft === 'custom_endpoint' && (
              <div className="space-y-2">
                <div>
                  <label className="text-[11px] font-semibold text-neutral-200 block mb-1">
                    {t(lang, 'captionsServerUrlLabel')}
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={serverUrlDraft}
                    onChange={(e) => setServerUrlDraft(e.target.value)}
                    placeholder={t(lang, 'captionsServerUrlPlaceholder')}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#0b0d12] border border-white/15 focus:border-[#f24957] focus:outline-none text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-neutral-200 block mb-1">
                    {t(lang, 'captionsCustomTokenLabel')}
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    autoComplete="off"
                    value={customTokenDraft}
                    onChange={(e) => setCustomTokenDraft(e.target.value)}
                    placeholder={t(lang, 'captionsCustomTokenPlaceholder')}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#0b0d12] border border-white/15 focus:border-[#f24957] focus:outline-none text-xs text-white"
                  />
                </div>
                <p className="text-[10px] text-neutral-400 leading-relaxed">
                  {t(lang, 'captionsServerUrlHint')}
                </p>
              </div>
            )}

            <p className="text-[10px] text-neutral-400 leading-relaxed bg-[#0b0d12] border border-white/[0.06] rounded-xl px-3 py-2">
              {t(lang, 'captionsModalPrivacyNote')}
            </p>

            <div className="flex items-center gap-2 pt-1">
              {(geminiKeyDraft.trim() || customTokenDraft.trim()) && (
                <button
                  type="button"
                  onClick={handleClearKeys}
                  className="min-h-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 border border-white/10 text-rose-300 text-[11px] font-bold cursor-pointer"
                >
                  {t(lang, 'captionsClearKeyBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveProviderModal}
                className="flex-1 min-h-[40px] rounded-xl bg-[#d92b3a] hover:bg-[#ec3a49] text-white text-xs font-extrabold cursor-pointer"
              >
                {t(lang, 'captionsSaveSettings')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

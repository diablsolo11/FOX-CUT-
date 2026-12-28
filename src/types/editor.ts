export type Language = 'ar' | 'en';

export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5' | '4:3' | '3:4' | '21:9';

export type FitMode = 'cover' | 'contain';

export type CanvasBgMode = 'black' | 'blur' | 'white' | 'redfox' | 'custom';

export type TrackType = 'overlay' | 'pip' | 'video' | 'audio';

export type ClipKind = 'video' | 'image' | 'text' | 'sticker' | 'audio' | 'draw' | 'effect';

export type TransitionCategory = 'basic' | 'camera' | 'light' | 'blur';

export type TransitionType =
  | 'none'
  | 'crossfade'
  | 'fade-black'
  | 'fade-white'
  | 'flash'
  | 'flash-red'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'push'
  | 'zoom-in'
  | 'zoom-out'
  | 'wipe-right'
  | 'wipe-left'
  | 'wipe-diagonal'
  | 'circle-open'
  | 'diamond-open'
  | 'split-h'
  | 'split-v'
  | 'blinds'
  | 'blur-dissolve'
  | 'spin'
  | 'shake'
  | 'glitch';

export type MotionPreset =
  | 'none'
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'pan-up'
  | 'pan-down'
  | 'handheld';

export type TextFontFamily =
  | 'Cairo'
  | 'Tajawal'
  | 'Changa'
  | 'Amiri'
  | 'IBM Plex Sans Arabic'
  | 'Readex Pro'
  | 'Almarai'
  | 'El Messiri'
  | 'Lalezar'
  | 'Reem Kufi'
  | 'Bebas Neue'
  | 'Montserrat'
  | 'Oswald'
  | 'Playfair Display'
  | 'Poppins'
  | 'JetBrains Mono';

export type TextAnimation =
  | 'none'
  | 'fade'
  | 'pop'
  | 'slide-up'
  | 'slide-down'
  | 'typewriter'
  | 'bounce'
  | 'pulse'
  | 'glitch';

export type VoiceEffectPreset =
  | 'none'
  | 'frontman'
  | 'studio'
  | 'deep'
  | 'demon'
  | 'anonymous'
  | 'robot'
  | 'radio'
  | 'megaphone'
  | 'telephone'
  | 'echo'
  | 'stadium'
  | 'high'
  | 'whisper'
  | 'underwater'
  | 'vinyl';

export interface AudioFxSettings {
  denoise: boolean;
  denoiseStrength?: number; // 0 to 100 (voice isolation aggressiveness)
  voiceEnhance: boolean;
  bassBoost: boolean;
  voiceEffect: VoiceEffectPreset;
}

export type StickerCategory = 'trending' | 'arrows' | 'social' | 'badges' | 'emojis' | 'frames';

export type StickerType =
  // CapCut-Style Pro Vector CTA, Badges, Callouts & Frames
  | 'yt-subscribe'
  | 'tiktok-follow'
  | 'glow-arrow'
  | 'speech-bubble'
  | 'badge-new'
  | 'badge-wait'
  | 'badge-trending'
  | 'neon-frame'
  | 'cinema-frame'
  | 'polaroid-frame'
  // Social & Creator CTA
  | 'redfox'
  | 'subscribe'
  | 'like'
  | 'dislike'
  | 'bell'
  | 'verified'
  | 'heart'
  | 'comment'
  | 'share'
  | 'live'
  | 'bookmark'
  | 'eye-views'
  // Montage & Editing HUD
  | 'rec'
  | 'frame'
  | 'play-btn'
  | 'pause-btn'
  | 'clapper'
  | 'camera'
  | 'mic'
  | 'headphones'
  | 'volume-mute'
  | 'timer'
  | 'battery-low'
  | 'wifi'
  | 'red-x'
  | 'check-green'
  | 'warning'
  | 'stop-sign'
  // Arrows & Focus
  | 'arrow'
  | 'arrow-up'
  | 'arrow-down'
  | 'arrow-curved'
  | 'target'
  | 'circle-mark'
  | 'pointer-hand'
  | 'location'
  // Reactions & Viral
  | 'fire'
  | 'hot'
  | 'skull'
  | 'cool-shades'
  | 'exclamation'
  | 'question'
  | 'hundred'
  // VIP & FX
  | 'crown'
  | 'diamond'
  | 'trophy'
  | 'lightning'
  | 'sparkle'
  | 'star'
  | 'music'
  | 'rocket'
  | 'boom'
  | 'dollar'
  | 'new-tag'
  // Lightweight Emoji & Custom PNG Stickers
  | 'emoji-fire'
  | 'emoji-love'
  | 'emoji-laugh'
  | 'emoji-100'
  | 'emoji-clap'
  | 'emoji-wow'
  | 'emoji-crown'
  | 'emoji-sparkles'
  | 'custom-png';

export type SynthAudioPresetId =
  | 'maghreb-lofi'
  | 'mediterranean-groove'
  | 'vlog-upbeat'
  | 'cinema-pulse'
  | 'sfx-whoosh'
  | 'sfx-pop';

export interface ColorAdjustments {
  brightness: number;  // -100 to 100
  contrast: number;    // -100 to 100
  saturation: number;  // -100 to 100
  exposure?: number;   // -60 to 60 (default 0)
  highlights?: number; // -60 to 60 (default 0)
  shadows?: number;    // -60 to 60 (default 0)
  sharpness?: number;  // 0 to 100 (default 0)
  warmth: number;      // -100 to 100
  blur: number;        // 0 to 20
  vignette?: number;   // 0 to 100
  hue?: number;        // -180 to 180
  fade?: number;       // 0 to 60
}

export interface MediaAsset {
  id: string;
  name: string;
  nameAr?: string;
  kind: 'video' | 'image' | 'audio';
  src: string;
  mediaStorageId?: string;
  thumbnail?: string;
  duration: number;
  width?: number;
  height?: number;
  isBuiltIn?: boolean;
  synthPresetId?: SynthAudioPresetId;
  waveform?: number[];
}

export interface TextProperties {
  content: string;
  fontFamily: TextFontFamily;
  fontSize: number; // relative to 1080 height
  fontWeight: 500 | 700 | 800;
  color: string;
  backgroundColor: string;
  backgroundOpacity: number; // 0 to 1
  backgroundStyle?: 'none' | 'box' | 'pill';
  strokeColor: string;
  strokeWidth: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
  direction?: 'rtl' | 'ltr' | 'auto';
  presetId?: string;
  align: 'left' | 'center' | 'right';
  animation: TextAnimation;
  glow?: boolean;
}

export interface StickerProperties {
  stickerType: StickerType;
  label: string;
  accentColor: string;
  animation: TextAnimation;
  emoji?: string;
  customImageSrc?: string;
  mediaStorageId?: string;
}

export type MaskShape =
  | 'none'
  | 'cinema'
  | 'circle'
  | 'rect'
  | 'split-h'
  | 'split-v'
  | 'heart'
  | 'star';

export interface MaskSettings {
  shape: MaskShape;
  scale?: number; // 0.25 to 1.5
}

export interface DrawStroke {
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
}

export interface DrawProperties {
  strokes: DrawStroke[];
}

export interface TimelineClip {
  id: string;
  track: TrackType;
  laneIndex?: number; // 0-based sub-lane within track (e.g. V2=pip[0], V3=pip[1], A1=audio[0], A2=audio[1]...)
  kind: ClipKind;
  name: string;
  assetId?: string;
  mediaStorageId?: string;
  src?: string;
  thumbnail?: string;
  synthPresetId?: SynthAudioPresetId;
  waveform?: number[];

  // Timeline placement (seconds)
  start: number;
  duration: number;
  trimStart: number;
  mediaDuration: number;

  // Playback & Audio
  speed: number;    // 0.25 to 4
  volume: number;   // 0 to 2 (0% - 200%)
  muted: boolean;
  fadeIn: number;   // seconds
  fadeOut: number;  // seconds
  audioFx?: AudioFxSettings;
  reversed?: boolean;
  beats?: number[]; // relative seconds from clip start

  // Transform (normalized x, y where 0.5, 0.5 is center)
  x: number;
  y: number;
  scale: number;    // 0.1 to 3.5
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  opacity: number;  // 0 to 1
  fitMode?: FitMode;
  canvasBg?: CanvasBgMode;
  customBgColor?: string;
  borderRadius?: number; // px for PiP rounded corners

  // Visual grading, masks, FX & transitions (video / image)
  filterId: string;
  filterIntensity?: number; // 0 to 100 (default 100)
  adjustments: ColorAdjustments;
  transitionIn: TransitionType;
  transitionDuration: number;
  motion: MotionPreset;
  effectId?: string;
  effectIntensity?: number; // 0 to 100
  mask?: MaskSettings;
  retouch?: number;         // 0 to 100
  motionBlur?: number;      // 0 to 100
  videoQualityHd?: boolean;
  stabilize?: boolean;

  crop?: CropSettings;
  chromaKey?: ChromaKeySettings;

  // Text / Sticker / Draw payloads
  text?: TextProperties;
  sticker?: StickerProperties;
  draw?: DrawProperties;
}

export interface CropSettings {
  top: number;    // 0 to 45 (%)
  right: number;  // 0 to 45 (%)
  bottom: number; // 0 to 45 (%)
  left: number;   // 0 to 45 (%)
}

export interface ChromaKeySettings {
  enabled: boolean;
  color: string;
  threshold: number; // 10 to 90
  softness: number;  // 5 to 60
}

export interface TrackSettings {
  overlay: { muted: boolean; hidden: boolean; locked: boolean };
  pip: { muted: boolean; hidden: boolean; locked: boolean };
  video: { muted: boolean; hidden: boolean; locked: boolean };
  audio: { muted: boolean; hidden: boolean; locked: boolean };
}

export interface TrackCounts {
  pip: number;     // number of overlay video lanes (V2, V3, V4...; default 1 => V2)
  audio: number;   // number of audio lanes (A1, A2, A3...; default 1 => A1)
  overlay: number; // number of text/sticker lanes (T1, T2...; default 1 => T1)
}

export interface EditorProject {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  fps: 30 | 60;
  clips: TimelineClip[];
  tracks: TrackSettings;
  trackCounts?: TrackCounts;
  coverThumbnail?: string;
  updatedAt: number;
}

export type SidebarTab =
  | 'media'
  | 'audio'
  | 'text'
  | 'captions'
  | 'filters'
  | 'transitions'
  | 'stickers';

export type FilterCategory =
  | 'featured'
  | 'cinematic'
  | 'portrait'
  | 'vintage'
  | 'moody'
  | 'bw'
  | 'nature';

export interface FilterPreset {
  id: string;
  category: FilterCategory;
  nameAr: string;
  nameEn: string;
  cssFilter: string;
  tintColor?: string;
  tintAlpha?: number;
  previewGradient: string;
}

export interface ExportOverlayAsset {
  clipId: string;
  kind?: 'text' | 'sticker';
  startTime: number;
  endTime: number;
  x: number; // normalized 0..1 center X
  y: number; // normalized 0..1 center Y
  width: number; // pixel width of exported canvas
  height: number; // pixel height of exported canvas
  pngDataUrl: string;
}

export interface ExportTransitionConfig {
  fromClipId: string;
  toClipId: string;
  type: TransitionType;
  duration: number;
  cutTime: number;
}

export interface ExportEffectSpanConfig {
  clipId: string;
  effectId: string;
  intensity: number;
  startTime: number;
  endTime: number;
}

export interface ClipExportConfig {
  clipId: string;
  track: TrackType;
  kind: ClipKind;
  startTime: number;
  endTime: number;
  trimStart: number;
  speed: number;
  volume: number; // 0..2
  muted: boolean;
  fadeIn: number; // 0..2s typical
  fadeOut: number; // 0..2s typical
  filterId?: string;
  filterIntensity?: number; // 0..100
  filterCss?: string;
  tintColor?: string;
  tintAlpha?: number;
  adjustments?: ColorAdjustments;
  effectId?: string;
  effectIntensity?: number;
  transitionIn?: TransitionType;
  transitionDuration?: number;
}

export interface ProjectExportConfig {
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: 30 | 60;
  duration: number;
  clips: ClipExportConfig[];
  textOverlays: ExportOverlayAsset[];
  stickerOverlays?: ExportOverlayAsset[];
  transitions?: ExportTransitionConfig[];
  effects?: ExportEffectSpanConfig[];
}


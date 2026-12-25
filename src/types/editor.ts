export type Language = 'ar' | 'en';

export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5';

export type TrackType = 'overlay' | 'video' | 'audio';

export type ClipKind = 'video' | 'image' | 'text' | 'sticker' | 'audio';

export type TransitionType =
  | 'none'
  | 'crossfade'
  | 'fade-black'
  | 'slide-left'
  | 'zoom-in'
  | 'wipe-right';

export type MotionPreset =
  | 'none'
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right';

export type TextAnimation = 'none' | 'fade' | 'pop' | 'slide-up' | 'typewriter';

export type StickerType =
  | 'location'
  | 'rec'
  | 'subscribe'
  | 'arrow'
  | 'heart'
  | 'star'
  | 'frame';

export type SynthAudioPresetId =
  | 'maghreb-lofi'
  | 'mediterranean-groove'
  | 'vlog-upbeat'
  | 'cinema-pulse'
  | 'sfx-whoosh'
  | 'sfx-pop';

export interface ColorAdjustments {
  brightness: number; // -100 to 100
  contrast: number;   // -100 to 100
  saturation: number; // -100 to 100
  warmth: number;     // -100 to 100
  blur: number;       // 0 to 20
}

export interface MediaAsset {
  id: string;
  name: string;
  nameAr?: string;
  kind: 'video' | 'image' | 'audio';
  src: string;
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
  fontFamily: 'Cairo' | 'IBM Plex Sans Arabic' | 'JetBrains Mono';
  fontSize: number; // relative to 1080 height
  fontWeight: 500 | 700 | 800;
  color: string;
  backgroundColor: string;
  backgroundOpacity: number; // 0 to 1
  strokeColor: string;
  strokeWidth: number;
  align: 'left' | 'center' | 'right';
  animation: TextAnimation;
}

export interface StickerProperties {
  stickerType: StickerType;
  label: string;
  accentColor: string;
  animation: TextAnimation;
}

export interface TimelineClip {
  id: string;
  track: TrackType;
  kind: ClipKind;
  name: string;
  assetId?: string;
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

  // Transform (normalized x, y where 0.5, 0.5 is center)
  x: number;
  y: number;
  scale: number;    // 0.1 to 3
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  opacity: number;  // 0 to 1

  // Visual grading & transitions (video / image)
  filterId: string;
  adjustments: ColorAdjustments;
  transitionIn: TransitionType;
  transitionDuration: number;
  motion: MotionPreset;

  // Text / Sticker payloads
  text?: TextProperties;
  sticker?: StickerProperties;
}

export interface TrackSettings {
  overlay: { muted: boolean; hidden: boolean; locked: boolean };
  video: { muted: boolean; hidden: boolean; locked: boolean };
  audio: { muted: boolean; hidden: boolean; locked: boolean };
}

export interface EditorProject {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  fps: 30 | 60;
  clips: TimelineClip[];
  tracks: TrackSettings;
  updatedAt: number;
}

export type SidebarTab =
  | 'media'
  | 'audio'
  | 'text'
  | 'filters'
  | 'transitions'
  | 'stickers';

export interface FilterPreset {
  id: string;
  nameAr: string;
  nameEn: string;
  cssFilter: string;
  tintColor?: string;
  tintAlpha?: number;
  previewGradient: string;
}

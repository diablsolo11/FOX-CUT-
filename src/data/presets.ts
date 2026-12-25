import {
  ColorAdjustments,
  EditorProject,
  FilterPreset,
  Language,
  MediaAsset,
  StickerType,
  SynthAudioPresetId,
  TextProperties,
  TimelineClip,
  TransitionType,
} from '../types/editor';

export const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  blur: 0,
};

function generateSeededWaveform(seed: number, length = 64, energy = 0.8): number[] {
  const arr: number[] = [];
  let s = seed;
  for (let i = 0; i < length; i++) {
    s = (s * 16807) % 2147483647;
    const rand = (s - 1) / 2147483646;
    const beat = i % 4 === 0 ? 0.35 : i % 2 === 0 ? 0.15 : 0;
    arr.push(Math.min(1, Math.max(0.12, (rand * 0.65 + beat) * energy)));
  }
  return arr;
}

export const STARTER_VISUAL_ASSETS: MediaAsset[] = [
  {
    id: 'asset-casbah',
    name: 'Casbah Golden Hour',
    nameAr: 'القصبة وقت الغروب',
    kind: 'image',
    src: '/src/assets/images/clip_casbah_sunset_1798156176680.jpg',
    thumbnail: '/src/assets/images/clip_casbah_sunset_1798156176680.jpg',
    duration: 4.5,
    width: 1920,
    height: 1080,
    isBuiltIn: true,
  },
  {
    id: 'asset-sahara',
    name: 'Sahara Dunes Dusk',
    nameAr: 'كثبان الصحراء الذهبية',
    kind: 'image',
    src: '/src/assets/images/clip_sahara_dunes_1798156177370.jpg',
    thumbnail: '/src/assets/images/clip_sahara_dunes_1798156177370.jpg',
    duration: 4.5,
    width: 1920,
    height: 1080,
    isBuiltIn: true,
  },
  {
    id: 'asset-coffee',
    name: 'Morning Espresso Craft',
    nameAr: 'قهوة الصباح',
    kind: 'image',
    src: '/src/assets/images/clip_coffee_craft_1798156177702.jpg',
    thumbnail: '/src/assets/images/clip_coffee_craft_1798156177702.jpg',
    duration: 4,
    width: 1920,
    height: 1080,
    isBuiltIn: true,
  },
  {
    id: 'asset-night-drive',
    name: 'Coastal Blue Hour',
    nameAr: 'الطريق الساحلي ليلاً',
    kind: 'image',
    src: '/src/assets/images/clip_night_drive_1798156178487.jpg',
    thumbnail: '/src/assets/images/clip_night_drive_1798156178487.jpg',
    duration: 4.5,
    width: 1920,
    height: 1080,
    isBuiltIn: true,
  },
];

export interface BuiltInAudioAsset extends MediaAsset {
  category: 'music' | 'sfx';
  bpm?: number;
  synthPresetId: SynthAudioPresetId;
}

export const BUILTIN_AUDIO_ASSETS: BuiltInAudioAsset[] = [
  {
    id: 'audio-maghreb-lofi',
    name: 'Maghreb Lo-Fi Chill',
    nameAr: 'إيقاع لو-فاي هادئ',
    kind: 'audio',
    category: 'music',
    src: 'synth:maghreb-lofi',
    duration: 17.5,
    bpm: 92,
    isBuiltIn: true,
    synthPresetId: 'maghreb-lofi',
    waveform: generateSeededWaveform(101, 72, 0.85),
  },
  {
    id: 'audio-med-groove',
    name: 'Mediterranean Breeze',
    nameAr: 'نسيم المتوسط',
    kind: 'audio',
    category: 'music',
    src: 'synth:mediterranean-groove',
    duration: 16,
    bpm: 108,
    isBuiltIn: true,
    synthPresetId: 'mediterranean-groove',
    waveform: generateSeededWaveform(207, 72, 0.92),
  },
  {
    id: 'audio-vlog-upbeat',
    name: 'Upbeat Travel Vlog',
    nameAr: 'فلوق سفر حماسي',
    kind: 'audio',
    category: 'music',
    src: 'synth:vlog-upbeat',
    duration: 16,
    bpm: 120,
    isBuiltIn: true,
    synthPresetId: 'vlog-upbeat',
    waveform: generateSeededWaveform(309, 72, 0.98),
  },
  {
    id: 'audio-cinema-pulse',
    name: 'Deep Cinema Pulse',
    nameAr: 'نبض سينمائي عميق',
    kind: 'audio',
    category: 'music',
    src: 'synth:cinema-pulse',
    duration: 18,
    bpm: 84,
    isBuiltIn: true,
    synthPresetId: 'cinema-pulse',
    waveform: generateSeededWaveform(419, 72, 0.78),
  },
  {
    id: 'sfx-whoosh',
    name: 'Transition Whoosh',
    nameAr: 'صوت انتقال هوائي',
    kind: 'audio',
    category: 'sfx',
    src: 'synth:sfx-whoosh',
    duration: 1.2,
    isBuiltIn: true,
    synthPresetId: 'sfx-whoosh',
    waveform: [0.1, 0.2, 0.45, 0.8, 1, 0.85, 0.5, 0.25, 0.12, 0.08],
  },
  {
    id: 'sfx-pop',
    name: 'Caption Pop',
    nameAr: 'نقرة ظهور نص',
    kind: 'audio',
    category: 'sfx',
    src: 'synth:sfx-pop',
    duration: 0.6,
    isBuiltIn: true,
    synthPresetId: 'sfx-pop',
    waveform: [0.2, 0.95, 0.6, 0.25, 0.12, 0.06],
  },
];

export const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'none',
    nameAr: 'الأصلي',
    nameEn: 'Original',
    cssFilter: 'none',
    previewGradient: 'linear-gradient(135deg, #2a3140 0%, #191d24 100%)',
  },
  {
    id: 'sahara-warm',
    nameAr: 'دفء الصحراء',
    nameEn: 'Sahara Warm',
    cssFilter: 'contrast(1.08) saturate(1.22) sepia(0.18)',
    tintColor: '#ff8a3d',
    tintAlpha: 0.08,
    previewGradient: 'linear-gradient(135deg, #c26d2d 0%, #4b2c1a 100%)',
  },
  {
    id: 'teal-orange',
    nameAr: 'سينمائي أزرق وبرتقالي',
    nameEn: 'Teal & Orange',
    cssFilter: 'contrast(1.16) saturate(1.18) brightness(0.98)',
    tintColor: '#00a8a8',
    tintAlpha: 0.09,
    previewGradient: 'linear-gradient(135deg, #0d7a7d 0%, #b86228 100%)',
  },
  {
    id: 'vintage-35mm',
    nameAr: 'فيلم 35mm كلاسيكي',
    nameEn: 'Vintage 35mm',
    cssFilter: 'contrast(0.95) brightness(1.04) sepia(0.28) saturate(0.88)',
    tintColor: '#d4a373',
    tintAlpha: 0.1,
    previewGradient: 'linear-gradient(135deg, #8b6f4e 0%, #3a322a 100%)',
  },
  {
    id: 'bw-noir',
    nameAr: 'أبيض وأسود نوار',
    nameEn: 'B&W Noir',
    cssFilter: 'grayscale(1) contrast(1.28) brightness(0.95)',
    previewGradient: 'linear-gradient(135deg, #646a75 0%, #111317 100%)',
  },
  {
    id: 'vibrant-pop',
    nameAr: 'ألوان حيوية',
    nameEn: 'Vibrant Pop',
    cssFilter: 'contrast(1.1) saturate(1.42) brightness(1.04)',
    previewGradient: 'linear-gradient(135deg, #00b8a9 0%, #e06d53 100%)',
  },
  {
    id: 'golden-hour',
    nameAr: 'الساعة الذهبية',
    nameEn: 'Golden Hour',
    cssFilter: 'brightness(1.06) contrast(1.06) saturate(1.25) sepia(0.22)',
    tintColor: '#ffb703',
    tintAlpha: 0.09,
    previewGradient: 'linear-gradient(135deg, #d99b26 0%, #523914 100%)',
  },
  {
    id: 'cold-cinema',
    nameAr: 'أزرق ليلي بارد',
    nameEn: 'Cold Cinema',
    cssFilter: 'contrast(1.14) saturate(0.88) brightness(0.94)',
    tintColor: '#2563eb',
    tintAlpha: 0.12,
    previewGradient: 'linear-gradient(135deg, #214e8a 0%, #121c2e 100%)',
  },
];

export const TRANSITION_PRESETS: {
  id: TransitionType;
  labelKey: 'trNone' | 'trCrossfade' | 'trFadeBlack' | 'trSlideLeft' | 'trZoomIn' | 'trWipeRight';
}[] = [
  { id: 'none', labelKey: 'trNone' },
  { id: 'crossfade', labelKey: 'trCrossfade' },
  { id: 'fade-black', labelKey: 'trFadeBlack' },
  { id: 'slide-left', labelKey: 'trSlideLeft' },
  { id: 'zoom-in', labelKey: 'trZoomIn' },
  { id: 'wipe-right', labelKey: 'trWipeRight' },
];

export interface TextPresetTemplate {
  id: string;
  labelKey: 'addHeading' | 'addReelsCaption' | 'addLowerThird' | 'addMinimalSub' | 'addQuote';
  previewAr: string;
  previewEn: string;
  defaultY: number;
  style: Omit<TextProperties, 'content'>;
}

export const TEXT_PRESET_TEMPLATES: TextPresetTemplate[] = [
  {
    id: 'cinema-title',
    labelKey: 'addHeading',
    previewAr: 'رحلة بين البحر والصحراء',
    previewEn: 'ALGIERS TO SAHARA',
    defaultY: 0.5,
    style: {
      fontFamily: 'Cairo',
      fontSize: 78,
      fontWeight: 800,
      color: '#ffffff',
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      strokeColor: '#000000',
      strokeWidth: 0,
      align: 'center',
      animation: 'fade',
    },
  },
  {
    id: 'reels-bold',
    labelKey: 'addReelsCaption',
    previewAr: 'لحظة لا تُنسى ✨',
    previewEn: 'UNFORGETTABLE MOMENT',
    defaultY: 0.78,
    style: {
      fontFamily: 'Cairo',
      fontSize: 58,
      fontWeight: 800,
      color: '#fef08a',
      backgroundColor: '#0f1116',
      backgroundOpacity: 0.82,
      strokeColor: '#000000',
      strokeWidth: 4,
      align: 'center',
      animation: 'pop',
    },
  },
  {
    id: 'lower-third',
    labelKey: 'addLowerThird',
    previewAr: 'القصبة · الجزائر العاصمة',
    previewEn: 'Casbah · Algiers',
    defaultY: 0.84,
    style: {
      fontFamily: 'IBM Plex Sans Arabic',
      fontSize: 42,
      fontWeight: 700,
      color: '#f8fafc',
      backgroundColor: '#d92b3a',
      backgroundOpacity: 0.92,
      strokeColor: '#000000',
      strokeWidth: 0,
      align: 'center',
      animation: 'slide-up',
    },
  },
  {
    id: 'minimal-sub',
    labelKey: 'addMinimalSub',
    previewAr: 'كل مشهد يحكي قصة مختلفة',
    previewEn: 'Every frame tells a different story',
    defaultY: 0.86,
    style: {
      fontFamily: 'IBM Plex Sans Arabic',
      fontSize: 38,
      fontWeight: 500,
      color: '#ffffff',
      backgroundColor: '#000000',
      backgroundOpacity: 0.62,
      strokeColor: '#000000',
      strokeWidth: 0,
      align: 'center',
      animation: 'fade',
    },
  },
  {
    id: 'editorial-quote',
    labelKey: 'addQuote',
    previewAr: 'اصنع قصتك بأسلوبك الخاص',
    previewEn: 'Craft your story, frame by frame',
    defaultY: 0.5,
    style: {
      fontFamily: 'Cairo',
      fontSize: 54,
      fontWeight: 700,
      color: '#f8fafc',
      backgroundColor: '#111014',
      backgroundOpacity: 0.72,
      strokeColor: '#e63946',
      strokeWidth: 2,
      align: 'center',
      animation: 'typewriter',
    },
  },
];

export const STICKER_PRESETS: {
  type: StickerType;
  nameAr: string;
  nameEn: string;
  defaultLabelAr: string;
  defaultLabelEn: string;
  accentColor: string;
}[] = [
  {
    type: 'location',
    nameAr: 'موقع جغرافي',
    nameEn: 'Location Pin',
    defaultLabelAr: 'الجزائر العاصمة',
    defaultLabelEn: 'Algiers, DZ',
    accentColor: '#e63946',
  },
  {
    type: 'rec',
    nameAr: 'علامة التصوير REC',
    nameEn: 'Camera REC',
    defaultLabelAr: 'REC 4K',
    defaultLabelEn: 'REC 4K',
    accentColor: '#ef4444',
  },
  {
    type: 'subscribe',
    nameAr: 'زر المتابعة',
    nameEn: 'Follow CTA',
    defaultLabelAr: 'تابعني للمزيد',
    defaultLabelEn: 'Follow for more',
    accentColor: '#f59e0b',
  },
  {
    type: 'heart',
    nameAr: 'قلب تفاعلي',
    nameEn: 'Heart Badge',
    defaultLabelAr: 'أعجبني',
    defaultLabelEn: 'Loved',
    accentColor: '#f43f5e',
  },
  {
    type: 'star',
    nameAr: 'نجمة مميزة',
    nameEn: 'Highlight Star',
    defaultLabelAr: 'لقطة اليوم',
    defaultLabelEn: 'Top Shot',
    accentColor: '#eab308',
  },
  {
    type: 'arrow',
    nameAr: 'سهم توجيه',
    nameEn: 'Pointer Arrow',
    defaultLabelAr: 'شاهد هنا',
    defaultLabelEn: 'Look here',
    accentColor: '#38bdf8',
  },
  {
    type: 'frame',
    nameAr: 'إطار كاميرا سينمائي',
    nameEn: 'Viewfinder Frame',
    defaultLabelAr: '24 FPS · RAW',
    defaultLabelEn: '24 FPS · RAW',
    accentColor: '#e2e8f0',
  },
];

export function createBaseClip(partial: Partial<TimelineClip> & Pick<TimelineClip, 'id' | 'track' | 'kind' | 'name' | 'start' | 'duration'>): TimelineClip {
  return {
    trimStart: 0,
    mediaDuration: partial.duration,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    flipH: false,
    flipV: false,
    opacity: 1,
    filterId: 'none',
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    transitionIn: 'none',
    transitionDuration: 0.65,
    motion: 'none',
    ...partial,
  };
}

export function createStarterProject(lang: Language): EditorProject {
  const isAr = lang === 'ar';
  const clips: TimelineClip[] = [
    createBaseClip({
      id: 'clip-v1',
      track: 'video',
      kind: 'image',
      name: isAr ? 'القصبة وقت الغروب' : 'Casbah Golden Hour',
      assetId: 'asset-casbah',
      src: STARTER_VISUAL_ASSETS[0].src,
      thumbnail: STARTER_VISUAL_ASSETS[0].thumbnail,
      start: 0,
      duration: 4.5,
      mediaDuration: 20,
      filterId: 'golden-hour',
      motion: 'zoom-in',
      transitionIn: 'fade-black',
      transitionDuration: 0.6,
    }),
    createBaseClip({
      id: 'clip-v2',
      track: 'video',
      kind: 'image',
      name: isAr ? 'كثبان الصحراء الذهبية' : 'Sahara Dunes Dusk',
      assetId: 'asset-sahara',
      src: STARTER_VISUAL_ASSETS[1].src,
      thumbnail: STARTER_VISUAL_ASSETS[1].thumbnail,
      start: 4.5,
      duration: 4.5,
      mediaDuration: 20,
      filterId: 'sahara-warm',
      motion: 'pan-right',
      transitionIn: 'crossfade',
      transitionDuration: 0.75,
    }),
    createBaseClip({
      id: 'clip-v3',
      track: 'video',
      kind: 'image',
      name: isAr ? 'قهوة الصباح' : 'Morning Espresso Craft',
      assetId: 'asset-coffee',
      src: STARTER_VISUAL_ASSETS[2].src,
      thumbnail: STARTER_VISUAL_ASSETS[2].thumbnail,
      start: 9,
      duration: 4,
      mediaDuration: 20,
      filterId: 'vintage-35mm',
      motion: 'zoom-out',
      transitionIn: 'slide-left',
      transitionDuration: 0.65,
    }),
    createBaseClip({
      id: 'clip-v4',
      track: 'video',
      kind: 'image',
      name: isAr ? 'الطريق الساحلي ليلاً' : 'Coastal Blue Hour',
      assetId: 'asset-night-drive',
      src: STARTER_VISUAL_ASSETS[3].src,
      thumbnail: STARTER_VISUAL_ASSETS[3].thumbnail,
      start: 13,
      duration: 4.5,
      mediaDuration: 20,
      filterId: 'teal-orange',
      motion: 'zoom-in',
      transitionIn: 'zoom-in',
      transitionDuration: 0.7,
    }),
    createBaseClip({
      id: 'clip-t1',
      track: 'overlay',
      kind: 'text',
      name: isAr ? 'العنوان الافتتاحي' : 'Opening Title',
      start: 0.5,
      duration: 3.6,
      mediaDuration: 30,
      x: 0.5,
      y: 0.5,
      text: {
        content: isAr ? 'رحلة في ربوع الجزائر' : 'ACROSS THE MEDITERRANEAN',
        fontFamily: 'Cairo',
        fontSize: 74,
        fontWeight: 800,
        color: '#ffffff',
        backgroundColor: '#000000',
        backgroundOpacity: 0,
        strokeColor: '#000000',
        strokeWidth: 0,
        align: 'center',
        animation: 'slide-up',
      },
    }),
    createBaseClip({
      id: 'clip-s1',
      track: 'overlay',
      kind: 'sticker',
      name: isAr ? 'موقع القصبة' : 'Location Tag',
      start: 4.8,
      duration: 3.8,
      mediaDuration: 30,
      x: 0.24,
      y: 0.82,
      scale: 0.95,
      sticker: {
        stickerType: 'location',
        label: isAr ? 'الصحراء الكبرى · RED FOX' : 'Sahara Dunes · RED FOX',
        accentColor: '#e63946',
        animation: 'pop',
      },
    }),
    createBaseClip({
      id: 'clip-t2',
      track: 'overlay',
      kind: 'text',
      name: isAr ? 'ترجمة ختامية' : 'Closing Caption',
      start: 13.4,
      duration: 3.8,
      mediaDuration: 30,
      x: 0.5,
      y: 0.82,
      text: {
        content: isAr ? 'مونتاج بواسطة FoxCut · RED FOX' : 'Edited with FoxCut · RED FOX',
        fontFamily: 'IBM Plex Sans Arabic',
        fontSize: 44,
        fontWeight: 700,
        color: '#ffffff',
        backgroundColor: '#d92b3a',
        backgroundOpacity: 0.88,
        strokeColor: '#000000',
        strokeWidth: 0,
        align: 'center',
        animation: 'fade',
      },
    }),
    createBaseClip({
      id: 'clip-a1',
      track: 'audio',
      kind: 'audio',
      name: isAr ? 'إيقاع لو-فاي هادئ' : 'Maghreb Lo-Fi Chill',
      assetId: 'audio-maghreb-lofi',
      src: 'synth:maghreb-lofi',
      synthPresetId: 'maghreb-lofi',
      waveform: BUILTIN_AUDIO_ASSETS[0].waveform,
      start: 0,
      duration: 17.5,
      mediaDuration: 17.5,
      volume: 0.75,
      fadeIn: 0.8,
      fadeOut: 1.5,
    }),
  ];

  return {
    id: `proj-starter-${Date.now()}`,
    name: isAr ? 'رحلة في ربوع الجزائر' : 'Mediterranean Journey',
    aspectRatio: '9:16',
    fps: 30,
    clips,
    tracks: {
      overlay: { muted: false, hidden: false, locked: false },
      video: { muted: false, hidden: false, locked: false },
      audio: { muted: false, hidden: false, locked: false },
    },
    updatedAt: Date.now(),
  };
}

export function createBlankProject(lang: Language): EditorProject {
  return {
    id: `proj-${Date.now()}`,
    name: lang === 'ar' ? 'مشروع جديد' : 'Untitled Project',
    aspectRatio: '9:16',
    fps: 30,
    clips: [],
    tracks: {
      overlay: { muted: false, hidden: false, locked: false },
      video: { muted: false, hidden: false, locked: false },
      audio: { muted: false, hidden: false, locked: false },
    },
    updatedAt: Date.now(),
  };
}

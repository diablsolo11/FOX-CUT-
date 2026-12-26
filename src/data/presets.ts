import {
  AspectRatio,
  AudioFxSettings,
  ColorAdjustments,
  EditorProject,
  FilterPreset,
  Language,
  MaskShape,
  MediaAsset,
  StickerCategory,
  StickerType,
  SynthAudioPresetId,
  TextFontFamily,
  TextProperties,
  TimelineClip,
  TransitionType,
  VoiceEffectPreset,
} from '../types/editor';

export const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  sharpness: 0,
  warmth: 0,
  blur: 0,
  vignette: 0,
  hue: 0,
  fade: 0,
};

export const DEFAULT_AUDIO_FX: AudioFxSettings = {
  denoise: false,
  denoiseStrength: 82,
  voiceEnhance: false,
  bassBoost: false,
  voiceEffect: 'none',
};

export const VOICE_EFFECT_OPTIONS: {
  id: VoiceEffectPreset;
  nameAr: string;
  nameEn: string;
  featured?: boolean;
}[] = [
  { id: 'none', nameAr: 'أصلي', nameEn: 'Original' },
  { id: 'frontman', nameAr: '🎭 فرونت مان', nameEn: '🎭 Front Man', featured: true },
  { id: 'studio', nameAr: '🎙️ بودكاست', nameEn: '🎙️ Studio Pro' },
  { id: 'deep', nameAr: 'صوت عميق', nameEn: 'Deep Boss' },
  { id: 'demon', nameAr: 'وحش مرعب', nameEn: 'Dark Demon' },
  { id: 'anonymous', nameAr: 'مجهول هكر', nameEn: 'Anonymous' },
  { id: 'robot', nameAr: 'روبوت', nameEn: 'Robot' },
  { id: 'radio', nameAr: 'لاسلكي', nameEn: 'Walkie-Talkie' },
  { id: 'megaphone', nameAr: 'مكبر صوت', nameEn: 'Megaphone' },
  { id: 'telephone', nameAr: 'هاتف قديم', nameEn: 'Telephone' },
  { id: 'echo', nameAr: 'صدى سينما', nameEn: 'Cinema Echo' },
  { id: 'stadium', nameAr: 'ملعب كبير', nameEn: 'Stadium' },
  { id: 'high', nameAr: 'سنجاب حاد', nameEn: 'Chipmunk' },
  { id: 'whisper', nameAr: 'همس سينما', nameEn: 'Whisper' },
  { id: 'underwater', nameAr: 'تحت الماء', nameEn: 'Underwater' },
  { id: 'vinyl', nameAr: 'فنتج لو-فاي', nameEn: 'Lo-Fi Vinyl' },
];

export const ASPECT_RATIO_OPTIONS: {
  id: AspectRatio;
  labelAr: string;
  labelEn: string;
}[] = [
  { id: '9:16', labelAr: 'ريلز / تيك توك', labelEn: 'Reels / TikTok' },
  { id: '16:9', labelAr: 'يوتيوب عريض', labelEn: 'YouTube' },
  { id: '1:1', labelAr: 'مربع', labelEn: 'Square' },
  { id: '4:5', labelAr: 'إنستغرام', labelEn: 'IG Portrait' },
  { id: '4:3', labelAr: 'كلاسيك', labelEn: 'Classic' },
  { id: '3:4', labelAr: 'بورتريه', labelEn: 'Vertical' },
  { id: '21:9', labelAr: 'سينمائي', labelEn: 'Cinema' },
];

export const TEXT_FONT_OPTIONS: { id: TextFontFamily; label: string; sampleAr: string; sampleEn: string }[] = [
  { id: 'Cairo', label: 'Cairo · كايرو عصري', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Tajawal', label: 'Tajawal · تجول ناعم', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Changa', label: 'Changa · عريض قوي', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Amiri', label: 'Amiri · أميري فخم', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'IBM Plex Sans Arabic', label: 'IBM Plex · تقني', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Readex Pro', label: 'Readex Pro · أنيق', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Almarai', label: 'Almarai · المراعي', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'El Messiri', label: 'El Messiri · المسيري', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Lalezar', label: 'Lalezar · بوستر', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Reem Kufi', label: 'Reem Kufi · كوفي', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Bebas Neue', label: 'Bebas Neue · Cinema', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Montserrat', label: 'Montserrat · Modern', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Oswald', label: 'Oswald · Headline', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Playfair Display', label: 'Playfair · Luxury', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'Poppins', label: 'Poppins · Rounded', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
  { id: 'JetBrains Mono', label: 'JetBrains · Tech', sampleAr: 'RED FOX', sampleEn: 'RED FOX' },
];

export interface ArabicTextStylePreset {
  id: string;
  labelAr: string;
  labelEn: string;
  previewBg: string;
  previewBorder?: string;
  previewText: string;
  patch: Partial<import('../types/editor').TextProperties>;
}

export const ARABIC_TEXT_STYLE_PRESETS: ArabicTextStylePreset[] = [
  {
    id: 'pill-dark',
    labelAr: 'خلفية داكنة',
    labelEn: 'Dark Pill',
    previewBg: 'rgba(10, 12, 18, 0.82)',
    previewText: '#ffffff',
    patch: {
      color: '#ffffff',
      backgroundColor: '#090b10',
      backgroundOpacity: 0.78,
      backgroundStyle: 'pill',
      strokeWidth: 0,
      shadowColor: 'rgba(0,0,0,0.45)',
      shadowBlur: 10,
      shadowOffsetY: 3,
      glow: false,
      direction: 'rtl',
    },
  },
  {
    id: 'outline-bold',
    labelAr: 'حد خارجي',
    labelEn: 'Stroke Outline',
    previewBg: 'transparent',
    previewBorder: '#000000',
    previewText: '#fef08a',
    patch: {
      color: '#fef08a',
      backgroundOpacity: 0,
      backgroundStyle: 'none',
      strokeColor: '#000000',
      strokeWidth: 6,
      shadowColor: 'rgba(0,0,0,0.75)',
      shadowBlur: 8,
      shadowOffsetY: 4,
      glow: false,
      direction: 'rtl',
    },
  },
  {
    id: 'shadow-clean',
    labelAr: 'ظل احترافي',
    labelEn: 'Drop Shadow',
    previewBg: 'transparent',
    previewText: '#ffffff',
    patch: {
      color: '#ffffff',
      backgroundOpacity: 0,
      backgroundStyle: 'none',
      strokeWidth: 0,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowBlur: 18,
      shadowOffsetY: 6,
      glow: false,
      direction: 'rtl',
    },
  },
  {
    id: 'redfox-pill',
    labelAr: 'كبسولة حمراء',
    labelEn: 'Red Pill',
    previewBg: 'rgba(217, 43, 58, 0.92)',
    previewText: '#ffffff',
    patch: {
      color: '#ffffff',
      backgroundColor: '#d92b3a',
      backgroundOpacity: 0.92,
      backgroundStyle: 'pill',
      strokeWidth: 0,
      shadowColor: 'rgba(217,43,58,0.45)',
      shadowBlur: 14,
      shadowOffsetY: 4,
      glow: false,
      direction: 'rtl',
    },
  },
  {
    id: 'gold-shadow',
    labelAr: 'ذهبي فاخر',
    labelEn: 'Gold Cinema',
    previewBg: 'rgba(20, 14, 4, 0.55)',
    previewText: '#fbbf24',
    patch: {
      color: '#fbbf24',
      backgroundColor: '#120d04',
      backgroundOpacity: 0.45,
      backgroundStyle: 'pill',
      strokeColor: '#1f1305',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.85)',
      shadowBlur: 14,
      shadowOffsetY: 4,
      glow: false,
      direction: 'rtl',
    },
  },
  {
    id: 'glass-rtl',
    labelAr: 'زجاجي شفاف',
    labelEn: 'Glass Pill',
    previewBg: 'rgba(255, 255, 255, 0.18)',
    previewText: '#ffffff',
    patch: {
      color: '#ffffff',
      backgroundColor: '#1f2937',
      backgroundOpacity: 0.52,
      backgroundStyle: 'pill',
      strokeColor: '#000000',
      strokeWidth: 1,
      shadowColor: 'rgba(0,0,0,0.5)',
      shadowBlur: 10,
      shadowOffsetY: 3,
      glow: false,
      direction: 'rtl',
    },
  },
];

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
    nameAr: 'أصلي',
    nameEn: 'Original',
    cssFilter: 'none',
    previewGradient: 'linear-gradient(135deg, #2a3140 0%, #191d24 100%)',
  },
  {
    id: 'sahara-warm',
    nameAr: 'دافئ',
    nameEn: 'Warm',
    cssFilter: 'contrast(1.06) saturate(1.2) sepia(0.18) brightness(1.02)',
    tintColor: '#ff8a3d',
    tintAlpha: 0.08,
    previewGradient: 'linear-gradient(135deg, #c26d2d 0%, #4b2c1a 100%)',
  },
  {
    id: 'cold-cinema',
    nameAr: 'بارد',
    nameEn: 'Cool',
    cssFilter: 'contrast(1.1) saturate(0.9) brightness(0.97) hue-rotate(8deg)',
    tintColor: '#2563eb',
    tintAlpha: 0.12,
    previewGradient: 'linear-gradient(135deg, #214e8a 0%, #121c2e 100%)',
  },
  {
    id: 'teal-orange',
    nameAr: 'سينمائي',
    nameEn: 'Cinematic',
    cssFilter: 'contrast(1.18) saturate(1.15) brightness(0.97)',
    tintColor: '#00a8a8',
    tintAlpha: 0.09,
    previewGradient: 'linear-gradient(135deg, #0d7a7d 0%, #b86228 100%)',
  },
  {
    id: 'bw-noir',
    nameAr: 'أبيض وأسود',
    nameEn: 'B&W',
    cssFilter: 'grayscale(1) contrast(1.24) brightness(0.97)',
    previewGradient: 'linear-gradient(135deg, #646a75 0%, #111317 100%)',
  },
  {
    id: 'vintage-35mm',
    nameAr: 'فينتاج',
    nameEn: 'Vintage',
    cssFilter: 'contrast(0.94) brightness(1.04) sepia(0.32) saturate(0.86)',
    tintColor: '#d4a373',
    tintAlpha: 0.11,
    previewGradient: 'linear-gradient(135deg, #8b6f4e 0%, #3a322a 100%)',
  },
  {
    id: 'vibrant-pop',
    nameAr: 'حيوي',
    nameEn: 'Vivid',
    cssFilter: 'contrast(1.12) saturate(1.44) brightness(1.04)',
    previewGradient: 'linear-gradient(135deg, #00b8a9 0%, #e06d53 100%)',
  },
  {
    id: 'emerald-mood',
    nameAr: 'مودي غامق',
    nameEn: 'Moody',
    cssFilter: 'contrast(1.2) saturate(0.82) brightness(0.89)',
    tintColor: '#0f766e',
    tintAlpha: 0.14,
    previewGradient: 'linear-gradient(135deg, #0f766e 0%, #090d16 100%)',
  },
  {
    id: 'redfox-crimson',
    nameAr: 'RED FOX الخاص',
    nameEn: 'RED FOX Pro',
    cssFilter: 'contrast(1.22) saturate(1.25) brightness(0.96)',
    tintColor: '#e63946',
    tintAlpha: 0.14,
    previewGradient: 'linear-gradient(135deg, #d92b3a 0%, #1c0b10 100%)',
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
    id: 'cyber-neon',
    nameAr: 'نيون سايبر',
    nameEn: 'Cyber Neon',
    cssFilter: 'contrast(1.24) saturate(1.55) hue-rotate(-14deg)',
    tintColor: '#a855f7',
    tintAlpha: 0.13,
    previewGradient: 'linear-gradient(135deg, #9333ea 0%, #0ea5e9 100%)',
  },
  {
    id: 'sunset-rose',
    nameAr: 'غروب وردي',
    nameEn: 'Sunset Rose',
    cssFilter: 'brightness(1.05) contrast(1.08) saturate(1.3)',
    tintColor: '#fb7185',
    tintAlpha: 0.14,
    previewGradient: 'linear-gradient(135deg, #f43f5e 0%, #f59e0b 100%)',
  },
  {
    id: 'mocha-film',
    nameAr: 'موكا دافئ',
    nameEn: 'Mocha Film',
    cssFilter: 'contrast(1.06) sepia(0.32) brightness(0.97) saturate(0.9)',
    tintColor: '#78350f',
    tintAlpha: 0.12,
    previewGradient: 'linear-gradient(135deg, #92400e 0%, #27150a 100%)',
  },
  {
    id: 'hdr-sharp',
    nameAr: 'تباين HDR قوي',
    nameEn: 'HDR Clarity',
    cssFilter: 'contrast(1.32) saturate(1.28) brightness(1.03)',
    previewGradient: 'linear-gradient(135deg, #f97316 0%, #1e293b 100%)',
  },
  {
    id: 'bleach-bypass',
    nameAr: 'سينما حادة',
    nameEn: 'Bleach Bypass',
    cssFilter: 'contrast(1.35) saturate(0.55) brightness(0.98)',
    previewGradient: 'linear-gradient(135deg, #94a3b8 0%, #1e293b 100%)',
  },
  {
    id: 'retro-90s',
    nameAr: 'تسعينات ريترو',
    nameEn: 'Retro 90s',
    cssFilter: 'contrast(0.92) brightness(1.06) saturate(1.15) hue-rotate(12deg) sepia(0.18)',
    tintColor: '#eab308',
    tintAlpha: 0.08,
    previewGradient: 'linear-gradient(135deg, #ca8a04 0%, #3b0764 100%)',
  },
  {
    id: 'matte-fade',
    nameAr: 'مطفي هادئ',
    nameEn: 'Soft Matte',
    cssFilter: 'contrast(0.86) brightness(1.08) saturate(0.84)',
    tintColor: '#cbd5e1',
    tintAlpha: 0.08,
    previewGradient: 'linear-gradient(135deg, #64748b 0%, #334155 100%)',
  },
  {
    id: 'tokyo-night',
    nameAr: 'ليل طوكيو',
    nameEn: 'Tokyo Night',
    cssFilter: 'contrast(1.25) saturate(1.35) brightness(0.92) hue-rotate(-20deg)',
    tintColor: '#06b6d4',
    tintAlpha: 0.14,
    previewGradient: 'linear-gradient(135deg, #0891b2 0%, #312e81 100%)',
  },
  {
    id: 'desert-gold',
    nameAr: 'ذهب الصحراء',
    nameEn: 'Desert Gold',
    cssFilter: 'contrast(1.18) saturate(1.32) sepia(0.24) brightness(1.03)',
    tintColor: '#f59e0b',
    tintAlpha: 0.12,
    previewGradient: 'linear-gradient(135deg, #f59e0b 0%, #78350f 100%)',
  },
  {
    id: 'arctic-ice',
    nameAr: 'جليد أزرق',
    nameEn: 'Arctic Ice',
    cssFilter: 'contrast(1.1) brightness(1.06) saturate(0.85) hue-rotate(15deg)',
    tintColor: '#38bdf8',
    tintAlpha: 0.14,
    previewGradient: 'linear-gradient(135deg, #38bdf8 0%, #1e3a8a 100%)',
  },
  {
    id: 'velvet-purple',
    nameAr: 'بنفسجي مخملي',
    nameEn: 'Velvet Purple',
    cssFilter: 'contrast(1.18) saturate(1.22) brightness(0.95)',
    tintColor: '#8b5cf6',
    tintAlpha: 0.16,
    previewGradient: 'linear-gradient(135deg, #7c3aed 0%, #1e1b4b 100%)',
  },
  {
    id: 'kodak-portra',
    nameAr: 'كوداك بورتريه',
    nameEn: 'Kodak Portra',
    cssFilter: 'contrast(1.04) brightness(1.05) saturate(1.12) sepia(0.14)',
    tintColor: '#fbbf24',
    tintAlpha: 0.06,
    previewGradient: 'linear-gradient(135deg, #eab308 0%, #7c2d12 100%)',
  },
  {
    id: 'dark-knight',
    nameAr: 'ظلام سينمائي',
    nameEn: 'Dark Knight',
    cssFilter: 'contrast(1.4) brightness(0.86) saturate(0.75)',
    tintColor: '#1e293b',
    tintAlpha: 0.18,
    previewGradient: 'linear-gradient(135deg, #334155 0%, #020617 100%)',
  },
  {
    id: 'pastel-dream',
    nameAr: 'باستيل حالم',
    nameEn: 'Pastel Dream',
    cssFilter: 'contrast(0.9) brightness(1.12) saturate(1.15)',
    tintColor: '#f472b6',
    tintAlpha: 0.13,
    previewGradient: 'linear-gradient(135deg, #f472b6 0%, #818cf8 100%)',
  },
  {
    id: 'forest-deep',
    nameAr: 'غابة عميقة',
    nameEn: 'Deep Forest',
    cssFilter: 'contrast(1.16) saturate(1.08) brightness(0.92)',
    tintColor: '#15803d',
    tintAlpha: 0.15,
    previewGradient: 'linear-gradient(135deg, #16a34a 0%, #052e16 100%)',
  },
  {
    id: 'crimson-noir',
    nameAr: 'أحمر درامي',
    nameEn: 'Crimson Drama',
    cssFilter: 'contrast(1.32) saturate(0.8) brightness(0.92)',
    tintColor: '#dc2626',
    tintAlpha: 0.2,
    previewGradient: 'linear-gradient(135deg, #dc2626 0%, #09090b 100%)',
  },
];

export const TRANSITION_PRESETS: {
  id: TransitionType;
  labelKey:
    | 'trNone'
    | 'trCrossfade'
    | 'trFadeBlack'
    | 'trFadeWhite'
    | 'trFlashRed'
    | 'trSlideLeft'
    | 'trSlideRight'
    | 'trSlideUp'
    | 'trSlideDown'
    | 'trZoomIn'
    | 'trZoomOut'
    | 'trWipeRight'
    | 'trWipeLeft'
    | 'trWipeDiagonal'
    | 'trCircleOpen'
    | 'trDiamondOpen'
    | 'trSplitH'
    | 'trSplitV'
    | 'trBlinds'
    | 'trBlurDissolve'
    | 'trSpin'
    | 'trGlitch';
}[] = [
  { id: 'none', labelKey: 'trNone' },
  { id: 'crossfade', labelKey: 'trCrossfade' },
  { id: 'fade-white', labelKey: 'trFadeWhite' },
  { id: 'fade-black', labelKey: 'trFadeBlack' },
  { id: 'zoom-in', labelKey: 'trZoomIn' },
  { id: 'zoom-out', labelKey: 'trZoomOut' },
  { id: 'slide-left', labelKey: 'trSlideLeft' },
  { id: 'slide-right', labelKey: 'trSlideRight' },
  { id: 'flash-red', labelKey: 'trFlashRed' },
  { id: 'blur-dissolve', labelKey: 'trBlurDissolve' },
  { id: 'slide-up', labelKey: 'trSlideUp' },
  { id: 'slide-down', labelKey: 'trSlideDown' },
  { id: 'wipe-right', labelKey: 'trWipeRight' },
  { id: 'wipe-left', labelKey: 'trWipeLeft' },
  { id: 'wipe-diagonal', labelKey: 'trWipeDiagonal' },
  { id: 'circle-open', labelKey: 'trCircleOpen' },
  { id: 'diamond-open', labelKey: 'trDiamondOpen' },
  { id: 'split-h', labelKey: 'trSplitH' },
  { id: 'split-v', labelKey: 'trSplitV' },
  { id: 'blinds', labelKey: 'trBlinds' },
  { id: 'spin', labelKey: 'trSpin' },
  { id: 'glitch', labelKey: 'trGlitch' },
];

export interface TextPresetTemplate {
  id: string;
  labelKey:
    | 'addHeading'
    | 'addReelsCaption'
    | 'addRedFoxNeon'
    | 'addBreakingNews'
    | 'addLowerThird'
    | 'addMinimalSub'
    | 'addQuote'
    | 'addGoldTitle'
    | 'addGlitchTitle';
  previewAr: string;
  previewEn: string;
  defaultY: number;
  style: Omit<TextProperties, 'content'>;
}

export const TEXT_PRESET_TEMPLATES: TextPresetTemplate[] = [
  {
    id: 'cinema-title',
    labelKey: 'addHeading',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.5,
    style: {
      fontFamily: 'Cairo',
      fontSize: 82,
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
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.78,
    style: {
      fontFamily: 'Changa',
      fontSize: 64,
      fontWeight: 800,
      color: '#fef08a',
      backgroundColor: '#0f1116',
      backgroundOpacity: 0.82,
      strokeColor: '#000000',
      strokeWidth: 4,
      align: 'center',
      animation: 'bounce',
    },
  },
  {
    id: 'redfox-neon',
    labelKey: 'addRedFoxNeon',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.5,
    style: {
      fontFamily: 'Bebas Neue',
      fontSize: 86,
      fontWeight: 800,
      color: '#ff4d5a',
      backgroundColor: '#09080c',
      backgroundOpacity: 0.5,
      strokeColor: '#ffffff',
      strokeWidth: 2,
      align: 'center',
      animation: 'pulse',
      glow: true,
    },
  },
  {
    id: 'breaking-news',
    labelKey: 'addBreakingNews',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.84,
    style: {
      fontFamily: 'Cairo',
      fontSize: 52,
      fontWeight: 800,
      color: '#ffffff',
      backgroundColor: '#d92b3a',
      backgroundOpacity: 0.96,
      strokeColor: '#000000',
      strokeWidth: 0,
      align: 'center',
      animation: 'slide-up',
    },
  },
  {
    id: 'gold-luxury',
    labelKey: 'addGoldTitle',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.45,
    style: {
      fontFamily: 'Playfair Display',
      fontSize: 78,
      fontWeight: 700,
      color: '#fbbf24',
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      strokeColor: '#1f1305',
      strokeWidth: 3,
      align: 'center',
      animation: 'pop',
      glow: true,
    },
  },
  {
    id: 'glitch-pop',
    labelKey: 'addGlitchTitle',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.5,
    style: {
      fontFamily: 'Montserrat',
      fontSize: 72,
      fontWeight: 800,
      color: '#38bdf8',
      backgroundColor: '#09090b',
      backgroundOpacity: 0.65,
      strokeColor: '#f24957',
      strokeWidth: 3,
      align: 'center',
      animation: 'glitch',
      glow: true,
    },
  },
  {
    id: 'lower-third',
    labelKey: 'addLowerThird',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.84,
    style: {
      fontFamily: 'Oswald',
      fontSize: 48,
      fontWeight: 700,
      color: '#f8fafc',
      backgroundColor: '#18181b',
      backgroundOpacity: 0.9,
      strokeColor: '#f24957',
      strokeWidth: 0,
      align: 'center',
      animation: 'slide-down',
    },
  },
  {
    id: 'minimal-sub',
    labelKey: 'addMinimalSub',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.86,
    style: {
      fontFamily: 'Poppins',
      fontSize: 44,
      fontWeight: 500,
      color: '#ffffff',
      backgroundColor: '#000000',
      backgroundOpacity: 0.65,
      strokeColor: '#000000',
      strokeWidth: 0,
      align: 'center',
      animation: 'fade',
    },
  },
  {
    id: 'editorial-quote',
    labelKey: 'addQuote',
    previewAr: 'RED FOX',
    previewEn: 'RED FOX',
    defaultY: 0.5,
    style: {
      fontFamily: 'JetBrains Mono',
      fontSize: 58,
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
  category: StickerCategory;
  nameAr: string;
  nameEn: string;
  defaultLabelAr: string;
  defaultLabelEn: string;
  accentColor: string;
  emoji?: string;
}[] = [
  // Lightweight Emoji Reactions (8)
  { type: 'emoji-fire', category: 'emojis', nameAr: 'نار 🔥', nameEn: 'Fire', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f97316', emoji: '🔥' },
  { type: 'emoji-love', category: 'emojis', nameAr: 'حب 😍', nameEn: 'Love', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f43f5e', emoji: '😍' },
  { type: 'emoji-laugh', category: 'emojis', nameAr: 'ضحك 😂', nameEn: 'Laugh', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#facc15', emoji: '😂' },
  { type: 'emoji-100', category: 'emojis', nameAr: '💯 كامل', nameEn: '100', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444', emoji: '💯' },
  { type: 'emoji-clap', category: 'emojis', nameAr: 'تصفيق 👏', nameEn: 'Clap', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#fbbf24', emoji: '👏' },
  { type: 'emoji-wow', category: 'emojis', nameAr: 'صدمة 🤯', nameEn: 'Mind Blown', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#38bdf8', emoji: '🤯' },
  { type: 'emoji-crown', category: 'emojis', nameAr: 'تاج 👑', nameEn: 'Crown', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#eab308', emoji: '👑' },
  { type: 'emoji-sparkles', category: 'emojis', nameAr: 'لمعان ✨', nameEn: 'Sparkles', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#c084fc', emoji: '✨' },

  // Social & Creator CTA (12)
  { type: 'redfox', category: 'social', nameAr: 'RED FOX', nameEn: 'RED FOX', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#e63946' },
  { type: 'subscribe', category: 'social', nameAr: 'اشتراك يوتيوب', nameEn: 'Subscribe', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'like', category: 'social', nameAr: 'لايك', nameEn: 'Like', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#38bdf8' },
  { type: 'dislike', category: 'social', nameAr: 'ديسلايك', nameEn: 'Dislike', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f43f5e' },
  { type: 'bell', category: 'social', nameAr: 'جرس التنبيه', nameEn: 'Notify Bell', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f59e0b' },
  { type: 'verified', category: 'social', nameAr: 'توثيق أزرق', nameEn: 'Verified', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#3b82f6' },
  { type: 'heart', category: 'social', nameAr: 'قلب أحمر', nameEn: 'Heart', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f43f5e' },
  { type: 'comment', category: 'social', nameAr: 'تعليق', nameEn: 'Comment', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#e2e8f0' },
  { type: 'share', category: 'social', nameAr: 'مشاركة', nameEn: 'Share', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#22c55e' },
  { type: 'live', category: 'social', nameAr: 'بث مباشر', nameEn: 'Live Dot', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'bookmark', category: 'social', nameAr: 'حفظ المنشور', nameEn: 'Bookmark', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#fbbf24' },
  { type: 'eye-views', category: 'social', nameAr: 'مشاهدات', nameEn: 'Views Eye', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#38bdf8' },

  // Global Montage & Editing HUD (16)
  { type: 'rec', category: 'editing', nameAr: 'تسجيل REC', nameEn: 'Camera REC', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'frame', category: 'editing', nameAr: 'إطار كاميرا', nameEn: 'Viewfinder', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#e2e8f0' },
  { type: 'play-btn', category: 'editing', nameAr: 'زر تشغيل', nameEn: 'Play Button', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f24957' },
  { type: 'pause-btn', category: 'editing', nameAr: 'إيقاف مؤقت', nameEn: 'Pause', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f8fafc' },
  { type: 'clapper', category: 'editing', nameAr: 'كلاكيت سينما', nameEn: 'Clapperboard', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f8fafc' },
  { type: 'camera', category: 'editing', nameAr: 'كاميرا تصوير', nameEn: 'Camera', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#e2e8f0' },
  { type: 'mic', category: 'editing', nameAr: 'ميكروفون', nameEn: 'Microphone', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f24957' },
  { type: 'headphones', category: 'editing', nameAr: 'سماعات', nameEn: 'Headphones', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#c084fc' },
  { type: 'volume-mute', category: 'editing', nameAr: 'كتم الصوت', nameEn: 'Mute Audio', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'timer', category: 'editing', nameAr: 'مؤقت ساعة', nameEn: 'Stopwatch', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#38bdf8' },
  { type: 'battery-low', category: 'editing', nameAr: 'بطارية ضعيفة', nameEn: 'Low Battery', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'wifi', category: 'editing', nameAr: 'إشارة واي فاي', nameEn: 'Wi-Fi Signal', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#22c55e' },
  { type: 'check-green', category: 'editing', nameAr: 'علامة صح', nameEn: 'Checkmark', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#22c55e' },
  { type: 'red-x', category: 'editing', nameAr: 'علامة خطأ X', nameEn: 'Red Cross', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'warning', category: 'editing', nameAr: 'تحذير مهم', nameEn: 'Warning', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#facc15' },
  { type: 'stop-sign', category: 'editing', nameAr: 'توقف / ممنوع', nameEn: 'No / Ban', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },

  // Arrows & Focus Highlights (8)
  { type: 'arrow', category: 'arrows', nameAr: 'سهم يمين', nameEn: 'Arrow Right', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f24957' },
  { type: 'arrow-up', category: 'arrows', nameAr: 'سهم للأعلى', nameEn: 'Arrow Up', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#22c55e' },
  { type: 'arrow-down', category: 'arrows', nameAr: 'سهم للأسفل', nameEn: 'Arrow Down', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f59e0b' },
  { type: 'arrow-curved', category: 'arrows', nameAr: 'سهم منحني', nameEn: 'Curved Arrow', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#38bdf8' },
  { type: 'target', category: 'arrows', nameAr: 'هدف تصويب', nameEn: 'Crosshair', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'circle-mark', category: 'arrows', nameAr: 'دائرة تركيز', nameEn: 'Focus Circle', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'pointer-hand', category: 'arrows', nameAr: 'مؤشر ضغط', nameEn: 'Click Pointer', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ffffff' },
  { type: 'location', category: 'arrows', nameAr: 'دبوس موقع', nameEn: 'Location Pin', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#e63946' },

  // Viral Reactions & Emphasis (7)
  { type: 'fire', category: 'reactions', nameAr: 'نار حماس', nameEn: 'Fire Flame', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f97316' },
  { type: 'hot', category: 'reactions', nameAr: 'لهب قوي', nameEn: 'Blaze', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'skull', category: 'reactions', nameAr: 'جمجمة ضحك', nameEn: 'Skull', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f8fafc' },
  { type: 'cool-shades', category: 'reactions', nameAr: 'نظارات ثقة', nameEn: 'Thug Shades', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f8fafc' },
  { type: 'exclamation', category: 'reactions', nameAr: 'تعجب صدمة !', nameEn: 'Alert !', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },
  { type: 'question', category: 'reactions', nameAr: 'استفهام ؟', nameEn: 'Question ?', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#facc15' },
  { type: 'hundred', category: 'reactions', nameAr: '100% أسطوري', nameEn: '100 Score', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ef4444' },

  // VIP & FX Symbols (11)
  { type: 'crown', category: 'fx', nameAr: 'تاج ملكي', nameEn: 'VIP Crown', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#eab308' },
  { type: 'diamond', category: 'fx', nameAr: 'ألماسة', nameEn: 'Diamond', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#38bdf8' },
  { type: 'trophy', category: 'fx', nameAr: 'كأس بطل', nameEn: 'Trophy', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#fbbf24' },
  { type: 'lightning', category: 'fx', nameAr: 'برق طاقة', nameEn: 'Lightning', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#facc15' },
  { type: 'sparkle', category: 'fx', nameAr: 'بريق سحري', nameEn: 'Sparkle', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#c084fc' },
  { type: 'star', category: 'fx', nameAr: 'نجمة ذهبية', nameEn: 'Gold Star', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#eab308' },
  { type: 'music', category: 'fx', nameAr: 'نغمة موسيقى', nameEn: 'Music Note', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#ec4899' },
  { type: 'rocket', category: 'fx', nameAr: 'صاروخ ترند', nameEn: 'Rocket', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#f97316' },
  { type: 'boom', category: 'fx', nameAr: 'انفجار أكشن', nameEn: 'Boom Burst', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#facc15' },
  { type: 'dollar', category: 'fx', nameAr: 'دولار أرباح', nameEn: 'Dollar Cash', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#22c55e' },
  { type: 'new-tag', category: 'fx', nameAr: 'ختم مميز', nameEn: 'Starburst', defaultLabelAr: '', defaultLabelEn: '', accentColor: '#10b981' },
];

export interface VideoEffectPreset {
  id: string;
  category: 'video' | 'body' | 'photo' | 'ai';
  nameAr: string;
  nameEn: string;
  previewGradient: string;
}

export const VIDEO_EFFECT_PRESETS: VideoEffectPreset[] = [
  { id: 'none', category: 'video', nameAr: 'بدون مؤثر', nameEn: 'None', previewGradient: 'linear-gradient(135deg, #1f2430, #111318)' },
  // 6 Core Lightweight Mobile Effects
  { id: 'vignette-dark', category: 'video', nameAr: 'تعتيم الحواف', nameEn: 'Vignette', previewGradient: 'radial-gradient(circle, #475569 25%, #020617 90%)' },
  { id: 'soft-focus', category: 'video', nameAr: 'تمويه ناعم', nameEn: 'Light Blur', previewGradient: 'linear-gradient(135deg, #f472b6 0%, #312e81 100%)' },
  { id: 'chromatic-ab', category: 'video', nameAr: 'انحراف لوني', nameEn: 'Chromatic Ab.', previewGradient: 'linear-gradient(135deg, #22d3ee 0%, #1e293b 50%, #ef4444 100%)' },
  { id: 'shake', category: 'body', nameAr: 'اهتزاز كاميرا', nameEn: 'Camera Shake', previewGradient: 'linear-gradient(135deg, #e11d48 0%, #1e1b4b 100%)' },
  { id: 'slow-zoom', category: 'video', nameAr: 'زوم بطيء سينما', nameEn: 'Slow Zoom', previewGradient: 'linear-gradient(135deg, #0ea5e9 0%, #1e293b 100%)' },
  { id: 'retro-grain', category: 'photo', nameAr: 'تحبب ريترو', nameEn: 'Retro Grain', previewGradient: 'linear-gradient(135deg, #b45309 0%, #1c1917 100%)' },
  // Pro Extended Effects
  { id: 'cinema-bars', category: 'video', nameAr: 'أشرطة سينما 2.35', nameEn: 'Cinema Bars', previewGradient: 'linear-gradient(180deg, #000 18%, #334155 50%, #000 82%)' },
  { id: 'vhs', category: 'video', nameAr: 'شريط VHS قديم', nameEn: 'VHS Retro', previewGradient: 'linear-gradient(135deg, #06b6d4 0%, #db2777 100%)' },
  { id: 'glitch', category: 'video', nameAr: 'تشويش RGB غليتش', nameEn: 'RGB Glitch', previewGradient: 'linear-gradient(135deg, #ef4444 0%, #22d3ee 100%)' },
  { id: 'flash', category: 'video', nameAr: 'وميض فلاش', nameEn: 'Strobe Flash', previewGradient: 'linear-gradient(135deg, #f8fafc 0%, #475569 100%)' },
  { id: 'zoom-pulse', category: 'body', nameAr: 'نبضة إيقاع زوم', nameEn: 'Beat Zoom Pulse', previewGradient: 'linear-gradient(135deg, #f97316 0%, #7c2d12 100%)' },
  { id: 'mirror-split', category: 'body', nameAr: 'انقسام مرآة', nameEn: 'Mirror Split', previewGradient: 'linear-gradient(90deg, #3b82f6 0%, #1d4ed8 50%, #3b82f6 100%)' },
  { id: 'prism-split', category: 'photo', nameAr: 'انكسار منشور ثلاثي', nameEn: 'Prism Refraction', previewGradient: 'linear-gradient(135deg, #38bdf8 0%, #a855f7 50%, #f43f5e 100%)' },
  { id: 'film-burn', category: 'photo', nameAr: 'حرق فيلم كوداك', nameEn: 'Analog Film Burn', previewGradient: 'linear-gradient(135deg, #fb923c 0%, #dc2626 55%, #111827 100%)' },
  { id: 'polaroid-glow', category: 'photo', nameAr: 'إطار بولارويد فوري', nameEn: 'Polaroid Frame', previewGradient: 'linear-gradient(180deg, #f8fafc 12%, #475569 50%, #f8fafc 88%)' },
  { id: 'duotone-red', category: 'photo', nameAr: 'ثنائي اللون أحمر', nameEn: 'Crimson Duotone', previewGradient: 'linear-gradient(135deg, #ef4444 0%, #09090b 100%)' },
  { id: 'noir-grain', category: 'ai', nameAr: 'نوار فيلم محبب', nameEn: 'Noir Film Grain', previewGradient: 'linear-gradient(135deg, #64748b 0%, #09090b 100%)' },
  { id: 'neon-glow', category: 'ai', nameAr: 'هالة نيون متوهجة', nameEn: 'Neon Edge Glow', previewGradient: 'linear-gradient(135deg, #a855f7 0%, #06b6d4 100%)' },
  { id: 'warm-halation', category: 'ai', nameAr: 'توهج سينما دافئ', nameEn: 'Warm Halation', previewGradient: 'linear-gradient(135deg, #fb923c 0%, #be123c 100%)' },
];

export const MASK_PRESETS: { id: MaskShape; nameAr: string; nameEn: string }[] = [
  { id: 'none', nameAr: 'بدون قناع', nameEn: 'None' },
  { id: 'cinema', nameAr: 'شريط سينما', nameEn: 'Filmstrip' },
  { id: 'circle', nameAr: 'دائرة', nameEn: 'Circle' },
  { id: 'rect', nameAr: 'مستطيل ناعم', nameEn: 'Rectangle' },
  { id: 'split-h', nameAr: 'نصف أفقي', nameEn: 'Horizontal Split' },
  { id: 'split-v', nameAr: 'نصف عمودي', nameEn: 'Vertical Split' },
  { id: 'heart', nameAr: 'قلب', nameEn: 'Heart' },
  { id: 'star', nameAr: 'نجمة', nameEn: 'Star' },
];

export const BG_SWATCH_COLORS = [
  '#000000',
  '#14151a',
  '#1e293b',
  '#ffffff',
  '#d92b3a',
  '#0ea5e9',
  '#f59e0b',
  '#10b981',
  '#7c3aed',
  '#f43f5e',
];

export function createBaseClip(
  partial: Partial<TimelineClip> & Pick<TimelineClip, 'id' | 'track' | 'kind' | 'name' | 'start' | 'duration'>
): TimelineClip {
  return {
    laneIndex: 0,
    trimStart: 0,
    mediaDuration: partial.duration,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    audioFx: { ...DEFAULT_AUDIO_FX },
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    flipH: false,
    flipV: false,
    opacity: 1,
    fitMode: 'contain',
    canvasBg: 'black',
    borderRadius: 0,
    filterId: 'none',
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    transitionIn: 'none',
    transitionDuration: 0.5,
    motion: 'none',
    effectId: 'none',
    effectIntensity: 75,
    retouch: 0,
    motionBlur: 0,
    videoQualityHd: false,
    stabilize: false,
    reversed: false,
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
      filterId: 'redfox-crimson',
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
      name: isAr ? 'شارة RED FOX' : 'RED FOX Tag',
      start: 4.8,
      duration: 3.8,
      mediaDuration: 30,
      x: 0.5,
      y: 0.82,
      scale: 0.95,
      sticker: {
        stickerType: 'redfox',
        label: '',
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
        fontFamily: 'Tajawal',
        fontSize: 44,
        fontWeight: 700,
        color: '#ffffff',
        backgroundColor: '#d92b3a',
        backgroundOpacity: 0.9,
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
      pip: { muted: false, hidden: false, locked: false },
      video: { muted: false, hidden: false, locked: false },
      audio: { muted: false, hidden: false, locked: false },
    },
    trackCounts: { pip: 0, audio: 1, overlay: 1 },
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
      pip: { muted: false, hidden: false, locked: false },
      video: { muted: false, hidden: false, locked: false },
      audio: { muted: false, hidden: false, locked: false },
    },
    trackCounts: { pip: 0, audio: 1, overlay: 1 },
    updatedAt: Date.now(),
  };
}

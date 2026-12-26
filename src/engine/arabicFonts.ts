import { TextFontFamily } from '../types/editor';

export interface OfflineArabicFontSpec {
  family: Extract<TextFontFamily, 'Cairo' | 'Tajawal' | 'Almarai' | 'Amiri'>;
  files: Array<{ weight: 500 | 700 | 800; path: string }>;
  fallbackStack: string;
}

export const OFFLINE_ARABIC_FONTS: OfflineArabicFontSpec[] = [
  {
    family: 'Cairo',
    files: [
      { weight: 500, path: '/fonts/Cairo-Regular.woff2' },
      { weight: 700, path: '/fonts/Cairo-Bold.woff2' },
      { weight: 800, path: '/fonts/Cairo-ExtraBold.woff2' },
    ],
    fallbackStack: '"Cairo", "Noto Sans Arabic", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif',
  },
  {
    family: 'Tajawal',
    files: [
      { weight: 500, path: '/fonts/Tajawal-Medium.woff2' },
      { weight: 700, path: '/fonts/Tajawal-Bold.woff2' },
      { weight: 800, path: '/fonts/Tajawal-ExtraBold.woff2' },
    ],
    fallbackStack: '"Tajawal", "Noto Sans Arabic", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif',
  },
  {
    family: 'Almarai',
    files: [
      { weight: 500, path: '/fonts/Almarai-Regular.woff2' },
      { weight: 700, path: '/fonts/Almarai-Bold.woff2' },
      { weight: 800, path: '/fonts/Almarai-ExtraBold.woff2' },
    ],
    fallbackStack: '"Almarai", "Noto Sans Arabic", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif',
  },
  {
    family: 'Amiri',
    files: [
      { weight: 500, path: '/fonts/Amiri-Regular.woff2' },
      { weight: 700, path: '/fonts/Amiri-Bold.woff2' },
      { weight: 800, path: '/fonts/Amiri-Bold.woff2' },
    ],
    fallbackStack: '"Amiri", "Noto Naskh Arabic", Georgia, "Times New Roman", serif',
  },
];

const OFFLINE_FAMILY_SET = new Set<string>(OFFLINE_ARABIC_FONTS.map((f) => f.family));
let loadStarted = false;
let loadPromise: Promise<void> | null = null;
const loadedFamilies = new Set<string>();

export function isOfflineArabicFontFamily(family: string): boolean {
  return OFFLINE_FAMILY_SET.has(family);
}

export function getCanvasFontStack(family: TextFontFamily | string): string {
  const spec = OFFLINE_ARABIC_FONTS.find((f) => f.family === family);
  if (spec) return spec.fallbackStack;
  return `"${family}", "Cairo", "Noto Sans Arabic", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif`;
}

export function containsArabicText(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

export function resolveTextDirection(
  content: string,
  direction?: 'rtl' | 'ltr' | 'auto'
): 'rtl' | 'ltr' {
  if (direction === 'rtl' || direction === 'ltr') return direction;
  return containsArabicText(content) ? 'rtl' : 'ltr';
}

/**
 * Dynamically probes and registers bundled offline Arabic fonts from /fonts/*.woff2
 * via the browser FontFace API without emitting 404 warnings when optional files aren't copied yet.
 */
export function ensureOfflineArabicFontsLoaded(): Promise<void> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined' || !('fonts' in document)) {
    return Promise.resolve();
  }
  if (loadStarted && loadPromise) return loadPromise;
  loadStarted = true;

  loadPromise = (async () => {
    const tasks: Promise<void>[] = [];
    for (const spec of OFFLINE_ARABIC_FONTS) {
      for (const file of spec.files) {
        tasks.push(
          (async () => {
            try {
              const res = await fetch(file.path, { method: 'HEAD' });
              if (!res.ok) return;
              const contentType = res.headers.get('content-type') || '';
              // Guard against SPA index.html fallback responses
              if (contentType.includes('text/html')) return;
              const face = new FontFace(spec.family, `url("${file.path}") format("woff2")`, {
                weight: String(file.weight),
                style: 'normal',
                display: 'swap',
              });
              const loaded = await face.load();
              document.fonts.add(loaded);
              loadedFamilies.add(spec.family);
            } catch {
              // Offline font file not bundled yet; graceful fallback stack takes over
            }
          })()
        );
      }
    }
    await Promise.allSettled(tasks);
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  })();

  return loadPromise;
}

export function getLoadedOfflineArabicFonts(): string[] {
  return Array.from(loadedFamilies);
}

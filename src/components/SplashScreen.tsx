import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { audioEngine } from '../engine/audioSynth';
import { t } from '../i18n/translations';
import { Language } from '../types/editor';
import { RedFoxLogo } from './RedFoxLogo';

interface SplashScreenProps {
  lang: Language;
  onFinish: () => void;
}

export function SplashScreen({ lang, onFinish }: SplashScreenProps) {
  const [exiting, setExiting] = useState(false);
  const [soundPlayed, setSoundPlayed] = useState(false);
  const soundPlayedRef = useRef(false);

  const triggerIntroSound = () => {
    if (soundPlayedRef.current) return;
    const ok = audioEngine.playSplashIntroSound();
    if (ok) {
      soundPlayedRef.current = true;
      setSoundPlayed(true);
    }
  };

  useEffect(() => {
    // Try playing cinematic RED FOX intro audio immediately (works natively inside Android WebView)
    triggerIntroSound();

    // If browser blocked autoplay until first user gesture, unlock cleanly on first pointerdown
    const unlock = () => triggerIntroSound();
    window.addEventListener('pointerdown', unlock, { once: true });

    const exitTimer = window.setTimeout(() => setExiting(true), 2350);
    const doneTimer = window.setTimeout(() => onFinish(), 2750);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onFinish]);

  return (
    <div
      onClick={() => {
        triggerIntroSound();
        setExiting(true);
        window.setTimeout(onFinish, 240);
      }}
      role="presentation"
      className={`fixed inset-0 z-[100] bg-[#070609] flex flex-col items-center justify-between px-6 pt-safe pb-safe select-none overflow-hidden transition-opacity duration-350 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle dark crimson atmospheric vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(217, 43, 58, 0.2) 0%, rgba(11, 9, 14, 0.92) 55%, #060508 100%)',
        }}
      />

      {/* Top Sound Indicator Button */}
      <div className="relative z-10 w-full flex items-center justify-end pt-3">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            soundPlayedRef.current = false;
            triggerIntroSound();
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-[11px] text-neutral-300 hover:text-white cursor-pointer"
        >
          <Volume2 className={`w-3.5 h-3.5 ${soundPlayed ? 'text-[#f24957]' : 'text-neutral-400'}`} />
          <span>{t(lang, 'splashSoundOn')}</span>
        </button>
      </div>

      {/* Center Epic Animated RED FOX Logo Emblem */}
      <div className="relative z-10 flex flex-col items-center justify-center">
        {/* Strictly concentric circular container so shockwaves & orbital halo radiate from the exact center of the frameless logo */}
        <div className="relative w-44 h-44 flex items-center justify-center">
          {/* Crimson Backlight Pulse */}
          <div
            aria-hidden="true"
            className="absolute inset-0 m-auto w-52 h-52 rounded-full bg-[#d92b3a]/30 blur-3xl pointer-events-none splash-glow"
          />

          {/* Expanding Crimson Shockwave Rings (GPU transform + opacity only) */}
          <div
            aria-hidden="true"
            className="absolute inset-0 m-auto w-36 h-36 rounded-full border-2 border-[#f24957]/70 pointer-events-none splash-ring-1"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 m-auto w-36 h-36 rounded-full border border-[#ff7b54]/55 pointer-events-none splash-ring-2"
          />

          {/* Rotating Orbital Halo Ring */}
          <div
            aria-hidden="true"
            className="absolute inset-0 m-auto w-40 h-40 rounded-full pointer-events-none splash-orbit"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, rgba(242,73,87,0.85) 65deg, transparent 135deg, rgba(255,140,84,0.55) 245deg, transparent 315deg)',
              WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 1.5px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 1.5px))',
            }}
          />

          {/* Frameless RED FOX Logo centered directly inside the circular rings */}
          <RedFoxLogo className="w-32 h-32 relative z-10 drop-shadow-[0_10px_28px_rgba(242,73,87,0.55)] splash-icon-epic" />
        </div>

        {/* Animated Title Reveal */}
        <h1 className="mt-6 font-display text-4xl font-extrabold tracking-tight text-white splash-title">
          Fox<span className="text-[#f24957] drop-shadow-[0_0_18px_rgba(242,73,87,0.55)]">Cut</span>
        </h1>

        <p className="mt-1.5 text-xs text-neutral-300/90 splash-subtitle">
          {t(lang, 'splashTagline')}
        </p>

        {/* Smooth Glowing Loading Sweep */}
        <div className="mt-7 w-40 h-1 rounded-full bg-white/10 overflow-hidden" dir="ltr">
          <div className="h-full bg-gradient-to-r from-[#b91c1c] via-[#f24957] to-[#fb923c] rounded-full splash-bar" />
        </div>
      </div>

      {/* Bottom Creator Attribution */}
      <div className="relative z-10 pb-6 pt-4 text-center splash-footer">
        <p className="text-xs font-medium text-neutral-400 tracking-wide">
          {t(lang, 'developedByPrefix')}{' '}
          <span className="font-display font-extrabold text-[#f24957] tracking-wider drop-shadow-[0_0_12px_rgba(242,73,87,0.4)]">
            RED FOX
          </span>
        </p>
      </div>
    </div>
  );
}

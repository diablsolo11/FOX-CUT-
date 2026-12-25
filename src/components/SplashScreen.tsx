import { useEffect, useState } from 'react';
import { t } from '../i18n/translations';
import { Language } from '../types/editor';
import { RedFoxLogo } from './RedFoxLogo';

interface SplashScreenProps {
  lang: Language;
  onFinish: () => void;
}

export function SplashScreen({ lang, onFinish }: SplashScreenProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setExiting(true), 1850);
    const doneTimer = window.setTimeout(() => onFinish(), 2250);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onFinish]);

  return (
    <div
      onClick={() => {
        setExiting(true);
        window.setTimeout(onFinish, 240);
      }}
      role="presentation"
      className={`fixed inset-0 z-[100] bg-[#09080b] flex flex-col items-center justify-between px-6 pt-safe pb-safe select-none transition-opacity duration-300 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Top spacer for vertical balance */}
      <div className="h-10 shrink-0" />

      {/* Center Animated App Icon & Name */}
      <div className="flex flex-col items-center justify-center relative">
        {/* Subtle restrained crimson radial glow */}
        <div
          aria-hidden="true"
          className="absolute w-52 h-52 rounded-full bg-[#d92b3a]/18 blur-3xl pointer-events-none splash-glow"
        />

        <div className="relative w-28 h-28 rounded-[30px] bg-gradient-to-br from-[#1b1216] to-[#0e0c11] border border-[#e63946]/40 shadow-2xl flex items-center justify-center p-2 splash-icon">
          <RedFoxLogo className="w-22 h-22 rounded-full" />
        </div>

        <h1 className="mt-5 font-display text-4xl font-extrabold tracking-tight text-white splash-title">
          Fox<span className="text-[#f24957]">Cut</span>
        </h1>

        <p className="mt-1.5 text-xs text-neutral-400 splash-subtitle">
          {t(lang, 'splashTagline')}
        </p>

        {/* Subtle loading sweep bar */}
        <div className="mt-7 w-36 h-1 rounded-full bg-white/10 overflow-hidden" dir="ltr">
          <div className="h-full bg-[#e63946] rounded-full splash-bar" />
        </div>
      </div>

      {/* Bottom Creator Attribution */}
      <div className="pb-6 pt-4 text-center splash-footer">
        <p className="text-xs font-medium text-neutral-400 tracking-wide">
          {t(lang, 'developedByPrefix')}{' '}
          <span className="font-display font-extrabold text-[#f24957] tracking-wider">
            RED FOX
          </span>
        </p>
      </div>
    </div>
  );
}

import { Download } from 'lucide-react';
import { t } from '../i18n/translations';
import { Language } from '../types/editor';
import { RedFoxLogo } from './RedFoxLogo';

interface TopBarProps {
  lang: Language;
  onGoHome: () => void;
  onToggleLang: () => void;
  onOpenProjects: () => void;
  onLoadStarter: () => void;
  onOpenShortcuts: () => void;
  onSwitchToMobile: () => void;
  onOpenExport: () => void;
}

export function TopBar({
  lang,
  onGoHome,
  onToggleLang,
  onOpenProjects,
  onLoadStarter,
  onOpenShortcuts,
  onSwitchToMobile,
  onOpenExport,
}: TopBarProps) {
  return (
    <header className="h-13 shrink-0 bg-[#121015] border-b border-white/[0.08] px-5 flex items-center justify-between gap-8 select-none">
      {/* Zone 1: Single-element brand wordmark with geometric RED FOX emblem */}
      <button
        type="button"
        onClick={onGoHome}
        className="inline-flex items-center gap-2 font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
      >
        <RedFoxLogo className="w-6 h-6 shrink-0" />
        <span>
          Fox<span className="text-[#f24957]">Cut</span>
        </span>
      </button>

      {/* Zone 2: Concise single-line text navigation */}
      <nav className="flex items-center gap-6 text-[13px] font-medium text-neutral-400">
        <button
          type="button"
          onClick={onOpenProjects}
          className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          {t(lang, 'navProjects')}
        </button>
        <button
          type="button"
          onClick={onLoadStarter}
          className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          {t(lang, 'navStarter')}
        </button>
        <button
          type="button"
          onClick={onSwitchToMobile}
          className="text-[#f24957] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          {t(lang, 'modeMobile')}
        </button>
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="hidden sm:inline-block hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          {t(lang, 'navShortcuts')}
        </button>
        <button
          type="button"
          onClick={onToggleLang}
          className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 font-mono-tabular text-xs"
        >
          {lang === 'ar' ? 'EN' : 'عربي'}
        </button>
      </nav>

      {/* Zone 3: Single primary CTA */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-2 px-4 py-1.5 rounded-md bg-[#d92b3a] hover:bg-[#ec3a49] active:scale-[0.99] text-white text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t(lang, 'exportBtn')}</span>
        </button>
      </div>
    </header>
  );
}

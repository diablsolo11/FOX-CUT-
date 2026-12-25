import { FilePlus2, FolderOpen, Sparkles, Trash2, X } from 'lucide-react';
import { t } from '../i18n/translations';
import { EditorProject, Language } from '../types/editor';

interface ProjectsModalProps {
  open: boolean;
  lang: Language;
  currentProjectId: string;
  projects: EditorProject[];
  onClose: () => void;
  onOpenProject: (project: EditorProject) => void;
  onCreateBlank: () => void;
  onLoadStarter: () => void;
  onDeleteProject: (id: string) => void;
}

export function ProjectsModal({
  open,
  lang,
  currentProjectId,
  projects,
  onClose,
  onOpenProject,
  onCreateBlank,
  onLoadStarter,
  onDeleteProject,
}: ProjectsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#151820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-white">
            {t(lang, 'projectsTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                onCreateBlank();
                onClose();
              }}
              className="p-3 rounded-lg bg-[#1b1f29] hover:bg-[#232836] border border-white/[0.08] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <FilePlus2 className="w-4 h-4 text-[#f24957]" />
              <span>{t(lang, 'newBlankProject')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onLoadStarter();
                onClose();
              }}
              className="p-3 rounded-lg bg-[#1b1f29] hover:bg-[#232836] border border-white/[0.08] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>{t(lang, 'loadStarterProject')}</span>
            </button>
          </div>

          <div className="space-y-2 max-h-[280px] overflow-y-auto">
            {projects.map((p) => {
              const isCurrent = p.id === currentProjectId;
              return (
                <div
                  key={p.id}
                  className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                    isCurrent
                      ? 'bg-[#d92b3a]/14 border-[#f24957]/55'
                      : 'bg-[#100e13] border-white/[0.07]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-neutral-400 font-mono-tabular mt-0.5">
                      {p.aspectRatio} · {p.clips.length} {t(lang, 'clipsLabel')}
                      {isCurrent ? ` · ${t(lang, 'currentLabel')}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenProject(p);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-[#d92b3a] hover:text-white text-xs font-medium text-white cursor-pointer transition-colors"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{t(lang, 'openProject')}</span>
                      </button>
                    )}
                    {projects.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteProject(p.id)}
                        title={t(lang, 'deleteProject')}
                        className="w-7 h-7 rounded-md flex items-center justify-center text-neutral-400 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-neutral-500">
            {t(lang, 'savedLocallyNote')}
          </p>
        </div>
      </div>
    </div>
  );
}

interface ShortcutsModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
}

export function ShortcutsModal({ open, lang, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  const rows: [string, string][] = [
    ['Space', t(lang, 'scPlayPause')],
    ['S', t(lang, 'scSplit')],
    ['Delete / Backspace', t(lang, 'scDelete')],
    ['Ctrl + Z', t(lang, 'scUndo')],
    ['Ctrl + Y', t(lang, 'scRedo')],
    ['Ctrl + D', t(lang, 'scDuplicate')],
    ['← / →', t(lang, 'scStepFrame')],
    ['+ / -', t(lang, 'scZoom')],
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#151820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-white">
            {t(lang, 'shortcutsTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 divide-y divide-white/[0.06]">
          {rows.map(([keys, desc]) => (
            <div key={keys} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <span className="text-neutral-300">{desc}</span>
              <kbd
                dir="ltr"
                className="px-2 py-1 rounded bg-[#0c0b0e] border border-white/10 font-mono-tabular text-[11px] text-[#f24957] shrink-0"
              >
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

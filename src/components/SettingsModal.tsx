import { useEffect } from 'react';
import { Languages, X, Zap } from 'lucide-react';
import { TRANSLATIONS, type Language } from '../lib/i18n';

interface SettingsModalProps {
  open: boolean;
  lang: Language;
  animationsEnabled: boolean;
  onToggleAnimations: (enabled: boolean) => void;
  onChangeLang: (lang: Language) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  lang,
  animationsEnabled,
  onToggleAnimations,
  onChangeLang,
  onClose,
}: SettingsModalProps) {
  const t = TRANSLATIONS[lang].settings;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-[440px] bg-[#15181F] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <h2 id="settings-modal-title" className="text-sm font-bold text-white">
            {t.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={TRANSLATIONS[lang].connectModal.closeAria}
            className="p-1.5 text-[#949BA4] hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Lightning & Gaming Animations Toggle Switch */}
          <div className="flex items-center justify-between gap-4 bg-[#0E1014] border border-white/[0.08] rounded-xl p-4">
            <div className="flex items-start gap-3 min-w-0">
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                  animationsEnabled
                    ? 'bg-gradient-to-br from-[#EC4899]/20 via-[#A855F7]/20 to-[#5865F2]/20 border-[#EC4899]/40 text-[#F472B6]'
                    : 'bg-[#15181F] border-white/[0.08] text-[#949BA4]'
                }`}
              >
                <Zap className="w-4 h-4" />
              </span>
              <div className="space-y-0.5 min-w-0">
                <span className="block text-xs font-semibold text-white">{t.animationsTitle}</span>
                <p className="text-[11px] text-[#949BA4] leading-relaxed">{t.animationsDesc}</p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={animationsEnabled}
              aria-label={t.animationsTitle}
              onClick={() => onToggleAnimations(!animationsEnabled)}
              dir="ltr"
              className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EC4899] ${
                animationsEnabled
                  ? 'bg-gradient-to-r from-[#5865F2] via-[#A855F7] to-[#EC4899]'
                  : 'bg-[#2B2F3B]'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${
                  animationsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Language Switcher Row */}
          <div className="flex items-center justify-between gap-4 bg-[#0E1014] border border-white/[0.08] rounded-xl p-4">
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#15181F] border border-white/[0.08] flex items-center justify-center text-[#8C96F8] shrink-0">
                <Languages className="w-4 h-4" />
              </span>
              <div className="space-y-0.5 min-w-0">
                <span className="block text-xs font-semibold text-white">{t.languageTitle}</span>
                <p className="text-[11px] text-[#949BA4] leading-relaxed">{t.languageDesc}</p>
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#15181F] border border-white/[0.08] rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => onChangeLang('ar')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  lang === 'ar' ? 'bg-[#5865F2] text-white' : 'text-[#949BA4] hover:text-white'
                }`}
              >
                عربي
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  lang === 'en' ? 'bg-[#5865F2] text-white' : 'text-[#949BA4] hover:text-white'
                }`}
              >
                EN
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/[0.08] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {t.done}
          </button>
        </div>
      </div>
    </div>
  );
}

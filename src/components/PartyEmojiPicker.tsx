import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  Clapperboard,
  Coffee,
  FileText,
  Flame,
  Gamepad2,
  GraduationCap,
  Headphones,
  Laptop,
  Library,
  School,
  Tv,
  Users,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { PARTY_EMOJI_OPTIONS } from '../lib/presenceUtils';
import { TRANSLATIONS, type Language } from '../lib/i18n';

const EMOJI_TO_ICON: Record<string, LucideIcon> = {
  '': Users,
  '🎬': Clapperboard,
  '📹': Video,
  '📺': Tv,
  '🎓': GraduationCap,
  '🏫': School,
  '📚': Library,
  '📖': BookOpen,
  '📝': FileText,
  '💻': Laptop,
  '🧠': Brain,
  '🎧': Headphones,
  '🎮': Gamepad2,
  '☕': Coffee,
  '🔥': Flame,
  '✅': CheckCircle2,
};

export function PartyCounterIcon({
  value,
  className = 'w-3.5 h-3.5',
}: {
  value?: string;
  className?: string;
}) {
  const Icon = EMOJI_TO_ICON[(value || '').trim()] ?? Users;
  return <Icon className={className} />;
}

interface PartyEmojiPickerProps {
  value: string;
  onChange: (emoji: string) => void;
  lang?: Language;
  compact?: boolean;
  align?: 'left' | 'right';
}

export function PartyEmojiPicker({
  value,
  onChange,
  lang = 'ar',
  compact = false,
  align = 'left',
}: PartyEmojiPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const t = TRANSLATIONS[lang].partyPicker;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const currentEmoji = (value || '').trim();

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={t.changeIcon}
        aria-label={t.changeIcon}
        aria-expanded={open}
        className={
          compact
            ? 'inline-flex items-center justify-center w-5 h-5 rounded hover:bg-white/[0.12] text-[#949BA4] hover:text-white transition-colors cursor-pointer'
            : 'w-8 h-8 rounded-md bg-[#0E1014] hover:bg-[#1E222D] border border-white/[0.1] hover:border-[#5865F2] inline-flex items-center justify-center text-[#B5BAC1] hover:text-white transition-colors cursor-pointer shrink-0'
        }
      >
        <PartyCounterIcon
          value={currentEmoji}
          className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t.selectIcon}
          className={`absolute top-full mt-2 ${
            align === 'right' ? 'right-0' : 'left-0'
          } w-[220px] p-2 rounded-xl bg-[#181B22] border border-white/[0.12] shadow-2xl z-40`}
        >
          <div className="grid grid-cols-4 gap-1">
            {PARTY_EMOJI_OPTIONS.map((opt) => {
              const selected = currentEmoji === opt.emoji;
              return (
                <button
                  key={opt.emoji || 'default-users'}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  title={opt.label}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(opt.emoji);
                    setOpen(false);
                  }}
                  className={`h-10 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#5865F2]/25 border-[#5865F2] text-white'
                      : 'bg-[#111318] border-transparent hover:bg-[#232834] text-[#B5BAC1] hover:text-white'
                  }`}
                >
                  <PartyCounterIcon value={opt.emoji} className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

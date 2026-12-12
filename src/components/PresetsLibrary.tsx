import { useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Gamepad2,
  Headphones,
  Loader2,
  Play,
  Plus,
  Square,
  Trash2,
  Trophy,
  Tv,
  Upload,
} from 'lucide-react';
import type { ActivityPreset } from '../types/presence';
import {
  computeActiveDuration,
  getActivityTypeMeta,
  isImageUrl,
  isSafeDisplayUrl,
} from '../lib/presenceUtils';
import { TRANSLATIONS, type Language } from '../lib/i18n';

interface PresetsLibraryProps {
  presets: ActivityPreset[];
  activePresetId: string | null;
  activeStartedAt: number | null;
  nowMs: number;
  lang: Language;
  onActivate: (preset: ActivityPreset) => void;
  onStop: () => void;
  onEdit: (preset: ActivityPreset) => void;
  onDelete: (presetId: string) => void;
  onCreateNew: () => void;
  onExportPresets: (singlePreset?: ActivityPreset) => void;
  onImportPresets: (file: File) => Promise<void>;
}

export function PresetsLibrary({
  presets,
  activePresetId,
  activeStartedAt,
  nowMs,
  lang,
  onActivate,
  onStop,
  onEdit,
  onDelete,
  onCreateNew,
  onExportPresets,
  onImportPresets,
}: PresetsLibraryProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const t = TRANSLATIONS[lang].library;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsImporting(true);
    try {
      await onImportPresets(file);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">{t.title}</h2>
          <p className="text-xs text-[#949BA4] mt-0.5">{t.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => onExportPresets()}
            disabled={presets.length === 0}
            title={t.exportTitle}
            className="px-3.5 py-2 text-xs font-medium bg-[#15181F] hover:bg-[#1E222D] disabled:opacity-40 border border-white/[0.08] text-[#DBDEE1] hover:text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
            title={t.importTitle}
            className="px-3.5 py-2 text-xs font-medium bg-[#15181F] hover:bg-[#1E222D] disabled:opacity-60 border border-white/[0.08] text-[#DBDEE1] hover:text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isImporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8C96F8]" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{isImporting ? t.importing : t.importBtn}</span>
          </button>

          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.newPreset}</span>
          </button>
        </div>
      </div>

      {presets.length === 0 ? (
        <div className="bg-[#15181F] border border-white/[0.08] rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-white">{t.emptyTitle}</p>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onCreateNew}
              className="px-4 py-2 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t.createFirst}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-medium bg-[#1E222D] hover:bg-[#282D3B] text-[#DBDEE1] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t.importBackup}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {presets.map((preset) => {
            const isLive = activePresetId === preset.id;
            const typeMeta = getActivityTypeMeta(preset.activityType, lang);
            const duration = computeActiveDuration(
              preset,
              isLive ? activeStartedAt : null,
              nowMs,
              null,
              null,
              lang,
            );
            const hasImage =
              isImageUrl(preset.largeImage) && isSafeDisplayUrl(preset.largeImage);

            const Icon =
              preset.activityType === 3
                ? Tv
                : preset.activityType === 2
                  ? Headphones
                  : preset.activityType === 5
                    ? Trophy
                    : Gamepad2;

            return (
              <article
                key={preset.id}
                role="button"
                tabIndex={0}
                onClick={() => onEdit(preset)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onEdit(preset);
                  }
                }}
                className={`bg-[#15181F] hover:bg-[#191D26] border rounded-2xl p-4 flex flex-col justify-between gap-4 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#5865F2] ${
                  isLive
                    ? 'border-[#23A55A]/60 hover:border-[#23A55A]'
                    : 'border-white/[0.08] hover:border-[#5865F2]/50'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#1E222D] border border-white/[0.07] shrink-0 flex items-center justify-center">
                    {hasImage ? (
                      <img
                        src={preset.largeImage}
                        alt={preset.presetName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Icon className="w-5 h-5 text-[#949BA4]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-white truncate">
                        {preset.presetName}
                      </h3>
                      {isLive && (
                        <span className="text-[11px] font-semibold text-[#23A55A] whitespace-nowrap">
                          {t.runningNow}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#949BA4] truncate">
                      {preset.customHeader?.trim() || typeMeta.shortVerb} · {preset.appName}
                    </p>

                    {duration.visible && (
                      <p className="text-[11px] font-mono tabular-nums text-[#8C96F8]">
                        {duration.clockText}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isLive ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStop();
                        }}
                        className="px-3.5 py-1.5 text-xs font-semibold bg-[#DA373C] hover:bg-[#C12D32] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>{t.stop}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onActivate(preset);
                        }}
                        className="px-3.5 py-1.5 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>{t.start}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(preset);
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-[#1E222D] hover:bg-[#282D3B] text-[#DBDEE1] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#949BA4]" />
                      <span>{t.edit}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onExportPresets(preset);
                      }}
                      title={t.downloadOneTitle}
                      aria-label={t.downloadOneAria}
                      className="p-2 text-[#949BA4] hover:text-white hover:bg-white/[0.05] rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === preset.id ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(preset.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1 text-xs font-semibold bg-[#DA373C] text-white rounded-md whitespace-nowrap cursor-pointer"
                      >
                        {t.confirmDelete}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(preset.id);
                        }}
                        aria-label={t.deleteAria}
                        className="p-2 text-[#949BA4] hover:text-[#F23F43] hover:bg-white/[0.05] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}


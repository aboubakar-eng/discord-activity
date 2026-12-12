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
  ACTIVITY_TYPE_META,
  computeActiveDuration,
  isImageUrl,
  isSafeDisplayUrl,
} from '../lib/presenceUtils';

interface PresetsLibraryProps {
  presets: ActivityPreset[];
  activePresetId: string | null;
  activeStartedAt: number | null;
  nowMs: number;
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
          <h2 className="text-lg font-bold text-white">القوالب الجاهزة</h2>
          <p className="text-xs text-[#949BA4] mt-0.5">
            شغّل أي نشاط محفوظ بضغطة واحدة، أو احفظ نسخة احتياطية من قوالبك واسترجعها بأي وقت.
          </p>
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
            title="تحميل نسخة احتياطية من جميع قوالبك كملف JSON"
            className="px-3.5 py-2 text-xs font-medium bg-[#15181F] hover:bg-[#1E222D] disabled:opacity-40 border border-white/[0.08] text-[#DBDEE1] hover:text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير نسخة</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
            title="استيراد قوالب من ملف نسخة احتياطية JSON"
            className="px-3.5 py-2 text-xs font-medium bg-[#15181F] hover:bg-[#1E222D] disabled:opacity-60 border border-white/[0.08] text-[#DBDEE1] hover:text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isImporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8C96F8]" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{isImporting ? 'جاري الاستيراد...' : 'استيراد ملف'}</span>
          </button>

          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>قالب جديد</span>
          </button>
        </div>
      </div>

      {presets.length === 0 ? (
        <div className="bg-[#15181F] border border-white/[0.08] rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-white">لا توجد قوالب محفوظة بعد</p>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onCreateNew}
              className="px-4 py-2 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إنشاء أول قالب</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-medium bg-[#1E222D] hover:bg-[#282D3B] text-[#DBDEE1] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>استيراد نسخة احتياطية</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {presets.map((preset) => {
            const isLive = activePresetId === preset.id;
            const typeMeta = ACTIVITY_TYPE_META[preset.activityType] ?? ACTIVITY_TYPE_META[0];
            const duration = computeActiveDuration(
              preset,
              isLive ? activeStartedAt : null,
              nowMs,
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
                className={`bg-[#15181F] border rounded-2xl p-4 flex flex-col justify-between gap-4 transition-colors ${
                  isLive ? 'border-[#23A55A]/60' : 'border-white/[0.08] hover:border-white/[0.16]'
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
                          يعمل الآن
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
                        onClick={onStop}
                        className="px-3.5 py-1.5 text-xs font-semibold bg-[#DA373C] hover:bg-[#C12D32] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>إيقاف</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onActivate(preset)}
                        className="px-3.5 py-1.5 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>تشغيل</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEdit(preset)}
                      className="px-3 py-1.5 text-xs font-medium bg-[#1E222D] hover:bg-[#282D3B] text-[#DBDEE1] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#949BA4]" />
                      <span>تعديل</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onExportPresets(preset)}
                      title="تحميل هذا القالب كملف"
                      aria-label="تحميل القالب"
                      className="p-2 text-[#949BA4] hover:text-white hover:bg-white/[0.05] rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === preset.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDelete(preset.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1 text-xs font-semibold bg-[#DA373C] text-white rounded-md whitespace-nowrap cursor-pointer"
                      >
                        تأكيد
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(preset.id)}
                        aria-label="حذف القالب"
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


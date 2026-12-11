import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  ActivityPreset,
  ActivityTypeCode,
  StatusDisplayType,
  TimestampMode,
} from '../types/presence';
import type { EditableCardField } from './DiscordPreviewCard';
import { PartyEmojiPicker } from './PartyEmojiPicker';
import { computeActiveDuration, toDatetimeLocalValue } from '../lib/presenceUtils';

interface PresetEditorProps {
  draft: ActivityPreset;
  highlightedField: EditableCardField | null;
  defaultApplicationId: string;
  nowMs: number;
  activeStartedAt: number | null;
  onChange: (next: ActivityPreset) => void;
}

const ACTIVITY_OPTIONS: { code: ActivityTypeCode; label: string }[] = [
  { code: 0, label: 'يلعب' },
  { code: 3, label: 'يشاهد' },
  { code: 2, label: 'يستمع' },
  { code: 5, label: 'يتنافس' },
];

const TIME_MODES: { id: TimestampMode; label: string }[] = [
  { id: 'cumulative', label: 'إجمالي الوقت' },
  { id: 'now', label: 'من الآن' },
  { id: 'custom_start', label: 'من تاريخ محدد' },
  { id: 'countdown', label: 'عدّاد تنازلي' },
  { id: 'none', label: 'إخفاء' },
];

const DISPLAY_OPTIONS: { id: StatusDisplayType; label: string }[] = [
  { id: 2, label: 'السطر الأول' },
  { id: 1, label: 'السطر الثاني' },
  { id: 0, label: 'اسم التطبيق' },
];

export function PresetEditor({
  draft,
  highlightedField,
  defaultApplicationId,
  nowMs,
  activeStartedAt,
  onChange,
}: PresetEditorProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [openUrlFields, setOpenUrlFields] = useState<{
    details: boolean;
    state: boolean;
    large: boolean;
  }>({ details: false, state: false, large: false });
  const [fetchingAppName, setFetchingAppName] = useState(false);
  const [appLookupMsg, setAppLookupMsg] = useState<string | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'largeImage' | 'smallImage' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const largeFileInputRef = useRef<HTMLInputElement | null>(null);
  const smallFileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveAppId = draft.applicationId.trim() || defaultApplicationId.trim();
  const activeDisplayType: StatusDisplayType =
    draft.statusDisplayType === 0 || draft.statusDisplayType === 1 || draft.statusDisplayType === 2
      ? draft.statusDisplayType
      : 2;

  const handleFetchDiscordAppName = async (targetId?: string) => {
    const idToCheck = (targetId ?? effectiveAppId).trim();
    if (!/^\d{17,20}$/.test(idToCheck)) {
      setAppLookupMsg('أدخل معرّف تطبيق صالح (17-20 رقماً).');
      return;
    }
    setFetchingAppName(true);
    setAppLookupMsg(null);
    try {
      const resp = await fetch(`/api/rpc/app-info/${encodeURIComponent(idToCheck)}`);
      const data = (await resp.json()) as { name?: string; error?: string };
      if (!resp.ok || !data.name) {
        throw new Error(data.error || 'تعذّر جلب اسم التطبيق.');
      }
      onChange({ ...draft, appName: data.name });
      setAppLookupMsg(`تم جلب الاسم الحقيقي من ديسكورد: ${data.name}`);
    } catch (err) {
      setAppLookupMsg(err instanceof Error ? err.message : 'تعذّر جلب اسم التطبيق.');
    } finally {
      setFetchingAppName(false);
    }
  };

  const duration = computeActiveDuration(draft, activeStartedAt, nowMs);

  const handleFileUpload = async (
    slot: 'largeImage' | 'smallImage',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('حجم الصورة يجب ألا يتجاوز 5 ميغابايت.');
      return;
    }

    setUploadingSlot(slot);
    try {
      const resp = await fetch('/api/upload-image', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const data = (await resp.json()) as {
        url?: string;
        hostedPublicly?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.url) {
        throw new Error(data.error || 'تعذّر رفع الصورة.');
      }
      onChange({ ...draft, [slot]: data.url });
      if (data.hostedPublicly === false) {
        setUploadError(
          'تم حفظ الصورة للمعاينة فقط؛ تعذّر رفعها لرابط عام ليقرأها ديسكورد. أعد المحاولة أو الصق رابط صورة مباشر (https://...).',
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'تعذّر رفع الصورة.');
    } finally {
      setUploadingSlot(null);
    }
  };

  // Focus corresponding input when user clicks directly on the Discord preview card
  useEffect(() => {
    if (!highlightedField) return;
    const fieldMap: Record<EditableCardField, string> = {
      header: 'field-activityType',
      presetName: 'field-presetName',
      appName: 'field-appName',
      details: 'field-details',
      state: 'field-state',
      time: 'field-time-section',
      image: 'field-largeImage',
      buttons: 'field-buttons-section',
    };
    const el = document.getElementById(fieldMap[highlightedField]);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (el instanceof HTMLInputElement) {
        el.focus();
      }
    }
  }, [highlightedField]);

  const update = <K extends keyof ActivityPreset>(key: K, value: ActivityPreset[K]) => {
    onChange({ ...draft, [key]: value });
  };

  const applyStartHoursAgo = (hours: number) => {
    onChange({
      ...draft,
      timestampMode: 'custom_start',
      customStartIso: toDatetimeLocalValue(new Date(Date.now() - hours * 3600 * 1000)),
    });
  };

  const applyCountdownMinutes = (mins: number) => {
    onChange({
      ...draft,
      timestampMode: 'countdown',
      customEndIso: toDatetimeLocalValue(new Date(Date.now() + mins * 60 * 1000)),
    });
  };

  const handleAddButton = () => {
    if (draft.buttons.length >= 2) return;
    update('buttons', [...draft.buttons, { label: 'دخول السيرفر', url: 'https://discord.com' }]);
  };

  const handleUpdateButton = (idx: number, key: 'label' | 'url', value: string) => {
    update(
      'buttons',
      draft.buttons.map((b, i) => (i === idx ? { ...b, [key]: value } : b)),
    );
  };

  const handleRemoveButton = (idx: number) => {
    update(
      'buttons',
      draft.buttons.filter((_, i) => i !== idx),
    );
  };

  const ringIf = (field: EditableCardField) =>
    highlightedField === field ? 'ring-2 ring-[#5865F2] border-[#5865F2]' : '';

  return (
    <div className="space-y-7">
      {/* Block 1: Type, Preset Name, Details, State + Counter */}
      <section className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
          <div id="field-activityType" className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B5BAC1]">نوع النشاط في ديسكورد</label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#15181F] border border-white/[0.08] rounded-lg">
              {ACTIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => update('activityType', opt.code)}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    draft.activityType === opt.code
                      ? 'bg-[#5865F2] text-white'
                      : 'text-[#949BA4] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="field-presetName" className="block text-xs font-medium text-[#B5BAC1]">
              اسم القالب <span className="text-[#6D7380]">(للتنظيم هنا فقط)</span>
            </label>
            <input
              id="field-presetName"
              type="text"
              maxLength={64}
              value={draft.presetName}
              onChange={(e) => update('presetName', e.target.value)}
              placeholder="Week 6"
              className={`w-full px-3.5 py-2.5 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('presetName')}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="field-details" className="text-xs font-medium text-[#B5BAC1]">
                السطر الأول (الوصف)
              </label>
              <button
                type="button"
                onClick={() => setOpenUrlFields((p) => ({ ...p, details: !p.details }))}
                title="إضافة رابط قابل للضغط للسطر الأول"
                className={`text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  draft.detailsUrl?.trim() || openUrlFields.details
                    ? 'text-[#8C96F8]'
                    : 'text-[#6D7380] hover:text-[#B5BAC1]'
                }`}
              >
                <Link2 className="w-3 h-3" />
                <span>{draft.detailsUrl?.trim() ? 'رابط مضاف' : 'رابط'}</span>
              </button>
            </div>
            <input
              id="field-details"
              type="text"
              maxLength={128}
              value={draft.details}
              onChange={(e) => update('details', e.target.value)}
              placeholder="CS50's Introduction to Computer Science"
              className={`w-full px-3.5 py-2.5 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('details')}`}
            />
            {(openUrlFields.details || Boolean(draft.detailsUrl?.trim())) && (
              <input
                type="url"
                dir="ltr"
                maxLength={512}
                value={draft.detailsUrl || ''}
                onChange={(e) => update('detailsUrl', e.target.value)}
                placeholder="https://... (رابط عند الضغط على السطر الأول)"
                className="w-full px-3 py-1.5 text-xs font-mono text-left bg-[#101319] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="field-state" className="text-xs font-medium text-[#B5BAC1]">
                السطر الثاني (الحالة)
              </label>
              <button
                type="button"
                onClick={() => setOpenUrlFields((p) => ({ ...p, state: !p.state }))}
                title="إضافة رابط قابل للضغط للسطر الثاني"
                className={`text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  draft.stateUrl?.trim() || openUrlFields.state
                    ? 'text-[#8C96F8]'
                    : 'text-[#6D7380] hover:text-[#B5BAC1]'
                }`}
              >
                <Link2 className="w-3 h-3" />
                <span>{draft.stateUrl?.trim() ? 'رابط مضاف' : 'رابط'}</span>
              </button>
            </div>
            <input
              id="field-state"
              type="text"
              maxLength={128}
              value={draft.state}
              onChange={(e) => update('state', e.target.value)}
              placeholder="Week 6 · Python · lesson"
              className={`w-full px-3.5 py-2.5 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('state')}`}
            />
            {(openUrlFields.state || Boolean(draft.stateUrl?.trim())) && (
              <input
                type="url"
                dir="ltr"
                maxLength={512}
                value={draft.stateUrl || ''}
                onChange={(e) => update('stateUrl', e.target.value)}
                placeholder="https://... (رابط عند الضغط على السطر الثاني)"
                className="w-full px-3 py-1.5 text-xs font-mono text-left bg-[#101319] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
              />
            )}
          </div>

          {/* Member List Display Priority (status_display_type) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B5BAC1]">
              ما يظهر في قائمة الأعضاء
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#15181F] border border-white/[0.08] rounded-lg">
              {DISPLAY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update('statusDisplayType', opt.id)}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    activeDisplayType === opt.id
                      ? 'bg-[#262B38] text-white'
                      : 'text-[#949BA4] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Per-Preset Application ID Switcher (CustomRP / PreMiD style) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="field-appId" className="text-xs font-medium text-[#B5BAC1]">
                معرّف التطبيق (Application ID)
              </label>
              <a
                href={
                  effectiveAppId
                    ? `https://discord.com/developers/applications/${effectiveAppId}/information`
                    : 'https://discord.com/developers/applications'
                }
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-[#8C96F8] hover:text-white inline-flex items-center gap-1"
              >
                <span>بوابة ديسكورد</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="field-appId"
                type="text"
                dir="ltr"
                inputMode="numeric"
                maxLength={20}
                value={draft.applicationId}
                onChange={(e) => {
                  setAppLookupMsg(null);
                  update('applicationId', e.target.value.replace(/[^\d]/g, ''));
                }}
                placeholder={defaultApplicationId || 'تلقائي (معرّف الربط)'}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573]"
              />
              <button
                type="button"
                onClick={() => handleFetchDiscordAppName()}
                disabled={fetchingAppName || !effectiveAppId}
                title="جلب اسم التطبيق الحقيقي من ديسكورد"
                className="px-2.5 py-2 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] text-xs text-[#DBDEE1] hover:text-white disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${fetchingAppName ? 'animate-spin' : ''}`} />
                <span>جلب الاسم</span>
              </button>
            </div>
            {appLookupMsg && <p className="text-[11px] text-[#949BA4]">{appLookupMsg}</p>}
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="field-appName" className="block text-xs font-medium text-[#B5BAC1]">
              اسم التطبيق <span className="text-[#6D7380]">(يعرض في المعاينة — بدّل Application ID أو الاسم ببوابة ديسكورد لتغييره لكل قالب)</span>
            </label>
            <input
              id="field-appName"
              type="text"
              maxLength={64}
              value={draft.appName}
              onChange={(e) => update('appName', e.target.value)}
              placeholder="مثال: CS50 أو edX أو Valorant"
              className={`w-full px-3.5 py-2 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('appName')}`}
            />
          </div>
        </div>

        {/* Inline Compact Counter / Party Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#15181F] border border-white/[0.08] rounded-lg px-3.5 py-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={draft.partyEnabled}
              onClick={() => update('partyEnabled', !draft.partyEnabled)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                draft.partyEnabled
                  ? 'bg-[#5865F2] text-white'
                  : 'bg-[#1F2430] text-[#949BA4] hover:text-white'
              }`}
            >
              {draft.partyEnabled ? 'العداد مفعّل' : 'إظهار العداد / الفريق'}
            </button>
            <span className="text-xs text-[#949BA4]">مثال: (3 من 12)</span>
          </div>

          {draft.partyEnabled && (
            <div className="flex items-center gap-2 text-xs">
              <PartyEmojiPicker
                value={draft.partyEmoji || ''}
                onChange={(emoji) => update('partyEmoji', emoji)}
                align="left"
              />
              <input
                type="number"
                aria-label="العدد الحالي"
                min={1}
                max={draft.partyMax}
                value={draft.partySize}
                onChange={(e) => update('partySize', Math.max(1, Number(e.target.value) || 1))}
                className="w-16 px-2.5 py-1.5 text-center font-mono tabular-nums bg-[#0E1014] border border-white/[0.1] rounded-md text-white"
              />
              <span className="text-[#949BA4]">من</span>
              <input
                type="number"
                aria-label="الحد الأقصى"
                min={1}
                max={999}
                value={draft.partyMax}
                onChange={(e) => {
                  const max = Math.max(1, Number(e.target.value) || 1);
                  onChange({ ...draft, partyMax: max, partySize: Math.min(draft.partySize, max) });
                }}
                className="w-16 px-2.5 py-1.5 text-center font-mono tabular-nums bg-[#0E1014] border border-white/[0.1] rounded-md text-white"
              />
            </div>
          )}
        </div>
      </section>

      <div className="h-px bg-white/[0.07]" />

      {/* Block 2: Time & Duration */}
      <section
        id="field-time-section"
        className={`space-y-3.5 rounded-xl transition-shadow ${
          highlightedField === 'time' ? 'ring-2 ring-[#5865F2] p-3 -m-3' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-[#B5BAC1]">الوقت والمدة</label>
          {duration.visible && (
            <span className="text-xs text-[#23A55A] font-medium tabular-nums">
              {duration.arabicSummary}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 bg-[#15181F] border border-white/[0.08] rounded-lg">
          {TIME_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => update('timestampMode', m.id)}
              className={`py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                draft.timestampMode === m.id
                  ? 'bg-[#262B38] text-white'
                  : 'text-[#949BA4] hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {draft.timestampMode === 'cumulative' && (() => {
          const total = Math.max(0, Math.floor(Number(draft.accumulatedSeconds) || 0));
          const days = Math.floor(total / 86400);
          const hours = Math.floor((total % 86400) / 3600);
          const minutes = Math.floor((total % 3600) / 60);
          const seconds = total % 60;

          const setParts = (d: number, h: number, m: number, s: number) => {
            const safeD = Math.max(0, Math.min(36500, Math.floor(d) || 0));
            const safeH = Math.max(0, Math.min(23, Math.floor(h) || 0));
            const safeM = Math.max(0, Math.min(59, Math.floor(m) || 0));
            const safeS = Math.max(0, Math.min(59, Math.floor(s) || 0));
            update('accumulatedSeconds', safeD * 86400 + safeH * 3600 + safeM * 60 + safeS);
          };

          return (
            <div className="bg-[#15181F] border border-white/[0.08] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-end gap-2.5">
                {[
                  { label: 'أيام', val: days, max: 36500, onSet: (v: number) => setParts(v, hours, minutes, seconds) },
                  { label: 'ساعات', val: hours, max: 23, onSet: (v: number) => setParts(days, v, minutes, seconds) },
                  { label: 'دقائق', val: minutes, max: 59, onSet: (v: number) => setParts(days, hours, v, seconds) },
                  { label: 'ثواني', val: seconds, max: 59, onSet: (v: number) => setParts(days, hours, minutes, v) },
                ].map((part) => (
                  <div key={part.label} className="w-[74px] space-y-1">
                    <label className="block text-[11px] text-[#949BA4]">{part.label}</label>
                    <input
                      type="number"
                      min={0}
                      max={part.max}
                      value={part.val}
                      onChange={(e) => part.onSet(Number(e.target.value))}
                      className="w-full px-2.5 py-2 text-center text-sm font-mono tabular-nums bg-[#0E1014] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
                    />
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => update('accumulatedSeconds', 0)}
                  className="px-3 py-2 text-xs text-[#949BA4] hover:text-white bg-[#1E222D] hover:bg-[#282D3B] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>تصفير</span>
                </button>
              </div>
              <p className="text-[11px] text-[#949BA4]">
                يُحفظ وقتك تلقائياً عند الإيقاف أو إغلاق التطبيق ويكمل العد من نفس النقطة عند إعادة التشغيل.
              </p>
            </div>
          );
        })()}

        {draft.timestampMode === 'custom_start' && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="datetime-local"
              dir="ltr"
              value={draft.customStartIso}
              onChange={(e) => update('customStartIso', e.target.value)}
              className="px-3.5 py-2 text-sm font-mono bg-[#15181F] border border-white/[0.09] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'قبل ساعة', h: 1 },
                { label: 'قبل 6 ساعات', h: 6 },
                { label: 'قبل يوم', h: 24 },
                { label: 'قبل أسبوع', h: 168 },
              ].map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => applyStartHoursAgo(q.h)}
                  className="px-2.5 py-2 text-xs bg-[#15181F] hover:bg-[#1F2430] border border-white/[0.07] text-[#DBDEE1] rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {draft.timestampMode === 'countdown' && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="datetime-local"
              dir="ltr"
              value={draft.customEndIso}
              onChange={(e) => update('customEndIso', e.target.value)}
              className="px-3.5 py-2 text-sm font-mono bg-[#15181F] border border-white/[0.09] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: '30 دقيقة', m: 30 },
                { label: 'ساعة', m: 60 },
                { label: 'ساعتان', m: 120 },
              ].map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => applyCountdownMinutes(q.m)}
                  className="px-2.5 py-2 text-xs bg-[#15181F] hover:bg-[#1F2430] border border-white/[0.07] text-[#DBDEE1] rounded-lg whitespace-nowrap cursor-pointer"
                >
                  بعد {q.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="h-px bg-white/[0.07]" />

      {/* Block 3: Image */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="field-largeImage" className="text-xs font-medium text-[#B5BAC1]">
            الصورة
          </label>
          <button
            type="button"
            onClick={() => setOpenUrlFields((p) => ({ ...p, large: !p.large }))}
            title="إضافة رابط عند الضغط على الصورة"
            className={`text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer ${
              draft.largeUrl?.trim() || openUrlFields.large
                ? 'text-[#8C96F8]'
                : 'text-[#6D7380] hover:text-[#B5BAC1]'
            }`}
          >
            <Link2 className="w-3 h-3" />
            <span>{draft.largeUrl?.trim() ? 'رابط الصورة مضاف' : 'رابط عند الضغط على الصورة'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => largeFileInputRef.current?.click()}
            disabled={uploadingSlot === 'largeImage'}
            title="إرفاق صورة من جهازك"
            aria-label="إرفاق صورة من جهازك"
            className="w-11 h-11 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.1] hover:border-[#5865F2] disabled:opacity-60 flex items-center justify-center text-[#DBDEE1] hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            {uploadingSlot === 'largeImage' ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#8C96F8]" />
            ) : (
              <ImagePlus className="w-4 h-4" />
            )}
          </button>
          <input
            ref={largeFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e) => handleFileUpload('largeImage', e)}
            className="hidden"
          />

          <input
            id="field-largeImage"
            type="text"
            dir="ltr"
            maxLength={512}
            value={draft.largeImage}
            onChange={(e) => update('largeImage', e.target.value)}
            placeholder="https://... أو ارفع صورة من جهازك"
            className={`flex-1 min-w-0 px-3.5 py-2.5 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('image')}`}
          />
        </div>

        {(openUrlFields.large || Boolean(draft.largeUrl?.trim())) && (
          <input
            type="url"
            dir="ltr"
            maxLength={512}
            value={draft.largeUrl || ''}
            onChange={(e) => update('largeUrl', e.target.value)}
            placeholder="https://... (رابط يفتح عند الضغط على الصورة الكبيرة في ديسكورد)"
            className="w-full px-3 py-1.5 text-xs font-mono text-left bg-[#101319] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
          />
        )}

        {uploadError && (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {uploadError}
          </p>
        )}

        {!uploadError && draft.largeImage.trim().startsWith('/') && (
          <p className="text-[11px] text-[#F0B232]">
            هذه الصورة محلية (تظهر بالمعاينة فقط). لظهورها في ديسكورد أعد رفعها أو الصق رابط صورة مباشر (https://...).
          </p>
        )}
      </section>

      <div className="h-px bg-white/[0.07]" />

      {/* Block 4: Action Buttons (max 2) */}
      <section
        id="field-buttons-section"
        className={`space-y-3 rounded-xl transition-shadow ${
          highlightedField === 'buttons' ? 'ring-2 ring-[#5865F2] p-3 -m-3' : ''
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#B5BAC1]">الأزرار والروابط</span>
          {draft.buttons.length < 2 && (
            <button
              type="button"
              onClick={handleAddButton}
              className="px-3 py-1.5 text-xs font-medium bg-[#15181F] hover:bg-[#1F2430] border border-white/[0.08] text-[#DBDEE1] rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة زر</span>
            </button>
          )}
        </div>

        {draft.buttons.length > 0 && (
          <div className="space-y-2">
            {draft.buttons.map((btn, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={btn.label}
                  onChange={(e) => handleUpdateButton(idx, 'label', e.target.value)}
                  placeholder="نص الزر"
                  className="w-2/5 px-3 py-2 text-xs bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
                />
                <input
                  type="url"
                  dir="ltr"
                  maxLength={512}
                  value={btn.url}
                  onChange={(e) => handleUpdateButton(idx, 'url', e.target.value)}
                  placeholder="https://..."
                  className="flex-1 px-3 py-2 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveButton(idx)}
                  aria-label="حذف الزر"
                  className="p-2 text-[#949BA4] hover:text-[#F23F43] hover:bg-white/[0.05] rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Collapsible Advanced Options (Keeps main screen uncluttered) */}
      <div className="border-t border-white/[0.07] pt-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex items-center gap-2 text-xs font-medium text-[#949BA4] hover:text-white transition-colors cursor-pointer"
        >
          {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          <span>خيارات إضافية (الأيقونة الصغيرة، تلميح الصورة، رابط الأيقونة)</span>
        </button>

        {showAdvanced && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label htmlFor="adv-largeText" className="block text-xs text-[#949BA4]">
                نص الصورة الكبيرة
              </label>
              <input
                id="adv-largeText"
                type="text"
                maxLength={128}
                value={draft.largeText}
                onChange={(e) => update('largeText', e.target.value)}
                placeholder="يظهر عند تمرير الماوس"
                className="w-full px-3 py-2 text-xs bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="adv-smallImage" className="block text-xs text-[#949BA4]">
                الأيقونة الصغيرة
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => smallFileInputRef.current?.click()}
                  disabled={uploadingSlot === 'smallImage'}
                  title="إرفاق أيقونة من جهازك"
                  aria-label="إرفاق أيقونة من جهازك"
                  className="w-9 h-9 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.1] hover:border-[#5865F2] disabled:opacity-60 flex items-center justify-center text-[#DBDEE1] shrink-0 cursor-pointer"
                >
                  {uploadingSlot === 'smallImage' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8C96F8]" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                </button>
                <input
                  ref={smallFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => handleFileUpload('smallImage', e)}
                  className="hidden"
                />
                <input
                  id="adv-smallImage"
                  type="text"
                  dir="ltr"
                  maxLength={512}
                  value={draft.smallImage}
                  onChange={(e) => update('smallImage', e.target.value)}
                  placeholder="https://... أو ارفع أيقونة"
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="adv-smallText" className="block text-xs text-[#949BA4]">
                نص الأيقونة الصغيرة
              </label>
              <input
                id="adv-smallText"
                type="text"
                maxLength={128}
                value={draft.smallText}
                onChange={(e) => update('smallText', e.target.value)}
                placeholder="مثال: متصل باللعب"
                className="w-full px-3 py-2 text-xs bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="adv-smallUrl" className="block text-xs text-[#949BA4]">
                رابط الأيقونة الصغيرة (اختياري)
              </label>
              <input
                id="adv-smallUrl"
                type="url"
                dir="ltr"
                maxLength={512}
                value={draft.smallUrl || ''}
                onChange={(e) => update('smallUrl', e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

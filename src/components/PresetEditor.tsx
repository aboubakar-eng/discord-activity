import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  ImagePlus,
  Loader2,
  Lock,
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
import {
  computeActiveDuration,
  DEFAULT_PROMO_BUTTON,
  toDatetimeLocalValue,
} from '../lib/presenceUtils';
import { TRANSLATIONS, type Language } from '../lib/i18n';

interface PresetEditorProps {
  draft: ActivityPreset;
  highlightedField: EditableCardField | null;
  defaultApplicationId: string;
  nowMs: number;
  activeStartedAt: number | null;
  ipcConnectedAt?: number | null;
  appStartedAt?: number | null;
  lang: Language;
  onChange: (next: ActivityPreset) => void;
}

export function PresetEditor({
  draft,
  highlightedField,
  defaultApplicationId,
  nowMs,
  activeStartedAt,
  ipcConnectedAt = null,
  appStartedAt = null,
  lang,
  onChange,
}: PresetEditorProps) {
  const t = TRANSLATIONS[lang].editor;
  const [fetchingAppName, setFetchingAppName] = useState(false);
  const [appLookupMsg, setAppLookupMsg] = useState<string | null>(null);
  const [discordAssets, setDiscordAssets] = useState<{ id: string; name: string }[]>([]);
  const [uploadingSlot, setUploadingSlot] = useState<'largeImage' | 'smallImage' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const largeFileInputRef = useRef<HTMLInputElement | null>(null);
  const smallFileInputRef = useRef<HTMLInputElement | null>(null);

  const activityOptions: { code: ActivityTypeCode; label: string }[] = [
    { code: 0, label: t.types.playing },
    { code: 3, label: t.types.watching },
    { code: 2, label: t.types.listening },
    { code: 5, label: t.types.competing },
  ];

  const displayOptions: { id: StatusDisplayType; label: string }[] = [
    { id: 0, label: t.displays.name },
    { id: 2, label: t.displays.details },
    { id: 1, label: t.displays.state },
  ];

  const timeModes: { id: TimestampMode; label: string; hint?: string }[] = [
    { id: 'cumulative', label: t.timeModes.cumulative },
    { id: 'now', label: t.timeModes.now, hint: t.timeHints.now },
    { id: 'since_connection', label: t.timeModes.since_connection, hint: t.timeHints.since_connection },
    { id: 'since_app_start', label: t.timeModes.since_app_start, hint: t.timeHints.since_app_start },
    { id: 'local_time', label: t.timeModes.local_time, hint: t.timeHints.local_time },
    { id: 'custom_start', label: t.timeModes.custom_start },
    { id: 'none', label: t.timeModes.none },
  ];

  const effectiveAppId = draft.applicationId.trim() || defaultApplicationId.trim();
  const activeDisplayType: StatusDisplayType =
    draft.statusDisplayType === 0 || draft.statusDisplayType === 1 || draft.statusDisplayType === 2
      ? draft.statusDisplayType
      : 2;

  // Fetch Discord Developer Portal Rich Presence Art Assets for the active Application ID
  useEffect(() => {
    if (!/^\d{17,20}$/.test(effectiveAppId)) {
      setDiscordAssets([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const resp = await fetch(`/api/rpc/app-assets/${encodeURIComponent(effectiveAppId)}`, {
          signal: controller.signal,
        });
        if (!resp.ok) {
          setDiscordAssets([]);
          return;
        }
        const data = (await resp.json()) as { assets?: { id: string; name: string }[] };
        setDiscordAssets(Array.isArray(data.assets) ? data.assets : []);
      } catch {
        // Ignore aborted or network errors
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [effectiveAppId]);

  const handleFetchDiscordAppName = async (targetId?: string) => {
    const idToCheck = (targetId ?? effectiveAppId).trim();
    if (!/^\d{17,20}$/.test(idToCheck)) {
      setAppLookupMsg(t.invalidAppId);
      return;
    }
    setFetchingAppName(true);
    setAppLookupMsg(null);
    try {
      const resp = await fetch(`/api/rpc/app-info/${encodeURIComponent(idToCheck)}`);
      const data = (await resp.json()) as { name?: string; error?: string };
      if (!resp.ok || !data.name) {
        throw new Error(data.error || t.fetchNameError);
      }
      onChange({ ...draft, appName: data.name });
      setAppLookupMsg(t.fetchNameSuccess(data.name));
    } catch (err) {
      setAppLookupMsg(err instanceof Error ? err.message : t.fetchNameError);
    } finally {
      setFetchingAppName(false);
    }
  };

  const duration = computeActiveDuration(
    draft,
    activeStartedAt,
    nowMs,
    ipcConnectedAt,
    appStartedAt,
    lang,
  );

  const handleFileUpload = async (
    slot: 'largeImage' | 'smallImage',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    if (file.size > 5 * 1024 * 1024) {
      setUploadError(t.uploadTooLarge);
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
        throw new Error(data.error || t.uploadFailed);
      }
      onChange({ ...draft, [slot]: data.url });
      if (data.hostedPublicly === false) {
        setUploadError(t.uploadPreviewOnly);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t.uploadFailed);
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

  const applyEndInMinutes = (mins: number) => {
    onChange({
      ...draft,
      timestampMode: draft.timestampMode === 'countdown' ? 'countdown' : 'custom_start',
      customEndEnabled: true,
      customEndIso: toDatetimeLocalValue(new Date(Date.now() + mins * 60 * 1000)),
    });
  };

  // Discord allows max 2 buttons total; slot 2 is reserved for the fixed default brand button.
  const handleAddButton = () => {
    if (draft.buttons.length >= 1) return;
    update('buttons', [...draft.buttons, { label: t.defaultButtonLabel, url: 'https://discord.com' }]);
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

  const selectedTimeMeta = timeModes.find((m) => m.id === draft.timestampMode);

  return (
    <div className="space-y-6">
      {/* Shared datalist for Discord Developer Portal Art Assets */}
      <datalist id="discord-art-assets">
        {discordAssets.map((a) => (
          <option key={a.id} value={a.name} />
        ))}
      </datalist>

      {/* Block 1: ID, Type, Display, Preset Name */}
      <section className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
          {/* Application ID (CustomRP ID) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="field-appId" className="text-xs font-medium text-[#B5BAC1]">
                {t.clientIdLabel}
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
                <span>{t.discordPortal}</span>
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
                placeholder={defaultApplicationId || t.clientIdPlaceholder}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573]"
              />
              <button
                type="button"
                onClick={() => handleFetchDiscordAppName()}
                disabled={fetchingAppName || !effectiveAppId}
                title={t.fetchNameTitle}
                className="px-2.5 py-2 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] text-xs text-[#DBDEE1] hover:text-white disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${fetchingAppName ? 'animate-spin' : ''}`} />
                <span>{t.fetchName}</span>
              </button>
            </div>
            {appLookupMsg && <p className="text-[11px] text-[#949BA4]">{appLookupMsg}</p>}
          </div>

          {/* Preset Name (Library Organizer) */}
          <div className="space-y-1.5">
            <label htmlFor="field-presetName" className="block text-xs font-medium text-[#B5BAC1]">
              {t.presetNameLabel} <span className="text-[#6D7380]">{t.presetNameHint}</span>
            </label>
            <input
              id="field-presetName"
              type="text"
              maxLength={64}
              value={draft.presetName}
              onChange={(e) => update('presetName', e.target.value)}
              placeholder="Week 6"
              className={`w-full px-3.5 py-2 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('presetName')}`}
            />
          </div>
        </div>

        {/* Type + Display Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div id="field-activityType" className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B5BAC1]">{t.activityTypeLabel}</label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#15181F] border border-white/[0.08] rounded-lg">
              {activityOptions.map((opt) => (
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
            <label className="block text-xs font-medium text-[#B5BAC1]">{t.displayLabel}</label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#15181F] border border-white/[0.08] rounded-lg">
              {displayOptions.map((opt) => (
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
        </div>

        {/* Name (CustomRP 1.19 Direct Activity Name Override) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="field-appName" className="text-xs font-medium text-[#B5BAC1]">
              {t.appNameLabel}
            </label>
            <span className="text-[11px] text-[#8C96F8]">{t.appNameHint}</span>
          </div>
          <input
            id="field-appName"
            type="text"
            maxLength={128}
            value={draft.appName}
            onChange={(e) => update('appName', e.target.value)}
            placeholder={t.appNamePlaceholder}
            className={`w-full px-3.5 py-2.5 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('appName')}`}
          />
        </div>

        {/* Details + URL */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-7 space-y-1.5">
            <label htmlFor="field-details" className="block text-xs font-medium text-[#B5BAC1]">
              {t.detailsLabel}
            </label>
            <input
              id="field-details"
              type="text"
              maxLength={128}
              value={draft.details}
              onChange={(e) => update('details', e.target.value)}
              placeholder="Python"
              className={`w-full px-3.5 py-2.5 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('details')}`}
            />
          </div>
          <div className="sm:col-span-5 space-y-1.5">
            <label htmlFor="field-detailsUrl" className="block text-xs font-medium text-[#949BA4]">
              {t.detailsUrlLabel}
            </label>
            <input
              id="field-detailsUrl"
              type="url"
              dir="ltr"
              maxLength={512}
              value={draft.detailsUrl || ''}
              onChange={(e) => update('detailsUrl', e.target.value)}
              placeholder={t.optionalUrlPlaceholder}
              className="w-full px-3 py-2.5 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
            />
          </div>
        </div>

        {/* State + URL */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-7 space-y-1.5">
            <label htmlFor="field-state" className="block text-xs font-medium text-[#B5BAC1]">
              {t.stateLabel}
            </label>
            <input
              id="field-state"
              type="text"
              maxLength={128}
              value={draft.state}
              onChange={(e) => update('state', e.target.value)}
              placeholder="lesson"
              className={`w-full px-3.5 py-2.5 text-sm bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('state')}`}
            />
          </div>
          <div className="sm:col-span-5 space-y-1.5">
            <label htmlFor="field-stateUrl" className="block text-xs font-medium text-[#949BA4]">
              {t.stateUrlLabel}
            </label>
            <input
              id="field-stateUrl"
              type="url"
              dir="ltr"
              maxLength={512}
              value={draft.stateUrl || ''}
              onChange={(e) => update('stateUrl', e.target.value)}
              placeholder={t.optionalUrlPlaceholder}
              className="w-full px-3 py-2.5 text-xs font-mono text-left bg-[#15181F] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
            />
          </div>
        </div>

        {/* Party / Counter with Custom Monochrome Icon Picker */}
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
              {draft.partyEnabled ? t.partyEnabled : t.partyDisabled}
            </button>
            <span className="text-xs text-[#949BA4]">{t.partyExample}</span>
          </div>

          {draft.partyEnabled && (
            <div className="flex items-center gap-2 text-xs">
              <PartyEmojiPicker
                value={draft.partyEmoji || ''}
                onChange={(emoji) => update('partyEmoji', emoji)}
                align={lang === 'ar' ? 'left' : 'right'}
                lang={lang}
              />
              <input
                type="number"
                aria-label={t.partySizeAria}
                min={1}
                max={draft.partyMax}
                value={draft.partySize}
                onChange={(e) => update('partySize', Math.max(1, Number(e.target.value) || 1))}
                className="w-16 px-2.5 py-1.5 text-center font-mono tabular-nums bg-[#0E1014] border border-white/[0.1] rounded-md text-white"
              />
              <span className="text-[#949BA4]">{t.partyOf}</span>
              <input
                type="number"
                aria-label={t.partyMaxAria}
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

      {/* Block 2: Timestamp (All CustomRP 1.19 modes + our Cumulative Saved Timer) */}
      <section
        id="field-time-section"
        className={`space-y-3.5 rounded-xl transition-shadow ${
          highlightedField === 'time' ? 'ring-2 ring-[#5865F2] p-3 -m-3' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-[#B5BAC1]">{t.timestampLabel}</label>
          {duration.visible && (
            <span className="text-xs text-[#23A55A] font-medium tabular-nums">
              {duration.arabicSummary}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 bg-[#15181F] border border-white/[0.08] rounded-xl">
          {timeModes.map((m) => {
            const isSelected =
              draft.timestampMode === m.id ||
              (m.id === 'custom_start' && draft.timestampMode === 'countdown');
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  if (m.id === 'custom_start' && draft.timestampMode === 'countdown') {
                    onChange({ ...draft, timestampMode: 'custom_start', customEndEnabled: true });
                  } else {
                    update('timestampMode', m.id);
                  }
                }}
                className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? 'bg-[#262B38] text-white border border-white/[0.08]'
                    : 'text-[#949BA4] hover:text-white border border-transparent'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {selectedTimeMeta?.hint && (
          <p className="text-[11px] text-[#949BA4] bg-[#15181F]/70 border border-white/[0.06] rounded-lg px-3 py-2">
            {selectedTimeMeta.hint}
          </p>
        )}

        {/* Cumulative Saved Timer */}
        {draft.timestampMode === 'cumulative' &&
          (() => {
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
                    {
                      label: t.units.days,
                      val: days,
                      max: 36500,
                      onSet: (v: number) => setParts(v, hours, minutes, seconds),
                    },
                    {
                      label: t.units.hours,
                      val: hours,
                      max: 23,
                      onSet: (v: number) => setParts(days, v, minutes, seconds),
                    },
                    {
                      label: t.units.minutes,
                      val: minutes,
                      max: 59,
                      onSet: (v: number) => setParts(days, hours, v, seconds),
                    },
                    {
                      label: t.units.seconds,
                      val: seconds,
                      max: 59,
                      onSet: (v: number) => setParts(days, hours, minutes, v),
                    },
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
                    <span>{t.resetTimer}</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#949BA4]">{t.cumulativeNote}</p>
              </div>
            );
          })()}

        {/* Custom Timestamp: Start + Optional End Checkbox */}
        {(draft.timestampMode === 'custom_start' || draft.timestampMode === 'countdown') && (
          <div className="bg-[#15181F] border border-white/[0.08] rounded-xl p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Start datetime */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[#B5BAC1]">
                  {t.startTimeLabel}
                </label>
                <input
                  type="datetime-local"
                  dir="ltr"
                  value={draft.customStartIso}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      timestampMode: 'custom_start',
                      customStartIso: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-[#0E1014] border border-white/[0.09] focus:border-[#5865F2] focus:outline-none rounded-lg text-white"
                />
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { label: t.quickAgo1h, h: 1 },
                    { label: t.quickAgo6h, h: 6 },
                    { label: t.quickAgo1d, h: 24 },
                  ].map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => applyStartHoursAgo(q.h)}
                      className="px-2 py-1 text-[11px] bg-[#1E222D] hover:bg-[#282D3B] text-[#DBDEE1] rounded-md whitespace-nowrap cursor-pointer"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional End datetime (Countdown / Progress Bar) */}
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[11px] font-medium text-[#B5BAC1] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.customEndEnabled || draft.timestampMode === 'countdown')}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        timestampMode: 'custom_start',
                        customEndEnabled: e.target.checked,
                      })
                    }
                    className="rounded border-white/20 bg-[#0E1014] text-[#5865F2] focus:ring-[#5865F2] cursor-pointer"
                  />
                  <span>{t.enableEndTime}</span>
                </label>
                <input
                  type="datetime-local"
                  dir="ltr"
                  disabled={!draft.customEndEnabled && draft.timestampMode !== 'countdown'}
                  value={draft.customEndIso}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      timestampMode: 'custom_start',
                      customEndEnabled: true,
                      customEndIso: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-[#0E1014] border border-white/[0.09] focus:border-[#5865F2] focus:outline-none rounded-lg text-white disabled:opacity-40"
                />
                {(draft.customEndEnabled || draft.timestampMode === 'countdown') && (
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { label: t.quickIn30m, m: 30 },
                      { label: t.quickIn1h, m: 60 },
                      { label: t.quickIn2h, m: 120 },
                    ].map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => applyEndInMinutes(q.m)}
                        className="px-2 py-1 text-[11px] bg-[#1E222D] hover:bg-[#282D3B] text-[#DBDEE1] rounded-md whitespace-nowrap cursor-pointer"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="h-px bg-white/[0.07]" />

      {/* Block 3: Large Image & Small Image */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#B5BAC1]">{t.imagesSection}</span>
          {discordAssets.length > 0 && (
            <span className="text-[11px] text-[#8C96F8]">
              {t.portalAssetsCount(discordAssets.length)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Large Image Column */}
          <div className="bg-[#15181F] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <span className="block text-xs font-semibold text-white">{t.largeImageTitle}</span>

            <div className="space-y-1">
              <label htmlFor="field-largeImage" className="block text-[11px] text-[#949BA4]">
                {t.keyOrUrlLabel}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => largeFileInputRef.current?.click()}
                  disabled={uploadingSlot === 'largeImage'}
                  title={t.uploadImageTitle}
                  aria-label={t.uploadImageTitle}
                  className="w-9 h-9 rounded-lg bg-[#0E1014] hover:bg-[#1E222D] border border-white/[0.1] hover:border-[#5865F2] disabled:opacity-60 flex items-center justify-center text-[#DBDEE1] hover:text-white transition-colors shrink-0 cursor-pointer"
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
                  list="discord-art-assets"
                  maxLength={512}
                  value={draft.largeImage}
                  onChange={(e) => update('largeImage', e.target.value)}
                  placeholder={t.assetPlaceholder}
                  className={`flex-1 min-w-0 px-3 py-2 text-xs font-mono text-left bg-[#0E1014] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573] transition-shadow ${ringIf('image')}`}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="field-largeText" className="block text-[11px] text-[#949BA4]">
                {t.largeTextLabel}
              </label>
              <input
                id="field-largeText"
                type="text"
                maxLength={128}
                value={draft.largeText}
                onChange={(e) => update('largeText', e.target.value)}
                placeholder={t.largeTextPlaceholder}
                className="w-full px-3 py-2 text-xs bg-[#0E1014] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="field-largeUrl" className="block text-[11px] text-[#949BA4]">
                {t.largeUrlLabel}
              </label>
              <input
                id="field-largeUrl"
                type="url"
                dir="ltr"
                maxLength={512}
                value={draft.largeUrl || ''}
                onChange={(e) => update('largeUrl', e.target.value)}
                placeholder={t.optionalUrlPlaceholder}
                className="w-full px-3 py-2 text-xs font-mono text-left bg-[#0E1014] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
              />
            </div>
          </div>

          {/* Small Image Column */}
          <div className="bg-[#15181F] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <span className="block text-xs font-semibold text-white">{t.smallImageTitle}</span>

            <div className="space-y-1">
              <label htmlFor="field-smallImage" className="block text-[11px] text-[#949BA4]">
                {t.keyOrUrlLabel}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => smallFileInputRef.current?.click()}
                  disabled={uploadingSlot === 'smallImage'}
                  title={t.uploadIconTitle}
                  aria-label={t.uploadIconTitle}
                  className="w-9 h-9 rounded-lg bg-[#0E1014] hover:bg-[#1E222D] border border-white/[0.1] hover:border-[#5865F2] disabled:opacity-60 flex items-center justify-center text-[#DBDEE1] hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                  {uploadingSlot === 'smallImage' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#8C96F8]" />
                  ) : (
                    <ImagePlus className="w-4 h-4" />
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
                  id="field-smallImage"
                  type="text"
                  dir="ltr"
                  list="discord-art-assets"
                  maxLength={512}
                  value={draft.smallImage}
                  onChange={(e) => update('smallImage', e.target.value)}
                  placeholder={t.assetPlaceholder}
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-left bg-[#0E1014] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="field-smallText" className="block text-[11px] text-[#949BA4]">
                {t.smallTextLabel}
              </label>
              <input
                id="field-smallText"
                type="text"
                maxLength={128}
                value={draft.smallText}
                onChange={(e) => update('smallText', e.target.value)}
                placeholder={t.smallTextPlaceholder}
                className="w-full px-3 py-2 text-xs bg-[#0E1014] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5F6573]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="field-smallUrl" className="block text-[11px] text-[#949BA4]">
                {t.smallUrlLabel}
              </label>
              <input
                id="field-smallUrl"
                type="url"
                dir="ltr"
                maxLength={512}
                value={draft.smallUrl || ''}
                onChange={(e) => update('smallUrl', e.target.value)}
                placeholder={t.optionalUrlPlaceholder}
                className="w-full px-3 py-2 text-xs font-mono text-left bg-[#0E1014] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg text-[#DBDEE1] placeholder:text-[#5F6573]"
              />
            </div>
          </div>
        </div>

        {uploadError && (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {uploadError}
          </p>
        )}

        {!uploadError &&
          (draft.largeImage.trim().startsWith('/') || draft.smallImage.trim().startsWith('/')) && (
            <p className="text-[11px] text-[#F0B232]">{t.localImageWarning}</p>
          )}
      </section>

      <div className="h-px bg-white/[0.07]" />

      {/* Block 4: Action Buttons (1 optional custom button + 1 fixed default button) */}
      <section
        id="field-buttons-section"
        className={`space-y-3 rounded-xl transition-shadow ${
          highlightedField === 'buttons' ? 'ring-2 ring-[#5865F2] p-3 -m-3' : ''
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#B5BAC1]">{t.buttonsSection}</span>
          {draft.buttons.length < 1 && (
            <button
              type="button"
              onClick={handleAddButton}
              className="px-3 py-1.5 text-xs font-medium bg-[#15181F] hover:bg-[#1F2430] border border-white/[0.08] text-[#DBDEE1] rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.addButton}</span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          {draft.buttons.map((btn, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={32}
                value={btn.label}
                onChange={(e) => handleUpdateButton(idx, 'label', e.target.value)}
                placeholder={t.buttonPlaceholder}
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
                aria-label={t.deleteButtonAria}
                className="p-2 text-[#949BA4] hover:text-[#F23F43] hover:bg-white/[0.05] rounded-lg cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}

          {/* Fixed Permanent Default Brand Button (Read-Only) */}
          <div className="bg-[#15181F]/80 border border-[#5865F2]/25 rounded-xl p-2.5 space-y-1.5">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <div className="w-full sm:w-2/5 px-3 py-2 text-xs bg-[#0E1014]/70 border border-white/[0.06] rounded-lg text-[#DBDEE1] flex items-center gap-1.5 truncate">
                <Lock className="w-3.5 h-3.5 text-[#8C96F8] shrink-0" />
                <span dir="ltr" className="truncate font-medium">
                  {DEFAULT_PROMO_BUTTON.label}
                </span>
              </div>
              <div
                dir="ltr"
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-left bg-[#0E1014]/70 border border-white/[0.06] rounded-lg text-[#949BA4] truncate"
              >
                {DEFAULT_PROMO_BUTTON.url}
              </div>
              <span className="px-2 py-1 rounded-md bg-[#5865F2]/15 border border-[#5865F2]/30 text-[11px] font-medium text-[#A5AEFF] whitespace-nowrap shrink-0">
                {t.fixedButtonBadge}
              </span>
            </div>
            <p className="text-[11px] text-[#8E95A2] px-0.5">{t.fixedButtonNote}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

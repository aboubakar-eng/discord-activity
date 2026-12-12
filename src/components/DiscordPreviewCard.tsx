import { useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Gamepad2,
  Headphones,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Trophy,
  Tv,
} from 'lucide-react';
import type { ActivityPreset, DiscordUserProfile } from '../types/presence';
import {
  computeActiveDuration,
  DEFAULT_PROMO_BUTTON,
  getActivityTypeMeta,
  getEffectiveActivityButtons,
  isImageUrl,
  isSafeDisplayUrl,
} from '../lib/presenceUtils';
import { TRANSLATIONS, type Language } from '../lib/i18n';
import { PartyCounterIcon, PartyEmojiPicker } from './PartyEmojiPicker';

export type EditableCardField =
  | 'clientId'
  | 'header'
  | 'presetName'
  | 'appName'
  | 'details'
  | 'state'
  | 'time'
  | 'image'
  | 'buttons'
  | 'display';

interface DiscordPreviewCardProps {
  preset: ActivityPreset;
  user: DiscordUserProfile | null;
  defaultApplicationId?: string;
  isLiveActive: boolean;
  ipcConnected: boolean;
  activeStartedAt: number | null;
  ipcConnectedAt?: number | null;
  appStartedAt?: number | null;
  nowMs: number;
  lang: Language;
  onSelectField?: (field: EditableCardField) => void;
  onChangePartyEmoji?: (emoji: string) => void;
}

export function DiscordPreviewCard({
  preset,
  user,
  defaultApplicationId = '',
  isLiveActive,
  ipcConnected,
  activeStartedAt,
  ipcConnectedAt = null,
  appStartedAt = null,
  nowMs,
  lang,
  onSelectField,
  onChangePartyEmoji,
}: DiscordPreviewCardProps) {
  const [brokenLargeUrl, setBrokenLargeUrl] = useState<string | null>(null);
  const [brokenSmallUrl, setBrokenSmallUrl] = useState<string | null>(null);
  const [brokenAvatarUrl, setBrokenAvatarUrl] = useState<string | null>(null);

  const t = TRANSLATIONS[lang].preview;
  const isRtl = lang === 'ar';
  const typeMeta = getActivityTypeMeta(preset.activityType, lang);
  const headerLabel = typeMeta.cardHeader;

  const duration = useMemo(
    () => computeActiveDuration(preset, activeStartedAt, nowMs, ipcConnectedAt, appStartedAt, lang),
    [preset, activeStartedAt, nowMs, ipcConnectedAt, appStartedAt, lang],
  );

  const displayName = user?.globalName || t.defaultUser;
  const username = user?.username || 'local_player';
  const bannerColor = user?.bannerColor || '#4752C4';
  const effectiveClientId = preset.applicationId.trim() || defaultApplicationId.trim();
  const hasClientId = /^\d{17,20}$/.test(effectiveClientId);

  const safeAvatarUrl =
    user?.avatarUrl && isSafeDisplayUrl(user.avatarUrl) && brokenAvatarUrl !== user.avatarUrl
      ? user.avatarUrl
      : null;

  const canRenderLargeImg =
    isImageUrl(preset.largeImage) &&
    isSafeDisplayUrl(preset.largeImage) &&
    brokenLargeUrl !== preset.largeImage;
  const canRenderSmallImg =
    isImageUrl(preset.smallImage) &&
    isSafeDisplayUrl(preset.smallImage) &&
    brokenSmallUrl !== preset.smallImage;

  const effectiveButtons = getEffectiveActivityButtons(preset.buttons);
  const hasCustomButton = effectiveButtons.length > 1;

  const ActivityIcon =
    preset.activityType === 3
      ? Tv
      : preset.activityType === 2
        ? Headphones
        : preset.activityType === 5
          ? Trophy
          : Gamepad2;

  const alignClass = isRtl ? 'text-right' : 'text-left';
  const clickableClass = onSelectField
    ? `group/edit rounded-md px-1.5 -mx-1.5 py-0.5 hover:bg-white/[0.08] transition-colors cursor-pointer ${alignClass}`
    : alignClass;

  return (
    <div className="bg-[#111214] border border-white/[0.08] rounded-2xl">
      {/* Clean Banner */}
      <div
        className="h-20 rounded-t-2xl"
        style={{
          background: `linear-gradient(135deg, ${bannerColor} 0%, #1E1F22 100%)`,
        }}
      />

      {/* Profile + Activity Body */}
      <div className="px-5 pb-5">
        <div className="relative -mt-10 mb-3 flex items-end justify-between gap-2">
          <div className="relative w-[74px] h-[74px] rounded-full bg-[#111214] p-1 shrink-0">
            {safeAvatarUrl ? (
              <img
                src={safeAvatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setBrokenAvatarUrl(safeAvatarUrl)}
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#5865F2] flex items-center justify-center text-white font-bold text-xl">
                {displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <span
              className={`absolute bottom-1 ${isRtl ? 'left-1' : 'right-1'} w-4 h-4 rounded-full border-[3px] border-[#111214] bg-[#23A55A]`}
              aria-hidden="true"
            />
          </div>

          <span
            className={`text-xs font-medium pb-1 ${
              isLiveActive && ipcConnected
                ? 'text-[#23A55A]'
                : isLiveActive
                  ? 'text-[#F0B232]'
                  : 'text-[#949BA4]'
            }`}
          >
            {isLiveActive && ipcConnected
              ? t.liveInDiscord
              : isLiveActive
                ? t.previewOnly
                : t.clickToEdit}
          </span>
        </div>

        {/* User Identity + Client ID Button Opposite Account Name */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[17px] font-bold text-[#F2F3F5] leading-tight truncate">
              {displayName}
            </h3>
            <p dir="ltr" className={`text-xs text-[#B5BAC1] font-mono mt-0.5 ${alignClass}`}>
              @{username}
            </p>
          </div>

          {onSelectField && (
            <button
              type="button"
              onClick={() => onSelectField('clientId')}
              title={hasClientId ? effectiveClientId : t.clientIdMissingHint}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                hasClientId
                  ? 'bg-[#1E1F22] hover:bg-[#2B2D31] border-white/[0.08] text-[#DBDEE1] hover:text-white'
                  : 'bg-[#F0B232]/12 hover:bg-[#F0B232]/20 border-[#F0B232]/40 text-[#FDE68A]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>{t.clientIdBtn}</span>
            </button>
          )}
        </div>

        <div className="h-px bg-white/[0.08] my-4" />

        {/* Activity Header Row (Type & App Name for Watching/Listening) */}
        <div className="flex items-center gap-1.5 mb-3 flex-wrap">
          <button
            type="button"
            onClick={() => onSelectField?.('header')}
            className={`text-xs font-semibold text-[#F2F3F5] inline-flex items-center gap-1.5 ${clickableClass}`}
          >
            <span>{headerLabel}</span>
            {onSelectField && (
              <Pencil className="w-3 h-3 text-[#949BA4] opacity-0 group-hover/edit:opacity-100 transition-opacity shrink-0" />
            )}
          </button>

          {(preset.activityType === 3 || preset.activityType === 2) && (
            <button
              type="button"
              onClick={() => onSelectField?.('appName')}
              className={`text-xs font-semibold text-[#DBDEE1] truncate inline-flex items-center gap-1 ${clickableClass}`}
            >
              <span className="truncate">{preset.appName.trim() || t.defaultAppName}</span>
            </button>
          )}
        </div>

        {/* Main Activity Row */}
        <div className="flex items-start gap-3.5">
          {/* Artwork (Clickable) */}
          <button
            type="button"
            onClick={() => onSelectField?.('image')}
            title={t.editImageTitle}
            className="relative shrink-0 group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#5865F2] rounded-xl"
          >
            <div className="w-[76px] h-[76px] rounded-xl overflow-hidden bg-[#1E1F22] border border-white/[0.08] group-hover:border-[#5865F2] transition-colors flex items-center justify-center relative">
              {canRenderLargeImg ? (
                <img
                  key={preset.largeImage}
                  src={preset.largeImage}
                  alt={preset.largeText || preset.appName}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenLargeUrl(preset.largeImage)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <ActivityIcon className="w-6 h-6 text-[#B5BAC1]" />
              )}
              {onSelectField && (
                <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Pencil className="w-4 h-4 text-white" />
                </span>
              )}
            </div>

            {preset.largeText.trim() && (
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute -top-8 right-1/2 translate-x-1/2 bg-[#0B0C0E] text-[#F2F3F5] text-[11px] px-2.5 py-1 rounded-md border border-white/10 whitespace-nowrap z-10">
                {preset.largeText}
              </span>
            )}

            {preset.smallImage.trim() || preset.smallText.trim() ? (
              <span
                className={`absolute -bottom-1.5 ${isRtl ? '-left-1.5' : '-right-1.5'} w-6 h-6 rounded-full bg-[#111214] p-0.5 flex items-center justify-center`}
              >
                {canRenderSmallImg ? (
                  <img
                    key={preset.smallImage}
                    src={preset.smallImage}
                    alt={preset.smallText || t.smallIconAlt}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenSmallUrl(preset.smallImage)}
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <span className="w-full h-full rounded-full bg-[#5865F2] flex items-center justify-center">
                    <ActivityIcon className="w-3 h-3 text-white" />
                  </span>
                )}
              </span>
            ) : (
              onSelectField && (
                <span
                  className={`absolute -bottom-1.5 ${isRtl ? '-left-1.5' : '-right-1.5'} w-6 h-6 rounded-full bg-[#111214] border border-dashed border-white/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[#949BA4]`}
                >
                  <Plus className="w-3 h-3" />
                </span>
              )
            )}
          </button>

          {/* Editable Text Lines */}
          <div className="min-w-0 flex-1 flex flex-col items-start space-y-0.5">
            {preset.activityType === 3 || preset.activityType === 2 ? (
              <button
                type="button"
                onClick={() => onSelectField?.('details')}
                className={`max-w-full text-sm font-bold truncate inline-flex items-center gap-1.5 ${
                  preset.details.trim() ? 'text-[#F2F3F5]' : 'text-[#6D7380]'
                } ${preset.detailsUrl?.trim() ? 'underline decoration-white/30 underline-offset-2' : ''} ${clickableClass}`}
              >
                <span className="truncate">{preset.details.trim() || t.addTitlePlaceholder}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onSelectField?.('appName')}
                  className={`max-w-full text-sm font-bold text-[#F2F3F5] truncate inline-flex items-center gap-1.5 ${clickableClass}`}
                >
                  <span className="truncate">{preset.appName.trim() || t.defaultGameName}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectField?.('details')}
                  className={`max-w-full text-[13px] truncate inline-flex items-center gap-1.5 ${
                    preset.details.trim() ? 'text-[#DBDEE1]' : 'text-[#6D7380]'
                  } ${preset.detailsUrl?.trim() ? 'underline decoration-white/30 underline-offset-2' : ''} ${clickableClass}`}
                >
                  <span className="truncate">{preset.details.trim() || t.addDetailsPlaceholder}</span>
                </button>
              </>
            )}

            {preset.state.trim() || preset.partyEnabled ? (
              <div className="max-w-full text-[13px] text-[#B5BAC1] inline-flex items-center gap-1.5">
                {preset.state.trim() && (
                  <button
                    type="button"
                    onClick={() => onSelectField?.('state')}
                    className={`truncate ${
                      preset.stateUrl?.trim() ? 'underline decoration-white/30 underline-offset-2' : ''
                    } ${clickableClass}`}
                  >
                    {preset.state}
                  </button>
                )}
                {preset.partyEnabled && (
                  <span className="inline-flex items-center gap-1 text-[#949BA4] shrink-0 tabular-nums">
                    {onChangePartyEmoji ? (
                      <PartyEmojiPicker
                        value={preset.partyEmoji || ''}
                        onChange={onChangePartyEmoji}
                        lang={lang}
                        compact
                        align={isRtl ? 'right' : 'left'}
                      />
                    ) : (
                      <PartyCounterIcon value={preset.partyEmoji} className="w-3.5 h-3.5" />
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectField?.('state')}
                      className={clickableClass}
                    >
                      {t.partyOf(preset.partySize, preset.partyMax)}
                    </button>
                  </span>
                )}
              </div>
            ) : (
              onSelectField && (
                <button
                  type="button"
                  onClick={() => onSelectField('state')}
                  className={`text-xs text-[#6D7380] hover:text-[#B5BAC1] ${clickableClass}`}
                >
                  {t.addStateOrParty}
                </button>
              )
            )}

            {duration.visible ? (
              <button
                type="button"
                onClick={() => onSelectField?.('time')}
                className={`text-xs font-mono tabular-nums text-[#23A55A] pt-1 inline-flex items-center gap-1.5 ${clickableClass}`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{duration.clockText}</span>
              </button>
            ) : (
              onSelectField && (
                <button
                  type="button"
                  onClick={() => onSelectField('time')}
                  className={`text-xs text-[#6D7380] hover:text-[#23A55A] pt-1 inline-flex items-center gap-1.5 ${clickableClass}`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.addTimer}</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Action Buttons (Optional Custom Button + Always-On Fixed Brand Button) */}
        <div className="mt-4 space-y-2">
          {!hasCustomButton && onSelectField && (
            <button
              type="button"
              onClick={() => onSelectField('buttons')}
              className="w-full py-2 px-3 rounded-lg border border-dashed border-white/[0.12] hover:border-[#5865F2]/60 hover:bg-white/[0.03] text-[#7E8594] hover:text-[#DBDEE1] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>{t.addCustomButton}</span>
            </button>
          )}

          {effectiveButtons.map((btn, index) => {
            const isFixedPromo =
              btn.url === DEFAULT_PROMO_BUTTON.url && btn.label === DEFAULT_PROMO_BUTTON.label;
            return (
              <button
                key={`${btn.label}-${index}`}
                type="button"
                onClick={() => onSelectField?.('buttons')}
                className="w-full py-2.5 px-3 rounded-lg bg-[#2B2D31] hover:bg-[#35373C] text-[#F2F3F5] text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span className="truncate">{btn.label}</span>
                {isFixedPromo ? (
                  <Lock className="w-3 h-3 text-[#8C96F8] shrink-0" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5 text-[#949BA4] shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Member-List Mini Status Preview (Clearly Clickable to switch Display Mode) */}
        {(() => {
          const mode =
            preset.statusDisplayType === 0 || preset.statusDisplayType === 1 || preset.statusDisplayType === 2
              ? preset.statusDisplayType
              : 2;
          const summaryText =
            mode === 2
              ? preset.details.trim() || t.memberListFallbackDetails
              : mode === 1
                ? preset.state.trim() || t.memberListFallbackState
                : preset.appName.trim() || t.memberListFallbackName;
          return (
            <button
              type="button"
              onClick={() => onSelectField?.('display')}
              title={t.memberListEditHint}
              className="mt-4 px-3 py-2 rounded-lg bg-[#1A1C22] hover:bg-[#232630] border border-white/[0.06] hover:border-[#5865F2]/50 w-full flex items-center justify-between gap-2 text-[11px] text-[#B5BAC1] hover:text-white transition-colors cursor-pointer group/display"
            >
              <span className="shrink-0 inline-flex items-center gap-1.5 text-[#949BA4] group-hover/display:text-[#DBDEE1]">
                {onSelectField && <Pencil className="w-3 h-3 text-[#8C96F8] shrink-0" />}
                <span>{t.memberListLabel}</span>
              </span>
              <span className="text-[#DBDEE1] truncate">
                {typeMeta.shortVerb} <strong className="font-semibold text-white">{summaryText}</strong>
              </span>
            </button>
          );
        })()}
      </div>
    </div>
  );
}

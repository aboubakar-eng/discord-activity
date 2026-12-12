import type { ActivityButton, ActivityPreset, ActivityTypeCode } from '../types/presence';
import type { Language } from './i18n';

export const DEFAULT_PROMO_BUTTON: ActivityButton = {
  label: 'Click to have your own activity',
  url: 'https://presence-studio-gamma.vercel.app/',
};

export function getEffectiveActivityButtons(userButtons: ActivityButton[]): ActivityButton[] {
  const normalizedPromoUrl = DEFAULT_PROMO_BUTTON.url.replace(/\/+$/, '').toLowerCase();
  const custom = (Array.isArray(userButtons) ? userButtons : [])
    .filter(
      (b) =>
        b &&
        typeof b.label === 'string' &&
        b.label.trim().length > 0 &&
        b.url.trim().replace(/\/+$/, '').toLowerCase() !== normalizedPromoUrl,
    )
    .slice(0, 1)
    .map((b) => ({ label: b.label.trim().slice(0, 32), url: b.url.trim() }));
  return [...custom, DEFAULT_PROMO_BUTTON];
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export const ACTIVITY_TYPE_META: Record<
  ActivityTypeCode,
  {
    label: string;
    cardHeader: string;
    shortVerb: string;
  }
> = {
  0: {
    label: 'يلعب لعبة (Playing)',
    cardHeader: 'يلعب لعبة',
    shortVerb: 'يلعب',
  },
  3: {
    label: 'يشاهد (Watching)',
    cardHeader: 'يشاهد',
    shortVerb: 'يشاهد',
  },
  2: {
    label: 'يستمع إلى (Listening)',
    cardHeader: 'يستمع إلى',
    shortVerb: 'يستمع',
  },
  5: {
    label: 'يتنافس في (Competing)',
    cardHeader: 'يتنافس في',
    shortVerb: 'يتنافس',
  },
};

export const ACTIVITY_TYPE_META_EN: Record<
  ActivityTypeCode,
  {
    label: string;
    cardHeader: string;
    shortVerb: string;
  }
> = {
  0: {
    label: 'Playing',
    cardHeader: 'Playing',
    shortVerb: 'Playing',
  },
  3: {
    label: 'Watching',
    cardHeader: 'Watching',
    shortVerb: 'Watching',
  },
  2: {
    label: 'Listening to',
    cardHeader: 'Listening to',
    shortVerb: 'Listening to',
  },
  5: {
    label: 'Competing in',
    cardHeader: 'Competing in',
    shortVerb: 'Competing in',
  },
};

export function getActivityTypeMeta(type: ActivityTypeCode, lang: Language = 'ar') {
  const table = lang === 'en' ? ACTIVITY_TYPE_META_EN : ACTIVITY_TYPE_META;
  return table[type] ?? table[0];
}

export const GALLERY_ARTWORK = [
  {
    label: 'سهرة قيمنق',
    path: '/src/assets/images/preset_gaming_night_1797000079599.jpg',
  },
  {
    label: 'سينما ومشاهدة',
    path: '/src/assets/images/preset_watching_cinema_1797000079052.jpg',
  },
  {
    label: 'استوديو برمجة',
    path: '/src/assets/images/preset_coding_studio_1797000079210.jpg',
  },
  {
    label: 'موسيقى فينيل',
    path: '/src/assets/images/preset_music_lofi_1797000079701.jpg',
  },
];

export const PARTY_EMOJI_OPTIONS: { emoji: string; label: string }[] = [
  { emoji: '', label: 'فريق (افتراضي)' },
  { emoji: '🎬', label: 'فيديو / حلقة' },
  { emoji: '📹', label: 'محاضرة / تسجيل' },
  { emoji: '📺', label: 'مشاهدة / كورس' },
  { emoji: '🎓', label: 'كورس / دراسة' },
  { emoji: '🏫', label: 'كلاس / صف' },
  { emoji: '📚', label: 'دروس / كتب' },
  { emoji: '📖', label: 'مذاكرة / قراءة' },
  { emoji: '📝', label: 'ملخص / واجب' },
  { emoji: '💻', label: 'برمجة / تطبيق' },
  { emoji: '🧠', label: 'تركيز / تعلّم' },
  { emoji: '🎧', label: 'صوتيات / شرح' },
  { emoji: '🎮', label: 'قيمنق / جولة' },
  { emoji: '☕', label: 'جلسة / قهوة' },
  { emoji: '🔥', label: 'تحدي / سلسلة' },
  { emoji: '✅', label: 'مهام / إنجاز' },
];

export function isSafeDisplayUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/images/') && !trimmed.includes('..')) {
    return true;
  }
  if (/^\/api\/uploads\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isImageUrl(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.startsWith('/api/uploads/') ||
    /^https?:\/\//i.test(trimmed)
  );
}

export function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export interface ComputedDuration {
  visible: boolean;
  isCountdown: boolean;
  clockText: string;
  arabicSummary: string;
  unixStart: number | null;
  unixEnd: number | null;
  totalSeconds: number;
}

export function computeActiveDuration(
  preset: ActivityPreset,
  activeStartedAtMs: number | null,
  nowMs: number,
  ipcConnectedAtMs?: number | null,
  appStartedAtMs?: number | null,
  lang: Language = 'ar',
): ComputedDuration {
  const elapsedWord = lang === 'en' ? 'elapsed' : 'منقضية';
  const leftWord = lang === 'en' ? 'left' : 'متبقية';
  const totalWord = lang === 'en' ? 'total' : 'إجمالي';

  if (preset.timestampMode === 'none') {
    return {
      visible: false,
      isCountdown: false,
      clockText: '',
      arabicSummary: lang === 'en' ? 'Timer hidden' : 'العداد مخفي',
      unixStart: null,
      unixEnd: null,
      totalSeconds: 0,
    };
  }

  if (preset.timestampMode === 'local_time') {
    const now = new Date(nowMs);
    const midnightMs = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,
      0,
      0,
      0,
    ).getTime();
    const diffSec = Math.max(0, Math.floor((nowMs - midnightMs) / 1000));
    const pad = (n: number) => String(n).padStart(2, '0');
    const hh = Math.floor(diffSec / 3600);
    const mm = Math.floor((diffSec % 3600) / 60);
    const ss = diffSec % 60;
    const clock24 = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
    return {
      visible: true,
      isCountdown: false,
      clockText: `${clock24} ${elapsedWord}`,
      arabicSummary: lang === 'en' ? `Local time: ${clock24}` : `وقتك المحلي: ${clock24}`,
      unixStart: Math.floor(midnightMs / 1000),
      unixEnd: null,
      totalSeconds: diffSec,
    };
  }

  if (preset.timestampMode === 'countdown') {
    const parsedEnd = preset.customEndIso ? Date.parse(preset.customEndIso) : NaN;
    const targetEnd = Number.isNaN(parsedEnd) ? nowMs + 3600 * 1000 : parsedEnd;
    const diffSec = Math.max(0, Math.floor((targetEnd - nowMs) / 1000));
    return {
      visible: true,
      isCountdown: true,
      clockText: `${formatClock(diffSec)} ${leftWord}`,
      arabicSummary: formatHumanDuration(diffSec, true, lang),
      unixStart: Math.floor((activeStartedAtMs ?? nowMs) / 1000),
      unixEnd: Math.floor(targetEnd / 1000),
      totalSeconds: diffSec,
    };
  }

  if (preset.timestampMode === 'cumulative') {
    const baseSec = Math.max(0, Math.floor(Number(preset.accumulatedSeconds) || 0));
    const runningDelta =
      activeStartedAtMs !== null ? Math.max(0, Math.floor((nowMs - activeStartedAtMs) / 1000)) : 0;
    const totalSec = baseSec + runningDelta;
    const effectiveStartSec = Math.floor((activeStartedAtMs ?? nowMs) / 1000) - baseSec;
    return {
      visible: true,
      isCountdown: false,
      clockText: `${formatClock(totalSec)} ${activeStartedAtMs !== null ? elapsedWord : totalWord}`,
      arabicSummary: formatHumanDuration(totalSec, false, lang),
      unixStart: effectiveStartSec,
      unixEnd: null,
      totalSeconds: totalSec,
    };
  }

  if (preset.timestampMode === 'since_connection') {
    const startMs = ipcConnectedAtMs ?? activeStartedAtMs ?? nowMs;
    const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    return {
      visible: true,
      isCountdown: false,
      clockText: `${formatClock(diffSec)} ${elapsedWord}`,
      arabicSummary: formatHumanDuration(diffSec, false, lang),
      unixStart: Math.floor(startMs / 1000),
      unixEnd: null,
      totalSeconds: diffSec,
    };
  }

  if (preset.timestampMode === 'since_app_start') {
    const startMs = appStartedAtMs ?? activeStartedAtMs ?? nowMs;
    const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    return {
      visible: true,
      isCountdown: false,
      clockText: `${formatClock(diffSec)} ${elapsedWord}`,
      arabicSummary: formatHumanDuration(diffSec, false, lang),
      unixStart: Math.floor(startMs / 1000),
      unixEnd: null,
      totalSeconds: diffSec,
    };
  }

  let startMs = activeStartedAtMs ?? nowMs;
  if (preset.timestampMode === 'custom_start') {
    if (preset.customStartIso) {
      const parsed = Date.parse(preset.customStartIso);
      if (!Number.isNaN(parsed)) {
        startMs = parsed;
      }
    }
    if (preset.customEndEnabled && preset.customEndIso) {
      const parsedEnd = Date.parse(preset.customEndIso);
      if (!Number.isNaN(parsedEnd)) {
        const remSec = Math.max(0, Math.floor((parsedEnd - nowMs) / 1000));
        return {
          visible: true,
          isCountdown: true,
          clockText: `${formatClock(remSec)} ${leftWord}`,
          arabicSummary: formatHumanDuration(remSec, true, lang),
          unixStart: Math.floor(startMs / 1000),
          unixEnd: Math.floor(parsedEnd / 1000),
          totalSeconds: remSec,
        };
      }
    }
  }

  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  return {
    visible: true,
    isCountdown: false,
    clockText: `${formatClock(diffSec)} ${elapsedWord}`,
    arabicSummary: formatHumanDuration(diffSec, false, lang),
    unixStart: Math.floor(startMs / 1000),
    unixEnd: null,
    totalSeconds: diffSec,
  };
}

function formatClock(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (days > 0) {
    const totalHours = days * 24 + hours;
    return `${pad(totalHours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

function formatHumanDuration(totalSeconds: number, remaining: boolean, lang: Language): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (lang === 'en') {
    const parts: string[] = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (parts.length === 0 || (days === 0 && hours === 0)) {
      parts.push(`${seconds}s`);
    }
    const prefix = remaining ? 'Remaining: ' : 'Duration: ';
    return `${prefix}${parts.join(' ')}`;
  }

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} يوم`);
  if (hours > 0) parts.push(`${hours} ساعة`);
  if (minutes > 0) parts.push(`${minutes} دقيقة`);
  if (parts.length === 0 || (days === 0 && hours === 0)) {
    parts.push(`${seconds} ثانية`);
  }

  const prefix = remaining ? 'المتبقي: ' : 'المدة المحتسبة: ';
  return `${prefix}${parts.join(' و ')}`;
}

export function buildLocalRunnerScript(preset: ActivityPreset, fallbackAppId: string): string {
  const clientId = preset.applicationId.trim() || fallbackAppId.trim() || 'YOUR_DISCORD_APPLICATION_ID';

  const isHttp = (val?: string) => Boolean(val && /^https?:\/\/.+/i.test(val.trim()));

  const activity: Record<string, unknown> = {
    type: preset.activityType,
    instance: false,
  };
  const customName = preset.appName.trim();
  if (customName.length >= 2) {
    activity['name'] = customName.slice(0, 128);
  }
  const effectiveDetails = preset.details.trim() || (customName.length < 2 ? customName : '');
  if (effectiveDetails) {
    activity['details'] = effectiveDetails.slice(0, 128);
    if (isHttp(preset.detailsUrl)) activity['details_url'] = preset.detailsUrl!.trim();
  }
  const customEmoji = (preset.partyEmoji || '').trim().slice(0, 8);
  const rawState = preset.state.trim();
  const shouldEmbedCounterInState =
    preset.partyEnabled &&
    preset.partyMax >= 1 &&
    (Boolean(customEmoji) || preset.activityType !== 0);

  if (shouldEmbedCounterInState) {
    const badge = customEmoji
      ? `${customEmoji} (${preset.partySize}/${preset.partyMax})`
      : `(${preset.partySize}/${preset.partyMax})`;
    activity['state'] = (rawState ? `${rawState} ${badge}` : badge).slice(0, 128);
  } else if (rawState) {
    activity['state'] = rawState;
  }
  if (activity['state'] && isHttp(preset.stateUrl)) {
    activity['state_url'] = preset.stateUrl!.trim();
  }

  const displayType =
    preset.statusDisplayType === 0 || preset.statusDisplayType === 1 || preset.statusDisplayType === 2
      ? preset.statusDisplayType
      : 2;
  activity['status_display_type'] =
    displayType === 2 && activity['details'] ? 2 : displayType === 1 && activity['state'] ? 1 : 0;

  let timestampCode = '';
  if (
    preset.timestampMode === 'now' ||
    preset.timestampMode === 'since_connection' ||
    preset.timestampMode === 'since_app_start'
  ) {
    timestampCode = 'activity.timestamps = { start: Math.floor(Date.now() / 1000) };';
  } else if (preset.timestampMode === 'local_time') {
    timestampCode =
      'const _now = new Date(); activity.timestamps = { start: Math.floor(new Date(_now.getFullYear(), _now.getMonth(), _now.getDate()).getTime() / 1000) };';
  } else if (preset.timestampMode === 'cumulative') {
    const accumSec = Math.max(0, Math.floor(Number(preset.accumulatedSeconds) || 0));
    timestampCode = `activity.timestamps = { start: Math.floor(Date.now() / 1000) - ${accumSec} };`;
  } else if (preset.timestampMode === 'custom_start') {
    const tsParts: string[] = [];
    if (preset.customStartIso) {
      const startSec = Math.floor(Date.parse(preset.customStartIso) / 1000);
      if (!Number.isNaN(startSec)) tsParts.push(`start: ${startSec}`);
    }
    if (preset.customEndEnabled && preset.customEndIso) {
      const endSec = Math.floor(Date.parse(preset.customEndIso) / 1000);
      if (!Number.isNaN(endSec)) tsParts.push(`end: ${endSec}`);
    }
    if (tsParts.length > 0) {
      timestampCode = `activity.timestamps = { ${tsParts.join(', ')} };`;
    }
  } else if (preset.timestampMode === 'countdown' && preset.customEndIso) {
    const endSec = Math.floor(Date.parse(preset.customEndIso) / 1000);
    if (!Number.isNaN(endSec)) {
      timestampCode = `activity.timestamps = { start: Math.floor(Date.now() / 1000), end: ${endSec} };`;
    }
  }

  const isDiscordAsset = (val: string) => {
    const t = val.trim();
    return Boolean(t && !t.startsWith('/') && (/^https?:\/\//i.test(t) || /^[a-zA-Z0-9_-]{1,64}$/.test(t)));
  };

  const assets: Record<string, string> = {};
  if (isDiscordAsset(preset.largeImage)) {
    assets['large_image'] = preset.largeImage.trim();
    if (isHttp(preset.largeUrl)) assets['large_url'] = preset.largeUrl!.trim();
  }
  if (preset.largeText.trim()) assets['large_text'] = preset.largeText.trim();
  if (isDiscordAsset(preset.smallImage)) {
    assets['small_image'] = preset.smallImage.trim();
    if (isHttp(preset.smallUrl)) assets['small_url'] = preset.smallUrl!.trim();
  }
  if (preset.smallText.trim()) assets['small_text'] = preset.smallText.trim();
  if (Object.keys(assets).length > 0) activity['assets'] = assets;

  if (preset.partyEnabled && preset.partyMax >= 1 && !shouldEmbedCounterInState) {
    activity['party'] = {
      id: `party_${preset.id.slice(0, 12)}`,
      size: [preset.partySize, preset.partyMax],
    };
  }

  const validUserButtons = preset.buttons.filter(
    (b) => b.label.trim() && /^https?:\/\//i.test(b.url.trim()),
  );
  activity['buttons'] = getEffectiveActivityButtons(validUserButtons);

  return `#!/usr/bin/env node
// مشغّل نشاط ديسكورد المحلي — يعمل مباشرة على جهازك بدون تثبيت أي حزم خارجية
// التشغيل: node discord-presence-runner.mjs
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';

const CLIENT_ID = ${JSON.stringify(clientId)};
const activity = ${JSON.stringify(activity, null, 2)};
${timestampCode}

function encode(op, payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function getPipes() {
  if (process.platform === 'win32') {
    return Array.from({ length: 10 }, (_, i) => \`\\\\\\\\?\\\\pipe\\\\discord-ipc-\${i}\`);
  }
  const dirs = [process.env.XDG_RUNTIME_DIR, process.env.TMPDIR, '/tmp'].filter(Boolean);
  return dirs.flatMap((d) => Array.from({ length: 10 }, (_, i) => path.join(d, \`discord-ipc-\${i}\`)));
}

async function connect() {
  for (const pipe of getPipes()) {
    try {
      const sock = await new Promise((resolve, reject) => {
        const s = net.createConnection(pipe);
        s.once('connect', () => resolve(s));
        s.once('error', reject);
      });
      return sock;
    } catch {}
  }
  throw new Error('لم يتم العثور على تطبيق Discord Desktop مفتوحاً على الجهاز.');
}

const sock = await connect();
console.log('تم الاتصال بتطبيق ديسكورد المحلي بنجاح.');
sock.write(encode(0, { v: 1, client_id: CLIENT_ID }));

let buf = Buffer.alloc(0);
sock.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 8) {
    const op = buf.readInt32LE(0);
    const len = buf.readInt32LE(4);
    if (buf.length < 8 + len) break;
    const msg = JSON.parse(buf.subarray(8, 8 + len).toString('utf8'));
    buf = buf.subarray(8 + len);
    if (op === 1 && msg.evt === 'READY') {
      sock.write(encode(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: crypto.randomUUID() }));
      console.log('تم تفعيل النشاط بنجاح! أبقِ هذه النافذة مفتوحة لاستمرار النشاط (Ctrl+C للإيقاف).');
    } else if (op === 3) {
      sock.write(encode(4, msg));
    }
  }
});
`;
}

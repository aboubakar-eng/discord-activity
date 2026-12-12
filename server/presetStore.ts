import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityButton,
  ActivityPreset,
  ActivityTypeCode,
  StatusDisplayType,
  TimestampMode,
} from '../src/types/presence.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const PRESETS_FILE = path.resolve(DATA_DIR, 'presets.json');

interface StoreSchema {
  users: Record<string, ActivityPreset[]>;
}

function getDefaultPresets(): ActivityPreset[] {
  const nowIso = new Date().toISOString();
  const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
  const twoDaysAgo = new Date(Date.now() - 52 * 60 * 60 * 1000).toISOString().slice(0, 16);
  const twoHoursLater = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 16);

  return [
    {
      id: 'preset-gaming-night',
      presetName: 'سهرة قيمنق ليلية',
      applicationId: '',
      appName: 'Valorant Ranked',
      activityType: 0,
      details: 'رانك تنافسي مع الشباب',
      state: 'في اللوبي — خريطة Ascent',
      timestampMode: 'custom_start',
      accumulatedSeconds: 0,
      customStartIso: threeHoursAgo,
      customEndIso: twoHoursLater,
      largeImage: '/src/assets/images/preset_gaming_night_1797000079599.jpg',
      largeText: 'سهرة قيمنق 2026',
      smallImage: '',
      smallText: 'متصل باللعب',
      partyEnabled: true,
      partySize: 3,
      partyMax: 5,
      buttons: [
        { label: 'دخول السيرفر', url: 'https://discord.com' },
      ],
      updatedAt: nowIso,
    },
    {
      id: 'preset-watching-cinema',
      presetName: 'مشاهدة أنمي ومسلسلات',
      applicationId: '',
      appName: 'سينما منتصف الليل',
      activityType: 3,
      details: 'متابعة الحلقات الجديدة بجودة 4K',
      state: 'الموسم الثاني · الحلقة 14',
      timestampMode: 'cumulative',
      accumulatedSeconds: 5400,
      customStartIso: twoDaysAgo,
      customEndIso: twoHoursLater,
      largeImage: '/src/assets/images/preset_watching_cinema_1797000079052.jpg',
      largeText: 'وقت المشاهدة الخاص',
      smallImage: '',
      smallText: 'وضع المشاهدة',
      partyEnabled: false,
      partySize: 1,
      partyMax: 4,
      buttons: [
        { label: 'قائمة المشاهدة', url: 'https://myanimelist.net' },
      ],
      updatedAt: nowIso,
    },
    {
      id: 'preset-coding-studio',
      presetName: 'جلسة برمجة وتطوير',
      applicationId: '',
      appName: 'VS Code Studio',
      activityType: 0,
      details: 'تطوير تطبيق ويب على اللوكل هوست',
      state: 'TypeScript · React · Express',
      timestampMode: 'now',
      accumulatedSeconds: 0,
      customStartIso: threeHoursAgo,
      customEndIso: twoHoursLater,
      largeImage: '/src/assets/images/preset_coding_studio_1797000079210.jpg',
      largeText: 'وضع التركيز البرمجي',
      smallImage: '',
      smallText: 'شغّال على localhost',
      partyEnabled: false,
      partySize: 1,
      partyMax: 2,
      buttons: [
        { label: 'معاينة المشروع', url: 'https://github.com' },
      ],
      updatedAt: nowIso,
    },
    {
      id: 'preset-music-lofi',
      presetName: 'استماع موسيقى وهدوء',
      applicationId: '',
      appName: 'Vinyl Night Radio',
      activityType: 2,
      details: 'موسيقى هادئة للدراسة والتركيز',
      state: 'جلسة فينيل ليلية',
      timestampMode: 'countdown',
      accumulatedSeconds: 0,
      customStartIso: threeHoursAgo,
      customEndIso: twoHoursLater,
      largeImage: '/src/assets/images/preset_music_lofi_1797000079701.jpg',
      largeText: 'ألبوم المساء',
      smallImage: '',
      smallText: 'قيد التشغيل',
      partyEnabled: false,
      partySize: 1,
      partyMax: 1,
      buttons: [],
      updatedAt: nowIso,
    },
  ];
}

function ensureStorePathConfined(): void {
  const resolved = path.resolve(PRESETS_FILE);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Unsafe storage path');
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStore(): StoreSchema {
  try {
    ensureStorePathConfined();
    if (!fs.existsSync(PRESETS_FILE)) {
      return { users: {} };
    }
    const raw = fs.readFileSync(PRESETS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoreSchema;
    if (parsed && typeof parsed === 'object' && parsed.users && typeof parsed.users === 'object') {
      return parsed;
    }
  } catch {
    // Fallback to clean store if unreadable
  }
  return { users: {} };
}

function writeStore(store: StoreSchema): void {
  ensureStorePathConfined();
  const tempFile = path.resolve(DATA_DIR, `presets.${crypto.randomBytes(6).toString('hex')}.tmp`);
  fs.writeFileSync(tempFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tempFile, PRESETS_FILE);
}

function sanitizeImageOrAssetKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 512);
  if (!trimmed) return '';
  // Allow safe local generated assets or uploaded images
  if (trimmed.startsWith('/src/assets/images/') && !trimmed.includes('..')) {
    return trimmed;
  }
  if (/^\/api\/uploads\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(trimmed)) {
    return trimmed;
  }
  // Allow http/https URLs
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return '';
    }
  }
  // Allow Discord Developer Portal asset keys (alphanumeric, underscores, hyphens)
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 512);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function clampString(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, maxLen);
}

export function sanitizePresetInput(input: unknown, existingId?: string): ActivityPreset {
  const data = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;

  const rawType = Number(data['activityType']);
  const activityType: ActivityTypeCode =
    rawType === 0 || rawType === 2 || rawType === 3 || rawType === 5 ? rawType : 0;

  const rawMode = String(data['timestampMode'] || 'now');
  const timestampMode: TimestampMode =
    rawMode === 'now' ||
    rawMode === 'cumulative' ||
    rawMode === 'since_connection' ||
    rawMode === 'since_app_start' ||
    rawMode === 'local_time' ||
    rawMode === 'custom_start' ||
    rawMode === 'countdown' ||
    rawMode === 'none'
      ? rawMode
      : 'now';

  const rawAccum = Number(data['accumulatedSeconds']);
  const accumulatedSeconds =
    Number.isFinite(rawAccum) && rawAccum > 0
      ? Math.min(3_153_600_000, Math.floor(rawAccum))
      : 0;

  const rawButtons = Array.isArray(data['buttons']) ? data['buttons'] : [];
  const buttons: ActivityButton[] = rawButtons
    .slice(0, 2)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        label: clampString(obj['label'], 32),
        url: sanitizeHttpUrl(obj['url']),
      };
    })
    .filter((b) => b.label.length > 0 || b.url.length > 0);

  const partyMax = Math.max(1, Math.min(999, Math.floor(Number(data['partyMax']) || 4)));
  const partySize = Math.max(1, Math.min(partyMax, Math.floor(Number(data['partySize']) || 1)));

  const appIdRaw = clampString(data['applicationId'], 24);
  const applicationId = /^\d{17,20}$/.test(appIdRaw) ? appIdRaw : '';

  const rawDisplay = data['statusDisplayType'];
  const statusDisplayType: StatusDisplayType =
    rawDisplay === 0 || rawDisplay === 1 || rawDisplay === 2 ? rawDisplay : 2;

  return {
    id: existingId || `preset-${crypto.randomBytes(6).toString('hex')}`,
    presetName: clampString(data['presetName'], 64, 'نشاط جديد'),
    applicationId,
    appName: clampString(data['appName'], 128),
    activityType,
    statusDisplayType,
    customHeader: clampString(data['customHeader'], 32),
    details: clampString(data['details'], 128),
    detailsUrl: sanitizeHttpUrl(data['detailsUrl']),
    state: clampString(data['state'], 128),
    stateUrl: sanitizeHttpUrl(data['stateUrl']),
    timestampMode,
    accumulatedSeconds,
    customStartIso: clampString(data['customStartIso'], 40),
    customEndIso: clampString(data['customEndIso'], 40),
    customEndEnabled: Boolean(data['customEndEnabled']),
    largeImage: sanitizeImageOrAssetKey(data['largeImage']),
    largeText: clampString(data['largeText'], 128),
    largeUrl: sanitizeHttpUrl(data['largeUrl']),
    smallImage: sanitizeImageOrAssetKey(data['smallImage']),
    smallText: clampString(data['smallText'], 128),
    smallUrl: sanitizeHttpUrl(data['smallUrl']),
    partyEnabled: Boolean(data['partyEnabled']),
    partyEmoji: clampString(data['partyEmoji'], 8),
    partySize,
    partyMax,
    buttons,
    updatedAt: new Date().toISOString(),
  };
}

export function listUserPresets(ownerKey: string): ActivityPreset[] {
  const store = readStore();
  const existing = store.users[ownerKey];
  if (!existing || existing.length === 0) {
    const defaults = getDefaultPresets();
    store.users[ownerKey] = defaults;
    writeStore(store);
    return defaults;
  }
  return existing;
}

export function createUserPreset(ownerKey: string, input: unknown): ActivityPreset {
  const store = readStore();
  const list = store.users[ownerKey] ?? getDefaultPresets();
  const preset = sanitizePresetInput(input);
  store.users[ownerKey] = [preset, ...list].slice(0, 60);
  writeStore(store);
  return preset;
}

export function updateUserPreset(
  ownerKey: string,
  presetId: string,
  input: unknown,
): ActivityPreset | null {
  const store = readStore();
  const list = store.users[ownerKey] ?? getDefaultPresets();
  const idx = list.findIndex((p) => p.id === presetId);
  if (idx === -1) return null;
  const updated = sanitizePresetInput(input, presetId);
  list[idx] = updated;
  store.users[ownerKey] = list;
  writeStore(store);
  return updated;
}

export function deleteUserPreset(ownerKey: string, presetId: string): boolean {
  const store = readStore();
  const list = store.users[ownerKey] ?? getDefaultPresets();
  const filtered = list.filter((p) => p.id !== presetId);
  if (filtered.length === list.length) return false;
  store.users[ownerKey] = filtered;
  writeStore(store);
  return true;
}

export function addPresetAccumulatedSeconds(
  ownerKey: string,
  presetId: string,
  deltaSeconds: number,
): ActivityPreset | null {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return null;
  const store = readStore();
  const list = store.users[ownerKey];
  if (!list) return null;
  const idx = list.findIndex((p) => p.id === presetId);
  if (idx === -1) return null;
  const current = list[idx];
  const nextTotal = Math.min(
    3_153_600_000,
    Math.max(0, Math.floor(Number(current.accumulatedSeconds) || 0)) + Math.floor(deltaSeconds),
  );
  const updated: ActivityPreset = {
    ...current,
    accumulatedSeconds: nextTotal,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  store.users[ownerKey] = list;
  writeStore(store);
  return updated;
}

export function importUserPresets(
  ownerKey: string,
  rawItems: unknown[],
  mode: 'merge' | 'replace' = 'merge',
): { presets: ActivityPreset[]; importedCount: number } {
  const store = readStore();
  const existing = mode === 'replace' ? [] : [...(store.users[ownerKey] ?? listUserPresets(ownerKey))];
  const seenIds = new Set<string>();
  const sanitized: ActivityPreset[] = [];

  for (const item of rawItems.slice(0, 60)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawId = typeof obj['id'] === 'string' ? obj['id'].trim() : '';
    const safeId =
      /^[a-zA-Z0-9_-]{4,64}$/.test(rawId) && !seenIds.has(rawId)
        ? rawId
        : `preset-${crypto.randomBytes(6).toString('hex')}`;
    seenIds.add(safeId);
    sanitized.push(sanitizePresetInput(obj, safeId));
  }

  if (sanitized.length === 0) {
    return { presets: existing, importedCount: 0 };
  }

  const byId = new Map<string, ActivityPreset>();
  // Imported items come first (and update matching IDs when merging)
  for (const p of sanitized) {
    byId.set(p.id, p);
  }
  for (const p of existing) {
    if (!byId.has(p.id)) {
      byId.set(p.id, p);
    }
  }

  const nextList = Array.from(byId.values()).slice(0, 60);
  store.users[ownerKey] = nextList;
  writeStore(store);
  return { presets: nextList, importedCount: sanitized.length };
}


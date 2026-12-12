import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Download,
  ExternalLink,
  Languages,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Square,
  X,
  Zap,
} from 'lucide-react';
import type { ActivityPreset, DiscordUserProfile, RpcStatusResponse } from './types/presence';
import { toDatetimeLocalValue } from './lib/presenceUtils';
import { loadSavedLanguage, saveLanguage, TRANSLATIONS, type Language } from './lib/i18n';
import { DiscordConnectModal } from './components/DiscordConnectModal';
import { DesktopExeModal } from './components/DesktopExeModal';
import { DiscordPreviewCard, type EditableCardField } from './components/DiscordPreviewCard';
import { FieldEditModal } from './components/FieldEditModal';
import { LightningStrikeOverlay } from './components/LightningStrikeOverlay';
import { PresetsLibrary } from './components/PresetsLibrary';
import { SettingsModal } from './components/SettingsModal';

type ViewTab = 'editor' | 'presets';

interface AuthStatusPayload {
  connected: boolean;
  oauthConfigured: boolean;
  defaultApplicationId: string;
  redirectUri: string;
  user: DiscordUserProfile | null;
}

interface UpdateCheckInfo {
  updateAvailable: boolean;
  canSelfUpdate: boolean;
  isDesktopApp: boolean;
  currentCommit: string;
  latestCommit: string;
  latestLabel: string;
  publishedAt: string;
  assetId: string | null;
  releaseUrl: string;
}

const DEFAULT_RPC_STATUS: RpcStatusResponse = {
  ipcConnected: false,
  ipcClientId: null,
  ipcUser: null,
  activePresetId: null,
  activeStartedAt: null,
  platform: 'web',
  lastError: null,
  isLocalhostRuntime: false,
};

function createBlankPreset(defaultAppId: string, lang: Language): ActivityPreset {
  const twoHoursAgo = toDatetimeLocalValue(new Date(Date.now() - 2 * 3600 * 1000));
  const twoHoursLater = toDatetimeLocalValue(new Date(Date.now() + 2 * 3600 * 1000));
  const isEn = lang === 'en';
  return {
    id: `draft-${Date.now()}`,
    presetName: isEn ? 'New Preset' : 'قالب جديد',
    applicationId: defaultAppId,
    appName: 'Valorant Ranked',
    activityType: 0,
    statusDisplayType: 2,
    customHeader: '',
    details: isEn ? 'Competitive queue with friends' : 'رانك تنافسي مع الشباب',
    detailsUrl: '',
    state: isEn ? 'In Lobby — Ascent' : 'في اللوبي — خريطة Ascent',
    stateUrl: '',
    timestampMode: 'cumulative',
    accumulatedSeconds: 0,
    customStartIso: twoHoursAgo,
    customEndIso: twoHoursLater,
    customEndEnabled: false,
    largeImage: '/src/assets/images/preset_gaming_night_1797000079599.jpg',
    largeText: '',
    largeUrl: '',
    smallImage: '',
    smallText: isEn ? 'Online' : 'نشط',
    smallUrl: '',
    partyEnabled: true,
    partyEmoji: '',
    partySize: 3,
    partyMax: 5,
    buttons: [
      {
        label: isEn ? 'Join Server' : 'دخول السيرفر',
        url: 'https://discord.com',
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export default function App() {
  const [lang, setLang] = useState<Language>(() => loadSavedLanguage());
  const t = TRANSLATIONS[lang];

  const [bootLoading, setBootLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload>({
    connected: false,
    oauthConfigured: false,
    defaultApplicationId: '',
    redirectUri: '',
    user: null,
  });

  const [activeTab, setActiveTab] = useState<ViewTab>('editor');
  const [presets, setPresets] = useState<ActivityPreset[]>([]);
  const [draft, setDraft] = useState<ActivityPreset>(() => createBlankPreset('', loadSavedLanguage()));
  const [rpcStatus, setRpcStatus] = useState<RpcStatusResponse>(DEFAULT_RPC_STATUS);

  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('presence-studio-fx-enabled');
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });
  const [editingField, setEditingField] = useState<EditableCardField | null>(null);
  const [cardAnim, setCardAnim] = useState<{
    seq: number;
    dir: 'next' | 'prev' | null;
    active: boolean;
  }>({
    seq: 0,
    dir: null,
    active: false,
  });
  const strikeTimerRef = useRef<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(
    null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckInfo | null>(null);
  const [dismissedUpdateId, setDismissedUpdateId] = useState<string | null>(null);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const lastUpdateCheckRef = useRef<number>(0);

  // Sync HTML lang/dir and persist selected language
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    saveLanguage(lang);
  }, [lang]);

  // Persist animations setting
  const handleToggleAnimations = useCallback((enabled: boolean) => {
    setAnimationsEnabled(enabled);
    if (!enabled) {
      setCardAnim((prev) => ({ ...prev, active: false, dir: null }));
    }
    try {
      window.localStorage.setItem('presence-studio-fx-enabled', String(enabled));
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    return () => {
      if (strikeTimerRef.current !== null) {
        window.clearTimeout(strikeTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((kind: 'success' | 'info' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [authRes, presetsRes, rpcRes] = await Promise.all([
        fetch('/api/auth/status', { credentials: 'include' }),
        fetch('/api/presets', { credentials: 'include' }),
        fetch('/api/rpc/status', { credentials: 'include' }),
      ]);

      let defaultAppId = '';
      if (authRes.ok) {
        const parsedAuth = (await authRes.json()) as AuthStatusPayload;
        defaultAppId = parsedAuth.defaultApplicationId;
        setAuthStatus(parsedAuth);
      }

      if (presetsRes.ok) {
        const data = (await presetsRes.json()) as { presets: ActivityPreset[] };
        setPresets(data.presets);
        if (data.presets.length > 0) {
          setDraft((prev) => data.presets.find((p) => p.id === prev.id) ?? data.presets[0]);
        } else {
          setDraft(createBlankPreset(defaultAppId, loadSavedLanguage()));
        }
      }

      if (rpcRes.ok) {
        const rpc = (await rpcRes.json()) as RpcStatusResponse;
        setRpcStatus(rpc);
      }
    } catch {
      showToast('error', TRANSLATIONS[loadSavedLanguage()].toasts.localServerError);
    } finally {
      setBootLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Automatic update check on startup, every 5 minutes while open, and on window focus
  const checkForUpdates = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastUpdateCheckRef.current < 90_000) return;
    lastUpdateCheckRef.current = now;
    try {
      const resp = await fetch('/api/app/update-check', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as UpdateCheckInfo;
      setUpdateInfo(data);
    } catch {
      // Offline or unreachable — stay silent
    }
  }, []);

  useEffect(() => {
    void checkForUpdates(true);
    const interval = window.setInterval(() => {
      void checkForUpdates(true);
    }, 5 * 60 * 1000);
    const handleFocus = () => {
      void checkForUpdates(false);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [checkForUpdates]);

  const handleApplyUpdate = async () => {
    if (isApplyingUpdate) return;
    setIsApplyingUpdate(true);
    try {
      const resp = await fetch('/api/app/apply-update', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        restarting?: boolean;
        skipped?: boolean;
        error?: string;
      };
      if (data.skipped) {
        setIsApplyingUpdate(false);
        return;
      }
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || t.toasts.updateFailed);
      }
      showToast('success', t.toasts.updateApplied);
    } catch (err) {
      setIsApplyingUpdate(false);
      showToast('error', err instanceof Error ? err.message : t.toasts.updateFailed);
    }
  };

  const isDraftExisting = useMemo(
    () => presets.some((p) => p.id === draft.id),
    [presets, draft.id],
  );

  const currentPresetIndex = useMemo(
    () => presets.findIndex((p) => p.id === draft.id),
    [presets, draft.id],
  );

  const isDraftActive = rpcStatus.activePresetId === draft.id;

  const triggerCardLightning = useCallback(
    (dir: 'next' | 'prev') => {
      if (!animationsEnabled) {
        setCardAnim({ seq: 0, dir: null, active: false });
        return;
      }
      if (strikeTimerRef.current !== null) {
        window.clearTimeout(strikeTimerRef.current);
      }
      setCardAnim((prev) => ({ seq: prev.seq + 1, dir, active: true }));
      strikeTimerRef.current = window.setTimeout(() => {
        setCardAnim((prev) => ({ ...prev, active: false }));
      }, 520);
    },
    [animationsEnabled],
  );

  const handleSwitchPreset = useCallback(
    (step: 1 | -1) => {
      if (presets.length === 0) return;
      const nextIndex =
        currentPresetIndex === -1
          ? step === 1
            ? 0
            : presets.length - 1
          : (currentPresetIndex + step + presets.length) % presets.length;
      setDraft(presets[nextIndex]);
      triggerCardLightning(step === 1 ? 'next' : 'prev');
    },
    [presets, currentPresetIndex, triggerCardLightning],
  );

  useEffect(() => {
    if (
      activeTab !== 'editor' ||
      editingField !== null ||
      connectModalOpen ||
      desktopModalOpen ||
      settingsModalOpen ||
      presets.length <= 1
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSwitchPreset(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSwitchPreset(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    editingField,
    connectModalOpen,
    desktopModalOpen,
    settingsModalOpen,
    presets.length,
    handleSwitchPreset,
  ]);

  const handleSavePreset = async (forceNew = false) => {
    setIsSaving(true);
    try {
      const shouldCreate = forceNew || !isDraftExisting;
      const endpoint = shouldCreate ? '/api/presets' : `/api/presets/${encodeURIComponent(draft.id)}`;
      const method = shouldCreate ? 'POST' : 'PUT';
      const payload = forceNew
        ? { ...draft, presetName: `${draft.presetName} ${t.quickStrip.copySuffix}` }
        : draft;

      const resp = await fetch(endpoint, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!resp.ok) throw new Error('Save failed');
      const { preset: saved } = (await resp.json()) as { preset: ActivityPreset };

      setPresets((prev) =>
        shouldCreate ? [saved, ...prev] : prev.map((p) => (p.id === saved.id ? saved : p)),
      );
      setDraft(saved);

      if (!shouldCreate && rpcStatus.activePresetId === saved.id) {
        await handleActivatePreset(saved, true);
      }

      showToast('success', shouldCreate ? t.toasts.presetCreated : t.toasts.presetUpdated);
    } catch {
      showToast('error', t.toasts.presetSaveFailed);
    } finally {
      setIsSaving(false);
    }
  };

  const mergeSavedPreset = useCallback((savedPreset?: ActivityPreset | null) => {
    if (!savedPreset) return;
    setPresets((prev) => prev.map((p) => (p.id === savedPreset.id ? savedPreset : p)));
    setDraft((prev) =>
      prev.id === savedPreset.id
        ? { ...prev, accumulatedSeconds: savedPreset.accumulatedSeconds }
        : prev,
    );
  }, []);

  const handleActivatePreset = async (preset: ActivityPreset, silent = false) => {
    setIsActivating(true);
    try {
      let targetPreset = preset;
      const existingSaved = presets.find((p) => p.id === preset.id);

      // Ensure cumulative presets are saved in the library so their elapsed time persists
      if (preset.timestampMode === 'cumulative' && !existingSaved) {
        const createRes = await fetch('/api/presets', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(preset),
        });
        if (createRes.ok) {
          const { preset: created } = (await createRes.json()) as { preset: ActivityPreset };
          targetPreset = created;
          setPresets((prev) => [created, ...prev]);
          setDraft(created);
        }
      } else if (
        existingSaved &&
        existingSaved.applicationId.trim() !== preset.applicationId.trim()
      ) {
        // Persist updated per-preset Client ID automatically so it is never lost
        const updateRes = await fetch(`/api/presets/${encodeURIComponent(preset.id)}`, {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...existingSaved, applicationId: preset.applicationId.trim() }),
        });
        if (updateRes.ok) {
          const { preset: saved } = (await updateRes.json()) as { preset: ActivityPreset };
          setPresets((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        }
      }

      const resp = await fetch('/api/rpc/activity', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetPreset),
      });
      if (!resp.ok) throw new Error('RPC failed');
      const status = (await resp.json()) as RpcStatusResponse;
      mergeSavedPreset(status.savedPreset);
      setRpcStatus(status);

      // Auto-sync Discord profile from IPC handshake so user doesn't need to open Connect modal
      if (status.ipcUser) {
        setAuthStatus((prev) => ({
          ...prev,
          connected: true,
          user: status.ipcUser ?? prev.user,
        }));
      }

      if (!silent) {
        const hasAnyClientId = Boolean(
          targetPreset.applicationId.trim() || status.ipcClientId || authStatus.defaultApplicationId,
        );
        showToast(
          status.ipcConnected ? 'success' : 'info',
          status.ipcConnected
            ? t.toasts.activatedLive(targetPreset.presetName)
            : !hasAnyClientId
              ? lang === 'en'
                ? 'Click "Client ID" on the card to enter your Bot Application ID, then press Start Activity.'
                : 'اضغط على زر «معرّف البوت» أعلى البطاقة لإدخال Client ID ثم اضغط تشغيل النشاط.'
              : t.toasts.activatedPreview(targetPreset.presetName),
        );
      }
    } catch {
      showToast('error', t.toasts.activateFailed);
    } finally {
      setIsActivating(false);
    }
  };

  const handleLiveUpdatePresence = async () => {
    let payload = draft;
    if (
      isDraftActive &&
      draft.timestampMode === 'cumulative' &&
      rpcStatus.activeStartedAt !== null
    ) {
      const savedBase = presets.find((p) => p.id === draft.id)?.accumulatedSeconds;
      if (savedBase !== undefined && draft.accumulatedSeconds === savedBase) {
        const deltaSec = Math.max(0, Math.floor((Date.now() - rpcStatus.activeStartedAt) / 1000));
        payload = { ...draft, accumulatedSeconds: savedBase + deltaSec };
      }
    }
    await handleActivatePreset(payload);
  };

  const handleStopActivity = async () => {
    try {
      const resp = await fetch('/api/rpc/clear', {
        method: 'POST',
        credentials: 'include',
      });
      if (resp.ok) {
        const status = (await resp.json()) as RpcStatusResponse;
        mergeSavedPreset(status.savedPreset);
        setRpcStatus(status);
        showToast('info', t.toasts.stopped);
      }
    } catch {
      showToast('error', t.toasts.stopFailed);
    }
  };

  const handleDeletePreset = async (presetId: string) => {
    try {
      const resp = await fetch(`/api/presets/${encodeURIComponent(presetId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (resp.ok) {
        setPresets((prev) => {
          const next = prev.filter((p) => p.id !== presetId);
          if (draft.id === presetId) {
            setDraft(next[0] ?? createBlankPreset(authStatus.defaultApplicationId, lang));
          }
          return next;
        });
        if (rpcStatus.activePresetId === presetId) {
          setRpcStatus((prev) => ({ ...prev, activePresetId: null, activeStartedAt: null }));
        }
        showToast('info', t.toasts.deleted);
      }
    } catch {
      showToast('error', t.toasts.deleteFailed);
    }
  };

  const handleExportPresets = (singlePreset?: ActivityPreset) => {
    const sourceList = singlePreset ? [singlePreset] : presets;
    if (sourceList.length === 0) {
      showToast('info', t.toasts.noPresetsToExport);
      return;
    }

    // Preserve up-to-the-second elapsed time for a currently running cumulative preset
    const exportedList = sourceList.map((p) => {
      if (
        p.id === rpcStatus.activePresetId &&
        p.timestampMode === 'cumulative' &&
        rpcStatus.activeStartedAt !== null
      ) {
        const deltaSec = Math.max(0, Math.floor((Date.now() - rpcStatus.activeStartedAt) / 1000));
        return { ...p, accumulatedSeconds: Math.max(0, p.accumulatedSeconds || 0) + deltaSec };
      }
      return p;
    });

    const payload = {
      app: 'Presence Studio',
      version: 1,
      exportedAt: new Date().toISOString(),
      presets: exportedList,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const safeSlug = singlePreset
      ? singlePreset.presetName
          .trim()
          .replace(/[^\p{L}\p{N}_-]+/gu, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32) || 'preset'
      : 'all';

    const link = document.createElement('a');
    link.href = url;
    link.download = `presence-studio-${safeSlug}-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    showToast(
      'success',
      singlePreset
        ? t.toasts.exportedOne(singlePreset.presetName)
        : t.toasts.exportedMany(exportedList.length),
    );
  };

  const handleImportPresets = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      showToast('error', t.toasts.importTooLarge);
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;

      let rawItems: unknown[] = [];
      if (Array.isArray(parsed)) {
        rawItems = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj['presets'])) {
          rawItems = obj['presets'];
        } else if (typeof obj['presetName'] === 'string' || typeof obj['appName'] === 'string') {
          rawItems = [obj];
        }
      }

      if (rawItems.length === 0) {
        showToast('error', t.toasts.importNoValid);
        return;
      }

      const resp = await fetch('/api/presets/import', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presets: rawItems, mode: 'merge' }),
      });

      const data = (await resp.json()) as {
        presets?: ActivityPreset[];
        importedCount?: number;
        error?: string;
      };
      if (!resp.ok || !Array.isArray(data.presets)) {
        throw new Error(data.error || t.toasts.importFailed);
      }

      setPresets(data.presets);
      if (data.presets.length > 0) {
        setDraft((prev) => data.presets!.find((p) => p.id === prev.id) ?? data.presets![0]);
      }
      showToast('success', t.toasts.importSuccess(data.importedCount ?? rawItems.length));
    } catch (err) {
      showToast(
        'error',
        err instanceof SyntaxError
          ? t.toasts.importInvalidJson
          : err instanceof Error
            ? err.message
            : t.toasts.importFailed,
      );
    }
  };

  const handleConnectIpc = async (applicationId: string): Promise<RpcStatusResponse | null> => {
    try {
      const resp = await fetch('/api/rpc/connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId }),
      });
      if (resp.ok) {
        const status = (await resp.json()) as RpcStatusResponse;
        setRpcStatus(status);
        return status;
      }
    } catch {
      // Handled by caller
    }
    return null;
  };

  const handleDesktopAuthorized = useCallback(
    (user: DiscordUserProfile, applicationId: string) => {
      setAuthStatus((prev) => ({
        ...prev,
        connected: true,
        user,
        defaultApplicationId: applicationId || prev.defaultApplicationId,
      }));
      if (applicationId) {
        setDraft((prev) => ({ ...prev, applicationId }));
      }
      showToast('success', TRANSLATIONS[lang].toasts.desktopAuthorized(user.globalName));
    },
    [lang, showToast],
  );

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      setAuthStatus((prev) => ({ ...prev, connected: false, user: null }));
      setRpcStatus((prev) => ({ ...prev, ipcConnected: false, ipcUser: null }));
      showToast('info', t.toasts.loggedOut);
    } catch {
      showToast('error', t.toasts.logoutFailed);
    }
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#0E1014] flex items-center justify-center text-sm text-[#949BA4]">
        {t.loading}
      </div>
    );
  }

  const showUpdateBanner =
    Boolean(updateInfo?.updateAvailable) &&
    (!updateInfo?.assetId || dismissedUpdateId !== updateInfo.assetId);

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-[#0E1014] text-[#F2F3F5] flex flex-col">
      {/* Top Auto-Update Notification Banner */}
      {showUpdateBanner && updateInfo && (
        <div
          role="region"
          aria-label={t.updateBanner.availablePrefix}
          className="bg-[#1B2142] border-b border-[#5865F2]/40 sticky top-0 z-40"
        >
          <div className="max-w-[1200px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="w-7 h-7 rounded-lg bg-[#5865F2]/20 border border-[#5865F2]/40 flex items-center justify-center text-[#9BA4FF] shrink-0">
                <Download className="w-3.5 h-3.5" />
              </span>
              <div className="leading-snug">
                <span className="font-semibold text-white">
                  {t.updateBanner.availablePrefix}
                  {updateInfo.latestLabel ? ` (${updateInfo.latestLabel})` : ''}!
                </span>
                <span className="text-[#B5BAC1] ms-1.5">{t.updateBanner.availableSuffix}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleApplyUpdate}
                disabled={isApplyingUpdate}
                className="px-3.5 py-1.5 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-70 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                {isApplyingUpdate ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t.updateBanner.updating}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.updateBanner.updateNow}</span>
                  </>
                )}
              </button>

              {!isApplyingUpdate && (
                <button
                  type="button"
                  onClick={() => setDismissedUpdateId(updateInfo.assetId || 'dismissed')}
                  title={t.updateBanner.remindLater}
                  aria-label={t.updateBanner.closeAria}
                  className="p-1.5 text-[#949BA4] hover:text-white hover:bg-white/[0.08] rounded-lg cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Clean 3-Zone Top Bar */}
      <header
        className={`h-16 border-b border-white/[0.08] bg-[#0E1014] sticky z-30 ${
          showUpdateBanner ? 'top-[49px]' : 'top-0'
        }`}
      >
        <div className="max-w-[1200px] h-full mx-auto px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/app-icon.png"
              alt="Presence Studio"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-cover shrink-0"
            />
            <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
              Presence Studio
            </span>
          </div>

          {/* Zone 2: Minimal Nav */}
          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('editor')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'editor'
                  ? 'text-white border-b-2 border-[#5865F2]'
                  : 'text-[#949BA4] hover:text-white'
              }`}
            >
              {t.nav.editor}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('presets')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'presets'
                  ? 'text-white border-b-2 border-[#5865F2]'
                  : 'text-[#949BA4] hover:text-white'
              }`}
            >
              {t.nav.presets} ({presets.length})
            </button>
            <a
              href="https://presence-studio-gamma.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="py-1 text-[#949BA4] hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>{t.nav.website}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </nav>

          {/* Zone 3: Settings + Language Switcher + Discord Account Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              aria-label={t.nav.settingsAria}
              title={t.nav.settingsAria}
              className="p-2 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] text-[#B5BAC1] hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              aria-label={t.nav.switchLangAria}
              title={t.nav.switchLangAria}
              className="px-2.5 py-1.5 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] text-xs font-medium text-[#DBDEE1] hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-[#8C96F8]" />
              <span>{t.nav.switchLang}</span>
            </button>

            {authStatus.user ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] transition-colors cursor-pointer"
                >
                  {authStatus.user.avatarUrl ? (
                    <img
                      src={authStatus.user.avatarUrl}
                      alt={authStatus.user.globalName}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#5865F2] flex items-center justify-center text-[11px] font-bold text-white">
                      {authStatus.user.globalName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="text-xs font-medium text-white max-w-[120px] truncate">
                    {authStatus.user.globalName}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title={t.nav.logout}
                  aria-label={t.nav.logout}
                  className="p-2 text-[#949BA4] hover:text-white hover:bg-white/[0.06] rounded-lg cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConnectModalOpen(true)}
                className="px-4 py-2 text-xs font-semibold bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t.nav.connectDiscord}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-6 py-8 space-y-6">
        {toast && (
          <div
            role="status"
            className={`max-w-[520px] mx-auto px-4 py-2.5 rounded-xl text-xs font-medium border ${
              toast.kind === 'success'
                ? 'bg-[#23A55A]/12 border-[#23A55A]/30 text-[#86EFAC]'
                : toast.kind === 'error'
                  ? 'bg-[#DA373C]/12 border-[#DA373C]/30 text-[#FCA5A5]'
                  : 'bg-[#5865F2]/12 border-[#5865F2]/30 text-[#C7CEFF]'
            }`}
          >
            {toast.text}
          </div>
        )}

        {activeTab === 'editor' ? (
          <div className="max-w-[680px] mx-auto w-full py-2">
            {/* Flanking Gaming-Style Lightning Arrows + Centered Interactive Discord Card */}
            <div dir="ltr" className="flex items-center justify-center gap-3 sm:gap-6">
              {/* Physical Left Switch Arrow (Neutral at rest, ignites pink/violet on click & fades out) */}
              <button
                type="button"
                onClick={() => handleSwitchPreset(-1)}
                disabled={presets.length <= 1}
                aria-label={t.preview.prevPreset}
                title={t.preview.prevPreset}
                className={`group relative w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#15181F] hover:bg-[#1D2230] border border-white/[0.1] hover:border-white/[0.2] active:scale-95 disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center text-[#B5BAC1] hover:text-white transition-colors shrink-0 cursor-pointer ${
                  animationsEnabled && cardAnim.active && cardAnim.dir === 'prev'
                    ? 'animate-arrow-spark'
                    : ''
                }`}
              >
                {animationsEnabled && cardAnim.active && cardAnim.dir === 'prev' && (
                  <span
                    key={`left-fx-${cardAnim.seq}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-[1.5px] rounded-2xl p-[1.5px] bg-gradient-to-br from-[#EC4899] via-[#A855F7] to-[#5865F2] animate-arrow-gradient-fade"
                  >
                    <span className="relative flex w-full h-full rounded-[14.5px] bg-[#1B152C] items-center justify-center text-[#F9A8D4]">
                      <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 -translate-x-0.5" />
                      <Zap className="w-2.5 h-2.5 text-[#EC4899] absolute top-1.5 right-1.5" />
                    </span>
                  </span>
                )}
                <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 group-hover:-translate-x-0.5 transition-transform duration-150" />
              </button>

              {/* Focused Centered Card Column */}
              <div
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                className="flex-1 max-w-[490px] min-w-0 space-y-4"
              >
                {/* Compact Preset Title Bar (Rename + Index + New Preset) */}
                <div className="flex items-center justify-between gap-3 px-1">
                  <button
                    type="button"
                    onClick={() => setEditingField('presetName')}
                    title={t.preview.editPresetNameTitle}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-[#F2F3F5] hover:text-white group cursor-pointer min-w-0"
                  >
                    <span className="truncate">{draft.presetName || t.quickStrip.newPresetName}</span>
                    <Pencil className="w-3.5 h-3.5 text-[#949BA4] group-hover:text-[#8C96F8] transition-colors shrink-0" />
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    {currentPresetIndex >= 0 && presets.length > 0 && (
                      <span className="text-xs font-mono tabular-nums text-[#949BA4]">
                        {currentPresetIndex + 1} / {presets.length}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(createBlankPreset(authStatus.defaultApplicationId, lang));
                        triggerCardLightning('next');
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] text-[#B5BAC1] hover:text-white inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t.quickStrip.newPreset}</span>
                    </button>
                  </div>
                </div>

                {/* Animated Interactive Discord Profile Card with Pink/Violet Lightning Strike */}
                <div className="relative">
                  {animationsEnabled && cardAnim.active && cardAnim.dir && (
                    <LightningStrikeOverlay key={`bolt-${cardAnim.seq}`} direction={cardAnim.dir} />
                  )}
                  <div
                    key={animationsEnabled ? cardAnim.seq : 'static-card'}
                    className={
                      animationsEnabled && cardAnim.dir === 'next'
                        ? 'animate-lightning-next'
                        : animationsEnabled && cardAnim.dir === 'prev'
                          ? 'animate-lightning-prev'
                          : ''
                    }
                  >
                    <DiscordPreviewCard
                      preset={draft}
                      user={authStatus.user}
                      defaultApplicationId={authStatus.defaultApplicationId}
                      isLiveActive={isDraftActive}
                      ipcConnected={rpcStatus.ipcConnected}
                      activeStartedAt={isDraftActive ? rpcStatus.activeStartedAt : null}
                      ipcConnectedAt={rpcStatus.ipcConnectedAt ?? null}
                      appStartedAt={rpcStatus.appStartedAt ?? null}
                      nowMs={nowMs}
                      lang={lang}
                      onSelectField={setEditingField}
                      onChangePartyEmoji={(emoji) =>
                        setDraft((prev) => ({ ...prev, partyEmoji: emoji }))
                      }
                    />
                  </div>
                </div>

              {isDraftActive && !rpcStatus.ipcConnected && (
                <div className="bg-[#F0B232]/10 border border-[#F0B232]/30 rounded-xl p-3 flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#FDE68A] leading-snug">
                    {rpcStatus.isLocalhostRuntime && !draft.applicationId.trim()
                      ? lang === 'en'
                        ? 'Click "Client ID" on the card to enter your Bot Application ID and make sure Discord Desktop is open.'
                        : 'اضغط على «معرّف البوت» أعلى البطاقة لإدخال Client ID وتأكد من فتح Discord Desktop ليظهر النشاط.'
                      : t.controls.cloudNotice}
                  </span>
                  {!rpcStatus.isLocalhostRuntime && (
                    <button
                      type="button"
                      onClick={() => setDesktopModalOpen(true)}
                      className="px-3 py-1.5 bg-[#F0B232] hover:bg-[#D99E26] text-[#111214] font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t.controls.runLocally}
                    </button>
                  )}
                </div>
              )}

              {/* Primary Controls directly under card */}
              {isDraftActive ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleLiveUpdatePresence}
                      disabled={isActivating}
                      className="py-2.5 px-4 rounded-xl bg-[#23A55A] hover:bg-[#1E8E4C] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isActivating ? 'animate-spin' : ''}`} />
                      <span>
                        {isActivating ? t.controls.updatingActivity : t.controls.updateActivity}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleStopActivity}
                      className="py-2.5 px-4 rounded-xl bg-[#DA373C] hover:bg-[#C12D32] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>{t.controls.stopActivity}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSavePreset(false)}
                    disabled={isSaving}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {isSaving
                        ? t.controls.saving
                        : isDraftExisting
                          ? t.controls.saveChangesInPreset
                          : t.controls.saveAsPreset}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleActivatePreset(draft)}
                    disabled={isActivating}
                    className="py-2.5 px-4 rounded-xl bg-[#23A55A] hover:bg-[#1E8E4C] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>
                      {isActivating ? t.controls.startingActivity : t.controls.startActivity}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSavePreset(false)}
                    disabled={isSaving}
                    className="py-2.5 px-4 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {isSaving
                        ? t.controls.saving
                        : isDraftExisting
                          ? t.controls.saveChanges
                          : t.controls.saveAsPreset}
                    </span>
                  </button>
                </div>
              )}

              {isDraftExisting && (
                <button
                  type="button"
                  onClick={() => handleSavePreset(true)}
                  disabled={isSaving}
                  className="w-full py-2 px-3 rounded-xl bg-[#15181F] hover:bg-[#1E222D] border border-white/[0.08] text-[#B5BAC1] hover:text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <CopyPlus className="w-3.5 h-3.5" />
                  <span>{t.controls.saveAsNewSeparate}</span>
                </button>
              )}
              </div>

              {/* Physical Right Switch Arrow (Neutral at rest, ignites pink/violet on click & fades out) */}
              <button
                type="button"
                onClick={() => handleSwitchPreset(1)}
                disabled={presets.length <= 1}
                aria-label={t.preview.nextPreset}
                title={t.preview.nextPreset}
                className={`group relative w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#15181F] hover:bg-[#1D2230] border border-white/[0.1] hover:border-white/[0.2] active:scale-95 disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center text-[#B5BAC1] hover:text-white transition-colors shrink-0 cursor-pointer ${
                  animationsEnabled && cardAnim.active && cardAnim.dir === 'next'
                    ? 'animate-arrow-spark'
                    : ''
                }`}
              >
                {animationsEnabled && cardAnim.active && cardAnim.dir === 'next' && (
                  <span
                    key={`right-fx-${cardAnim.seq}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-[1.5px] rounded-2xl p-[1.5px] bg-gradient-to-br from-[#5865F2] via-[#A855F7] to-[#EC4899] animate-arrow-gradient-fade"
                  >
                    <span className="relative flex w-full h-full rounded-[14.5px] bg-[#1B152C] items-center justify-center text-[#F9A8D4]">
                      <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 translate-x-0.5" />
                      <Zap className="w-2.5 h-2.5 text-[#EC4899] absolute top-1.5 left-1.5" />
                    </span>
                  </span>
                )}
                <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 group-hover:translate-x-0.5 transition-transform duration-150" />
              </button>
            </div>
          </div>
        ) : (
          <PresetsLibrary
            presets={presets}
            activePresetId={rpcStatus.activePresetId}
            activeStartedAt={rpcStatus.activeStartedAt}
            nowMs={nowMs}
            lang={lang}
            onActivate={(preset) => handleActivatePreset(preset)}
            onStop={handleStopActivity}
            onEdit={(preset) => {
              setDraft(preset);
              setCardAnim({ seq: 0, dir: null, active: false });
              setActiveTab('editor');
            }}
            onDelete={handleDeletePreset}
            onCreateNew={() => {
              setDraft(createBlankPreset(authStatus.defaultApplicationId, lang));
              setCardAnim({ seq: 0, dir: null, active: false });
              setActiveTab('editor');
            }}
            onExportPresets={handleExportPresets}
            onImportPresets={handleImportPresets}
          />
        )}
      </main>

      {/* Settings Modal (Animations Toggle & Language) */}
      <SettingsModal
        open={settingsModalOpen}
        lang={lang}
        animationsEnabled={animationsEnabled}
        onToggleAnimations={handleToggleAnimations}
        onChangeLang={setLang}
        onClose={() => setSettingsModalOpen(false)}
      />

      {/* Focused Click-to-Edit Modal for Card Elements */}
      <FieldEditModal
        field={editingField}
        draft={draft}
        user={authStatus.user}
        defaultApplicationId={authStatus.defaultApplicationId}
        nowMs={nowMs}
        activeStartedAt={isDraftActive ? rpcStatus.activeStartedAt : null}
        ipcConnectedAt={rpcStatus.ipcConnectedAt ?? null}
        appStartedAt={rpcStatus.appStartedAt ?? null}
        lang={lang}
        onChange={setDraft}
        onClose={() => setEditingField(null)}
      />

      {/* Discord App vs Browser Real Connection Modal */}
      <DiscordConnectModal
        open={connectModalOpen}
        oauthConfigured={authStatus.oauthConfigured}
        defaultApplicationId={authStatus.defaultApplicationId}
        redirectUri={authStatus.redirectUri}
        rpcStatus={rpcStatus}
        activePreset={draft}
        presets={presets}
        lang={lang}
        onClose={() => setConnectModalOpen(false)}
        onConnected={loadWorkspaceData}
        onDesktopAuthorized={handleDesktopAuthorized}
        onConnectIpc={handleConnectIpc}
      />

      <DesktopExeModal
        open={desktopModalOpen}
        activePreset={draft}
        defaultApplicationId={authStatus.defaultApplicationId}
        onClose={() => setDesktopModalOpen(false)}
      />
    </div>
  );
}

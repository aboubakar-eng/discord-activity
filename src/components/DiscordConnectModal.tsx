import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Globe, Monitor, X } from 'lucide-react';
import type { ActivityPreset, DiscordUserProfile, RpcStatusResponse } from '../types/presence';
import { isTrustedOAuthOrigin } from '../lib/presenceUtils';
import { authorizeWithDiscordDesktop } from '../lib/discordDesktopRpc';

interface DiscordConnectModalProps {
  open: boolean;
  oauthConfigured: boolean;
  defaultApplicationId: string;
  redirectUri: string;
  rpcStatus: RpcStatusResponse;
  activePreset: ActivityPreset;
  presets: ActivityPreset[];
  onClose: () => void;
  onConnected: () => Promise<void>;
  onDesktopAuthorized: (user: DiscordUserProfile, applicationId: string) => void;
  onConnectIpc: (applicationId: string) => Promise<RpcStatusResponse | null>;
}

export function DiscordConnectModal({
  open,
  oauthConfigured,
  defaultApplicationId,
  redirectUri,
  rpcStatus,
  activePreset,
  presets,
  onClose,
  onConnected,
  onDesktopAuthorized,
  onConnectIpc,
}: DiscordConnectModalProps) {
  const [appIdInput, setAppIdInput] = useState('');
  const [busyMode, setBusyMode] = useState<'app' | 'browser' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const resolvedPresetAppId = useMemo(() => {
    const candidates = [
      activePreset.applicationId,
      rpcStatus.ipcClientId || '',
      ...presets.map((p) => p.applicationId),
      defaultApplicationId,
    ];
    for (const raw of candidates) {
      const cleaned = (raw || '').trim();
      if (/^\d{17,20}$/.test(cleaned)) return cleaned;
    }
    return '';
  }, [activePreset.applicationId, rpcStatus.ipcClientId, presets, defaultApplicationId]);

  const displayRedirectUri =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : redirectUri;

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) return;
    setAppIdInput(resolvedPresetAppId);
    setError(null);
    setInfo(null);
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setBusyMode(null);
        setError(null);
        onConnected().then(onClose);
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setBusyMode(null);
        setError(event.data.error || 'تعذّر إكمال التفويض بحساب ديسكورد.');
      }
    };

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('keydown', handleEsc);
      stopPolling();
    };
  }, [open, resolvedPresetAppId, onConnected, onClose]);

  if (!open) return null;

  const handleConnectViaApp = async () => {
    setError(null);
    setInfo(null);

    const trimmedAppId = appIdInput.trim();
    if (!/^\d{17,20}$/.test(trimmedAppId)) {
      setError('أدخل معرّف التطبيق (Client ID) الصحيح أولاً (17 إلى 20 رقماً).');
      return;
    }

    setBusyMode('app');
    setInfo('جاري الاتصال ببرنامج ديسكورد...');

    try {
      if (rpcStatus.isLocalhostRuntime) {
        const ipcResult = await onConnectIpc(trimmedAppId);
        if (ipcResult?.ipcConnected && ipcResult.ipcUser) {
          onDesktopAuthorized(ipcResult.ipcUser, trimmedAppId);
          setBusyMode(null);
          onClose();
          return;
        }
        if (ipcResult?.lastError) {
          setInfo(null);
          setError(ipcResult.lastError);
          setBusyMode(null);
          return;
        }
      }

      const desktopAuth = await authorizeWithDiscordDesktop(trimmedAppId, () => {
        setInfo('اضغط Authorize داخل برنامج ديسكورد لإتمام الربط.');
      });

      if (desktopAuth.ok) {
        try {
          await fetch('/api/auth/desktop-authorize', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: desktopAuth.code,
              clientId: trimmedAppId,
            }),
          });
        } catch {
          // Non-fatal if secrets aren't set
        }

        await onConnectIpc(trimmedAppId);
        onDesktopAuthorized(desktopAuth.user, trimmedAppId);
        setBusyMode(null);
        onClose();
        return;
      }

      setInfo(null);
      setError(desktopAuth.message);
    } catch {
      setInfo(null);
      setError('تعذّر الاتصال ببرنامج ديسكورد المحلي.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleConnectViaBrowser = async () => {
    setError(null);
    setInfo(null);
    setBusyMode('browser');

    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json()) as { url?: string; error?: string };

      if (!resp.ok || !data.url) {
        setBusyMode(null);
        setError(data.error || 'تعذّر بدء الربط عبر المتصفح.');
        return;
      }

      const popup = window.open(data.url, 'discord_oauth_popup', 'width=540,height=720');
      if (!popup) {
        setBusyMode(null);
        setError('اسمح بالنوافذ المنبثقة ثم أعد المحاولة.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setBusyMode(null);
        try {
          const statusRes = await fetch('/api/auth/status', { credentials: 'include' });
          if (statusRes.ok) {
            const st = (await statusRes.json()) as { connected?: boolean };
            if (st.connected) {
              await onConnected();
              onClose();
            }
          }
        } catch {
          // Ignore transient close check error
        }
      }, 500);
    } catch {
      setBusyMode(null);
      setError('حدث خطأ في الاتصال بالخادم.');
    }
  };

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(displayRedirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-discord-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#14171E] border border-white/[0.1] rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <h2 id="connect-discord-title" className="text-lg font-bold text-white">
            ربط حساب ديسكورد
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 text-[#949BA4] hover:text-white hover:bg-white/[0.06] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Client ID Field */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="connect-client-id" className="text-xs font-medium text-[#DBDEE1]">
              معرّف التطبيق (Client ID)
            </label>
            <a
              href="https://discord.com/developers/applications"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] text-[#8C96F8] hover:text-[#A9B1FF] transition-colors"
            >
              بوابة مطوري ديسكورد
            </a>
          </div>
          <input
            id="connect-client-id"
            type="text"
            dir="ltr"
            inputMode="numeric"
            value={appIdInput}
            onChange={(e) => setAppIdInput(e.target.value.replace(/[^\d]/g, '').slice(0, 20))}
            placeholder="مثال: 123456789012345678"
            className="w-full bg-[#0E1014] border border-white/[0.1] focus:border-[#5865F2] rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder-[#6D737D] text-left outline-none transition-colors"
          />
        </div>

        {/* Redirect URI Box (always visible so user can paste it into Discord Bot OAuth2 -> Redirects) */}
        <div className="space-y-1.5">
          <p className="text-xs text-[#949BA4]">
            أضف هذا الرابط في <span className="text-[#DBDEE1] font-medium">OAuth2 → Redirects</span> داخل البوت:
          </p>
          <div className="flex items-center gap-2 bg-[#0E1014] border border-white/[0.08] rounded-xl px-3 py-2">
            <code dir="ltr" className="flex-1 font-mono text-[11px] text-[#DBDEE1] truncate text-left">
              {displayRedirectUri}
            </code>
            <button
              type="button"
              onClick={handleCopyUri}
              className="px-2.5 py-1 text-[11px] text-[#DBDEE1] hover:text-white bg-[#1E222D] rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedUri ? <Check className="w-3 h-3 text-[#23A55A]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedUri ? 'تم' : 'نسخ'}</span>
            </button>
          </div>
        </div>

        {/* Clean Connection Buttons */}
        <div className={`grid grid-cols-1 ${oauthConfigured ? 'sm:grid-cols-2' : ''} gap-3 pt-1`}>
          <button
            type="button"
            onClick={handleConnectViaApp}
            disabled={busyMode !== null}
            className="p-3.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <Monitor className="w-4 h-4 shrink-0" />
            <span className="text-sm font-bold whitespace-nowrap">
              {busyMode === 'app' ? 'جاري الاتصال...' : 'اتصال مباشر بتطبيق ديسكورد'}
            </span>
          </button>

          {oauthConfigured && (
            <button
              type="button"
              onClick={handleConnectViaBrowser}
              disabled={busyMode !== null}
              className="p-3.5 rounded-xl bg-[#1C202A] hover:bg-[#252A36] border border-white/[0.1] disabled:opacity-60 text-white transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
            >
              <Globe className="w-4 h-4 text-[#8C96F8] shrink-0" />
              <span className="text-sm font-bold whitespace-nowrap">
                {busyMode === 'browser' ? 'جاري الفتح...' : 'عبر المتصفح'}
              </span>
            </button>
          )}
        </div>

        {/* Live Status / Error Feedback */}
        {info && (
          <p className="text-xs text-[#C7CEFF] bg-[#5865F2]/12 border border-[#5865F2]/30 rounded-lg p-3 leading-relaxed">
            {info}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="text-xs text-[#FCA5A5] bg-[#DA373C]/12 border border-[#DA373C]/30 rounded-lg p-3 leading-relaxed"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}



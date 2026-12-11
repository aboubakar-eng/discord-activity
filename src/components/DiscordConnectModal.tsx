import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Globe, Monitor, X } from 'lucide-react';
import type { ActivityPreset, DiscordUserProfile, RpcStatusResponse } from '../types/presence';
import { buildLocalRunnerScript, isTrustedOAuthOrigin } from '../lib/presenceUtils';
import { authorizeWithDiscordDesktop } from '../lib/discordDesktopRpc';

interface DiscordConnectModalProps {
  open: boolean;
  oauthConfigured: boolean;
  defaultApplicationId: string;
  redirectUri: string;
  rpcStatus: RpcStatusResponse;
  activePreset: ActivityPreset;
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
  onClose,
  onConnected,
  onDesktopAuthorized,
  onConnectIpc,
}: DiscordConnectModalProps) {
  const [appId, setAppId] = useState(
    activePreset.applicationId || rpcStatus.ipcClientId || defaultApplicationId || '',
  );
  const [busyMode, setBusyMode] = useState<'app' | 'browser' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const appIdInputRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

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
    if (!appId && defaultApplicationId) {
      setAppId(defaultApplicationId);
    }
  }, [open, appId, defaultApplicationId]);

  useEffect(() => {
    if (!open) return;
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
  }, [open, onConnected, onClose]);

  if (!open) return null;

  // Option 1: Real Discord Desktop App Authorize (triggers native Authorize prompt via 127.0.0.1:6463 + local IPC)
  const handleConnectViaApp = async () => {
    setError(null);
    setInfo(null);

    const effectiveAppId = appId.trim() || defaultApplicationId.trim();
    if (!/^\d{17,20}$/.test(effectiveAppId)) {
      setError('أدخل معرّف التطبيق (Application ID) أولاً حتى يظهر طلب التفويض داخل برنامج ديسكورد.');
      appIdInputRef.current?.focus();
      return;
    }

    setBusyMode('app');
    setInfo('جاري الاتصال ببرنامج ديسكورد المحلي...');

    try {
      // 1. Trigger native in-app Authorize dialog on the user's running Discord Desktop
      const desktopAuth = await authorizeWithDiscordDesktop(effectiveAppId, () => {
        setInfo('تم إرسال طلب التفويض إلى برنامج ديسكورد — اضغط Authorize داخل ديسكورد لإتمام الربط.');
      });

      if (desktopAuth.ok) {
        // Exchange code on backend if DISCORD_CLIENT_SECRET is configured
        try {
          await fetch('/api/auth/desktop-authorize', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: desktopAuth.code,
              clientId: effectiveAppId,
            }),
          });
        } catch {
          // Non-fatal if secrets aren't set yet
        }

        // Also connect server-side IPC pipe when running on localhost
        await onConnectIpc(effectiveAppId);
        onDesktopAuthorized(desktopAuth.user, effectiveAppId);
        setBusyMode(null);
        onClose();
        return;
      }

      // 2. Fallback on localhost: connect directly via OS IPC pipe (discord-ipc-0) which also returns real Discord user
      if (rpcStatus.isLocalhostRuntime) {
        const ipcResult = await onConnectIpc(effectiveAppId);
        if (ipcResult?.ipcConnected && ipcResult.ipcUser) {
          onDesktopAuthorized(ipcResult.ipcUser, effectiveAppId);
          setBusyMode(null);
          onClose();
          return;
        }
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

  // Option 2: Real Discord OAuth 2.0 via Browser Popup
  const handleConnectViaBrowser = async () => {
    setError(null);
    setInfo(null);
    setBusyMode('browser');

    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json()) as { url?: string; error?: string };

      if (!resp.ok || !data.url) {
        setBusyMode(null);
        setError(
          data.error ||
            'لتفعيل التفويض عبر المتصفح أضف DISCORD_CLIENT_ID و DISCORD_CLIENT_SECRET في Settings > Secrets.',
        );
        return;
      }

      const popup = window.open(data.url, 'discord_oauth_popup', 'width=540,height=720');
      if (!popup) {
        setBusyMode(null);
        setError('المتصفح منع النافذة المنبثقة. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.');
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

  const handleDownloadRunner = () => {
    const script = buildLocalRunnerScript(activePreset, appId || defaultApplicationId);
    const blob = new Blob([script], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `discord-rpc-${activePreset.id}.mjs`;
    a.click();
    URL.revokeObjectURL(url);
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
        className="w-full max-w-lg bg-[#14171E] border border-white/[0.1] rounded-2xl p-6 space-y-5 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="connect-discord-title" className="text-lg font-bold text-white">
              ربط وتفويض حساب ديسكورد
            </h2>
            <p className="text-xs text-[#949BA4] mt-1">
              اختر الربط عبر برنامج ديسكورد (يُظهر نافذة Authorize داخل التطبيق) أو عبر المتصفح.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 text-[#949BA4] hover:text-white hover:bg-white/[0.06] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Application ID Input (Needed for Discord Desktop Authorize) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="modalAppId" className="font-medium text-[#DBDEE1]">
              معرّف تطبيق ديسكورد (Application ID)
            </label>
            <a
              href="https://discord.com/developers/applications"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#8C96F8] hover:underline"
            >
              بوابة مطوري ديسكورد
            </a>
          </div>
          <input
            ref={appIdInputRef}
            id="modalAppId"
            type="text"
            dir="ltr"
            inputMode="numeric"
            maxLength={20}
            value={appId}
            onChange={(e) => setAppId(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="مثال: 123456789012345678"
            className="w-full px-3.5 py-2.5 text-sm font-mono text-left bg-[#0E1014] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg text-white placeholder:text-[#5B606E]"
          />
        </div>

        {/* Two Real Authorization Choices */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleConnectViaApp}
            disabled={busyMode !== null}
            className="p-4 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-right transition-colors flex flex-col justify-between gap-3 cursor-pointer"
          >
            <Monitor className="w-5 h-5" />
            <div>
              <p className="text-sm font-bold">
                {busyMode === 'app' ? 'بانتظار Authorize...' : 'تطبيق ديسكورد'}
              </p>
              <p className="text-[11px] text-white/80 mt-0.5 leading-snug">
                يرسل طلب تفويض مباشر إلى برنامج Discord Desktop المفتوح
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleConnectViaBrowser}
            disabled={busyMode !== null}
            className="p-4 rounded-xl bg-[#1C202A] hover:bg-[#252A36] border border-white/[0.1] disabled:opacity-60 text-white text-right transition-colors flex flex-col justify-between gap-3 cursor-pointer"
          >
            <Globe className="w-5 h-5 text-[#8C96F8]" />
            <div>
              <p className="text-sm font-bold">
                {busyMode === 'browser' ? 'جاري فتح المتصفح...' : 'عبر المتصفح'}
              </p>
              <p className="text-[11px] text-[#949BA4] mt-0.5 leading-snug">
                تفويض رسمي عبر صفحة ديسكورد (OAuth 2.0)
              </p>
            </div>
          </button>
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

        {/* Redirect URI Copy Box (Required by Discord for both Desktop Origin check & Browser OAuth) */}
        <div className="pt-3 border-t border-white/[0.08] space-y-2">
          <p className="text-[11px] text-[#949BA4]">
            أضف هذا الرابط في <span className="text-[#DBDEE1]">OAuth2 → Redirects</span> داخل تطبيقك في ديسكورد:
          </p>
          <div className="flex items-center gap-2 bg-[#0E1014] border border-white/[0.08] rounded-lg px-3 py-1.5">
            <code dir="ltr" className="flex-1 font-mono text-[11px] text-[#DBDEE1] truncate text-left">
              {displayRedirectUri}
            </code>
            <button
              type="button"
              onClick={handleCopyUri}
              className="px-2 py-1 text-[11px] text-[#DBDEE1] hover:text-white bg-[#1E222D] rounded inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedUri ? <Check className="w-3 h-3 text-[#23A55A]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedUri ? 'تم' : 'نسخ'}</span>
            </button>
          </div>
          {!oauthConfigured && (
            <p className="text-[11px] text-[#949BA4]">
              وللربط عبر المتصفح أضف{' '}
              <code className="font-mono text-[#DBDEE1]">DISCORD_CLIENT_ID</code> و{' '}
              <code className="font-mono text-[#DBDEE1]">DISCORD_CLIENT_SECRET</code> في Settings → Secrets.
            </p>
          )}
        </div>

        {/* Local Runner Shortcut Footer */}
        <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3 text-xs">
          <span className="text-[#949BA4]">
            {rpcStatus.ipcConnected ? 'متصل الآن بتطبيق ديسكورد المحلي' : 'تشغيل مباشر على جهازك بدون إعدادات؟'}
          </span>
          <button
            type="button"
            onClick={handleDownloadRunner}
            className="text-[#8C96F8] hover:text-white inline-flex items-center gap-1.5 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تنزيل المشغّل (.mjs)</span>
          </button>
        </div>
      </div>
    </div>
  );
}

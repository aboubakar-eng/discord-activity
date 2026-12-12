import { useEffect, useState } from 'react';
import { Download, MonitorDown, Power, RefreshCw, X } from 'lucide-react';
import type { ActivityPreset } from '../types/presence';
import { buildLocalRunnerScript } from '../lib/presenceUtils';

interface PresenceDesktopBridge {
  isElectron?: boolean;
  platform?: string;
  getAutoLaunch?: () => Promise<boolean>;
  setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
  minimizeToTray?: () => Promise<void>;
  quitApp?: () => Promise<void>;
}

declare global {
  interface Window {
    presenceDesktop?: PresenceDesktopBridge;
  }
}

interface DesktopExeModalProps {
  open: boolean;
  activePreset: ActivityPreset;
  defaultApplicationId: string;
  onClose: () => void;
}

export function DesktopExeModal({
  open,
  activePreset,
  defaultApplicationId,
  onClose,
}: DesktopExeModalProps) {
  const isElectron = typeof window !== 'undefined' && Boolean(window.presenceDesktop?.isElectron);
  const [autoLaunch, setAutoLaunch] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    if (isElectron && window.presenceDesktop?.getAutoLaunch) {
      window.presenceDesktop.getAutoLaunch().then(setAutoLaunch).catch(() => {});
    }
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isElectron, onClose]);

  if (!open) return null;

  const handleDownloadZip = async () => {
    setError(null);
    setDownloading(true);
    try {
      const resp = await fetch('/api/desktop/bundle.zip');
      if (!resp.ok) throw new Error('Download failed');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Presence-Studio-Windows.zip';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('تعذّر تحميل حزمة التطبيق. أعد المحاولة.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadQuickRunner = () => {
    const script = buildLocalRunnerScript(activePreset, defaultApplicationId);
    const blob = new Blob([script], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `discord-rpc-${activePreset.id}.mjs`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadUpdater = () => {
    const a = document.createElement('a');
    a.href = '/api/desktop/update.bat';
    a.download = 'update.bat';
    a.click();
  };

  const handleToggleAutoLaunch = async () => {
    if (!window.presenceDesktop?.setAutoLaunch) return;
    const next = await window.presenceDesktop.setAutoLaunch(!autoLaunch);
    setAutoLaunch(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="desktop-exe-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#14171E] border border-white/[0.1] rounded-2xl p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="desktop-exe-title" className="text-lg font-bold text-white">
              {isElectron ? 'إعدادات تطبيق سطح المكتب' : 'تطبيق سطح المكتب (Windows .exe)'}
            </h2>
            <p className="text-xs text-[#949BA4] mt-1 leading-relaxed">
              {isElectron
                ? 'التطبيق يعمل محلياً مع ربط مباشر بتطبيق ديسكورد وحفظ دائم في جهازك.'
                : 'نفس التصميم بالكامل كتطبيق ويندوز مستقل يعمل في شريط المهام ويرتبط بديسكورد مباشرة.'}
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

        {isElectron ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-[#0E1014] border border-white/[0.08] rounded-xl px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-white">التشغيل التلقائي مع ويندوز</p>
                <p className="text-[11px] text-[#949BA4] mt-0.5">يفتح التطبيق تلقائياً عند تشغيل الجهاز</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoLaunch}
                onClick={handleToggleAutoLaunch}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  autoLaunch ? 'bg-[#5865F2] text-white' : 'bg-[#1F2430] text-[#949BA4]'
                }`}
              >
                {autoLaunch ? 'مفعّل' : 'معطّل'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.presenceDesktop?.minimizeToTray?.()}
                className="py-2.5 px-3 rounded-xl bg-[#1C202A] hover:bg-[#252A36] border border-white/[0.08] text-xs font-medium text-white cursor-pointer"
              >
                إخفاء في شريط المهام
              </button>
              <button
                type="button"
                onClick={() => window.presenceDesktop?.quitApp?.()}
                className="py-2.5 px-3 rounded-xl bg-[#DA373C]/15 hover:bg-[#DA373C]/25 border border-[#DA373C]/30 text-xs font-semibold text-[#FCA5A5] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>إنهاء التطبيق</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Primary Download CTA */}
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading}
              className="w-full py-3 px-4 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <MonitorDown className="w-4 h-4" />
              <span>{downloading ? 'جاري تجهيز الملف...' : 'تحميل حزمة تطبيق Windows (.zip)'}</span>
            </button>

            {error && (
              <p role="alert" className="text-xs text-[#FCA5A5] bg-[#DA373C]/12 border border-[#DA373C]/30 rounded-lg p-3">
                {error}
              </p>
            )}

            {/* Clear Steps */}
            <div className="bg-[#0E1014] border border-white/[0.08] rounded-xl p-4 space-y-2.5 text-xs text-[#B5BAC1]">
              <p className="font-semibold text-white">طريقة التشغيل والتحديث على ويندوز:</p>
              <p>1. فك الضغط عن الملف المحمّل على سطح المكتب (تأكد من وجود Node.js).</p>
              <p>
                2. للتشغيل الفوري اضغط{' '}
                <code dir="ltr" className="font-mono text-white bg-[#1C202A] px-1.5 py-0.5 rounded">
                  run-desktop.bat
                </code>
                ، أو لبناء ملف مستقل اضغط{' '}
                <code dir="ltr" className="font-mono text-white bg-[#1C202A] px-1.5 py-0.5 rounded">
                  build-exe.bat
                </code>{' '}
                وستجد{' '}
                <code dir="ltr" className="font-mono text-[#8C96F8]">
                  Presence-Studio.exe
                </code>{' '}
                في مجلد <code dir="ltr" className="font-mono text-white">release</code>.
              </p>
              <p>
                3. للتحديث لاحقاً بضغطة واحدة من{' '}
                <code dir="ltr" className="font-mono text-[#8C96F8]">
                  aboubakar-eng/discord-activity
                </code>
                ، شغّل{' '}
                <code dir="ltr" className="font-mono text-white bg-[#1C202A] px-1.5 py-0.5 rounded">
                  update.bat
                </code>{' '}
                (يسحب آخر تحديث تلقائياً دون المساس بقوالبك أو وقتك المحفوظ).
              </p>
            </div>

            {/* Secondary Downloads */}
            <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs">
              <button
                type="button"
                onClick={handleDownloadUpdater}
                className="text-[#8C96F8] hover:text-white inline-flex items-center gap-1.5 font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحميل ملف التحديث (update.bat)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadQuickRunner}
                className="text-[#949BA4] hover:text-white inline-flex items-center gap-1.5 font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>مشغّل سريع (.mjs)</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

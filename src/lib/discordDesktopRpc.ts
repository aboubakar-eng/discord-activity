import type { DiscordUserProfile } from '../types/presence';

export type DesktopAuthResult =
  | {
      ok: true;
      user: DiscordUserProfile;
      code: string;
    }
  | {
      ok: false;
      reason: 'invalid_client' | 'invalid_origin' | 'denied' | 'not_running' | 'timeout' | 'error';
      message: string;
    };

interface DiscordRpcMessage {
  cmd?: string;
  evt?: string | null;
  nonce?: string | null;
  data?: {
    code?: string | number;
    message?: string;
    user?: {
      id?: string;
      username?: string;
      global_name?: string | null;
      avatar?: string | null;
    };
  };
}

function buildProfileFromRpcUser(raw: {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}): DiscordUserProfile {
  const avatarUrl = raw.avatar
    ? `https://cdn.discordapp.com/avatars/${raw.id}/${raw.avatar}.${
        raw.avatar.startsWith('a_') ? 'gif' : 'png'
      }?size=256`
    : null;

  return {
    id: raw.id,
    username: raw.username,
    globalName: raw.global_name || raw.username,
    avatarUrl,
    bannerColor: '#5865F2',
    authenticated: true,
    source: 'ipc',
  };
}

function probeAndAuthorizeOnPort(
  port: number,
  clientId: string,
  onWaitingForApproval?: () => void,
): Promise<{ connected: boolean; result?: DesktopAuthResult }> {
  return new Promise((resolve) => {
    let settled = false;
    let opened = false;
    let readyUser: DiscordUserProfile | null = null;
    const authNonce =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `auth-${Date.now()}-${Math.random().toString(16).slice(2)}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(
        `ws://127.0.0.1:${port}/?v=1&client_id=${encodeURIComponent(clientId)}`,
      );
    } catch {
      resolve({ connected: false });
      return;
    }

    const done = (payload: { connected: boolean; result?: DesktopAuthResult }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(connectTimer);
      window.clearTimeout(approvalTimer);
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
      resolve(payload);
    };

    // Fast timeout to detect whether Discord Desktop is listening on this port
    const connectTimer = window.setTimeout(() => {
      if (!opened) {
        done({ connected: false });
      }
    }, 1200);

    // Generous timeout once Discord pops up the native Authorize prompt
    let approvalTimer = 0;

    ws.onopen = () => {
      opened = true;
      window.clearTimeout(connectTimer);
      approvalTimer = window.setTimeout(() => {
        done({
          connected: true,
          result: {
            ok: false,
            reason: 'timeout',
            message: 'انتهت مهلة انتظار الموافقة داخل تطبيق ديسكورد. أعد المحاولة واضغط Authorize.',
          },
        });
      }, 90_000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as DiscordRpcMessage;

        if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
          const u = msg.data?.user;
          if (u?.id && u?.username) {
            readyUser = buildProfileFromRpcUser({
              id: u.id,
              username: u.username,
              global_name: u.global_name,
              avatar: u.avatar,
            });
          }

          onWaitingForApproval?.();

          // Ask Discord Desktop to display the native Authorize prompt
          ws.send(
            JSON.stringify({
              cmd: 'AUTHORIZE',
              args: {
                client_id: clientId,
                scopes: ['identify'],
              },
              nonce: authNonce,
            }),
          );
          return;
        }

        if (msg.cmd === 'AUTHORIZE' && msg.nonce === authNonce) {
          if (msg.evt === 'ERROR') {
            const errCode = Number(msg.data?.code);
            if (errCode === 5000 || errCode === 4009) {
              done({
                connected: true,
                result: {
                  ok: false,
                  reason: 'denied',
                  message: 'تم رفض أو إلغاء التفويض داخل تطبيق ديسكورد.',
                },
              });
              return;
            }
            done({
              connected: true,
              result: {
                ok: false,
                reason: 'error',
                message: msg.data?.message || 'رفض تطبيق ديسكورد طلب التفويض.',
              },
            });
            return;
          }

          const code = typeof msg.data?.code === 'string' ? msg.data.code : '';
          if (code && readyUser) {
            done({
              connected: true,
              result: {
                ok: true,
                user: readyUser,
                code,
              },
            });
            return;
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = (closeEvent) => {
      if (settled) return;
      if (!opened && closeEvent.code === 1006) {
        done({ connected: false });
        return;
      }
      if (closeEvent.code === 4000) {
        done({
          connected: true,
          result: {
            ok: false,
            reason: 'invalid_origin',
            message:
              'تطبيق ديسكورد رفض مصدر الموقع (Invalid Origin). أضف رابط الموقع في OAuth2 → Redirects داخل بوابة مطوري ديسكورد ثم أعد المحاولة.',
          },
        });
        return;
      }
      if (closeEvent.code === 4002 || closeEvent.code === 4004) {
        done({
          connected: true,
          result: {
            ok: false,
            reason: 'invalid_client',
            message: 'معرّف التطبيق (Application ID) غير صحيح.',
          },
        });
        return;
      }
      done({
        connected: opened,
        result: opened
          ? {
              ok: false,
              reason: 'error',
              message: 'أُغلق الاتصال مع تطبيق ديسكورد قبل إتمام التفويض.',
            }
          : undefined,
      });
    };

    ws.onerror = () => {
      if (!opened) {
        done({ connected: false });
      }
    };
  });
}

/**
 * Connects directly to the user's running Discord Desktop client (127.0.0.1:6463..6472)
 * and triggers Discord's native in-app Authorize dialog.
 */
export async function authorizeWithDiscordDesktop(
  clientId: string,
  onWaitingForApproval?: () => void,
): Promise<DesktopAuthResult> {
  const trimmed = clientId.trim();
  if (!/^\d{17,20}$/.test(trimmed)) {
    return {
      ok: false,
      reason: 'invalid_client',
      message: 'أدخل معرّف التطبيق (Application ID) المكون من 17 إلى 20 رقماً أولاً.',
    };
  }

  for (let port = 6463; port <= 6472; port++) {
    const attempt = await probeAndAuthorizeOnPort(port, trimmed, onWaitingForApproval);
    if (attempt.connected && attempt.result) {
      return attempt.result;
    }
  }

  return {
    ok: false,
    reason: 'not_running',
    message:
      'لم يتم العثور على برنامج Discord Desktop مفتوحاً على جهازك (أو المتصفح يمنع الاتصال المحلي بـ 127.0.0.1). افتح برنامج ديسكورد أو اختر «عبر المتصفح».',
  };
}

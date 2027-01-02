import {
  apiGetPushSubscriptionStatus,
  apiGetVapidPublicKey,
  apiSubscribeWebPush,
  apiUnsubscribeWebPush,
  WebPushSubscriptionStatusResponse,
} from '@/services/api';

export interface PushClientSupport {
  supported: boolean;
  reason?: string;
}

export function getWebPushSupport(): PushClientSupport {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'Unavailable on server' };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'Background Web Push requires HTTPS (or localhost).',
    };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return {
      supported: false,
      reason: 'This browser does not support Web Push notifications.',
    };
  }
  return { supported: true };
}

export function isWebPushSupported(): boolean {
  return getWebPushSupport().supported;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function bufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function detectDeviceAndBrowser(userAgent?: string): {
  device_info: string;
  browser_info: string;
} {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const platform = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Unknown OS';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return {
    device_info: `${isMobile ? 'Mobile' : 'Desktop'} (${platform})`,
    browser_info: browser,
  };
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return registration;
}

async function resolveVapidPublicKey(): Promise<string> {
  try {
    const res = await apiGetVapidPublicKey();
    if (res.public_key) return res.public_key;
  } catch {
    // Fallback to build-time public env variable if backend temporarily unavailable
  }
  const envKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || '';
  if (!envKey) {
    throw new Error('VAPID public key is not configured on the server.');
  }
  return envKey;
}

async function extractSubscriptionPayload(subscription: PushSubscription) {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh || bufferToBase64Url(subscription.getKey('p256dh'));
  const auth = json.keys?.auth || bufferToBase64Url(subscription.getKey('auth'));
  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error('Browser push subscription keys are incomplete.');
  }
  const meta = detectDeviceAndBrowser();
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh, auth },
    device_info: meta.device_info,
    browser_info: meta.browser_info,
  };
}

export async function subscribeToWebPush(): Promise<{
  permission: NotificationPermission;
  subscribed: boolean;
}> {
  const support = getWebPushSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Web Push is not supported in this browser.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return { permission, subscribed: false };
  }

  const registration = await registerPushServiceWorker();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const publicKey = await resolveVapidPublicKey();
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const payload = await extractSubscriptionPayload(subscription);
  await apiSubscribeWebPush(payload);
  return { permission, subscribed: true };
}

export async function syncExistingPushSubscription(): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    const registration = await registerPushServiceWorker();
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return false;
    const payload = await extractSubscriptionPayload(subscription);
    await apiSubscribeWebPush(payload);
    return true;
  } catch {
    return false;
  }
}

export async function unsubscribeFromWebPush(): Promise<boolean> {
  if (!isWebPushSupported()) return false;

  try {
    const registration = await registerPushServiceWorker();
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return false;

    try {
      await apiUnsubscribeWebPush(subscription.endpoint);
    } catch {
      // Proceed to unsubscribe locally even if backend record was already gone
    }
    await subscription.unsubscribe();
    return true;
  } catch {
    return false;
  }
}

export async function getBrowserPushStatus(): Promise<{
  permission: NotificationPermission | 'unsupported';
  browserSubscribed: boolean;
  serverStatus: WebPushSubscriptionStatusResponse | null;
}> {
  if (!isWebPushSupported()) {
    return {
      permission: 'unsupported',
      browserSubscribed: false,
      serverStatus: null,
    };
  }

  const permission = Notification.permission;
  let endpoint: string | undefined;
  let browserSubscribed = false;

  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      browserSubscribed = true;
      endpoint = sub.endpoint;
    }
  } catch {
    // ignore
  }

  try {
    const serverStatus = await apiGetPushSubscriptionStatus(endpoint);
    return { permission, browserSubscribed, serverStatus };
  } catch {
    return { permission, browserSubscribed, serverStatus: null };
  }
}

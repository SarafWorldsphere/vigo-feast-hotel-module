self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function resolveNotificationRoute(rawUrl, orderId) {
  let cleanPath = '/';
  try {
    const parsed = new URL(rawUrl || '/', self.location.origin);
    if (parsed.origin === self.location.origin) {
      cleanPath = parsed.pathname || '/';
    }
  } catch {
    cleanPath = '/';
  }

  let page = 'dashboard';
  if (cleanPath.startsWith('/orders')) page = 'orders';
  else if (cleanPath.startsWith('/delivery')) page = 'delivery';
  else if (cleanPath.startsWith('/notifications')) page = 'notifications';
  else if (cleanPath.startsWith('/settings')) page = 'settings';
  else if (cleanPath.startsWith('/refunds')) page = 'refunds';
  else if (cleanPath.startsWith('/reviews')) page = 'reviews';

  const target = new URL('/', self.location.origin);
  if (page !== 'dashboard') {
    target.searchParams.set('page', page);
  }
  if (orderId) {
    target.searchParams.set('order_id', String(orderId));
  }
  return {
    page,
    orderId: orderId ? String(orderId) : null,
    targetUrl: target.toString(),
  };
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'VIGO Feast Partner',
    body: 'You have a new restaurant notification.',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-72x72.png',
    tag: 'vigo-partner-default',
    requireInteraction: false,
    data: { url: '/orders', order_id: null },
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          ...payload,
          ...parsed,
          data: {
            ...payload.data,
            ...(parsed.data || {}),
          },
        };
      }
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || 'VIGO Feast Partner', {
      body: payload.body || '',
      icon: payload.icon || '/icons/icon-192x192.png',
      badge: payload.badge || '/icons/badge-72x72.png',
      tag: payload.tag || 'vigo-partner-default',
      requireInteraction: Boolean(payload.requireInteraction),
      data: payload.data || { url: '/orders' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const notifData = event.notification.data || {};
  const resolved = resolveNotificationRoute(notifData.url, notifData.order_id);

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (client.url && client.url.startsWith(self.location.origin)) {
            client.postMessage({
              type: 'PUSH_NAVIGATE',
              page: resolved.page,
              orderId: resolved.orderId,
            });
            if ('focus' in client) {
              return client.focus();
            }
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(resolved.targetUrl);
        }
        return undefined;
      })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const oldSubscription = event.oldSubscription;
        const appServerKey = oldSubscription?.options?.applicationServerKey;
        if (appServerKey) {
          await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          });
        }
      } catch {
        // Active page listeners will re-sync on PUSH_SUBSCRIPTION_CHANGED if needed.
      }

      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clients) {
        client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
      }
    })()
  );
});

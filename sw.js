const CACHE_NAME = 'pantry-zero-v4';
const APP_SHELL = [
    './index.html',
    './manifest.json',
    './icon-192.png',
    './icon-512.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    const isAppShell = url.origin === self.location.origin;

    if (isAppShell) {
        event.respondWith(
            caches.match(req).then((cached) => cached || fetch(req).then((res) => {
                const clone = res.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
                return res;
            }).catch(() => cached))
        );
    } else {
        event.respondWith(fetch(req).catch(() => caches.match(req)));
    }
});

// Melhor esforço: em Android/Chrome instalado, o browser pode acordar o
// service worker uma vez por dia (sem hora garantida) para verificarmos
// validades mesmo com a app fechada. Não existe equivalente no iOS/Safari —
// aí só é possível verificar quando a app é aberta.
self.addEventListener('periodicsync', (event) => {
    if (event.tag === 'pantry-daily-check') {
        event.waitUntil(checkExpiryFromSnapshot());
    }
});

async function checkExpiryFromSnapshot() {
    try {
        const cache = await caches.open('pantry-data-v1');
        const res = await cache.match('/pantry-data.json');
        if (!res) return;
        const data = await res.json();
        const pantry = Array.isArray(data.pantry) ? data.pantry : [];
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const expiringSoon = pantry.filter((item) => {
            if (!item.date) return false;
            const d = new Date(item.date); d.setHours(0, 0, 0, 0);
            if (isNaN(d.getTime())) return false;
            return Math.ceil((d - today) / 86400000) <= 3;
        });
        if (expiringSoon.length === 0) return;
        await self.registration.showNotification('⚠️ Alimentos a Expirar!', {
            body: expiringSoon.map((i) => `• ${i.name}`).join('\n'),
            tag: 'pantry-alert',
            vibrate: [100, 50, 100]
        });
    } catch (e) { /* silencioso — melhor esforço */ }
}

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window' }).then((clientList) => {
            if (clientList.length > 0) return clientList[0].focus();
            return self.clients.openWindow('./index.html');
        })
    );
});

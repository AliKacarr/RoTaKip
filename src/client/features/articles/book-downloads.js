// Kitaplık › kitapları internetsiz okumak için indirme (yalnız Android uygulamasında).
// İndirme, saklama ve internetsiz yanıtlama public/offline-worker.js'tedir ("Kitaplık (kitaplar)");
// bu dosya sayfadan işçiye mesaj kanalıyla `book-download` / `book-remove` / `book-list` gönderir.
// Web sitesinde işçi kayıtlı olmadığından `isSupported()` false döner; kitaplar ağdan okunur.
//
//   window.RoTaKipBookDownloads.isSupported()                   → boolean
//   await window.RoTaKipBookDownloads.list()                    → { <slug>: { base, title, contentVersion, downloadedAt, bytes } }
//   await window.RoTaKipBookDownloads.isDownloaded(slug)        → kayıt ya da null
//   await window.RoTaKipBookDownloads.download(slug, { onProgress(loaded, total) })
//   await window.RoTaKipBookDownloads.remove(slug)
// İndirme/kaldırma sonrası `rotakip:book-downloads-changed` olayı ({ detail: { books } }) yayınlanır.
// Kur'an ile Mealli Kur'an aynı paketi paylaşır: biri indirilince/kaldırılınca ikisi birlikte değişir.
(function () {
    'use strict';

    const CHANGED_EVENT = 'rotakip:book-downloads-changed';
    const SHORT_REQUEST_TIMEOUT_MS = 15000;
    let lastList = null;

    function isSupported() {
        return typeof window.isNativeApp === 'function'
            && window.isNativeApp()
            && 'serviceWorker' in navigator
            && 'caches' in window;
    }

    async function activeWorker() {
        if (!isSupported()) throw new Error('İndirme yalnız uygulamada kullanılabilir');
        if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller;
        const registration = await navigator.serviceWorker.ready;
        if (!registration.active) throw new Error('İnternetsiz okuma henüz hazır değil');
        return registration.active;
    }

    // İşçiye mesaj gönderir; ilerleme mesajları `onProgress`a, sonuç Promise'e gider.
    async function send(message, { onProgress, timeoutMs = 0 } = {}) {
        const worker = await activeWorker();
        return new Promise((resolve, reject) => {
            const channel = new MessageChannel();
            let timer = 0;
            const finish = () => {
                window.clearTimeout(timer);
                channel.port1.onmessage = null;
                channel.port1.close();
            };
            if (timeoutMs) {
                timer = window.setTimeout(() => {
                    finish();
                    reject(new Error('İşlem zaman aşımına uğradı'));
                }, timeoutMs);
            }
            channel.port1.onmessage = event => {
                const data = event.data || {};
                if (data.type === 'progress') {
                    if (typeof onProgress === 'function') onProgress(Number(data.loaded) || 0, Number(data.total) || 0);
                    return;
                }
                if (data.type !== 'result') return;
                finish();
                if (data.ok) resolve(data.books || {});
                else reject(new Error(data.message || 'Kitap isteği tamamlanamadı'));
            };
            worker.postMessage(message, [channel.port2]);
        });
    }

    function remember(books, { notify = false } = {}) {
        lastList = books;
        if (notify) window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { books } }));
        return books;
    }

    async function list() {
        if (!isSupported()) return {};
        return remember(await send({ type: 'book-list' }, { timeoutMs: SHORT_REQUEST_TIMEOUT_MS }));
    }

    async function isDownloaded(slug) {
        const books = lastList || await list();
        return books[slug] || null;
    }

    async function download(slug, { onProgress } = {}) {
        // Tarayıcı depolama sıkışınca indirilen kitapları kendiliğinden silmesin diye kalıcı depolama istenir.
        try {
            await navigator.storage?.persist?.();
        } catch (_error) {
            // İzin verilmezse indirme yine yapılır.
        }
        return remember(await send({ type: 'book-download', slug }, { onProgress }), { notify: true });
    }

    async function remove(slug) {
        return remember(await send({ type: 'book-remove', slug }, { timeoutMs: SHORT_REQUEST_TIMEOUT_MS }), { notify: true });
    }

    window.RoTaKipBookDownloads = { isSupported, list, isDownloaded, download, remove };
})();

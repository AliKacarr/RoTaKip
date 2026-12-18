// Kitaplık koleksiyonlarının çevrimdışı indirmeleri. Paketleri Android uygulamasının servis çalışanı saklar.
(function () {
    'use strict';

    const SHORT_REQUEST_TIMEOUT_MS = 15000;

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
                if (data.ok) resolve({ books: data.books || {}, articles: data.articles || null });
                else reject(new Error(data.message || 'İndirme isteği tamamlanamadı'));
            };
            worker.postMessage(message, [channel.port2]);
        });
    }

    function list() {
        return send({ type: 'book-list' }, { timeoutMs: SHORT_REQUEST_TIMEOUT_MS });
    }

    async function download(collection, { onProgress } = {}) {
        // Tarayıcı depolama sıkışınca indirilen kitapları kendiliğinden silmesin diye kalıcı depolama istenir.
        try {
            await navigator.storage?.persist?.();
        } catch (_error) {
            // İzin verilmezse indirme yine yapılır.
        }
        return send({ type: 'book-download-collection', collection }, { onProgress });
    }

    function remove(collection) {
        return send({ type: 'book-remove-collection', collection });
    }

    window.RoTaKipBookDownloads = { isSupported, list, download, remove };
})();

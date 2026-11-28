// Android uygulaması (Capacitor, mobile/) içinde çalışırken site ile WebView arasındaki farkları kapatır.
// Uygulama canlı siteyi açar; Capacitor köprüsü sayfaya `window.Capacitor` olarak enjekte edilir ve
// eklentilere `window.Capacitor.Plugins` üzerinden ulaşılır. Tarayıcıda bu dosyanın hiçbir etkisi yoktur.
(function () {
    'use strict';

    function isNativeApp() {
        const capacitor = window.Capacitor;
        if (capacitor && typeof capacitor.isNativePlatform === 'function') return capacitor.isNativePlatform();
        return /\bRoTaKipApp\b/.test(navigator.userAgent || '');
    }

    function getPlugin(name) {
        return window.Capacitor?.Plugins?.[name] || null;
    }

    window.isNativeApp = isNativeApp;
    if (!isNativeApp()) return;

    document.documentElement.dataset.nativeApp = 'android';

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
            reader.onerror = () => reject(reader.error || new Error('Dosya okunamadı'));
            reader.readAsDataURL(blob);
        });
    }

    function safeFileName(name, index) {
        const cleaned = String(name || '').replace(/[^\w.\-]+/g, '-').replace(/^-+|-+$/g, '');
        return cleaned || `rotakip-${Date.now()}-${index}.png`;
    }

    // Paylaşım menüsü dosyayı adresinden okur; bu yüzden dosyalar önce uygulamanın önbelleğine yazılır.
    async function writeShareFile(Filesystem, file, index) {
        const result = await Filesystem.writeFile({
            path: `paylasim/${safeFileName(file.name, index)}`,
            data: await blobToBase64(file),
            directory: 'CACHE',
            recursive: true
        });
        return result.uri;
    }

    function hasShareableData(data) {
        if (!data || typeof data !== 'object') return false;
        return Boolean(data.title || data.text || data.url || (Array.isArray(data.files) && data.files.length));
    }

    function abortError() {
        return new DOMException('Paylaşım iptal edildi', 'AbortError');
    }

    // Android WebView Web Share API'yi desteklemez. `navigator.share` native paylaşım menüsüyle
    // yeniden tanımlanır; böylece sitedeki tüm paylaşım düğmeleri olduğu gibi çalışır.
    async function nativeShare(data) {
        const Share = getPlugin('Share');
        if (!Share) throw new DOMException('Paylaşım desteklenmiyor', 'NotAllowedError');
        if (!hasShareableData(data)) throw new TypeError('Paylaşılacak içerik yok');

        const options = { dialogTitle: data.title || 'Paylaş' };
        if (data.title) options.title = data.title;
        if (data.text) options.text = data.text;
        if (data.url) options.url = data.url;

        const files = Array.isArray(data.files) ? data.files.filter(Boolean) : [];
        if (files.length) {
            const Filesystem = getPlugin('Filesystem');
            if (!Filesystem) throw new DOMException('Dosya paylaşımı desteklenmiyor', 'NotAllowedError');
            options.files = await Promise.all(files.map((file, index) => writeShareFile(Filesystem, file, index)));
        }

        try {
            await Share.share(options);
        } catch (error) {
            // Kullanıcı menüyü kapattığında tarayıcıdaki gibi AbortError fırlatılır.
            if (/cancel/i.test(String(error?.message || error))) throw abortError();
            throw error;
        }
    }

    if (getPlugin('Share')) {
        try {
            Object.defineProperty(navigator, 'share', { value: nativeShare, configurable: true, writable: true });
            Object.defineProperty(navigator, 'canShare', { value: hasShareableData, configurable: true, writable: true });
        } catch (error) {
            console.warn('Native paylaşım bağlanamadı:', error);
        }
    }
})();

// Dosya indirme: tarayıcıda `<a download>`, uygulamada (WebView indirmeyi desteklemez) paylaşım menüsü
// açılır; kullanıcı görseli oradan Galeri/Drive/WhatsApp'a kaydedebilir.
window.rotakipSaveBlob = async function rotakipSaveBlob(blob, fileName) {
    if (window.isNativeApp?.() && typeof navigator.share === 'function') {
        const file = blob instanceof File ? blob : new File([blob], fileName, { type: blob.type || 'image/png' });
        try {
            await navigator.share({ title: 'Kaydet', files: [file] });
        } catch (error) {
            if (error?.name !== 'AbortError') console.warn('Dosya kaydedilemedi:', error);
        }
        return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

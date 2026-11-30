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

    // Uygulamanın açılış ekranı (kitap ikonu) sayfa gelene kadar ekranda tutulur. Bu dosya çalıştığında
    // sayfanın Ro Ta Kip yükleyicisi (#initialTabLoader, HTML'de hazır) DOM'dadır; açılış ekranı soldurularak
    // kapatılır ve yükleyici görünür. Açılış ekranı dururken WebView kare çizmediği için requestAnimationFrame
    // beklenmez. Çağrı gelmezse uygulama açılış ekranını en geç 4 sn sonra kendisi kapatır (mobile/capacitor.config.json).
    const SplashScreen = getPlugin('SplashScreen');
    if (SplashScreen && typeof SplashScreen.hide === 'function') {
        SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {});
    }

    // İnternetsiz kullanım: Tesbihat, Tefekkür ve Makaleler listesi, public/offline-worker.js ile internet yokken de açılır.
    // İşçi kurulunca kabuğu saklar; içerik (tefekkür metinleri/görselleri, seçili ilin aylık namaz vakitleri,
    // yazı tipleri) sayfa açıldıktan sonra boşta ve en fazla OFFLINE_WARM_INTERVAL_MS'de bir tazelenir.
    const OFFLINE_WORKER_URL = '/offline-worker.js';
    // İşçinin indirdiği içerik listesi değişince sondaki sürüm artırılır: herkes 12 saati beklemeden yeniden indirir.
    const OFFLINE_WARM_KEY = 'rotakip:offline-warmed-at:2';
    const OFFLINE_WARM_INTERVAL_MS = 12 * 60 * 60 * 1000;
    const PRAYER_LOCATION_KEY = 'rotakip:prayer-location'; // prayer-schedule.js
    const DEFAULT_PRAYER_LOCATION_ID = 9541; // prayer-schedule.js (İstanbul merkez)

    function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (_error) {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
        } catch (_error) {
            // Depolama kapalı: içerik bir sonraki açılışta yeniden tazelenir.
        }
    }

    async function warmOfflineContent() {
        if (navigator.onLine === false) return;
        const lastWarm = Number(readStorage(OFFLINE_WARM_KEY)) || 0;
        if (Date.now() - lastWarm < OFFLINE_WARM_INTERVAL_MS) return;
        const registration = await navigator.serviceWorker.ready;
        if (!registration.active) return;
        const storedLocation = Number.parseInt(readStorage(PRAYER_LOCATION_KEY), 10);
        registration.active.postMessage({
            type: 'warm-offline-content',
            prayerLocationId: Number.isInteger(storedLocation) && storedLocation > 0 ? storedLocation : DEFAULT_PRAYER_LOCATION_ID
        });
        writeStorage(OFFLINE_WARM_KEY, Date.now());
    }

    function setupOfflineSupport() {
        if (!('serviceWorker' in navigator)) return;
        const start = () => {
            navigator.serviceWorker.register(OFFLINE_WORKER_URL)
                .then(() => warmOfflineContent())
                .catch(error => console.warn('İnternetsiz kullanım hazırlanamadı:', error));
        };
        // İlk açılıştaki yüklemeyle yarışmasın: sayfa yüklendikten sonra boşta başlar.
        const startWhenIdle = () => {
            if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 5000 });
            else window.setTimeout(start, 2000);
        };
        // Seçili il sonradan değişirse yeni ilin vakitleri, istendiği anda işçi tarafından saklanır.
        if (document.readyState === 'complete') startWhenIdle();
        else window.addEventListener('load', startWhenIdle, { once: true });
    }

    setupOfflineSupport();

    // Uygulamada klavye açılınca WebView klavyenin üstüne kadar küçülür; sabit alt menü de klavyenin
    // üstüne çıkıp yazma alanını daraltır. Klavye açıkken `html[data-keyboard-open]` konur ve menü gizlenir
    // (shell.css). Klavye: bir yazı alanı odaktayken pencere yüksekliğinin belirgin biçimde azalması.
    const EDITABLE_SELECTOR = [
        'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="file"]):not([type="color"])',
        'textarea',
        '[contenteditable=""]',
        '[contenteditable="true"]'
    ].join(',');
    const KEYBOARD_MIN_SHRINK = 120;
    let viewportBaseline = { width: window.innerWidth, height: window.innerHeight };
    let keyboardFocusTimer = 0;
    // Yeni uygulama sürümü (MainActivity) klavyenin açılacağını/kapanacağını animasyon başlarken
    // `rotakip:keyboard` olayıyla bildirir; WebView klavyeyle birlikte kare kare küçüldüğü için yükseklik
    // tahmini o zaman kullanılmaz (menü animasyonun ortasında değil, başında gizlenir/gösterilir).
    let nativeKeyboardEvents = false;

    window.addEventListener('rotakip:keyboard', (event) => {
        nativeKeyboardEvents = true;
        window.clearTimeout(keyboardFocusTimer);
        document.documentElement.toggleAttribute('data-keyboard-open', Boolean(event.detail?.open));
    });

    function updateKeyboardState() {
        if (nativeKeyboardEvents) return;
        const { innerWidth: width, innerHeight: height } = window;
        if (width !== viewportBaseline.width) {
            // Ekran döndü: yeni yön için ölçü baştan alınır.
            viewportBaseline = { width, height };
        } else if (height > viewportBaseline.height) {
            viewportBaseline.height = height;
        }
        const editing = Boolean(document.activeElement?.matches?.(EDITABLE_SELECTOR));
        const keyboardOpen = editing && viewportBaseline.height - height > KEYBOARD_MIN_SHRINK;
        document.documentElement.toggleAttribute('data-keyboard-open', keyboardOpen);
    }

    function scheduleKeyboardStateUpdate() {
        // Bir alandan diğerine geçerken odak bir anlığına body'ye düşer; menü yanıp sönmesin.
        window.clearTimeout(keyboardFocusTimer);
        keyboardFocusTimer = window.setTimeout(updateKeyboardState, 120);
    }

    window.addEventListener('resize', updateKeyboardState);
    document.addEventListener('focusin', scheduleKeyboardStateUpdate);
    document.addEventListener('focusout', scheduleKeyboardStateUpdate);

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

    // "Galeriye kaydet": görsel paylaşılan depolamadaki Pictures/RoTaKip klasörüne yazılır; Android 11+ dosyayı
    // kendiliğinden galeriye ekler. Android 9 ve öncesinde depolama izni istenir (manifest: WRITE_EXTERNAL_STORAGE,
    // maxSdkVersion 29), Android 10'da requestLegacyExternalStorage gerekir. Yazılamazsa false döner; çağıran
    // paylaşım menüsüne (rotakipSaveBlob) düşer.
    window.rotakipSaveImageToGallery = async function rotakipSaveImageToGallery(blob, fileName) {
        const Filesystem = getPlugin('Filesystem');
        if (!Filesystem) return false;
        try {
            if (typeof Filesystem.requestPermissions === 'function') {
                const status = await Filesystem.requestPermissions();
                if (status?.publicStorage && status.publicStorage !== 'granted') return false;
            }
            const extension = blob.type === 'image/jpeg' ? 'jpg' : 'png';
            const name = safeFileName(fileName, 0).replace(/\.[a-z0-9]+$/i, '') || `rotakip-${Date.now()}`;
            await Filesystem.writeFile({
                path: `Pictures/RoTaKip/${name}-${Date.now()}.${extension}`,
                data: await blobToBase64(blob),
                directory: 'EXTERNAL_STORAGE',
                recursive: true
            });
            return true;
        } catch (error) {
            console.warn('Görsel galeriye kaydedilemedi:', error);
            return false;
        }
    };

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

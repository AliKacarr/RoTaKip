// Konum tespiti (izin → koordinat → il/ilçe) ve ilk açılışta bir kereye mahsus konum sorusu.
//
// - `window.RoTaKipDeviceLocation.detect()` Tesbihat'taki "Konumumu kullan" düğmesiyle ortaktır.
// - Soru, site/uygulama ilk açıldığında yalnızca bir kez sorulur (`ASKED_KEY`); cevap ne olursa olsun
//   bir daha sorulmaz. Konum yalnızca namaz vakitleri için il/ilçe bulmakta kullanılır ve cihazda
//   (`rotakip:prayer-location`) tutulur; sunucuya yalnızca ~1 km'ye yuvarlanmış koordinat gider, saklanmaz.
(function () {
    const RESOLVE_LOCATION_URL = '/api/prayer-locations/resolve';
    const PRAYER_LOCATION_KEY = 'rotakip:prayer-location';
    const LOCATION_CHANGED_EVENT = 'rotakip:prayer-location-changed';
    const ASKED_KEY = 'rotakip:location-asked';
    const SHOW_DELAY_MS = 1500;
    const SUCCESS_CLOSE_MS = 1800;

    function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (error) {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
        } catch (error) {
            // Depolama kapalıysa (gizli sekme vb.) sessizce devam edilir.
        }
    }

    function getPosition() {
        return new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: false,
                timeout: 12000,
                maximumAge: 10 * 60 * 1000
            });
        });
    }

    // İl/ilçe çözümlemesi sunucuda yapılır: tarayıcıdan üçüncü taraf servise doğrudan istek,
    // reklam engelleyici/ağ kısıtlarına takılıp sık sık başarısız oluyordu.
    async function resolveLocation(latitude, longitude) {
        let response;
        try {
            response = await fetch(`${RESOLVE_LOCATION_URL}?latitude=${latitude}&longitude=${longitude}`, {
                headers: { Accept: 'application/json' }
            });
        } catch (error) {
            const wrapped = new Error(error.message);
            wrapped.name = 'GeocodeError';
            throw wrapped;
        }
        const data = await response.json().catch(() => ({}));
        if (response.ok && data.location) return data;
        const failure = new Error(data.message || `Konum servisi ${response.status}`);
        failure.name = data.outsideTurkey ? 'OutsideTurkeyError' : response.status === 404 ? 'NoMatchError' : 'GeocodeError';
        throw failure;
    }

    // Cihazın konumunu alıp en yakın namaz vakti konumunu döndürür: { location, exact }.
    async function detect() {
        const position = await getPosition();
        // Koordinatlar ilçe tespiti için yeterli hassasiyete (~1 km) yuvarlanarak gönderilir.
        return resolveLocation(position.coords.latitude.toFixed(2), position.coords.longitude.toFixed(2));
    }

    // Android uygulamasında konum izni verilmiş olsa bile telefonun konum servisi kapalıysa tarayıcı API'si
    // sessizce başarısız olur; bu yüzden önce kullanıcıdan servisi açması istenir ("Konum kapalı" penceresi,
    // "Ayarları aç" sistem konum ayarlarını açar). Servis açıksa (ya da tarayıcıda) true döner; false ise
    // kullanıcı ayarlara yönlendirilmiş ya da vazgeçmiştir ve konum tespiti denenmemelidir.
    async function ensureServiceEnabled() {
        const locationSettings = window.isNativeApp?.() ? window.Capacitor?.Plugins?.LocationSettings : null;
        if (!locationSettings?.ensureEnabled) return true;
        const state = await locationSettings.ensureEnabled().catch(() => ({ enabled: true }));
        return Boolean(state.enabled);
    }

    window.RoTaKipDeviceLocation = { detect, ensureServiceEnabled, PRAYER_LOCATION_KEY, LOCATION_CHANGED_EVENT };

    // ---- İlk açılış sorusu ----

    function canAskLocation() {
        return Boolean(navigator.geolocation) && window.isSecureContext !== false;
    }

    async function permissionState() {
        try {
            return (await navigator.permissions.query({ name: 'geolocation' })).state;
        } catch (error) {
            return 'prompt';
        }
    }

    function saveLocation(location) {
        writeStorage(PRAYER_LOCATION_KEY, location.locationId);
        window.dispatchEvent(new CustomEvent(LOCATION_CHANGED_EVENT, { detail: { locationId: location.locationId } }));
    }

    function formatLocation(location) {
        return location.ilce && location.ilce !== location.il ? `${location.ilce}, ${location.il}` : location.il;
    }

    function failureMessage(error) {
        if (error?.name === 'OutsideTurkeyError') return 'Şimdilik yalnızca Türkiye\'deki konumlar destekleniyor.';
        if (error?.code === 1) return 'Konum izni verilmedi.';
        return 'Konumunuz şu an belirlenemedi.';
    }

    function whenCookieBannerClosed() {
        const banner = document.getElementById('cookieConsentBanner');
        // Çerez kutusu henüz gelmediyse de (cookies.js `data-consent-pending`) açık sayılır.
        const isOpen = () => window.getComputedStyle(banner).display !== 'none' || banner.dataset.consentPending === 'true';
        if (!banner || !isOpen()) return Promise.resolve();
        return new Promise(resolve => {
            const observer = new MutationObserver(() => {
                if (!isOpen()) {
                    observer.disconnect();
                    resolve();
                }
            });
            observer.observe(banner, { attributes: true, attributeFilter: ['style', 'class', 'data-consent-pending'] });
        });
    }

    // Konum sorusu namaz vakitleriyle ilgilidir: yalnızca Tesbihat sekmesi açıkken sorulur. Başka sekmede
    // açılan ziyaretçiye, Tesbihat'a geçene kadar beklenir.
    function tesbihatVisible() {
        return Boolean(document.querySelector('.tab-view-tesbihat.visible'));
    }

    function whenTesbihatVisible() {
        if (tesbihatVisible()) return Promise.resolve();
        return new Promise(resolve => {
            const observer = new MutationObserver(() => {
                if (!tesbihatVisible()) return;
                observer.disconnect();
                resolve();
            });
            observer.observe(document.getElementById('tabContent') || document.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
        });
    }

    function whenPrimaryContentReady() {
        if (window.rotakipPrimaryContentReady) return Promise.resolve();
        return new Promise(resolve => {
            window.addEventListener('rotakip:primary-content-ready', resolve, { once: true });
        });
    }

    function showPrompt() {
        const dialog = document.createElement('div');
        dialog.className = 'location-prompt';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-labelledby', 'locationPromptTitle');
        dialog.innerHTML = `
            <div class="location-prompt-card">
                <div class="location-prompt-icon" aria-hidden="true"><i class="fa-solid fa-location-dot"></i></div>
                <h2 id="locationPromptTitle" class="location-prompt-title">Konumunuzu kullanalım mı?</h2>
                <p class="location-prompt-text" data-location-prompt-text>Bulunduğunuz konumun namaz vakitlerini görmek için konum servisini etkinleştirin.</p>
                <div class="location-prompt-actions">
                    <button type="button" class="location-prompt-button is-secondary" data-location-prompt-close>Şimdi değil</button>
                    <button type="button" class="location-prompt-button is-primary" data-location-prompt-allow>İzin ver</button>
                </div>
            </div>
        `;

        const previousFocus = document.activeElement;
        const title = dialog.querySelector('#locationPromptTitle');
        const text = dialog.querySelector('[data-location-prompt-text]');
        const allowButton = dialog.querySelector('[data-location-prompt-allow]');
        const closeButton = dialog.querySelector('.location-prompt-button.is-secondary');
        let closeTimer = null;
        let busy = false;
        // Konum servisi kapalıyken ayarlara yönlendirilen kullanıcı geri dönünce "İzin ver"e yeniden basabilsin.
        let needsRetry = false;

        function close() {
            window.clearTimeout(closeTimer);
            document.removeEventListener('keydown', onKeydown);
            dialog.classList.remove('is-visible');
            window.setTimeout(() => dialog.remove(), 300);
            if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
        }

        function onKeydown(event) {
            if (event.key === 'Escape' && !busy) close();
        }

        async function allow() {
            if (busy) return;
            busy = true;
            allowButton.disabled = true;
            closeButton.disabled = true;
            allowButton.classList.add('is-loading');
            allowButton.textContent = 'Konum alınıyor...';
            needsRetry = false;
            try {
                if (!await ensureServiceEnabled()) {
                    needsRetry = true;
                    return;
                }
                const { location } = await detect();
                saveLocation(location);
                title.textContent = 'Konum belirlendi';
                text.textContent = `Konumunuz: ${formatLocation(location)}`;
                dialog.classList.add('is-done');
                closeTimer = window.setTimeout(close, SUCCESS_CLOSE_MS);
            } catch (error) {
                console.warn('İlk açılış konumu alınamadı:', error);
                title.textContent = 'Konum alınamadı';
                text.textContent = `${failureMessage(error)} Sayfanın üstündeki konum bölümüne dokunarak il ve ilçenizi listeden seçebilirsiniz.`;
                dialog.classList.add('is-failed');
            } finally {
                busy = false;
                allowButton.classList.remove('is-loading');
                allowButton.disabled = false;
                closeButton.disabled = false;
                if (needsRetry) {
                    allowButton.textContent = 'İzin ver';
                } else {
                    allowButton.textContent = 'Tamam';
                    allowButton.removeAttribute('data-location-prompt-allow');
                    allowButton.setAttribute('data-location-prompt-close', '');
                    closeButton.hidden = true;
                }
            }
        }

        dialog.addEventListener('click', event => {
            if (event.target.closest('[data-location-prompt-allow]')) allow();
            else if (!busy && event.target.closest('[data-location-prompt-close]')) close();
        });
        document.addEventListener('keydown', onKeydown);

        document.body.appendChild(dialog);
        // Başlangıç durumu çizilmeden sınıf eklenirse geçiş çalışmaz, panel "çat" diye gelir.
        void dialog.offsetWidth;
        window.requestAnimationFrame(() => {
            dialog.classList.add('is-visible');
            allowButton.focus({ preventScroll: true });
        });
    }

    async function maybeAskOnFirstVisit() {
        // Daha önce soruldu ya da kullanıcı konumu kendisi seçti: bir daha rahatsız edilmez.
        if (readStorage(ASKED_KEY) || readStorage(PRAYER_LOCATION_KEY)) return;
        if (!canAskLocation()) return;

        const permission = await permissionState();
        if (permission === 'denied') {
            writeStorage(ASKED_KEY, 'denied');
            return;
        }
        if (permission === 'granted') {
            // İzin zaten verilmiş: soru sormadan sessizce kaydedilir.
            writeStorage(ASKED_KEY, 'granted');
            try {
                saveLocation((await detect()).location);
            } catch (error) {
                console.warn('Konum sessizce alınamadı:', error);
            }
            return;
        }

        await whenPrimaryContentReady();
        await whenTesbihatVisible();
        await new Promise(resolve => window.setTimeout(resolve, SHOW_DELAY_MS));
        await whenCookieBannerClosed();
        // Çerez kutusu beklenirken kullanıcı başka sekmeye geçmiş olabilir.
        await whenTesbihatVisible();
        // Bekleme sırasında başka bir sekmede soru cevaplanmış ya da konum seçilmiş olabilir.
        if (readStorage(ASKED_KEY) || readStorage(PRAYER_LOCATION_KEY)) return;
        writeStorage(ASKED_KEY, String(Date.now()));
        showPrompt();
    }

    function start() {
        maybeAskOnFirstVisit().catch(error => console.warn('Konum sorusu gösterilemedi:', error));
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();

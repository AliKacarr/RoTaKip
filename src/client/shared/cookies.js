// Android uygulamasında çerez kutusu gösterilmez; onay baştan "kabul edilmiş" sayılır.
function acceptCookiesInNativeApp() {
    if (!window.isNativeApp?.()) return false;
    try {
        if (localStorage.getItem('cookieConsent') !== 'accepted') {
            localStorage.setItem('cookieConsent', 'accepted');
            const date = new Date();
            date.setHours(date.getHours() + 3);
            localStorage.setItem('cookieConsentDate', date.toISOString());
        }
    } catch (_) {
        // localStorage kullanılamıyorsa kutu yine de gösterilmez.
    }
    return true;
}

window.initializeCookieConsent = function initializeCookieConsent() {

    const cookieConsentBanner = document.getElementById('cookieConsentBanner');
    const acceptCookiesBtn = document.getElementById('acceptCookies');
    const declineCookiesBtn = document.getElementById('declineCookies');
    if (!cookieConsentBanner || !acceptCookiesBtn || !declineCookiesBtn) return;
    if (cookieConsentBanner.dataset.consentBound === 'true') return;
    cookieConsentBanner.dataset.consentBound = 'true';

    if (acceptCookiesInNativeApp()) {
        cookieConsentBanner.style.display = 'none';
        if (typeof window.scheduleGoogleAnalyticsAfterPrimaryContent === 'function') {
            window.scheduleGoogleAnalyticsAfterPrimaryContent();
        }
        return;
    }

    function checkCookieConsent() {
        const cookieConsent = localStorage.getItem('cookieConsent');
        const cookieConsentDate = localStorage.getItem('cookieConsentDate');

        // If no consent data exists, show the banner
        if (!cookieConsent) {
            showCookieBanner();
            return;
        }

        // If user accepted, we never ask again
        if (cookieConsent === 'accepted') {
            return;
        }

        // If user declined and it's been more than a week, show the banner again
        if (cookieConsent === 'declined') {
            const consentDate = new Date(cookieConsentDate);

            // Get current date with Turkey timezone adjustment (+3 hours)
            const currentDate = new Date();
            currentDate.setHours(currentDate.getHours() + 3);

            const oneWeek = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds

            if (currentDate - consentDate > oneWeek) {
                // It's been more than a week since declining, ask again
                localStorage.removeItem('cookieConsent');
                localStorage.removeItem('cookieConsentDate');
                showCookieBanner();
            }
        }
    }

    // Kutu sayfa yüklenir yüklenmez değil, ana içerik hazır olup kısa bir süre geçtikten sonra solarak gelir;
    // böylece Ro Ta Kip yükleyicisi kalkarken "çat" diye ortaya çıkmaz. Beklerken `data-consent-pending`
    // işareti durur: konum sorusu (location-prompt.js) ve dar ekrandaki "Grup kur" düğmesi kutuyu açık sayar.
    const SHOW_DELAY_MS = 1000;
    const MAX_WAIT_MS = 6000;
    const HIDE_MS = 300;

    function whenPrimaryContentReady() {
        if (window.rotakipPrimaryContentReady) return Promise.resolve();
        return new Promise(resolve => {
            window.addEventListener('rotakip:primary-content-ready', resolve, { once: true });
            // Bu olayı üretmeyen sayfalarda kutu yine de görünür.
            window.setTimeout(resolve, MAX_WAIT_MS);
        });
    }

    function showCookieBanner() {
        cookieConsentBanner.dataset.consentPending = 'true';
        whenPrimaryContentReady().then(() => {
            window.setTimeout(() => {
                if (cookieConsentBanner.dataset.consentPending !== 'true') return;
                cookieConsentBanner.classList.remove('is-closing');
                cookieConsentBanner.style.display = 'block';
            }, SHOW_DELAY_MS);
        });
    }

    // Kutu anında yok olmaz: solar, sonra gizlenir.
    function hideCookieBanner() {
        delete cookieConsentBanner.dataset.consentPending;
        if (cookieConsentBanner.style.display !== 'block') {
            cookieConsentBanner.style.display = 'none';
            return;
        }
        cookieConsentBanner.classList.add('is-closing');
        window.setTimeout(() => {
            cookieConsentBanner.style.display = 'none';
            cookieConsentBanner.classList.remove('is-closing');
        }, HIDE_MS);
    }

    // Handle accept button click
    acceptCookiesBtn.addEventListener('click', function () {
        localStorage.setItem('cookieConsent', 'accepted');

        // Store date with Turkey timezone adjustment (+3 hours)
        const date = new Date();
        date.setHours(date.getHours() + 3);
        localStorage.setItem('cookieConsentDate', date.toISOString());

        hideCookieBanner();

        // Onay verilir verilmez Google Analytics yüklenir (reddedenlerde hiç yüklenmez).
        if (typeof window.scheduleGoogleAnalyticsLoad === 'function') {
            window.scheduleGoogleAnalyticsLoad();
        }

        if (typeof logPageVisit === 'function') {
            logPageVisit();
        }
    });

    declineCookiesBtn.addEventListener('click', function () {
        localStorage.setItem('cookieConsent', 'declined');

        // Store date with Turkey timezone adjustment (+3 hours)
        const date = new Date();
        date.setHours(date.getHours() + 3);
        localStorage.setItem('cookieConsentDate', date.toISOString());

        // Close the banner
        hideCookieBanner();

    });

    // Check cookie consent when the page loads
    if (typeof window.scheduleGoogleAnalyticsAfterPrimaryContent === 'function') {
        window.scheduleGoogleAnalyticsAfterPrimaryContent();
    }
    checkCookieConsent();
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', window.initializeCookieConsent, { once: true });
} else {
    window.initializeCookieConsent();
}

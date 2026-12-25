// Çerez onayı. Karar iki yerde tutulur:
//   - `cookieConsent` / `cookieConsentDate`: bu cihazdaki karar (Google Analytics bunu okur, third-party.js).
//   - `rotakip:cookie-consent`: aynı karar JSON olarak ({ consent, date }); shared/account-sync.js bunu girişli
//     hesaba eşitler. Böylece kişi başka cihazda ya da uygulamayı yeniden kurunca tekrar sorulmaz; çıkışta
//     cihazdaki karar silinir, başka biri girince kendi hesabındaki karar geçerli olur.
// Sayfa açılışında izin kutusu gösterilmez (web ve uygulama): giriş kapısında isteğe bağlı bir tik vardır; işaretleyip
// kapıdan geçen (giriş, kayıt, misafir) kişi için "kabul" yazılır (`rotakip:auth-gate-entered`). İşaretlenmezse
// karar yazılmaz, önceki karar aynen kalır.
// Kutu yalnızca ☰ › "Çerez tercihlerim" ile açılır (app-menu.js); karar oradan değiştirilir.

const COOKIE_CONSENT_KEY = 'cookieConsent';
const COOKIE_CONSENT_DATE_KEY = 'cookieConsentDate';
const COOKIE_CONSENT_ACCOUNT_KEY = 'rotakip:cookie-consent';
// Uygulamanın eski sürümleri onayı soruşturmadan "kabul edildi" yazıyordu; o kayıtlar bir kez silinir.
const NATIVE_RESET_KEY = 'rotakip:cookie-consent-reset-v1';
const COOKIE_BANNER_HIDE_MS = 300;

function consentTimestamp() {
    // Türkiye saati için +3 saat kaydırılmış zaman (önceki sürümlerle aynı biçim).
    const date = new Date();
    date.setHours(date.getHours() + 3);
    return date.toISOString();
}

function saveCookieConsent(consent) {
    const date = consentTimestamp();
    localStorage.setItem(COOKIE_CONSENT_KEY, consent);
    localStorage.setItem(COOKIE_CONSENT_DATE_KEY, date);
    localStorage.setItem(COOKIE_CONSENT_ACCOUNT_KEY, JSON.stringify({ consent, date }));
}

function clearLocalCookieConsent() {
    localStorage.removeItem(COOKIE_CONSENT_KEY);
    localStorage.removeItem(COOKIE_CONSENT_DATE_KEY);
}

function clearCookieConsent() {
    clearLocalCookieConsent();
    localStorage.removeItem(COOKIE_CONSENT_ACCOUNT_KEY);
}

// Hesaptan gelen kayıtta geçerli bir karar varsa cihaz anahtarlarına yazar.
function applyAccountConsent(record) {
    if (record && (record.consent === 'accepted' || record.consent === 'declined')) {
        localStorage.setItem(COOKIE_CONSENT_KEY, record.consent);
        localStorage.setItem(COOKIE_CONSENT_DATE_KEY, typeof record.date === 'string' ? record.date : consentTimestamp());
        return;
    }
    clearLocalCookieConsent();
}

function prepareStoredConsent() {
    try {
        if (window.isNativeApp?.() && !localStorage.getItem(NATIVE_RESET_KEY)) {
            clearCookieConsent();
            localStorage.setItem(NATIVE_RESET_KEY, '1');
        }
        // Hesapla eşitleme eklenmeden önce verilmiş karar, hesaba gidebilsin diye JSON anahtarına da yazılır.
        const consent = localStorage.getItem(COOKIE_CONSENT_KEY);
        if (consent && !localStorage.getItem(COOKIE_CONSENT_ACCOUNT_KEY)) {
            localStorage.setItem(COOKIE_CONSENT_ACCOUNT_KEY, JSON.stringify({
                consent,
                date: localStorage.getItem(COOKIE_CONSENT_DATE_KEY) || consentTimestamp()
            }));
        }
    } catch (_) {
        // localStorage kullanılamıyorsa kutu yine de çalışır, karar kalıcı olmaz.
    }
}

window.initializeCookieConsent = function initializeCookieConsent() {

    const cookieConsentBanner = document.getElementById('cookieConsentBanner');
    const acceptCookiesBtn = document.getElementById('acceptCookies');
    const declineCookiesBtn = document.getElementById('declineCookies');
    if (!cookieConsentBanner || !acceptCookiesBtn || !declineCookiesBtn) return;
    if (cookieConsentBanner.dataset.consentBound === 'true') return;
    cookieConsentBanner.dataset.consentBound = 'true';

    prepareStoredConsent();

    function loadAnalyticsIfAccepted() {
        if (localStorage.getItem(COOKIE_CONSENT_KEY) === 'accepted') window.scheduleGoogleAnalyticsLoad?.();
    }

    // Kutu anında yok olmaz: solar, sonra gizlenir.
    function hideCookieBanner() {
        if (cookieConsentBanner.style.display !== 'block') return;
        cookieConsentBanner.classList.add('is-closing');
        window.setTimeout(() => {
            cookieConsentBanner.style.display = 'none';
            cookieConsentBanner.classList.remove('is-closing');
        }, COOKIE_BANNER_HIDE_MS);
    }

    // ---- Giriş kapısındaki çerez tiki ----
    let gateAcceptancePending = false;

    // Girişliyse hesabın kayıtları cihaza inene kadar beklenir: ilk eşitlemede hesaptaki eski karar bu yeni kabulü ezmesin.
    function applyGateAcceptance() {
        if (!gateAcceptancePending) return;
        const signedIn = Boolean(window.RoTaKipAccount?.current().account);
        if (signedIn && !window.RoTaKipAccountSync?.isSynced?.()) return;
        gateAcceptancePending = false;
        if (localStorage.getItem(COOKIE_CONSENT_KEY) !== 'accepted') saveCookieConsent('accepted');
        loadAnalyticsIfAccepted();
    }

    window.addEventListener('rotakip:auth-gate-entered', event => {
        if (!event.detail?.cookiesAccepted) return;
        gateAcceptancePending = true;
        applyGateAcceptance();
    });
    window.addEventListener('rotakip:account-synced', applyGateAcceptance);
    window.addEventListener('rotakip:account-changed', event => {
        if (!event.detail?.account) gateAcceptancePending = false;
    });

    // account-sync.js hesaptaki karar kaydını cihaza yazdığında (ya da çıkışta sildiğinde) bildirir.
    window.addEventListener('storage', event => {
        if (event.key !== COOKIE_CONSENT_ACCOUNT_KEY) return;
        let record = null;
        try {
            record = JSON.parse(event.newValue || 'null');
        } catch (_) {
            record = null;
        }
        applyAccountConsent(record);
        loadAnalyticsIfAccepted();
    });

    // Kabul/ret kararını yazar; hesaba eşitleme account-sync.js'te gerçekleşir.
    acceptCookiesBtn.addEventListener('click', () => {
        saveCookieConsent('accepted');
        hideCookieBanner();
        loadAnalyticsIfAccepted();
    });

    declineCookiesBtn.addEventListener('click', () => {
        saveCookieConsent('declined');
        hideCookieBanner();
    });

    // Sayfa açılışı: daha önce kabul edilmişse Analytics ana içerikten sonra yüklenir.
    window.scheduleGoogleAnalyticsAfterPrimaryContent?.();
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', window.initializeCookieConsent, { once: true });
} else {
    window.initializeCookieConsent();
}

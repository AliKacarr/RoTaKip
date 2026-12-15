// Çerez onayı. Karar iki yerde tutulur:
//   - `cookieConsent` / `cookieConsentDate`: bu cihazdaki karar (Google Analytics bunu okur, third-party.js).
//   - `rotakip:cookie-consent`: aynı karar JSON olarak ({ consent, date }); shared/account-sync.js bunu girişli
//     hesaba eşitler. Böylece kişi başka cihazda ya da uygulamayı yeniden kurunca tekrar sorulmaz; çıkışta
//     cihazdaki karar silinir, başka biri girince kendi hesabındaki karar geçerli olur.
// Kutu, giriş kapısı açıkken ya da hesabın kararı henüz gelmemişken gösterilmez; giriş yapılınca hesapta karar
// yoksa sorulur. Android uygulamasında da web'deki gibi sorulur (otomatik kabul yoktur).

const COOKIE_CONSENT_KEY = 'cookieConsent';
const COOKIE_CONSENT_DATE_KEY = 'cookieConsentDate';
const COOKIE_CONSENT_ACCOUNT_KEY = 'rotakip:cookie-consent';
// Uygulamanın eski sürümleri onayı soruşturmadan "kabul edildi" yazıyordu; o kayıtlar bir kez silinir.
const NATIVE_RESET_KEY = 'rotakip:cookie-consent-reset-v1';
const COOKIE_DECLINE_REASK_MS = 7 * 24 * 60 * 60 * 1000;
// Hesap kararının gelmesini en çok bu kadar bekleriz (internet yavaş / kapalıysa yereldeki karar kullanılır).
const ACCOUNT_WAIT_MS = 8000;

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

    // Karar verilmişse kutu kapanır (ve kabul edilmişse Analytics yüklenir); verilmemişse sorulur.
    function checkCookieConsent() {
        const cookieConsent = localStorage.getItem(COOKIE_CONSENT_KEY);

        if (!cookieConsent) {
            showCookieBanner();
            return;
        }

        // Reddeden, bir haftadan sonra yeniden sorulur.
        if (cookieConsent === 'declined') {
            const consentDate = new Date(localStorage.getItem(COOKIE_CONSENT_DATE_KEY));
            if (new Date(consentTimestamp()) - consentDate > COOKIE_DECLINE_REASK_MS) {
                clearCookieConsent();
                showCookieBanner();
                return;
            }
        }

        hideCookieBanner();
        if (cookieConsent === 'accepted' && typeof window.scheduleGoogleAnalyticsLoad === 'function') {
            window.scheduleGoogleAnalyticsLoad();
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

    // Giriş kapısı solarak kapanıyorsa (girişten hemen sonra) kutu, alttaki sayfa belirene kadar beklenir.
    function whenGateFaded() {
        if (!window.RoTaKipAuthGate?.isClosing?.()) return Promise.resolve();
        return new Promise(resolve => {
            window.addEventListener('rotakip:auth-gate-closed', resolve, { once: true });
            window.setTimeout(resolve, MAX_WAIT_MS);
        });
    }

    function showCookieBanner() {
        cookieConsentBanner.dataset.consentPending = 'true';
        whenPrimaryContentReady().then(whenGateFaded).then(() => {
            window.setTimeout(() => {
                if (cookieConsentBanner.dataset.consentPending !== 'true') return;
                // Bu arada giriş kapısı açıldıysa (ör. başka sayfaya geçildi) kutu kapı kapanınca gelir.
                if (mustWaitForSignIn()) return;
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

    // ---- Hesapla birlikte karar verme ----
    let decided = false;
    let waitTimer = 0;

    function accountState() {
        const store = window.RoTaKipAccount;
        return store ? store.current() : null;
    }

    // Giriş yapılmamış ve giriş kapısı gerekiyorsa (paylaşılan tek içerik ya da misafirin gezdiği hesapsız
    // bölüm değilse) kişi giriş yapana ya da misafir olarak devam edene kadar sorulmaz.
    function mustWaitForSignIn() {
        const state = accountState();
        if (!state || state.status !== 'signed-out') return false;
        const gate = window.RoTaKipAuthGate;
        if (!gate) return false;
        if (gate.isOpen()) return true;
        const url = new URL(window.location.href);
        if (gate.isSharedContentUrl(url)) return false;
        return !(gate.isGuest?.() && !gate.isAccountUrl?.(url));
    }

    // Girişliyse hesabın kayıtları (karar dahil) cihaza inene kadar beklenir.
    function accountDecisionPending() {
        const state = accountState();
        if (!state) return false;
        if (state.status === 'unknown') return true;
        if (state.status !== 'signed-in') return false;
        return !window.RoTaKipAccountSync?.isSynced?.();
    }

    function tryDecide({ force = false } = {}) {
        if (decided) return;
        if (mustWaitForSignIn()) return;
        if (!force && accountDecisionPending()) return;
        decided = true;
        window.clearTimeout(waitTimer);
        checkCookieConsent();
    }

    // Hesap kararı geldi (ya da çıkış yapıldı): bir sonraki hesap için yeniden karar verilir.
    function reconsider() {
        decided = false;
        if (!localStorage.getItem(COOKIE_CONSENT_KEY)) cookieConsentBanner.dataset.consentPending = 'true';
        window.clearTimeout(waitTimer);
        waitTimer = window.setTimeout(() => tryDecide({ force: true }), ACCOUNT_WAIT_MS);
        tryDecide();
    }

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
        if (record) {
            decided = true;
            window.clearTimeout(waitTimer);
            checkCookieConsent();
        }
    });
    window.addEventListener('rotakip:account-synced', () => tryDecide());
    // Kapı kapandı (giriş ya da "Misafir olarak devam et"): bekleyen karar ya da kapı yüzünden gösterilemeyen kutu.
    window.addEventListener('rotakip:auth-gate-closed', () => {
        if (!decided) tryDecide();
        else if (cookieConsentBanner.dataset.consentPending === 'true' && cookieConsentBanner.style.display !== 'block') showCookieBanner();
    });
    window.addEventListener('rotakip:account-changed', event => {
        // Başka hesaba geçiş / çıkış: yeni hesabın kararı için baştan.
        if (event.detail?.switched) reconsider();
        else tryDecide();
    });

    // Kabul/ret kararını yazar; hesaba eşitleme account-sync.js'te gerçekleşir.
    acceptCookiesBtn.addEventListener('click', function () {
        saveCookieConsent('accepted');
        decided = true;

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
        saveCookieConsent('declined');
        decided = true;
        hideCookieBanner();
    });

    // Sayfa açılışı: hesap bilgisi (ve girişliyse hesaptaki karar) gelene kadar beklenir.
    if (typeof window.scheduleGoogleAnalyticsAfterPrimaryContent === 'function') {
        window.scheduleGoogleAnalyticsAfterPrimaryContent();
    }
    if (!localStorage.getItem(COOKIE_CONSENT_KEY)) cookieConsentBanner.dataset.consentPending = 'true';
    waitTimer = window.setTimeout(() => tryDecide({ force: true }), ACCOUNT_WAIT_MS);
    // Hesap katmanı bu betikle aynı pakette sonradan kurulabilir; bu yüzden bir tur bekleyip bakılır.
    Promise.resolve(window.RoTaKipAccount?.ready).then(() => tryDecide());
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', window.initializeCookieConsent, { once: true });
} else {
    window.initializeCookieConsent();
}

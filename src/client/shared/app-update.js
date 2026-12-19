// Android uygulamasında Google Play'deki son sürümden eski bir sürüm kuruluysa "Uygulamanın yeni sürümü bulundu"
// penceresini gösterir: "Sonra hatırlat" (REMIND_LATER_MS boyunca o sürüm için bir daha sorulmaz) ve "Şimdi güncelle"
// (Play'in uygulama içi güncellemesi açılır; olmazsa Play Store sayfası).
// Son sürüm aşağıdaki LATEST_APP_VERSION'dadır: uygulama siteyi canlı yüklediği için site yayımlanınca bütün
// telefonlar yeni değeri görür. Yüklü sürüm @capacitor/app `App.getInfo()` ile okunur (`build` = versionCode);
// bu eklenti her sürümde olduğundan eski APK'lara da uyarı gider. Tarayıcıda (web sitesinde) bu dosyanın etkisi yoktur.
(function () {
    'use strict';

    // Play'de yayında olan son sürüm. Yeni sürüm Play'de herkese açıldıktan SONRA artırın (build.gradle'daki
    // versionCode/versionName ile aynı); daha önce artırılırsa Play Store sayfası henüz "Güncelle" göstermez.
    // `title` / `text` (isteğe bağlı): pencerede genel "Uygulamanın yeni sürümü bulundu" yerine bu sürümün
    // yeniliğini anlatan metin gösterilir. Boş bırakılırsa genel başlık kullanılır.
    const DEFAULT_UPDATE_TITLE = 'Uygulamanın yeni sürümü bulundu';
    const LATEST_APP_VERSION = Object.freeze({
        code: 17,
        name: '1.5.2',
        title: 'Kitaplıkta yenilikler',
        text: 'Kur’an okuyucusuna Mushaf görünümü, yeni mealler ve Elmalılı tefsiri eklendi. Cevşen-i Kebîr ve Tesbihat Kitaplık’ta.'
    });

    const native = window.isNativeApp?.();
    const App = native ? window.Capacitor?.Plugins?.App : null;
    if (typeof App?.getInfo !== 'function') return;
    // 1.4.1+ APK'larda Play'in uygulama içi güncellemesi için; eskilerde yoktur, mağaza sayfası açılır.
    const AppUpdate = window.Capacitor?.isPluginAvailable?.('AppUpdate') ? window.Capacitor.Plugins.AppUpdate : null;

    const PLAY_STORE_URL = 'market://details?id=net.rotakip.app';
    // AppUpdateAvailability.UPDATE_AVAILABLE (eklentinin sayısal değeri).
    const UPDATE_AVAILABLE = 2;
    // { versionCode, until }: bu sürüm (ve daha eskisi) için `until` zamanına kadar sorulmaz.
    const SNOOZE_KEY = 'rotakip:app-update-snooze';
    const REMIND_LATER_MS = 3 * 24 * 60 * 60 * 1000;
    // "Şimdi güncelle"ye basıp güncellemeden dönen kullanıcıya ertesi gün yeniden sorulur.
    const AFTER_STORE_MS = 24 * 60 * 60 * 1000;
    // Uygulama arka plandan dönünce en fazla bu sıklıkla yeniden bakılır (erteleme süresi dolmuş olabilir).
    const RECHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
    const SHOW_DELAY_MS = 1500;

    let lastCheckAt = 0;
    let checking = false;
    let dialogOpen = false;

    function readSnooze() {
        try {
            return JSON.parse(window.localStorage.getItem(SNOOZE_KEY) || 'null');
        } catch (_error) {
            return null;
        }
    }

    function snooze(versionCode, durationMs) {
        try {
            window.localStorage.setItem(SNOOZE_KEY, JSON.stringify({ versionCode, until: Date.now() + durationMs }));
        } catch (_error) {
            // Depolama kapalı: pencere bir sonraki açılışta yeniden gösterilir.
        }
    }

    function isSnoozed(versionCode) {
        const saved = readSnooze();
        return Boolean(saved) && Number(saved.versionCode) >= versionCode && Number(saved.until) > Date.now();
    }

    // Yüklü sürüm LATEST_APP_VERSION'dan eskiyse { code, name, currentName }, değilse null.
    async function availableUpdate() {
        const info = await App.getInfo();
        const installed = Number.parseInt(info?.build, 10);
        if (!Number.isInteger(installed) || installed <= 0 || installed >= LATEST_APP_VERSION.code) return null;
        return {
            code: LATEST_APP_VERSION.code,
            name: LATEST_APP_VERSION.name,
            title: LATEST_APP_VERSION.title || DEFAULT_UPDATE_TITLE,
            text: LATEST_APP_VERSION.text || '',
            currentName: String(info?.version || '')
        };
    }

    function whenPrimaryContentReady() {
        if (window.rotakipPrimaryContentReady) return Promise.resolve();
        return new Promise(resolve => {
            window.addEventListener('rotakip:primary-content-ready', resolve, { once: true });
        });
    }

    // İlk açılıştaki konum sorusu (location-prompt.js) açıksa önce o kapanır; iki pencere üst üste gelmez.
    function whenOtherPromptsClosed() {
        if (!document.querySelector('.location-prompt')) return Promise.resolve();
        return new Promise(resolve => {
            const observer = new MutationObserver(() => {
                if (document.querySelector('.location-prompt')) return;
                observer.disconnect();
                resolve();
            });
            observer.observe(document.body, { childList: true });
        });
    }

    // Capacitor, uygulama dışı adresleri (market://) ilgili uygulamada açar; WebView sayfada kalır.
    function openPlayStore() {
        window.location.href = PLAY_STORE_URL;
    }

    // Play'in tam ekran güncelleme ekranı: indirir, kurar ve uygulamayı yeniden başlatır. Eklenti yoksa ya da Play
    // güncellemeyi uygulama içinde sunmuyorsa (ör. sürüm bu cihaza henüz açılmadı) mağaza sayfası açılır.
    async function startUpdate() {
        if (!AppUpdate) {
            openPlayStore();
            return;
        }
        try {
            const info = await AppUpdate.getAppUpdateInfo();
            if (info?.updateAvailability === UPDATE_AVAILABLE && info.immediateUpdateAllowed === true) {
                await AppUpdate.performImmediateUpdate();
                return;
            }
            await AppUpdate.openAppStore();
        } catch (error) {
            console.warn('Güncelleme başlatılamadı:', error);
            openPlayStore();
        }
    }

    function showDialog(latest) {
        dialogOpen = true;
        const dialog = document.createElement('div');
        dialog.className = 'app-update';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'appUpdateTitle');
        dialog.innerHTML = `
            <div class="app-update-card">
                <div class="app-update-icon" aria-hidden="true"><i class="fa-solid fa-circle-arrow-up"></i></div>
                <h2 id="appUpdateTitle" class="app-update-title"></h2>
                <p class="app-update-text" hidden></p>
                <div class="app-update-actions">
                    <button type="button" class="app-update-button is-secondary" data-app-update-later>Sonra hatırlat</button>
                    <button type="button" class="app-update-button is-primary" data-app-update-now>Şimdi güncelle</button>
                </div>
            </div>
        `;
        dialog.querySelector('.app-update-title').textContent = latest.title;
        if (latest.text) {
            const text = dialog.querySelector('.app-update-text');
            text.textContent = latest.text;
            text.hidden = false;
            dialog.classList.add('has-text');
        }
        const previousFocus = document.activeElement;
        const updateButton = dialog.querySelector('[data-app-update-now]');

        function close() {
            document.removeEventListener('keydown', onKeydown);
            dialog.classList.remove('is-visible');
            window.setTimeout(() => {
                dialog.remove();
                dialogOpen = false;
            }, 400);
            if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
        }

        function remindLater() {
            snooze(latest.code, REMIND_LATER_MS);
            close();
        }

        // Android geri tuşu da Esc gönderir (native-app.js): "Sonra hatırlat" sayılır.
        function onKeydown(event) {
            if (event.key === 'Escape') remindLater();
        }

        dialog.addEventListener('click', event => {
            if (event.target.closest('[data-app-update-now]')) {
                snooze(latest.code, AFTER_STORE_MS);
                close();
                startUpdate();
            } else if (event.target.closest('[data-app-update-later]')) {
                remindLater();
            }
        });
        document.addEventListener('keydown', onKeydown);

        document.body.appendChild(dialog);
        // Başlangıç durumu çizilmeden sınıf eklenirse geçiş çalışmaz.
        void dialog.offsetWidth;
        window.requestAnimationFrame(() => {
            dialog.classList.add('is-visible');
            updateButton.focus({ preventScroll: true });
        });
    }

    async function check() {
        // Çevrimdışıyken mağaza açılamaz; bağlantı gelince (açılış/dönüş) yeniden bakılır.
        if (checking || dialogOpen || navigator.onLine === false) return;
        checking = true;
        lastCheckAt = Date.now();
        try {
            const latest = await availableUpdate();
            if (!latest || isSnoozed(latest.code)) return;

            await whenPrimaryContentReady();
            await new Promise(resolve => window.setTimeout(resolve, SHOW_DELAY_MS));
            await whenOtherPromptsClosed();
            if (dialogOpen || isSnoozed(latest.code)) return;
            showDialog(latest);
        } catch (error) {
            console.warn('Uygulama sürümü denetlenemedi:', error);
        } finally {
            checking = false;
        }
    }

    function start() {
        check();
        if (typeof App.addListener === 'function') {
            App.addListener('resume', () => {
                if (Date.now() - lastCheckAt >= RECHECK_INTERVAL_MS) check();
            });
        }
    }

    window.RoTaKipAppUpdate = Object.freeze({ check, latest: LATEST_APP_VERSION });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();

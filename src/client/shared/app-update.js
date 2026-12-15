// Android uygulamasında Google Play'de daha yeni bir sürüm varsa "Uygulamanın yeni sürümü bulundu" penceresini
// gösterir: "Sonra hatırlat" (REMIND_LATER_MS boyunca o sürüm için bir daha sorulmaz) ve "Şimdi güncelle"
// (Play'in uygulama içi güncellemesi açılır; izin verilmiyorsa Play Store sayfası).
// Güncel sürümü Google Play'e @capawesome/capacitor-app-update `getAppUpdateInfo()` sorar; sunucuda ya da
// ortam değişkeninde sürüm tutulmaz. Play yalnızca mağazadan kurulmuş uygulamada güncelleme bildirir
// (APK'yı elle kuran ya da Android Studio'dan çalıştıran için `UPDATE_NOT_AVAILABLE` döner, pencere çıkmaz).
// Eklenti 1.4.1 (versionCode 6) ve sonrası APK'lardadır; eski sürümlerde tanımlı olmadığından hiçbir şey yapılmaz.
// Tarayıcıda (web sitesinde) bu dosyanın etkisi yoktur.
(function () {
    'use strict';

    const native = window.isNativeApp?.();
    const AppUpdate = native && window.Capacitor?.isPluginAvailable?.('AppUpdate') ? window.Capacitor.Plugins.AppUpdate : null;
    const App = native ? window.Capacitor?.Plugins?.App : null;
    if (!AppUpdate || typeof AppUpdate.getAppUpdateInfo !== 'function') return;

    // AppUpdateAvailability.UPDATE_AVAILABLE (eklentinin sayısal değeri).
    const UPDATE_AVAILABLE = 2;
    // { versionCode, until }: bu sürüm (ve daha eskisi) için `until` zamanına kadar sorulmaz.
    const SNOOZE_KEY = 'rotakip:app-update-snooze';
    const REMIND_LATER_MS = 3 * 24 * 60 * 60 * 1000;
    // "Şimdi güncelle"ye basıp güncellemeden dönen kullanıcıya ertesi gün yeniden sorulur.
    const AFTER_STORE_MS = 24 * 60 * 60 * 1000;
    // Uygulama arka plandan dönünce en fazla bu sıklıkla yeniden bakılır.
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

    // Play'e sorulur; güncelleme yoksa (ya da uygulama mağazadan kurulmadıysa) null.
    async function availableUpdate() {
        const info = await AppUpdate.getAppUpdateInfo();
        if (info?.updateAvailability !== UPDATE_AVAILABLE) return null;
        const code = Number.parseInt(info.availableVersionCode, 10);
        if (!Number.isInteger(code) || code <= 0) return null;
        return {
            code,
            name: String(info.availableVersionName || ''),
            currentName: String(info.currentVersionName || ''),
            immediateAllowed: info.immediateUpdateAllowed === true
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

    // Play'in tam ekran güncelleme ekranı: indirir, kurar ve uygulamayı yeniden başlatır. İzin verilmiyorsa
    // (ör. Play güncellemeyi uygulama içinde sunmuyor) mağaza sayfası açılır.
    async function startUpdate(update) {
        try {
            if (update.immediateAllowed) {
                await AppUpdate.performImmediateUpdate();
                return;
            }
            await AppUpdate.openAppStore();
        } catch (error) {
            console.warn('Güncelleme başlatılamadı:', error);
            AppUpdate.openAppStore?.().catch(() => {});
        }
    }

    function showDialog(latest) {
        dialogOpen = true;
        const dialog = document.createElement('div');
        dialog.className = 'app-update';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'appUpdateTitle');
        dialog.setAttribute('aria-describedby', 'appUpdateText');
        dialog.innerHTML = `
            <div class="app-update-card">
                <div class="app-update-icon" aria-hidden="true"><i class="fa-solid fa-circle-arrow-up"></i></div>
                <h2 id="appUpdateTitle" class="app-update-title">Uygulamanın yeni sürümü bulundu</h2>
                <p id="appUpdateText" class="app-update-text"></p>
                <p class="app-update-version" data-app-update-version></p>
                <div class="app-update-actions">
                    <button type="button" class="app-update-button is-secondary" data-app-update-later>Sonra hatırlat</button>
                    <button type="button" class="app-update-button is-primary" data-app-update-now>Şimdi güncelle</button>
                </div>
            </div>
        `;
        const versionLabel = latest.name ? `RoTaKip ${latest.name}` : 'RoTaKip\'in yeni sürümü';
        dialog.querySelector('#appUpdateText').textContent =
            `${versionLabel} Google Play'de. Yeni özellikler ve düzeltmeler için uygulamayı güncelleyin.`;
        const versionLine = dialog.querySelector('[data-app-update-version]');
        if (latest.currentName) versionLine.textContent = `Yüklü sürüm: ${latest.currentName}`;
        else versionLine.hidden = true;

        const previousFocus = document.activeElement;
        const updateButton = dialog.querySelector('[data-app-update-now]');

        function close() {
            document.removeEventListener('keydown', onKeydown);
            dialog.classList.remove('is-visible');
            window.setTimeout(() => {
                dialog.remove();
                dialogOpen = false;
            }, 250);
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
                startUpdate(latest);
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
        if (typeof App?.addListener === 'function') {
            App.addListener('resume', () => {
                if (Date.now() - lastCheckAt >= RECHECK_INTERVAL_MS) check();
            });
        }
    }

    window.RoTaKipAppUpdate = Object.freeze({ check });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();

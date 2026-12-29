// Tesbihat › pil kısıtlaması paneli (yalnız Android uygulaması): telefon RoTaKip'in arka planda çalışmasını
// kısıtladıysa bildirimler gelmez, bildirim çubuğu ve ana ekran aracı eski kalır. Kişi bunlardan birini kullanıyorsa
// Tesbihat ana ekranında alttan açılan panel ayarın yolunu gösterir ve telefonun pil sayfasını açar.
// - Yalnız "pil optimizasyonu açık" olması yetmez: çoğu telefonda varsayılandır (Sorun giderme sayfasında yazılır).
// - Gösterilince 7 gün yeniden çıkmaz; "Bir daha gösterme" kalıcı kapatır. Ayar düzelince kayıt silinir.
// - Ayarlardan dönünce yeniden bakılır: kısıtlama kalktıysa panel kendiliğinden kapanır.
// Yerel taraf: mobile/…/NotificationHealth.java (köprü native-app.js health / openHealthSetting).
(function () {
    const ns = window.RoTaKipTesbihat;
    const STORAGE_KEY = 'rotakip:battery-prompt';
    const MUTED = 'never';
    const REMIND_LATER_MS = 7 * 24 * 60 * 60 * 1000;
    // Konum sorusu ve güncelleme penceresi 1,5 sn'de çıkar; önce onlar görünsün.
    const SHOW_DELAY_MS = 3000;
    // Uygulama günlerce açık kalabilir; dönüşlerde en çok bu sıklıkla yeniden bakılır.
    const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
    const HOME_SELECTOR = '.tab-view-tesbihat.visible .tesbihat-view[data-view="home"]:not([hidden])';
    // Bildirimler penceresi sayfada hep durur, kapalıyken gizlidir.
    const OVERLAY_SELECTOR = '.location-prompt, .app-update, .rk-sheet-backdrop, .tesbihat-dialog-backdrop:not([hidden])';

    let started = false;
    let checking = false;
    let timer = 0;
    let nextCheckAt = 0;
    // Açık panel: { close, note, settingsOpened }.
    let panel = null;

    function bridge() {
        return window.RoTaKipPrayerWidget;
    }

    function isSilenced(now = Date.now()) {
        const saved = ns.readStorage(STORAGE_KEY);
        return saved === MUTED || Number(saved) > now;
    }

    // Kısıtlamadan etkilenen özellikler; hiçbiri kullanılmıyorsa null.
    function affected(health, dailyEnabled, widgets) {
        const alerts = Boolean(health?.alertsEnabled) || dailyEnabled === true;
        const live = Boolean(health?.statusBar)
            || ['square', 'wide', 'mini'].some(size => Number(widgets?.[size]) > 0);
        return alerts || live ? { alerts, live } : null;
    }

    function texts({ alerts, live }) {
        if (!alerts) {
            return {
                title: 'Namaz vakti eski kalabilir',
                text: 'Telefonunuz RoTaKip\'in arka planda çalışmasını kısıtlıyor. Bu yüzden namaz vaktine kalan süre geç güncellenebilir.'
            };
        }
        return {
            title: 'Bildirimler gelmeyebilir',
            text: `Telefonunuz RoTaKip'in arka planda çalışmasını kısıtlıyor. Bu yüzden bildirimler ${live ? 'gelmeyebilir, namaz vaktine kalan süre eski kalabilir.' : 'geç gelebilir ya da hiç gelmeyebilir.'}`
        };
    }

    // Açılan sayfa telefona göre değişir (NotificationHealth.openBattery): Xiaomi'de uygulama bilgisi, ötekilerde
    // uygulamanın pil sayfası (yoksa yine uygulama bilgisi).
    function steps(manufacturer) {
        const open = { text: '"Ayarları aç"a dokunun.' };
        const back = { text: 'RoTaKip\'e geri dönün.' };
        if (/xiaomi|redmi|poco/i.test(manufacturer || '')) {
            return [
                open,
                { text: '"Pil tasarrufu"na girip "Kısıtlama yok"u seçin.' },
                { text: 'Önceki sayfada "Otomatik başlatma"yı da açın.' },
                back
            ];
        }
        return [
            open,
            {
                text: 'Açılan sayfada "Kısıtlanmamış"ı seçin.',
                hint: 'Göremiyorsanız "Pil" bölümüne girin ya da "Arka planda kullanıma izin ver"i açın.'
            },
            back
        ];
    }

    function homeVisible() {
        const gate = window.RoTaKipAuthGate;
        return document.visibilityState === 'visible'
            && Boolean(document.querySelector(HOME_SELECTOR))
            && !(gate && (gate.isOpen() || gate.isClosing()));
    }

    function schedule() {
        window.clearTimeout(timer);
        if (panel || isSilenced() || Date.now() < nextCheckAt) return;
        timer = window.setTimeout(check, SHOW_DELAY_MS);
    }

    async function check() {
        if (panel || checking || !homeVisible()) return;
        // Başka bir pencere açıksa kapanması beklenir.
        if (document.querySelector(OVERLAY_SELECTOR)) {
            schedule();
            return;
        }
        checking = true;
        try {
            const health = await bridge().health();
            let usage = null;
            if (health?.backgroundRestricted === true) {
                const dailyEnabled = window.RoTaKipLocalNotifications?.isEnabled?.() === true;
                usage = affected(health, dailyEnabled, await bridge().status());
            }
            // Beklerken başka sayfaya geçildiyse Tesbihat'a dönünce yeniden bakılır.
            if (usage && (!homeVisible() || document.querySelector(OVERLAY_SELECTOR))) return;
            nextCheckAt = Date.now() + CHECK_INTERVAL_MS;
            if (usage) show(health, usage);
        } finally {
            checking = false;
        }
    }

    function show(health, usage) {
        const { title, text } = texts(usage);
        ns.writeStorage(STORAGE_KEY, Date.now() + REMIND_LATER_MS);
        const current = { close: null, note: null, settingsOpened: false };
        panel = current;
        current.close = ns.openSheet({
            title,
            icon: 'fa-solid fa-battery-quarter',
            className: 'is-battery',
            onClose: () => { panel = null; },
            render(body, close) {
                body.innerHTML = `
                    <p class="tesbihat-battery-text">${window.escapeHtml(text)}</p>
                    <ol class="tesbihat-battery-steps">
                        ${steps(health.manufacturer).map(step => `
                            <li>
                                <div>${window.escapeHtml(step.text)}${step.hint ? `<small>${window.escapeHtml(step.hint)}</small>` : ''}</div>
                            </li>
                        `).join('')}
                    </ol>
                    <p class="tesbihat-battery-note" role="status" hidden></p>
                    <button type="button" class="tesbihat-battery-open" data-battery-open>Ayarları aç</button>
                    <div class="tesbihat-battery-actions">
                        <button type="button" data-battery-later>Sonra</button>
                        <button type="button" data-battery-mute>Bir daha gösterme</button>
                    </div>
                `;
                current.note = body.querySelector('.tesbihat-battery-note');
                body.querySelector('[data-battery-open]').addEventListener('click', () => openSettings(current));
                body.querySelector('[data-battery-later]').addEventListener('click', close);
                body.querySelector('[data-battery-mute]').addEventListener('click', () => {
                    ns.writeStorage(STORAGE_KEY, MUTED);
                    close();
                });
            }
        });
    }

    async function openSettings(current) {
        current.settingsOpened = await bridge().openHealthSetting('battery');
        if (!current.settingsOpened) {
            ns.toast('Bu ayar ekranı açılamadı. Telefonun Ayarlar › Uygulamalar › RoTaKip bölümüne bakın.', 'error');
        }
    }

    async function recheckOpenPanel() {
        const current = panel;
        if (!current.settingsOpened) return;
        const health = await bridge().health();
        if (!health || panel !== current) return;
        if (health.backgroundRestricted === false) {
            ns.writeStorage(STORAGE_KEY, 0);
            current.close();
            ns.toast('Pil ayarı düzeltildi.');
            return;
        }
        current.note.textContent = 'Kısıtlama hâlâ açık görünüyor. Adımları yeniden deneyebilirsiniz.';
        current.note.hidden = false;
    }

    function onVisible() {
        if (document.visibilityState !== 'visible') return;
        if (panel) recheckOpenPanel();
        else schedule();
    }

    ns.battery = {
        isSilenced,
        affected,
        texts,
        steps,
        start() {
            if (started || !ns.health.isAvailable()) return;
            started = true;
            document.addEventListener('visibilitychange', onVisible);
            // Sekmeye her geçişte yayılır; sekme arka planda hazırlandıysa ilk açılışı da bununla yakalanır.
            window.addEventListener('rotakip:primary-content-ready', schedule);
            schedule();
        }
    };
})();

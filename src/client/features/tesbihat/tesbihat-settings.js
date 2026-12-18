// Tesbihat › Bildirim ayarları (/tesbihat?bildirimler): yalnız Android uygulamasında.
// İzinler kartı (bildirim, kesin alarm, pil, otomatik başlatma; Sorun giderme'yi bilen sürümlerde), günlük hatırlatmalar (en fazla 6; her birinin saati ve içerik türleri; shared/native-notifications.js), vakitten önce ve vakit girince
// uyarılar (dakika + ses), bildirim çubuğu ve ana ekran aracı. Yerel taraf mobile/…/PrayerAlerts.java,
// PrayerStatusBar.java ve PrayerWidget*.java; köprü native-app.js window.RoTaKipPrayerWidget.
// Uygulamada zil bu sayfayı açar (tesbihat-home.js); web sitesinde ve eski uygulama sürümlerinde zil paneli kalır.
(function () {
    const ns = window.RoTaKipTesbihat;
    const VAKITS = Object.freeze([
        { key: 'imsak', label: 'İmsak' },
        { key: 'gunes', label: 'Güneş' },
        { key: 'ogle', label: 'Öğle' },
        { key: 'ikindi', label: 'İkindi' },
        { key: 'aksam', label: 'Akşam' },
        { key: 'yatsi', label: 'Yatsı' }
    ]);
    const DAILY_TYPES = Object.freeze([
        { key: 'ayet', label: 'Ayet' },
        { key: 'hadis', label: 'Hadis' },
        { key: 'dua', label: 'Dua' },
        { key: 'soz', label: 'Risale-i Nur' }
    ]);
    const STATUS_BAR_THEMES = Object.freeze([
        { key: 'seffaf', label: 'Şeffaf' },
        { key: 'beyaz', label: 'Beyaz' },
        { key: 'siyah', label: 'Siyah' }
    ]);
    const MINUTES_STEP = 1;
    const MINUTES_MIN = 1;
    const MINUTES_MAX = 120;
    // − / + basılı tutulunca: önce bekler, sonra hızlanarak tekrarlar.
    const HOLD_DELAY_MS = 400;
    const HOLD_REPEAT_MS = 90;
    const HOLD_FAST_REPEAT_MS = 40;
    const PERMISSION_MESSAGE = 'Bildirim izni verilmedi. Ayarlar › Uygulamalar › RoTaKip › Bildirimler bölümünden izin verebilirsiniz.';
    const SETTING_FAILED_MESSAGE = 'Bu ayar ekranı açılamadı. Telefonun Ayarlar › Uygulamalar › RoTaKip bölümüne bakın.';
    // Android'in izin penceresi gösterilmeden gelen ret (izin kalıcı reddedilmiş) bundan kısa sürer.
    const PROMPT_SHOWN_MS = 600;
    const FOCUS_KEYS = ['action', 'kind', 'vakit', 'slot', 'theme', 'size', 'target', 'preview'];

    let root = null;
    let state = null;
    let busy = false;
    let bound = false;

    function bridge() {
        return window.RoTaKipPrayerWidget || null;
    }

    function local() {
        const notifications = window.RoTaKipLocalNotifications;
        return notifications?.isSupported() ? notifications : null;
    }

    // Vakit uyarılarını bilen uygulama sürümü (1.4+) mü?
    function isAvailable() {
        return Boolean(window.isNativeApp?.() && bridge()?.hasAlerts);
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[char]);
    }

    async function load() {
        const widget = bridge();
        const [alerts, statusBar, pin, health] = await Promise.all([
            widget.alerts(),
            widget.statusBar(),
            widget.status(),
            ns.health?.summary().catch(() => null) ?? null
        ]);
        state = { alerts, statusBar, pin, health };
    }

    // Sorun giderme sayfasına giden satır (tesbihat-health.js); yalnız onu bilen uygulama sürümlerinde.
    function healthHtml() {
        if (!ns.health?.isAvailable()) return '';
        const issues = state.health?.issues || 0;
        const sub = state.health ? state.health.text : 'Bildirimlerin gelmesini engelleyen ayarları kontrol edin';
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsHealthTitle">
                <h5 id="tesbihatSettingsHealthTitle">Sorun giderme</h5>
                <div class="tesbihat-settings-card">
                    <button type="button" class="tesbihat-settings-row tesbihat-settings-slot tesbihat-health-link${issues ? ' has-issues' : ''}" data-action="health">
                        <i class="fa-solid ${issues ? 'fa-triangle-exclamation' : 'fa-shield-heart'} tesbihat-health-link-icon" aria-hidden="true"></i>
                        <span class="tesbihat-settings-text">
                            <span class="tesbihat-settings-name">Bildirim sağlığı</span>
                            <span class="tesbihat-settings-sub">${escapeHtml(sub)}</span>
                        </span>
                        <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                    </button>
                </div>
            </section>
        `;
    }

    // İzinler kartı: Sorun giderme'nin okuduğu durumdan (NotificationHealth.check) bildirim izni, kesin alarm, pil ve
    // yalnız otomatik başlatma ekranı olan markalarda (Xiaomi, Huawei, Oppo, Vivo…) otomatik başlatma. Otomatik
    // başlatmanın durumu Android'den okunamaz: "verildi" gösterilmez, yalnız ekranı açılır (granted null).
    function permissionItems(summary) {
        const health = summary?.health;
        if (!health) return [];
        const items = [
            {
                target: 'notifications',
                icon: 'fa-bell',
                name: 'Bildirim izni',
                sub: 'Vakit uyarıları ve günlük hatırlatmaların gelmesi için gerekli.',
                granted: health.notifications === true
            },
            {
                target: 'exact',
                icon: 'fa-clock',
                name: 'Alarmlar ve hatırlatıcılar',
                sub: 'Bildirimlerin birkaç dakika gecikmeden, tam vaktinde gelmesi için gerekli.',
                granted: health.exact === true
            },
            {
                target: 'battery',
                icon: 'fa-bolt',
                name: 'Pil kısıtlaması',
                sub: health.backgroundRestricted
                    ? 'Arka plan kullanımı kısıtlı: uygulama kapalıyken bildirimler gelmez. "Kısıtlanmamış" seçin.'
                    : 'Telefon pil için RoTaKip\'i kapatıp bildirimlerini silmesin diye "Kısıtlanmamış" seçin.',
                granted: !health.batteryOptimized && !health.backgroundRestricted
            }
        ];
        if (health.autostart) {
            items.push({
                target: 'autostart',
                icon: 'fa-power-off',
                name: 'Otomatik başlatma (önerilir)',
                sub: 'Bu telefonda kapalıysa uygulama kapatılınca bildirimler gelmeyebilir. Açılan listede RoTaKip\'i açın.',
                granted: null
            });
        }
        return items;
    }

    function permissionsMissing(summary) {
        return permissionItems(summary).some(item => item.granted === false);
    }

    function permissionsHtml() {
        const items = permissionItems(state.health);
        if (!items.length) return '';
        const rows = items.map(item => {
            const status = item.granted === true
                ? '<span class="tesbihat-permission-ok"><i class="fa-solid fa-check" aria-hidden="true"></i>İzin verildi</span>'
                : `<button type="button" class="tesbihat-permission-grant${item.granted === null ? ' is-optional' : ''}" data-action="permission" data-target="${item.target}" aria-label="${escapeHtml(item.name)}: ${item.granted === null ? 'ayar ekranını aç' : 'izin ver'}">${item.granted === null ? 'Aç' : 'İzin ver'}</button>`;
            const modifier = item.granted === true ? 'is-granted' : item.granted === null ? 'is-optional' : 'is-missing';
            return `
                <div class="tesbihat-settings-row tesbihat-permission-row ${modifier}">
                    <span class="tesbihat-permission-icon" aria-hidden="true"><i class="fa-solid ${item.icon}"></i></span>
                    <span class="tesbihat-settings-text">
                        <span class="tesbihat-settings-name">${escapeHtml(item.name)}</span>
                        <span class="tesbihat-settings-sub">${escapeHtml(item.sub)}</span>
                    </span>
                    ${status}
                </div>
            `;
        }).join('');
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsPermissionsTitle">
                <h5 id="tesbihatSettingsPermissionsTitle">İzinler</h5>
                <div class="tesbihat-settings-card">${rows}</div>
            </section>
        `;
    }

    function soundLabel(key) {
        return state.alerts?.sounds?.find(sound => sound.key === key)?.label || 'Ding dong';
    }

    function alertOf(kind, vakit) {
        return state.alerts?.[kind]?.find(item => item.vakit === vakit) || { enabled: false, sound: 'ding_dong', minutes: 30 };
    }

    function switchHtml({ checked, action, label, attrs = '' }) {
        return `<button type="button" class="tesbihat-switch" role="switch" aria-checked="${checked}" aria-label="${escapeHtml(label)}" data-action="${action}" ${attrs}><span aria-hidden="true"></span></button>`;
    }

    function pad(value) {
        return String(value).padStart(2, '0');
    }

    function slotTime(slot) {
        return `${pad(slot.hour)}:${pad(slot.minute)}`;
    }

    function typesSummary(types) {
        if (types.length === DAILY_TYPES.length) return 'Tüm türler';
        return DAILY_TYPES.filter(type => types.includes(type.key)).map(type => type.label).join(', ');
    }

    function dailyHtml() {
        const notifications = local();
        if (!notifications) return '';
        const enabled = notifications.isEnabled();
        const slots = notifications.slots();
        const canAdd = slots.length < notifications.MAX_SLOTS;
        const rows = enabled ? slots.map((slot, index) => `
            <button type="button" class="tesbihat-settings-row tesbihat-settings-slot" data-action="slot-edit" data-slot="${index}" aria-label="${slotTime(slot)} hatırlatmasını düzenle: ${escapeHtml(typesSummary(slot.types))}">
                <span class="tesbihat-settings-text">
                    <span class="tesbihat-settings-slot-time">${slotTime(slot)}</span>
                    <span class="tesbihat-settings-sub">${escapeHtml(typesSummary(slot.types))}</span>
                </span>
                <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
            </button>
        `).join('') : '';
        const add = enabled && canAdd
            ? '<button type="button" class="tesbihat-settings-row tesbihat-settings-add" data-action="slot-add"><i class="fa-solid fa-plus" aria-hidden="true"></i> Hatırlatma ekle</button>'
            : '';
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsDailyTitle">
                <h5 id="tesbihatSettingsDailyTitle">Günlük hatırlatmalar</h5>
                <div class="tesbihat-settings-card">
                    <div class="tesbihat-settings-row">
                        <div class="tesbihat-settings-text">
                            <span class="tesbihat-settings-name">Bildirimleri aç</span>
                            <span class="tesbihat-settings-sub">Seçtiğiniz saatlerde ayet, hadis, dua ve Risale-i Nur vecizeleri bildirim olarak gelir.</span>
                        </div>
                        ${switchHtml({ checked: enabled, action: 'daily', label: 'Günlük hatırlatmalar' })}
                    </div>
                    ${rows}
                    ${add}
                </div>
            </section>
        `;
    }

    // Satır: üstte vakit adı + (açıkken) "30 dk önce" ve "Sesi değiştir" bağlantıları aynı hizada, altında seçili ses (uzun durabilir), sağda anahtar.
    function alertRowsHtml(kind) {
        return VAKITS.map(vakit => {
            const alert = alertOf(kind, vakit.key);
            const label = kind === 'once' ? `${vakit.label} vaktinden önce uyar` : `${vakit.label} vakti girince uyar`;
            const minutes = kind === 'once'
                ? `<button type="button" class="tesbihat-alert-link" data-action="minutes" data-vakit="${vakit.key}" aria-label="${vakit.label} uyarısı: ${alert.minutes} dakika önce, değiştir">${alert.minutes} dk önce</button>`
                : '';
            return `
                <div class="tesbihat-settings-row tesbihat-alert-row${alert.enabled ? ' is-on' : ''}">
                    <span class="tesbihat-settings-name">${vakit.label}</span>
                    <span class="tesbihat-alert-sound">${escapeHtml(soundLabel(alert.sound))}</span>
                    <div class="tesbihat-alert-links" ${alert.enabled ? '' : 'hidden'}>
                        ${minutes}
                        <button type="button" class="tesbihat-alert-link" data-action="sound" data-kind="${kind}" data-vakit="${vakit.key}" aria-label="${vakit.label} uyarı sesini değiştir">Sesi değiştir</button>
                    </div>
                    ${switchHtml({ checked: alert.enabled, action: 'alert', label, attrs: `data-kind="${kind}" data-vakit="${vakit.key}"` })}
                </div>
            `;
        }).join('');
    }

    function statusBarHtml() {
        const statusBar = state.statusBar;
        if (!statusBar) return '';
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsBarTitle">
                <h5 id="tesbihatSettingsBarTitle">Bildirim çubuğu</h5>
                <div class="tesbihat-settings-card">
                    <div class="tesbihat-settings-row">
                        <div class="tesbihat-settings-text">
                            <span class="tesbihat-settings-name">Namaz vakitlerini göster</span>
                        </div>
                        ${switchHtml({ checked: statusBar.enabled === true, action: 'statusbar', label: 'Bildirim çubuğunda namaz vakitlerini göster' })}
                    </div>
                    <div class="tesbihat-settings-chips" role="radiogroup" aria-label="Bildirim çubuğu teması" ${statusBar.enabled ? '' : 'hidden'}>
                        ${STATUS_BAR_THEMES.map(theme => `<button type="button" role="radio" aria-checked="${statusBar.theme === theme.key}" data-action="statusbar-theme" data-theme="${theme.key}">${theme.label}</button>`).join('')}
                    </div>
                </div>
            </section>
        `;
    }

    // Ana ekran araçları (yalnız uygulamada). Namaz vakti araçlarının düğmeleri, ana ekran ızgarası gibi bir zemin
    // üstünde eklenecek aracın gerçek şeklinde durur (Kare 2×2, Mini kare 1×1, Şerit 4×1; boş hücreler kesik çizgili).
    // Tefekkür araçları (4×2), Zikirmatik (2×2), Alışkanlıklarım ve Tesbihat kısayolu ayrı bölümlerdedir. Alanları
    // (mini, tefekkur, zikirmatik, habit, shortcut) status() döndürmeyen eski derlemelerde ilgili düğme çizilmez.
    function widgetHtml() {
        const pin = state.pin;
        if (!pin) return '';
        if (!pin.canPin) {
            return `
                <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsWidgetTitle">
                    <h5 id="tesbihatSettingsWidgetTitle">Ana ekran araçları</h5>
                    <div class="tesbihat-settings-card tesbihat-settings-card-padded">
                        <p class="tesbihat-settings-sub">Ana ekranda boş bir yere uzun basın, Araçlar listesinden RoTaKip'i seçin.</p>
                    </div>
                </section>
            `;
        }
        const slot = '<span class="tesbihat-widget-slot" aria-hidden="true"></span>';
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsWidgetTitle">
                <h5 id="tesbihatSettingsWidgetTitle">Namaz vakti araçları</h5>
                <div class="tesbihat-settings-card tesbihat-widget-card">
                    <div class="tesbihat-widget-board">
                        ${widgetTile('kare', 'Kare', '2×2')}
                        ${'mini' in pin ? widgetTile('sayac', 'Mini kare', '1×1', 'is-mini') : slot}
                        ${slot}${slot}${slot}
                        ${widgetTile('serit', 'Şerit', '4×1', 'is-serit')}
                    </div>
                </div>
            </section>
            ${'tefekkur' in pin ? tefekkurWidgetsHtml() : ''}
            ${'zikirmatik' in pin ? zikirmatikWidgetHtml() : ''}
            ${'habit' in pin ? habitWidgetHtml() : ''}
            ${'shortcut' in pin ? shortcutHtml() : ''}
        `;
    }

    function widgetTile(size, name, cells, modifier = 'is-kare') {
        return `
            <button type="button" class="tesbihat-widget-tile ${modifier}" data-action="pin" data-size="${size}" aria-label="${name} (${cells}) ekle">
                <span class="tesbihat-widget-name">${name}</span>
                <span class="tesbihat-widget-cells">${cells}</span>
                <span class="tesbihat-widget-plus" aria-hidden="true"><i class="fa-solid fa-plus"></i></span>
            </button>
        `;
    }

    // Tefekkür araçları (4×2, TefekkurWidgetRenderer.java): her saat başı yeni bir ayet / hadis / Risale-i Nur vecizesi
    // ya da üçü sırayla. Düğmeler aracın küçük önizlemesidir (koyu kart, başlık, örnek metin).
    const TEFEKKUR_WIDGETS = [
        { size: 'ayet', name: 'Bir Ayet', sample: 'Kalpler ancak Allah’ı anmakla huzur bulur.' },
        { size: 'hadis', name: 'Bir Hadis', sample: 'Kolaylaştırınız, zorlaştırmayınız.' },
        { size: 'vecize', name: 'Bir Vecize', sample: 'Güzel gören güzel düşünür.' },
        { size: 'karisik', name: 'Karışık', sample: 'Ayet, hadis ve vecize sırayla.' }
    ];

    function tefekkurWidgetsHtml() {
        const tiles = TEFEKKUR_WIDGETS.map(item => `
            <button type="button" class="tesbihat-widget-tile is-quote" data-action="pin" data-size="${item.size}" aria-label="${item.name} aracı (4×2) ekle">
                <span class="tesbihat-widget-quote-head">
                    <span class="tesbihat-widget-name">${item.name}</span>
                    <span class="tesbihat-widget-cells">4×2</span>
                </span>
                <span class="tesbihat-widget-quote-text">${item.sample}</span>
                <span class="tesbihat-widget-plus" aria-hidden="true"><i class="fa-solid fa-plus"></i></span>
            </button>
        `).join('');
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsTefekkurWidgetTitle">
                <h5 id="tesbihatSettingsTefekkurWidgetTitle">Tefekkür araçları</h5>
                <div class="tesbihat-settings-card tesbihat-widget-card">
                    <div class="tesbihat-widget-board is-quotes">${tiles}</div>
                </div>
            </section>
        `;
    }

    // Her iki önizleme, ilk yerleşimi 2×2 olan aynı Zikirmatik aracını ekler.
    function zikirmatikWidgetHtml() {
        const slot = '<span class="tesbihat-widget-slot" aria-hidden="true"></span>';
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsZikirWidgetTitle">
                <h5 id="tesbihatSettingsZikirWidgetTitle">Zikirmatik aracı</h5>
                <div class="tesbihat-settings-card tesbihat-widget-card">
                    <div class="tesbihat-widget-board">
                        <button type="button" class="tesbihat-widget-tile is-kare is-zikir" data-action="pin" data-size="zikirmatik" aria-label="Zikirmatik aracı (2×2) ekle">
                            <span class="tesbihat-widget-name">Zikirmatik</span>
                            <span class="tesbihat-widget-zikir-ring" aria-hidden="true">22</span>
                            <span class="tesbihat-widget-cells">2×2</span>
                            <span class="tesbihat-widget-plus" aria-hidden="true"><i class="fa-solid fa-plus"></i></span>
                        </button>
                        <button type="button" class="tesbihat-widget-tile is-mini is-zikir" data-action="pin" data-size="zikirmatik" data-preview="compact" aria-label="Zikirmatik aracı (2×2) ekle, 1×1 önizleme">
                            <span class="tesbihat-widget-zikir-ring" aria-hidden="true">
                                <span>11 <small>/ 33</small></span>
                            </span>
                        </button>
                        ${slot}${slot}${slot}
                    </div>
                </div>
            </section>
        `;
    }

    // "Alışkanlıklarım" aracı (HabitWidgetRenderer.java): okuma grubunun bugünkü alışkanlıkları ana ekrandan
    // işaretlenir. Buradan eklenince grup aracın ayar ekranında seçilir (grup sayfasındaki Seçenekler › Ana ekrana
    // ekle grubu baştan seçer).
    function habitWidgetHtml() {
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsHabitWidgetTitle">
                <h5 id="tesbihatSettingsHabitWidgetTitle">Okuma grubu aracı</h5>
                <div class="tesbihat-settings-card tesbihat-widget-card">
                    <div class="tesbihat-widget-board is-quotes">
                        <button type="button" class="tesbihat-widget-tile is-quote is-habit" data-action="pin" data-size="aliskanlik" aria-label="Alışkanlıklarım aracı (4×2) ekle">
                            <span class="tesbihat-widget-quote-head">
                                <span class="tesbihat-widget-name">Alışkanlıklarım</span>
                                <span class="tesbihat-widget-cells">4×2</span>
                            </span>
                            <span class="tesbihat-widget-habit-rows" aria-hidden="true">
                                <span class="tesbihat-widget-habit-row">
                                    <span class="tesbihat-widget-habit-name">Alışkanlık 1</span>
                                    <span class="tesbihat-widget-habit-chip">1</span>
                                    <span class="tesbihat-widget-habit-chip is-on">2</span>
                                    <span class="tesbihat-widget-habit-chip">3</span>
                                </span>
                                <span class="tesbihat-widget-habit-row">
                                    <span class="tesbihat-widget-habit-name">Alışkanlık 2</span>
                                    <span class="tesbihat-widget-habit-chip is-on">1</span>
                                    <span class="tesbihat-widget-habit-chip">2</span>
                                    <span class="tesbihat-widget-habit-chip">3</span>
                                </span>
                            </span>
                            <span class="tesbihat-widget-plus" aria-hidden="true"><i class="fa-solid fa-plus"></i></span>
                        </button>
                    </div>
                </div>
            </section>
        `;
    }

    // Tesbihat kısayolu (TesbihatShortcut.java): uygulama simgesi gibi durur, klasöre konabilir.
    function shortcutHtml() {
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsShortcutTitle">
                <h5 id="tesbihatSettingsShortcutTitle">Kısayol</h5>
                <div class="tesbihat-settings-card">
                    <button type="button" class="tesbihat-shortcut-row" data-action="pin" data-size="tesbihat">
                        <img class="tesbihat-shortcut-icon" src="/images/tesbihat-kisayol.png" alt="" width="48" height="48">
                        <span class="tesbihat-settings-text">
                            <span class="tesbihat-settings-name">Tesbihat</span>
                            <span class="tesbihat-settings-sub">Vaktin tesbihatını açar</span>
                        </span>
                        <span class="tesbihat-shortcut-add">Ekle</span>
                    </button>
                </div>
            </section>
        `;
    }

    function draw() {
        if (!root) return;
        // Yeniden çizimde klavye odağı aynı denetime geri verilir.
        const focused = document.activeElement?.closest?.('[data-action]');
        const focusKey = focused && root.contains(focused)
            ? FOCUS_KEYS.map(key => focused.dataset[key] || '').join('|')
            : null;
        // Eksik izin varsa İzinler kartı en üstte; hepsi verildiyse Sorun giderme'nin hemen üstünde durur.
        const permissions = permissionsHtml();
        const permissionsFirst = permissionsMissing(state.health);
        root.innerHTML = `
            ${permissionsFirst ? permissions : ''}
            ${dailyHtml()}
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsBeforeTitle">
                <h5 id="tesbihatSettingsBeforeTitle">Vakitten önce uyar</h5>
                <div class="tesbihat-settings-card">${alertRowsHtml('once')}</div>
            </section>
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsAtTitle">
                <h5 id="tesbihatSettingsAtTitle">Vakit girince uyar</h5>
                <div class="tesbihat-settings-card">${alertRowsHtml('vakit')}</div>
            </section>
            ${permissionsFirst ? '' : permissions}
            ${healthHtml()}
            ${statusBarHtml()}
            ${widgetHtml()}
        `;
        if (!focusKey) return;
        const target = Array.from(root.querySelectorAll('[data-action]')).find(element => (
            FOCUS_KEYS.map(key => element.dataset[key] || '').join('|') === focusKey
        ));
        target?.focus({ preventScroll: true });
    }

    // Küçük seçim pencereleri (dakika, ses): Esc ve Android geri tuşuyla (native-app.js) kapanır.
    // onConfirm false dönerse pencere açık kalır (ör. eksik seçim). onDelete verilirse solda "Sil" düğmesi olur.
    function openDialog({ title, content, onConfirm, onDelete = null, onClose = null, confirmLabel = 'Tamam', cancelLabel = 'Vazgeç' }) {
        const backdrop = document.createElement('div');
        backdrop.className = 'tesbihat-dialog-backdrop';
        backdrop.innerHTML = `
            <div class="tesbihat-dialog tesbihat-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="tesbihatSettingsDialogTitle">
                <h2 id="tesbihatSettingsDialogTitle">${escapeHtml(title)}</h2>
                <div class="tesbihat-settings-dialog-body"></div>
                <div class="tesbihat-dialog-actions">
                    ${onDelete ? '<button type="button" class="is-confirm tesbihat-dialog-delete" data-dialog="delete">Sil</button>' : ''}
                    <button type="button" data-dialog="cancel">${escapeHtml(cancelLabel)}</button>
                    <button type="button" data-dialog="ok">${escapeHtml(confirmLabel)}</button>
                </div>
            </div>
        `;
        backdrop.querySelector('.tesbihat-settings-dialog-body').append(content);
        const returnFocus = document.activeElement;
        const close = () => {
            document.removeEventListener('keydown', onKeyDown, true);
            backdrop.remove();
            returnFocus?.focus?.({ preventScroll: true });
            onClose?.();
        };
        function onKeyDown(event) {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            close();
        }
        backdrop.addEventListener('click', event => {
            const action = event.target.closest('[data-dialog]')?.dataset.dialog;
            if (event.target === backdrop || action === 'cancel') {
                close();
                return;
            }
            if (action === 'ok') {
                if (onConfirm() === false) return;
                close();
            } else if (action === 'delete') {
                close();
                onDelete();
            }
        });
        document.addEventListener('keydown', onKeyDown, true);
        document.body.appendChild(backdrop);
        backdrop.querySelector('[data-dialog="ok"]').focus({ preventScroll: true });
    }

    function openMinutes(vakit) {
        const current = alertOf('once', vakit.key).minutes;
        let value = current;
        const content = document.createElement('div');
        content.className = 'tesbihat-stepper';
        content.innerHTML = `
            <button type="button" data-step="-1" aria-label="${MINUTES_STEP} dakika azalt"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>
            <output aria-live="polite"></output>
            <button type="button" data-step="1" aria-label="${MINUTES_STEP} dakika artır"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
        `;
        const output = content.querySelector('output');
        const update = () => {
            output.innerHTML = `<strong>${value}</strong><span>dakika önce</span>`;
            content.querySelector('[data-step="-1"]').disabled = value <= MINUTES_MIN;
            content.querySelector('[data-step="1"]').disabled = value >= MINUTES_MAX;
        };
        const change = step => {
            const next = Math.min(MINUTES_MAX, Math.max(MINUTES_MIN, value + step * MINUTES_STEP));
            if (next === value) return false;
            value = next;
            update();
            return true;
        };
        // Dokunuş bir adım; basılı tutunca tekrarlar (10 adımdan sonra hızlanır). Klavyede Enter/Boşluk click üretir.
        let holdTimer = null;
        let holdSteps = 0;
        let held = false;
        const stopHold = () => {
            window.clearTimeout(holdTimer);
            holdTimer = null;
        };
        const repeat = step => {
            if (!change(step)) return stopHold();
            holdSteps += 1;
            held = true;
            holdTimer = window.setTimeout(() => repeat(step), holdSteps > 10 ? HOLD_FAST_REPEAT_MS : HOLD_REPEAT_MS);
            return undefined;
        };
        content.addEventListener('pointerdown', event => {
            const step = Number(event.target.closest('[data-step]')?.dataset.step);
            if (!step) return;
            stopHold();
            holdSteps = 0;
            held = false;
            holdTimer = window.setTimeout(() => repeat(step), HOLD_DELAY_MS);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => content.addEventListener(type, stopHold));
        content.addEventListener('contextmenu', event => event.preventDefault());
        content.addEventListener('click', event => {
            const step = Number(event.target.closest('[data-step]')?.dataset.step);
            if (!step) return;
            // Basılı tutup bırakınca gelen click ek bir adım saymaz.
            if (held) {
                held = false;
                return;
            }
            change(step);
        });
        update();
        openDialog({
            title: `${vakit.label} uyarısı`,
            content,
            onConfirm: () => {
                if (value !== current) saveAlert({ kind: 'once', vakit: vakit.key, minutes: value });
            }
        });
    }

    // Ses listesi: Sessiz, telefonun sesi, titreşim, gruplu hazır sesler (Ezan, Zil ve çan, Enstrüman, Doğa,
    // Alarm ve bildirim; uygulama `group` gönderiyorsa başlıkla ayrılır) ve cihazdan eklenenler (çöp kutusuyla silinir).
    // Altta "Cihazdan ses ekle" dosya seçiciyi açar (uygulama 1.4.1+); eklenen ses seçili gelir ve bir kez çalınır.
    // Önizleme (ezanlar dakikalarca sürebilir) pencere kapanınca durdurulur: "sessiz" önizlemesi çalanı keser.
    function openSound(kind, vakit) {
        const widget = bridge();
        let current = alertOf(kind, vakit.key).sound;
        let value = current;
        let picking = false;
        let previewing = false;
        const preview = key => {
            previewing = true;
            widget.previewSound(key);
        };
        const content = document.createElement('div');
        content.className = 'tesbihat-sound-picker';
        const render = () => {
            const sounds = state.alerts?.sounds || [];
            const customCount = sounds.filter(sound => sound.custom).length;
            const canAdd = widget.canPickSound && customCount < (state.alerts?.maxCustomSounds || 10);
            let lastGroup = null;
            content.innerHTML = `
                <div class="tesbihat-sound-list" role="radiogroup" aria-label="Uyarı sesi">
                    ${sounds.map(sound => {
                        const heading = sound.group && sound.group !== lastGroup
                            ? `<div class="tesbihat-sound-group" role="presentation">${escapeHtml(sound.group)}</div>`
                            : '';
                        lastGroup = sound.group || null;
                        return `${heading}
                        <div class="tesbihat-sound-item">
                            <button type="button" role="radio" aria-checked="${sound.key === value}" data-sound="${escapeHtml(sound.key)}">
                                <span class="tesbihat-sound-mark" aria-hidden="true"></span>
                                <span class="tesbihat-sound-name">${escapeHtml(sound.label)}</span>
                                ${sound.custom && !sound.group ? '<span class="tesbihat-sound-tag">Cihazdan</span>' : ''}
                            </button>
                            ${sound.custom ? `<button type="button" class="tesbihat-sound-remove" data-remove="${escapeHtml(sound.key)}" aria-label="${escapeHtml(sound.label)} sesini sil"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>` : ''}
                        </div>`;
                    }).join('')}
                </div>
                ${canAdd ? '<button type="button" class="tesbihat-sound-add" data-add-sound><i class="fa-solid fa-plus" aria-hidden="true"></i> Cihazdan ses ekle</button>' : ''}
            `;
        };
        const refreshFrom = result => {
            state.alerts = result;
            current = alertOf(kind, vakit.key).sound;
            if (!result.sounds?.some(sound => sound.key === value)) value = current;
            render();
            draw();
        };
        content.addEventListener('click', async event => {
            const choose = event.target.closest('[data-sound]');
            if (choose) {
                value = choose.dataset.sound;
                content.querySelectorAll('[data-sound]').forEach(item => item.setAttribute('aria-checked', String(item === choose)));
                // Dokunulan ses bir kez çalınır.
                preview(value);
                return;
            }
            const remove = event.target.closest('[data-remove]');
            if (remove) {
                const key = remove.dataset.remove;
                const label = state.alerts?.sounds?.find(sound => sound.key === key)?.label || 'Bu ses';
                if (!window.confirm(`"${label}" sesi silinsin mi? Bu sesi kullanan uyarılar Ding dong sesine döner.`)) return;
                const result = await widget.removeSound(key);
                if (!result) {
                    ns.toast('Ses silinemedi. Lütfen tekrar deneyin.', 'error');
                    return;
                }
                refreshFrom(result);
                return;
            }
            if (!event.target.closest('[data-add-sound]') || picking) return;
            picking = true;
            const result = await widget.pickSound();
            picking = false;
            if (!result) {
                ns.toast('Ses eklenemedi. Lütfen tekrar deneyin.', 'error');
                return;
            }
            if (result.reason === 'limit') ns.toast('En fazla 10 ses ekleyebilirsiniz. Yenisi için birini silin.', 'error');
            else if (result.reason === 'too-large') ns.toast('Ses dosyası çok büyük (en fazla 15 MB).', 'error');
            else if (result.reason === 'invalid') ns.toast('Bu dosya çalınamadı. Başka bir ses dosyası seçin.', 'error');
            if (result.added) value = result.added;
            refreshFrom(result);
            if (result.added) {
                preview(result.added);
                content.querySelector(`[data-sound="${CSS.escape(result.added)}"]`)?.scrollIntoView({ block: 'nearest' });
            }
        });
        render();
        openDialog({
            title: `${vakit.label} ${kind === 'once' ? 'öncesi' : 'vakti'} uyarı sesi`,
            content,
            onConfirm: () => {
                if (value !== current) saveAlert({ kind, vakit: vakit.key, sound: value });
            },
            onClose: () => {
                if (previewing) widget.previewSound('sessiz');
            }
        });
    }

    // Kullanıcı bir bildirim kurduğunda (günlük hatırlatmaları açma, hatırlatma ekleme/düzenleme, vakit uyarısını
    // açma) bildirimlerin gelmesini engelleyebilecek ayarlar varsa tek pencerede sayılır (Sorun giderme'nin sorun ve
    // uyarı maddeleri: pil kısıtlaması, kesin alarm, kapalı kanal, sessiz mod…); "Düzelt" Sorun giderme sayfasını
    // açar, adımlar orada tamamlanır. Sayfa her açılışında en fazla bir kez. Sorun giderme'yi bilmeyen eski
    // uygulama sürümlerinde yalnız kesin alarm izni sorulur (izin ekranından dönünce onVisible hatırlatmaları
    // yeniden kurar).
    let setupAsked = false;

    async function askSetup() {
        if (setupAsked) return;
        if (ns.health?.isAvailable()) {
            const problems = await ns.health.problems().catch(() => null);
            if (!problems?.length || setupAsked) return;
            setupAsked = true;
            const content = document.createElement('div');
            content.className = 'tesbihat-setup-check';
            content.innerHTML = `
                <p>Telefonunuzda ${problems.length === 1 ? 'bir ayar' : `${problems.length} ayar`} bildirimlerin gelmesini engelleyebilir:</p>
                <ul>
                    ${problems.map(problem => `
                        <li class="is-${problem.level}">
                            <i class="fa-solid ${problem.level === 'error' ? 'fa-circle-xmark' : 'fa-circle-exclamation'}" role="img" aria-label="${problem.level === 'error' ? 'Sorun' : 'Uyarı'}"></i>
                            <span>${escapeHtml(problem.title)}</span>
                        </li>
                    `).join('')}
                </ul>
            `;
            openDialog({
                title: 'Bildirimler gelmeyebilir',
                content,
                confirmLabel: 'Düzelt',
                cancelLabel: 'Şimdi değil',
                onConfirm: () => {
                    ns.navigate({ view: 'health' });
                }
            });
            return;
        }
        askExact();
    }

    function askExact() {
        if (state?.alerts?.exact !== false) return;
        setupAsked = true;
        const content = document.createElement('p');
        content.className = 'tesbihat-exact-text';
        content.textContent = 'Bildirimlerin tam vaktinde gelmesi için telefonunuzda "Alarmlar ve hatırlatıcılar" iznini açın. İzin verilmezse bildirimler birkaç dakika geç gelebilir.';
        openDialog({
            title: 'Tam vaktinde gelsin',
            content,
            confirmLabel: 'İzin ver',
            cancelLabel: 'Şimdi değil',
            onConfirm: () => {
                bridge().openExactAlarmSettings();
            }
        });
    }

    async function guarded(task) {
        if (busy) return;
        busy = true;
        root?.setAttribute('aria-busy', 'true');
        try {
            await task();
        } finally {
            busy = false;
            root?.removeAttribute('aria-busy');
        }
        refreshHealth();
    }

    function healthKey(summary) {
        return summary ? `${summary.text}|${permissionItems(summary).map(item => item.granted).join(',')}` : '';
    }

    // Bir ayar değişince (ör. uyarı açılınca kesin alarm izni önem kazanır) "Sorun giderme" özeti ve İzinler
    // kartı yenilenir.
    async function refreshHealth() {
        if (!state || !ns.health?.isAvailable()) return;
        const health = await ns.health.summary().catch(() => null);
        if (!state || healthKey(health) === healthKey(state.health)) return;
        state.health = health;
        if (!busy && root && !root.closest('[hidden]')) draw();
    }

    function saveAlert(options) {
        return guarded(async () => {
            const result = await bridge().setAlert(options);
            if (!result) {
                ns.toast('Ayar kaydedilemedi. Lütfen tekrar deneyin.', 'error');
                return;
            }
            state.alerts = result;
            draw();
            if (result.reason === 'permission') ns.toast(PERMISSION_MESSAGE, 'error');
            else if (options.enabled === true) askSetup();
        });
    }

    function setStatusBar(options) {
        return guarded(async () => {
            const result = await bridge().setStatusBar(options);
            if (!result) {
                ns.toast('Ayar kaydedilemedi. Lütfen tekrar deneyin.', 'error');
                return;
            }
            state.statusBar = result;
            draw();
            if (result.reason === 'permission') ns.toast(PERMISSION_MESSAGE, 'error');
        });
    }

    function toggleDaily() {
        const notifications = local();
        if (!notifications) return Promise.resolve();
        return guarded(async () => {
            const enabling = !notifications.isEnabled();
            const result = enabling ? await notifications.enable() : await notifications.disable();
            draw();
            if (result.reason === 'permission') ns.toast(PERMISSION_MESSAGE, 'error');
            else if (result.reason === 'error') ns.toast('Bildirimler açılamadı. Lütfen tekrar deneyin.', 'error');
            else if (result.enabled) askSetup();
        });
    }

    // index null: yeni hatırlatma. Saat (input type=time, Android'in saat seçicisi) ve türler seçilir.
    function openSlot(index) {
        const notifications = local();
        if (!notifications) return;
        const slots = notifications.slots();
        const editing = index === null ? null : slots[index];
        const used = new Set(slots.filter((_slot, i) => i !== index).map(slotTime));
        const fresh = ['09:00', '12:00', '15:00', '18:00', '21:00', '06:00', '22:00'].find(time => !used.has(time)) || '09:00';
        let types = editing ? editing.types.slice() : DAILY_TYPES.map(type => type.key);
        const content = document.createElement('div');
        content.className = 'tesbihat-slot-editor';
        content.innerHTML = `
            <label class="tesbihat-slot-time">
                <span>Saat</span>
                <input type="time" value="${editing ? slotTime(editing) : fresh}" required>
            </label>
            <span class="tesbihat-slot-label" id="tesbihatSlotTypesLabel">Neler gelsin?</span>
            <div class="tesbihat-slot-types" role="group" aria-labelledby="tesbihatSlotTypesLabel">
                ${DAILY_TYPES.map(type => `<button type="button" aria-pressed="${types.includes(type.key)}" data-type="${type.key}">${type.label}</button>`).join('')}
            </div>
        `;
        content.addEventListener('click', event => {
            const button = event.target.closest('[data-type]');
            if (!button) return;
            const key = button.dataset.type;
            types = types.includes(key) ? types.filter(item => item !== key) : [...types, key];
            button.setAttribute('aria-pressed', String(types.includes(key)));
        });
        const save = (next, { ask = true } = {}) => guarded(async () => {
            const saving = notifications.setSlots(next);
            draw();
            const saved = await saving;
            if (!saved) ns.toast('Hatırlatma kaydedilemedi. Lütfen tekrar deneyin.', 'error');
            draw();
            if (saved && ask) askSetup();
        });
        openDialog({
            title: editing ? 'Hatırlatmayı düzenle' : 'Hatırlatma ekle',
            content,
            onConfirm: () => {
                const [hour, minute] = (content.querySelector('input').value || '').split(':').map(Number);
                if (!Number.isInteger(hour) || !Number.isInteger(minute)) {
                    ns.toast('Bir saat seçin.');
                    return false;
                }
                if (!types.length) {
                    ns.toast('En az bir tür seçin.');
                    return false;
                }
                const slot = { hour, minute, types };
                if (used.has(slotTime(slot))) {
                    ns.toast('Bu saatte zaten bir hatırlatma var.');
                    return false;
                }
                const next = slots.slice();
                if (editing) next[index] = slot;
                else next.push(slot);
                save(next);
                return true;
            },
            // Son hatırlatma silinmez; hepsini kapatmak için üstteki anahtar kullanılır.
            onDelete: editing && slots.length > 1 ? () => save(slots.filter((_slot, i) => i !== index), { ask: false }) : null
        });
    }

    // İzinler kartındaki düğme. Bildirim izni önce Android'in izin penceresiyle istenir; ret pencere hiç görünmeden
    // geldiyse (izin kalıcı reddedilmiş ya da Android 12 ve öncesinde bildirimler kapalı) telefonun bildirim
    // ayarları açılır. Diğerleri ilgili ayar ekranını açar; dönünce onVisible durumu yeniden okur.
    function grantPermission(target) {
        return guarded(async () => {
            const notifications = local();
            if (target === 'notifications' && notifications?.requestPermission) {
                const started = Date.now();
                const granted = await notifications.requestPermission();
                if (granted) {
                    await load();
                    draw();
                    return;
                }
                if (Date.now() - started >= PROMPT_SHOWN_MS) {
                    ns.toast(PERMISSION_MESSAGE, 'error');
                    return;
                }
            }
            const opened = await bridge().openHealthSetting(target);
            if (!opened) ns.toast(SETTING_FAILED_MESSAGE, 'error');
        });
    }

    async function pin(size) {
        const requested = await bridge().pin(size);
        if (!requested) {
            ns.toast('Telefonunuz aracı buradan eklemeyi desteklemiyor. Ana ekranda boş bir yere uzun basıp Araçlar listesinden RoTaKip\'i seçin.', 'error');
        }
    }

    function onClick(event) {
        const control = event.target.closest('[data-action]');
        if (!control || !root.contains(control) || busy) return;
        const { action, kind, theme, size } = control.dataset;
        const vakit = VAKITS.find(item => item.key === control.dataset.vakit);
        if (action === 'daily') toggleDaily();
        else if (action === 'health') ns.navigate({ view: 'health' });
        else if (action === 'permission') grantPermission(control.dataset.target);
        else if (action === 'slot-edit') openSlot(Number(control.dataset.slot));
        else if (action === 'slot-add') openSlot(null);
        else if (action === 'alert' && vakit) {
            saveAlert({ kind, vakit: vakit.key, enabled: control.getAttribute('aria-checked') !== 'true' });
        } else if (action === 'minutes' && vakit) openMinutes(vakit);
        else if (action === 'sound' && vakit) openSound(kind, vakit);
        else if (action === 'statusbar') setStatusBar({ enabled: control.getAttribute('aria-checked') !== 'true' });
        else if (action === 'statusbar-theme' && control.getAttribute('aria-checked') !== 'true') setStatusBar({ theme });
        else if (action === 'pin') pin(size);
    }

    // Kesin alarm izni ekranından ya da telefon ayarlarından dönünce durum yeniden okunur; izin yeni verildiyse
    // günlük hatırlatmalar tam saatlerine yeniden kurulur (vakit uyarılarını yerel taraf kendisi yeniden kurar).
    async function onVisible() {
        if (document.visibilityState !== 'visible' || !root || root.closest('[hidden]') || !state) return;
        const wasExact = state.alerts?.exact;
        await load();
        draw();
        if (wasExact === false && state.alerts?.exact === true) local()?.refresh();
    }

    ns.settings = {
        isAvailable,
        async render() {
            root = document.getElementById('tesbihatSettings');
            if (!root) return;
            if (!bound) {
                bound = true;
                root.addEventListener('click', onClick);
                document.addEventListener('visibilitychange', onVisible);
                window.addEventListener('rotakip:push-state', () => {
                    if (state && !busy && !root.closest('[hidden]')) draw();
                });
            }
            if (!isAvailable()) {
                state = null;
                root.innerHTML = '<p class="tesbihat-settings-empty">Bildirim ayarları RoTaKip Android uygulamasında kullanılabilir.</p>';
                return;
            }
            setupAsked = false;
            await load();
            draw();
        }
    };
})();

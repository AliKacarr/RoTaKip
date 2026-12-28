// Tesbihat › Bildirimler (/tesbihat?bildirimler): yalnız Android uygulamasında.
// Sorun giderme, bildirim çubuğu, günlük içerikler (günün hadisi / ayeti / vecizesi; shared/native-notifications.js),
// vakitten önce ve vakit girince uyarılar (dakika + ses); altta kapalı duran Ana ekran araçları paneli ve
// Kitap kısayolları satırı. Yerel taraf mobile/…/PrayerAlerts.java,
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
    const FOCUS_KEYS = ['action', 'kind', 'vakit', 'content', 'theme', 'size', 'panel', 'preview'];

    let root = null;
    let state = null;
    let busy = false;
    let bound = false;
    // Açık açılır paneller ('widgets'); sayfa her açılışta kapalı başlar.
    const openPanels = new Set();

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

    function soundLabel(key) {
        return state.alerts?.sounds?.find(sound => sound.key === key)?.label || 'Telefonun bildirim sesi';
    }

    function alertOf(kind, vakit) {
        return state.alerts?.[kind]?.find(item => item.vakit === vakit) || { enabled: false, sound: 'telefon', minutes: 30 };
    }

    function switchHtml({ checked, action, label, attrs = '' }) {
        return `<button type="button" class="tesbihat-switch" role="switch" aria-checked="${checked}" aria-label="${escapeHtml(label)}" data-action="${action}" ${attrs}><span aria-hidden="true"></span></button>`;
    }

    // Günlük içerikler (shared/native-notifications.js): Günün Hadisi, Ayeti ve Vecizesi, saatleri sabit; satırlar
    // vakit uyarıları gibidir (ad, altında açıklama, sağda anahtar).
    function dailyHtml() {
        const notifications = local();
        if (!notifications?.contents) return '';
        const rows = notifications.contents().map(item => `
            <div class="tesbihat-settings-row tesbihat-alert-row${item.enabled ? ' is-on' : ''}">
                <span class="tesbihat-settings-name">${escapeHtml(item.title)}</span>
                <span class="tesbihat-alert-sound">${escapeHtml(item.description)}</span>
                ${switchHtml({ checked: item.enabled, action: 'daily', label: item.title, attrs: `data-content="${item.key}"` })}
            </div>
        `).join('');
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsDailyTitle">
                <h5 id="tesbihatSettingsDailyTitle">Günlük içerikler</h5>
                <div class="tesbihat-settings-card">${rows}</div>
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
    // Tefekkür araçları (4×2), Zikirmatik (2×2 ve 1×1) ve Alışkanlıklarım ayrı bölümlerdedir. Alanları
    // (mini, tefekkur, zikirmatik, zikirmatikMini, habit, shortcut) status() döndürmeyen eski derlemelerde ilgili düğme çizilmez.
    function widgetHtml() {
        const pin = state.pin;
        if (!pin.canPin) {
            return '<p class="tesbihat-settings-sub">Ana ekranda boş bir yere uzun basın, Araçlar listesinden RoTaKip\'i seçin.</p>';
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
            ${'zikirmatik' in pin ? zikirmatikWidgetHtml('zikirmatikMini' in pin) : ''}
            ${'habit' in pin ? habitWidgetHtml() : ''}
        `;
    }

    // Açılır panel: başlık satırı içeriği açıp kapatır.
    function panelHtml({ key, icon, title, description, content }) {
        const open = openPanels.has(key);
        const id = `tesbihatSettingsPanel-${key}`;
        return `
            <section class="tesbihat-settings-card tesbihat-settings-panel${open ? ' is-open' : ''}">
                <h5>
                    <button type="button" class="tesbihat-settings-row tesbihat-settings-panel-toggle" data-action="panel" data-panel="${key}" aria-expanded="${open}" aria-controls="${id}">
                        <i class="fa-solid ${icon}" aria-hidden="true"></i>
                        <span class="tesbihat-settings-text">
                            <span class="tesbihat-settings-name">${title}</span>
                            <span class="tesbihat-settings-sub">${description}</span>
                        </span>
                        <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </button>
                </h5>
                <div id="${id}" class="tesbihat-settings-panel-body" ${open ? '' : 'hidden'}>${content}</div>
            </section>
        `;
    }

    function toolPanelsHtml() {
        const pin = state.pin;
        if (!pin) return '';
        const widgets = panelHtml({
            key: 'widgets',
            icon: 'fa-table-cells-large',
            title: 'Ana ekran araçları',
            description: 'Namaz vakti, Tefekkür, Zikirmatik…',
            content: widgetHtml()
        });
        return pin.canPin && 'shortcut' in pin ? widgets + shortcutHtml() : widgets;
    }

    function togglePanel(control) {
        const { panel } = control.dataset;
        const open = !openPanels.has(panel);
        if (open) openPanels.add(panel);
        else openPanels.delete(panel);
        const section = control.closest('.tesbihat-settings-panel');
        section.classList.toggle('is-open', open);
        section.querySelector('.tesbihat-settings-panel-body').hidden = !open;
        control.setAttribute('aria-expanded', String(open));
        // Sayfanın sonunda açılan panelin içeriği ekranın altında kalmasın.
        if (open) section.scrollIntoView({ block: 'nearest', behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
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

    // Aynı aracın iki ilk yerleşimi: 2×2 ve 1×1 (yalnız halka). İkisi de ana ekranda yeniden boyutlandırılabilir. 1×1
    // aracı bilmeyen derlemelerde yeri boş hücre kalır.
    function zikirmatikWidgetHtml(hasMini) {
        const slot = '<span class="tesbihat-widget-slot" aria-hidden="true"></span>';
        const mini = `
                        <button type="button" class="tesbihat-widget-tile is-mini is-zikir" data-action="pin" data-size="zikirmatik-mini" aria-label="Zikirmatik aracı (1×1) ekle">
                            <span class="tesbihat-widget-zikir-ring" aria-hidden="true">
                                <span>11 <small>/ 33</small></span>
                            </span>
                        </button>
        `;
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
                        ${hasMini ? mini : slot}
                        ${slot}${slot}${slot}
                    </div>
                </div>
            </section>
        `;
    }

    // "Alışkanlıklarım" aracı (HabitWidgetRenderer.java): okuma grubunun bugünkü alışkanlıkları ana ekrandan
    // işaretlenir. Buradan eklenince grup aracın ayar ekranında seçilir (grup sayfasındaki Seçenekler › Ana ekrana
    // ekle grubu baştan seçer). Önizleme, telefonun araç seçicisindekiyle aynıdır (layout/widget_habit_preview.xml).
    function habitWidgetHtml() {
        return `
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsHabitWidgetTitle">
                <h5 id="tesbihatSettingsHabitWidgetTitle">Alışkanlık takip aracı</h5>
                <div class="tesbihat-settings-card tesbihat-widget-card">
                    <div class="tesbihat-widget-board is-quotes">
                        <button type="button" class="tesbihat-widget-tile is-habit" data-action="pin" data-size="aliskanlik" aria-label="Alışkanlıklarım aracı (4×2) ekle">
                            <span class="tesbihat-widget-habit-line is-head" aria-hidden="true">
                                <span class="tesbihat-widget-habit-name">Okuma grubum</span>
                                <span class="tesbihat-widget-habit-value">Bugün</span>
                            </span>
                            <span class="tesbihat-widget-habit-line" aria-hidden="true">
                                <span class="tesbihat-widget-habit-name">Kitap okuma</span>
                                <span class="tesbihat-widget-habit-value is-done">10 sayfa</span>
                            </span>
                            <span class="tesbihat-widget-habit-chips" aria-hidden="true">
                                <span class="tesbihat-widget-habit-chip">5</span>
                                <span class="tesbihat-widget-habit-chip is-on">10</span>
                                <span class="tesbihat-widget-habit-chip">20</span>
                                <span class="tesbihat-widget-habit-chip">Okumadım</span>
                            </span>
                            <span class="tesbihat-widget-habit-line" aria-hidden="true">
                                <span class="tesbihat-widget-habit-name">Kur'an-ı Kerim</span>
                                <span class="tesbihat-widget-habit-value">sayfa</span>
                            </span>
                            <span class="tesbihat-widget-habit-chips" aria-hidden="true">
                                <span class="tesbihat-widget-habit-chip">1</span>
                                <span class="tesbihat-widget-habit-chip">2</span>
                                <span class="tesbihat-widget-habit-chip">5</span>
                                <span class="tesbihat-widget-habit-chip">Okudum</span>
                                <span class="tesbihat-widget-habit-chip">+</span>
                            </span>
                            <span class="tesbihat-widget-plus" aria-hidden="true"><i class="fa-solid fa-plus"></i></span>
                        </button>
                    </div>
                </div>
            </section>
        `;
    }

    // Kısayol (TesbihatShortcut.java, BookShortcut.java): uygulama simgesi gibi durur, klasöre konabilir. Satır, kitap
    // listesini açar; listede dokunulan kitap doğrudan eklenir (tesbihat-shortcut.js). Kitap kısayolunu bilmeyen eski
    // derlemelerde (1.6.1 öncesi; status() bookShortcut döndürmez) satır Tesbihat kısayolunu ekler.
    function shortcutHtml() {
        const row = state.pin.bookShortcut
            ? {
                attrs: 'data-action="shortcut-pick" aria-haspopup="dialog"',
                title: 'Kitap kısayolları',
                description: 'Seçtiğiniz kitabı ana ekrana ekleyin',
                end: '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>'
            }
            : {
                attrs: 'data-action="pin" data-size="tesbihat"',
                title: 'Tesbihat kısayolu',
                description: 'Vaktin tesbihatını ana ekrandan açın',
                end: '<span class="tesbihat-shortcut-add">Ekle</span>'
            };
        return `
            <section class="tesbihat-settings-card">
                <button type="button" class="tesbihat-settings-row tesbihat-settings-panel-toggle" ${row.attrs}>
                    <i class="fa-solid fa-book-bookmark" aria-hidden="true"></i>
                    <span class="tesbihat-settings-text">
                        <span class="tesbihat-settings-name">${row.title}</span>
                        <span class="tesbihat-settings-sub">${row.description}</span>
                    </span>
                    ${row.end}
                </button>
            </section>
        `;
    }

    function pickShortcut() {
        ns.shortcut.openPicker({
            async onSelect(book) {
                if (!book) {
                    pin('tesbihat');
                    return;
                }
                let requested = false;
                try {
                    requested = await bridge().pin('kitap', await ns.shortcut.prepare(book));
                } catch (error) {
                    console.warn('Kısayol ikonu çizilemedi:', error);
                }
                if (requested) offerDownload(book);
                else ns.toast('Kısayol eklenemedi. Lütfen tekrar deneyin.', 'error');
            }
        });
    }

    // Eklenen kitap telefonda değilse internetsiz de açılsın diye indirilmesi sorulur; onaylanmadan bir şey inmez.
    async function offerDownload(book) {
        const downloads = window.RoTaKipBookDownloads;
        if (!downloads.isSupported()) return;
        const article = book.kind === 'makale';
        const target = article ? 'makaleler' : book.slug;
        try {
            await downloads.refresh();
        } catch (error) {
            console.warn('İndirilen kitaplar okunamadı:', error);
            return;
        }
        if (downloads.has(target) || downloads.isQueued(target) || downloads.active()?.target === target) return;
        const accepted = await ns.confirmDialog({
            title: `${book.title} internetsiz de açılsın mı?`,
            message: article ? 'Makalelerin tamamı telefonunuza iner.' : 'Kitap telefonunuza iner, internet yokken de kısayoldan açılır.',
            confirmLabel: downloads.withSize('İndir', target),
            positive: true,
            cancelLabel: 'Şimdi değil'
        });
        if (accepted) downloads.start(target, article ? 'Makaleler' : book.title);
    }

    function draw() {
        if (!root) return;
        // Yeniden çizimde klavye odağı aynı denetime geri verilir.
        const focused = document.activeElement?.closest?.('[data-action]');
        const focusKey = focused && root.contains(focused)
            ? FOCUS_KEYS.map(key => focused.dataset[key] || '').join('|')
            : null;
        root.innerHTML = `
            ${healthHtml()}
            ${statusBarHtml()}
            ${dailyHtml()}
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsBeforeTitle">
                <h5 id="tesbihatSettingsBeforeTitle">Vakitten önce uyar</h5>
                <div class="tesbihat-settings-card">${alertRowsHtml('once')}</div>
            </section>
            <section class="tesbihat-settings-group" aria-labelledby="tesbihatSettingsAtTitle">
                <h5 id="tesbihatSettingsAtTitle">Vakit girince uyar</h5>
                <div class="tesbihat-settings-card">${alertRowsHtml('vakit')}</div>
            </section>
            ${toolPanelsHtml()}
        `;
        if (!focusKey) return;
        const target = Array.from(root.querySelectorAll('[data-action]')).find(element => (
            FOCUS_KEYS.map(key => element.dataset[key] || '').join('|') === focusKey
        ));
        target?.focus({ preventScroll: true });
    }

    // Küçük seçim pencereleri (dakika, ses): Esc ve Android geri tuşuyla (native-app.js) kapanır.
    // onConfirm false dönerse pencere açık kalır (ör. eksik seçim).
    function openDialog({ title, content, onConfirm, onClose = null, confirmLabel = 'Tamam', cancelLabel = 'Vazgeç' }) {
        const backdrop = document.createElement('div');
        backdrop.className = 'tesbihat-dialog-backdrop';
        backdrop.innerHTML = `
            <div class="tesbihat-dialog tesbihat-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="tesbihatSettingsDialogTitle">
                <h2 id="tesbihatSettingsDialogTitle">${escapeHtml(title)}</h2>
                <div class="tesbihat-settings-dialog-body"></div>
                <div class="tesbihat-dialog-actions">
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
                // Bu alanı göndermeyen eski Android sürümleri, özel ses silindiğinde Ding dong'a dönüyor.
                const fallback = soundLabel(state.alerts?.removedSoundFallback || 'ding_dong');
                if (!window.confirm(`"${label}" sesi silinsin mi? Bu sesi kullanan uyarılarda "${fallback}" seçilir.`)) return;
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

    // Kullanıcı bir bildirim kurduğunda (günlük içeriklerden birini açma, vakit uyarısını
    // açma) bildirimlerin gelmesini engelleyebilecek ayarlar varsa tek pencerede sayılır (Sorun giderme'nin sorun ve
    // uyarı maddeleri: pil kısıtlaması, kesin alarm, kapalı kanal, sessiz mod…); "Düzelt" Sorun giderme sayfasını
    // açar, adımlar orada tamamlanır. Sayfa her açılışında en fazla bir kez. Sorun giderme'yi bilmeyen eski
    // uygulama sürümlerinde yalnız kesin alarm izni sorulur (izin ekranından dönünce onVisible günlük içerikleri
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

    // Uyarı açılınca kesin alarm izni gibi kontrollerin önemi değişebilir.
    async function refreshHealth() {
        if (!state || !ns.health?.isAvailable()) return;
        const health = await ns.health.summary().catch(() => null);
        if (!state || health?.text === state.health?.text) return;
        state.health = health;
        if (!busy && root && !root.closest('[hidden]')) draw();
    }

    // Anahtara basılınca daire hemen kayar; kurulum, izin ve kayıt işleri animasyon bittikten sonra başlar.
    // İşlem başarısız olursa draw() anahtarı gerçek durumuna geri getirir.
    const SWITCH_ANIMATION_MS = 220;

    function flipSwitch(control) {
        const next = control.getAttribute('aria-checked') !== 'true';
        control.setAttribute('aria-checked', String(next));
        control.closest('.tesbihat-alert-row')?.classList.toggle('is-on', next);
        return next;
    }

    function switchSettled() {
        return new Promise(resolve => setTimeout(resolve, SWITCH_ANIMATION_MS));
    }

    function saveAlert(options) {
        return guarded(async () => {
            if (options.enabled !== undefined) await switchSettled();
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
            if (options.enabled !== undefined) await switchSettled();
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

    function toggleDaily(key, enabled) {
        const notifications = local();
        if (!notifications) return Promise.resolve();
        return guarded(async () => {
            await switchSettled();
            const result = await notifications.setContent(key, enabled);
            draw();
            if (result.reason === 'permission') ns.toast(PERMISSION_MESSAGE, 'error');
            else if (result.reason === 'error') ns.toast('Bildirimler açılamadı. Lütfen tekrar deneyin.', 'error');
            else if (enabled && result.enabled) askSetup();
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
        if (action === 'daily') toggleDaily(control.dataset.content, flipSwitch(control));
        else if (action === 'panel') togglePanel(control);
        else if (action === 'health') ns.navigate({ view: 'health' });
        else if (action === 'alert' && vakit) {
            saveAlert({ kind, vakit: vakit.key, enabled: flipSwitch(control) });
        } else if (action === 'minutes' && vakit) openMinutes(vakit);
        else if (action === 'sound' && vakit) openSound(kind, vakit);
        else if (action === 'statusbar') setStatusBar({ enabled: flipSwitch(control) });
        else if (action === 'statusbar-theme' && control.getAttribute('aria-checked') !== 'true') setStatusBar({ theme });
        else if (action === 'shortcut-pick') pickShortcut();
        else if (action === 'pin') pin(size);
    }

    // Kesin alarm izni ekranından ya da telefon ayarlarından dönünce durum yeniden okunur; izin yeni verildiyse
    // günlük içerikler tam saatlerine yeniden kurulur (vakit uyarılarını yerel taraf kendisi yeniden kurar).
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
            openPanels.clear();
            await load();
            draw();
        }
    };
})();

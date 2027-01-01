// Tesbihat › Ana ekran araçları (yalnız Android uygulamasında): Günün Ayeti kartının altında kapalı duran panel.
// Düğmeler telefonun "Ana ekrana ekle" penceresini açar. Yerel taraf mobile/…/PrayerWidget*.java; köprü native-app.js
// window.RoTaKipPrayerWidget. Kitapların kısayolları Kitaplık'tadır (features/articles/book-shortcut-picker.js).
(function () {
    const ns = window.RoTaKipTesbihat;
    let root = null;

    function bridge() {
        return window.RoTaKipPrayerWidget || null;
    }

    // Ana ekran araçları (yalnız uygulamada). Namaz vakti araçlarının düğmeleri, ana ekran ızgarası gibi bir zemin
    // üstünde eklenecek aracın gerçek şeklinde durur (Kare 2×2, Mini kare 1×1, Şerit 4×1; boş hücreler kesik çizgili).
    // Tefekkür araçları (4×2), Zikirmatik (2×2 ve 1×1) ve Alışkanlıklarım ayrı bölümlerdedir. Alanları
    // (mini, tefekkur, zikirmatik, zikirmatikMini, habit, shortcut) status() döndürmeyen eski derlemelerde ilgili düğme çizilmez.
    function widgetsHtml(pin) {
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
            ${'shortcut' in pin && !pin.bookShortcut ? shortcutHtml() : ''}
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

    // Tesbihat kısayolu (TesbihatShortcut.java): yalnız kitap kısayolunu bilmeyen eski derlemelerde (1.6.1 öncesi;
    // status() bookShortcut döndürmez). Yenilerinde Tesbihat, Kitaplık'taki Kitap kısayolları listesindedir.
    function shortcutHtml() {
        return `
            <section class="tesbihat-settings-card">
                <button type="button" class="tesbihat-settings-row tesbihat-widgets-toggle" data-action="pin" data-size="tesbihat">
                    <i class="fa-solid fa-book-bookmark" aria-hidden="true"></i>
                    <span class="tesbihat-settings-text">
                        <span class="tesbihat-settings-name">Tesbihat kısayolu</span>
                        <span class="tesbihat-settings-sub">Vaktin tesbihatını ana ekrandan açın</span>
                    </span>
                    <span class="tesbihat-shortcut-add">Ekle</span>
                </button>
            </section>
        `;
    }

    function panelHtml(pin) {
        return `
            <div class="tesbihat-settings-card tesbihat-widgets-panel">
                <h5>
                    <button type="button" class="tesbihat-settings-row tesbihat-widgets-toggle" data-action="panel" aria-expanded="false" aria-controls="tesbihatWidgetsBody">
                        <i class="fa-solid fa-table-cells-large" aria-hidden="true"></i>
                        <span class="tesbihat-settings-text">
                            <span class="tesbihat-settings-name">Ana ekran araçları</span>
                            <span class="tesbihat-settings-sub">Namaz vakti, Tefekkür, Zikirmatik…</span>
                        </span>
                        <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </button>
                </h5>
                <div id="tesbihatWidgetsBody" class="tesbihat-widgets-body" hidden>${widgetsHtml(pin)}</div>
            </div>
        `;
    }

    function togglePanel(control) {
        const open = control.getAttribute('aria-expanded') !== 'true';
        const panel = control.closest('.tesbihat-widgets-panel');
        panel.classList.toggle('is-open', open);
        panel.querySelector('.tesbihat-widgets-body').hidden = !open;
        control.setAttribute('aria-expanded', String(open));
        // Sayfanın sonunda açılan panelin içeriği ekranın altında kalmasın.
        if (open) panel.scrollIntoView({ block: 'nearest', behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    async function pin(size) {
        const requested = await bridge().pin(size);
        if (!requested) {
            ns.toast('Telefonunuz aracı buradan eklemeyi desteklemiyor. Ana ekranda boş bir yere uzun basıp Araçlar listesinden RoTaKip\'i seçin.', 'error');
        }
    }

    function onClick(event) {
        const control = event.target.closest('[data-action]');
        if (!control) return;
        if (control.dataset.action === 'panel') togglePanel(control);
        else if (control.dataset.action === 'pin') pin(control.dataset.size);
    }

    ns.widgets = {
        init() {
            root = document.getElementById('tesbihatWidgets');
            root?.addEventListener('click', onClick);
        },
        // Web sitesinde ve köprüsü durum döndürmeyen eski derlemelerde bölüm gizli kalır. Bir kez çizilir; okunamazsa
        // ana görünümün sonraki açılışında yeniden denenir.
        async render() {
            if (!root?.hidden) return;
            const pin = await bridge()?.status();
            if (!pin || !root.hidden) return;
            root.innerHTML = panelHtml(pin);
            root.hidden = false;
        }
    };
})();

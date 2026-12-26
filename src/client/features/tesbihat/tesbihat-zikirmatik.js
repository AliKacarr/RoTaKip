// Tesbihat › Araçlar › Zikirmatik (`/tesbihat?arac=zikirmatik`; Android Zikirmatik aracı da bu adresi açar).
// Kayıt anahtarları (`rotakip:tefekkur-zikirmatik…`) eski adlarıyla kalır: kullanıcıların sayaçları korunur.
(function () {
    const ns = window.RoTaKipTesbihat;
    const STATE_STORAGE_KEY = 'rotakip:tefekkur-zikirmatik';
    const VIBRATION_STORAGE_KEY = 'rotakip:tefekkur-vibration';
    // Ana ekrana ekleme önerisi kapatıldıysa '1'; öneri bu cihazda bir daha gösterilmez.
    const WIDGET_OFFER_DISMISSED_KEY = 'rotakip:zikirmatik-widget-offer-dismissed';
    const TARGETS = Object.freeze([33, 99, 100, 500, 1000, 0]);
    const CUSTOM_TEXT_MAX = 60;
    // Serbest modda kullanıcı bir yazı girmediyse gösterilen hazır yazı.
    const DEFAULT_CUSTOM_TEXT = 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ';

    // Henüz sunucuda zikir verisi yok; sık okunan zikirler hazır seçenek olarak sunulur.
    const PRESETS = Object.freeze([
        { key: 'serbest', label: 'Serbest', arabic: '', target: 33 },
        { key: 'subhanallah', label: 'Sübhânallah', arabic: 'سُبْحَانَ اللّٰهِ', target: 33 },
        { key: 'elhamdulillah', label: 'Elhamdülillah', arabic: 'اَلْحَمْدُ لِلّٰهِ', target: 33 },
        { key: 'allahuekber', label: 'Allâhü Ekber', arabic: 'اَللّٰهُ اَكْبَرُ', target: 33 },
        { key: 'tevhid', label: 'Lâ ilâhe illallah', arabic: 'لَا اِلٰهَ اِلَّا اللّٰهُ', target: 100 },
        { key: 'yabaki', label: 'Yâ Bâkî, Entel Bâkî', arabic: 'يَا بَاقِي اَنْتَ الْبَاقِي', target: 100 },
        { key: 'istigfar', label: 'Estağfirullah', arabic: 'اَسْتَغْفِرُ اللّٰهَ', target: 100 }
    ]);
    // Günün zikri (grup sayfasındaki düğme, `&zikir=gunun`): hazır zikirlerden biri; her gün sıradakine geçer, herkeste aynıdır.
    const DAILY_PRESETS = Object.freeze(PRESETS.filter(preset => preset.key !== 'serbest'));
    const DAY_MS = 24 * 60 * 60 * 1000;

    const state = {
        elements: null,
        vibrationEnabled: true,
        preset: 'serbest',
        target: 33,
        count: 0,
        laps: 0,
        total: 0,
        // Serbest modda Arapça yazının yerine gösterilen, kullanıcının düzenlediği metin.
        customText: '',
        editing: false,
        // Her zikrin hedef, sayaç, tur ve toplamı ayrı tutulur: { [presetKey]: { target, count, laps, total } }
        counters: {},
        // Ana ekran aracıyla ortak kayıt (uygulamada): her kayıtta artar; okuma sürerken ekranda değişiklik yapıldıysa
        // okunan kayıt uygulanmaz. Okuma sürerken gelen dokunuşlar bekletilir, okunan kaydın üstüne sayılır.
        revision: 0,
        syncing: false,
        queuedTaps: 0,
        // Günün zikriyle açılırken ortak kayıt okunuyorsa seçim, okunan kaydın üstüne yapılır.
        pendingPreset: ''
    };

    // Uygulamada sayaç ana ekrandaki Zikirmatik aracıyla ortaktır (native-app.js RoTaKipZikirmatikWidget). Asıl kayıt
    // uygulamadadır: burada her değişiklik oraya da yazılır; görünüm açılınca ve uygulamaya dönülünce (araçta
    // sayılmış olabilir) oradan okunur. Tarayıcıda ve bu köprüyü bilmeyen eski uygulamalarda yalnız localStorage.
    function widgetBridge() {
        return window.RoTaKipZikirmatikWidget || null;
    }

    function queryElements() {
        const view = document.querySelector('.tesbihat-tool-view[data-view="zikirmatik"]');
        return {
            view,
            subtitle: document.getElementById('tesbihatZikirSubtitle'),
            presets: view.querySelector('.tesbihat-zikir-presets'),
            arabic: document.getElementById('tesbihatZikirArabic'),
            edit: document.getElementById('tesbihatZikirEdit'),
            input: document.getElementById('tesbihatZikirInput'),
            card: view.querySelector('.tesbihat-zikir-card'),
            tap: document.getElementById('tesbihatZikirTap'),
            progress: view.querySelector('.tesbihat-zikir-ring-progress'),
            count: document.getElementById('tesbihatZikirCount'),
            target: document.getElementById('tesbihatZikirTarget'),
            laps: document.getElementById('tesbihatZikirLaps'),
            total: document.getElementById('tesbihatZikirTotal'),
            targets: Array.from(view.querySelectorAll('.tesbihat-zikir-targets [data-target]')),
            reset: document.getElementById('tesbihatZikirReset'),
            clear: document.getElementById('tesbihatZikirClear'),
            vibration: document.getElementById('tesbihatZikirVibration'),
            widget: document.getElementById('tesbihatZikirWidget'),
            widgetAdd: document.getElementById('tesbihatZikirWidgetAdd'),
            widgetDismiss: document.getElementById('tesbihatZikirWidgetDismiss')
        };
    }

    function findPreset(key) {
        return PRESETS.find(preset => preset.key === key) || PRESETS[0];
    }

    function dailyPresetKey(dateKey = ns.istanbulNow().dateKey) {
        return DAILY_PRESETS[Math.floor(Date.parse(dateKey) / DAY_MS) % DAILY_PRESETS.length].key;
    }

    function toCount(value) {
        const number = Number(value);
        return Number.isInteger(number) && number >= 0 ? number : 0;
    }

    function normalizeCustomText(value) {
        return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, CUSTOM_TEXT_MAX) : '';
    }

    function normalizeCounter(raw, preset) {
        if (!raw || typeof raw !== 'object') return null;
        const target = TARGETS.includes(raw.target) ? raw.target : preset.target;
        let count = toCount(raw.count);
        if (target > 0 && count >= target) count = 0;
        return { target, count, laps: toCount(raw.laps), total: toCount(raw.total) };
    }

    // Seçili zikrin kayıtlı değerlerini ekrandaki sayaca yükler; kayıt yoksa zikrin varsayılanıyla başlar.
    function applyCounter(key) {
        const preset = findPreset(key);
        const counter = state.counters[preset.key] || { target: preset.target, count: 0, laps: 0, total: 0 };
        state.target = counter.target;
        state.count = counter.count;
        state.laps = counter.laps;
        state.total = counter.total;
    }

    function captureCounter() {
        state.counters[state.preset] = { target: state.target, count: state.count, laps: state.laps, total: state.total };
    }

    // Kayıt (localStorage ya da uygulamanın ortak kaydı) ekrana yüklenir. Kurallar ana ekran aracında da aynıdır
    // (ZikirmatikWidgetData.java); zikirler ya da hedefler değişirse orası da güncellenmelidir.
    function applyStored(stored) {
        if (!stored || typeof stored !== 'object') return false;
        state.preset = findPreset(stored.preset).key;
        state.customText = normalizeCustomText(stored.customText);
        state.counters = {};
        if (stored.counters && typeof stored.counters === 'object') {
            PRESETS.forEach(preset => {
                const counter = normalizeCounter(stored.counters[preset.key], preset);
                if (counter) state.counters[preset.key] = counter;
            });
        } else {
            // Eski kayıt biçimi: tek sayaç vardı, seçili zikre aktarılır.
            const counter = normalizeCounter(stored, findPreset(state.preset));
            if (counter) state.counters[state.preset] = counter;
        }
        applyCounter(state.preset);
        return true;
    }

    function loadState() {
        try {
            applyStored(JSON.parse(ns.readStorage(STATE_STORAGE_KEY) || 'null'));
        } catch (_error) {
            // Bozuk kayıt yok sayılır; sayaç sıfırdan başlar.
        }
    }

    function serializeState() {
        captureCounter();
        return JSON.stringify({ preset: state.preset, counters: state.counters, customText: state.customText });
    }

    function saveState() {
        const serialized = serializeState();
        state.revision += 1;
        ns.writeStorage(STATE_STORAGE_KEY, serialized);
        widgetBridge()?.save(serialized, state.vibrationEnabled);
    }

    // Araç, bu sürümde uygulamadaki Zikirmatik hiç açılmadan kullanıldıysa iki kayıt toplanır: ne bu cihazdaki eski
    // sayım ne araçta sayılanlar kaybolur. Zikir seçimi araçtaki kalır, serbest zikir yazısı buradaki.
    function mergeStored(remote) {
        if (!remote || typeof remote !== 'object' || !remote.counters || typeof remote.counters !== 'object') return false;
        captureCounter();
        PRESETS.forEach(preset => {
            const theirs = normalizeCounter(remote.counters[preset.key], preset);
            if (!theirs) return;
            const ours = state.counters[preset.key];
            if (!ours) {
                state.counters[preset.key] = theirs;
                return;
            }
            const merged = {
                target: ours.target,
                count: ours.count + theirs.count,
                laps: ours.laps + theirs.laps,
                total: ours.total + theirs.total
            };
            if (merged.target > 0 && merged.count >= merged.target) {
                merged.laps += Math.floor(merged.count / merged.target);
                merged.count %= merged.target;
            }
            state.counters[preset.key] = merged;
        });
        state.preset = findPreset(remote.preset).key;
        applyCounter(state.preset);
        return true;
    }

    // Uygulamanın ortak kaydını okur (araçta sayılmış olabilir). Uygulamada henüz kayıt yoksa (aracı bilen sürüme ilk
    // geçiş) bu cihazdaki sayaç oraya taşınır; kayıt yalnız araçta oluşmuşsa ikisi toplanır.
    async function syncWithWidget() {
        const bridge = widgetBridge();
        if (!bridge || state.syncing) return;
        state.syncing = true;
        const revision = state.revision;
        let data = null;
        try {
            data = await bridge.read();
        } finally {
            state.syncing = false;
        }
        if (data && revision === state.revision && !state.editing) {
            if (typeof data.state === 'string') {
                try {
                    const remote = JSON.parse(data.state);
                    if (data.fromApp === false) {
                        if (mergeStored(remote)) saveState();
                    } else if (applyStored(remote)) {
                        ns.writeStorage(STATE_STORAGE_KEY, data.state);
                    }
                } catch (_error) {
                    // Bozuk kayıt uygulanmaz; bir sonraki sayımda bu cihazdaki kayıt yazılır.
                }
            } else {
                bridge.save(serializeState(), state.vibrationEnabled);
            }
        }
        if (state.pendingPreset) selectPreset(state.pendingPreset);
        const queued = state.queuedTaps;
        state.queuedTaps = 0;
        if (state.elements) render();
        for (let tap = 0; tap < queued; tap += 1) increment();
    }

    function isWidgetOfferDismissed() {
        return ns.readStorage(WIDGET_OFFER_DISMISSED_KEY) === '1';
    }

    // Ana ekrana ekleme önerisi yalnız uygulamada, başlatıcı destekliyorsa, henüz bir Zikirmatik aracı yoksa ve kişi
    // öneriyi kapatmadıysa görünür.
    async function refreshWidgetOffer() {
        const bridge = widgetBridge();
        const panel = state.elements?.widget;
        if (!panel) return;
        const canOffer = Boolean(bridge) && !isWidgetOfferDismissed() && await bridge.canOffer();
        // Yanıt beklenirken kapatılmış olabilir.
        panel.hidden = !canOffer || isWidgetOfferDismissed();
    }

    function dismissWidgetOffer() {
        ns.writeStorage(WIDGET_OFFER_DISMISSED_KEY, '1');
        state.elements.widget.hidden = true;
        ns.toast('Dilediğinizde Tesbihat › Ayarlar bölümünden ekleyebilirsiniz.');
    }

    async function pinWidget() {
        const requested = await widgetBridge()?.pin();
        if (!requested) {
            ns.toast('Telefonunuz aracı buradan eklemeyi desteklemiyor. Ana ekranda boş bir yere uzun basıp Araçlar listesinden RoTaKip\'i seçin.', 'error');
        }
    }

    function vibrate(pattern) {
        if (state.vibrationEnabled && ns.canVibrate()) navigator.vibrate(pattern);
    }

    function renderPresets() {
        const { presets } = state.elements;
        presets.replaceChildren(...PRESETS.map(preset => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.preset = preset.key;
            button.textContent = preset.label;
            return button;
        }));
    }

    function render() {
        const elements = state.elements;
        const preset = findPreset(state.preset);
        elements.subtitle.textContent = preset.key === 'serbest'
            ? 'Serbest zikir'
            : `${preset.key === dailyPresetKey() ? 'Günün zikri: ' : ''}${preset.label}`;
        const isFree = preset.key === 'serbest';
        const text = isFree ? (state.customText || DEFAULT_CUSTOM_TEXT) : preset.arabic;
        const isArabicText = !isFree || /[\u0600-\u06FF]/.test(text);
        elements.arabic.textContent = text;
        elements.arabic.hidden = !text || state.editing;
        elements.arabic.lang = isArabicText ? 'ar' : 'tr';
        elements.arabic.dir = isArabicText ? 'rtl' : 'ltr';
        elements.arabic.classList.toggle('is-latin', !isArabicText);
        elements.edit.hidden = !isFree;
        elements.input.hidden = !(isFree && state.editing);
        elements.edit.classList.toggle('is-editing', state.editing);
        elements.edit.setAttribute('aria-label', state.editing ? 'Zikir yazısını kaydet' : 'Zikir yazısını düzenle');
        elements.edit.title = state.editing ? 'Kaydet' : 'Zikir yazısını düzenle';
        elements.edit.firstElementChild.className = state.editing ? 'fa-solid fa-check' : 'fa-solid fa-pen';
        elements.presets.querySelectorAll('[data-preset]').forEach(button => {
            const active = button.dataset.preset === state.preset;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });
        elements.targets.forEach(button => {
            const active = Number(button.dataset.target) === state.target;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });

        const hasTarget = state.target > 0;
        const ratio = hasTarget ? state.count / state.target : (state.count % 100) / 100;
        elements.progress.setAttribute('stroke-dasharray', `${Math.max(ratio * 100, state.count > 0 ? 0.5 : 0)} 100`);
        elements.count.textContent = String(state.count);
        elements.target.textContent = hasTarget ? `/ ${state.target}` : '';
        elements.laps.textContent = String(state.laps);
        elements.total.textContent = String(state.total);
        elements.tap.setAttribute('aria-label', hasTarget
            ? `Sayaç: ${state.count} / ${state.target}, ${state.laps} tur. Saymak için dokunun.`
            : `Sayaç: ${state.count}. Saymak için dokunun.`);

        elements.vibration.hidden = !ns.canVibrate();
        elements.vibration.setAttribute('aria-pressed', String(state.vibrationEnabled));
        elements.vibration.classList.toggle('is-off', !state.vibrationEnabled);
        elements.vibration.title = state.vibrationEnabled ? 'Titreşim açık' : 'Titreşim kapalı';
    }

    // Alt menü ekranın altındaki çubuk olduğunda (telefon/tablet) kart, menünün hemen üstüne kadar uzar:
    // kartın her yeri saydığı için boşta kalan alan da dokunulabilir olur. İçerik kısa ekranda kartı
    // kendi yüksekliğinden küçültmez (min-height). Gövdenin alt boşluğu (menü kadar) zaten hesaba katıldığı
    // için sayfa gereksiz yere kaymaz.
    const FIT_GAP = 12;

    function fitCard() {
        const { card } = state.elements;
        if (!card) return;
        card.style.minHeight = '';
        if (!card.offsetParent) return;
        const nav = document.getElementById('appNavigation');
        const navTop = nav ? nav.getBoundingClientRect().top : 0;
        if (!nav || navTop <= window.innerHeight / 2) return;
        let top = 0;
        let below = parseFloat(window.getComputedStyle(card).marginBottom) || 0;
        for (let element = card; element; element = element.offsetParent) top += element.offsetTop;
        // Kartın altında kalan ara kutuların boşlukları (gövde hariç; onun boşluğu menü yüksekliğidir).
        for (let element = card.parentElement; element && element !== document.body; element = element.parentElement) {
            const style = window.getComputedStyle(element);
            below += (parseFloat(style.marginBottom) || 0) + (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0);
        }
        // Alt menü ekrana sabit; kart sayfa en üstteyken menünün hemen üstünde bitmeli.
        const height = navTop - top - below - FIT_GAP;
        if (height > 0) card.style.minHeight = `${Math.round(height)}px`;
    }

    function pulse(className) {
        const { tap } = state.elements;
        tap.classList.remove('is-pulsing', 'is-lap');
        void tap.offsetWidth;
        tap.classList.add(className);
    }

    function increment() {
        if (state.syncing) {
            state.queuedTaps += 1;
            return;
        }
        state.count += 1;
        state.total += 1;
        if (state.target > 0 && state.count >= state.target) {
            state.count = 0;
            state.laps += 1;
            vibrate([60, 80, 60]);
            pulse('is-lap');
            ns.toast(`${state.laps}. tur tamamlandı`);
        } else {
            vibrate(12);
            pulse('is-pulsing');
        }
        saveState();
        render();
    }

    // Yalnızca seçili zikrin o anki turdaki sayacını sıfırlar; tur ve toplam korunur.
    function reset() {
        if (state.count === 0) {
            ns.toast('Sayaç zaten sıfır');
            return;
        }
        state.count = 0;
        vibrate(8);
        saveState();
        render();
    }

    // Yalnızca seçili zikrin sayaç, tur ve toplamını siler; diğer zikirlerin kaydına dokunmaz.
    async function clearAll() {
        if (state.count === 0 && state.laps === 0 && state.total === 0) {
            ns.toast('Silinecek bir kayıt yok');
            return;
        }
        const confirmed = await ns.confirmDialog({
            title: 'Tümünü Sil',
            message: `"${findPreset(state.preset).label}" için sayaç, tur ve toplam silinecek. Diğer zikirler etkilenmez. Emin misiniz?`,
            confirmLabel: 'Sil'
        });
        if (!confirmed) return;
        state.count = 0;
        state.laps = 0;
        state.total = 0;
        saveState();
        render();
    }

    // Serbest modda sayaç kartındaki yazı, kalem ikonuyla yerinde düzenlenir (Arapça ya da Türkçe olabilir).
    function startEdit() {
        const { input } = state.elements;
        state.editing = true;
        input.value = state.customText;
        render();
        input.focus({ preventScroll: true });
        input.select();
    }

    function finishEdit(save) {
        if (!state.editing) return;
        state.editing = false;
        if (save) {
            state.customText = normalizeCustomText(state.elements.input.value);
            saveState();
        }
        render();
    }

    function selectPreset(key) {
        state.pendingPreset = '';
        const preset = findPreset(key);
        if (preset.key === state.preset) return;
        finishEdit(true);
        captureCounter();
        state.preset = preset.key;
        applyCounter(preset.key);
        saveState();
        render();
    }

    function selectTarget(target) {
        if (!TARGETS.includes(target) || target === state.target) return;
        state.target = target;
        if (target > 0 && state.count >= target) {
            state.laps += Math.floor(state.count / target);
            state.count %= target;
        }
        saveState();
        render();
    }

    function bindEvents() {
        const { card, presets, targets, reset: resetButton, clear: clearButton, vibration, edit, input, widget, widgetAdd, widgetDismiss } = state.elements;
        // Kartın her yeri sayar; halka düğmesinin tıklaması (klavye dahil) karta kabarcıklanır, tek sayılır.
        card.addEventListener('click', increment);
        // Düzenleme düğmesi ve yazı kutusu kartın içinde; tıklamaları sayaca eklenmemeli.
        // Düğmeye basarken kutunun odağı kaybolmasın (blur kaydı erkenden bitirmesin).
        edit.addEventListener('mousedown', event => event.preventDefault());
        edit.addEventListener('click', event => {
            event.stopPropagation();
            if (state.editing) finishEdit(true);
            else startEdit();
        });
        input.addEventListener('click', event => event.stopPropagation());
        // Öneri paneli de kartın içinde; hiçbir yerine dokunmak saymaz.
        widget?.addEventListener('click', event => event.stopPropagation());
        widgetAdd?.addEventListener('click', pinWidget);
        widgetDismiss?.addEventListener('click', dismissWidgetOffer);
        input.addEventListener('blur', () => finishEdit(true));
        input.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                finishEdit(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finishEdit(false);
            }
        });
        presets.addEventListener('click', event => {
            const button = event.target.closest('[data-preset]');
            if (button) selectPreset(button.dataset.preset);
        });
        targets.forEach(button => {
            button.addEventListener('click', () => selectTarget(Number(button.dataset.target)));
        });
        resetButton.addEventListener('click', reset);
        clearButton.addEventListener('click', clearAll);
        vibration.addEventListener('click', () => {
            state.vibrationEnabled = !state.vibrationEnabled;
            ns.writeStorage(VIBRATION_STORAGE_KEY, state.vibrationEnabled ? 'on' : 'off');
            // Ana ekran aracı da bu ayara uyar.
            widgetBridge()?.setVibration(state.vibrationEnabled);
            render();
            vibrate(20);
        });
        // Ana ekrandan uygulamaya dönülünce araçta sayılanlar ekrana gelir; araç eklendiyse öneri gizlenir.
        if (widgetBridge()) {
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState !== 'visible') return;
                syncWithWidget();
                refreshWidgetOffer();
            });
        }
    }

    ns.zikirmatik = {
        init() {
            state.elements = queryElements();
            state.vibrationEnabled = ns.readStorage(VIBRATION_STORAGE_KEY) !== 'off';
            loadState();
            renderPresets();
            bindEvents();
            render();
            window.addEventListener('resize', fitCard);
            syncWithWidget();
            refreshWidgetOffer();
        },
        dailyPresetKey,
        show(_item, { daily = false } = {}) {
            if (daily) {
                if (widgetBridge()) state.pendingPreset = dailyPresetKey();
                else selectPreset(dailyPresetKey());
            }
            render();
            // Görünüm açılırken yerleşim oturduktan sonra ölçülür.
            fitCard();
            window.requestAnimationFrame(fitCard);
            syncWithWidget();
            refreshWidgetOffer();
        }
    };
})();

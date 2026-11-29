// ==================== Tesbihat: Günün Ayeti / Hadisi / Vecizesi ====================
// Namaz vakitleri listesinin altındaki kart. İçerik Tefekkür'ün metin listelerinden (/api/tefekkur/texts/<bölüm>)
// tarihe göre seçilir: aynı gün herkes aynı metni görür, ertesi gün sıradaki gelir. Uygulamada bu listeler
// internetsiz çalışma işçisinde saklandığından (public/offline-worker.js) kart internetsiz de dolar; günün
// seçimi ayrıca localStorage'a yazılır, böylece gün içinde tekrar açılışta liste yeniden indirilmez.
(function () {
    const ns = window.RoTaKipTesbihat;
    // Anahtarlar Tefekkür bölüm anahtarlarıyla aynıdır ("Vecize" Risale-i Nur'un metin listesidir).
    // `icon` ve `section`, Tefekkür ana listesindeki bölüm ikonu ve adıyla aynıdır (fragments/tefekkur.html).
    const CATEGORIES = Object.freeze({
        ayet: { label: 'Günün Ayeti', section: 'Ayet', icon: 'fa-solid fa-book-quran', mode: '' },
        hadis: { label: 'Günün Hadisi', section: 'Hadis', icon: 'fa-solid fa-scroll', mode: '' },
        risale: { label: 'Günün Vecizesi', section: 'Risale-i Nur', icon: 'fa-solid fa-book-open', mode: 'metin' }
    });
    const DEFAULT_CATEGORY = 'ayet';
    const TAB_STORAGE_KEY = 'rotakip:tesbihat-daily-tab';
    const PICKS_STORAGE_KEY = 'rotakip:tesbihat-daily';
    // tefekkur-favorites.js ile aynı anahtar ve biçim: kaydedilen içerik Tefekkür › Kaydedilenler'de görünür.
    const FAVORITES_STORAGE_KEY = 'rotakip:tefekkur-favorites';
    const FAVORITES_CHANGED_EVENT = 'rotakip:tefekkur-favorites-changed';
    const FAVORITES_MAX_ITEMS = 500;
    // tefekkur-slider.js bu anahtardaki kart anahtarını (text:<bölüm>:<id>) bir kez okuyup o karttan açılır.
    const TEFEKKUR_FOCUS_KEY = 'rotakip:tefekkur-focus';
    const DAY_MS = 24 * 60 * 60 * 1000;
    // Geçişler: eski yazı kısa sürede solar, panel yeni yüksekliğe uzar/kısalır, yeni yazı belirir. Yazı yalnız saydamlıkla
    // animasyonlanır: kayan yazının animasyon kuyruğunda (son ~200 ms) piksel altı süzülmesi, yerinde dururken titriyor gibi görünür.
    // Yükseklik ve ikon geçişleri de kuyruğu kısa, bitişi net bir eğri kullanır.
    const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
    const FADE_OUT_MS = 150;
    const FADE_IN_MS = 260;
    const FADE_IN_DELAY_MS = 70;
    const RESIZE_MS = 320;
    // Yeni içerik bu süre içinde gelmezse eski yazı yer tutucuya dönüşür; hızlı gelirse doğrudan yeni yazıya geçilir.
    const SKELETON_DELAY_MS = 180;

    const state = {
        elements: null,
        category: DEFAULT_CATEGORY,
        // Ekranda o an görünen içerik ({ category, pick }); yükleniyor/hata durumunda null. İşlemler buna uygulanır.
        shown: null,
        dateKey: '',
        picks: new Map(),
        requests: new Map(),
        files: new Map(),
        sequence: 0,
        // Son show() çağrısı sonuçlandı mı (içerik ya da hata mesajı çizildi).
        settled: false,
        painted: false,
        tabsReady: false,
        swapToken: 0,
        animations: []
    };

    function queryElements() {
        const root = document.getElementById('tesbihatDaily');
        if (!root) return null;
        return {
            root,
            tabList: root.querySelector('.tesbihat-daily-tabs'),
            tabs: [...root.querySelectorAll('[data-daily-tab]')],
            panel: document.getElementById('tesbihatDailyPanel'),
            body: root.querySelector('.tesbihat-daily-body'),
            open: root.querySelector('[data-daily-action="open"]'),
            quote: root.querySelector('.tesbihat-daily-quote'),
            text: document.getElementById('tesbihatDailyText'),
            source: document.getElementById('tesbihatDailySource'),
            messageBox: root.querySelector('.tesbihat-daily-message'),
            message: document.getElementById('tesbihatDailyMessage'),
            retry: root.querySelector('[data-daily-retry]'),
            actions: [...root.querySelectorAll('[data-daily-action]')],
            save: root.querySelector('[data-daily-action="save"]')
        };
    }

    // ---------- Günün seçimi ----------

    function dayNumber(dateKey) {
        const [year, month, day] = dateKey.split('-').map(Number);
        return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
    }

    function readStoredPicks() {
        try {
            const parsed = JSON.parse(ns.readStorage(PICKS_STORAGE_KEY) || 'null');
            return parsed?.dateKey === state.dateKey && parsed.picks && typeof parsed.picks === 'object' ? parsed.picks : {};
        } catch (_error) {
            return {};
        }
    }

    function storePick(category, pick) {
        const picks = { ...readStoredPicks(), [category]: pick };
        ns.writeStorage(PICKS_STORAGE_KEY, JSON.stringify({ dateKey: state.dateKey, picks }));
    }

    function isValidPick(pick) {
        return Boolean(pick && typeof pick.id === 'string' && typeof pick.text === 'string' && pick.text && Number.isInteger(pick.index));
    }

    async function requestPick(category, dateKey) {
        const data = await ns.fetchJson(`/api/tefekkur/texts/${encodeURIComponent(category)}`);
        const items = Array.isArray(data.items) ? data.items.filter(item => item && typeof item.text === 'string' && item.text) : [];
        if (!items.length) return null;
        const index = dayNumber(dateKey) % items.length;
        const item = items[index];
        return { index, id: String(item.id), text: item.text, source: typeof item.source === 'string' ? item.source : '' };
    }

    function loadPick(category) {
        if (state.picks.has(category)) return Promise.resolve(state.picks.get(category));
        const stored = readStoredPicks()[category];
        if (isValidPick(stored)) {
            state.picks.set(category, stored);
            return Promise.resolve(stored);
        }
        const requestKey = `${state.dateKey}:${category}`;
        if (!state.requests.has(requestKey)) {
            const dateKey = state.dateKey;
            const request = requestPick(category, dateKey)
                .then(pick => {
                    if (dateKey === state.dateKey) {
                        state.picks.set(category, pick);
                        if (pick) storePick(category, pick);
                    }
                    return pick;
                })
                .finally(() => state.requests.delete(requestKey));
            state.requests.set(requestKey, request);
        }
        return state.requests.get(requestKey);
    }

    function itemKey(category, pick) {
        return `text:${category}:${pick.id}`;
    }

    // ---------- Çizim ----------

    function quoted(text) {
        const trimmed = text.trim();
        return /^["“«'‘]/.test(trimmed) ? trimmed : `“${trimmed}”`;
    }

    function setActionsEnabled(enabled) {
        state.elements.actions.forEach(button => {
            button.disabled = !enabled;
        });
    }

    function renderTabs() {
        const { tabList, tabs, panel } = state.elements;
        tabs.forEach((tab, index) => {
            const active = tab.dataset.dailyTab === state.category;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            if (active) {
                panel.setAttribute('aria-labelledby', tab.id);
                tabList.style.setProperty('--daily-tab-index', String(index));
            }
        });
        // Gösterge ilk konumuna kaymadan yerleşir; sonraki değişimlerde yeni sekmenin altına kayar.
        if (!state.tabsReady) {
            state.tabsReady = true;
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => tabList.classList.add('is-animated')));
        }
    }

    // "Tefekkür'de aç" düğmesi görünen içeriğin bölümünün ikonunu ve adını taşır; bölüm değişince ikon küçük bir geçişle yenilenir.
    function renderOpenButton(category) {
        const { open } = state.elements;
        const { icon, section } = CATEGORIES[category];
        const iconElement = open.querySelector('i');
        if (iconElement.className === icon) return;
        const label = `Tefekkür'de ${section} bölümünü aç`;
        open.setAttribute('aria-label', label);
        open.title = label;
        iconElement.className = icon;
        if (state.painted && motionAllowed()) {
            iconElement.animate(
                [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }],
                { duration: 260, easing: EASE }
            );
        }
    }

    function renderLoading() {
        const { panel, quote, text, source, messageBox } = state.elements;
        state.shown = null;
        panel.setAttribute('aria-busy', 'true');
        panel.classList.add('is-loading');
        quote.hidden = false;
        text.textContent = '';
        source.hidden = true;
        messageBox.hidden = true;
        setActionsEnabled(false);
        renderSaveState();
    }

    function renderMessage(message, withRetry) {
        const { panel, quote, messageBox, retry } = state.elements;
        state.shown = null;
        panel.setAttribute('aria-busy', 'false');
        panel.classList.remove('is-loading');
        quote.hidden = true;
        state.elements.message.textContent = message;
        retry.hidden = !withRetry;
        messageBox.hidden = false;
        setActionsEnabled(false);
        renderSaveState();
    }

    function renderPick(category, pick) {
        if (!pick) {
            renderMessage('Bu bölüme henüz içerik eklenmedi.', false);
            return;
        }
        const { panel, quote, text, source, messageBox } = state.elements;
        state.shown = { category, pick };
        panel.setAttribute('aria-busy', 'false');
        panel.classList.remove('is-loading');
        quote.hidden = false;
        messageBox.hidden = true;
        text.textContent = quoted(pick.text);
        source.textContent = pick.source ? `— ${pick.source}` : '';
        source.hidden = !pick.source;
        setActionsEnabled(true);
        renderOpenButton(category);
        renderSaveState();
        prepareFileWhenIdle(category, pick);
    }

    function renderSaveState() {
        const { save } = state.elements;
        const { shown } = state;
        const saved = Boolean(shown) && readFavorites().some(entry => entry?.key === itemKey(shown.category, shown.pick));
        save.setAttribute('aria-pressed', String(saved));
        save.classList.toggle('is-active', saved);
        const label = saved ? 'Kaydedilenlerden çıkar' : 'Kaydet';
        save.setAttribute('aria-label', label);
        save.title = label;
        const icon = save.querySelector('i');
        if (icon) icon.className = saved ? 'fa-solid fa-star' : 'fa-regular fa-star';
    }

    // ---------- Geçişler ----------

    // Sekme gizliyken (hidden görünüm) ölçü alınamaz; hareketi azalt tercihi de animasyonu kapatır.
    function motionAllowed() {
        const { panel } = state.elements;
        return typeof panel.animate === 'function'
            && panel.offsetHeight > 0
            && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    // Süren animasyonları iptal eder; ekranda o an görünen yüksekliği ve yazı saydamlığını döndürür.
    // İptal öncesi ölçülür, böylece yarıda kesilen bir geçiş zıplamadan yenisine devredilir.
    function settleMotion() {
        const { panel, body } = state.elements;
        const snapshot = {
            height: panel.getBoundingClientRect().height,
            opacity: Number.parseFloat(window.getComputedStyle(body).opacity) || 0
        };
        state.animations.forEach(animation => animation.cancel());
        state.animations = [];
        return snapshot;
    }

    function track(animation) {
        state.animations.push(animation);
        return animation;
    }

    // Görünen içeriği `update` ile değiştirir: eski yazı solar → yeni içerik çizilir → panel yeni yüksekliğe
    // akar, yeni yazı hafifçe yükselerek gelir. Yeni bir geçiş başlarsa eskisi bırakılır.
    async function swap(update) {
        const { panel, body } = state.elements;
        const token = ++state.swapToken;
        if (!motionAllowed()) {
            settleMotion();
            update();
            state.painted = true;
            return;
        }

        const from = settleMotion();
        if (state.painted && from.opacity > 0.02) {
            // Yükseklik, eski yazı solarken olduğu yerde tutulur (yarıda kesilen geçişte doğal yükseklik farklı olabilir).
            track(panel.animate([{ height: `${from.height}px` }, { height: `${from.height}px` }], { duration: FADE_OUT_MS, fill: 'forwards' }));
            const fadeOut = track(body.animate(
                [{ opacity: from.opacity }, { opacity: 0 }],
                { duration: FADE_OUT_MS * from.opacity, easing: 'ease-in', fill: 'forwards' }
            ));
            try {
                await fadeOut.finished;
            } catch (_error) {
                return; // Başka bir geçiş devraldı.
            }
            if (token !== state.swapToken) return;
            state.animations.forEach(animation => animation.cancel());
            state.animations = [];
        }

        update();
        state.painted = true;
        const to = panel.getBoundingClientRect().height;
        if (Math.abs(to - from.height) > 0.5) {
            track(panel.animate([{ height: `${from.height}px` }, { height: `${to}px` }], { duration: RESIZE_MS, easing: EASE }));
        }
        track(body.animate(
            [{ opacity: 0 }, { opacity: 1 }],
            { duration: FADE_IN_MS, delay: FADE_IN_DELAY_MS, easing: EASE, fill: 'backwards' }
        ));
    }

    function runSwap(update, onDone) {
        swap(update).then(onDone, error => {
            console.warn('Günün içeriği geçişi tamamlanamadı:', error);
            onDone?.();
        });
    }

    function show(category) {
        state.category = Object.hasOwn(CATEGORIES, category) ? category : DEFAULT_CATEGORY;
        const target = state.category;
        const sequence = ++state.sequence;
        state.settled = false;
        renderTabs();
        const settle = () => {
            if (sequence === state.sequence) state.settled = true;
        };

        if (state.picks.has(target)) {
            runSwap(() => renderPick(target, state.picks.get(target)), settle);
            return;
        }
        // İçerik hızlı gelirse (saklı seçim, önbellek) eski yazıdan doğrudan yeniye geçilir; yavaşsa yer tutucu çıkar.
        const skeletonTimer = window.setTimeout(() => {
            if (sequence === state.sequence) runSwap(renderLoading);
        }, SKELETON_DELAY_MS);
        loadPick(target)
            .then(pick => {
                window.clearTimeout(skeletonTimer);
                if (sequence === state.sequence) runSwap(() => renderPick(target, pick), settle);
            })
            .catch(error => {
                window.clearTimeout(skeletonTimer);
                if (sequence !== state.sequence) return;
                console.warn('Günün içeriği yüklenemedi:', error);
                runSwap(() => renderMessage(error?.message || 'İçerik yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.', true), settle);
            });
    }

    function render() {
        if (!state.elements) return;
        const { dateKey } = ns.istanbulNow();
        if (dateKey !== state.dateKey) {
            state.dateKey = dateKey;
            state.picks.clear();
            state.files.clear();
            show(state.category);
            return;
        }
        // Aynı gün: içerik yerinde kalır, yalnız kayıt durumu (başka sekmede değişmiş olabilir) tazelenir.
        // Önceki yükleme hata ile bittiyse (görünen içerik yok) sayfaya dönüşte yeniden denenir.
        if (state.shown) renderSaveState();
        else if (state.settled) show(state.category);
    }

    // ---------- Kaydedilenler (Tefekkür ile ortak) ----------

    function readFavorites() {
        try {
            const parsed = JSON.parse(ns.readStorage(FAVORITES_STORAGE_KEY) || 'null');
            return Array.isArray(parsed?.items) ? parsed.items : [];
        } catch (_error) {
            return [];
        }
    }

    function writeFavorites(items) {
        try {
            window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify({ v: 1, items }));
        } catch (error) {
            console.warn('Kaydedilenler saklanamadı:', error);
            return false;
        }
        // Tefekkür sekmesi aynı sayfada açıksa listesini yeniden okur (storage olayı yalnız diğer sekmelere gider).
        window.dispatchEvent(new CustomEvent(FAVORITES_CHANGED_EVENT));
        return true;
    }

    function toggleSave() {
        if (!state.shown) return;
        const { category, pick } = state.shown;
        const key = itemKey(category, pick);
        const items = readFavorites();
        if (items.some(entry => entry?.key === key)) {
            if (writeFavorites(items.filter(entry => entry?.key !== key))) ns.toast('Kaydedilenlerden çıkarıldı');
        } else if (items.length >= FAVORITES_MAX_ITEMS) {
            ns.toast(`En fazla ${FAVORITES_MAX_ITEMS} içerik kaydedilebilir`, 'error');
        } else {
            const entry = {
                key,
                section: category,
                mode: CATEGORIES[category].mode,
                arabic: '',
                title: '',
                text: pick.text,
                caption: pick.source || '',
                image: '',
                name: '',
                savedAt: Date.now()
            };
            if (writeFavorites([entry, ...items])) ns.toast('Kaydedildi · Tefekkür › Kaydedilenler');
            else ns.toast('Kaydedilemedi', 'error');
        }
        renderSaveState();
    }

    // ---------- Kopyala / paylaş / indir ----------

    function composeText(pick) {
        return [pick.text.trim(), pick.source ? `— ${pick.source}` : ''].filter(Boolean).join('\n');
    }

    async function copyText(text) {
        if (navigator.clipboard?.writeText && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('Kopyalama desteklenmiyor');
    }

    async function copyCurrent() {
        if (!state.shown) return;
        try {
            await copyText(composeText(state.shown.pick));
            ns.toast('Panoya kopyalandı');
        } catch (_error) {
            ns.toast('Kopyalanamadı', 'error');
        }
    }

    function fileName(category) {
        const slug = CATEGORIES[category].label
            .toLocaleLowerCase('tr-TR')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/ı/g, 'i')
            .replace(/[^a-z0-9]+/g, '-');
        return `${slug}-${state.dateKey}.png`;
    }

    // Paylaşım görseli kart gösterilince boşta hazırlanır: iOS Safari, dokunuştan sonra uzun süren işler
    // bitene kadar paylaşım menüsünü açmaya izin vermez.
    function prepareFile(category, pick) {
        const key = itemKey(category, pick);
        if (!state.files.has(key)) {
            const promise = window.RoTaKipQuoteCard.render(
                { text: pick.text, caption: pick.source || '' },
                CATEGORIES[category].label,
                fileName(category)
            ).catch(error => {
                state.files.delete(key);
                throw error;
            });
            state.files.set(key, promise);
        }
        return state.files.get(key);
    }

    function prepareFileWhenIdle(category, pick) {
        const run = () => {
            if (state.shown?.pick === pick) prepareFile(category, pick).catch(() => {});
        };
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2500 });
        else window.setTimeout(run, 800);
    }

    function saveBlob(blob, name) {
        if (typeof window.rotakipSaveBlob === 'function') {
            window.rotakipSaveBlob(blob, name);
            return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function downloadCurrent() {
        if (!state.shown) return;
        const { category, pick } = state.shown;
        try {
            const file = await prepareFile(category, pick);
            saveBlob(file, file.name);
        } catch (error) {
            console.warn('Görsel oluşturulamadı:', error);
            ns.toast('Görsel oluşturulamadı', 'error');
        }
    }

    async function shareCurrent() {
        if (!state.shown) return;
        const { category, pick } = state.shown;
        const text = composeText(pick);
        let file = null;
        try {
            file = await prepareFile(category, pick);
        } catch (error) {
            console.warn('Paylaşım görseli hazırlanamadı:', error);
        }
        if (typeof navigator.share === 'function') {
            const canShareFile = file && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }));
            // Görsel hazırsa yalnız görsel gider; yazı yalnızca görsel paylaşılamazsa gönderilir.
            const data = canShareFile ? { files: [file] } : { title: `RoTaKip · ${CATEGORIES[category].label}`, text };
            try {
                await navigator.share(data);
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
                console.warn('Paylaşım menüsü açılamadı:', error);
            }
        }
        // Paylaşım menüsü olmayan tarayıcılarda metin panoya kopyalanır.
        try {
            await copyText(text);
            ns.toast('Metin panoya kopyalandı; dilediğiniz yere yapıştırabilirsiniz');
        } catch (_error) {
            ns.toast('Paylaşılamadı', 'error');
        }
    }

    function openInTefekkur() {
        if (!state.shown) return;
        const { category, pick } = state.shown;
        // Tefekkür okuyucusu (tefekkur-slider.js) bu kartı bir kez açar; bölüm daha önce yüklenmiş olsa da.
        ns.writeStorage(TEFEKKUR_FOCUS_KEY, itemKey(category, pick));
        const mode = CATEGORIES[category].mode;
        const url = `/tefekkur?bolum=${encodeURIComponent(category)}${mode ? `&mod=${mode}` : ''}`;
        if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url);
        else window.location.href = url;
    }

    // ---------- Olaylar ----------

    function selectTab(category, { focus = false } = {}) {
        if (category === state.category) return;
        ns.writeStorage(TAB_STORAGE_KEY, category);
        show(category);
        if (focus) state.elements.tabs.find(tab => tab.dataset.dailyTab === category)?.focus();
    }

    function onTabKeyDown(event) {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (!keys.includes(event.key) || !event.target.closest('[data-daily-tab]')) return;
        event.preventDefault();
        const order = state.elements.tabs.map(tab => tab.dataset.dailyTab);
        const index = order.indexOf(state.category);
        let next = index;
        if (event.key === 'ArrowLeft') next = (index - 1 + order.length) % order.length;
        else if (event.key === 'ArrowRight') next = (index + 1) % order.length;
        else if (event.key === 'Home') next = 0;
        else next = order.length - 1;
        selectTab(order[next], { focus: true });
    }

    const ACTIONS = {
        share: shareCurrent,
        copy: copyCurrent,
        download: downloadCurrent,
        save: toggleSave,
        open: openInTefekkur
    };

    function bindEvents() {
        const { root } = state.elements;
        root.addEventListener('click', event => {
            const tab = event.target.closest('[data-daily-tab]');
            if (tab) {
                selectTab(tab.dataset.dailyTab);
                return;
            }
            if (event.target.closest('[data-daily-retry]')) {
                show(state.category);
                return;
            }
            const action = event.target.closest('[data-daily-action]');
            if (action && !action.disabled) ACTIONS[action.dataset.dailyAction]?.();
        });
        root.addEventListener('keydown', onTabKeyDown);

        // Sayfa gece yarısını geçerken açık kalırsa yeni günün içeriği gelir (vakit sayacı her saniye çalışır).
        ns.schedule.subscribe(() => {
            if (!state.dateKey || state.elements.root.closest('[hidden]')) return;
            if (ns.istanbulNow().dateKey !== state.dateKey) render();
        });
        window.addEventListener('storage', event => {
            if (event.key === FAVORITES_STORAGE_KEY && state.shown) renderSaveState();
        });
    }

    ns.daily = {
        init() {
            state.elements = queryElements();
            if (!state.elements) return;
            const stored = ns.readStorage(TAB_STORAGE_KEY);
            state.category = Object.hasOwn(CATEGORIES, stored) ? stored : DEFAULT_CATEGORY;
            bindEvents();
        },
        render
    };
})();

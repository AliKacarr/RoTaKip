(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;
    const N = ns.nurProgress;

    // Nur Penceresi'nin video listesi ve oynatıcısı (`data-view="nur-liste"`). Bütün kategoriler ve arama aynı listeye
    // açılır. Oynatıcı yalnız bir video seçilince görünür; sayfadan çıkılınca köşede mini oynatıcı olarak sürer.
    const STORAGE_KEY = 'rotakip:tefekkur-nur';
    const API_URL = '/api/tefekkur/nur-penceresi/videolar';
    const TAB_PATH = '/tefekkur';
    const VIDEOS_PATH = '/videolar';
    const LIBRARY_PATH = '/kitaplik';
    const SAVE_EVERY_MS = 5000;
    const TICK_EVERY_MS = 1000;
    const AUTO_NEXT_DELAY_MS = 3000;
    const ERROR_NEXT_DELAY_MS = 1500;
    const MAX_ERROR_STREAK = 3;
    // Mini oynatıcıdan açıldıktan hemen sonra gelebilecek istem dışı dokunuşlar yok sayılır.
    const OPEN_GUARD_MS = 500;
    const LOAD_MORE_MARGIN = '800px 0px';
    // Geri dönülünce yeniden inmesin diye en son açılan listeler bellekte tutulur.
    const MAX_CACHED_LISTS = 8;
    const SKELETON_ROWS = 6;
    const SKELETON_MORE_ROWS = 2;
    const TAG_BONES = [130, 100].map(width => `<span class="tefekkur-nur-skeleton" aria-hidden="true"><span class="tefekkur-nur-bone is-chip" style="width:${width}px"></span></span>`).join('');
    const PLAY_ERROR = 'Video açılamadı. Bağlantınızı kontrol edip tekrar deneyin.';
    const LOAD_ERROR = 'Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.';

    const player = ns.createStage({
        id: 'tefekkurNurStage',
        className: 'is-nur',
        frameTitle: 'Video oynatıcısı',
        closeLabel: 'Videoyu kapat'
    });

    const state = {
        elements: null,
        store: N.emptyStore(),
        lists: new Map(),
        // Bilinen kategori adları: liste inmeden başlık ve yol yerinde durur.
        names: new Map(),
        // Kategorinin kaç bölümü olduğu: liste inerken o kadar kartın yeri ayrılır.
        subCounts: new Map(),
        // Ekrandaki liste ve ikinci süzgeci (hocada kitap, ötekilerde hoca).
        list: null,
        filter: '',
        // Bölüm kartları açık mı (listeden video açılınca kapanır ki liste oynatıcının altında kalsın) ve açık alt
        // başlığın hangi kategoriden seçildiği.
        subsOpen: true,
        enteredFrom: '',
        // Ekrana çizilmiş liste ve satır sayısı; yeni sayfa gelince yalnız yeni satırlar eklenir.
        drawn: { list: null, count: 0 },
        moreObserver: null,
        // Oynatıcıya yüklü video ve seçildiği liste.
        playing: { list: null, item: null },
        visible: false,
        // Bu oturumda video çalmaya başladı mı; başlamadıysa sayfadan çıkınca mini oynatıcı gösterilmez.
        started: false,
        // Yüklü video gerçekten çalmaya başladı mı (başlamadan konum kaydedilmez).
        trackStarted: false,
        advanceTimer: 0,
        saveTimer: 0,
        tickTimer: 0,
        errorStreak: 0,
        openedAt: 0,
        // `open()` ile istenen video; açılan liste ona kadar iner.
        pendingTarget: '',
        // `prepareSection()` ile hazırlanan liste ve video; liste ekrana gelince çalar.
        queued: null
    };

    function queryElements() {
        const byId = id => document.getElementById(id);
        return {
            view: document.querySelector('.tefekkur-view[data-view="nur-liste"]'),
            heading: byId('tefekkurNurListeTitle'),
            menu: byId('tefekkurNurMenu'),
            deck: byId('tefekkurNurDeck'),
            slot: byId('tefekkurNurSlot'),
            title: byId('tefekkurNurTrackTitle'),
            meta: byId('tefekkurNurTrackMeta'),
            tags: byId('tefekkurNurTags'),
            share: byId('tefekkurNurShare'),
            prev: byId('tefekkurNurPrev'),
            toggle: byId('tefekkurNurToggle'),
            next: byId('tefekkurNurNext'),
            path: byId('tefekkurNurPath'),
            subs: byId('tefekkurNurSubs'),
            subsToggle: byId('tefekkurNurSubsToggle'),
            videosTitle: byId('tefekkurNurVideosTitle'),
            count: byId('tefekkurNurCount'),
            filter: byId('tefekkurNurFilter'),
            filterBone: byId('tefekkurNurFilterBone'),
            list: byId('tefekkurNurList')
        };
    }

    // --- Kayıt (cihazda; girişli hesapta shared/account-sync.js hesaba eşitler) ---------------

    function loadStore() {
        try {
            state.store = N.normalizeStore(JSON.parse(ns.readStorage(STORAGE_KEY) || 'null'));
        } catch (_error) {
            state.store = N.emptyStore();
        }
    }

    function saveStore() {
        ns.writeStorage(STORAGE_KEY, JSON.stringify(state.store));
    }

    window.addEventListener('storage', event => {
        if (event.key === STORAGE_KEY) loadStore();
    });

    function entryOf(videoId) {
        return state.store.items[videoId] || null;
    }

    // --- Listeler -----------------------------------------------------------------------------

    // `route` listenin adresidir; `next` sıradaki sayfanın başlangıcı, liste bittiyse null.
    function listFor(route, filter = '', target = '') {
        const key = JSON.stringify([route.mod, route.ara || '', filter]);
        let list = state.lists.get(key);
        // Kaldığınız video önbellekteki sayfalarda yoksa liste ona kadar yeniden iner.
        if (list && target && list.next !== null && !list.items.some(item => item.videoId === target)) list = null;
        if (!list) list = { route, filter, target, items: [], total: 0, next: 0, name: '', path: [], subs: [], filters: [], failed: false, promise: null };
        state.lists.delete(key);
        state.lists.set(key, list);
        if (state.lists.size > MAX_CACHED_LISTS) state.lists.delete(state.lists.keys().next().value);
        return list;
    }

    function learnNames(categories) {
        categories.forEach(({ anahtar, ad, altSayi }) => {
            state.names.set(anahtar, ad);
            if (altSayi) state.subCounts.set(anahtar, altSayi);
        });
    }

    // İnmemiş listenin başlığı, yolu ve (süzerken) bölümleri eldekilerle dolar;
    // liste inince sunucudan gelenler geçerlidir.
    function seedList(list, previous) {
        const { mod } = list.route;
        const parts = mod.split('.');
        const parents = parts.slice(2).map((_part, index) => parts.slice(0, index + 2).join('.'));
        list.name = state.names.get(mod) || '';
        if (parents.every(key => state.names.has(key))) list.path = parents.map(anahtar => ({ anahtar, ad: state.names.get(anahtar) }));
        if (previous?.route.mod !== mod) return;
        list.subs = previous.subs;
        list.filters = previous.filters;
    }

    function loadPage(list) {
        if (list.promise || list.next === null) return list.promise || Promise.resolve(list);
        const params = new URLSearchParams(list.route.ara ? { ara: list.route.ara } : { kategori: list.route.mod });
        if (list.filter) params.set('suz', list.filter);
        if (list.next > 0) params.set('offset', String(list.next));
        else if (list.target) params.set('video', list.target);
        list.failed = false;
        list.promise = ns.fetchJson(`${API_URL}?${params.toString()}`)
            .then(data => {
                const known = new Set(list.items.map(item => item.videoId));
                list.items.push(...(Array.isArray(data.items) ? data.items : []).filter(item => !known.has(item.videoId)));
                if (list.next === 0) {
                    list.name = data.ad || '';
                    list.path = data.yol || [];
                    list.subs = data.altlar || [];
                    list.filters = data.suzgecler || [];
                    learnNames([...list.path, ...list.subs]);
                }
                list.total = Number(data.toplam) || 0;
                list.next = Number(data.sonraki) || null;
                return list;
            })
            .catch(error => {
                list.failed = true;
                throw error;
            })
            .finally(() => {
                list.promise = null;
            });
        return list.promise;
    }

    function indexOf(list, item) {
        return list && item ? list.items.findIndex(({ videoId }) => videoId === item.videoId) : -1;
    }

    function isPlayingItem(item) {
        return state.playing.item?.videoId === item.videoId;
    }

    // --- Yükleme görünümü ve geçişler ---------------------------------------------------------

    // Satırların yer tutucuları; hızlı bağlantıda hiç görünmesin diye CSS'te kısa bir gecikmeyle belirir.
    function skeletonRows(count = SKELETON_ROWS) {
        return `<li class="tefekkur-ilahi-item tefekkur-nur-skeleton" aria-hidden="true"><span class="tefekkur-ilahi-row">
            <span class="tefekkur-ilahi-thumb tefekkur-nur-bone"></span>
            <span class="tefekkur-ilahi-row-text"><span class="tefekkur-nur-bone is-line"></span><span class="tefekkur-nur-bone is-line is-short"></span></span>
        </span></li>`.repeat(count);
    }

    // Yazının yer tutucusu; yüksekliği gelecek yazınınkiyle aynıdır (içindeki boşluk karakteri satırı kurar).
    function textBone(width) {
        return `<span class="tefekkur-nur-skeleton" aria-hidden="true"><span class="tefekkur-nur-bone is-text" style="width:${width}px">&nbsp;</span></span>`;
    }

    function isLoading(list) {
        return list.next === 0 && !list.failed;
    }

    // İçerik yer tutucuların yerinde, yalnız saydamlıkla açılır. Video satırlarında küçük resim kutusu yerinde kalır;
    // yazılar, simgeler ve inmiş resimler açılır (inmemiş resmi inince `ns.revealImages` açar).
    const ROW_CONTENT = '.tefekkur-ilahi-row-text, .tefekkur-ilahi-thumb > :not(img), .tefekkur-ilahi-thumb > img.is-loaded, .tefekkur-nur-chips, .tefekkur-nur-count, .tefekkur-nur-all, .tefekkur-ilahi-empty';
    function fadeIn(element) {
        if (ns.prefersReducedMotion() || typeof element.animate !== 'function') return;
        const targets = element.querySelector('.tefekkur-ilahi-thumb') ? element.querySelectorAll(ROW_CONTENT) : [element];
        targets.forEach(target => target.animate([{ opacity: 0, offset: 0 }], { duration: 300, easing: 'ease-out' }));
    }

    // --- Satırlar -----------------------------------------------------------------------------

    function rowState(item, liveSeconds) {
        const entry = entryOf(item.videoId);
        const seconds = liveSeconds ?? entry?.t ?? 0;
        const ratio = P.partialRatio({ t: seconds }, item.sureSaniye);
        const done = entry?.done === true;
        const status = ratio > 0 ? P.formatPartial(seconds, item.sureSaniye) : done ? 'İzlendi' : '';
        const current = isPlayingItem(item);
        return { ratio, done, current, playing: current && player.isPlaying(), text: [item.hoca, status].filter(Boolean).join(' · ') };
    }

    function rowHtml(item) {
        const row = rowState(item);
        const { escapeHtml } = window;
        return `<li class="tefekkur-ilahi-item"><button type="button" class="tefekkur-ilahi-row${row.current ? ' is-current' : ''}" data-video-id="${escapeHtml(item.videoId)}"${row.current ? ' aria-current="true"' : ''}>
            <span class="tefekkur-ilahi-thumb">
                <img class="${ns.fadeClass(S.thumbUrl(item))}" src="${S.thumbUrl(item)}" alt="" loading="lazy" decoding="async">
                <i class="fa-solid ${row.playing ? 'fa-pause' : 'fa-play'}" aria-hidden="true"></i>
                <em>${P.formatTime(item.sureSaniye)}</em>
                <span class="tefekkur-seri-row-bar" data-row-bar aria-hidden="true"${row.ratio > 0 ? '' : ' hidden'}><span style="width:${Math.max(2, Math.round(row.ratio * 100))}%"></span></span>
            </span>
            <span class="tefekkur-ilahi-row-text">
                <strong>${escapeHtml(item.baslik)}</strong>
                <small><i class="fa-solid fa-circle-check" aria-hidden="true"${row.done ? '' : ' hidden'}></i><span>${escapeHtml(row.text)}</span></small>
            </span>
        </button></li>`;
    }

    function updateRow(item, liveSeconds) {
        const element = item && state.elements.list.querySelector(`[data-video-id="${CSS.escape(item.videoId)}"]`);
        if (!element) return;
        const row = rowState(item, liveSeconds);
        element.classList.toggle('is-current', row.current);
        if (row.current) element.setAttribute('aria-current', 'true');
        else element.removeAttribute('aria-current');
        element.querySelector('.tefekkur-ilahi-thumb i').className = `fa-solid ${row.playing ? 'fa-pause' : 'fa-play'}`;
        element.querySelector('small i').hidden = !row.done;
        const text = element.querySelector('small span');
        if (text.textContent !== row.text) text.textContent = row.text;
        const bar = element.querySelector('[data-row-bar]');
        bar.hidden = !(row.ratio > 0);
        bar.firstElementChild.style.width = `${Math.max(2, Math.round(row.ratio * 100))}%`;
    }

    // --- Çizim --------------------------------------------------------------------------------

    function renderDeck() {
        const { deck, title, meta, tags, prev, next } = state.elements;
        const { list, item } = state.playing;
        deck.hidden = !item;
        if (!item) return;
        const index = indexOf(list, item);
        title.textContent = item.baslik;
        meta.textContent = item.hoca;
        // Kaldığınız yerden açılan videonun etiketleri listeyle birlikte gelir.
        tags.innerHTML = !item.etiketler && list && isLoading(list) ? TAG_BONES : (item.etiketler || [])
            .filter(tag => tag.anahtar !== state.list?.route.mod)
            .map(tag => `<button type="button" class="tefekkur-nur-chip" data-category="${window.escapeHtml(tag.anahtar)}">${window.escapeHtml(tag.ad)}</button>`)
            .join('');
        player.setInfo(item.baslik, item.hoca || 'Nur Penceresi');
        prev.disabled = index <= 0;
        next.disabled = index === -1 || (index >= list.items.length - 1 && list.next === null);
        renderToggle();
    }

    function renderToggle() {
        const { toggle } = state.elements;
        const playing = player.isPlaying();
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
        updateRow(state.playing.item, player.isReady() && state.trackStarted ? player.currentTime() : undefined);
    }

    // Alt başlığı olan kategoride (Sözler, hocanın dersleri) önce bölüm kartları, altında "Videolar" başlığıyla bütün
    // videolar durur; en alttaki başlıkta (Birinci Söz) yalnız videolar vardır.
    function subCount() {
        const { list } = state;
        return list.subs.length || (isLoading(list) ? state.subCounts.get(list.route.mod) || 0 : 0);
    }

    function renderSubs() {
        const { subs, subsToggle } = state.elements;
        const { subs: items } = state.list;
        const { escapeHtml } = window;
        const total = subCount();
        subsToggle.hidden = total === 0;
        subsToggle.setAttribute('aria-expanded', String(state.subsOpen));
        subsToggle.querySelector('small').textContent = total;
        subs.hidden = total === 0 || !state.subsOpen;
        subs.innerHTML = items.length === 0 ? `<li><span class="tefekkur-nur-sub"><strong>${textBone(96)}</strong><small>${textBone(60)}</small></span></li>`.repeat(total) : items
            .map(({ anahtar, ad, sayi }) => `<li><button type="button" class="tefekkur-nur-sub" data-category="${escapeHtml(anahtar)}"><strong>${escapeHtml(ad)}</strong><small>${sayi} video</small></button></li>`)
            .join('');
    }

    function renderHead() {
        const { heading, path, count, videosTitle, filter, filterBone } = state.elements;
        const { list } = state;
        const { route } = list;
        const loading = isLoading(list);
        heading.textContent = route.ara ? `“${route.ara}”` : list.name || 'Nur Penceresi';
        path.hidden = list.path.length === 0;
        path.innerHTML = list.path
            .map(({ anahtar, ad }) => `<button type="button" data-category="${window.escapeHtml(anahtar)}">${window.escapeHtml(ad)}</button>`)
            .join('<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>');
        renderSubs();
        const total = loading ? textBone(80) : list.failed && list.items.length === 0 ? '' : `${list.total.toLocaleString('tr')} video`;
        const grouped = subCount() > 0;
        count.innerHTML = grouped ? '' : total;
        videosTitle.hidden = !grouped;
        videosTitle.querySelector('small').innerHTML = total;
        // Tek seçenek süzmeye yaramaz.
        filter.hidden = !list.filter && list.filters.length < 2;
        filterBone.hidden = !loading || !filter.hidden || Boolean(route.ara);
        const selected = list.filters.find(({ anahtar }) => anahtar === list.filter);
        filter.querySelector('span').textContent = selected?.ad || (N.tabOf(route.mod) === 'hocalar' ? 'Bütün kitaplar' : 'Bütün hocalar');
        filter.classList.toggle('is-active', Boolean(selected));
    }

    function renderRows() {
        const { list: element } = state.elements;
        const { list, drawn } = state;
        if (drawn.list !== list) {
            element.innerHTML = '';
            state.drawn = { list, count: 0 };
        }
        element.querySelectorAll('.tefekkur-ilahi-more, .tefekkur-ilahi-empty, .tefekkur-nur-skeleton').forEach(node => node.remove());
        element.insertAdjacentHTML('beforeend', list.items.slice(state.drawn.count).map(rowHtml).join(''));
        state.drawn.count = list.items.length;
        state.moreObserver?.disconnect();
        element.setAttribute('aria-busy', String(!list.failed && list.next === 0));
        if (list.failed) {
            element.insertAdjacentHTML('beforeend', `<li class="tefekkur-ilahi-empty">${LOAD_ERROR}<button type="button" class="tefekkur-seri-retry" data-nur-retry>Tekrar dene</button></li>`);
        } else if (list.next !== null) {
            element.insertAdjacentHTML('beforeend', list.items.length
                ? `<li class="tefekkur-ilahi-more" aria-hidden="true"></li>${skeletonRows(SKELETON_MORE_ROWS)}`
                : skeletonRows());
            const sentinel = element.querySelector('.tefekkur-ilahi-more');
            if (sentinel) observeMore(sentinel);
        } else if (list.items.length === 0) {
            element.innerHTML = '<li class="tefekkur-ilahi-empty">Uygun video bulunamadı.</li>';
        }
    }

    function observeMore(sentinel) {
        state.moreObserver = state.moreObserver || new IntersectionObserver(entries => {
            if (state.visible && entries.some(entry => entry.isIntersecting)) loadVisible();
        }, { rootMargin: LOAD_MORE_MARGIN });
        state.moreObserver.observe(sentinel);
    }

    function render() {
        renderHead();
        renderDeck();
        renderRows();
    }

    // Ekrandaki listenin sıradaki sayfasını indirir ve çizer.
    async function loadVisible() {
        const { list } = state;
        const firstPage = list.next === 0;
        const newSubs = list.subs.length === 0;
        try {
            await loadPage(list);
        } catch (error) {
            console.warn('Nur Penceresi videoları alınamadı:', error);
        }
        adoptListedItem(list);
        if (!state.visible || state.list !== list) return;
        render();
        if (!firstPage) return;
        fadeIn(state.elements.list);
        if (newSubs) fadeIn(state.elements.subs);
    }

    // "Kaldığınız yer" kaydından açılan videonun etiketleri yoktur; listedeki hâli (inmediyse inince) kullanılır.
    function adoptListedItem(list) {
        if (state.playing.list !== list) return;
        const index = indexOf(list, state.playing.item);
        if (index !== -1) state.playing.item = list.items[index];
    }

    // --- Konum kaydı --------------------------------------------------------------------------

    function stopSaving() {
        window.clearInterval(state.saveTimer);
        window.clearInterval(state.tickTimer);
        state.saveTimer = 0;
        state.tickTimer = 0;
    }

    function startSaving() {
        stopSaving();
        state.saveTimer = window.setInterval(savePosition, SAVE_EVERY_MS);
        state.tickTimer = window.setInterval(() => {
            if (state.visible && state.trackStarted && player.isReady()) updateRow(state.playing.item, player.currentTime());
        }, TICK_EVERY_MS);
    }

    function remember(entry) {
        const { list, item } = state.playing;
        state.store = N.remember(state.store, item, entry, list.route);
        saveStore();
        updateRow(item);
    }

    function savePosition() {
        const { item } = state.playing;
        if (!item || !state.trackStarted || !player.isReady()) return;
        remember(P.recordPosition(entryOf(item.videoId), player.currentTime(), player.duration() || item.sureSaniye, Date.now()));
    }

    // --- Çalma akışı --------------------------------------------------------------------------

    function clearAdvanceTimer() {
        window.clearTimeout(state.advanceTimer);
        state.advanceTimer = 0;
    }

    function playItem(list, item) {
        clearAdvanceTimer();
        savePosition();
        stopSaving();
        const previous = state.playing.item;
        state.playing = { list, item };
        adoptListedItem(list);
        state.trackStarted = false;
        updateRow(previous);
        if (state.list === list && state.subsOpen) {
            state.subsOpen = false;
            renderSubs();
        }
        const startSeconds = P.resumeSeconds(entryOf(item.videoId), item.sureSaniye);
        player.setColor(window.getComputedStyle(state.elements.view).getPropertyValue('--section-color').trim());
        if (player.exists()) {
            player.load(item.videoId, { autoplay: true, startSeconds });
        } else {
            player.ensure(item.videoId, { startSeconds })
                .catch(error => {
                    console.warn('Nur Penceresi oynatıcısı hazırlanamadı:', error);
                    // Kullanıcı kapattıysa ya da başka video seçtiyse bildirilmez.
                    if (player.exists() || !isPlayingItem(item)) return;
                    renderToggle();
                    if (state.visible) ns.toast(PLAY_ERROR, 'error');
                });
            player.play();
        }
        renderDeck();
        if (state.visible) player.attach(state.elements.slot);
    }

    function togglePlayback() {
        clearAdvanceTimer();
        const { list, item } = state.playing;
        if (!item) return;
        // Oynatıcı kurulamadıysa (bağlantı koptu) Oynat yeniden dener.
        if (!player.exists()) playItem(list, item);
        else if (player.isPlaying()) player.pause();
        else player.play();
    }

    // Sıradaki video henüz inmemiş sayfadaysa önce o sayfa iner.
    async function step(offset) {
        const { list, item } = state.playing;
        const index = indexOf(list, item);
        if (index === -1) return;
        if (index + offset >= list.items.length && list.next !== null) {
            if (state.list === list) await loadVisible();
            else await loadPage(list).catch(() => null);
            if (state.playing.item?.videoId !== item.videoId) return;
        }
        const target = list.items[index + offset];
        if (target) playItem(list, target);
    }

    function scheduleAdvance(delay) {
        clearAdvanceTimer();
        state.advanceTimer = window.setTimeout(() => step(1), delay);
    }

    function handleEnded() {
        stopSaving();
        const { item } = state.playing;
        if (!item) return;
        state.trackStarted = false;
        remember(P.markCompleted(entryOf(item.videoId), Date.now()));
        if (state.store.autoNext) scheduleAdvance(AUTO_NEXT_DELAY_MS);
    }

    function handlePlayerState(code) {
        const { STATES } = player;
        renderToggle();
        if (code === STATES.PLAYING) {
            clearAdvanceTimer();
            state.errorStreak = 0;
            state.started = true;
            if (!state.trackStarted) {
                state.trackStarted = true;
                // Başlar başlamaz "en son izlenen" olur; kaldığı yer değişmez.
                remember({ t: 0, done: false, ...entryOf(state.playing.item.videoId), at: Date.now() });
            }
            startSaving();
            // Tek ses kuralı: Nur Penceresi çalarken radyo susar; ilahi, Kur'an, seri ve Videolar'ın mini oynatıcısı kapanır.
            if (ns.radio.activeKey()) ns.radio.stop();
            if (ns.ilahiPlayer.exists()) ns.ilahi?.dispose();
            ns.kuran?.dispose();
            ns.seri?.dispose();
            ns.canli?.dispose();
            ns.anlik?.dispose();
            window.RoTaKipVideoMini?.close();
        } else if (code === STATES.PAUSED) {
            savePosition();
            stopSaving();
        } else if (code === STATES.ENDED) {
            handleEnded();
        }
    }

    // Oynatılamayan video (kaldırılmış, gömmeye kapalı) bildirilir; otomatik geçiş açıksa sıradakine geçilir.
    function handlePlayerError() {
        stopSaving();
        state.trackStarted = false;
        state.errorStreak += 1;
        ns.toast('Bu video şu an oynatılamıyor.', 'error');
        if (state.store.autoNext && state.errorStreak < MAX_ERROR_STREAK) scheduleAdvance(ERROR_NEXT_DELAY_MS);
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    function dispose() {
        if (!player.exists()) return;
        clearAdvanceTimer();
        savePosition();
        stopSaving();
        player.destroy();
        const { item } = state.playing;
        state.playing = { list: null, item: null };
        state.started = false;
        state.trackStarted = false;
        state.errorStreak = 0;
        updateRow(item);
        if (state.visible) renderDeck();
    }

    function currentPath() {
        return window.location.pathname.replace(/\/$/, '');
    }

    function openFull() {
        state.openedAt = Date.now();
        const { route } = state.playing.list || state.list;
        if (currentPath() === TAB_PATH) {
            ns.navigate(route);
            return;
        }
        const params = new URLSearchParams({ bolum: route.bolum, mod: route.mod });
        if (route.ara) params.set('ara', route.ara);
        const url = `${TAB_PATH}?${params.toString()}`;
        // Kitap okurken açıldıysa sol üstteki ok kitaba döner (tefekkur-tab.js `ns.back`).
        const historyState = currentPath() === LIBRARY_PATH ? { rotakipTefekkur: true } : undefined;
        if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url, { historyState });
        else window.location.assign(url);
    }

    // Sayfadan ayrılınca: çalmaya başlamışsa köşede mini oynatıcı kalır, başlamamışsa kaldırılır.
    function hide() {
        state.visible = false;
        state.enteredFrom = '';
        if (!player.exists()) return;
        savePosition();
        if (state.started) player.dock();
        else dispose();
    }

    function leaveTab() {
        if (currentPath() === VIDEOS_PATH) dispose();
        else hide();
    }

    // Aynı kitabın alt başlıkları arasında gezerken seçili hoca korunur, başka kategoride sıfırlanır.
    function show(route, { target = '' } = {}) {
        if (state.list && N.topOf(state.list.route.mod) !== N.topOf(route.mod)) state.filter = '';
        if (state.enteredFrom === route.mod) state.enteredFrom = '';
        // Ana görünümden gelirken bütün görünüm canlanır; listeden listeye geçerken yalnız değişen kısımlar.
        const previous = state.visible ? state.list : null;
        state.visible = true;
        state.list = listFor(route, state.filter, target);
        if (previous?.route.mod !== route.mod) state.subsOpen = state.playing.list !== state.list;
        if (state.list.next === 0) seedList(state.list, previous);
        render();
        if (previous && previous !== state.list && state.list.items.length > 0) {
            fadeIn(state.elements.list);
            fadeIn(state.elements.subs);
        }
        if (player.exists()) player.attach(state.elements.slot);
        return state.list.items.length === 0 && state.list.next !== null ? loadVisible() : Promise.resolve();
    }

    function setFilter(filter) {
        state.filter = filter;
        show(state.list.route);
    }

    // Verilen listeyi açar ve içindeki videoyu çalar (devam kartı, arama sonucu).
    function open(route, item) {
        state.pendingTarget = item.videoId;
        const opened = ns.navigate(route);
        playItem(state.list, item);
        return opened;
    }

    // Kitaplık'taki "İzle": bölümün listesi sayfa açılmadan iner; sayfa, videosu seçilmiş ve çalarken açılır.
    async function prepareSection(category) {
        const { last } = state.store;
        state.filter = '';
        const list = listFor(N.routeFor(category), '', last?.mod === category ? last.videoId : '');
        if (list.items.length === 0) await loadPage(list);
        const item = N.resumeItem(list.items, state.store.items);
        state.queued = item && { list, item };
    }

    function playQueued({ list, item }) {
        if (state.list !== list) return;
        if (!isPlayingItem(item) || !player.exists()) {
            playItem(list, item);
            return;
        }
        // Bölümün videosu zaten köşede: baştan yüklenmez, sürer.
        state.playing.list = list;
        renderDeck();
        if (!player.isPlaying()) player.play();
    }

    // --- Menü, süzgeç ve paylaşım -------------------------------------------------------------

    function shareCurrent() {
        const { item } = state.playing;
        if (!item) return;
        ns.share.shareLink({ title: item.baslik, text: item.baslik, url: S.itemUrl(item, 'youtube'), label: 'Nur Penceresi' });
    }

    function openFilterSheet() {
        const { list } = state;
        const books = N.tabOf(list.route.mod) === 'hocalar';
        const options = [{ anahtar: '', ad: books ? 'Bütün kitaplar' : 'Bütün hocalar' }, ...list.filters];
        ns.openSheet({
            title: books ? 'Kitap seçin' : 'Hoca seçin',
            labelId: 'tefekkurNurFilterTitle',
            render(body, close) {
                body.innerHTML = `<div class="tefekkur-share-options tefekkur-nur-options">${options.map(({ anahtar, ad, sayi }) => `
                    <button type="button" data-filter="${window.escapeHtml(anahtar)}" aria-pressed="${anahtar === list.filter}"><span>${window.escapeHtml(ad)}</span>${sayi ? `<small>${sayi}</small>` : ''}${anahtar === list.filter ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}</button>`).join('')}</div>`;
                body.addEventListener('click', event => {
                    const button = event.target.closest('[data-filter]');
                    if (!button) return;
                    close();
                    setFilter(button.dataset.filter);
                });
            }
        });
    }

    function openMenuSheet() {
        ns.openSheet({
            title: 'Nur Penceresi',
            labelId: 'tefekkurNurMenuTitle',
            render(body, close) {
                const { autoNext } = state.store;
                body.innerHTML = `
                    <div class="tefekkur-share-options">
                        <button type="button" data-action="auto-next" role="switch" aria-checked="${autoNext}"><i class="fa-solid ${autoNext ? 'fa-toggle-on' : 'fa-toggle-off'}" aria-hidden="true"></i>Bitince sıradakine geç</button>
                    </div>
                `;
                body.querySelector('[data-action]').addEventListener('click', () => {
                    close();
                    state.store.autoNext = !state.store.autoNext;
                    saveStore();
                    ns.toast(state.store.autoNext ? 'Bitince sıradaki video açılacak' : 'Bitince oynatma duracak');
                });
            }
        });
    }

    // --- Başlatma -----------------------------------------------------------------------------

    function guarded(handler) {
        return event => {
            if (Date.now() - state.openedAt < OPEN_GUARD_MS) return;
            handler(event);
        };
    }

    function handleListClick(event) {
        if (event.target.closest('[data-nur-retry]')) {
            state.list.failed = false;
            renderRows();
            loadVisible();
            return;
        }
        const row = event.target.closest('[data-video-id]');
        const item = row && state.list.items.find(({ videoId }) => videoId === row.dataset.videoId);
        if (!item) return;
        // Çalan satıra dokunmak duraklatır/sürdürür; başka satır o videoyu kaldığı yerden açar.
        if (isPlayingItem(item) && player.exists()) togglePlayback();
        else playItem(state.list, item);
        window.scrollTo({ top: 0, behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    function bindEvents() {
        const { prev, toggle, next, share, menu, tags, path, subs, subsToggle, filter, list } = state.elements;
        subsToggle.addEventListener('click', () => {
            state.subsOpen = !state.subsOpen;
            renderSubs();
            if (state.subsOpen) fadeIn(subs);
        });
        prev.addEventListener('click', guarded(() => step(-1)));
        next.addEventListener('click', guarded(() => step(1)));
        toggle.addEventListener('click', guarded(togglePlayback));
        share.addEventListener('click', guarded(shareCurrent));
        menu.addEventListener('click', openMenuSheet);
        filter.addEventListener('click', openFilterSheet);
        list.addEventListener('click', guarded(handleListClick));
        tags.addEventListener('click', guarded(event => {
            const tag = event.target.closest('[data-category]');
            if (!tag) return;
            state.enteredFrom = '';
            ns.navigate(N.routeFor(tag.dataset.category));
        }));
        // Yoldaki üst kategori zaten bir önceki sayfaysa oraya geri dönülür; geçmişte aynı sayfa iki kez yer almaz.
        path.addEventListener('click', event => {
            const parent = event.target.closest('[data-category]')?.dataset.category;
            if (!parent) return;
            if (parent === state.enteredFrom) {
                ns.back();
                return;
            }
            state.enteredFrom = '';
            ns.navigate(N.routeFor(parent));
        });
        // Bölüme inmek geçmişe eklenir (geri tuşu bir üst kademeye döner).
        subs.addEventListener('click', event => {
            const category = event.target.closest('[data-category]')?.dataset.category;
            if (!category) return;
            state.enteredFrom = state.list.route.mod;
            ns.navigate(N.routeFor(category));
        });
        window.addEventListener('rotakip:primary-content-ready', () => {
            if (currentPath() === VIDEOS_PATH) dispose();
        });
        window.addEventListener('pagehide', savePosition);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') savePosition();
        });
    }

    ns.nurListe = {
        STORAGE_KEY,
        init() {
            state.elements = queryElements();
            loadStore();
            player.configure({
                onState: handlePlayerState,
                onError: handlePlayerError,
                onMiniToggle: togglePlayback,
                onMiniClose: dispose,
                onMiniOpen: openFull
            });
            bindEvents();
        },
        // `open()` ile gelindiyse liste kaldığınız videoya kadar iner.
        show(route) {
            const target = state.pendingTarget || '';
            state.pendingTarget = '';
            const { queued } = state;
            state.queued = null;
            const shown = show(route, { target });
            if (queued) playQueued(queued);
            return shown;
        },
        hide,
        leaveTab,
        dispose,
        open,
        prepareSection,
        rowHtml,
        skeletonRows,
        textBone,
        fadeIn,
        learnNames,
        // Arama sonuçlarının ilk sayfası (ana görünümdeki arama kutusu).
        async search(query) {
            const list = listFor(N.routeFor(N.SEARCH_MODE, query));
            if (list.items.length === 0) await loadPage(list);
            return list;
        },
        // Devam kartı: en son izlenen video ve kaldığı saniye.
        last() {
            const { last } = state.store;
            return last ? { item: last, start: P.resumeSeconds(entryOf(last.videoId), last.sureSaniye) } : null;
        }
    };
})();

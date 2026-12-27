(function () {
    const ns = window.RoTaKipTefekkur;

    // İzle › Mekke ve Medine: iki canlı yayın, tek sayfa (`?bolum=mekke-medine&mod=mekke|medine`). Yayınların video
    // kimlikleri değiştiğinden sunucudan gelir (/api/tefekkur/canli). Başka sayfaya geçilince yayın köşede sürer.
    const SECTION = 'mekke-medine';
    const API_URL = '/api/tefekkur/canli';
    const STORAGE_KEY = 'rotakip:tefekkur-canli';
    const TAB_PATH = '/tefekkur';
    const VIDEOS_PATH = '/videolar';
    // Mini oynatıcıdan açıldıktan hemen sonra gelebilecek istem dışı dokunuşlar yok sayılır.
    const OPEN_GUARD_MS = 500;
    const MESSAGES = Object.freeze({
        load: 'Yayınlar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
        play: 'Yayın şu an açılamıyor. Birazdan tekrar deneyin.',
        offline: 'Yayın şu an kapalı. Birazdan tekrar deneyin.'
    });

    const player = ns.createStage({
        id: 'tefekkurCanliStage',
        className: 'is-canli',
        frameTitle: 'Canlı yayın oynatıcısı',
        closeLabel: 'Yayını kapat'
    });

    const state = {
        elements: null,
        promise: null,
        // Anahtara göre yayın: { key, videoId, canli }.
        broadcasts: new Map(),
        // Sayfada açık olan ve oynatıcıya yüklü olan yayın.
        key: '',
        playingKey: '',
        visible: false,
        // Bu oturumda yayın çalmaya başladı mı; başlamadıysa sayfadan çıkınca mini oynatıcı gösterilmez.
        started: false,
        // Listeden seçilen yayın kendiliğinden başlar.
        autoplay: false,
        openedAt: 0
    };

    function places() {
        return ns.findSection(SECTION).yayinlar;
    }

    function isPlace(key) {
        return typeof key === 'string' && Object.hasOwn(places(), key);
    }

    function currentPath() {
        return window.location.pathname.replace(/\/$/, '');
    }

    function loadBroadcasts() {
        if (!state.promise) {
            state.promise = ns.fetchJson(API_URL)
                .then(data => {
                    state.broadcasts = new Map(data.yayinlar.map(item => [item.key, item]));
                })
                .catch(error => {
                    state.promise = null;
                    throw error;
                });
        }
        return state.promise;
    }

    // --- Çizim --------------------------------------------------------------------------------

    function rowHtml([key, place]) {
        return `<li class="tefekkur-ilahi-item"><button type="button" class="tefekkur-ilahi-row" data-yayin="${key}">
            <span class="tefekkur-ilahi-thumb">
                <i class="fa-solid fa-play" aria-hidden="true"></i>
                <em class="tefekkur-canli-badge">CANLI</em>
            </span>
            <span class="tefekkur-ilahi-row-text"><strong>${window.escapeHtml(place.ad)}</strong><small>${window.escapeHtml(place.sehir)}</small></span>
        </button></li>`;
    }

    // Satırlar bir kez kurulur; görüntü adresi gelince eklenir, sonra yalnız değişen yerler güncellenir.
    function renderRows() {
        state.elements.list.querySelectorAll('[data-yayin]').forEach(row => {
            const key = row.dataset.yayin;
            const broadcast = state.broadcasts.get(key);
            const current = key === state.key;
            row.classList.toggle('is-current', current);
            if (current) row.setAttribute('aria-current', 'true');
            else row.removeAttribute('aria-current');
            const playing = state.playingKey === key && player.isPlaying();
            row.querySelector('.tefekkur-ilahi-thumb i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
            if (!broadcast) return;
            row.querySelector('.tefekkur-canli-badge').hidden = !broadcast.canli;
            const thumb = row.querySelector('.tefekkur-ilahi-thumb');
            if (thumb.dataset.video === broadcast.videoId) return;
            thumb.dataset.video = broadcast.videoId;
            thumb.querySelector('img')?.remove();
            const image = new Image();
            image.alt = '';
            const source = `https://i.ytimg.com/vi/${encodeURIComponent(broadcast.videoId)}/mqdefault_live.jpg`;
            image.className = ns.fadeClass(source);
            image.src = source;
            thumb.prepend(image);
        });
    }

    function render() {
        const { title, channel, share, toggle } = state.elements;
        const place = places()[state.key];
        const playing = state.playingKey === state.key && player.isPlaying();
        title.textContent = `${place.ad}, ${place.sehir}`;
        channel.textContent = place.kanal;
        share.disabled = !state.broadcasts.has(state.key);
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
        renderRows();
    }

    function showError(message) {
        const { error } = state.elements;
        error.hidden = !message;
        if (message) error.querySelector('span').textContent = message;
    }

    // --- Oynatma ------------------------------------------------------------------------------

    function loadStream(key, autoplay) {
        const { videoId } = state.broadcasts.get(key);
        const place = places()[key];
        state.playingKey = key;
        player.setInfo(place.ad, `${place.sehir}, canlı yayın`);
        player.setColor(window.getComputedStyle(state.elements.view).getPropertyValue('--section-color').trim());
        if (player.exists()) {
            player.load(videoId, { autoplay });
        } else {
            player.ensure(videoId).catch(error => console.warn('Canlı yayın oynatıcısı hazırlanamadı:', error));
            if (autoplay) player.play();
        }
    }

    // Duraklatılan yayın eski görüntüden değil, şimdiki andan sürer.
    function togglePlayback() {
        if (!state.broadcasts.has(state.playingKey || state.key)) return;
        if (player.isPlaying()) player.pause();
        else if (player.exists() && !state.started) player.play();
        else loadStream(state.playingKey || state.key, true);
        if (state.visible) player.attach(state.elements.slot);
    }

    function handlePlayerState(code) {
        const { STATES } = player;
        if (code === STATES.PLAYING) {
            state.started = true;
            showError('');
            // Tek ses kuralı: yayın çalarken radyo susar; ilahi, Kur'an, seri, Nur Penceresi ve Videolar'ın mini oynatıcısı kapanır.
            if (ns.radio.activeKey()) ns.radio.stop();
            if (ns.ilahiPlayer.exists()) ns.ilahi?.dispose();
            ns.kuran?.dispose();
            ns.seri?.dispose();
            ns.nurListe?.dispose();
            ns.anlik?.dispose();
            window.RoTaKipVideoMini?.close();
        } else if (code === STATES.ENDED) {
            showError(MESSAGES.offline);
        }
        if (state.key) render();
    }

    function handlePlayerError() {
        if (state.visible) showError(MESSAGES.play);
        else ns.toast(MESSAGES.play, 'error');
    }

    function dispose() {
        if (!player.exists()) return;
        player.destroy();
        state.playingKey = '';
        state.started = false;
        if (state.key) render();
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    async function show(key) {
        const autoplay = state.autoplay;
        state.autoplay = false;
        state.key = key;
        state.visible = true;
        ns.writeStorage(STORAGE_KEY, key);
        showError('');
        render();
        try {
            await loadBroadcasts();
        } catch (error) {
            console.warn('Canlı yayınlar alınamadı:', error);
            if (state.visible && state.key === key) showError(MESSAGES.load);
            return;
        }
        if (!state.visible || state.key !== key) return;
        if (!state.broadcasts.get(key).canli) showError(MESSAGES.offline);
        if (!player.exists() || state.playingKey !== key) loadStream(key, autoplay);
        player.attach(state.elements.slot);
        render();
    }

    // Sayfadan ayrılınca: yayın başlamışsa köşede mini oynatıcı kalır, başlamamışsa kaldırılır.
    function hide() {
        state.visible = false;
        if (!player.exists()) return;
        if (state.started) player.dock();
        else dispose();
    }

    function openFull() {
        state.openedAt = Date.now();
        const route = { view: 'canli', bolum: SECTION, mod: state.playingKey || state.key };
        const url = `${TAB_PATH}?${new URLSearchParams({ bolum: route.bolum, mod: route.mod })}`;
        if (currentPath() === TAB_PATH) ns.navigate(route);
        else if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url);
        else window.location.assign(url);
    }

    // Yayınlar yeniden sorulur: kapanan yayının yerine yenisi başlamış olabilir.
    function retry() {
        state.promise = null;
        state.autoplay = true;
        dispose();
        show(state.key);
    }

    function guarded(handler) {
        return event => {
            if (Date.now() - state.openedAt < OPEN_GUARD_MS) return;
            handler(event);
        };
    }

    function handleListClick(event) {
        const row = event.target.closest('[data-yayin]');
        if (!row) return;
        if (row.dataset.yayin === state.key) {
            togglePlayback();
            return;
        }
        // Yayın değiştirmek geçmişe yeni kayıt eklemez; geri tuşu yine ana listeye döner.
        state.autoplay = true;
        ns.navigate({ view: 'canli', bolum: SECTION, mod: row.dataset.yayin }, { replace: true });
    }

    function shareCurrent() {
        const place = places()[state.key];
        ns.share.shareLink({
            title: place.ad,
            text: `${place.ad}, ${place.sehir} canlı yayını`,
            url: `https://www.youtube.com/watch?v=${encodeURIComponent(state.broadcasts.get(state.key).videoId)}`,
            label: place.sehir
        });
    }

    ns.canli = {
        SECTION,
        init() {
            const byId = id => document.getElementById(id);
            state.elements = {
                view: document.querySelector('.tefekkur-view[data-view="canli"]'),
                slot: byId('tefekkurCanliSlot'),
                title: byId('tefekkurCanliTrackTitle'),
                channel: byId('tefekkurCanliChannel'),
                share: byId('tefekkurCanliShare'),
                toggle: byId('tefekkurCanliToggle'),
                error: byId('tefekkurCanliError'),
                list: byId('tefekkurCanliList')
            };
            const { share, toggle, error, list } = state.elements;
            list.innerHTML = Object.entries(places()).map(rowHtml).join('');
            player.configure({
                onState: handlePlayerState,
                onError: handlePlayerError,
                onMiniToggle: togglePlayback,
                onMiniClose: dispose,
                onMiniOpen: openFull
            });
            share.addEventListener('click', guarded(shareCurrent));
            toggle.addEventListener('click', guarded(togglePlayback));
            error.querySelector('button').addEventListener('click', retry);
            list.addEventListener('click', guarded(handleListClick));
            // Videolar sekmesine (başka bir sekmeden de olsa) geçilince oynatıcı yok edilir.
            window.addEventListener('rotakip:primary-content-ready', () => {
                if (currentPath() === VIDEOS_PATH) dispose();
            });
        },
        // Adreste yayın yoksa en son izlenen açılır.
        placeOf(requested) {
            if (isPlace(requested)) return requested;
            const stored = ns.readStorage(STORAGE_KEY);
            return isPlace(stored) ? stored : Object.keys(places())[0];
        },
        show,
        hide,
        dispose,
        leaveTab() {
            if (currentPath() === VIDEOS_PATH) dispose();
            else hide();
        },
        preload() {
            return loadBroadcasts().catch(() => null);
        }
    };
})();

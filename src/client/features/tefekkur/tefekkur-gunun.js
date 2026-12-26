(function () {
    const ns = window.RoTaKipTefekkur;

    // Üst çubuktaki "Günün tefekkürü" (`?bolum=gunun-tefekkuru`): kısa bir yaratılış videosu ve altında konusuna uyan ayet.
    // Sıra kişiye göredir: gün içinde (İstanbul) hep aynısı açılır, sonraki ilk açılışta sıradaki gelir; açılmayan günler
    // atlanmaz. İlk kez açan listenin başından başlar. Paylaşılan bağlantı `&mod=<key>` taşır.
    // İçerik public/gunun-tefekkuru.json dosyasındadır (scripts/import-gunun-tefekkuru.js).
    const SECTION = 'gunun-tefekkuru';
    const DATA_URL = '/gunun-tefekkuru.json';
    // { key, gun, at }: son gösterilen tefekkür ve günü; hesaba da eşitlenir (shared/account-sync.js).
    const STORAGE_KEY = 'rotakip:tefekkur-gunun';
    const KEY_PATTERN = /^[a-z0-9-]{1,40}$/;
    // Başka sekmeden düğmeyle açılırken geçmiş kaydına yazılır (Grup istatistikleri, okumalar-stats.js).
    const PLAY_MARKER = 'rotakipGununPlay';
    const MESSAGES = Object.freeze({
        load: 'Günün tefekkürü yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
        play: 'Video açılamadı. Bağlantınızı kontrol edip tekrar deneyin.'
    });

    const player = ns.createStage({
        id: 'tefekkurGununStage',
        frameTitle: 'Günün tefekkürü videosu',
        closeLabel: 'Videoyu kapat'
    });

    const state = {
        elements: null,
        promise: null,
        items: [],
        item: null,
        visible: false,
        // Düğmeye dokunularak açılan video kendiliğinden başlar; bağlantıyla açılan başlamaz.
        autoplay: false
    };

    // --- Kurallar (birim testlerle doğrulanır) ------------------------------------------------

    function dayKey(date = new Date()) {
        return date.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
    }

    // Kişinin bugünkü tefekkürü. Listeden çıkmış ya da bozuk kayıtta baştan başlanır.
    function pickToday(items, record, today = dayKey()) {
        const index = items.findIndex(item => item.key === record?.key);
        return index >= 0 && record.gun === today ? items[index] : items[(index + 1) % items.length];
    }

    function durationText(seconds) {
        const minutes = Math.floor(seconds / 60);
        return [minutes ? `${minutes} dk` : '', seconds % 60 ? `${seconds % 60} sn` : ''].filter(Boolean).join(' ');
    }

    function loadItems() {
        if (!state.promise) {
            state.promise = ns.fetchJson(DATA_URL)
                .then(({ items }) => {
                    state.items = items;
                })
                .catch(error => {
                    state.promise = null;
                    throw error;
                });
        }
        return state.promise;
    }

    function readRecord() {
        try {
            return JSON.parse(ns.readStorage(STORAGE_KEY));
        } catch (_error) {
            return null;
        }
    }

    function openToday() {
        const today = dayKey();
        const record = readRecord();
        const item = pickToday(state.items, record, today);
        if (record?.key !== item.key || record.gun !== today) {
            ns.writeStorage(STORAGE_KEY, JSON.stringify({ key: item.key, gun: today, at: Date.now() }));
        }
        return item;
    }

    // --- Çizim --------------------------------------------------------------------------------

    function render() {
        const { poster, title, meta, arabic, meal, source, body } = state.elements;
        const { videoId, kapak, baslik, kanalAdi, sureSaniye, ayet } = state.item;
        poster.querySelector('img').src = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${kapak}.jpg`;
        poster.setAttribute('aria-label', `Oynat: ${baslik}`);
        title.textContent = baslik;
        meta.textContent = `${kanalAdi} · ${durationText(sureSaniye)}`;
        arabic.innerHTML = ayet.ar.map(text => window.escapeHtml(text)).join(' <span aria-hidden="true">❁</span> ');
        meal.textContent = ayet.meal;
        source.textContent = ayet.kaynak;
        body.hidden = false;
        if (ns.prefersReducedMotion()) return;
        body.classList.remove('is-changing');
        void body.offsetWidth;
        body.classList.add('is-changing');
    }

    // --- Oynatma ------------------------------------------------------------------------------

    function play() {
        const { videoId } = state.item;
        state.elements.poster.classList.add('is-loading');
        if (player.exists()) {
            player.load(videoId, { autoplay: true });
        } else {
            player.ensure(videoId).catch(error => {
                console.warn('Günün tefekkürü oynatıcısı hazırlanamadı:', error);
                // Sayfadan çıkıldığı için yarım kalan hazırlık hata sayılmaz.
                if (state.visible && !player.exists()) handlePlayerError();
            });
            player.play();
        }
        player.attach(state.elements.slot);
    }

    // Kapanınca kapak resmi ve oynat düğmesi görünür.
    function dispose() {
        state.elements.poster.classList.remove('is-loading');
        if (player.exists()) player.destroy();
    }

    function handlePlayerError() {
        dispose();
        ns.toast(MESSAGES.play, 'error');
    }

    // Video bitince YouTube'un önerileri değil kapak görünür, göz ayete çekilir.
    function handleEnded() {
        dispose();
        const { verse } = state.elements;
        verse.scrollIntoView({ block: 'nearest', behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
        verse.classList.remove('is-called');
        void verse.offsetWidth;
        verse.classList.add('is-called');
    }

    function handlePlayerState(code) {
        if (code === player.STATES.PLAYING) {
            // Tek ses kuralı: video çalarken radyo susar, diğer oynatıcılar kapanır.
            if (ns.radio.activeKey()) ns.radio.stop();
            if (ns.ilahiPlayer.exists()) ns.ilahi?.dispose();
            ns.kuran?.dispose();
            ns.seri?.dispose();
            ns.nurListe?.dispose();
            ns.canli?.dispose();
            window.RoTaKipVideoMini?.close();
        } else if (code === player.STATES.ENDED) {
            // Oynatıcı kendi olayının içinde kaldırılmaz.
            window.setTimeout(() => {
                if (state.visible && player.exists() && player.state() === player.STATES.ENDED) handleEnded();
            }, 0);
        }
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    // İşaret bir kez okunur: sayfa yenilenince ya da geri gelinince video kendiliğinden başlamaz.
    function takePlayMarker() {
        const { [PLAY_MARKER]: marked, ...rest } = window.history.state || {};
        if (marked) window.history.replaceState(rest, '');
        return Boolean(marked);
    }

    async function show(requested) {
        const { error, body, slot } = state.elements;
        const autoplay = takePlayMarker() || state.autoplay;
        state.autoplay = false;
        state.visible = true;
        error.hidden = true;
        if (!state.items.length) {
            body.hidden = true;
            slot.classList.add('is-waiting');
            try {
                await loadItems();
            } catch (reason) {
                console.warn('Günün tefekkürü alınamadı:', reason);
                error.hidden = !state.visible;
                return;
            }
            slot.classList.remove('is-waiting');
            if (!state.visible) return;
        }
        // Paylaşılan bağlantı kişinin sırasını ilerletmez.
        const item = state.items.find(({ key }) => key === requested) || openToday();
        if (item !== state.item && !autoplay) dispose();
        state.item = item;
        render();
        if (autoplay) play();
    }

    function hide() {
        state.visible = false;
        dispose();
    }

    function open() {
        state.autoplay = true;
        return ns.navigate({ view: 'gunun', bolum: SECTION });
    }

    function shareCurrent() {
        const { key, baslik, ayet } = state.item;
        ns.share.shareLink({
            title: baslik,
            text: `${baslik}\n\n“${ayet.meal}”\n${ayet.kaynak}`,
            url: `${window.location.origin}/tefekkur?${new URLSearchParams({ bolum: SECTION, mod: key })}`,
            label: 'Günün tefekkürü'
        });
    }

    ns.gunun = {
        SECTION,
        dayKey,
        durationText,
        isKey: value => typeof value === 'string' && KEY_PATTERN.test(value),
        pickToday,
        init() {
            const view = document.querySelector('.tefekkur-view[data-view="gunun"]');
            const find = name => view.querySelector(`[data-gunun="${name}"]`);
            state.elements = Object.fromEntries(['slot', 'poster', 'body', 'title', 'meta', 'verse', 'arabic', 'meal', 'source', 'error'].map(name => [name, find(name)]));
            player.configure({ onState: handlePlayerState, onError: handlePlayerError });
            state.elements.poster.addEventListener('click', () => {
                if (state.item) play();
            });
            find('share').addEventListener('click', shareCurrent);
            state.elements.error.querySelector('button').addEventListener('click', () => show());
        },
        open,
        show,
        hide,
        dispose,
        preload() {
            return loadItems().catch(() => null);
        }
    };
})();

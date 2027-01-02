(function () {
    const ns = window.RoTaKipTefekkur;

    // Üst çubuktaki "Anlık tefekkür" (`?bolum=anlik-tefekkur`; ilk adı Günün Tefekkürü'ydü):
    // kısa bir yaratılış videosu ve altında, hediye kutusuna dokununca açılan, konusuna uyan ayet.
    // Sıra kişiye göredir: gün içinde (İstanbul) hep aynısı açılır, sonraki ilk açılışta sıradaki gelir; açılmayan günler
    // atlanmaz. İlk kez açan listenin başından başlar. Paylaşılan bağlantı ve Hediyelerim'den açılan `&mod=<key>` taşır.
    // İçerik public/anlik-tefekkur.json dosyasındadır (scripts/import-anlik-tefekkur.js).
    const SECTION = 'anlik-tefekkur';
    const DATA_URL = '/anlik-tefekkur.json';
    // { key, gun, at }: son gösterilen tefekkür ve günü; hesaba da eşitlenir (shared/account-sync.js).
    const STORAGE_KEY = 'rotakip:tefekkur-anlik';
    // { <key>: { gun, acildi? } }: verilen hediyeler; `gun` verildiği, `acildi` kutusunun açıldığı gündür (İstanbul). Hesaba
    // da eşitlenir. İlk girişte alan alan birleşsin, açılmış kutu geri kapanmasın diye `at` taşımaz (account-sync.js).
    const GIFTS_KEY = 'rotakip:tefekkur-hediyeler';
    const KEY_PATTERN = /^[a-z0-9-]{1,40}$/;
    // Kapağın uçuşu (tefekkur-anlik.css); ayet bunun ardından görünür.
    const OPENING_MS = 950;
    const MESSAGES = Object.freeze({
        play: 'Video açılamadı. Bağlantınızı kontrol edip tekrar deneyin.'
    });

    const player = ns.createStage({
        id: 'tefekkurAnlikStage',
        frameTitle: 'Anlık tefekkür videosu',
        closeLabel: 'Videoyu kapat'
    });

    const state = {
        elements: null,
        promise: null,
        items: [],
        item: null,
        openingTimer: 0,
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

    // Kutu, hiç açılmamışsa ya da liste başa dönüp aynı hediye yeniden verilmişse kapalıdır.
    function isWrapped(gift) {
        return !gift?.acildi || gift.acildi < gift.gun;
    }

    // Kişiye verilen hediyeler, eskiden yeniye. Listeden çıkarılan videolar gösterilmez.
    function giftList(items, gifts) {
        return items
            .map((item, index) => ({ item, index, gift: gifts[item.key] }))
            .filter(({ gift }) => gift?.gun)
            .sort((a, b) => a.gift.gun.localeCompare(b.gift.gun) || a.index - b.index);
    }

    // Toplanan hediye, kutusu en az bir kez açılmış olandır.
    const collectedCount = list => list.filter(({ gift }) => gift.acildi).length;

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

    function readJson(key) {
        try {
            return JSON.parse(ns.readStorage(key));
        } catch (_error) {
            return null;
        }
    }

    const readRecord = () => readJson(STORAGE_KEY);
    const readGifts = () => readJson(GIFTS_KEY) || {};

    function writeGift(key, change) {
        const gifts = readGifts();
        ns.writeStorage(GIFTS_KEY, JSON.stringify({ ...gifts, [key]: { ...gifts[key], ...change } }));
    }

    function openToday() {
        const today = dayKey();
        const record = readRecord();
        const item = pickToday(state.items, record, today);
        const isNew = record?.key !== item.key || record.gun !== today;
        if (isNew) ns.writeStorage(STORAGE_KEY, JSON.stringify({ key: item.key, gun: today, at: Date.now() }));
        if (isNew || !readGifts()[item.key]) writeGift(item.key, { gun: today });
        return item;
    }

    // --- Çizim --------------------------------------------------------------------------------

    function render() {
        const { poster, title, meta, body } = state.elements;
        const { videoId, kapak, baslik, kanalAdi, sureSaniye } = state.item;
        const image = poster.querySelector('img');
        const source = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${kapak}.jpg`;
        image.className = ns.fadeClass(source);
        image.src = source;
        poster.setAttribute('aria-label', `Oynat: ${baslik}`);
        title.textContent = baslik;
        meta.textContent = `${kanalAdi} · ${durationText(sureSaniye)}`;
        renderVerse();
        renderShelf();
        body.hidden = false;
        if (ns.prefersReducedMotion()) return;
        body.classList.remove('is-changing');
        void body.offsetWidth;
        body.classList.add('is-changing');
    }

    // Ayet kutu açılana kadar sayfaya yazılmaz.
    function renderVerse() {
        const { box, ayah, arabic, meal, source } = state.elements;
        const { key, ayet } = state.item;
        const wrapped = isWrapped(readGifts()[key]);
        window.clearTimeout(state.openingTimer);
        state.openingTimer = 0;
        box.classList.remove('is-opening');
        ayah.classList.remove('is-revealed');
        box.hidden = !wrapped;
        ayah.hidden = wrapped;
        arabic.innerHTML = wrapped ? '' : ayet.ar.map(text => window.escapeHtml(text)).join(' <span aria-hidden="true">❁</span> ');
        meal.textContent = wrapped ? '' : ayet.meal;
        source.textContent = wrapped ? '' : ayet.kaynak;
    }

    function renderShelf() {
        const { shelf, shelfText, shelfCount } = state.elements;
        const list = giftList(state.items, readGifts());
        const waiting = list.filter(({ gift }) => isWrapped(gift)).length;
        shelf.hidden = !list.length;
        shelfText.textContent = waiting ? `${waiting} hediyeniz açılmayı bekliyor` : 'Tüm anlık tefekkürleriniz';
        shelfCount.textContent = `${collectedCount(list)} / ${state.items.length}`;
    }

    // --- Hediyeler ----------------------------------------------------------------------------

    // Hediye dokunulduğu anda kaydedilir; animasyon yarım kalsa da kişinindir.
    function openGift() {
        if (!state.item || state.openingTimer) return;
        const { box, ayah, shelf } = state.elements;
        const today = dayKey();
        writeGift(state.item.key, { gun: readGifts()[state.item.key]?.gun || today, acildi: today });
        // Bağlantıyla doğrudan gelindiyse üst çubuktaki düğmenin yazısı henüz açıktır; dönünce görünmesin (shared/page-header.js).
        document.getElementById('tefekkurDailyButton')?.classList.remove('is-labeled');
        const reveal = () => {
            renderVerse();
            renderShelf();
            ayah.focus({ preventScroll: true });
        };
        if (ns.prefersReducedMotion()) {
            reveal();
            return;
        }
        if (ns.canVibrate()) navigator.vibrate(15);
        box.classList.add('is-opening');
        state.openingTimer = window.setTimeout(() => {
            reveal();
            ayah.classList.add('is-revealed');
            shelf.classList.remove('is-bumped');
            void shelf.offsetWidth;
            shelf.classList.add('is-bumped');
        }, OPENING_MS);
    }

    function dayLabel(day) {
        if (day === dayKey()) return 'Bugün';
        return new Date(`${day}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' });
    }

    function giftImage(videoId) {
        const source = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
        return `<img class="${ns.fadeClass(source)}" src="${source}" alt="" loading="lazy">`;
    }

    function giftCard({ item, gift }) {
        const wrapped = isWrapped(gift);
        return `
            <li><button type="button" class="tefekkur-anlik-gift${wrapped ? ' is-wrapped' : ''}" data-gift="${item.key}"${item === state.item ? ' aria-current="true"' : ''}>
                <span class="tefekkur-anlik-gift-cover">
                    ${giftImage(item.videoId)}
                    ${wrapped ? '<i class="fa-solid fa-gift" aria-hidden="true"></i>' : ''}
                </span>
                <strong>${window.escapeHtml(item.baslik)}</strong>
                <small>${window.escapeHtml(wrapped ? 'Açılmayı bekliyor' : `${dayLabel(gift.gun)} · ${item.ayet.kaynak}`)}</small>
            </button></li>`;
    }

    // Yarının hediyesi: kapağı bulanık, adı gizli. Bugünkü henüz verilmediyse (paylaşılan bağlantıyla gelindiyse) gösterilmez.
    function tomorrowCard() {
        const record = readRecord();
        if (record?.gun !== dayKey()) return '';
        const { videoId } = pickToday(state.items, record, dayKey(new Date(Date.now() + 24 * 60 * 60 * 1000)));
        return `
            <li><button type="button" class="tefekkur-anlik-gift is-tomorrow" data-gift-tomorrow>
                <span class="tefekkur-anlik-gift-cover">
                    ${giftImage(videoId)}
                    <i class="fa-solid fa-question" aria-hidden="true"></i>
                </span>
                <strong>Yarının hediyesi</strong>
                <small role="status">Sizin için hazırlanıyor</small>
            </button></li>`;
    }

    function teaseTomorrow(card) {
        card.querySelector('small').textContent = 'Yarın uğrayın, birlikte açalım';
        card.classList.remove('is-teased');
        void card.offsetWidth;
        card.classList.add('is-teased');
    }

    // Seçilen hediye geçmişe yeni kayıt eklemez; geri tuşu yine geldiği yere döner.
    function selectGift(key) {
        if (key === state.item.key) return;
        const record = readRecord();
        const isToday = record?.key === key && record.gun === dayKey();
        ns.navigate({ view: 'anlik', bolum: SECTION, ...(!isToday && { mod: key }) }, { replace: true });
    }

    function progressHtml(count, total) {
        const text = count === total ? `${total} hediyenin hepsini topladınız` : `<strong>${count} / ${total}</strong> hediye topladınız`;
        return `
            <div class="tefekkur-anlik-progress">
                <span>${count ? text : 'İlk hediyenizi açarak koleksiyonunuza başlayın'}</span>
                <span class="tefekkur-anlik-progress-bar" aria-hidden="true"><span style="width: ${(count / total) * 100}%"></span></span>
            </div>`;
    }

    function openShelf() {
        const list = giftList(state.items, readGifts());
        const left = state.items.length - list.length;
        ns.openSheet({
            title: 'Hediyelerim',
            titleIcon: 'fa-solid fa-gift',
            className: 'is-index tefekkur-anlik-gifts',
            render(body, close) {
                body.innerHTML = `
                    ${progressHtml(collectedCount(list), state.items.length)}
                    <ul>${list.map(giftCard).join('')}${tomorrowCard()}</ul>
                    ${left ? `<p>Uğradığınız her gün yeni bir hediye gelir.</p>` : ''}`;
                body.addEventListener('click', event => {
                    const tomorrow = event.target.closest('[data-gift-tomorrow]');
                    if (tomorrow) teaseTomorrow(tomorrow);
                    const card = event.target.closest('[data-gift]');
                    if (!card) return;
                    close();
                    selectGift(card.dataset.gift);
                });
            }
        });
        // Yeniler sonda durduğu için uzun liste, ekrandaki hediyenin yerinden açılır.
        document.querySelector('.tefekkur-anlik-gifts [aria-current="true"]')?.scrollIntoView({ block: 'center' });
    }

    // --- Oynatma ------------------------------------------------------------------------------

    function play() {
        const { videoId } = state.item;
        state.elements.poster.classList.add('is-loading');
        if (player.exists()) {
            player.load(videoId, { autoplay: true });
        } else {
            player.ensure(videoId).catch(error => {
                console.warn('Anlık tefekkür oynatıcısı hazırlanamadı:', error);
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

    // Video bitince YouTube'un önerileri değil kapak görünür, göz ayete (ya da hediye kutusuna) çekilir.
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

    async function show(requested) {
        const { error, body, slot } = state.elements;
        const { autoplay } = state;
        state.autoplay = false;
        state.visible = true;
        error.hidden = true;
        if (!state.items.length) {
            body.hidden = true;
            slot.classList.add('is-waiting');
            try {
                await loadItems();
            } catch (reason) {
                console.warn('Anlık tefekkür alınamadı:', reason);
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
        return ns.navigate({ view: 'anlik', bolum: SECTION });
    }

    function shareCurrent() {
        const { key, baslik, ayet } = state.item;
        ns.share.shareLink({
            title: baslik,
            // Kutusu açılmamış hediyenin ayeti paylaşırken de görünmez.
            text: isWrapped(readGifts()[key]) ? baslik : `${baslik}\n\n“${ayet.meal}”\n${ayet.kaynak}`,
            url: `${window.location.origin}/tefekkur?${new URLSearchParams({ bolum: SECTION, mod: key })}`,
            label: 'Anlık tefekkür'
        });
    }

    ns.anlik = {
        SECTION,
        dayKey,
        durationText,
        giftList,
        isWrapped,
        isKey: value => typeof value === 'string' && KEY_PATTERN.test(value),
        pickToday,
        init() {
            const view = document.querySelector('.tefekkur-view[data-view="anlik"]');
            const find = name => view.querySelector(`[data-anlik="${name}"]`);
            state.elements = Object.fromEntries([
                'slot', 'poster', 'body', 'title', 'meta', 'verse', 'box', 'ayah', 'arabic', 'meal', 'source',
                'shelf', 'shelfText', 'shelfCount', 'error'
            ].map(name => [name, find(name)]));
            player.configure({ onState: handlePlayerState, onError: handlePlayerError });
            state.elements.poster.addEventListener('click', () => {
                if (state.item) play();
            });
            find('share').addEventListener('click', shareCurrent);
            state.elements.box.addEventListener('click', openGift);
            state.elements.shelf.addEventListener('click', openShelf);
            // Başka sekmede ya da cihazda açılan hediye (account-sync.js); sürmekte olan açılış bölünmez.
            window.addEventListener('storage', event => {
                if (event.key !== GIFTS_KEY || !state.item || state.openingTimer) return;
                renderVerse();
                renderShelf();
            });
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

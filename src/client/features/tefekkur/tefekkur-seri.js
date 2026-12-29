(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;

    // Sıralı seriler: İzle'deki video serileri (`kind: 'seri'` bölümler: Esmaül Hüsna, Siyer, Dört Halife, Kırmızı Asa), Dinle › Podcast,
    // Dinle › Risale-i Nur'un kitapları (`?bolum=risale-dinle&mod=<kitap>`; kitap listesi tefekkur-risale.js'tedir),
    // İzle › Yaratılış Mucizeleri'nin grupları (`?bolum=belgesel&mod=<grup>`; grup listesi tefekkur-belgesel.js'tedir) ve
    // İzle › İmanın Şartları (`?bolum=iman-sartlari&mod=<şart>`; seçim sayfası tefekkur-iman.js'tedir). Tek görünüm hepsine hizmet eder. Bölümler sırayla çalar, her seri kaldığı bölümde ve saniyede açılır.
    const STORAGE_KEY = 'rotakip:tefekkur-seri';
    const TAB_PATH = '/tefekkur';
    const VIDEOS_PATH = '/videolar';
    const LIBRARY_PATH = '/kitaplik';
    const SAVE_EVERY_MS = 5000;
    const TICK_EVERY_MS = 1000;
    const AUTO_NEXT_DELAY_MS = 3000;
    const ERROR_NEXT_DELAY_MS = 1500;
    const MAX_ERROR_STREAK = 3;
    // Her serinin ilk ekranda görünen küçük resimleri bölüme girilmeden hazırlanır.
    const PRELOADED_THUMBS = 4;
    // Mini oynatıcıdan açıldıktan hemen sonra gelebilecek istem dışı dokunuşlar yok sayılır.
    const OPEN_GUARD_MS = 500;
    // Türler: verinin adresi, oynatıcı (`players`), satır biçimi, varsa bölüm araması ve metinler. `izle` video serileri, `esma` Esmaül Hüsna videoları, `belgesel` belgesel grupları, `iman` İmanın Şartları, `pencere` Kâinat Kitabı'nın dersleri,
    // `dinle` Risale-i Nur kitapları, `podcast` Spotify'daki podcast'tir (sarma çubuğu yalnız ondadır: videoların
    // çubuğu kendi oynatıcısındadır, Spotify kartınınki telefonda kullanılamayacak kadar dardır).
    const TYPES = Object.freeze({
        izle: {
            url: '/video-serileri.json',
            player: 'youtube',
            rows: ns.seriRows.izle,
            progressTitle: 'İzlediğiniz bölümler',
            loadError: 'Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz video eklenmedi.',
            playError: 'Bu video şu an oynatılamıyor.',
            completed: label => `${label} serisini tamamladınız.`,
            resetMessage: label => `${label} serisinde izlediğiniz bölümlerin işaretleri ve kaldığınız yerler silinecek.`
        },
        esma: {
            url: '/esma-videolari.json',
            player: 'youtube',
            rows: ns.seriRows.izle,
            search: S.searchNames,
            searchHint: 'İsim ara (ad, numara ya da anlam)',
            noResult: 'Aradığınız isim bulunamadı.',
            unit: 'isim',
            progressTitle: 'İzlediğiniz isimler',
            loadError: 'Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz video eklenmedi.',
            playError: 'Bu video şu an oynatılamıyor.',
            completed: () => 'Bütün isimlerin videolarını izlediniz.',
            resetMessage: () => 'Esmaül Hüsna\'da izlediğiniz videoların işaretleri ve kaldığınız yerler silinecek.'
        },
        belgesel: {
            url: '/belgeseller.json',
            player: 'youtube',
            rows: ns.seriRows.izle,
            unit: 'video',
            progressTitle: 'İzlediğiniz videolar',
            loadError: 'Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz video eklenmedi.',
            playError: 'Bu video şu an oynatılamıyor.',
            completed: label => `${label}: bütün videoları izlediniz.`,
            resetMessage: label => `${label} grubunda izlediğiniz videoların işaretleri ve kaldığınız yerler silinecek.`
        },
        iman: {
            url: '/iman-sartlari.json',
            player: 'youtube',
            rows: ns.seriRows.izle,
            unit: 'video',
            progressTitle: 'İzlediğiniz videolar',
            loadError: 'Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz video eklenmedi.',
            playError: 'Bu video şu an oynatılamıyor.',
            completed: label => `${label}: bütün videoları izlediniz.`,
            resetMessage: label => `${label} bölümünde izlediğiniz videoların işaretleri ve kaldığınız yerler silinecek.`
        },
        pencere: {
            url: '/otuz-uc-pencere.json',
            player: 'youtube',
            rows: ns.seriRows.izle,
            unit: 'ders',
            progressTitle: 'İzlediğiniz dersler',
            loadError: 'Dersler yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz ders eklenmedi.',
            playError: 'Bu ders şu an oynatılamıyor.',
            completed: () => 'Pencere derslerinin hepsini izlediniz.',
            resetMessage: () => 'Pencere derslerinde izlediğiniz videoların işaretleri ve kaldığınız yerler silinecek.'
        },
        dinle: {
            url: '/risale-dinle.json',
            player: 'youtube',
            rows: ns.seriRows.dinle,
            search: S.searchItems,
            progressTitle: 'Dinlediğiniz bölümler',
            loadError: 'Bölümler yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz bölüm eklenmedi.',
            playError: 'Bu bölüm şu an oynatılamıyor.',
            completed: label => `${label} kitabını tamamladınız.`,
            resetMessage: label => `${label} kitabında dinlediğiniz bölümlerin işaretleri ve kaldığınız yerler silinecek.`
        },
        podcast: {
            url: '/api/tefekkur/podcast',
            player: 'spotify',
            rows: ns.seriRows.dinle,
            search: S.searchEpisodes,
            searchHint: 'Bölüm ara (ad ya da numara)',
            hasSeek: true,
            progressTitle: 'Dinlediğiniz bölümler',
            loadError: 'Bölümler yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
            empty: 'Henüz bölüm eklenmedi.',
            playError: 'Bölüm başlatılamadı. Tekrar deneyin ya da Spotify kartındaki oynat düğmesine dokunun.',
            completed: () => 'Bütün bölümleri dinlediniz.',
            resetMessage: () => 'Podcast\'te dinlediğiniz bölümlerin işaretleri ve kaldığınız yerler silinecek.'
        }
    });

    // Aynı anda yalnız biri kuruludur: öteki oynatıcıyı kullanan bir seri açılınca kapatılır (loadItem).
    const players = Object.freeze({
        youtube: ns.createStage({
            id: 'tefekkurSeriStage',
            className: 'is-seri',
            frameTitle: 'Video oynatıcısı',
            closeLabel: 'Videoyu kapat'
        }),
        spotify: ns.createStage({
            id: 'tefekkurPodcastStage',
            className: 'is-podcast',
            frameTitle: 'Spotify oynatıcısı',
            closeLabel: 'Podcast\'i kapat',
            engine: ns.spotifyEngine
        })
    });
    let player = players.youtube;

    // Alt listeleri olan bölümlerin türü.
    const MEMBER_TYPES = Object.freeze({ 'risale-dinle': 'dinle', belgesel: 'belgesel', 'iman-sartlari': 'iman', 'kainat-kitabi': 'pencere' });

    const state = {
        elements: null,
        // Türe göre yüklenen veri; liste önceden inmediyse istek bölüme girilince yapılır.
        sources: {
            izle: { data: null, promise: null, failed: false },
            esma: { data: null, promise: null, failed: false },
            belgesel: { data: null, promise: null, failed: false },
            iman: { data: null, promise: null, failed: false },
            pencere: { data: null, promise: null, failed: false },
            dinle: { data: null, promise: null, failed: false },
            podcast: { data: null, promise: null, failed: false }
        },
        // Sayfadaki bölüm araması; başka bir seri açılınca temizlenir.
        query: '',
        // Sarma çubuğu sürüklenirken çalan bölümün konumu çubuğu ezmez.
        scrubbing: false,
        // Önden indirilen küçük resimler (bellekte tutulur ki satır çizilirken hazır olsunlar).
        thumbs: [],
        store: S.emptyStore(),
        // Sayfada açık olan (en son açılan) seri.
        series: '',
        // Oynatıcıya yüklü bölüm.
        playing: { series: '', index: -1 },
        visible: false,
        // Bu oturumda video çalmaya başladı mı; başlamadıysa sayfadan çıkınca mini oynatıcı gösterilmez.
        started: false,
        // Yüklü video gerçekten çalmaya başladı mı (başlamadan konum kaydedilmez).
        trackStarted: false,
        advanceTimer: 0,
        saveTimer: 0,
        tickTimer: 0,
        errorStreak: 0,
        openedAt: 0
    };

    function queryElements() {
        return {
            view: document.querySelector('.tefekkur-view[data-view="seri"]'),
            heading: document.getElementById('tefekkurSeriTitle'),
            slot: document.getElementById('tefekkurSeriSlot'),
            title: document.getElementById('tefekkurSeriTrackTitle'),
            meta: document.getElementById('tefekkurSeriTrackMeta'),
            topic: document.getElementById('tefekkurSeriTrackTopic'),
            seek: document.getElementById('tefekkurSeriSeek'),
            share: document.getElementById('tefekkurSeriShare'),
            prev: document.getElementById('tefekkurSeriPrev'),
            toggle: document.getElementById('tefekkurSeriToggle'),
            next: document.getElementById('tefekkurSeriNext'),
            menu: document.getElementById('tefekkurSeriMenu'),
            progress: document.getElementById('tefekkurSeriProgress'),
            searchWrap: document.getElementById('tefekkurSeriSearchWrap'),
            search: document.getElementById('tefekkurSeriSearch'),
            list: document.getElementById('tefekkurSeriList'),
            noResult: document.getElementById('tefekkurSeriNoResult')
        };
    }

    // --- Kayıt (cihazda; girişli hesapta shared/account-sync.js hesaba eşitler) ---------------

    function loadStore() {
        try {
            state.store = S.normalizeStore(JSON.parse(ns.readStorage(STORAGE_KEY) || 'null'));
        } catch (_error) {
            state.store = S.emptyStore();
        }
    }

    function saveStore() {
        ns.writeStorage(STORAGE_KEY, JSON.stringify(state.store));
    }

    // Hesap eşitlemesi ya da başka sekme kaydı değiştirince yeniden okunur; bellekteki eski
    // durum yeni kaydın üstüne yazılmaz.
    window.addEventListener('storage', event => {
        if (event.key === STORAGE_KEY) loadStore();
    });

    function typeOf(series) {
        const parent = S.parentOf(series);
        if (parent) return MEMBER_TYPES[parent.section];
        return ns.findSection(series)?.tur || 'izle';
    }

    function dataOf(series) {
        return state.sources[typeOf(series)].data?.seriler?.[series] || null;
    }

    function itemsOf(series) {
        return dataOf(series)?.items || [];
    }

    // Bölümün altında yazan ad: videoda kanal (Esmaül Hüsna'da videodan videoya değişir), podcast'te podcast'in adı,
    // kitapta okuyan.
    function creditOf(series, item) {
        const data = dataOf(series);
        return (typeOf(series) === 'dinle' ? item.okuyan || data?.okuyan : item.kanalAdi || data?.kanalAdi) || '';
    }

    function labelOf(series) {
        const { bolum, mod } = S.routeOf(series);
        return (mod ? S.membersOf(bolum)[mod] : ns.findSection(bolum)?.label) || '';
    }

    function seriesState(series) {
        return S.ensureSeries(state.store, series);
    }

    function entryOf(series, videoId) {
        return seriesState(series)?.items[videoId] || null;
    }

    function currentItem() {
        return itemsOf(state.playing.series)[state.playing.index] || null;
    }

    function isLoaded(series, index) {
        return state.playing.series === series && state.playing.index === index;
    }

    function loadData(type) {
        const source = state.sources[type];
        if (!source.promise) {
            source.promise = ns.fetchJson(TYPES[type].url)
                .then(data => {
                    source.data = data && typeof data.seriler === 'object' ? data : { seriler: {} };
                    source.failed = false;
                    return source.data;
                })
                .catch(error => {
                    source.promise = null;
                    throw error;
                });
        }
        return source.promise;
    }

    function preloadThumbs() {
        if (state.thumbs.length > 0) return;
        state.thumbs = [state.sources.izle, state.sources.esma]
            .flatMap(source => Object.keys(source.data?.seriler || {}))
            .flatMap(series => itemsOf(series).slice(0, PRELOADED_THUMBS))
            .map(item => {
                const image = new Image();
                image.onload = () => ns.markImageLoaded(S.thumbUrl(item));
                image.src = S.thumbUrl(item);
                return image;
            });
    }

    // --- Çizim --------------------------------------------------------------------------------

    function renderAll() {
        state.elements.heading.textContent = labelOf(state.series);
        renderCurrent();
        renderProgress();
        renderList();
    }

    function paintSeek(seconds, duration) {
        const { seek } = state.elements;
        seek.style.setProperty('--seek', `${duration > 0 ? Math.min(100, (seconds / duration) * 100) : 0}%`);
        seek.querySelector('[data-time="current"]').textContent = P.formatTime(seconds);
        seek.querySelector('[data-time="duration"]').textContent = P.formatTime(duration);
    }

    function renderSeek() {
        const { seek } = state.elements;
        const { series } = state.playing;
        const item = state.series === series ? currentItem() : null;
        seek.hidden = !TYPES[typeOf(state.series)].hasSeek;
        if (seek.hidden || state.scrubbing) return;
        const duration = item ? player.duration() || item.sureSaniye : 0;
        const saved = item ? P.resumeSeconds(entryOf(series, item.videoId), item.sureSaniye) : 0;
        const seconds = player.isReady() && item ? player.currentTime() : saved;
        const range = seek.querySelector('input');
        range.disabled = !item;
        range.max = String(Math.floor(duration));
        range.value = String(Math.floor(seconds));
        range.setAttribute('aria-valuetext', `${P.formatTime(seconds)} / ${P.formatTime(duration)}`);
        paintSeek(seconds, duration);
    }

    /** Arapçası olan isimde başlık iki dillidir: Türkçesinin yanında Arapçası; her isim kendi satırındadır. */
    function renderTitle(title, item) {
        title.classList.toggle('is-bilingual', Boolean(item?.arapca));
        if (!item?.arapca) {
            title.textContent = item ? item.baslik : '';
            return;
        }
        title.replaceChildren(...S.namePairs(item).map(pair => {
            const row = document.createElement('span');
            const name = document.createElement('span');
            const arabic = document.createElement('span');
            row.className = 'tefekkur-seri-name';
            name.textContent = pair.name;
            arabic.className = 'tefekkur-seri-arabic';
            arabic.lang = 'ar';
            arabic.dir = 'rtl';
            arabic.textContent = pair.arabic;
            row.append(name, ' ', arabic);
            return row;
        }));
    }

    function renderCurrent() {
        const { title, meta, topic, share, prev, next } = state.elements;
        const { series, index } = state.playing;
        const item = currentItem();
        renderTitle(title, item);
        meta.textContent = item ? `${S.episodeLabel(item)} · ${creditOf(series, item)}` : '';
        topic.textContent = item ? S.topicOf(item) : '';
        player.setInfo(item ? item.baslik : '', item ? `${labelOf(series)} · ${S.episodeLabel(item)}` : '');
        share.disabled = !item;
        prev.disabled = !item || index <= 0;
        next.disabled = !item || index >= itemsOf(series).length - 1;
        renderToggle();
    }

    // Kitaplık okuyucusundaki "Dinle" düğmeleri (book-media.js) çalan kaydı buradan izler.
    function announceState() {
        window.dispatchEvent(new CustomEvent('rotakip:seri-state', {
            detail: { series: state.playing.series, videoId: (player.exists() && currentItem()?.videoId) || '', playing: player.isPlaying(), loading: player.isPendingPlay() }
        }));
    }

    function renderToggle() {
        const { toggle } = state.elements;
        announceState();
        const playing = player.isPlaying();
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.disabled = !currentItem();
        // Video beklerken kendi yükleniyor işaretini gösterir; Spotify kartında yoktur, düğmede gösterilir.
        const loading = player === players.spotify && player.state() === player.STATES.BUFFERING;
        toggle.querySelector('i').className = `fa-solid ${loading ? 'fa-spinner fa-spin' : playing ? 'fa-pause' : 'fa-play'}`;
        updateRow(state.playing.series, state.playing.index, player.isReady() && state.trackStarted ? player.currentTime() : undefined);
        renderSeek();
    }

    function renderProgress() {
        const { progress } = state.elements;
        const episodes = S.episodes(itemsOf(state.series));
        progress.hidden = episodes.length === 0;
        if (progress.hidden) return;
        const saved = seriesState(state.series)?.items || {};
        const total = S.unitCount(episodes);
        const done = S.unitCount(episodes.filter(item => saved[item.videoId]?.done === true));
        const percent = Math.round((done / total) * 100);
        const { progressTitle, unit = 'bölüm' } = TYPES[typeOf(state.series)];
        progress.innerHTML = `
            <div class="tefekkur-kuran-progress-head">
                <strong>${progressTitle}</strong>
                <span>${done} / ${total} ${unit}</span>
            </div>
            <div class="tefekkur-kuran-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${progressTitle}"><span style="width:${percent}%"></span></div>
        `;
    }

    // Satırın çizilecek hâli (tefekkur-seri-rows.js). `liveSeconds` çalan bölümün anlık konumudur; verilmezse kayıtlı
    // konum kullanılır.
    function rowOf(series, index, liveSeconds) {
        const item = itemsOf(series)[index];
        const entry = entryOf(series, item.videoId);
        const seconds = liveSeconds ?? entry?.t ?? 0;
        const current = isLoaded(series, index);
        return {
            item,
            index,
            seconds,
            ratio: P.partialRatio({ t: seconds }, item.sureSaniye),
            done: entry?.done === true,
            current,
            playing: current && player.isPlaying()
        };
    }

    function renderList() {
        const { list } = state.elements;
        const { series } = state;
        const type = typeOf(series);
        const items = itemsOf(series);
        const numbered = TYPES[type].rows === ns.seriRows.dinle;
        list.classList.toggle('tefekkur-ilahi-list', !numbered);
        list.classList.toggle('tefekkur-kuran-list', numbered);
        if (items.length === 0) {
            const { data, failed } = state.sources[type];
            delete list.dataset.series;
            if (failed) list.innerHTML = `<li class="tefekkur-ilahi-empty">${TYPES[type].loadError}<button type="button" class="tefekkur-seri-retry" data-seri-retry>Tekrar dene</button></li>`;
            else if (data) list.innerHTML = `<li class="tefekkur-ilahi-empty">${TYPES[type].empty}</li>`;
            else list.innerHTML = '<li class="tefekkur-ilahi-empty tefekkur-seri-loading">Yükleniyor…</li>';
        } else if (list.dataset.series === series) {
            // Aynı serinin satırları baştan kurulmaz; kurulsaydı bölüm değiştikçe küçük resimler gri yanıp sönerdi.
            items.forEach((_item, index) => refreshRow(series, index));
        } else {
            list.dataset.series = series;
            list.innerHTML = items.map((_item, index) => TYPES[type].rows.html(rowOf(series, index))).join('');
        }
        renderSearch();
    }

    // Arama yalnız kitaplarda, podcast'te ve Esmaül Hüsna'da vardır (bölümleri çoktur); uymayan satırlar gizlenir, liste yeniden kurulmaz.
    function renderSearch() {
        const { searchWrap, search, list, noResult } = state.elements;
        const items = itemsOf(state.series);
        const { search: find, searchHint, noResult: noResultText = 'Aradığınız bölüm bulunamadı.' } = TYPES[typeOf(state.series)];
        const searchable = Boolean(find) && items.length > 0;
        searchWrap.hidden = !searchable;
        if (search.value !== state.query) search.value = state.query;
        if (searchable) {
            search.placeholder = searchHint || (items.some(item => item.sayfa) ? 'Bölüm ara (ad ya da sayfa)' : 'Bölüm ara');
            search.setAttribute('aria-label', search.placeholder);
            noResult.textContent = noResultText;
        }
        const found = searchable && state.query.trim() ? new Set(find(items, state.query)) : null;
        noResult.hidden = !found || found.size > 0;
        if (items.length === 0) return;
        Array.from(list.children).forEach((row, index) => {
            row.hidden = Boolean(found) && !found.has(index);
        });
    }

    function rowElement(series, index) {
        const { list } = state.elements;
        return list.dataset.series === series ? list.querySelector(`[data-index="${index}"]`) : null;
    }

    // Yalnız ilgili satırın durumu güncellenir; küçük resim yeniden yüklenmez, kaydırma bozulmaz.
    function updateRow(series, index, liveSeconds) {
        const element = rowElement(series, index);
        if (element) TYPES[typeOf(series)].rows.update(element, rowOf(series, index, liveSeconds));
    }

    // Satırın durumuyla birlikte ekran okuyucuya verilen bilgileri günceller.
    function refreshRow(series, index) {
        const element = rowElement(series, index);
        if (!element) return;
        const { rows } = TYPES[typeOf(series)];
        const row = rowOf(series, index);
        rows.update(element, row);
        if (row.current) element.setAttribute('aria-current', 'true');
        else element.removeAttribute('aria-current');
        element.setAttribute('aria-label', `${row.item.baslik}, ${rows.status(row)}`);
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
            if (!state.trackStarted || !player.isReady()) return;
            updateRow(state.playing.series, state.playing.index, player.currentTime());
            renderSeek();
        }, TICK_EVERY_MS);
    }

    function savePosition() {
        const item = currentItem();
        if (!item || !state.trackStarted || !player.isReady()) return;
        const { series, index } = state.playing;
        const before = entryOf(series, item.videoId);
        const next = P.recordPosition(before, player.currentTime(), player.duration() || item.sureSaniye, Date.now());
        seriesState(series).items[item.videoId] = next;
        seriesState(series).current = item.videoId;
        saveStore();
        if (Boolean(before?.done) !== next.done) renderProgress();
        refreshRow(series, index);
    }

    // --- Çalma akışı --------------------------------------------------------------------------

    function clearAdvanceTimer() {
        window.clearTimeout(state.advanceTimer);
        state.advanceTimer = 0;
    }

    function scheduleAdvance(delay) {
        clearAdvanceTimer();
        state.advanceTimer = window.setTimeout(() => {
            const { series, index } = state.playing;
            if (index + 1 < itemsOf(series).length) playItem(series, index + 1);
        }, delay);
    }

    // Videoyu oynatıcıya yükler: `autoplay` ise çalar, değilse kaldığı saniyede hazır bekletir.
    function loadItem(series, index, { autoplay }) {
        clearAdvanceTimer();
        const item = itemsOf(series)[index];
        if (!item) return;
        const nextPlayer = players[TYPES[typeOf(series)].player];
        if (nextPlayer !== player) {
            player.destroy();
            player = nextPlayer;
        }
        state.playing = { series, index };
        state.trackStarted = false;
        const startSeconds = P.resumeSeconds(entryOf(series, item.videoId), item.sureSaniye);
        // Köşedeki mini oynatıcının ilerleme çizgisi serinin rengini alır.
        if (state.series === series) player.setColor(window.getComputedStyle(state.elements.view).getPropertyValue('--section-color').trim());
        if (player.exists()) {
            player.load(item.videoId, { autoplay, startSeconds });
        } else {
            player.ensure(item.videoId, { startSeconds })
                .catch(error => {
                    console.warn('Seri oynatıcısı hazırlanamadı:', error);
                    // Kullanıcı kapattıysa (dispose) çalan bölüm zaten temizlenmiştir.
                    if (player.exists() || !isLoaded(series, index)) return;
                    renderToggle();
                    if (autoplay) ns.toast(TYPES[typeOf(series)].playError, 'error');
                });
            if (autoplay) player.play();
            if (state.visible) player.attach(state.elements.slot);
        }
        renderAll();
    }

    function playItem(series, index) {
        savePosition();
        stopSaving();
        loadItem(series, index, { autoplay: true });
    }

    function togglePlayback() {
        clearAdvanceTimer();
        // Oynatıcı kurulamadıysa (bağlantı koptu) Oynat yeniden dener.
        if (!player.exists()) loadItem(state.playing.series, state.playing.index, { autoplay: true });
        else if (player.isPlaying()) player.pause();
        else player.play();
    }

    function step(offset) {
        const { series, index } = state.playing;
        const target = index + offset;
        if (target < 0 || target >= itemsOf(series).length) return;
        playItem(series, target);
    }

    function handleEnded() {
        stopSaving();
        const item = currentItem();
        if (!item) return;
        const { series, index } = state.playing;
        const items = itemsOf(series);
        const episodes = S.episodes(items);
        const isLast = index === items.length - 1;
        state.trackStarted = false;
        seriesState(series).items[item.videoId] = P.markCompleted(entryOf(series, item.videoId), Date.now());
        // Kaldığın yer bir sonraki bölüme geçer; seri bittiyse son bölüm kalır (açılışta baştan başlar).
        seriesState(series).current = items[index + 1]?.videoId || item.videoId;
        saveStore();
        renderProgress();
        updateRow(series, index);
        if (isLast && P.completedCount(episodes, seriesState(series)) === episodes.length) {
            ns.toast(TYPES[typeOf(series)].completed(labelOf(series)));
            return;
        }
        if (state.store.autoNext && !isLast) scheduleAdvance(AUTO_NEXT_DELAY_MS);
    }

    function handlePlayerState(code) {
        const { STATES } = player;
        renderToggle();
        if (code === STATES.PLAYING) {
            clearAdvanceTimer();
            state.errorStreak = 0;
            state.started = true;
            const item = currentItem();
            if (item && !state.trackStarted) {
                state.trackStarted = true;
                seriesState(state.playing.series).current = item.videoId;
                saveStore();
            }
            startSaving();
            // Tek ses kuralı: seri çalarken radyo susar; ilahi, Kur'an ve Videolar'ın mini oynatıcısı kapanır.
            if (ns.radio.activeKey()) ns.radio.stop();
            if (ns.ilahiPlayer.exists()) ns.ilahi?.dispose();
            ns.kuran?.dispose();
            ns.nurListe?.dispose();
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

    // Oynatılamayan video (kaldırılmış, gömmeye kapalı) bildirilir. Otomatik geçiş açıksa sıradakine geçilir; art arda
    // hatada durulur. Zamanında başlamayan bölüm (`timeout`: bağlantı ya da tarayıcı izni) ve henüz Oynat'a basılmamış
    // olan (`requested`) atlanmaz, yerinde bekler; yoksa sıradaki kendiliğinden çalmaya başlardı.
    function handlePlayerError(code, requested) {
        stopSaving();
        state.trackStarted = false;
        state.errorStreak += 1;
        ns.toast(TYPES[typeOf(state.playing.series)].playError, 'error');
        if (requested && code !== 'timeout' && state.store.autoNext && state.errorStreak < MAX_ERROR_STREAK) scheduleAdvance(ERROR_NEXT_DELAY_MS);
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    // Oynatıcı yoksa (radyo, ilahi ya da Kur'an başlatılınca da çağrılır) yapılacak bir şey yoktur.
    function dispose() {
        if (!player.exists()) return;
        clearAdvanceTimer();
        savePosition();
        stopSaving();
        player.destroy();
        state.playing = { series: '', index: -1 };
        state.started = false;
        state.trackStarted = false;
        state.errorStreak = 0;
        if (state.elements) renderAll();
    }

    function currentPath() {
        return window.location.pathname.replace(/\/$/, '');
    }

    function openFull() {
        state.openedAt = Date.now();
        const route = S.routeOf(state.playing.series || state.series);
        const params = new URLSearchParams({ bolum: route.bolum });
        if (route.mod) params.set('mod', route.mod);
        const url = `${TAB_PATH}?${params.toString()}`;
        // Kitap okurken açıldıysa sol üstteki ok kitaba döner (tefekkur-tab.js `ns.back`).
        const historyState = currentPath() === LIBRARY_PATH ? { rotakipTefekkur: true } : undefined;
        if (currentPath() === TAB_PATH) ns.navigate(route);
        else if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url, { historyState });
        else window.location.assign(url);
    }

    // Sayfadan ayrılınca: çalmaya başlamışsa köşede mini oynatıcı kalır, başlamamışsa kaldırılır.
    function hide() {
        state.visible = false;
        if (!player.exists()) return;
        savePosition();
        if (state.started) player.dock();
        else dispose();
    }

    function leaveTab() {
        if (currentPath() === VIDEOS_PATH) dispose();
        else hide();
    }

    // Oynatıcı serinin kaldığı bölümünde hazır bekler. Başka bir seri yüklüyse onun konumu kaydedilir ve bırakılır.
    function cueResume(series) {
        savePosition();
        stopSaving();
        const index = P.resumeIndex(itemsOf(series), seriesState(series));
        if (index === -1) {
            dispose();
            renderAll();
            return;
        }
        state.started = false;
        loadItem(series, index, { autoplay: false });
    }

    async function show(series) {
        const type = typeOf(series);
        if (state.series !== series) state.query = '';
        state.series = series;
        state.visible = true;
        renderAll();
        try {
            await loadData(type);
        } catch (error) {
            console.warn('Seri listesi alınamadı:', error);
            state.sources[type].failed = true;
            if (state.visible && state.series === series) renderList();
            return;
        }
        if (!state.visible || state.series !== series) return;
        if (!player.exists() || state.playing.series !== series) cueResume(series);
        else renderAll();
        if (player.exists()) player.attach(state.elements.slot);
    }

    // --- Risale-i Nur kitapları (tefekkur-risale.js), belgesel grupları (tefekkur-belgesel.js) ve İmanın Şartları (tefekkur-iman.js) ---

    // Bölümün alt listelerinin özeti. Kaydı olmayan için boş kayıt açılmaz; liste inmediyse bölüm sayısı 0'dır,
    // başlanıp başlanmadığı (`begun`) kayıttan yine bilinir.
    function members(section) {
        return Object.entries(S.membersOf(section)).map(([slug, baslik]) => {
            const series = S.memberSeries(section, slug);
            const saved = state.store.lists[series];
            const begun = Object.values(saved?.items || {}).some(entry => entry.done || entry.t > 0);
            return { slug, baslik, series, begun, ...S.summary(itemsOf(series), saved) };
        });
    }

    // Devam kartındaki kitap ya da grup: en son çalınan, bitmemiş olan (`heard`); yoksa sıradaki bitmemiş.
    // Bölüm listesi inmeden de bellidir, o zaman `item` boştur.
    function resumeMember(section) {
        const all = members(section);
        const open = all.filter(book => book.count === 0 || book.done < book.count);
        const latest = S.latestSeries(state.store, open.map(book => book.series));
        const book = open.find(({ series }) => series === latest) || open[0] || all[0];
        const items = itemsOf(book.series);
        const saved = state.store.lists[book.series];
        const item = items[P.resumeIndex(items, saved)] || null;
        return { ...book, heard: Boolean(latest), item, start: item ? P.resumeSeconds(saved?.items?.[item.videoId], item.sureSaniye) : 0 };
    }

    // Açık seriyi kaldığı yerden çalar (kitap ve grup listesindeki devam kartı).
    function playCurrent() {
        if (state.visible && currentItem() && !player.isPlaying()) togglePlayback();
    }

    // Serinin belli bir bölümünü açıp çalar (Kâinat Kitabı'nda pencerenin dersi, Esmaül Hüsna kartında ismin videosu).
    async function openItem(series, videoId) {
        seriesState(series).current = videoId;
        saveStore();
        await ns.navigate(S.routeOf(series));
        const index = itemsOf(series).findIndex(item => item.videoId === videoId);
        if (index === -1 || !state.visible || state.series !== series) return;
        if (!isLoaded(series, index)) playItem(series, index);
        else if (!player.isPlaying()) togglePlayback();
    }

    // Kitap okurken bölümün sesli okuması (`videoIds`: bölümün parçaları): seri sayfası açılmaz, kayıt köşedeki mini
    // oynatıcıda çalar; oynatıcı ses başlayınca sağ kenara çekilir. Bölüm zaten yüklüyse duraklatır ya da sürdürür. Yarım kalan parçadan, yoksa dinlenmemiş ilk
    // parçadan, hepsi dinlendiyse baştan başlar.
    async function listen(series, videoIds) {
        if (state.playing.series === series && videoIds.includes(currentItem()?.videoId)) {
            // Oynatıcı kurulamamışsa bu, baştan başlatmadır.
            const tuck = !player.exists();
            togglePlayback();
            if (!state.visible) player.dock({ tuck });
            return;
        }
        await loadData(typeOf(series));
        const items = itemsOf(series);
        const parts = videoIds.filter(videoId => items.some(item => item.videoId === videoId));
        if (parts.length === 0) throw new Error('Bölümün kaydı bulunamadı');
        const open = parts.filter(videoId => !entryOf(series, videoId)?.done);
        const started = open.filter(videoId => entryOf(series, videoId)?.t > 0)
            .sort((left, right) => entryOf(series, right).at - entryOf(series, left).at);
        const target = started[0] || open[0] || parts[0];
        state.series = series;
        state.query = '';
        playItem(series, items.findIndex(item => item.videoId === target));
        if (!state.visible) player.dock({ tuck: true });
    }

    // --- Menü ve paylaşım ---------------------------------------------------------------------

    function shareCurrent() {
        const item = currentItem();
        if (!item) return;
        const label = labelOf(state.playing.series);
        ns.share.shareLink({
            title: item.baslik,
            text: `${label} · ${S.episodeLabel(item)}: ${item.baslik}`,
            url: S.itemUrl(item, TYPES[typeOf(state.playing.series)].player),
            label
        });
    }

    async function resetSeries(series) {
        const confirmed = await ns.confirmDialog({
            title: 'İlerlemeyi sıfırla',
            message: TYPES[typeOf(series)].resetMessage(labelOf(series)),
            confirmLabel: 'Sıfırla'
        });
        if (!confirmed) return;
        state.store.lists[series] = P.emptyList();
        saveStore();
        if (!state.started && state.visible) cueResume(series);
        else renderAll();
        ns.toast('İlerleme sıfırlandı');
    }

    // Esmaül Hüsna'nın okuma kartları (`esma` bölümü) çalan ismin kartından açılır.
    function openNameCards() {
        const item = currentItem();
        if (item) ns.slider.focusNext(`esma:${item.no}`);
        ns.navigate({ view: 'slider', bolum: 'esma' });
    }

    function openMenuSheet() {
        const { series } = state;
        ns.openSheet({
            title: labelOf(series),
            labelId: 'tefekkurSeriMenuTitle',
            render(body, close) {
                const { autoNext } = state.store;
                body.innerHTML = `
                    <div class="tefekkur-share-options">
                        ${typeOf(series) === 'esma' ? '<button type="button" data-action="cards"><i class="fa-solid fa-book-open" aria-hidden="true"></i>İsimleri kartlardan oku</button>' : ''}
                        <button type="button" data-action="auto-next" role="switch" aria-checked="${autoNext}"><i class="fa-solid ${autoNext ? 'fa-toggle-on' : 'fa-toggle-off'}" aria-hidden="true"></i>Bitince sıradakine geç</button>
                        <button type="button" data-action="reset"${S.hasProgress(seriesState(series)) ? '' : ' disabled'}><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>İlerlemeyi sıfırla</button>
                    </div>
                `;
                body.addEventListener('click', event => {
                    const action = event.target.closest('[data-action]')?.dataset.action;
                    if (!action) return;
                    close();
                    if (action === 'cards') {
                        openNameCards();
                        return;
                    }
                    if (action === 'reset') {
                        resetSeries(series);
                        return;
                    }
                    state.store.autoNext = !state.store.autoNext;
                    saveStore();
                    ns.toast(state.store.autoNext ? 'Bitince sıradaki bölüm açılacak' : 'Bitince oynatma duracak');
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
        if (event.target.closest('[data-seri-retry]')) {
            state.sources[typeOf(state.series)].failed = false;
            show(state.series);
            return;
        }
        const row = event.target.closest('[data-index]');
        if (!row) return;
        const index = Number(row.dataset.index);
        // Çalan satıra dokunmak duraklatır/sürdürür; başka satır o bölümü kaldığı yerden açar.
        if (isLoaded(state.series, index) && player.exists()) togglePlayback();
        else playItem(state.series, index);
        window.scrollTo({ top: 0, behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    function bindEvents() {
        const { prev, toggle, next, seek, share, menu, search, list } = state.elements;
        prev.addEventListener('click', guarded(() => step(-1)));
        next.addEventListener('click', guarded(() => step(1)));
        toggle.addEventListener('click', guarded(togglePlayback));
        share.addEventListener('click', guarded(shareCurrent));
        menu.addEventListener('click', openMenuSheet);
        // Sürüklerken yalnız süre yazısı ve dolgu değişir; bırakılınca bölüm o saniyeye sarılır.
        const range = seek.querySelector('input');
        range.addEventListener('input', () => {
            state.scrubbing = true;
            paintSeek(Number(range.value), Number(range.max));
        });
        range.addEventListener('change', () => {
            state.scrubbing = false;
            player.seekTo(Number(range.value));
            savePosition();
            renderSeek();
        });
        range.addEventListener('pointercancel', () => {
            state.scrubbing = false;
            renderSeek();
        });
        search.addEventListener('input', () => {
            state.query = search.value;
            renderSearch();
        });
        list.addEventListener('click', guarded(handleListClick));
        // Videolar sekmesine (başka bir sekmeden de olsa) geçilince oynatıcı yok edilir.
        window.addEventListener('rotakip:primary-content-ready', () => {
            if (currentPath() === VIDEOS_PATH) dispose();
        });
        window.addEventListener('pagehide', savePosition);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') savePosition();
        });
    }

    ns.seri = {
        STORAGE_KEY,
        init() {
            state.elements = queryElements();
            loadStore();
            Object.values(players).forEach(stage => stage.configure({
                onState: handlePlayerState,
                onError: handlePlayerError,
                onMiniToggle: togglePlayback,
                onMiniClose: dispose,
                onMiniOpen: openFull
            }));
            bindEvents();
            // Video serilerinin listesi küçüktür (4 KB); sekme açılır açılmaz istenir ki bölüme girildiğinde beklenmesin.
            // Kitapların listesi (96 KB) boşta kalınca iner (tefekkur-tab.js prepareContent).
            loadData('izle').catch(() => null);
        },
        show,
        hide,
        leaveTab,
        dispose,
        books: () => members('risale-dinle'),
        resumeBook: () => resumeMember('risale-dinle'),
        groups: () => members('belgesel'),
        resumeGroup: () => resumeMember('belgesel'),
        tenets: () => members('iman-sartlari'),
        resumeTenet: () => resumeMember('iman-sartlari'),
        // Grubun kapağı veride seçilen, yoksa ilk videosunun küçük resmidir; liste inmediyse boştur.
        channelOf: series => dataOf(series)?.kanalAdi || '',
        coverColorOf: series => dataOf(series)?.renk || '',
        coverOf(series) {
            const videoId = dataOf(series)?.kapak || itemsOf(series)[0]?.videoId;
            return videoId ? S.thumbUrl({ videoId }) : '';
        },
        playCurrent,
        openItem,
        listen,
        // Kâinat Kitabı'nın metni ile dersleri aynı dosyadadır.
        loadWindows() {
            return loadData('pencere');
        },
        loadBooks() {
            return loadData('dinle');
        },
        loadGroups() {
            return loadData('belgesel');
        },
        loadTenets() {
            return loadData('iman');
        },
        preload() {
            return Promise.all([
                Promise.all([loadData('izle'), loadData('esma')]).then(preloadThumbs),
                loadData('podcast')
            ]).catch(() => null);
        }
    };
})();

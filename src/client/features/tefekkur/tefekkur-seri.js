(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;

    // Sıralı video serileri (`kind: 'seri'` bölümler: Siyer, Dört Halife). Tek görünüm ve tek oynatıcı bütün serilere
    // hizmet eder; hangi serinin açık olduğu `?bolum=` ile belirlenir. Bölümler sırayla izlenir, her seri kaldığı
    // bölümde ve saniyede açılır.
    const STORAGE_KEY = 'rotakip:tefekkur-seri';
    const DATA_URL = '/video-serileri.json';
    const TAB_PATH = '/tefekkur';
    const VIDEOS_PATH = '/videolar';
    const SAVE_EVERY_MS = 5000;
    const TICK_EVERY_MS = 1000;
    const AUTO_NEXT_DELAY_MS = 3000;
    const ERROR_NEXT_DELAY_MS = 1500;
    const MAX_ERROR_STREAK = 3;
    // Her serinin ilk ekranda görünen küçük resimleri bölüme girilmeden hazırlanır.
    const PRELOADED_THUMBS = 4;
    // Mini oynatıcıdan açıldıktan hemen sonra gelebilecek istem dışı dokunuşlar yok sayılır.
    const OPEN_GUARD_MS = 500;

    const player = ns.createYoutubeStage({
        id: 'tefekkurSeriStage',
        className: 'is-seri',
        frameTitle: 'Video oynatıcısı',
        closeLabel: 'Videoyu kapat'
    });

    const state = {
        elements: null,
        data: null,
        loadPromise: null,
        loadFailed: false,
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
            share: document.getElementById('tefekkurSeriShare'),
            prev: document.getElementById('tefekkurSeriPrev'),
            toggle: document.getElementById('tefekkurSeriToggle'),
            next: document.getElementById('tefekkurSeriNext'),
            menu: document.getElementById('tefekkurSeriMenu'),
            progress: document.getElementById('tefekkurSeriProgress'),
            list: document.getElementById('tefekkurSeriList')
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

    function itemsOf(series) {
        return state.data?.seriler?.[series]?.items || [];
    }

    function channelOf(series) {
        return state.data?.seriler?.[series]?.kanalAdi || '';
    }

    function labelOf(series) {
        return ns.findSection(series)?.label || '';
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

    function loadData() {
        if (!state.loadPromise) {
            state.loadPromise = ns.fetchJson(DATA_URL)
                .then(data => {
                    state.data = data && typeof data.seriler === 'object' ? data : { seriler: {} };
                    state.loadFailed = false;
                    return state.data;
                })
                .catch(error => {
                    state.loadPromise = null;
                    throw error;
                });
        }
        return state.loadPromise;
    }

    function thumbUrl(item) {
        return `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/mqdefault.jpg`;
    }

    function preloadThumbs() {
        if (state.thumbs.length > 0) return;
        state.thumbs = Object.keys(state.data.seriler)
            .flatMap(series => itemsOf(series).slice(0, PRELOADED_THUMBS))
            .map(item => {
                const image = new Image();
                image.src = thumbUrl(item);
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

    function renderCurrent() {
        const { title, meta, topic, share, prev, next } = state.elements;
        const { series, index } = state.playing;
        const item = currentItem();
        title.textContent = item ? item.baslik : '';
        meta.textContent = item ? `${S.episodeLabel(item)} · ${channelOf(series)}` : '';
        topic.textContent = item?.konu || '';
        player.setInfo(item ? item.baslik : '', item ? `${labelOf(series)} · ${S.episodeLabel(item)}` : '');
        share.disabled = !item;
        prev.disabled = !item || index <= 0;
        next.disabled = !item || index >= itemsOf(series).length - 1;
        renderToggle();
    }

    function setIcon(element, icon) {
        element.className = `fa-solid ${icon}`;
    }

    function renderToggle() {
        const { toggle, list } = state.elements;
        const playing = player.isPlaying();
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.disabled = !currentItem();
        setIcon(toggle.querySelector('i'), playing ? 'fa-pause' : 'fa-play');
        const icon = list.querySelector('.tefekkur-ilahi-row.is-current .tefekkur-ilahi-thumb i');
        if (icon) setIcon(icon, playing ? 'fa-pause' : 'fa-play');
    }

    function renderProgress() {
        const { progress } = state.elements;
        const episodes = S.episodes(itemsOf(state.series));
        progress.hidden = episodes.length === 0;
        if (progress.hidden) return;
        const done = P.completedCount(episodes, seriesState(state.series));
        const percent = Math.round((done / episodes.length) * 100);
        progress.innerHTML = `
            <div class="tefekkur-kuran-progress-head">
                <strong>İzlediğiniz bölümler</strong>
                <span>${done} / ${episodes.length} bölüm</span>
            </div>
            <div class="tefekkur-kuran-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${episodes.length}" aria-valuenow="${done}" aria-label="İzlediğiniz bölümler"><span style="width:${percent}%"></span></div>
        `;
    }

    // Satırın alt metni: "4. Bölüm", yarıda kalanda "4. Bölüm · 12:34 / 48:38 · %25", bitende "4. Bölüm · İzlendi".
    // `liveSeconds` çalan videonun anlık konumudur; verilmezse kayıtlı konum kullanılır.
    function rowStatus(series, item, liveSeconds) {
        const entry = entryOf(series, item.videoId);
        const seconds = liveSeconds ?? entry?.t ?? 0;
        const ratio = P.partialRatio({ t: seconds }, item.sureSaniye);
        let text = S.episodeLabel(item);
        // Dar ekranda satır yalnız bölüm adından sonra bölünür; süre ve yüzde bir arada kalır.
        if (ratio > 0) text += ` · ${P.formatPartial(seconds, item.sureSaniye).replace(/ /g, '\u00a0')}`;
        else if (entry?.done) text += ' · İzlendi';
        return { done: entry?.done === true, ratio, text };
    }

    function barWidth(ratio) {
        return `${Math.max(2, Math.round(ratio * 100))}%`;
    }

    function rowInner(series, item, index) {
        const { done, ratio, text } = rowStatus(series, item);
        const playing = isLoaded(series, index) && player.isPlaying();
        return `
            <span class="tefekkur-ilahi-thumb">
                <img src="${thumbUrl(item)}" alt="">
                <i class="fa-solid ${playing ? 'fa-pause' : 'fa-play'}" aria-hidden="true"></i>
                <em>${P.formatTime(item.sureSaniye)}</em>
                <span class="tefekkur-seri-row-bar" aria-hidden="true"${ratio > 0 ? '' : ' hidden'}><span style="width:${barWidth(ratio)}"></span></span>
            </span>
            <span class="tefekkur-ilahi-row-text">
                <strong>${window.escapeHtml(item.baslik)}</strong>
                <small>${done ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>' : ''}<span>${text}</span></small>
            </span>
        `;
    }

    function rowLabel(series, item) {
        return `${item.baslik}, ${rowStatus(series, item).text}`;
    }

    function rowHtml(series, item, index) {
        const current = isLoaded(series, index);
        return `<li class="tefekkur-ilahi-item"><button type="button" class="tefekkur-ilahi-row${current ? ' is-current' : ''}" data-index="${index}"${current ? ' aria-current="true"' : ''} aria-label="${window.escapeHtml(rowLabel(series, item))}">${rowInner(series, item, index)}</button></li>`;
    }

    function renderList() {
        const { list } = state.elements;
        const { series } = state;
        const items = itemsOf(series);
        if (items.length === 0) {
            delete list.dataset.series;
            if (state.loadFailed) list.innerHTML = '<li class="tefekkur-ilahi-empty">Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.<button type="button" class="tefekkur-seri-retry" data-seri-retry>Tekrar dene</button></li>';
            else if (state.data) list.innerHTML = '<li class="tefekkur-ilahi-empty">Henüz video eklenmedi.</li>';
            else list.innerHTML = '<li class="tefekkur-ilahi-empty tefekkur-seri-loading">Yükleniyor…</li>';
            return;
        }
        // Aynı serinin satırları baştan kurulmaz; kurulsaydı bölüm değiştikçe küçük resimler gri yanıp sönerdi.
        if (list.dataset.series === series) {
            items.forEach((_item, index) => refreshRow(series, index));
            return;
        }
        list.dataset.series = series;
        list.innerHTML = items.map((item, index) => rowHtml(series, item, index)).join('');
    }

    function rowElement(series, index) {
        if (series !== state.series) return null;
        return state.elements.list.querySelector(`.tefekkur-ilahi-row[data-index="${index}"]`);
    }

    // Yalnız ilgili satırın durumu güncellenir; küçük resim yeniden yüklenmez, kaydırma bozulmaz.
    function updateRow(series, index, liveSeconds) {
        const row = rowElement(series, index);
        const item = itemsOf(series)[index];
        if (!row || !item) return;
        const { done, ratio, text } = rowStatus(series, item, liveSeconds);
        const label = row.querySelector('small');
        const labelText = label.querySelector('span');
        if (labelText.textContent !== text) labelText.textContent = text;
        const check = label.querySelector('i');
        if (done && !check) label.insertAdjacentHTML('afterbegin', '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>');
        else if (!done && check) check.remove();
        const bar = row.querySelector('.tefekkur-seri-row-bar');
        bar.hidden = !(ratio > 0);
        bar.firstElementChild.style.width = barWidth(ratio);
    }

    // Satırın durumuyla birlikte "çalan bölüm" vurgusunu, simgesini ve ekran okuyucu metnini günceller.
    function refreshRow(series, index) {
        const row = rowElement(series, index);
        const current = isLoaded(series, index);
        row.classList.toggle('is-current', current);
        if (current) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
        row.setAttribute('aria-label', rowLabel(series, itemsOf(series)[index]));
        setIcon(row.querySelector('.tefekkur-ilahi-thumb i'), current && player.isPlaying() ? 'fa-pause' : 'fa-play');
        updateRow(series, index);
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
        updateRow(series, index);
        rowElement(series, index)?.setAttribute('aria-label', rowLabel(series, item));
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
        state.playing = { series, index };
        state.trackStarted = false;
        const startSeconds = P.resumeSeconds(entryOf(series, item.videoId), item.sureSaniye);
        // Köşedeki mini oynatıcının ilerleme çizgisi serinin rengini alır.
        if (state.series === series) player.setColor(window.getComputedStyle(state.elements.view).getPropertyValue('--section-color').trim());
        if (player.exists()) {
            player.load(item.videoId, { autoplay, startSeconds });
        } else {
            player.ensure(item.videoId, { startSeconds })
                .catch(error => console.warn('Seri oynatıcısı hazırlanamadı:', error));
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
            ns.toast(`${labelOf(series)} serisini tamamladınız.`);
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
            window.RoTaKipVideoMini?.close();
        } else if (code === STATES.PAUSED) {
            savePosition();
            stopSaving();
        } else if (code === STATES.ENDED) {
            handleEnded();
        }
    }

    // Oynatılamayan video (kaldırılmış, gömmeye kapalı) bildirilir. Otomatik geçiş açıksa sıradakine geçilir; art arda
    // hatada durulur.
    function handlePlayerError() {
        stopSaving();
        state.trackStarted = false;
        state.errorStreak += 1;
        ns.toast('Bu video şu an oynatılamıyor.', 'error');
        if (state.store.autoNext && state.errorStreak < MAX_ERROR_STREAK) scheduleAdvance(ERROR_NEXT_DELAY_MS);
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
        const series = state.playing.series || state.series;
        const url = `${TAB_PATH}?${new URLSearchParams({ bolum: series }).toString()}`;
        if (currentPath() === TAB_PATH) ns.navigate({ view: 'seri', bolum: series });
        else if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url);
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
        state.series = series;
        state.visible = true;
        renderAll();
        try {
            await loadData();
        } catch (error) {
            console.warn('Video serileri alınamadı:', error);
            state.loadFailed = true;
            renderList();
            return;
        }
        if (!state.visible || state.series !== series) return;
        if (!player.exists() || state.playing.series !== series) cueResume(series);
        else renderAll();
        if (player.exists()) player.attach(state.elements.slot);
    }

    // --- Menü ve paylaşım ---------------------------------------------------------------------

    function shareCurrent() {
        const item = currentItem();
        if (!item) return;
        const label = labelOf(state.playing.series);
        ns.share.shareLink({
            title: item.baslik,
            text: `${label} · ${S.episodeLabel(item)}: ${item.baslik}`,
            url: `https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`,
            label
        });
    }

    async function resetSeries(series) {
        const confirmed = await ns.confirmDialog({
            title: 'İlerlemeyi sıfırla',
            message: `${labelOf(series)} serisinde izlediğiniz bölümlerin işaretleri ve kaldığınız yerler silinecek.`,
            confirmLabel: 'Sıfırla'
        });
        if (!confirmed) return;
        state.store.lists[series] = P.emptyList();
        saveStore();
        if (!state.started && state.visible) cueResume(series);
        else renderAll();
        ns.toast('İlerleme sıfırlandı');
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
                        <button type="button" data-action="auto-next" role="switch" aria-checked="${autoNext}"><i class="fa-solid ${autoNext ? 'fa-toggle-on' : 'fa-toggle-off'}" aria-hidden="true"></i>Bitince sıradakine geç</button>
                        <button type="button" data-action="reset"${S.hasProgress(seriesState(series)) ? '' : ' disabled'}><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>İlerlemeyi sıfırla</button>
                    </div>
                `;
                body.addEventListener('click', event => {
                    const action = event.target.closest('[data-action]')?.dataset.action;
                    if (!action) return;
                    close();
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
            state.loadFailed = false;
            show(state.series);
            return;
        }
        const row = event.target.closest('.tefekkur-ilahi-row');
        if (!row) return;
        const index = Number(row.dataset.index);
        // Çalan satıra dokunmak duraklatır/sürdürür; başka satır o bölümü kaldığı yerden açar.
        if (isLoaded(state.series, index) && player.exists()) togglePlayback();
        else playItem(state.series, index);
        window.scrollTo({ top: 0, behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    function bindEvents() {
        const { prev, toggle, next, share, menu, list } = state.elements;
        prev.addEventListener('click', guarded(() => step(-1)));
        next.addEventListener('click', guarded(() => step(1)));
        toggle.addEventListener('click', guarded(togglePlayback));
        share.addEventListener('click', guarded(shareCurrent));
        menu.addEventListener('click', openMenuSheet);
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
            // Liste küçüktür (4 KB); sekme açılır açılmaz istenir ki bölüme girildiğinde beklenmesin.
            loadData().catch(() => null);
        },
        show,
        hide,
        leaveTab,
        dispose,
        preload() {
            return loadData().then(preloadThumbs).catch(() => null);
        }
    };
})();

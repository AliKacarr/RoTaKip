(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const STORAGE_KEY = 'rotakip:tefekkur-kuran';
    const DATA_URL = '/kuran-videolari.json';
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

    // Tür başına sabit metinler; anahtarlar `?mod=` değerleridir (okuyucu listeleri de kendi türünün metnini kullanır).
    const LIST_TEXT = Object.freeze({
        sure: {
            unit: 'sure',
            progressTitle: 'Dinlediğiniz sureler',
            resetLabel: 'Sure ilerlemesini sıfırla',
            resetMessage: 'Dinlediğiniz surelerin işaretleri ve kaldığınız yerler silinecek.',
            empty: 'Aradığınız sure bulunamadı.',
            meta: item => `${item.no}. sure`
        },
        cuz: {
            unit: 'cüz',
            progressTitle: 'Hatim ilerlemesi',
            resetLabel: 'Hatmi baştan başlat',
            resetMessage: 'Tamamladığınız cüzlerin işaretleri ve kaldığınız yerler silinecek; hatim 1. cüzden yeniden başlar.',
            empty: 'Listede cüz yok.',
            meta: () => 'Hatim'
        }
    });

    const PLAY_ERROR = 'Bu video şu an oynatılamıyor.';
    const SAVED_EMPTY = 'Henüz kaydettiğiniz bir sure ya da cüz yok. Çalan videonun yanındaki işarete dokunarak ekleyebilirsiniz.';

    const player = ns.createStage({
        id: 'tefekkurKuranStage',
        className: 'is-kuran',
        frameTitle: 'Kur\'an-ı Kerim oynatıcısı',
        closeLabel: 'Kur\'an oynatıcısını kapat'
    });

    const state = {
        elements: null,
        data: null,
        loadPromise: null,
        loadFailed: false,
        store: P.emptyStore(),
        // Altta gösterilen liste anahtarı ('sure', 'cuz' ya da bir okuyucu listesi: 'sure-muaiqly'…);
        // oynatıcıdaki video başka listeden olabilir.
        listView: 'sure',
        query: '',
        // Kaydedilenler görünümü açık mı; değilse seçili sure / cüz listesi görünür.
        savedView: false,
        // Canlı yayındayken Kaydedilenler sekmesine dokunuldu; sayfa o görünümle açılır.
        savedOnShow: false,
        // Görünür kılınan son sekme düğmesi (`revealActiveTab`).
        shownTab: null,
        // Oynatıcıya yüklü video.
        playing: { list: '', index: -1 },
        visible: false,
        // Bu oturumda bir video çalmaya başladı mı; başlamadıysa sayfadan çıkınca mini oynatıcı gösterilmez.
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
            view: document.querySelector('.tefekkur-view[data-view="kuran"]'),
            slot: document.getElementById('tefekkurKuranSlot'),
            title: document.getElementById('tefekkurKuranTrackTitle'),
            meta: document.getElementById('tefekkurKuranTrackMeta'),
            reciter: document.getElementById('tefekkurKuranReciter'),
            reciterName: document.getElementById('tefekkurKuranReciterName'),
            save: document.getElementById('tefekkurKuranSave'),
            prev: document.getElementById('tefekkurKuranPrev'),
            toggle: document.getElementById('tefekkurKuranToggle'),
            next: document.getElementById('tefekkurKuranNext'),
            menu: document.getElementById('tefekkurKuranMenu'),
            tabs: document.querySelector('.tefekkur-kuran-tabs'),
            progress: document.getElementById('tefekkurKuranProgress'),
            resume: document.getElementById('tefekkurKuranResume'),
            searchWrap: document.getElementById('tefekkurKuranSearchWrap'),
            search: document.getElementById('tefekkurKuranSearch'),
            list: document.getElementById('tefekkurKuranList')
        };
    }

    // --- Kayıt (cihazda; girişli hesapta shared/account-sync.js hesaba eşitler) ---------------

    function loadStore() {
        try {
            state.store = P.normalizeStore(JSON.parse(ns.readStorage(STORAGE_KEY) || 'null'));
        } catch (_error) {
            state.store = P.emptyStore();
        }
        state.listView = state.store.list;
    }

    function saveStore() {
        ns.writeStorage(STORAGE_KEY, JSON.stringify(state.store));
    }

    // Hesap eşitlemesi ya da başka sekme kaydı değiştirince yeniden okunur; bellekteki eski
    // durum yeni kaydın üstüne yazılmaz.
    window.addEventListener('storage', event => {
        if (event.key === STORAGE_KEY) loadStore();
    });

    function itemsOf(list) {
        return state.data?.listeler?.[list]?.items || [];
    }

    // Listenin okuyucusu (Diyanet Dijital, Mahir al-Muaiqly…).
    function reciterNameOf(list) {
        const data = state.data?.listeler?.[list];
        return data?.okuyucu || data?.kanalAdi || '';
    }

    function textOf(list) {
        return LIST_TEXT[P.kindOf(list)] || LIST_TEXT.sure;
    }

    // Türün gösterilecek listesi: seçili okuyucu (veri yüklüyse var olan), yoksa türün varsayılanı.
    function listOfKind(kind) {
        return P.resolveList(kind, state.store, state.data?.listeler);
    }

    function listState(list) {
        return P.ensureList(state.store, list);
    }

    function entryOf(list, videoId) {
        return listState(list)?.items[videoId] || null;
    }

    function isSaved(list, videoId) {
        return P.isSaved(listState(list), videoId);
    }

    function savedEntries() {
        return P.savedEntries(state.data?.listeler, state.store);
    }

    function currentItem() {
        return itemsOf(state.playing.list)[state.playing.index] || null;
    }

    function resumeStart(list, item) {
        return item ? P.resumeSeconds(entryOf(list, item.videoId), item.sureSaniye) : 0;
    }

    function loadData() {
        if (!state.loadPromise) {
            state.loadPromise = ns.fetchJson(DATA_URL)
                .then(data => {
                    state.data = data && typeof data.listeler === 'object' ? data : { listeler: {} };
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

    // --- Çizim --------------------------------------------------------------------------------

    function renderAll() {
        renderCurrent();
        renderTabs();
        renderProgress();
        renderResume();
        renderList();
    }

    function renderCurrent() {
        const { title, meta, prev, next } = state.elements;
        const item = currentItem();
        renderSaveButton(item);
        renderReciter();
        const list = state.playing.list;
        title.textContent = item ? item.baslik : (state.data ? '' : 'Kur\'an-ı Kerim');
        meta.replaceChildren();
        // Okuyucunun adı yandaki düğmede yazar; düğme gizliyse (tek okuyucu) bu satırda gösterilir.
        if (item) {
            meta.append(state.elements.reciter.hidden ? `${textOf(list).meta(item)} · ${reciterNameOf(list)}` : textOf(list).meta(item));
        }
        player.setInfo(item ? item.baslik : '', item ? reciterNameOf(list) : 'Kur\'an-ı Kerim');
        prev.disabled = !item || state.playing.index <= 0;
        next.disabled = !item || state.playing.index >= itemsOf(list).length - 1;
        renderToggle();
    }

    function renderSaveButton(item) {
        const { save } = state.elements;
        const saved = Boolean(item) && isSaved(state.playing.list, item.videoId);
        save.disabled = !item;
        save.setAttribute('aria-pressed', String(saved));
        save.title = saved ? 'Kaydedilenlerden çıkar' : 'Kaydet';
        save.querySelector('span').textContent = saved ? 'Kaydedildi' : 'Kaydet';
        save.classList.toggle('is-active', saved);
        save.querySelector('i').className = `${saved ? 'fa-solid' : 'fa-regular'} fa-bookmark`;
    }

    // Kitaplık'taki Kur'an sayfalarının "Dinle" düğmeleri (book-media.js) çalan sureyi buradan izler.
    function announceState() {
        window.dispatchEvent(new CustomEvent('rotakip:kuran-state', {
            detail: { series: 'kuran', videoId: (player.exists() && currentItem()?.videoId) || '', playing: player.isPlaying(), loading: player.isPendingPlay() }
        }));
    }

    function renderToggle() {
        const { toggle } = state.elements;
        announceState();
        const playing = player.isPlaying();
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
        toggle.disabled = !currentItem();
        const row = state.elements.list.querySelector('.tefekkur-kuran-row.is-current');
        row?.classList.toggle('is-playing', playing);
    }

    // Okuyucu düğmesi çalan videonun (yoksa gösterilen listenin) okuyucusunu yazar; o türde birden çok okuyucu varsa görünür.
    function reciterList() {
        return currentItem() ? state.playing.list : state.listView;
    }

    function reciterKind() {
        return P.kindOf(reciterList());
    }

    function renderReciter() {
        const { reciter, reciterName } = state.elements;
        const name = reciterNameOf(reciterList());
        reciter.hidden = P.reciterOptions(reciterKind(), state.data?.listeler).length < 2;
        reciterName.textContent = name;
        reciter.setAttribute('aria-label', `Okuyucu: ${name}. Değiştir`);
    }

    function renderTabs() {
        state.elements.tabs.querySelectorAll('[data-kuran-list]').forEach(tab => {
            const active = !state.savedView && tab.dataset.kuranList === P.kindOf(state.listView);
            tab.setAttribute('aria-pressed', String(active));
            tab.classList.toggle('is-active', active);
        });
        const saved = state.elements.tabs.querySelector('[data-kuran-saved]');
        saved.setAttribute('aria-pressed', String(state.savedView));
        saved.classList.toggle('is-active', state.savedView);
        revealActiveTab();
    }

    // Dar ekranda sekmeler yana taşar; seçilen sekme değişince tamamı görünür.
    function revealActiveTab() {
        const { tabs } = state.elements;
        const active = tabs.querySelector('.is-active');
        if (!state.visible || !active || active === state.shownTab) return;
        state.shownTab = active;
        const box = tabs.getBoundingClientRect();
        const { left, right } = active.getBoundingClientRect();
        if (right > box.right) tabs.scrollLeft += right - box.right;
        else if (left < box.left) tabs.scrollLeft -= box.left - left;
    }

    function renderProgress() {
        const { progress } = state.elements;
        const items = itemsOf(state.listView);
        if (items.length === 0 || state.savedView) {
            progress.hidden = true;
            return;
        }
        const text = textOf(state.listView);
        const done = P.completedCount(items, listState(state.listView));
        const percent = Math.round((done / items.length) * 100);
        progress.hidden = false;
        progress.innerHTML = `
            <div class="tefekkur-kuran-progress-head">
                <strong>${text.progressTitle}</strong>
                <span>${done} / ${items.length} ${text.unit}</span>
            </div>
            <div class="tefekkur-kuran-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${items.length}" aria-valuenow="${done}" aria-label="${text.progressTitle}"><span style="width:${percent}%"></span></div>
        `;
    }

    // "Kaldığınız yerden devam edin" kartı: gösterilen listede en son dinlenen video oynatıcıdakinden farklıysa çıkar.
    function renderResume() {
        const { resume } = state.elements;
        const items = itemsOf(state.listView);
        const index = P.resumeIndex(items, listState(state.listView));
        const item = items[index];
        const hasHistory = Boolean(listState(state.listView).current);
        const isLoaded = state.playing.list === state.listView && state.playing.index === index;
        if (!item || !hasHistory || isLoaded || state.savedView) {
            resume.hidden = true;
            return;
        }
        const start = resumeStart(state.listView, item);
        resume.hidden = false;
        resume.dataset.index = String(index);
        resume.innerHTML = `
            <span class="tefekkur-kuran-resume-icon" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
            <span class="tefekkur-kuran-resume-text">
                <small>Kaldığınız yerden devam edin</small>
                <strong>${window.escapeHtml(item.baslik)}</strong>
            </span>
            <span class="tefekkur-kuran-resume-time">${start > 0 ? P.formatTime(start) : 'Baştan'}</span>
        `;
    }

    // Satırın alt metni: yarıda kalanda "12:34 / 45:10 · %27", bitende "45:10 · Tamamlandı".
    // `liveSeconds` çalan videonun anlık konumudur; verilmezse kayıtlı konum kullanılır.
    function rowStatus(list, item, liveSeconds) {
        const entry = entryOf(list, item.videoId);
        const seconds = liveSeconds ?? entry?.t ?? 0;
        const ratio = P.partialRatio({ t: seconds }, item.sureSaniye);
        let text = P.formatTime(item.sureSaniye);
        if (ratio > 0) text = P.formatPartial(seconds, item.sureSaniye);
        else if (entry?.done) text += ' · Tamamlandı';
        // Kaydedilenlerde sure ve cüzler (farklı okuyucularla) karışık durur; tür ve okuyucu satırda belirtilir.
        if (state.savedView) text = `${P.kindOf(list) === 'cuz' ? 'Cüz' : 'Sure'} · ${reciterNameOf(list)} · ${text}`;
        return { entry, ratio, text };
    }

    function rowInner(list, item) {
        const { entry, ratio, text } = rowStatus(list, item);
        return `
            <span class="tefekkur-kuran-no" aria-hidden="true">${entry?.done ? '<i class="fa-solid fa-check"></i>' : item.no}</span>
            <span class="tefekkur-kuran-row-text"><strong>${window.escapeHtml(item.baslik)}</strong><small>${text}</small></span>
            <span class="tefekkur-kuran-row-state" aria-hidden="true"><span class="tefekkur-kuran-eq"><span></span><span></span><span></span></span><i class="fa-solid fa-play"></i></span>
            ${ratio > 0 ? `<span class="tefekkur-kuran-row-bar" aria-hidden="true"><span style="width:${Math.max(2, Math.round(ratio * 100))}%"></span></span>` : ''}
        `;
    }

    function rowClass(list, item, index) {
        const classes = ['tefekkur-kuran-row'];
        if (entryOf(list, item.videoId)?.done) classes.push('is-done');
        if (state.playing.list === list && state.playing.index === index) {
            classes.push('is-current');
            if (player.isPlaying()) classes.push('is-playing');
        }
        return classes.join(' ');
    }

    function rowButton(list, item, index) {
        const current = state.playing.list === list && state.playing.index === index;
        return `<button type="button" class="${rowClass(list, item, index)}" data-list="${list}" data-index="${index}"${current ? ' aria-current="true"' : ''} aria-label="${window.escapeHtml(`${item.baslik}, ${rowStatus(list, item).text}`)}">${rowInner(list, item)}</button>`;
    }

    function renderSavedList() {
        const entries = savedEntries();
        if (entries.length === 0) {
            state.elements.list.innerHTML = `<li class="tefekkur-ilahi-empty">${SAVED_EMPTY}</li>`;
            return;
        }
        state.elements.list.innerHTML = entries.map(({ list, index, item }) => `
            <li class="tefekkur-kuran-item">${rowButton(list, item, index)}<button type="button" class="tefekkur-kuran-unsave" data-remove-list="${list}" data-remove-id="${window.escapeHtml(item.videoId)}" aria-label="Kaydedilenlerden çıkar" title="Kaydedilenlerden çıkar"><i class="fa-solid fa-bookmark" aria-hidden="true"></i></button></li>
        `).join('');
    }

    function renderList() {
        const { list, searchWrap, search } = state.elements;
        const showSearch = !state.savedView && P.kindOf(state.listView) === 'sure' && itemsOf(state.listView).length > 0;
        searchWrap.hidden = !showSearch;
        if (search.value !== state.query) search.value = state.query;
        if (!state.data) {
            list.innerHTML = `<li class="tefekkur-ilahi-empty">${state.loadFailed
                ? 'Liste yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.'
                : 'Yükleniyor…'}</li>`;
            return;
        }
        if (state.savedView) {
            renderSavedList();
            return;
        }
        const viewList = state.listView;
        const items = itemsOf(viewList)
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => P.kindOf(viewList) !== 'sure' || P.matchesQuery(item, state.query));
        if (items.length === 0) {
            list.innerHTML = `<li class="tefekkur-ilahi-empty">${textOf(viewList).empty}</li>`;
            return;
        }
        list.innerHTML = items.map(({ item, index }) => `<li>${rowButton(viewList, item, index)}</li>`).join('');
    }

    function rowElement(list, index) {
        return state.elements.list.querySelector(`.tefekkur-kuran-row[data-list="${list}"][data-index="${index}"]`);
    }

    // Çalarken her kayıtta yalnız ilgili satır güncellenir (liste baştan çizilmez, kaydırma bozulmaz).
    function updateRow(list, index) {
        const row = rowElement(list, index);
        const item = itemsOf(list)[index];
        if (!row || !item) return;
        row.className = rowClass(list, item, index);
        row.innerHTML = rowInner(list, item);
        row.setAttribute('aria-label', `${item.baslik}, ${rowStatus(list, item).text}`);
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
        state.tickTimer = window.setInterval(tickRow, TICK_EVERY_MS);
    }

    // Çalarken saniyede bir yalnız çalan satırın alt metni ve çubuğu güncellenir (satır baştan çizilmez).
    function tickRow() {
        const item = currentItem();
        const { list, index } = state.playing;
        if (!item || !state.trackStarted || !player.isReady()) return;
        const row = rowElement(list, index);
        if (!row) return;
        const { ratio, text } = rowStatus(list, item, player.currentTime());
        const label = row.querySelector('small');
        if (label && label.textContent !== text) label.textContent = text;
        let bar = row.querySelector('.tefekkur-kuran-row-bar > span');
        if (!bar && ratio > 0) {
            row.insertAdjacentHTML('beforeend', '<span class="tefekkur-kuran-row-bar" aria-hidden="true"><span></span></span>');
            bar = row.querySelector('.tefekkur-kuran-row-bar > span');
        }
        if (bar) bar.style.width = `${Math.max(2, Math.round(ratio * 100))}%`;
    }

    function savePosition() {
        const item = currentItem();
        if (!item || !state.trackStarted || !player.isReady()) return;
        const { list, index } = state.playing;
        const duration = player.duration() || item.sureSaniye;
        const before = entryOf(list, item.videoId);
        const next = P.recordPosition(before, player.currentTime(), duration, Date.now());
        listState(list).items[item.videoId] = next;
        listState(list).current = item.videoId;
        saveStore();
        if (Boolean(before?.done) !== next.done) {
            renderProgress();
            renderResume();
        }
        updateRow(list, index);
    }

    // --- Çalma akışı --------------------------------------------------------------------------

    function clearAdvanceTimer() {
        window.clearTimeout(state.advanceTimer);
        state.advanceTimer = 0;
    }

    function scheduleAdvance(delay) {
        clearAdvanceTimer();
        state.advanceTimer = window.setTimeout(() => {
            const { list, index } = state.playing;
            if (index + 1 < itemsOf(list).length) playItem(list, index + 1);
        }, delay);
    }

    // Videoyu oynatıcıya yükler: `autoplay` ise çalar, değilse kaldığı saniyede hazır bekletir.
    function loadItem(list, index, { autoplay }) {
        clearAdvanceTimer();
        const item = itemsOf(list)[index];
        if (!item) return;
        state.playing = { list, index };
        state.trackStarted = false;
        const startSeconds = resumeStart(list, item);
        if (player.exists()) {
            player.load(item.videoId, { autoplay, startSeconds });
        } else {
            player.ensure(item.videoId, { startSeconds })
                .catch(error => {
                    console.warn('Kur\'an oynatıcısı hazırlanamadı:', error);
                    // Kullanıcı kapattıysa (dispose) çalan video zaten temizlenmiştir.
                    if (player.exists() || state.playing.list !== list || state.playing.index !== index) return;
                    renderToggle();
                    if (autoplay) ns.toast(PLAY_ERROR, 'error');
                });
            if (autoplay) player.play();
            if (state.visible) player.attach(state.elements.slot);
        }
        renderAll();
    }

    function playItem(list, index) {
        savePosition();
        stopSaving();
        loadItem(list, index, { autoplay: true });
    }

    function togglePlayback() {
        clearAdvanceTimer();
        // Oynatıcı kurulamadıysa (bağlantı koptu) Oynat yeniden dener.
        if (!player.exists()) loadItem(state.playing.list, state.playing.index, { autoplay: true });
        else if (player.isPlaying()) player.pause();
        else player.play();
    }

    function step(offset) {
        const { list, index } = state.playing;
        const target = index + offset;
        if (target < 0 || target >= itemsOf(list).length) return;
        playItem(list, target);
    }

    function handleEnded() {
        stopSaving();
        const item = currentItem();
        if (!item) return;
        const { list, index } = state.playing;
        const items = itemsOf(list);
        state.trackStarted = false;
        listState(list).items[item.videoId] = P.markCompleted(entryOf(list, item.videoId), Date.now());
        // Kaldığın yer bir sonraki videoya geçer; liste bittiyse son video kalır (açılışta baştan başlar).
        listState(list).current = items[index + 1]?.videoId || item.videoId;
        saveStore();
        renderProgress();
        renderResume();
        updateRow(list, index);
        if (P.kindOf(list) === 'cuz' && P.completedCount(items, listState(list)) === items.length && index === items.length - 1) {
            ns.toast('Hatminizi tamamladınız. Allah kabul etsin.');
            return;
        }
        if (state.store.autoNext && index + 1 < items.length) scheduleAdvance(AUTO_NEXT_DELAY_MS);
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
                const item = currentItem();
                if (item) {
                    listState(state.playing.list).current = item.videoId;
                    saveStore();
                }
                renderCurrent();
                renderResume();
            }
            startSaving();
            // Tek ses kuralı: Kur'an çalarken radyo susar; ilahi, seri ve Videolar'ın mini oynatıcısı kapanır.
            if (ns.radio.activeKey()) ns.radio.stop();
            if (ns.ilahiPlayer.exists()) ns.ilahi?.dispose();
            ns.seri?.dispose();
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

    // Oynatılamayan video (kaldırılmış, gömmeye kapalı) bildirilir ve sıradakine geçilir; art arda hatada durulur.
    // Henüz Oynat'a basılmadıysa (`requested`) geçilmez, yoksa sıradaki kendiliğinden çalmaya başlardı.
    function handlePlayerError(_code, requested) {
        stopSaving();
        state.trackStarted = false;
        state.errorStreak += 1;
        ns.toast(PLAY_ERROR, 'error');
        if (!requested || state.errorStreak >= MAX_ERROR_STREAK) return;
        scheduleAdvance(ERROR_NEXT_DELAY_MS);
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    // Oynatıcı yoksa (radyo ya da ilahi başlatılınca da çağrılır) yapılacak bir şey yoktur.
    function dispose() {
        if (!player.exists()) return;
        clearAdvanceTimer();
        savePosition();
        stopSaving();
        player.destroy();
        state.playing = { list: '', index: -1 };
        state.started = false;
        state.trackStarted = false;
        state.errorStreak = 0;
        if (state.elements) renderAll();
    }

    // Kitap okurken surenin sesli okuması (`no`: sure numarası): bölüm açılmaz, kayıt seçili okuyucudan köşedeki mini
    // oynatıcıda, kaldığı yerden çalar; oynatıcı ses başlayınca sağ kenara çekilir. Sure zaten yüklüyse duraklatır ya da sürdürür.
    async function listen(no) {
        if (P.kindOf(state.playing.list) === 'sure' && currentItem()?.no === no) {
            // Oynatıcı kurulamamışsa bu, baştan başlatmadır.
            const tuck = !player.exists();
            togglePlayback();
            if (!state.visible) player.dock({ tuck });
            return;
        }
        await loadData();
        settleViews();
        const list = listOfKind('sure');
        const index = P.indexByNo(itemsOf(list), no);
        if (index === -1) throw new Error('Surenin kaydı bulunamadı');
        setListView(list);
        playItem(list, index);
        if (!state.visible) player.dock({ tuck: true });
    }

    function currentPath() {
        return window.location.pathname.replace(/\/$/, '');
    }

    function isOnVideos() {
        return currentPath() === VIDEOS_PATH;
    }

    // Adreste yalnız tür (`mod=sure|cuz`) bulunur; okuyucu seçimi cihazda saklanır.
    function routeUrl(kind) {
        return `${TAB_PATH}?${new URLSearchParams({ bolum: 'kuran', mod: kind }).toString()}`;
    }

    function openFull() {
        state.openedAt = Date.now();
        const kind = P.kindOf(state.playing.list || state.listView) || 'sure';
        if (currentPath() === TAB_PATH) {
            ns.navigate({ view: 'kuran', bolum: 'kuran', mod: kind });
        } else if (typeof window.navigateRoTaKip === 'function') {
            // Kitap okurken açıldıysa sol üstteki ok kitaba döner (tefekkur-tab.js `ns.back`).
            const historyState = currentPath() === LIBRARY_PATH ? { rotakipTefekkur: true } : undefined;
            window.navigateRoTaKip(routeUrl(kind), { historyState });
        } else {
            window.location.assign(routeUrl(kind));
        }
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
        if (isOnVideos()) dispose();
        else hide();
    }

    function setListView(list) {
        if (!P.isListKey(list) || list === state.listView) return false;
        state.listView = list;
        state.query = '';
        state.store.list = list;
        saveStore();
        return true;
    }

    // En son bakılan sekme (canli | sure | cuz): adreste tür yoksa bölüm bununla açılır.
    function rememberTab(tab) {
        if (state.store.tab === tab) return;
        state.store.tab = tab;
        saveStore();
    }

    // Veri yüklenince: artık veri dosyasında olmayan bir okuyucu seçiliyse türün varsayılanına dönülür.
    function settleViews() {
        const lists = state.data?.listeler;
        if (!lists) return;
        const available = list => (lists[list]?.items?.length || 0) > 0;
        P.KINDS.forEach(kind => {
            if (state.store.reciters[kind] && !available(state.store.reciters[kind])) delete state.store.reciters[kind];
        });
        if (!available(state.listView)) {
            state.listView = P.kindOf(state.listView) || 'sure';
            state.store.list = state.listView;
        }
        saveStore();
    }

    // Henüz hiçbir şey çalmadıysa oynatıcı gösterilen listenin kaldığı videosunda hazır bekler.
    function cueResumeOf(list) {
        const index = P.resumeIndex(itemsOf(list), listState(list));
        if (index === -1) return;
        loadItem(list, index, { autoplay: false });
    }

    async function show(kind) {
        if (!state.visible) state.savedView = state.savedOnShow;
        state.savedOnShow = false;
        state.visible = true;
        if (P.isKind(kind)) {
            setListView(listOfKind(kind));
            rememberTab(kind);
        }
        renderAll();
        try {
            await loadData();
        } catch (error) {
            console.warn('Kur\'an listesi alınamadı:', error);
            state.loadFailed = true;
            renderList();
            return;
        }
        if (!state.visible) return;
        settleViews();
        if (!player.exists() || (!state.started && state.playing.list !== state.listView)) {
            cueResumeOf(state.listView);
        } else {
            renderAll();
        }
        if (player.exists()) player.attach(state.elements.slot);
    }

    // Liste sekmesi yerinde değişir: sayfa başa kaymaz, geçmişe yeni kayıt eklenmez. Türün seçili okuyucusu açılır.
    function selectList(kind) {
        const leavingSaved = state.savedView;
        state.savedView = false;
        const list = listOfKind(kind);
        const changed = setListView(list);
        rememberTab(kind);
        if (!changed && !leavingSaved) return;
        if (changed) window.history.replaceState(window.history.state, '', routeUrl(kind));
        if (changed && !state.started && state.data) cueResumeOf(list);
        else renderAll();
    }

    // Canlı yayın seri görünümündedir (tefekkur-seri.js); sekme değiştirmek geçmişe yeni kayıt eklemez, dinlenen ses köşede sürer.
    function openLive() {
        ns.navigate({ view: 'seri', bolum: 'kuran', mod: ns.seriProgress.LIVE_MODE }, { replace: true, keepScroll: true });
    }

    // Yayındaki sekmelerden dönüş (`tab`: sure | cuz | kayitli).
    function openTab(tab) {
        state.savedOnShow = !P.isKind(tab);
        ns.navigate({ view: 'kuran', bolum: 'kuran', mod: P.isKind(tab) ? tab : P.kindOf(state.listView) || 'sure' }, { replace: true, keepScroll: true });
    }

    // Okuyucuyu değiştirir. Çalan (ya da hazır bekleyen) video aynı sure / cüzün yeni okuyucudaki videosuna geçer;
    // çalıyorsa çalmaya devam eder. Gösterilen liste de aynı türdeyse yeni okuyucunun listesine döner.
    function changeReciter(kind, list) {
        if (kind !== P.kindOf(list)) return;
        const item = currentItem();
        const wasPlaying = player.isPlaying();
        const switchesPlayer = Boolean(item) && P.kindOf(state.playing.list) === kind;
        const index = switchesPlayer ? P.indexByNo(itemsOf(list), item.no) : -1;
        if (switchesPlayer) {
            savePosition();
            stopSaving();
        }
        state.store.reciters[kind] = list;
        if (P.kindOf(state.listView) === kind) {
            state.listView = list;
            state.store.list = list;
        }
        saveStore();
        if (index !== -1) loadItem(list, index, { autoplay: wasPlaying });
        else if (!item && !state.started && state.data && P.kindOf(state.listView) === kind) cueResumeOf(list);
        else renderAll();
        ns.toast(`Okuyucu: ${reciterNameOf(list)}`);
    }

    // Okuyucu seçimi: ana listedeki "Tür Seç" penceresiyle aynı görünümde alt pencere.
    function openReciterSheet() {
        const kind = reciterKind();
        const options = P.reciterOptions(kind, state.data?.listeler);
        if (options.length < 2) return;
        const current = reciterList();
        ns.openSheet({
            title: kind === 'cuz' ? 'Cüz okuyucusu' : 'Sure okuyucusu',
            titleIcon: 'fa-solid fa-microphone-lines',
            className: 'is-index',
            labelId: 'tefekkurKuranReciterTitle',
            render(body, close) {
                const list = document.createElement('ol');
                list.className = 'tefekkur-index-list';
                list.innerHTML = options.map(option => `
                    <li><button type="button" class="tefekkur-index-item${option.key === current ? ' is-current' : ''}" data-reciter="${option.key}"${option.key === current ? ' aria-current="true" data-autofocus' : ''}>
                        <span class="tefekkur-index-number"><i class="fa-solid fa-microphone-lines" aria-hidden="true"></i></span>
                        <span class="tefekkur-index-text"><span class="tefekkur-index-name">${window.escapeHtml(option.name)}</span><span class="tefekkur-index-desc">${window.escapeHtml(option.channel)}</span></span>
                        <i class="fa-solid fa-check tefekkur-index-check" aria-hidden="true"></i>
                    </button></li>
                `).join('');
                list.addEventListener('click', event => {
                    const button = event.target.closest('[data-reciter]');
                    if (!button) return;
                    close();
                    if (button.dataset.reciter !== current) changeReciter(kind, button.dataset.reciter);
                });
                body.appendChild(list);
            }
        });
    }

    // Kaydedilenler sekmesine yeniden dokunmak sure / cüz listesine döner.
    function toggleSavedView() {
        state.savedView = !state.savedView;
        renderAll();
    }

    // Kaydı açar/kapatır (çalan video ya da kaydedilenler satırındaki X); durum döner.
    function toggleSaved(list, videoId) {
        const store = listState(list);
        store.saved = P.toggleSaved(store.saved, videoId);
        saveStore();
        renderCurrent();
        renderTabs();
        if (state.savedView) renderList();
        return store.saved[videoId] === true;
    }

    // Kaydı kaldırmadan önce sorulur (yanlışlıkla dokunmaya karşı); kaydetmek hemen yapılır.
    async function confirmUnsave(list, videoId) {
        const item = itemsOf(list).find(entry => entry.videoId === videoId);
        const confirmed = await ns.confirmDialog({
            title: 'Kaydedilenlerden çıkar',
            message: `${item ? `"${item.baslik}"` : 'Bu video'} kaydedilenlerden çıkarılsın mı?`,
            confirmLabel: 'Çıkar'
        });
        if (!confirmed || !isSaved(list, videoId)) return;
        toggleSaved(list, videoId);
        ns.toast('Kaydedilenlerden çıkarıldı');
    }

    function toggleCurrentSaved() {
        const item = currentItem();
        if (!item) return;
        const { list } = state.playing;
        if (isSaved(list, item.videoId)) {
            confirmUnsave(list, item.videoId);
            return;
        }
        toggleSaved(list, item.videoId);
        ns.toast('Kaydedildi');
    }

    // --- Menü: otomatik geçiş ve ilerlemeyi sıfırlama ------------------------------------------

    function resetList(list) {
        state.store.lists[list] = { ...listState(list), current: '', items: {} };
        saveStore();
        if (!state.started && state.playing.list === list) cueResumeOf(list);
        else renderAll();
        ns.toast('İlerleme sıfırlandı');
    }

    function openResetSheet(list) {
        const text = textOf(list);
        ns.openSheet({
            title: text.resetLabel,
            labelId: 'tefekkurKuranResetTitle',
            render(body, close) {
                body.innerHTML = `
                    <p class="tefekkur-kuran-confirm-text">${text.resetMessage}</p>
                    <div class="tefekkur-kuran-confirm-actions">
                        <button type="button" data-confirm="cancel">Vazgeç</button>
                        <button type="button" data-confirm="reset" class="is-danger">Sıfırla</button>
                    </div>
                `;
                body.addEventListener('click', event => {
                    const choice = event.target.closest('[data-confirm]')?.dataset.confirm;
                    if (!choice) return;
                    close();
                    if (choice === 'reset') resetList(list);
                });
            }
        });
    }

    function openMenuSheet() {
        const list = state.listView;
        ns.openSheet({
            title: 'Kur\'an-ı Kerim',
            labelId: 'tefekkurKuranMenuTitle',
            render(body, close) {
                const autoNext = state.store.autoNext;
                const hasProgress = Object.keys(listState(list).items).length > 0 || Boolean(listState(list).current);
                body.innerHTML = `
                    <div class="tefekkur-share-options">
                        <button type="button" data-action="auto-next" role="switch" aria-checked="${autoNext}"><i class="fa-solid ${autoNext ? 'fa-toggle-on' : 'fa-toggle-off'}" aria-hidden="true"></i>Bitince sıradakine geç</button>
                        <button type="button" data-action="reset"${hasProgress ? '' : ' disabled'}><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>${textOf(list).resetLabel}</button>
                    </div>
                `;
                body.addEventListener('click', event => {
                    const action = event.target.closest('[data-action]')?.dataset.action;
                    if (!action) return;
                    close();
                    if (action === 'auto-next') {
                        state.store.autoNext = !state.store.autoNext;
                        saveStore();
                        ns.toast(state.store.autoNext ? 'Bitince sıradaki video açılacak' : 'Bitince oynatma duracak');
                    } else {
                        openResetSheet(list);
                    }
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

    function scrollToPlayer() {
        window.scrollTo({ top: 0, behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    function bindEvents() {
        const { prev, toggle, next, save, menu, reciter, tabs, resume, search, list } = state.elements;
        prev.addEventListener('click', guarded(() => step(-1)));
        next.addEventListener('click', guarded(() => step(1)));
        toggle.addEventListener('click', guarded(togglePlayback));
        save.addEventListener('click', guarded(toggleCurrentSaved));
        menu.addEventListener('click', openMenuSheet);
        reciter.addEventListener('click', openReciterSheet);
        tabs.addEventListener('click', event => {
            if (event.target.closest('[data-kuran-live]')) {
                openLive();
                return;
            }
            if (event.target.closest('[data-kuran-saved]')) {
                toggleSavedView();
                return;
            }
            const tab = event.target.closest('[data-kuran-list]');
            if (tab) selectList(tab.dataset.kuranList);
        });
        resume.addEventListener('click', guarded(() => {
            const index = Number(resume.dataset.index);
            if (!Number.isInteger(index)) return;
            playItem(state.listView, index);
            scrollToPlayer();
        }));
        search.addEventListener('input', () => {
            state.query = search.value;
            renderList();
        });
        list.addEventListener('click', guarded(event => {
            const remove = event.target.closest('[data-remove-id]');
            if (remove) {
                confirmUnsave(remove.dataset.removeList, remove.dataset.removeId);
                return;
            }
            const row = event.target.closest('.tefekkur-kuran-row');
            if (!row || !P.isListKey(row.dataset.list)) return;
            const index = Number(row.dataset.index);
            const rowList = row.dataset.list;
            const isCurrent = state.playing.list === rowList && state.playing.index === index;
            // Çalan satıra dokunmak duraklatır/sürdürür; başka satır o videoyu kaldığı yerden açar.
            if (isCurrent && player.exists()) togglePlayback();
            else playItem(rowList, index);
            scrollToPlayer();
        }));
        // Videolar sekmesine (başka bir sekmeden de olsa) geçilince oynatıcı yok edilir.
        window.addEventListener('rotakip:primary-content-ready', () => {
            if (isOnVideos() && player.exists()) dispose();
        });
        window.addEventListener('pagehide', savePosition);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') savePosition();
        });
    }

    ns.kuran = {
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
            renderAll();
        },
        show,
        load: loadData,
        openTab,
        listen,
        hide,
        leaveTab,
        dispose,
        rememberTab,
        preferredTab: () => state.store.tab,
        preload() {
            return loadData().catch(() => null);
        }
    };
})();

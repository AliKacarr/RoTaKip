(function () {
    const ns = window.RoTaKipTefekkur;
    const STORAGE_KEY = 'rotakip:tefekkur-ilahi';
    const AUTO_NEXT_DELAY_MS = 3000;
    const ERROR_NEXT_DELAY_MS = 1000;
    const MAX_ERROR_STREAK = 10;
    const VIDEOS_PATH = '/videolar';
    const TAB_URL = '/tefekkur?bolum=ilahi';
    // Mini oynatıcıdan açıldıktan hemen sonra gelebilecek istem dışı dokunuşlar yok sayılır.
    const OPEN_GUARD_MS = 500;
    // Liste parça parça çizilir: ilk açılışta PAGE_SIZE satır, aşağı inildikçe yenileri eklenir.
    const PAGE_SIZE = 30;
    // Çalan ilahinin ardından en az bu kadar satır hazır tutulur (otomatik geçişte sıradaki hep görünür).
    const LOOKAHEAD = 10;
    const LOAD_MORE_MARGIN = '800px 0px';

    // "Videoyu bildir" seçenekleri; sunucudaki REPORT_REASONS ile aynı anahtarlar.
    const REPORT_REASONS = Object.freeze([
        { key: 'acilmiyor', label: 'Video açılmıyor', icon: 'fa-solid fa-circle-exclamation' },
        { key: 'kalite', label: 'Ses ya da görüntü sorunu', icon: 'fa-solid fa-volume-xmark' },
        { key: 'uygunsuz', label: 'Uygunsuz içerik', icon: 'fa-solid fa-ban' },
        { key: 'diger', label: 'Diğer', icon: 'fa-solid fa-ellipsis' }
    ]);

    const RESULT_MESSAGES = Object.freeze({
        suggested: {
            icon: 'fa-solid fa-heart',
            title: 'Teşekkürler',
            message: 'Önerdiğiniz ilahi bize ulaştı. Dinleyip uygun bulursak listeye ekleyeceğiz. Gönlünüzden geçeni paylaştığınız için sağ olun.'
        },
        existing: {
            icon: 'fa-solid fa-music',
            title: 'Bu ilahi zaten listemizde',
            message: 'Güzel bir seçim, bu ilahi dinleyecekleriniz arasında. Başka bir ilahi önermek isterseniz sizi dinliyoruz.'
        },
        reported: {
            icon: 'fa-solid fa-circle-check',
            title: 'Bildiriminiz alındı',
            message: 'İlahiyi inceleyip gerekirse düzelteceğiz ya da listeden kaldıracağız. Yardımınız için teşekkür ederiz.'
        }
    });

    const NO_MATCH_MESSAGE = 'Aramanıza uygun ilahi bulunamadı.';

    const EMPTY_MESSAGES = Object.freeze({
        queue: 'Listede ilahi yok.',
        liked: 'Henüz beğendiğiniz bir ilahi yok.',
        disliked: 'Henüz beğenmediğiniz bir ilahi yok.'
    });

    const REMOVE_LABELS = Object.freeze({
        liked: 'Beğendiklerimden çıkar',
        disliked: 'Beğenmediklerimden çıkar'
    });

    const state = {
        elements: null,
        // Altta gösterilen liste: 'queue' (sıradaki), 'liked' ya da 'disliked'.
        listView: 'queue',
        // Arama kutusundaki metin; altta gösterilen listeyi (sıradaki/beğenilen/beğenilmeyen) süzer.
        query: '',
        ilahiler: null,
        loadPromise: null,
        stats: { v: 1, items: {} },
        queue: [],
        index: -1,
        visible: false,
        // Mevcut ilahi gerçekten çalmaya başladı mı (başlamadan atlanırsa "sevilmedi" sayılmaz).
        trackStarted: false,
        // Bu oturumda en az bir ilahi çaldı mı; çalmadıysa sayfadan çıkınca mini oynatıcı gösterilmez.
        started: false,
        advanceTimer: 0,
        errorStreak: 0,
        openedAt: 0,
        // Alttaki listede şimdiye dek çizilen satır sayısı ve "daha fazla yükle" gözlemcisi.
        renderedCount: 0,
        // "Sıradaki" listesi (aramasızken) çalan ilahiden başlar: listeyi kuran anda çalan ilahinin kuyruk sırası.
        listOffset: 0,
        moreObserver: null
    };

    function queryElements() {
        return {
            view: document.querySelector('.tefekkur-view[data-view="ilahi"]'),
            slot: document.getElementById('tefekkurIlahiSlot'),
            title: document.getElementById('tefekkurIlahiTrackTitle'),
            channel: document.getElementById('tefekkurIlahiTrackChannel'),
            dislike: document.getElementById('tefekkurIlahiDislike'),
            prev: document.getElementById('tefekkurIlahiPrev'),
            toggle: document.getElementById('tefekkurIlahiToggle'),
            next: document.getElementById('tefekkurIlahiNext'),
            like: document.getElementById('tefekkurIlahiLike'),
            share: document.getElementById('tefekkurIlahiShare'),
            menu: document.getElementById('tefekkurIlahiMenu'),
            tabs: document.querySelector('.tefekkur-ilahi-tabs'),
            searchWrap: document.getElementById('tefekkurIlahiSearchWrap'),
            search: document.getElementById('tefekkurIlahiSearch'),
            searchClear: document.getElementById('tefekkurIlahiSearchClear'),
            list: document.getElementById('tefekkurIlahiList')
        };
    }

    // --- Kayıtlı tercihler (cihazda; girişli hesapta shared/account-sync.js hesaba eşitler) ----

    function loadStats() {
        try {
            const parsed = JSON.parse(ns.readStorage(STORAGE_KEY) || 'null');
            if (parsed && parsed.v === 1 && parsed.items && typeof parsed.items === 'object') {
                state.stats = { v: 1, items: parsed.items };
            }
        } catch (_error) {
            state.stats = { v: 1, items: {} };
        }
    }

    function saveStats() {
        ns.writeStorage(STORAGE_KEY, JSON.stringify(state.stats));
    }

    // Hesap eşitlemesi ya da başka sekme kaydı değiştirince yeniden okunur.
    window.addEventListener('storage', event => {
        if (event.key !== STORAGE_KEY) return;
        state.stats = { v: 1, items: {} };
        loadStats();
    });

    function statsOf(videoId) {
        return ns.ilahiQueue.statsOf(state.stats.items, videoId);
    }

    function updateStats(videoId, change) {
        state.stats.items[videoId] = { ...statsOf(videoId), ...change };
        saveStats();
    }

    // --- Liste ve kuyruk ----------------------------------------------------------------------

    function current() {
        return state.queue[state.index] || null;
    }

    function formatDuration(seconds) {
        const total = Math.max(0, Math.round(Number(seconds) || 0));
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const rest = String(total % 60).padStart(2, '0');
        return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
    }

    function loadIlahiler() {
        if (!state.loadPromise) {
            state.loadPromise = ns.fetchJson('/api/tefekkur/ilahiler')
                .then(data => {
                    state.ilahiler = Array.isArray(data.items) ? data.items : [];
                    return state.ilahiler;
                })
                .catch(error => {
                    state.loadPromise = null;
                    throw error;
                });
        }
        return state.loadPromise;
    }

    function rebuildQueue() {
        state.queue = ns.ilahiQueue.buildQueue(state.ilahiler || [], state.stats.items);
        state.index = state.queue.length > 0 ? 0 : -1;
    }

    function thumbnailUrl(videoId) {
        return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
    }

    // Seçili listenin tüm ilahileri (arama süzgeci olmadan). Beğenilenler/beğenilmeyenler en son çalınandan başlayarak sıralanır.
    function allListedIlahiler(view) {
        if (view === 'queue') return state.queue;
        const matches = view === 'liked' ? ns.ilahiQueue.isLiked : ns.ilahiQueue.isHidden;
        const items = state.stats.items;
        return (state.ilahiler || [])
            .filter(ilahi => matches(items, ilahi.videoId))
            .sort((a, b) => statsOf(b.videoId).last - statsOf(a.videoId).last);
    }

    function isSearching() {
        return state.query.trim() !== '';
    }

    // Ekranda gösterilen liste: arama varsa tüm eşleşenler; yoksa "Sıradaki" çalan ilahiden başlar
    // (çalınmış öncekiler listelenmez, ama kuyrukta durur), diğerleri hepsi.
    function listedIlahiler(view) {
        const items = allListedIlahiler(view);
        if (isSearching()) return items.filter(ilahi => ns.ilahiQueue.matchesQuery(ilahi, state.query));
        return view === 'queue' ? items.slice(state.listOffset) : items;
    }

    function syncSearchClear() {
        state.elements.searchClear.hidden = state.query === '';
    }

    function clearSearch() {
        state.query = '';
        state.elements.search.value = '';
        syncSearchClear();
    }

    function renderTabs() {
        state.elements.tabs.querySelectorAll('[data-list]').forEach(tab => {
            const view = tab.dataset.list;
            const active = view === state.listView;
            tab.setAttribute('aria-pressed', String(active));
            tab.classList.toggle('is-active', active);
            const count = tab.querySelector('[data-count]');
            if (count) count.textContent = String(allListedIlahiler(view).length);
        });
    }

    // Sıradaki listesindeki satırların köşesindeki 👍/👎 düğmeleri; satırın düğmesinin içine konamayacağı için kardeş öğedir.
    function rowActionsHtml(videoId) {
        const liked = statsOf(videoId).liked;
        return `<div class="tefekkur-ilahi-row-actions">
                <button type="button" data-row-like="${window.escapeHtml(videoId)}" class="${liked ? 'is-active' : ''}" aria-pressed="${liked}" aria-label="Beğendim" title="Beğendim"><i class="${liked ? 'fa-solid' : 'fa-regular'} fa-thumbs-up" aria-hidden="true"></i></button>
                <button type="button" data-row-dislike="${window.escapeHtml(videoId)}" aria-label="Bir daha önerme" title="Bir daha önerme"><i class="fa-regular fa-thumbs-down" aria-hidden="true"></i></button>
            </div>`;
    }

    function rowHtml(ilahi, removeLabel) {
        return `
            <li class="tefekkur-ilahi-item${removeLabel ? '' : ' has-actions'}"><button type="button" class="tefekkur-ilahi-row" data-video-id="${window.escapeHtml(ilahi.videoId)}">
                <span class="tefekkur-ilahi-thumb">
                    <img class="${ns.fadeClass(thumbnailUrl(ilahi.videoId))}" src="${thumbnailUrl(ilahi.videoId)}" alt="" loading="lazy" decoding="async">
                    <i class="fa-solid fa-play" aria-hidden="true"></i>
                    <em>${formatDuration(ilahi.sureSaniye)}</em>
                </span>
                <span class="tefekkur-ilahi-row-text"><strong>${window.escapeHtml(ilahi.baslik)}</strong><small>${window.escapeHtml(ilahi.kanalAdi)}</small></span>
            </button>${removeLabel ? `<button type="button" class="tefekkur-ilahi-row-remove" data-remove="${window.escapeHtml(ilahi.videoId)}" aria-label="${removeLabel}" title="${removeLabel}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>` : rowActionsHtml(ilahi.videoId)}</li>
        `;
    }

    function disconnectMoreObserver() {
        state.moreObserver?.disconnect();
    }

    // Listenin sonuna "daha fazla" gözcüsü konur; ekrana yaklaşınca sıradaki parça çizilir.
    function observeMoreSentinel() {
        disconnectMoreObserver();
        const sentinel = state.elements.list.querySelector('.tefekkur-ilahi-more');
        if (!sentinel) return;
        if (!state.moreObserver) {
            if (typeof IntersectionObserver !== 'function') {
                renderMore(Infinity);
                return;
            }
            state.moreObserver = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) renderMore(state.renderedCount + PAGE_SIZE);
            }, { rootMargin: LOAD_MORE_MARGIN });
        }
        state.moreObserver.observe(sentinel);
    }

    // Seçili listeden `target` satıra kadar (yoksa sonuna kadar) olan satırları ekler; çizilenleri yeniden kurmaz.
    function renderMore(target) {
        const { list } = state.elements;
        const items = listedIlahiler(state.listView);
        const end = Math.min(items.length, Math.max(state.renderedCount, target));
        if (end > state.renderedCount) {
            const removeLabel = REMOVE_LABELS[state.listView];
            const html = items.slice(state.renderedCount, end).map(ilahi => rowHtml(ilahi, removeLabel)).join('');
            const sentinel = list.querySelector('.tefekkur-ilahi-more');
            if (sentinel) sentinel.insertAdjacentHTML('beforebegin', html);
            else list.insertAdjacentHTML('beforeend', html);
            state.renderedCount = end;
            renderCurrent();
        }
        if (end >= items.length) {
            disconnectMoreObserver();
            list.querySelector('.tefekkur-ilahi-more')?.remove();
        } else {
            // Gözcü hâlâ ekrandaysa (hızlı kaydırma) yeni parça yine yüklensin diye yeniden gözlenir.
            observeMoreSentinel();
        }
    }

    // Sıradaki ilahiler (otomatik geçiş dâhil) listede hazır olsun diye kuyruktaki konumdan LOOKAHEAD ileriye kadar çizer.
    function ensureQueueRendered() {
        // Aramada satır sırası kuyruk sırasından farklıdır; o zaman satırlar kaydırdıkça yüklenir.
        if (state.listView !== 'queue' || state.index < 0 || isSearching()) return;
        const needed = state.index - state.listOffset + 1 + LOOKAHEAD;
        if (needed > state.renderedCount) renderMore(needed);
    }

    function renderList() {
        const { list } = state.elements;
        state.listOffset = state.listView === 'queue' && !isSearching() ? Math.max(0, state.index) : 0;
        const items = listedIlahiler(state.listView);
        disconnectMoreObserver();
        if (items.length === 0) {
            state.renderedCount = 0;
            const emptyMessage = isSearching() && allListedIlahiler(state.listView).length > 0 ? NO_MATCH_MESSAGE : EMPTY_MESSAGES[state.listView];
            list.innerHTML = `<li class="tefekkur-ilahi-empty">${emptyMessage}</li>`;
        } else {
            // Çalan ilahi kuyrukta derindeyse (liste yeniden çizilse bile) o satıra kadar çizilir.
            const first = PAGE_SIZE;
            const count = Math.min(items.length, first);
            const removeLabel = REMOVE_LABELS[state.listView];
            list.innerHTML = items.slice(0, count).map(ilahi => rowHtml(ilahi, removeLabel)).join('')
                + (count < items.length ? '<li class="tefekkur-ilahi-more" aria-hidden="true"></li>' : '');
            state.renderedCount = count;
            if (count < items.length) observeMoreSentinel();
        }
        renderTabs();
        renderCurrent();
    }

    // Beğeni durumu değişince sayaçlar ve (beğenilen/beğenilmeyen görünümündeyse) liste güncellenir.
    function refreshLists() {
        if (state.listView === 'queue') {
            renderTabs();
            renderCurrent();
        } else {
            renderList();
        }
    }

    function renderCurrent() {
        const { title, channel, like, dislike: dislikeButton, share, list } = state.elements;
        const ilahi = current();
        title.textContent = ilahi ? ilahi.baslik : '';
        channel.textContent = ilahi ? ilahi.kanalAdi : '';
        ns.ilahiPlayer.setInfo(ilahi ? ilahi.baslik : '', ilahi ? ilahi.kanalAdi : '');
        const stats = ilahi ? statsOf(ilahi.videoId) : ns.ilahiQueue.emptyStats();
        like.setAttribute('aria-pressed', String(stats.liked));
        like.classList.toggle('is-active', stats.liked);
        like.querySelector('i').className = stats.liked ? 'fa-solid fa-thumbs-up' : 'fa-regular fa-thumbs-up';
        dislikeButton.setAttribute('aria-pressed', String(stats.disliked));
        dislikeButton.classList.toggle('is-active', stats.disliked);
        dislikeButton.querySelector('i').className = stats.disliked ? 'fa-solid fa-thumbs-down' : 'fa-regular fa-thumbs-down';
        share.disabled = !ilahi;
        list.querySelectorAll('.tefekkur-ilahi-row').forEach(row => {
            const isCurrent = Boolean(ilahi) && row.dataset.videoId === ilahi.videoId;
            row.classList.toggle('is-current', isCurrent);
            if (isCurrent) row.setAttribute('aria-current', 'true');
            else row.removeAttribute('aria-current');
            const likeButton = row.parentElement.querySelector('[data-row-like]');
            if (likeButton) {
                const { liked, disliked } = statsOf(row.dataset.videoId);
                likeButton.classList.toggle('is-active', liked);
                likeButton.setAttribute('aria-pressed', String(liked));
                likeButton.querySelector('i').className = `${liked ? 'fa-solid' : 'fa-regular'} fa-thumbs-up`;
                // Yalnız çalan ilahinin satırında 👎 işaretli kalabilir (diğerleri sıradan çıkar).
                const dislikeRowButton = row.parentElement.querySelector('[data-row-dislike]');
                dislikeRowButton.classList.toggle('is-active', disliked);
                dislikeRowButton.setAttribute('aria-pressed', String(disliked));
                dislikeRowButton.querySelector('i').className = `${disliked ? 'fa-solid' : 'fa-regular'} fa-thumbs-down`;
            }
        });
        renderToggle();
    }

    function renderToggle(forcedState) {
        const { toggle } = state.elements;
        const playing = ns.ilahiPlayer.isPlaying() || ns.ilahiPlayer.isPendingPlay();
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
        syncBar(forcedState);
    }

    // Alttaki çalar çubuğunun durumu: ses gelene kadar "loading", sonra "playing"; duraklatılınca "paused".
    function barState() {
        const { STATES } = ns.ilahiPlayer;
        const code = ns.ilahiPlayer.state();
        if (code === STATES.PLAYING) return 'playing';
        if (code === STATES.PAUSED || code === STATES.CUED) return 'paused';
        return 'loading';
    }

    function syncBar(forcedState) {
        const ilahi = current();
        const stats = ilahi ? statsOf(ilahi.videoId) : ns.ilahiQueue.emptyStats();
        ns.ilahiBar.update({
            videoId: ilahi ? ilahi.videoId : '',
            title: ilahi ? ilahi.baslik : '',
            channel: ilahi ? ilahi.kanalAdi : '',
            state: forcedState || barState(),
            liked: Boolean(stats.liked),
            disliked: Boolean(stats.disliked)
        });
    }

    // --- Çalma akışı --------------------------------------------------------------------------

    function clearAdvanceTimer() {
        window.clearTimeout(state.advanceTimer);
        state.advanceTimer = 0;
    }

    // Dinleme süresine göre "sevilmedi" sayacını günceller. Hiç başlamadan geçilen ilahiler sayılmaz.
    function finishTrack(completed) {
        const ilahi = current();
        if (!ilahi || !state.trackStarted) return;
        state.trackStarted = false;
        const listened = completed ? ilahi.sureSaniye : ns.ilahiPlayer.currentTime();
        const next = ns.ilahiQueue.afterPlayback(statsOf(ilahi.videoId), listened, completed);
        updateStats(ilahi.videoId, { short: next.short });
    }

    // `autoplay: false` ilahiyi yalnız hazır bekletir.
    function playIndex(index, { autoplay = true } = {}) {
        clearAdvanceTimer();
        if (state.queue.length === 0) return;
        if (index >= state.queue.length) {
            // Liste bitti: yeni bir karışım kurulur.
            rebuildQueue();
            renderList();
        } else {
            state.index = Math.max(0, index);
        }
        const ilahi = current();
        if (!ilahi) return;
        state.trackStarted = false;
        ns.ilahiPlayer.load(ilahi.videoId, { autoplay });
        // Alt çalar çubuğu hemen "yükleniyor" gösterir; ses başlayınca oynatıcı olayı durumu "çalıyor"a çevirir.
        if (autoplay) ns.ilahiBar.engage();
        ensureQueueRendered();
        renderCurrent();
        if (autoplay) syncBar('loading');
    }

    // Kullanıcı kaynaklı geçişler mevcut ilahinin dinlenme süresini değerlendirir; otomatik geçişler etmez.
    function goTo(index) {
        finishTrack(false);
        playIndex(index);
    }

    function scheduleAdvance(delay, options) {
        clearAdvanceTimer();
        state.advanceTimer = window.setTimeout(() => playIndex(state.index + 1, options), delay);
    }

    function togglePlayback() {
        clearAdvanceTimer();
        if (ns.ilahiPlayer.isPlaying() || ns.ilahiPlayer.isPendingPlay()) {
            const wasPending = ns.ilahiPlayer.isPendingPlay();
            ns.ilahiPlayer.pause();
            // Hazır olmayan oynatıcıda durum olayı gelmez; bekleyen istek iptal edildiyse çubuk "duraklatıldı" olur.
            if (wasPending) renderToggle('paused');
            return;
        } else {
            // Varsayılan ilk ilahi Oynat ile başlatıldığında da alt çalar çubuğu devreye girer.
            // Oynatıcı hâlâ yükleniyorsa istek hatırlanır ve hazır olunca çalar.
            ns.ilahiBar.engage();
            ns.ilahiPlayer.play();
        }
        renderToggle();
    }

    // Yalnız açık 👎 ilahiyi karışımdan çıkarır; kısa geçilenler listede kalıp alta iner. Çalan ilahi
    // kesilmez ve listeden silinmez: işaret kaydedilir, ilahi bir sonraki karışımda gösterilmez.
    // Tekrar basmak işareti geri alır.
    function toggleDislike() {
        const ilahi = current();
        if (!ilahi) return;
        const disliked = !statsOf(ilahi.videoId).disliked;
        updateStats(ilahi.videoId, disliked ? { liked: false, disliked: true } : { disliked: false });
        refreshLists();
        ns.toast(disliked ? 'Bu ilahi bir daha önerilmeyecek' : 'Beğenmeme geri alındı');
    }

    // Satırdaki 👍: o ilahiyi beğenir ya da beğeniyi geri alır (çalan ilahininkiyle aynı kural).
    function toggleRowLike(videoId) {
        const liked = !statsOf(videoId).liked;
        updateStats(videoId, liked ? { liked, disliked: false, short: 0 } : { liked });
        refreshLists();
    }

    // Satırdaki 👎: ilahi bir daha önerilmez; satır listeden ve sıradan hemen çıkar. "Geri al" ile eski yerine döner.
    // Çalan ilahide yukarıdaki 👎 gibi davranır: çalmayı kesmez, ilahi sıradan çıkarılmaz, yalnız işaretlenir
    // (bir sonraki karışımda gösterilmez); tekrar basmak işareti geri alır.
    function dislikeRow(videoId) {
        if (current()?.videoId === videoId) {
            toggleDislike();
            return;
        }
        const position = state.queue.findIndex(ilahi => ilahi.videoId === videoId);
        if (position === -1) return;
        const [ilahi] = state.queue.splice(position, 1);
        if (position < state.index) state.index -= 1;
        updateStats(videoId, { liked: false, disliked: true });

        const { list } = state.elements;
        const row = [...list.querySelectorAll('.tefekkur-ilahi-row')].find(item => item.dataset.videoId === videoId);
        row?.parentElement.remove();
        if (row) state.renderedCount = Math.max(0, state.renderedCount - 1);
        if (!list.querySelector('.tefekkur-ilahi-item') && !list.querySelector('.tefekkur-ilahi-more')) renderList();
        else renderTabs();

        ns.toast('Bu ilahi bir daha önerilmeyecek', 'success', {
            label: 'Geri al',
            onClick() {
                updateStats(videoId, { disliked: false });
                const restoreAt = Math.min(position, state.queue.length);
                state.queue.splice(restoreAt, 0, ilahi);
                if (restoreAt <= state.index) state.index += 1;
                if (state.listView === 'queue') renderList();
                else renderTabs();
            }
        });
    }

    function shareCurrent() {
        const ilahi = current();
        if (!ilahi) return;
        ns.share.shareLink({
            title: ilahi.baslik,
            text: `${ilahi.baslik} — ${ilahi.kanalAdi}`,
            url: `https://www.youtube.com/watch?v=${encodeURIComponent(ilahi.videoId)}`,
            label: 'İlahi'
        });
    }

    function toggleLike() {
        const ilahi = current();
        if (!ilahi) return;
        const liked = !statsOf(ilahi.videoId).liked;
        // Beğenilen ilahi alta itilmez ve (önceden 👎 verilmişse) 👎 işareti kalkar.
        updateStats(ilahi.videoId, liked ? { liked, disliked: false, short: 0 } : { liked });
        refreshLists();
    }

    // Seçilen ilahi sıradaysa oraya atlanır, değilse sıradakinin hemen arkasına eklenip çalınır.
    // Aramadan seçilince arama kutusu temizlenir ve ilahi, çalanın hemen arkasına taşınır: araya giren
    // ilahiler kuyrukta ondan sonra durur (boşa gitmez), liste de seçilen ilahiden başlar (kaydırma gerekmez).
    // Oynatıcı henüz kurulmadıysa (tüm ilahiler beğenilmemiş olabilir) kurulur.
    function playVideo(videoId) {
        const searching = isSearching();
        let index = state.queue.findIndex(ilahi => ilahi.videoId === videoId);
        let rebuildList = searching;
        if (index === -1) {
            const ilahi = (state.ilahiler || []).find(item => item.videoId === videoId);
            if (!ilahi) return;
            index = state.index + 1;
            state.queue.splice(index, 0, ilahi);
            // Araya eklenen ilahi çizilmiş satırların arasındaysa liste yeniden kurulur.
            if (index - state.listOffset < state.renderedCount) rebuildList = true;
        } else if (searching && index !== state.index) {
            const [ilahi] = state.queue.splice(index, 1);
            // Çalandan öncekini çıkarmak çalanın sırasını bir geri çeker.
            if (index < state.index) state.index -= 1;
            index = state.index + 1;
            state.queue.splice(index, 0, ilahi);
        }
        if (searching) clearSearch();
        if (ns.ilahiPlayer.exists()) {
            goTo(index);
            if (rebuildList) renderList();
            return;
        }
        state.index = index;
        // Oynatıcı hazırlanırken de alt çubuk "yükleniyor" göstersin.
        ns.ilahiBar.engage();
        syncBar('loading');
        if (rebuildList) renderList();
        ns.ilahiPlayer.ensure(videoId)
            .then(() => {
                if (!state.visible) return;
                ns.ilahiPlayer.attach(state.elements.slot);
                playIndex(index);
            })
            .catch(error => console.warn('İlahi oynatıcısı hazırlanamadı:', error));
    }

    function selectList(view) {
        if (view === state.listView) return;
        state.listView = view;
        renderList();
    }

    function handlePlayerState(code) {
        const { STATES } = ns.ilahiPlayer;
        renderToggle();
        if (code === STATES.PLAYING) {
            clearAdvanceTimer();
            state.errorStreak = 0;
            state.started = true;
            // Oynatma hangi yoldan başlarsa başlasın (iframe'in kendi düğmesi dâhil) çubuk etkin olur.
            ns.ilahiBar.engage();
            const ilahi = current();
            if (ilahi && !state.trackStarted) {
                state.trackStarted = true;
                updateStats(ilahi.videoId, { last: Date.now() });
            }
            // Tek ses kuralı: ilahi çalarken radyo susar; Kur'an, seri ve Videolar'ın mini oynatıcısı kapanır.
            if (ns.radio.activeKey()) ns.radio.stop();
            ns.kuran?.dispose();
            ns.seri?.dispose();
            ns.nurListe?.dispose();
            ns.canli?.dispose();
            ns.anlik?.dispose();
            window.RoTaKipVideoMini?.close();
        } else if (code === STATES.ENDED) {
            finishTrack(true);
            scheduleAdvance(AUTO_NEXT_DELAY_MS);
        }
    }

    // Oynatılamayan ilahi (gömmeye kapalı, kaldırılmış) sessizce atlanır; hepsi bozuksa durulur. Henüz Oynat'a
    // basılmadıysa (`requested`) sıradaki çalmaz, yalnız hazır bekler.
    function handlePlayerError(_code, requested) {
        state.trackStarted = false;
        state.errorStreak += 1;
        if (state.errorStreak > Math.min(state.queue.length, MAX_ERROR_STREAK)) {
            syncBar('paused');
            return;
        }
        scheduleAdvance(ERROR_NEXT_DELAY_MS, { autoplay: requested });
    }

    // --- Oynatıcının yaşam döngüsü ------------------------------------------------------------

    function dispose() {
        clearAdvanceTimer();
        finishTrack(false);
        ns.ilahiPlayer.destroy();
        ns.ilahiBar.reset();
        state.queue = [];
        state.index = -1;
        state.trackStarted = false;
        state.started = false;
        state.errorStreak = 0;
        disconnectMoreObserver();
        state.renderedCount = 0;
        if (state.elements) {
            state.elements.list.replaceChildren();
            renderCurrent();
        }
    }

    function openFull() {
        state.openedAt = Date.now();
        if (window.location.pathname.replace(/\/$/, '') === '/tefekkur') {
            ns.navigate({ view: 'ilahi', bolum: 'ilahi' });
        } else if (typeof window.navigateRoTaKip === 'function') {
            window.navigateRoTaKip(TAB_URL);
        } else {
            window.location.assign(TAB_URL);
        }
    }

    // Ortak "Yukarı çık" düğmesini (shell, public/app/scroll-manager.js) bu bölümde açar/kapatır; uzun liste için.
    function setScrollToTopVisible(enabled) {
        window.dispatchEvent(new CustomEvent('rotakip:scroll-to-top-visibility', { detail: { enabled } }));
    }

    function isOnVideos() {
        return window.location.pathname.replace(/\/$/, '') === VIDEOS_PATH;
    }

    // İlahi sayfasından ayrılınca: çalmaya başlamışsa köşede mini oynatıcı kalır, başlamamışsa kaldırılır.
    function hide() {
        state.visible = false;
        setScrollToTopVisible(false);
        // Başka görünüme geçince alt çubuk kalkar; çalan ilahi köşedeki mini oynatıcıda sürer.
        ns.ilahiBar.unwatch();
        if (!ns.ilahiPlayer.exists()) return;
        if (state.started) ns.ilahiPlayer.dock();
        else dispose();
    }

    // Tefekkür sekmesinden çıkış: hedef Videolar ise oynatıcı yok edilir, aksi hâlde köşede sürer.
    function leaveTab() {
        if (isOnVideos()) dispose();
        else hide();
    }

    async function show() {
        state.visible = true;
        setScrollToTopVisible(true);
        const { slot } = state.elements;
        let ilahiler;
        try {
            ilahiler = await loadIlahiler();
        } catch (error) {
            console.warn('İlahi listesi alınamadı:', error);
            return;
        }
        if (!state.visible) return;
        if (ilahiler.length === 0) return;

        if (!ns.ilahiPlayer.exists()) {
            rebuildQueue();
            renderList();
            const first = current();
            if (!first) return;
            ns.ilahiPlayer.ensure(first.videoId).catch(error => console.warn('İlahi oynatıcısı hazırlanamadı:', error));
        } else {
            renderCurrent();
        }
        ns.ilahiPlayer.attach(slot);
        ns.ilahiBar.watch(slot);
    }

    // --- Menü: Yeni ilahi öner / videoyu bildir ----------------------------------------------------

    async function postJson(url, payload) {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || data.success === false) {
            throw new Error(data?.message || 'İşlem tamamlanamadı');
        }
        return data;
    }

    // Pencerenin içeriğini sade bir teşekkür ekranıyla değiştirir.
    function showResult(body, close, { icon, title, message }) {
        body.innerHTML = `
            <div class="tefekkur-ilahi-result">
                <span class="tefekkur-ilahi-result-icon" aria-hidden="true"><i class="${icon}"></i></span>
                <h3>${window.escapeHtml(title)}</h3>
                <p>${window.escapeHtml(message)}</p>
                <button type="button" data-autofocus>Tamam</button>
            </div>
        `;
        const button = body.querySelector('button');
        button.addEventListener('click', () => close());
        button.focus({ preventScroll: true });
    }

    function openSuggestSheet() {
        ns.openSheet({
            title: 'Yeni ilahi öner',
            labelId: 'tefekkurIlahiSuggestTitle',
            render(body, close) {
                body.innerHTML = `
                    <form class="tefekkur-ilahi-suggest" novalidate>
                        <input type="url" name="url" inputmode="url" autocomplete="off" maxlength="300" placeholder="YouTube bağlantısı" aria-label="YouTube bağlantısı" data-autofocus required>
                        <button type="submit">Gönder</button>
                    </form>
                `;
                const form = body.querySelector('form');
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    const url = form.elements.url.value.trim();
                    if (!url) return;
                    const button = form.querySelector('button');
                    button.disabled = true;
                    try {
                        const data = await postJson('/api/tefekkur/ilahi-onerileri', { url });
                        showResult(body, close, data.existing ? RESULT_MESSAGES.existing : RESULT_MESSAGES.suggested);
                    } catch (error) {
                        button.disabled = false;
                        ns.toast(error.message, 'error');
                    }
                });
            }
        });
    }

    function openReportSheet() {
        const ilahi = current();
        if (!ilahi) return;
        ns.openSheet({
            title: 'Videoyu bildir',
            labelId: 'tefekkurIlahiReportTitle',
            render(body, close) {
                body.innerHTML = `
                    <p class="tefekkur-ilahi-report-target">${window.escapeHtml(ilahi.baslik)}</p>
                    <div class="tefekkur-share-options">
                        ${REPORT_REASONS.map(reason => `<button type="button" data-reason="${reason.key}"><i class="${reason.icon}" aria-hidden="true"></i>${window.escapeHtml(reason.label)}</button>`).join('')}
                    </div>
                `;
                body.addEventListener('click', async event => {
                    const button = event.target.closest('[data-reason]');
                    if (!button || button.disabled) return;
                    body.querySelectorAll('[data-reason]').forEach(item => { item.disabled = true; });
                    try {
                        await postJson('/api/tefekkur/ilahi-bildirimleri', { videoId: ilahi.videoId, reason: button.dataset.reason });
                        showResult(body, close, RESULT_MESSAGES.reported);
                    } catch (error) {
                        body.querySelectorAll('[data-reason]').forEach(item => { item.disabled = false; });
                        ns.toast(error.message, 'error');
                    }
                });
            }
        });
    }

    function openMenuSheet() {
        ns.openSheet({
            title: 'İlahi',
            labelId: 'tefekkurIlahiMenuTitle',
            render(body, close) {
                body.innerHTML = `
                    <div class="tefekkur-share-options">
                        <button type="button" data-action="suggest"><i class="fa-regular fa-lightbulb" aria-hidden="true"></i>Yeni ilahi öner</button>
                        <button type="button" data-action="report"${current() ? '' : ' disabled'}><i class="fa-regular fa-flag" aria-hidden="true"></i>Videoyu bildir</button>
                    </div>
                `;
                body.addEventListener('click', event => {
                    const action = event.target.closest('[data-action]')?.dataset.action;
                    if (!action) return;
                    close();
                    if (action === 'suggest') openSuggestSheet();
                    else openReportSheet();
                });
            }
        });
    }

    // --- Başlatma -----------------------------------------------------------------------------

    // Mini oynatıcıdan açıldıktan hemen sonraki istem dışı dokunuşlar (ilahiyi baştan başlatmasın) yok sayılır.
    function guarded(handler) {
        return event => {
            if (Date.now() - state.openedAt < OPEN_GUARD_MS) return;
            handler(event);
        };
    }

    function bindEvents() {
        const { prev, toggle, next, like, dislike: dislikeButton, share, menu, tabs, search, searchClear, list } = state.elements;
        prev.addEventListener('click', guarded(() => goTo(state.index > 0 ? state.index - 1 : 0)));
        next.addEventListener('click', guarded(() => goTo(state.index + 1)));
        toggle.addEventListener('click', guarded(togglePlayback));
        like.addEventListener('click', guarded(toggleLike));
        dislikeButton.addEventListener('click', guarded(toggleDislike));
        share.addEventListener('click', guarded(shareCurrent));
        menu.addEventListener('click', openMenuSheet);
        search.addEventListener('input', () => {
            state.query = search.value;
            syncSearchClear();
            renderList();
        });
        searchClear.addEventListener('click', () => {
            clearSearch();
            renderList();
            search.focus({ preventScroll: true });
        });
        tabs.addEventListener('click', event => {
            const tab = event.target.closest('[data-list]');
            if (tab) selectList(tab.dataset.list);
        });
        list.addEventListener('click', guarded(event => {
            const rowLike = event.target.closest('[data-row-like]');
            if (rowLike) {
                toggleRowLike(rowLike.dataset.rowLike);
                return;
            }
            const rowDislike = event.target.closest('[data-row-dislike]');
            if (rowDislike) {
                dislikeRow(rowDislike.dataset.rowDislike);
                return;
            }
            const remove = event.target.closest('[data-remove]');
            if (remove) {
                updateStats(remove.dataset.remove, state.listView === 'liked' ? { liked: false } : { disliked: false });
                refreshLists();
                return;
            }
            const row = event.target.closest('.tefekkur-ilahi-row');
            if (!row) return;
            // Sayfa kaymaz: listede gezerken yer kaybedilmesin; üste dönmek için "Yukarı çık" düğmesi var.
            playVideo(row.dataset.videoId);
        }));
        // Videolar sekmesine (başka bir sekmeden de olsa) geçilince oynatıcı yok edilir.
        window.addEventListener('rotakip:primary-content-ready', () => {
            if (isOnVideos() && ns.ilahiPlayer.exists()) dispose();
        });
        window.addEventListener('pagehide', () => {
            if (ns.ilahiPlayer.exists()) finishTrack(false);
        });
    }

    ns.ilahi = {
        init() {
            state.elements = queryElements();
            loadStats();
            ns.ilahiPlayer.configure({
                onState: handlePlayerState,
                onError: handlePlayerError,
                onMiniToggle: togglePlayback,
                onMiniClose: dispose,
                onMiniOpen: openFull
            });
            ns.ilahiBar.configure({
                onToggle: togglePlayback,
                onPrev: () => goTo(state.index > 0 ? state.index - 1 : 0),
                onNext: () => goTo(state.index + 1),
                onLike: toggleLike,
                onDislike: toggleDislike,
                onShare: shareCurrent
            });
            bindEvents();
            renderCurrent();
        },
        show,
        hide,
        leaveTab,
        dispose,
        // Liste arka planda hazırlanır; ilahi sayfası anında açılır.
        preload() {
            return loadIlahiler().catch(() => null);
        }
    };
})();

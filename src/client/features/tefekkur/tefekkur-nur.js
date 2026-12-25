(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const N = ns.nurProgress;

    // Nur Penceresi'nin ana görünümü (`data-view="nur"`): arama, devam kartı ve dört sekme (Kitaplar, Konular, Hocalar,
    // Bizden). Her kategori aynı video listesine açılır (tefekkur-nur-liste.js).
    const API_URL = '/api/tefekkur/nur-penceresi';
    const AUTHOR = 'Bediüzzaman Said Nursi';
    const SEARCH_DELAY_MS = 250;
    const MIN_QUERY_LENGTH = 2;
    const MAX_MATCHED_CATEGORIES = 8;
    const SKELETON_CARDS = 6;
    const SKELETON_CHIP_WIDTHS = [96, 132, 84, 150, 110, 92, 140];
    const LOAD_ERROR = 'Videolar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.';

    const state = {
        elements: null,
        visible: false,
        tab: N.DEFAULT_TAB,
        overview: null,
        promise: null,
        failed: false,
        query: '',
        // Aramanın son inen sonucu; yenisi aranırken (`searching`) ekranda soluk olarak durur.
        results: null,
        searching: false,
        searchFailed: false,
        searchTimer: 0,
        searchSequence: 0
    };

    const countText = count => `${count.toLocaleString('tr')} video`;

    function loadOverview() {
        if (!state.promise) {
            state.promise = ns.fetchJson(API_URL)
                .then(data => {
                    state.overview = data;
                    state.failed = false;
                    ns.nurListe.learnNames(categories());
                    return data;
                })
                .catch(error => {
                    state.promise = null;
                    throw error;
                });
        }
        return state.promise;
    }

    function categories() {
        const { kitaplar, konular, hocalar, bizden } = state.overview;
        return [...kitaplar, ...konular.flatMap(group => group.konular), ...hocalar, ...bizden];
    }

    // --- Çizim --------------------------------------------------------------------------------

    // `visual` hazır HTML'dir (kitap kapağı ya da simge).
    function cardHtml({ anahtar, ad, sayi }, visual) {
        const name = window.escapeHtml(ad);
        return `<li><button type="button" class="tefekkur-risale-book" data-category="${window.escapeHtml(anahtar)}">
            ${visual}
            <span class="tefekkur-risale-text"><strong>${name}</strong><small>${countText(sayi)}</small></span>
            <span class="tefekkur-risale-state" aria-hidden="true"><i class="fa-solid fa-chevron-right"></i></span>
        </button></li>`;
    }

    function chipHtml({ anahtar, ad, sayi }) {
        return `<button type="button" class="tefekkur-nur-chip" data-category="${window.escapeHtml(anahtar)}">${window.escapeHtml(ad)}<small>${sayi}</small></button>`;
    }

    // "Prof. Dr. Alaaddin Başar" → "AB"
    function initials(name) {
        const words = name.replace(/\([^)]*\)/g, ' ').split(/[\s,]+/).filter(word => word && !word.endsWith('.'));
        return [words[0], words.length > 1 ? words[words.length - 1] : ''].map(word => (word || '').charAt(0).toLocaleUpperCase('tr')).join('');
    }

    function lecturerVisual({ ad, resim }) {
        return resim
            ? `<span class="tefekkur-nur-avatar"><img src="${window.escapeHtml(resim)}" alt="" width="56" height="56" loading="lazy" decoding="async"></span>`
            : `<span class="tefekkur-nur-avatar" aria-hidden="true">${window.escapeHtml(initials(ad))}</span>`;
    }

    const TAB_HTML = Object.freeze({
        kitaplar: ({ kitaplar }) => `<ul class="tefekkur-risale-books">${kitaplar
            .map(book => cardHtml(book, window.RoTaKipBookCover.create({ title: book.ad, author: AUTHOR, kind: 'risale' }).outerHTML)).join('')}</ul>`,
        konular: ({ konular }) => konular
            .map(group => `<div class="tefekkur-nur-group"><h5>${window.escapeHtml(group.ad)}</h5><div class="tefekkur-nur-chips">${group.konular.map(chipHtml).join('')}</div></div>`).join(''),
        hocalar: ({ hocalar }) => `<ul class="tefekkur-risale-books">${hocalar
            .map(hoca => cardHtml(hoca, lecturerVisual(hoca))).join('')}</ul>`,
        bizden: ({ bizden }) => `<ul class="tefekkur-risale-books">${bizden
            .map(item => cardHtml(item, '<span class="tefekkur-nur-avatar" aria-hidden="true"><i class="fa-solid fa-film"></i></span>')).join('')}</ul>`
    });

    function messageHtml(message, retry) {
        return `<p class="tefekkur-ilahi-empty">${message}${retry ? '<button type="button" class="tefekkur-seri-retry" data-nur-retry>Tekrar dene</button>' : ''}</p>`;
    }

    // Yer tutucular gelecek içeriğin biçimindedir: konularda etiketler, kitaplarda kapaklı, ötekilerde resimli kartlar.
    function skeletonHtml() {
        if (state.tab === 'konular') {
            const chips = SKELETON_CHIP_WIDTHS.map(width => `<span class="tefekkur-nur-bone is-chip" style="width:${width}px"></span>`).join('');
            return `<div class="tefekkur-nur-group tefekkur-nur-skeleton" aria-hidden="true"><span class="tefekkur-nur-bone is-line is-short"></span><div class="tefekkur-nur-chips">${chips}</div></div>`.repeat(2);
        }
        const card = `<li><span class="tefekkur-risale-book"><span class="tefekkur-nur-bone ${state.tab === 'kitaplar' ? 'is-cover' : 'is-avatar'}"></span>
            <span class="tefekkur-risale-text"><span class="tefekkur-nur-bone is-line"></span><span class="tefekkur-nur-bone is-line is-short"></span></span></span></li>`;
        return `<ul class="tefekkur-risale-books tefekkur-nur-skeleton" aria-hidden="true">${card.repeat(SKELETON_CARDS)}</ul>`;
    }

    function tabHtml() {
        if (!state.overview) return state.failed ? messageHtml(LOAD_ERROR, true) : skeletonHtml();
        return TAB_HTML[state.tab](state.overview) || '';
    }

    function isSearching() {
        return state.query.trim().length >= MIN_QUERY_LENGTH;
    }

    // Adı aramaya uyan kitap, konu, hoca ve başlıklar.
    function matchedCategories() {
        if (!state.overview) return [];
        const query = P.foldTr(state.query.trim());
        return categories()
            .filter(({ ad }) => P.foldTr(ad).includes(query))
            .slice(0, MAX_MATCHED_CATEGORIES);
    }

    function searchHtml() {
        const matched = matchedCategories();
        const chips = matched.length ? `<div class="tefekkur-nur-chips">${matched.map(chipHtml).join('')}</div>` : '';
        if (state.searchFailed) return chips + messageHtml(LOAD_ERROR, true);
        if (!state.results || (state.searching && state.results.items.length === 0)) {
            return `${chips}<div class="tefekkur-nur-results"><p class="tefekkur-nur-count">${ns.nurListe.textBone(80)}</p><ul class="tefekkur-ilahi-list">${ns.nurListe.skeletonRows()}</ul></div>`;
        }
        const { items, total } = state.results;
        if (items.length === 0) return chips + (chips ? '' : messageHtml('Aramanıza uygun video bulunamadı.', false));
        return `${chips}<div class="tefekkur-nur-results${state.searching ? ' is-stale' : ''}">
            <p class="tefekkur-nur-count" role="status">${countText(total)}</p>
            <ul class="tefekkur-ilahi-list">${items.map(ns.nurListe.rowHtml).join('')}</ul>
            ${total > items.length ? '<button type="button" class="tefekkur-nur-all" data-nur-all>Bütün sonuçları göster</button>' : ''}</div>`;
    }

    function renderResume() {
        const { resume } = state.elements;
        const last = isSearching() ? null : ns.nurListe.last();
        resume.hidden = !last;
        if (!last) return;
        resume.innerHTML = `
            <span class="tefekkur-kuran-resume-icon" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
            <span class="tefekkur-kuran-resume-text">
                <small>${last.start > 0 ? 'Kaldığınız yerden devam edin' : 'En son izlediğiniz video'}</small>
                <strong>${window.escapeHtml(last.item.baslik)}</strong>
            </span>
            ${last.start > 0 ? `<span class="tefekkur-kuran-resume-time">${P.formatTime(last.start)}</span>` : ''}
        `;
    }

    function render() {
        const { tabs, search, searchClear, content } = state.elements;
        const searching = isSearching();
        tabs.hidden = searching;
        tabs.querySelectorAll('[data-nur-tab]').forEach(button => {
            const active = button.dataset.nurTab === state.tab;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });
        if (search.value !== state.query) search.value = state.query;
        searchClear.hidden = state.query === '';
        renderResume();
        content.innerHTML = searching ? searchHtml() : tabHtml();
        content.setAttribute('aria-busy', String(searching ? state.searching : !state.overview && !state.failed));
    }

    // --- Arama --------------------------------------------------------------------------------

    async function runSearch() {
        const sequence = ++state.searchSequence;
        const firstResults = !state.results;
        try {
            const results = await ns.nurListe.search(state.query);
            if (sequence !== state.searchSequence) return;
            state.results = results;
        } catch (error) {
            if (sequence !== state.searchSequence) return;
            console.warn('Nur Penceresi araması yapılamadı:', error);
            state.searchFailed = true;
        }
        state.searching = false;
        if (!state.visible) return;
        render();
        if (firstResults) ns.nurListe.fadeIn(state.elements.content);
    }

    function setQuery(query) {
        state.query = query;
        state.searching = isSearching();
        if (!state.searching) state.results = null;
        state.searchFailed = false;
        state.searchSequence += 1;
        window.clearTimeout(state.searchTimer);
        if (state.searching) state.searchTimer = window.setTimeout(runSearch, SEARCH_DELAY_MS);
        render();
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    async function show(tab) {
        const { content } = state.elements;
        const previousTab = state.visible ? state.tab : null;
        state.visible = true;
        state.tab = Object.hasOwn(N.TABS, tab || '') ? tab : N.DEFAULT_TAB;
        render();
        if (state.overview) {
            if (previousTab && previousTab !== state.tab) ns.nurListe.fadeIn(content);
            return;
        }
        try {
            await loadOverview();
        } catch (error) {
            console.warn('Nur Penceresi kategorileri alınamadı:', error);
            state.failed = true;
        }
        if (!state.visible) return;
        render();
        ns.nurListe.fadeIn(content);
    }

    function handleContentClick(event) {
        const category = event.target.closest('[data-category]');
        if (category) {
            ns.navigate(N.routeFor(category.dataset.category));
            return;
        }
        const row = event.target.closest('[data-video-id]');
        if (row) {
            const item = state.results?.items.find(({ videoId }) => videoId === row.dataset.videoId);
            if (item) ns.nurListe.open(N.routeFor(N.SEARCH_MODE, state.query), item);
            return;
        }
        if (event.target.closest('[data-nur-all]')) {
            ns.navigate(N.routeFor(N.SEARCH_MODE, state.query));
            return;
        }
        if (event.target.closest('[data-nur-retry]')) {
            state.failed = false;
            if (isSearching()) setQuery(state.query);
            else show(state.tab);
        }
    }

    ns.nur = {
        init() {
            state.elements = {
                resume: document.getElementById('tefekkurNurResume'),
                tabs: document.getElementById('tefekkurNurTabs'),
                search: document.getElementById('tefekkurNurSearch'),
                searchClear: document.getElementById('tefekkurNurSearchClear'),
                content: document.getElementById('tefekkurNurContent')
            };
            const { resume, tabs, search, searchClear, content } = state.elements;
            content.addEventListener('click', handleContentClick);
            ns.nurListe.revealImages(content);
            // Sekme değişimi geçmişe yeni kayıt eklemez; geri tuşu Tefekkür'ün ana listesine döner.
            tabs.addEventListener('click', event => {
                const button = event.target.closest('[data-nur-tab]');
                if (button && button.dataset.nurTab !== state.tab) ns.navigate(N.routeFor(button.dataset.nurTab), { replace: true });
            });
            search.addEventListener('input', () => setQuery(search.value));
            searchClear.addEventListener('click', event => {
                event.preventDefault();
                setQuery('');
                search.focus();
            });
            resume.addEventListener('click', () => {
                const last = ns.nurListe.last();
                if (last) ns.nurListe.open(N.routeFor(last.item.mod, last.item.ara), last.item);
            });
            // Hesaptaki kayıt sonradan gelirse devam kartı güncellenir (kaydı önce tefekkur-nur-liste.js okur).
            window.addEventListener('storage', event => {
                if (event.key === ns.nurListe.STORAGE_KEY && state.visible) renderResume();
            });
        },
        show,
        hide() {
            state.visible = false;
        },
        preload() {
            return loadOverview().catch(() => null);
        }
    };
})();

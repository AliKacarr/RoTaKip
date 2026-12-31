// Kitaplık › Ara (`/kitaplik?arama=<sorgu>`): Risale-i Nur, Kur'an-ı Kerim, Cevşen, Tesbihat, evrad kitapları ve makalelerde
// arama. Ana sayfadaki arama kutusu bu görünümü açar (books.js `openSearch`). Arama sunucudadır:
// GET /api/books/search (src/server/modules/books/book-search.service.js), makaleler aynı anda
// GET /api/articles/search ile (articles.js `searchArticles`).
// Genel bakış sonuçları raflara göre gruplar: her kitap kaç yerde geçtiğiyle tek satırdır (`limit=0`, yalnız
// sayılar). Satıra dokununca o kitabın sonuçları açılır (`&sonuc=<slug>`, geçmişe kayıt eklenir; Makaleler
// için `&sonuc=makaleler`): bölüm/sayfa, alıntı, önizleme düğmesi (paragrafın tamamı, Kitabı aç, kopyala,
// paylaş) ve önceki/sonraki kitaba geçiş. Aranacak kitaplar (Makaleler dahil) ve arama ayarları cihazda
// `rotakip:books:search-settings` anahtarında tutulur; son aramalar okuyucudaki "Kitapta ara" ile ortaktır
// (book-search-sheet.js). Sonuca dokununca kitap o yerde açılır; "Kitap açıldığında buraya geri dönülebilsin"
// açıkken geri tuşu sonuç listesine döner, kapalıyken sonuç kaydının yerine geçer.
(function () {
    'use strict';

    const SETTINGS_KEY = 'rotakip:books:search-settings';
    const SEARCH_KINDS = ['kuran', 'cevsen', 'tesbihat', 'evrad', 'risale'];
    const HISTORY_MARKER = 'rotakipArticles';
    const LIVE_DELAY_MS = 300;
    // Aynı istek (sorgu + ayarlar + kitap + sayfa) kısa süre yeniden sorulmaz: genel bakışa dönüş, kitaplar
    // arası geçiş, silip yeniden yazma beklemeden açılır.
    const RESPONSE_CACHE_SIZE = 40;
    const RESPONSE_CACHE_MS = 5 * 60 * 1000;
    const MIN_LETTERS = 2;
    // "Aranacak kitaplar"da makaleler tek bir seçenektir; sonuç sayfası adresi de bu adı taşır.
    const ARTICLES = { slug: 'makaleler', title: 'Makaleler', kind: 'makale' };
    const MODES = [
        ['all', 'Kelimelerin tümünü içeren', 'iman hakikat › ikisi de geçen yerler', 'Kelimelerin tümü'],
        ['exact', 'Aynen yazıldığı gibi', 'iman hakikat › yalnız bu sırayla, bitişik', 'Aynen yazıldığı gibi'],
        ['any', 'Kelimelerin herhangi birini içeren', 'iman hakikat › biri geçse yeter', 'Herhangi biri']
    ];
    const OPTIONS = [
        ['quotes', 'Tırnaklıları da getir (yazılmasa da)', 'kuran › Kur’an'],
        ['hats', 'Şapkalıları da getir (yazılmasa da)', 'hakiki › hakikî'],
        ['similar', 'Benzer harfleri bul (ç/c, ş/s gibi)', 'sukur › şükür (c/ç, s/ş gibi)']
    ];
    // Raflar: "Aranacak kitaplar" paneli ve sonuçların gruplanması.
    const SHELVES = [
        { key: 'kuran', title: "Kur'an ve Evrad", match: book => book.kind !== 'risale' && book.kind !== ARTICLES.kind },
        { key: 'risale', title: 'Risale-i Nur Külliyatı', match: book => book.kind === 'risale' },
        { key: 'makaleler', title: 'Makaleler', match: book => book.kind === ARTICLES.kind }
    ];

    function node(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    function icon(name) {
        const element = node('i', name);
        element.setAttribute('aria-hidden', 'true');
        return element;
    }

    function readSettings() {
        let stored = {};
        try {
            stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}') || {};
        } catch (_error) {
            stored = {};
        }
        return {
            mode: MODES.some(([key]) => key === stored.mode) ? stored.mode : 'all',
            quotes: stored.quotes !== false,
            hats: stored.hats !== false,
            similar: stored.similar !== false,
            returnable: stored.returnable !== false,
            // Seçilmeyen kitaplar saklanır: sonradan eklenen kitap kendiliğinden aramaya girer.
            excluded: Array.isArray(stored.excluded) ? stored.excluded.filter(slug => typeof slug === 'string') : []
        };
    }

    function writeSettings(settings) {
        try {
            window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch (_error) {
            // Depolama kapalıysa ayarlar yalnız bu oturumda geçerlidir.
        }
    }

    function letterCount(text) {
        return (String(text).match(/[\p{L}\p{N}]/gu) || []).length;
    }

    function formatCount(value) {
        return Number(value || 0).toLocaleString('tr-TR');
    }

    // Metni [başlangıç, bitiş) aralıklarını <mark> ile sararak bir öğeye yazar.
    function appendMarked(target, text, ranges) {
        let cursor = 0;
        for (const [from, to] of ranges || []) {
            if (from < cursor) continue;
            if (from > cursor) target.append(text.slice(cursor, from));
            target.append(node('mark', '', text.slice(from, to)));
            cursor = to;
        }
        if (cursor < text.length) target.append(text.slice(cursor));
        return target;
    }

    // Tek tik (☑), tire (☐-) ya da boş kutu: rafta ya da tümünde bir kısmı seçiliyse yarım.
    function checkbox(state) {
        const box = node('span', 'library-search-check');
        box.dataset.state = state;
        box.setAttribute('aria-hidden', 'true');
        box.append(icon(state === 'mixed' ? 'fa-solid fa-minus' : 'fa-solid fa-check'));
        return box;
    }

    function readTarget() {
        const value = new URLSearchParams(window.location.search).get('sonuc');
        return value ? value.trim().slice(0, 120) : '';
    }

    function create(library) {
        const section = library.page.querySelector('.articles-view[data-view="book-search"]');
        if (!section) return null;
        const overview = section.querySelector('.library-search-overview');
        const form = section.querySelector('[data-library-search-form]');
        const input = form.elements.q;
        const clear = form.querySelector('[data-library-search-clear]');
        const voice = form.querySelector('[data-library-search-voice]');
        const booksChip = section.querySelector('[data-library-search-books]');
        const settingsChip = section.querySelector('[data-library-search-settings]');
        const summary = section.querySelector('.library-search-summary');
        const groups = section.querySelector('.library-search-groups');
        const intro = section.querySelector('.library-search-intro');
        const history = section.querySelector('.library-search-history');
        const historyList = history.querySelector('ul');
        const detail = section.querySelector('.library-search-detail');
        const detailTitle = detail.querySelector('.library-search-detail-title');
        const detailLead = detail.querySelector('.library-search-detail-lead');
        const detailIndex = detail.querySelector('.library-search-detail-index');
        const previousButton = detail.querySelector('[data-library-search-step="-1"]');
        const nextButton = detail.querySelector('[data-library-search-step="1"]');
        const hitList = detail.querySelector('.library-search-hits');
        const articleList = detail.querySelector('.library-search-articles-list');
        const more = detail.querySelector('.library-search-more');
        const sheetTools = window.RoTaKipBookSearchSheet;
        const settings = readSettings();
        const collapsed = new Set();
        const state = {
            query: '', key: '', total: 0, counts: {}, loading: false, controller: null, sequence: 0, timer: 0,
            articleController: null, articles: [], articleTotal: 0, overviewTop: 0
        };
        // Açık kitap sonuç sayfası: { slug, query, total, hits, next, loading, controller, sequence }.
        let page = null;
        let observer = null;
        let warmed = false;

        function searchableBooks() {
            return library.books.filter(book => SEARCH_KINDS.includes(book.kind) && !book.contentOf);
        }

        // "Aranacak kitaplar"daki seçenekler: kitaplar ve en sonda Makaleler.
        function searchTargets() {
            return [...searchableBooks(), ARTICLES];
        }

        function selectedBooks() {
            const excluded = new Set(settings.excluded);
            return searchableBooks().filter(book => !excluded.has(book.slug));
        }

        function articlesSelected() {
            return !settings.excluded.includes(ARTICLES.slug);
        }

        function updateChips() {
            const books = searchableBooks();
            const selected = selectedBooks().length;
            booksChip.querySelector('span').textContent = books.length ? `${selected} kitap` : 'Kitaplar';
            booksChip.classList.toggle('is-narrowed', Boolean(books.length) && (selected < books.length || !articlesSelected()));
            settingsChip.querySelector('span').textContent = MODES.find(([key]) => key === settings.mode)[3];
        }

        function requestKey(query) {
            const excluded = [...settings.excluded].sort().join(',');
            return [query, settings.mode, settings.quotes, settings.hats, settings.similar, excluded].join('|');
        }

        function searchUrl(query, target = '') {
            return `/kitaplik?arama=${encodeURIComponent(query)}${target ? `&sonuc=${encodeURIComponent(target)}` : ''}`;
        }

        function setUrl(query) {
            if (library.currentView() !== 'book-search') return;
            const url = searchUrl(query, page?.slug);
            if (`${window.location.pathname}${window.location.search}` !== url) {
                window.history.replaceState(window.history.state, '', url);
            }
        }

        function setSummary(content) {
            if (typeof content === 'string') summary.textContent = content;
            else summary.replaceChildren(...content);
            summary.hidden = !summary.textContent;
        }

        // Yükleme için tek gösterge: kısa bir nokta animasyonu (ekranın ortasına itilmez).
        function compactLoader() {
            const loader = library.manager.createLoader();
            loader.classList.add('is-compact');
            return loader;
        }

        function setLoading(loading) {
            groups.classList.toggle('is-stale', loading);
            if (loading) groups.setAttribute('aria-busy', 'true');
            else groups.removeAttribute('aria-busy');
        }

        function showIntro() {
            groups.replaceChildren();
            setSummary('');
            const items = sheetTools?.readHistory?.() || [];
            historyList.replaceChildren(...items.slice(0, 10).map(item => {
                const row = node('li');
                const button = node('button', 'library-search-history-item');
                button.type = 'button';
                button.dataset.librarySearchHistory = item;
                button.append(icon('fa-solid fa-clock-rotate-left'), node('span', '', item));
                row.append(button);
                return row;
            }));
            history.hidden = !items.length;
            intro.hidden = false;
        }

        function remember(query) {
            if (!sheetTools?.readHistory || !query) return;
            sheetTools.writeHistory(sheetTools.addToHistory(sheetTools.readHistory(), query));
        }

        function cancel() {
            window.clearTimeout(state.timer);
            state.timer = 0;
            state.controller?.abort();
            state.controller = null;
            state.articleController?.abort();
            state.articleController = null;
            state.sequence += 1;
            state.loading = false;
            setLoading(false);
        }

        function failureMessage(error) {
            if (navigator.onLine === false) return 'Arama için internet bağlantısı gerekiyor.';
            return error?.message && error.status === 400 ? error.message : 'Arama yapılamadı. Lütfen tekrar deneyin.';
        }

        function searchParams(query) {
            return new URLSearchParams({
                q: query,
                mode: settings.mode,
                quotes: settings.quotes ? '1' : '0',
                hats: settings.hats ? '1' : '0',
                similar: settings.similar ? '1' : '0'
            });
        }

        const responses = new Map();

        async function requestBooks(params, controller) {
            const key = params.toString();
            const cached = responses.get(key);
            if (cached && Date.now() - cached.at < RESPONSE_CACHE_MS) return cached.data;
            const response = await fetch(`/api/books/search?${key}`, {
                signal: controller.signal,
                headers: { Accept: 'application/json' }
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) {
                const error = new Error(data?.message || 'Arama yapılamadı');
                error.status = response.status;
                throw error;
            }
            responses.delete(key);
            responses.set(key, { data, at: Date.now() });
            if (responses.size > RESPONSE_CACHE_SIZE) responses.delete(responses.keys().next().value);
            return data;
        }

        // Genel bakış yalnız kitap başına sayıları ister (`limit=0`).
        function fetchCounts(query) {
            const books = selectedBooks();
            if (!books.length) return Promise.resolve({ total: 0, counts: {} });
            const params = searchParams(query);
            params.set('limit', '0');
            if (settings.excluded.some(slug => slug !== ARTICLES.slug)) params.set('books', books.map(book => book.slug).join(','));
            state.controller = new AbortController();
            return requestBooks(params, state.controller);
        }

        // Makale araması kitap aramasından bağımsızdır: başarısız olursa yalnız Makaleler rafı görünmez.
        async function fetchArticles(query) {
            if (!articlesSelected() || !library.manager?.searchArticles) return { total: 0, articles: [] };
            state.articleController = new AbortController();
            try {
                return await library.manager.searchArticles(query, { signal: state.articleController.signal });
            } catch (error) {
                if (error?.name === 'AbortError') throw error;
                console.warn('Makale araması yapılamadı:', error);
                return { total: 0, articles: [] };
            }
        }

        // Sonuç bulunan kitaplar raf sırasıyla (Kur'an ve evrad, Risale, Makaleler), kitap listesindeki sırada.
        function resultEntries() {
            const entries = [];
            for (const shelf of SHELVES) {
                if (shelf.key === ARTICLES.slug) {
                    if (state.articleTotal) entries.push({ slug: ARTICLES.slug, title: ARTICLES.title, count: state.articleTotal, shelf });
                    continue;
                }
                for (const book of searchableBooks().filter(shelf.match)) {
                    const count = state.counts[book.slug];
                    if (count) entries.push({ slug: book.slug, title: book.title, count, shelf });
                }
            }
            return entries;
        }

        function bookRow(entry) {
            const row = node('li');
            const button = node('button', 'library-search-book');
            button.type = 'button';
            button.dataset.librarySearchBook = entry.slug;
            button.setAttribute('aria-label', `${entry.title}: ${formatCount(entry.count)} sonuç`);
            button.append(node('span', 'library-search-book-title', entry.title),
                node('span', 'library-search-count', formatCount(entry.count)), icon('fa-solid fa-chevron-right'));
            row.append(button);
            return row;
        }

        function renderGroups() {
            const entries = resultEntries();
            const children = [];
            for (const shelf of SHELVES) {
                const items = entries.filter(entry => entry.shelf === shelf);
                if (!items.length) continue;
                const total = items.reduce((sum, entry) => sum + entry.count, 0);
                const group = node('section', 'library-search-group');
                group.dataset.shelf = shelf.key;
                const head = node('button', 'library-search-group-head');
                head.type = 'button';
                const text = node('span', 'library-search-group-text');
                text.append(node('strong', '', shelf.title));
                // Makaleler rafının tek satırı vardır: başlığın kendisi sonuçları açar.
                if (shelf.key === ARTICLES.slug) {
                    head.dataset.librarySearchBook = ARTICLES.slug;
                    text.append(node('small', '', 'Ateizm Fikrine Cevaplar'));
                    head.append(icon('fa-solid fa-newspaper'), text, node('span', 'library-search-group-count', formatCount(total)),
                        icon('fa-solid fa-chevron-right'));
                    group.append(head);
                    children.push(group);
                    continue;
                }
                const open = !collapsed.has(shelf.key);
                head.dataset.librarySearchShelf = shelf.key;
                head.setAttribute('aria-expanded', String(open));
                text.append(node('small', '', `${items.length} kitap`));
                head.append(icon('fa-solid fa-chevron-down'), text, node('span', 'library-search-group-count', formatCount(total)));
                const list = node('ul', 'library-search-books');
                list.hidden = !open;
                list.append(...items.map(bookRow));
                group.append(head, list);
                children.push(group);
            }
            groups.replaceChildren(...children);
            const bookCount = entries.filter(entry => entry.slug !== ARTICLES.slug).length;
            const total = state.total + state.articleTotal;
            if (!total) {
                setSummary('Eşleşme bulunamadı. Arama ayarlarını genişletmeyi deneyin.');
                return;
            }
            const parts = [];
            if (bookCount) parts.push(`${bookCount} kitapta`);
            if (state.articleTotal) parts.push(`${formatCount(state.articleTotal)} makalede`);
            setSummary([node('strong', '', formatCount(total)), ` bulunan · ${parts.join(' · ')}`]);
        }

        async function run(query, { force = false } = {}) {
            const text = query.trim();
            if (letterCount(text) < MIN_LETTERS) {
                cancel();
                state.query = '';
                state.key = '';
                setUrl(text);
                showIntro();
                return;
            }
            const key = requestKey(text);
            if (!force && key === state.key) return;
            if (!library.books.length) await library.loadList().catch(() => {});
            cancel();
            const sequence = state.sequence;
            Object.assign(state, { query: text, key, loading: true });
            setUrl(text);
            intro.hidden = true;
            setLoading(true);
            if (!groups.childElementCount) groups.replaceChildren(compactLoader());
            const articlesRequest = fetchArticles(text);
            try {
                const [data, found] = await Promise.all([fetchCounts(text), articlesRequest]);
                if (sequence !== state.sequence) return;
                Object.assign(state, {
                    total: data.total, counts: data.counts || {}, articles: found.articles, articleTotal: found.total
                });
                renderGroups();
            } catch (error) {
                if (error?.name === 'AbortError' || sequence !== state.sequence) return;
                state.key = '';
                // Kitap araması düşse de gelen makale sonuçları gösterilir.
                const found = await articlesRequest.catch(() => null);
                if (sequence !== state.sequence) return;
                Object.assign(state, { total: 0, counts: {}, articles: found?.articles || [], articleTotal: found?.total || 0 });
                renderGroups();
                setSummary(failureMessage(error));
            } finally {
                if (sequence === state.sequence) {
                    state.loading = false;
                    setLoading(false);
                    if (page) updateDetailNav();
                }
            }
        }

        function schedule() {
            window.clearTimeout(state.timer);
            state.timer = window.setTimeout(() => {
                state.timer = 0;
                run(input.value);
            }, LIVE_DELAY_MS);
        }

        function rerun() {
            updateChips();
            if (state.query) run(state.query, { force: true });
        }

        // ---------- Kitabın sonuçları (`&sonuc=<slug>`) ----------

        function targetTitle(slug) {
            if (slug === ARTICLES.slug) return ARTICLES.title;
            return library.books.find(book => book.slug === slug)?.title || 'Sonuçlar';
        }

        function updateDetailNav() {
            if (!page) return;
            detailTitle.textContent = targetTitle(page.slug);
            const entries = resultEntries();
            const position = entries.findIndex(entry => entry.slug === page.slug);
            const previous = position > 0 ? entries[position - 1] : null;
            const following = position >= 0 ? entries[position + 1] : null;
            detailIndex.textContent = position >= 0 ? `${position + 1} / ${entries.length}` : '';
            previousButton.disabled = !previous;
            previousButton.dataset.target = previous?.slug || '';
            previousButton.querySelector('span').textContent = previous?.title || 'Önceki kitap';
            nextButton.disabled = !following;
            nextButton.dataset.target = following?.slug || '';
            nextButton.querySelector('span').textContent = following?.title || 'Sonraki kitap';
            const count = page.total ?? entries[position]?.count;
            detailLead.textContent = `${count === undefined ? '' : `${formatCount(count)} bulunan · `}“${page.query}”`;
        }

        function renderHit(hit) {
            const row = node('li', 'library-search-hit');
            const open = node('button', 'library-search-hit-open');
            open.type = 'button';
            open.dataset.librarySearchHit = '';
            open.hitData = hit;
            const meta = node('span', 'library-search-hit-meta');
            meta.append(node('span', 'library-search-hit-heading', hit.heading || hit.location), node('span', 'library-search-hit-spot', hit.spot || ''));
            const text = node('span', 'library-search-hit-text');
            if (hit.arabic) {
                text.dir = 'rtl';
                text.classList.add('is-arabic');
            }
            appendMarked(text, hit.excerpt, hit.highlights);
            window.RoTaKipArabicMarks?.decorate(text);
            open.append(meta, text);
            const preview = node('button', 'library-search-hit-preview');
            preview.type = 'button';
            preview.dataset.librarySearchPreview = '';
            preview.hitData = hit;
            preview.setAttribute('aria-label', 'Paragrafın tamamını göster');
            preview.title = 'Paragrafın tamamı';
            preview.append(icon('fa-solid fa-up-right-and-down-left-from-center'));
            row.append(open, preview);
            return row;
        }

        function cancelPage() {
            if (!page) return;
            page.controller?.abort();
            page.controller = null;
            page.sequence += 1;
            page.loading = false;
            observer?.disconnect();
        }

        async function loadHits() {
            if (!page || page.loading || page.next === null) return;
            const current = page;
            const sequence = ++current.sequence;
            const first = current.next === 0;
            current.loading = true;
            more.querySelector('button').disabled = true;
            more.querySelector('span').textContent = 'Yükleniyor…';
            if (first) hitList.replaceChildren(compactLoader());
            const params = searchParams(current.query);
            params.set('books', current.slug);
            params.set('full', '1');
            if (current.next) params.set('offset', String(current.next));
            current.controller = new AbortController();
            try {
                const data = await requestBooks(params, current.controller);
                if (page !== current || sequence !== current.sequence) return;
                current.next = data.next;
                current.total = data.total;
                if (first) hitList.replaceChildren();
                current.hits.push(...data.hits);
                hitList.append(...data.hits.map(renderHit));
                if (first && !data.total) hitList.append(node('li', 'library-search-empty', 'Bu kitapta eşleşme kalmadı.'));
                updateDetailNav();
            } catch (error) {
                if (error?.name === 'AbortError' || page !== current || sequence !== current.sequence) return;
                if (first) {
                    hitList.replaceChildren(node('li', 'library-search-empty', failureMessage(error)));
                    current.next = 0;
                } else {
                    library.showToast(failureMessage(error));
                }
            } finally {
                if (page === current && sequence === current.sequence) {
                    current.loading = false;
                    current.controller = null;
                    updateMore();
                }
            }
        }

        function updateMore() {
            more.hidden = !page || page.slug === ARTICLES.slug || page.next === null;
            more.querySelector('button').disabled = false;
            more.querySelector('span').textContent = page?.next === 0 ? 'Tekrar dene' : 'Daha fazla sonuç';
            observer?.disconnect();
            if (!more.hidden && page.next && window.IntersectionObserver) {
                observer ||= new IntersectionObserver(entries => {
                    if (entries.some(entry => entry.isIntersecting) && library.currentView() === 'book-search') loadHits();
                }, { rootMargin: '400px 0px' });
                observer.observe(more);
            }
        }

        function showDetail(slug, query = state.query) {
            if (page?.slug === slug && page.query === query) {
                updateDetailNav();
                updateMore();
                return;
            }
            cancelPage();
            page = { slug, query, total: undefined, hits: [], next: 0, loading: false, controller: null, sequence: 0 };
            overview.hidden = true;
            detail.hidden = false;
            hitList.replaceChildren();
            articleList.replaceChildren();
            const articles = slug === ARTICLES.slug;
            hitList.hidden = articles;
            articleList.hidden = !articles;
            updateDetailNav();
            if (articles) {
                page.next = null;
                page.total = state.articles.length && state.query === query ? state.articleTotal : undefined;
                showArticles();
                updateDetailNav();
                updateMore();
            } else {
                loadHits();
            }
        }

        async function showArticles() {
            const current = page;
            // Adres doğrudan açıldıysa makale sonuçları henüz gelmemiş olabilir (aynı sorgu önbellektedir).
            let { articles } = state;
            if (current.total === undefined) {
                articleList.replaceChildren(compactLoader());
                const found = await library.manager.searchArticles?.(current.query).catch(() => null);
                if (page !== current) return;
                articles = found?.articles || [];
                current.total = found?.total || 0;
                updateDetailNav();
            }
            articleList.replaceChildren(...articles.map((article, index) =>
                library.manager.createArticleCard(article, Math.min(index, 5), article.matches)));
            if (!articles.length) articleList.append(node('p', 'library-search-empty', 'Makalelerde eşleşme bulunamadı.'));
        }

        function showOverview() {
            if (!page) return false;
            cancelPage();
            page = null;
            detail.hidden = true;
            overview.hidden = false;
            more.hidden = true;
            return true;
        }

        function openDetail(slug) {
            if (!state.query) return;
            state.overviewTop = window.scrollY;
            remember(state.query);
            window.history.pushState({ [HISTORY_MARKER]: true, librarySearchDetail: true }, '', searchUrl(state.query, slug));
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            showDetail(slug);
        }

        // Önceki/sonraki kitap: geçmişe yeni kayıt eklenmez, geri tuşu yine genel bakışa döner.
        function stepDetail(slug) {
            if (!slug || !page) return;
            window.history.replaceState(window.history.state, '', searchUrl(state.query, slug));
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            showDetail(slug);
        }

        function closeDetail() {
            if (window.history.state?.librarySearchDetail) {
                window.history.back();
                return;
            }
            window.history.replaceState(window.history.state, '', searchUrl(state.query));
            showOverview();
            window.scrollTo({ top: state.overviewTop, left: 0, behavior: 'auto' });
        }

        // ---------- Önizleme: paragrafın tamamı ----------

        function hitSource(hit) {
            return [hit.title, hit.heading, hit.spot].filter(Boolean).join(' · ');
        }

        function openPreview(hit) {
            if (library.openSheet || library.swallowPop) return;
            const paragraph = hit.paragraph || { excerpt: hit.excerpt, highlights: hit.highlights };
            const content = node('div', 'library-search-preview');
            const text = node('p', 'library-search-preview-text');
            if (hit.arabic) {
                text.dir = 'rtl';
                text.classList.add('is-arabic');
            }
            appendMarked(text, paragraph.excerpt, paragraph.highlights);
            window.RoTaKipArabicMarks?.decorate(text);
            const actions = node('div', 'library-search-preview-actions');
            const openBook = node('button', 'library-search-sheet-button is-primary');
            openBook.type = 'button';
            openBook.append(icon('fa-solid fa-book-open'), node('span', '', 'Kitabı aç'));
            const copy = node('button', 'library-search-preview-icon');
            copy.type = 'button';
            copy.setAttribute('aria-label', 'Metni kopyala');
            copy.title = 'Kopyala';
            copy.append(icon('fa-regular fa-copy'));
            const share = node('button', 'library-search-preview-icon');
            share.type = 'button';
            share.setAttribute('aria-label', 'Metni paylaş');
            share.title = 'Paylaş';
            share.append(icon('fa-solid fa-share-nodes'));
            actions.append(openBook, copy, share);
            content.append(text, actions);
            const plain = `${paragraph.excerpt}\n\n— ${hitSource(hit)}`;
            const toast = message => library.showToast(message);
            openBook.addEventListener('click', () => openHit(hit));
            copy.addEventListener('click', () => window.RoTaKipBookSelection?.copy(plain, toast));
            share.addEventListener('click', () => window.RoTaKipBookSelection?.share(plain, toast));
            library.openLibrarySheet({
                title: [hit.title, hit.spot].filter(Boolean).join(' · '),
                subtitle: hit.heading || '',
                className: 'library-search-preview-sheet',
                content
            });
        }

        // Kitap açılınca okuyucudaki arama çubuğu bu kitabın sonuçlarıyla başlar (book-search-bar.js).
        function openHit(hit) {
            const current = page;
            const query = current?.query || state.query;
            remember(query);
            const hits = current?.hits.length ? current.hits : [hit];
            library.searchBar?.start({
                query,
                params: searchParams(query).toString(),
                slug: hit.slug,
                title: hit.title,
                total: current?.total ?? hits.length,
                hits: hits.slice(),
                index: Math.max(0, hits.indexOf(hit)),
                returnUrl: searchUrl(query, hit.slug),
                returnable: settings.returnable
            });
            library.openBook(hit.slug, hit.position, { replace: !settings.returnable });
        }

        // ---------- Aranacak kitaplar ----------

        function openBooks() {
            if (library.openSheet || library.swallowPop) return;
            if (!searchableBooks().length) {
                library.loadList().then(() => {
                    updateChips();
                    if (searchableBooks().length) openBooks();
                }).catch(() => library.showToast('Kitap listesi alınamadı.'));
                return;
            }
            const books = searchTargets();
            const draft = new Set(books.filter(book => !settings.excluded.includes(book.slug)).map(book => book.slug));
            const expanded = new Set();
            const shelves = SHELVES.map(shelf => ({ ...shelf, books: books.filter(shelf.match) })).filter(shelf => shelf.books.length);
            const content = node('div', 'library-search-picker');
            const rows = node('div', 'library-search-picker-list');
            const actions = node('div', 'library-search-sheet-actions');
            const cancelButton = node('button', 'library-search-sheet-button', 'Vazgeç');
            const apply = node('button', 'library-search-sheet-button is-primary', 'Uygula');
            cancelButton.type = 'button';
            apply.type = 'button';
            actions.append(cancelButton, apply);
            content.append(rows, actions);
            let sheet = null;

            const stateOf = items => {
                const chosen = items.filter(book => draft.has(book.slug)).length;
                return chosen === items.length ? 'on' : chosen ? 'mixed' : 'off';
            };
            const subtitleText = () => {
                const chosen = books.filter(book => book.kind !== ARTICLES.kind && draft.has(book.slug)).length;
                const total = books.length - 1;
                return `${chosen} / ${total} kitap seçili${draft.has(ARTICLES.slug) ? ' · Makaleler' : ''}`;
            };

            function choiceRow(className, title, lead, checkState, onToggle) {
                const row = node('button', `library-search-choice ${className}`);
                row.type = 'button';
                row.setAttribute('role', 'checkbox');
                row.setAttribute('aria-checked', checkState === 'on' ? 'true' : checkState === 'mixed' ? 'mixed' : 'false');
                const text = node('span', 'library-search-choice-text');
                text.append(node('strong', '', title));
                if (lead) text.append(node('small', '', lead));
                row.append(checkbox(checkState), text);
                row.addEventListener('click', onToggle);
                return row;
            }

            function setAll(items, on) {
                items.forEach(book => (on ? draft.add(book.slug) : draft.delete(book.slug)));
                render();
            }

            function render() {
                const all = stateOf(books);
                const children = [choiceRow('is-all', 'Tümünü seç', '', all, () => setAll(books, all !== 'on'))];
                for (const shelf of shelves) {
                    const shelfState = stateOf(shelf.books);
                    // Makaleler tek seçenektir: açılır liste yoktur.
                    if (shelf.key === ARTICLES.slug) {
                        const group = node('div', 'library-search-shelf');
                        const head = node('div', 'library-search-shelf-head');
                        head.append(choiceRow('is-shelf', shelf.title, 'Ateizm Fikrine Cevaplar', shelfState,
                            () => setAll(shelf.books, shelfState !== 'on')));
                        group.append(head);
                        children.push(group);
                        continue;
                    }
                    const chosen = shelf.books.filter(book => draft.has(book.slug)).length;
                    const group = node('div', 'library-search-shelf');
                    const head = node('div', 'library-search-shelf-head');
                    const toggle = node('button', 'library-search-shelf-toggle');
                    toggle.type = 'button';
                    const open = expanded.has(shelf.key);
                    toggle.setAttribute('aria-expanded', String(open));
                    toggle.setAttribute('aria-label', `${shelf.title}: kitapları ${open ? 'gizle' : 'göster'}`);
                    toggle.append(icon('fa-solid fa-chevron-down'));
                    toggle.addEventListener('click', () => {
                        if (open) expanded.delete(shelf.key);
                        else expanded.add(shelf.key);
                        render();
                    });
                    head.append(
                        choiceRow('is-shelf', shelf.title, `${chosen} / ${shelf.books.length} kitap`, shelfState,
                            () => setAll(shelf.books, shelfState !== 'on')),
                        toggle
                    );
                    group.append(head);
                    if (open) {
                        const inner = node('div', 'library-search-shelf-books');
                        inner.append(...shelf.books.map(book => choiceRow('is-book', book.title, '',
                            draft.has(book.slug) ? 'on' : 'off', () => {
                                if (draft.has(book.slug)) draft.delete(book.slug);
                                else draft.add(book.slug);
                                render();
                            })));
                        group.append(inner);
                    }
                    children.push(group);
                }
                rows.replaceChildren(...children);
                apply.disabled = !draft.size;
                const subtitle = sheet?.element.querySelector('.rk-sheet-subtitle');
                if (subtitle) subtitle.textContent = subtitleText();
            }

            cancelButton.addEventListener('click', () => library.hideSheet());
            apply.addEventListener('click', () => {
                if (!draft.size) return;
                settings.excluded = books.filter(book => !draft.has(book.slug)).map(book => book.slug);
                writeSettings(settings);
                library.hideSheet();
                rerun();
            });
            sheet = library.openLibrarySheet({
                title: 'Aranacak kitaplar',
                subtitle: subtitleText(),
                className: 'library-search-sheet',
                content
            });
            render();
        }

        // ---------- Arama ayarları ----------

        function openSettings() {
            if (library.openSheet || library.swallowPop) return;
            const content = node('div', 'library-search-settings');
            const modes = node('div', 'library-search-modes');
            modes.setAttribute('role', 'radiogroup');
            modes.setAttribute('aria-label', 'Kelimeler');

            function renderModes() {
                modes.replaceChildren(...MODES.map(([key, title, example]) => {
                    const row = node('button', 'library-search-mode');
                    row.type = 'button';
                    row.setAttribute('role', 'radio');
                    row.setAttribute('aria-checked', String(settings.mode === key));
                    const text = node('span', 'library-search-choice-text');
                    text.append(node('strong', '', title), node('small', '', example));
                    row.append(node('span', 'library-search-radio'), text);
                    row.addEventListener('click', () => {
                        if (settings.mode === key) return;
                        settings.mode = key;
                        writeSettings(settings);
                        renderModes();
                        rerun();
                    });
                    return row;
                }));
            }

            function option(key, title, example) {
                const row = node('button', 'library-search-choice is-option');
                row.type = 'button';
                row.setAttribute('role', 'checkbox');
                const draw = () => {
                    row.setAttribute('aria-checked', String(settings[key]));
                    const text = node('span', 'library-search-choice-text');
                    text.append(node('strong', '', title));
                    if (example) text.append(node('small', '', example));
                    row.replaceChildren(checkbox(settings[key] ? 'on' : 'off'), text);
                };
                row.addEventListener('click', () => {
                    settings[key] = !settings[key];
                    writeSettings(settings);
                    draw();
                    if (key !== 'returnable') rerun();
                });
                draw();
                return row;
            }

            renderModes();
            const done = node('button', 'library-search-sheet-button is-primary', 'Tamam');
            done.type = 'button';
            done.addEventListener('click', () => library.hideSheet());
            const actions = node('div', 'library-search-sheet-actions is-single');
            actions.append(done);
            content.append(
                node('p', 'library-search-settings-title', 'Kelimeler'), modes,
                node('p', 'library-search-settings-title', 'Benzeşmeler'),
                ...OPTIONS.map(([key, title, example]) => option(key, title, example)),
                node('p', 'library-search-settings-title', 'Diğer ayarlar'),
                option('returnable', 'Kitap açıldığında buraya geri dönülebilsin', ''),
                actions
            );
            library.openLibrarySheet({ title: 'Arama ayarları', className: 'library-search-sheet', content });
        }

        // ---------- Sesle arama (destekleyen tarayıcılarda) ----------

        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        let recognition = null;
        if (Recognition && voice) {
            voice.hidden = false;
            voice.addEventListener('click', () => {
                if (recognition) {
                    recognition.stop();
                    return;
                }
                recognition = new Recognition();
                recognition.lang = 'tr-TR';
                recognition.interimResults = false;
                recognition.maxAlternatives = 1;
                voice.classList.add('is-listening');
                recognition.addEventListener('result', event => {
                    const text = event.results?.[0]?.[0]?.transcript?.trim();
                    if (!text) return;
                    input.value = text;
                    clear.hidden = false;
                    remember(text);
                    run(text);
                });
                recognition.addEventListener('end', () => {
                    recognition = null;
                    voice.classList.remove('is-listening');
                });
                recognition.addEventListener('error', () => library.showToast('Ses anlaşılamadı.'));
                try {
                    recognition.start();
                } catch (_error) {
                    recognition = null;
                    voice.classList.remove('is-listening');
                }
            });
        }

        // ---------- Olaylar ----------

        form.addEventListener('submit', event => {
            event.preventDefault();
            const text = input.value.trim();
            if (letterCount(text) < MIN_LETTERS) {
                library.showToast('En az iki harf yazın.');
                return;
            }
            remember(text);
            input.blur();
            window.clearTimeout(state.timer);
            run(text);
        });
        input.addEventListener('input', () => {
            clear.hidden = !input.value;
            schedule();
        });
        input.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !input.value) return;
            event.preventDefault();
            input.value = '';
            clear.hidden = true;
            run('');
        });
        clear.addEventListener('click', () => {
            input.value = '';
            clear.hidden = true;
            run('');
            input.focus();
        });
        booksChip.addEventListener('click', openBooks);
        settingsChip.addEventListener('click', openSettings);
        more.querySelector('button').addEventListener('click', loadHits);
        history.querySelector('[data-library-search-history-clear]').addEventListener('click', () => {
            sheetTools?.writeHistory?.([]);
            showIntro();
        });
        detail.querySelector('[data-library-search-detail-back]').addEventListener('click', closeDetail);
        previousButton.addEventListener('click', () => stepDetail(previousButton.dataset.target));
        nextButton.addEventListener('click', () => stepDetail(nextButton.dataset.target));
        // Makale kartı kendi tıklamasıyla okuma sayfasını açar (articles.js); arama geçmişe yazılır.
        articleList.addEventListener('click', event => {
            if (event.target.closest('.article-card') && !event.target.closest('.article-save, .article-share')) remember(state.query);
        });
        section.addEventListener('click', event => {
            const past = event.target.closest('[data-library-search-history]');
            if (past) {
                input.value = past.dataset.librarySearchHistory;
                clear.hidden = false;
                remember(input.value);
                run(input.value);
                return;
            }
            const shelf = event.target.closest('[data-library-search-shelf]');
            if (shelf) {
                const key = shelf.dataset.librarySearchShelf;
                if (collapsed.has(key)) collapsed.delete(key);
                else collapsed.add(key);
                const open = !collapsed.has(key);
                shelf.setAttribute('aria-expanded', String(open));
                shelf.nextElementSibling.hidden = !open;
                return;
            }
            const target = event.target.closest('[data-library-search-book]');
            if (target) {
                openDetail(target.dataset.librarySearchBook);
                return;
            }
            const preview = event.target.closest('[data-library-search-preview]')?.hitData;
            if (preview) {
                openPreview(preview);
                return;
            }
            const hit = event.target.closest('[data-library-search-hit]')?.hitData;
            if (hit) openHit(hit);
        });

        // books.js, adres `?arama=` taşıyınca çağırır. Aynı aramaya geri dönülünce sonuçlar korunur.
        // Genel bakış ⇄ kitap sonuçları arasında geçilince sayfanın kaydırılacağı yer döner.
        function show(query, { focus = false } = {}) {
            updateChips();
            // Sunucu metinleri ilk aramada belleğe alır; ekran açılınca bir kez önceden hazırlatılır.
            if (!warmed) {
                warmed = true;
                fetch('/api/books/search?warm=1', { headers: { Accept: 'application/json' } }).catch(() => { warmed = false; });
            }
            if (!library.books.length) library.loadList().then(updateChips).catch(() => {});
            const target = readTarget();
            let top;
            if (target) {
                if (page?.slug !== target || page.query !== query) top = 0;
                showDetail(target, query);
            } else if (showOverview()) {
                top = state.overviewTop;
            }
            if (input.value.trim() !== query || !state.query) {
                input.value = query;
                clear.hidden = !query;
                run(query);
            }
            if (focus && !target) input.focus();
            return top;
        }

        function leave() {
            observer?.disconnect();
            window.clearTimeout(state.timer);
            recognition?.abort();
        }

        return { show, leave };
    }

    window.RoTaKipLibrarySearch = { create };
})();

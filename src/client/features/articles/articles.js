// ==================== Articles Section JavaScript ====================
// Kitaplık sekmesinin makale bölümü üç görünümden oluşur: kategori listesi (home), seçilen kategorinin makale
// listesi (category) ve makalenin uygulama içinde okunduğu sayfa (article, `?makale=<slug>`).
// Her kategorinin ilk birkaç makalesi (ve görselleri) sekme açılırken önceden hazırlanır; kalan
// makaleler kategori sayfasında kaydırıldıkça yüklenir. Makale metni `GET /api/articles/<slug>`
// ile gelir; uygulamada internetsizken offline-worker.js aynı yanıtı indirdiği paketten verir.

(function () {
    const TAB_PATH = '/kitaplik';
    const HISTORY_MARKER = 'rotakipArticles';
    const PREVIEW_PER_CATEGORY = 4;
    const PAGE_SIZE = 6;
    const IMAGE_WAIT_MS = 1500;
    const FALLBACK_IMAGE = '/images/default-article.png';
    const SEARCH_MIN_LENGTH = 2;
    const SEARCH_DEBOUNCE_MS = 220;
    const SEARCH_LIMIT = 30;
    const SEARCH_CACHE_SIZE = 40;
    // Kaydedilen makaleler localStorage'da tutulur (girişli hesapta shared/account-sync.js hesaba eşitler); kart çevrimdışıyken de
    // çizilebilsin diye makalenin liste özeti (başlık, kısa metin, görsel, bağlantı) saklanır.
    const SAVED_CATEGORY = 'Kaydedilenler';
    const SAVED_STORAGE_KEY = 'rotakip:articles:saved';
    const SAVED_MAX = 500;
    // Okuma sayfası: adresteki anahtar makalenin kısa adıdır (eski kayıtlarda 24 haneli kimlik).
    const ARTICLE_KEY_PATTERN = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|[a-f0-9]{24})$/;
    const ARTICLE_KEY_MAX = 120;
    const ARTICLE_CACHE_SIZE = 60;
    const READER_MORE_COUNT = 3;
    // Tesbihat okuyucusundaki yazı boyutu paneliyle aynı basamaklar (tesbihat-reader.js).
    const READER_FONT_KEY = 'rotakip:articles:reader-font-scale';
    // Son açılan makaleler: [{ key, title, category, progress (0-1), at }], en yenisi başta. Kitaplık ana sayfasındaki
    // "Son Okunanlar" (books.js) bunu kitapların kaldığı yerle birlikte gösterir; girişli hesapta hesaba eşitlenir.
    const RECENT_STORAGE_KEY = 'rotakip:articles:recent';
    const RECENT_MAX = 10;
    const RECENT_SAVE_MS = 500;
    const READER_FONT_SCALES = Object.freeze([0.85, 1, 1.15, 1.3, 1.5]);
    const READER_FONT_DEFAULT_INDEX = 1;

    // Kaynak sitenin İngilizce kategori adları sunucuda Türkçe gösterilir (article.service.js
    // CATEGORY_DISPLAY_NAMES). Eski önbellek/kayıtlı özetlerde ve eski adreslerde kalan adlar buradan çevrilir.
    const CATEGORY_RENAMES = Object.freeze({ 'Think It': 'Düşün', 'Use It': 'Anla' });
    const LEGACY_CATEGORY_SLUGS = Object.freeze({ 'think-it': 'dusun', 'use-it': 'anla' });

    function canonicalCategory(name) {
        const category = String(name || '');
        return Object.hasOwn(CATEGORY_RENAMES, category) ? CATEGORY_RENAMES[category] : category;
    }

    function canonicalArticle(article) {
        if (article && typeof article === 'object' && Object.hasOwn(CATEGORY_RENAMES, article.category)) {
            article.category = CATEGORY_RENAMES[article.category];
        }
        return article;
    }

    function isArticleKey(value) {
        return typeof value === 'string' && value.length <= ARTICLE_KEY_MAX && ARTICLE_KEY_PATTERN.test(value);
    }

    function articleKeyOf(article) {
        const slug = String(article?.slug || '');
        if (isArticleKey(slug)) return slug;
        const id = String(article?.id || '').toLowerCase();
        return /^[a-f0-9]{24}$/.test(id) ? id : '';
    }

    // Sunucu `reading_minutes: 0` dönerse makalenin metni hazır değildir; kaynak sitede açılır.
    // Eski kayıtlı özetlerde bu alan yoktur: okuma sayfası denenir, metin yoksa kaynak bağlantısı sunulur.
    function canReadInApp(article) {
        if (!articleKeyOf(article)) return false;
        return article.reading_minutes === undefined || Number(article.reading_minutes) > 0;
    }

    // Paylaşılan bağlantı da makaleyi uygulama içinde açar.
    function articleShareUrl(article) {
        if (canReadInApp(article)) {
            return new URL(`${TAB_PATH}?makale=${encodeURIComponent(articleKeyOf(article))}`, window.location.origin).href;
        }
        return window.safeExternalUrl(article?.destination_url);
    }

    function readStoredValue(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (_error) {
            return null;
        }
    }

    function writeStoredValue(key, value) {
        try {
            window.localStorage.setItem(key, value);
        } catch (_error) {
            // Depolama kapalı: tercih yalnız bu oturumda geçerli kalır.
        }
    }

    function readRecentArticles() {
        try {
            const list = JSON.parse(window.localStorage.getItem(RECENT_STORAGE_KEY) || '[]');
            return Array.isArray(list)
                ? list.filter(item => item && isArticleKey(item.key) && typeof item.title === 'string' && item.title)
                : [];
        } catch (_error) {
            return [];
        }
    }

    function writeRecentArticle(entry) {
        try {
            const list = readRecentArticles().filter(item => item.key !== entry.key);
            list.unshift(entry);
            window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
        } catch (_error) {
            // Depolama kapalıysa son okunanlar bu oturumda tutulmaz.
        }
    }

    function readSavedArticles() {
        try {
            const list = JSON.parse(window.localStorage.getItem(SAVED_STORAGE_KEY) || '[]');
            return Array.isArray(list)
                ? list.filter(item => item && typeof item.id === 'string' && item.id).map(canonicalArticle)
                : [];
        } catch (_error) {
            return [];
        }
    }

    function writeSavedArticles(list) {
        try {
            window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(list.slice(0, SAVED_MAX)));
            return true;
        } catch (error) {
            console.warn('Kaydedilen makaleler saklanamadı:', error);
            return false;
        }
    }

    // Arama sonucundaki `matches` ve okuma sayfasının tam metni (`content`) saklanmaz; uygulamada
    // makalenin metni internetsiz paketten gelir.
    function toSavedArticle(article) {
        return {
            id: String(article.id),
            slug: String(article.slug || ''),
            title: String(article.title || ''),
            text: String(article.text || ''),
            category: canonicalCategory(article.category),
            category_url: String(article.category_url || ''),
            image_url: String(article.image_url || ''),
            destination_url: String(article.destination_url || ''),
            date: String(article.date || ''),
            // Metni henüz hazır olmayan makalede alan yazılmaz; açılınca okuma sayfası yeniden denenir.
            ...(Number(article.reading_minutes) > 0 ? { reading_minutes: Number(article.reading_minutes) } : {}),
            savedAt: Date.now()
        };
    }

    // Sunucunun döndürdüğü [başlangıç, bitiş) aralıkları <mark> ile sarılır; metnin geri kalanı kaçışlanır.
    function highlightHtml(value, ranges) {
        const text = String(value || '');
        if (!Array.isArray(ranges) || !ranges.length) return window.escapeHtml(text);
        let html = '';
        let cursor = 0;
        ranges.forEach(range => {
            const start = Math.max(cursor, Number(range?.[0]) || 0);
            const end = Math.min(text.length, Number(range?.[1]) || 0);
            if (end <= start) return;
            html += window.escapeHtml(text.slice(cursor, start));
            html += `<mark class="articles-mark">${window.escapeHtml(text.slice(start, end))}</mark>`;
            cursor = end;
        });
        return html + window.escapeHtml(text.slice(cursor));
    }

    function prefersReducedMotion() {
        return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function connectionAllowsPreparation() {
        const connection = navigator.connection;
        if (!connection) return true;
        return !connection.saveData && !['slow-2g', '2g'].includes(connection.effectiveType);
    }

    function logArticleAction(label) {
        if (typeof window.logUnauthorizedAccess === 'function') window.logUnauthorizedAccess(label);
    }

    // Kitaplık'taki içerik açılışları yönetim paneli için kaydedilir.
    async function logLibraryActivity({ action, view, section }) {
        if (!section) return;
        const payload = JSON.stringify({
            action,
            view,
            section,
            deviceInfo: {
                userAgent: navigator.userAgent,
                screenWidth: window.screen.width,
                screenHeight: window.screen.height
            }
        });
        for (const endpoint of ['/api/visit-event', '/api/log-visit']) {
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload,
                    keepalive: true
                });
                if (response.ok) return;
            } catch (_error) {
                // Reklam engelleyici / ağ hatası: bir sonraki uç noktayı dene.
            }
        }
    }

    function logCategoryView(slug) {
        return logLibraryActivity({
            action: 'makaleler_kategori_görüntüleme',
            view: 'category',
            section: slug
        });
    }

    class ArticlesManager {
        constructor() {
            this.page = null;
            this.container = null;
            this.statusElement = null;
            this.sentinel = null;
            this.titleElement = null;
            this.countElement = null;
            this.cards = new Map();
            this.categoryBySlug = new Map();
            this.entries = new Map();
            this.imageLoads = new Map();
            this.previewPromise = null;
            this.currentCategory = null;
            this.currentView = 'home';
            this.renderSequence = 0;
            this.loadingMore = false;
            this.observer = null;
            this.saved = readSavedArticles();
            this.savedCountElement = null;
            // Okuma sayfasından geri dönülünce liste kaldığı yerden görünsün diye görünüm başına kaydırma.
            this.scrollMemory = new Map();
            this.articleCache = new Map();
            this.pendingResume = null;
            this.categoryFilled = false;
            this.reader = {
                section: null,
                bar: null,
                barTitle: null,
                progress: null,
                body: null,
                cover: null,
                coverImage: null,
                coverBackdrop: null,
                category: null,
                title: null,
                meta: null,
                content: null,
                source: null,
                sourceLink: null,
                status: null,
                more: null,
                moreList: null,
                saveButton: null,
                fontButton: null,
                key: null,
                summary: null,
                article: null,
                fontIndex: 1,
                attached: false,
                frame: null,
                onScroll: null
            };
            this.search = {
                input: null,
                clearButton: null,
                results: null,
                summary: null,
                list: null,
                grid: null,
                timer: null,
                controller: null,
                sequence: 0,
                query: '',
                cache: new Map()
            };

            this.ready = this.init();
        }

        async init() {
            this.page = document.querySelector('.articles');
            if (!this.page) return this;
            this.container = this.page.querySelector('#articlesContainer');
            this.statusElement = this.page.querySelector('#articlesStatus');
            this.sentinel = this.page.querySelector('#articlesSentinel');
            this.titleElement = this.page.querySelector('#articlesCategoryTitle');
            this.countElement = this.page.querySelector('#articlesCategoryCount');
            Object.assign(this.search, {
                input: this.page.querySelector('#articlesSearchInput'),
                clearButton: this.page.querySelector('[data-search-clear]'),
                results: this.page.querySelector('#articlesSearchResults'),
                summary: this.page.querySelector('#articlesSearchSummary'),
                list: this.page.querySelector('#articlesSearchList'),
                grid: this.page.querySelector('.articles-category-grid')
            });
            this.page.querySelectorAll('.articles-category-card').forEach(button => {
                const category = this.categoryOfCard(button);
                this.cards.set(category, button);
                this.categoryBySlug.set(button.dataset.slug, category);
            });
            this.savedCountElement = this.page.querySelector('#articlesSavedCount');
            this.updateSavedCount();
            this.setupReader();

            this.bindEvents();
            // Kategori listesi statik olduğundan beklenmez; makale verisi hemen arka planda istenir.
            this.loadPreview().catch(error => console.warn('Makale önizlemeleri hazırlanamadı:', error));
            // Kategori sayfası doğrudan açılsa bile başlık hemen görünür; makaleler hazır olunca dolar.
            // Kitap rafları ve kitap görünümleri books.js'tedir (`?kitap=` adresleri oraya devredilir).
            window.RoTaKipLibraryBooks?.attach(this);
            this.render(this.readRoute(), { animate: false });
            this.schedulePreparation();
            return this;
        }

        // ---------- Yönlendirme ----------

        // URL biçimi: /kitaplik, /kitaplik?kategori=kader, /kitaplik?kategori=kaydedilenler,
        // /kitaplik?makale=inkar-mumkun-mu (eski /makaleler adresleri sunucuda 301 ile buraya gelir),
        // /kitaplik?kitap=sozler[&sayfa=53] ve ?kitap=kuran-i-kerim[&sure=36] (kitaplar: books.js),
        // /kitaplik?liste=isaretlerim|toplamalarim (kitaplık ana sayfası + kayıt paneli: books.js, book-saved.js).
        readRoute() {
            if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return { view: 'home' };
            const params = new URLSearchParams(window.location.search);
            if (window.RoTaKipLibraryBooks && (params.has('kitap') || window.RoTaKipLibraryBooks.hasSavedRoute())) return { view: 'books' };
            const key = String(params.get('makale') || '').trim().toLowerCase();
            if (isArticleKey(key)) return { view: 'article', key };
            const rawSlug = params.get('kategori');
            const slug = rawSlug && Object.hasOwn(LEGACY_CATEGORY_SLUGS, rawSlug) ? LEGACY_CATEGORY_SLUGS[rawSlug] : rawSlug;
            const category = slug ? this.categoryBySlug.get(slug) : null;
            return category ? { view: 'category', category } : { view: 'home' };
        }

        routeUrl(route) {
            if (route.view === 'article') return `${TAB_PATH}?makale=${encodeURIComponent(route.key)}`;
            if (route.view !== 'category') return TAB_PATH;
            const button = this.cards.get(route.category);
            return `${TAB_PATH}?kategori=${encodeURIComponent(button?.dataset.slug || '')}`;
        }

        openCategory(category) {
            const route = { view: 'category', category };
            window.history.pushState({ [HISTORY_MARKER]: true }, '', this.routeUrl(route));
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            this.render(route, { animate: true });
        }

        // Makale kartından okuma sayfası açılır; liste kaydırma konumu geri dönüş için saklanır.
        openArticle(article) {
            const key = articleKeyOf(article);
            if (!key) return;
            this.scrollMemory.set(this.currentView, window.scrollY);
            if (this.pendingResume?.key !== key) this.pendingResume = { key, progress: 0 };
            const route = { view: 'article', key, summary: article };
            window.history.pushState({ [HISTORY_MARKER]: true }, '', this.routeUrl(route));
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            logArticleAction('Makale okuma');
            this.render(route, { animate: true });
        }

        // "Son Okunanlar" kartından: makale kaldığı yerden açılır (kayıtlı ilerleme, metin yüklenince uygulanır).
        openRecentArticle(key) {
            const entry = readRecentArticles().find(item => item.key === key);
            if (!entry) return;
            this.pendingResume = { key, progress: Number(entry.progress) || 0 };
            this.openArticle({ slug: key, title: entry.title, category: entry.category || '' });
        }

        // Okunan makale "Son Okunanlar"a yazılır: açılışta (başlık bilinince) ve kaydırdıkça ilerlemesiyle.
        noteReading(progress) {
            const reader = this.reader;
            const article = reader.article || reader.summary;
            if (!reader.key || !article?.title) return false;
            writeRecentArticle({
                key: reader.key,
                title: String(article.title).slice(0, 160),
                category: String(article.category || '').slice(0, 80),
                progress: Math.round(Math.min(1, Math.max(0, progress)) * 100) / 100,
                at: Date.now()
            });
            return true;
        }

        scheduleReadingSave(progress) {
            const reader = this.reader;
            if (!reader.noted) return;
            reader.lastProgress = progress;
            if (reader.saveTimer) return;
            reader.saveTimer = window.setTimeout(() => {
                reader.saveTimer = null;
                this.noteReading(progress >= 0.97 ? 1 : reader.lastProgress);
            }, RECENT_SAVE_MS);
        }

        // Kayıtlı ilerlemeye kaydırır: updateReaderProgress'in tersi (içerik üstü + ilerleme × toplam yol).
        applyResume() {
            const reader = this.reader;
            const progress = reader.resumeProgress;
            if (!progress || progress <= 0.02 || progress >= 0.97 || !reader.content.childElementCount) return;
            const rect = reader.content.getBoundingClientRect();
            const total = rect.height - window.innerHeight * 0.6;
            if (total <= 0) return;
            const top = rect.top + window.scrollY - window.innerHeight * 0.4 + progress * total;
            window.scrollTo({ top: Math.max(0, top), left: 0, behavior: 'auto' });
        }

        back() {
            // Sekme içinde açılan kategoride/makalede tarayıcı geçmişi kullanılır; doğrudan açılan
            // bağlantıda ise geçmişten çıkmamak için makalenin kategorisine ya da kategori listesine geçilir.
            if (window.history.state?.[HISTORY_MARKER]) {
                window.history.back();
                return;
            }
            const readerCategory = this.currentView === 'article'
                ? (this.reader.article || this.reader.summary)?.category
                : null;
            const route = readerCategory && this.cards.has(readerCategory)
                ? { view: 'category', category: readerCategory }
                : { view: 'home' };
            window.history.replaceState({}, '', this.routeUrl(route));
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            this.render(route, { animate: true });
        }

        async resume() {
            const route = this.readRoute();
            if (route.view === 'books') {
                await window.RoTaKipLibraryBooks.show(this, { animate: true });
                return;
            }
            if (route.view === 'article') {
                if (this.currentView === 'article' && route.key === this.reader.key) {
                    this.attachReader();
                    return;
                }
                this.render(route, { animate: true });
                return;
            }
            // Okuma sayfasından (makale ya da kitap) geri dönüş: liste yeniden çizilmez, kaldığı konuma kaydırılır.
            if (['article', 'book-reader'].includes(this.currentView) && this.canReturnTo(route)) {
                this.returnFromReader(route);
                return;
            }
            const alreadyShown = route.view === this.currentView
                && (route.view === 'home' || route.category === this.currentCategory);
            if (alreadyShown) {
                this.observeSentinel();
                return;
            }
            this.render(route, { animate: true });
        }

        canReturnTo(route) {
            if (route.view === 'home') return true;
            return route.view === 'category' && route.category === this.currentCategory && this.categoryFilled;
        }

        returnFromReader(route) {
            this.renderSequence += 1;
            if (route.view === 'home') this.currentCategory = null;
            this.setView(route.view, { animate: true });
            // Okurken kaydedilenlerden çıkarılan makale Kaydedilenler listesinden de düşer.
            this.refreshSavedState();
            if (route.view === 'category') this.observeSentinel();
            window.scrollTo({ top: this.scrollMemory.get(route.view) || 0, left: 0, behavior: 'auto' });
        }

        suspend() {
            this.observer?.disconnect();
            this.page?.querySelector(':scope > .articles-view.is-entering')?.classList.remove('is-entering');
            this.detachReader();
            window.RoTaKipLibraryBooks?.suspend();
        }

        logBookOpen(slug) {
            return logLibraryActivity({ action: 'kitaplik_kitap_açma', section: slug });
        }

        // Sayfadaki tıklamalar. Makale araması ve kategoriler Kitaplık'ın Makaleler panelinde (body'ye taşınan
        // alt panel, books.js) durduğundan aynı işleyici oradan da çağrılır.
        handlePageClick(event) {
            if (event.target.closest('[data-back]')) {
                this.back();
                return;
            }
            if (event.target.closest('[data-retry]')) {
                this.retry();
                return;
            }
            if (event.target.closest('[data-random-article]')) {
                this.openRandomArticle();
                return;
            }
            if (event.target.closest('[data-search-clear]')) {
                this.clearSearch({ focus: true });
                return;
            }
            if (event.target.closest('[data-search-retry]')) {
                this.search.query = '';
                this.runSearch(this.search.input.value);
                return;
            }
            if (this.handleReaderClick(event)) return;
            const card = event.target.closest('.articles-category-card');
            if (card) {
                const category = this.categoryOfCard(card);
                logArticleAction(category === SAVED_CATEGORY ? 'Kaydedilen makaleleri açma' : 'Makale kategori değiştirme');
                this.openCategory(category);
            }
        }

        bindEvents() {
            this.handlePageClick = this.handlePageClick.bind(this);
            this.page.addEventListener('click', this.handlePageClick);
            this.bindSearchEvents();
            // Başka bir sekmede kaydedilen/çıkarılan makaleler bu sekmeye de yansır.
            window.addEventListener('storage', event => {
                if (event.key !== SAVED_STORAGE_KEY) return;
                this.saved = readSavedArticles();
                this.refreshSavedState();
            });
        }

        // Kaydedilenler kartının `data-category` değeri yoktur; kategori listesine (ve testlere) karışmaz.
        categoryOfCard(card) {
            return card.hasAttribute('data-saved-articles') ? SAVED_CATEGORY : card.dataset.category;
        }

        // ---------- Kaydedilenler ----------

        isSaved(id) {
            return this.saved.some(item => item.id === String(id));
        }

        savedEntry() {
            const articles = this.saved.slice();
            return { articles, total: articles.length, hasMore: false };
        }

        updateSavedCount() {
            const element = this.savedCountElement;
            if (!element) return;
            const count = this.saved.length;
            element.textContent = `${count} makale`;
            element.hidden = false;
            this.cards.get(SAVED_CATEGORY)?.setAttribute('aria-label', `Kaydedilenler, ${count} makale`);
        }

        syncSaveButton(button, saved) {
            button.classList.toggle('is-saved', saved);
            button.setAttribute('aria-pressed', String(saved));
            const label = saved ? 'Kaydedilenlerden çıkar' : 'Makaleyi kaydet';
            button.setAttribute('aria-label', label);
            button.title = label;
            const icon = button.querySelector('i');
            if (icon) icon.className = `${saved ? 'fa-solid' : 'fa-regular'} fa-bookmark`;
        }

        // Aynı makale arama sonuçlarında, kategori sayfasında ve okuma sayfasında açık olabilir; hepsi birlikte güncellenir.
        refreshSavedState() {
            this.updateSavedCount();
            const ids = new Set(this.saved.map(item => item.id));
            this.page.querySelectorAll('.article-save, [data-reader-save]').forEach(button => {
                this.syncSaveButton(button, ids.has(button.dataset.articleId));
            });
            if (this.currentView === 'category' && this.currentCategory === SAVED_CATEGORY) {
                this.container.querySelectorAll('.article-card').forEach(card => {
                    if (!ids.has(card.dataset.articleId)) card.remove();
                });
                this.updateCount(this.savedEntry());
                if (!this.saved.length) this.showSavedEmpty();
            }
        }

        showSavedEmpty() {
            this.showStatus('Henüz kaydettiğin makale yok. Makale kartlarındaki yer imi simgesine dokunarak kaydedebilirsin.');
        }

        toggleSaved(article) {
            const id = String(article?.id || '');
            if (!id) return;
            // Kaydetmek hesap ister: girişsizse giriş kapısı açılır (shared/auth-gate.js).
            if (window.RoTaKipAuthGate?.requireAccount?.('Makale kaydetmek') === false) return;
            const wasSaved = this.isSaved(id);
            const next = wasSaved
                ? this.saved.filter(item => item.id !== id)
                : [toSavedArticle(article), ...this.saved.filter(item => item.id !== id)];
            if (!writeSavedArticles(next)) {
                showShareToast('Makale kaydedilemedi.');
                return;
            }
            this.saved = next.slice(0, SAVED_MAX);
            logArticleAction(wasSaved ? 'Makaleyi kaydedilenlerden çıkarma' : 'Makale kaydetme');
            showShareToast(wasSaved ? 'Kaydedilenlerden çıkarıldı' : 'Makale kaydedildi');
            this.refreshSavedState();
        }

        // ---------- Arama ----------

        bindSearchEvents() {
            const { input } = this.search;
            if (!input) return;
            input.addEventListener('input', () => this.onSearchInput());
            input.addEventListener('keydown', event => {
                if (event.key !== 'Escape') return;
                if (input.value) {
                    event.preventDefault();
                    this.clearSearch({ focus: true });
                } else {
                    input.blur();
                }
            });
            this.page.querySelector('[data-search-form]')?.addEventListener('submit', event => {
                event.preventDefault();
                window.clearTimeout(this.search.timer);
                this.runSearch(input.value);
                // Dokunmatik cihazda "Ara" tuşu klavyeyi kapatır; sonuçlar tam ekranda görünür.
                if (window.matchMedia?.('(pointer: coarse)').matches) input.blur();
            });
        }

        onSearchInput() {
            const { input, clearButton } = this.search;
            const value = input.value;
            clearButton.hidden = !value;
            window.clearTimeout(this.search.timer);
            if (value.trim().length < SEARCH_MIN_LENGTH) {
                this.showSearchIdle();
                return;
            }
            this.search.timer = window.setTimeout(() => this.runSearch(value), SEARCH_DEBOUNCE_MS);
        }

        clearSearch(options = {}) {
            const { input, clearButton } = this.search;
            window.clearTimeout(this.search.timer);
            input.value = '';
            clearButton.hidden = true;
            this.showSearchIdle();
            if (options.focus) input.focus();
        }

        // Arama boşken kategori kartları görünür; sonuç paneli gizlenir ve süren istek iptal edilir.
        showSearchIdle() {
            const search = this.search;
            search.controller?.abort();
            search.controller = null;
            search.query = '';
            search.sequence += 1;
            search.results.hidden = true;
            search.results.removeAttribute('aria-busy');
            search.list.replaceChildren();
            search.list.classList.remove('is-stale');
            search.summary.replaceChildren();
            search.grid.hidden = false;
        }

        async runSearch(value) {
            const search = this.search;
            const query = String(value || '').trim();
            if (query.length < SEARCH_MIN_LENGTH) return;
            const key = query.toLocaleLowerCase('tr').replace(/\s+/g, ' ');
            if (key === search.query) return;
            search.query = key;
            const sequence = ++search.sequence;
            search.controller?.abort();
            search.controller = null;

            search.results.hidden = false;
            search.grid.hidden = true;

            const cached = search.cache.get(key);
            if (cached) {
                this.renderSearchResults(query, cached);
                return;
            }

            // Önceki sonuçlar yenisi gelene kadar soluk kalır; ilk aramada yükleme animasyonu görünür.
            search.results.setAttribute('aria-busy', 'true');
            if (search.list.childElementCount && !search.list.querySelector('.articles-loader')) {
                search.list.classList.add('is-stale');
            } else {
                search.list.replaceChildren(this.createLoader());
                search.summary.textContent = 'Aranıyor…';
            }

            const controller = new AbortController();
            search.controller = controller;
            try {
                const params = new URLSearchParams({ q: query, limit: String(SEARCH_LIMIT) });
                const response = await fetch(`/api/articles/search?${params.toString()}`, {
                    headers: { Accept: 'application/json' },
                    signal: controller.signal
                });
                if (!response.ok) throw new Error('Arama yapılamadı');
                const data = await response.json();
                const result = {
                    total: Number(data.total) || 0,
                    articles: Array.isArray(data.articles) ? data.articles.map(canonicalArticle) : []
                };
                search.cache.set(key, result);
                if (search.cache.size > SEARCH_CACHE_SIZE) search.cache.delete(search.cache.keys().next().value);
                if (sequence !== search.sequence) return;
                this.renderSearchResults(query, result);
            } catch (error) {
                if (error.name === 'AbortError' || sequence !== search.sequence) return;
                console.warn('Makale araması yapılamadı:', error);
                this.showSearchError();
            } finally {
                if (search.controller === controller) search.controller = null;
            }
        }

        renderSearchResults(query, result) {
            const search = this.search;
            search.results.removeAttribute('aria-busy');
            search.list.classList.remove('is-stale');
            search.list.replaceChildren();
            const count = result.articles.length;
            const quoted = document.createElement('strong');
            quoted.textContent = `“${query}”`;

            if (!count) {
                search.summary.replaceChildren(quoted, ' için sonuç bulunamadı. Farklı bir sözcük dene ya da kategorilere göz at.');
                // Sonuç yoksa kullanıcı boş sayfada kalmasın; kategori kartları yeniden görünür.
                search.grid.hidden = false;
                return;
            }

            const more = result.total > count ? ` (ilk ${count} tanesi)` : '';
            search.summary.replaceChildren(quoted, ` için ${result.total} sonuç${more}`);
            search.grid.hidden = true;
            result.articles.forEach((article, index) => {
                // Her tuş vuruşunda uzun sıralı giriş beklenmesin diye gecikme ilk birkaç kartla sınırlıdır.
                search.list.appendChild(this.createArticleCard(article, Math.min(index, 5), article.matches));
            });
        }

        showSearchError() {
            const search = this.search;
            search.results.removeAttribute('aria-busy');
            search.list.classList.remove('is-stale');
            search.list.replaceChildren();
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'articles-retry';
            button.dataset.searchRetry = '';
            button.textContent = 'Yeniden dene';
            search.summary.replaceChildren('Arama yapılamadı. ', button);
            search.grid.hidden = false;
        }

        // ---------- Rastgele makale ----------

        // Üst çubuktaki gazete düğmesi: önizlemesi hazır kategorilerden rastgele bir makaleyi uygulama
        // içinde açar (metni hazır değilse kaynak sitede). Önizleme sekme açılırken zaten hazırlandığından
        // genelde beklemeden açılır.
        async openRandomArticle() {
            const button = this.page.querySelector('[data-random-article]');
            if (button?.disabled) return;
            if (button) button.disabled = true;
            try {
                try {
                    await this.loadPreview();
                } catch (_error) {
                    // Önizleme alınamazsa elde olanlardan seçilir.
                }
                const pool = [];
                this.entries.forEach(entry => {
                    entry.articles.forEach(article => {
                        if (canReadInApp(article) || window.safeExternalUrl(article.destination_url)) pool.push(article);
                    });
                });
                if (!pool.length) {
                    showShareToast('Şu an önerilecek makale bulunamadı.');
                    return;
                }
                const article = pool[Math.floor(Math.random() * pool.length)];
                logArticleAction('Rastgele makale');
                if (canReadInApp(article)) this.openArticle(article);
                else window.open(window.safeExternalUrl(article.destination_url), '_blank', 'noopener');
            } finally {
                if (button) button.disabled = false;
            }
        }

        // ---------- Veri ----------

        loadPreview() {
            if (!this.previewPromise) {
                const url = `/api/articles/preview?perCategory=${PREVIEW_PER_CATEGORY}`;
                this.previewPromise = fetch(url, { headers: { Accept: 'application/json' } })
                    .then(response => {
                        if (!response.ok) throw new Error('Makaleler yüklenemedi');
                        return response.json();
                    })
                    .then(data => {
                        (data.categories || []).forEach(item => {
                            const category = canonicalCategory(item.category);
                            if (this.entries.has(category)) return;
                            const articles = Array.isArray(item.articles) ? item.articles.map(canonicalArticle) : [];
                            const total = Number(item.total) || 0;
                            this.entries.set(category, { articles, total, hasMore: articles.length < total });
                        });
                        return data;
                    })
                    .catch(error => {
                        this.previewPromise = null;
                        throw error;
                    });
            }
            return this.previewPromise;
        }

        async fetchPage(category, offset, limit) {
            const params = new URLSearchParams({ category, offset: String(offset), limit: String(limit) });
            const response = await fetch(`/api/articles?${params.toString()}`, {
                headers: { Accept: 'application/json' }
            });
            if (!response.ok) throw new Error('Makaleler yüklenemedi');
            const data = await response.json();
            return {
                articles: Array.isArray(data.articles) ? data.articles.map(canonicalArticle) : [],
                total: Number(data.total) || 0,
                hasMore: Boolean(data.hasMore)
            };
        }

        async ensureCategory(category) {
            let entry = this.entries.get(category);
            if (entry) return entry;

            let previewLoaded = false;
            try {
                await this.loadPreview();
                previewLoaded = true;
            } catch (_error) {
                // Önizleme alınamadıysa kategori sayfası doğrudan istenir.
            }
            entry = this.entries.get(category);
            if (entry) return entry;
            if (previewLoaded) {
                entry = { articles: [], total: 0, hasMore: false };
            } else {
                const page = await this.fetchPage(category, 0, PREVIEW_PER_CATEGORY);
                entry = { articles: page.articles, total: page.total, hasMore: page.hasMore };
            }
            this.entries.set(category, entry);
            return entry;
        }

        imageUrlFor(article) {
            return window.safeExternalUrl(article.image_url, FALLBACK_IMAGE);
        }

        preloadImage(url) {
            if (!url) return Promise.resolve();
            if (!this.imageLoads.has(url)) {
                this.imageLoads.set(url, new Promise(resolve => {
                    const image = new Image();
                    image.decoding = 'async';
                    image.referrerPolicy = 'no-referrer';
                    image.onload = resolve;
                    image.onerror = resolve;
                    image.src = url;
                }));
            }
            return this.imageLoads.get(url);
        }

        // Görseller gecikirse kullanıcı sonsuza kadar beklemesin diye süre sınırı vardır.
        async waitForImages(articles) {
            const loads = Promise.all(articles.map(article => this.preloadImage(this.imageUrlFor(article))));
            let timer = null;
            const timeout = new Promise(resolve => { timer = window.setTimeout(resolve, IMAGE_WAIT_MS); });
            await Promise.race([loads, timeout]);
            window.clearTimeout(timer);
        }

        // Kategori listesi açıkken boşta kalınca her kategorinin ilk makale görselleri sırayla indirilir.
        async prepareContent() {
            if (!connectionAllowsPreparation()) return;
            const data = await this.loadPreview();
            for (const item of data.categories || []) {
                for (const article of item.articles || []) {
                    await this.preloadImage(this.imageUrlFor(article));
                }
            }
        }

        schedulePreparation() {
            const run = () => this.prepareContent()
                .catch(error => console.warn('Makale görselleri hazırlanamadı:', error));
            if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2000 });
            else window.setTimeout(run, 600);
        }

        // ---------- Görünümler ----------

        // Kategori sayfasının başlığı hemen açılır; makaleler ve görselleri hazır olana kadar
        // `articlesContainer` içinde yükleme animasyonu görünür, hazır olunca kartlar efektle gelir.
        // Dönen söz içerik dolunca çözülür; çağıranlar beklemek zorunda değildir.
        render(route, options = {}) {
            const sequence = ++this.renderSequence;
            if (route.view === 'books') return window.RoTaKipLibraryBooks.show(this, options);
            if (route.view === 'article') return this.showReader(route, sequence, options);
            if (route.view !== 'category') {
                this.showHome(options);
                return Promise.resolve(true);
            }
            this.showCategoryLoading(route.category, options);
            // İçerik yüklenmesini beklemeden kaydedilir; yavaş bağlantıda ya da hatada da açıldığı görünür.
            if (options.log !== false) logCategoryView(this.cards.get(route.category)?.dataset.slug);
            return this.fillCategory(route.category, sequence);
        }

        async fillCategory(category, sequence) {
            let entry = null;
            try {
                entry = category === SAVED_CATEGORY ? this.savedEntry() : await this.ensureCategory(category);
                await this.waitForImages(entry.articles);
            } catch (error) {
                console.warn('Makale kategorisi yüklenemedi:', error);
                entry = null;
            }
            if (sequence !== this.renderSequence) return false;

            this.showCategoryContent(entry);
            return true;
        }

        setView(name, options = {}) {
            const previous = this.currentView;
            this.currentView = name;
            if (previous === 'article' && name !== 'article') this.detachReader();
            if (previous !== name) window.RoTaKipLibraryBooks?.viewChanged(name);
            let shown = null;
            this.page.querySelectorAll(':scope > .articles-view').forEach(view => {
                const visible = view.dataset.view === name;
                view.hidden = !visible;
                view.classList.remove('is-entering');
                if (visible) shown = view;
            });
            // Sekme açılışında kabuk zaten solma efektini oynatır. İç geçişler yalnız açık sekmede çalışır.
            if (shown && options.animate && (previous !== name || options.replay)
                && this.page.closest('.tab-view-library.visible') && !prefersReducedMotion()) {
                void shown.offsetWidth;
                shown.classList.add('is-entering');
            }
        }

        showHome(options) {
            this.observer?.disconnect();
            this.currentCategory = null;
            this.categoryFilled = false;
            this.setView('home', options);
        }

        createLoader() {
            const loader = document.createElement('div');
            loader.className = 'articles-loader';
            loader.setAttribute('aria-hidden', 'true');
            for (let index = 0; index < 3; index += 1) loader.appendChild(document.createElement('span'));
            return loader;
        }

        showCategoryLoading(category, options) {
            this.observer?.disconnect();
            this.currentCategory = category;
            this.categoryFilled = false;
            this.loadingMore = false;
            this.titleElement.textContent = category;
            this.updateCount(this.entries.get(category));
            this.hideStatus();
            this.container.replaceChildren(this.createLoader());
            this.container.setAttribute('aria-busy', 'true');
            this.setView('category', options);
        }

        showCategoryContent(entry) {
            this.categoryFilled = Boolean(entry);
            this.updateCount(entry);
            this.container.replaceChildren();
            this.container.removeAttribute('aria-busy');
            this.hideStatus();

            if (!entry) {
                this.showStatus('Makaleler yüklenemedi.', { retry: true });
            } else if (entry.articles.length === 0) {
                if (this.currentCategory === SAVED_CATEGORY) this.showSavedEmpty();
                else this.showStatus('Bu kategoride henüz makale yok.');
            } else {
                entry.articles.forEach((article, index) => {
                    this.container.appendChild(this.createArticleCard(article, index));
                });
            }

            this.observeSentinel();
        }

        // Başlığın sağında kategorideki toplam makale sayısı ("(4 içerik)") yazar.
        updateCount(entry) {
            const total = entry ? Math.max(entry.total, entry.articles.length) : 0;
            this.countElement.textContent = `(${total} içerik)`;
            this.countElement.hidden = !entry || total === 0;
        }

        showStatus(message, options = {}) {
            const element = this.statusElement;
            element.replaceChildren();
            if (options.loading) {
                // Kaydırdıkça yüklerken aynı üç nokta animasyonu küçük boyutta kullanılır.
                const loader = this.createLoader();
                loader.classList.add('is-compact');
                element.appendChild(loader);
                element.classList.remove('is-error');
                element.hidden = false;
                return;
            }
            const text = document.createElement('span');
            text.textContent = message;
            element.appendChild(text);
            if (options.retry) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'articles-retry';
                button.dataset.retry = '';
                button.textContent = 'Yeniden dene';
                element.appendChild(button);
            }
            element.classList.toggle('is-error', Boolean(options.retry));
            element.hidden = false;
        }

        hideStatus() {
            this.statusElement.hidden = true;
            this.statusElement.replaceChildren();
        }

        retry() {
            if (!this.currentCategory) return;
            const entry = this.entries.get(this.currentCategory);
            if (entry && entry.articles.length > 0) {
                // Sayfa eklenirken hata aldıysa yalnızca kalan makaleler yeniden istenir.
                this.hideStatus();
                this.observeSentinel();
                this.loadMore();
                return;
            }
            // "Yeniden dene" aynı kategorinin ikinci kez açıldığı anlamına gelmez; tekrar kaydedilmez.
            this.render({ view: 'category', category: this.currentCategory }, { animate: false, log: false });
        }

        // ---------- Kaydırdıkça yükleme ----------

        observeSentinel() {
            this.observer?.disconnect();
            const entry = this.entries.get(this.currentCategory);
            if (this.currentView !== 'category' || !entry || !entry.hasMore || !this.sentinel) return;
            this.observer = new IntersectionObserver(items => {
                if (items.some(item => item.isIntersecting)) this.loadMore();
            }, { rootMargin: '300px 0px' });
            this.observer.observe(this.sentinel);
        }

        async loadMore() {
            const category = this.currentCategory;
            const entry = this.entries.get(category);
            if (!entry || !entry.hasMore || this.loadingMore) return;

            this.loadingMore = true;
            this.observer?.disconnect();
            this.showStatus('', { loading: true });
            try {
                const page = await this.fetchPage(category, entry.articles.length, PAGE_SIZE);
                const known = new Set(entry.articles.map(article => article.id));
                const fresh = page.articles.filter(article => !known.has(article.id));
                entry.articles.push(...fresh);
                entry.total = page.total;
                entry.hasMore = page.hasMore && fresh.length > 0;
                await this.waitForImages(fresh);
                if (this.currentCategory !== category) return;
                fresh.forEach((article, index) => {
                    this.container.appendChild(this.createArticleCard(article, index));
                });
                this.hideStatus();
            } catch (error) {
                console.warn('Daha fazla makale yüklenemedi:', error);
                if (this.currentCategory === category) {
                    // Uygulamada internetsizken yalnızca saklanan makaleler görünür (public/offline-worker.js).
                    const message = navigator.onLine === false
                        ? 'Daha fazla makale için internet bağlantısı gerekiyor.'
                        : 'Daha fazla makale yüklenemedi.';
                    this.showStatus(message, { retry: true });
                }
                return;
            } finally {
                this.loadingMore = false;
            }
            if (this.currentCategory === category) this.observeSentinel();
        }

        // ---------- Okuma sayfası ----------

        setupReader() {
            const section = this.page.querySelector('.articles-view[data-view="article"]');
            if (!section) return;
            const reader = this.reader;
            Object.assign(reader, {
                section,
                bar: section.querySelector('.articles-reader-bar'),
                barTitle: section.querySelector('#articlesReaderBarTitle'),
                progress: section.querySelector('#articlesReaderProgress'),
                body: section.querySelector('#articlesReader'),
                cover: section.querySelector('.articles-reader-cover'),
                coverImage: section.querySelector('.articles-reader-cover-image'),
                coverBackdrop: section.querySelector('.articles-reader-cover-backdrop'),
                title: section.querySelector('#articlesReaderTitle'),
                meta: section.querySelector('#articlesReaderMeta'),
                content: section.querySelector('#articlesReaderContent'),
                source: section.querySelector('#articlesReaderSource'),
                sourceLink: section.querySelector('#articlesReaderSourceLink'),
                status: section.querySelector('#articlesReaderStatus'),
                more: section.querySelector('#articlesReaderMore'),
                moreList: section.querySelector('#articlesReaderMoreList'),
                saveButton: section.querySelector('[data-reader-save]'),
                fontButton: section.querySelector('[data-reader-font]'),
                fontMenu: section.querySelector('#articlesReaderFontMenu'),
                fontStepButtons: Array.from(section.querySelectorAll('[data-reader-font-step]')),
                fontLevels: Array.from(section.querySelectorAll('.articles-reader-font-level i'))
            });
            const storedFont = READER_FONT_SCALES.indexOf(Number.parseFloat(readStoredValue(READER_FONT_KEY)));
            reader.fontIndex = storedFont >= 0 ? storedFont : READER_FONT_DEFAULT_INDEX;
            this.applyReaderFont();
            // Panel, yazı boyutunu birkaç kez ayarlamak için açık kalır; dışarı dokununca ya da Esc ile kapanır
            // (Android geri düğmesi de Escape gönderir).
            document.addEventListener('click', event => {
                if (reader.fontMenu.hidden || event.target.closest('#articlesReaderFontMenu, #articlesReaderFontButton')) return;
                this.setReaderFontMenuOpen(false);
            });
            document.addEventListener('keydown', event => {
                if (event.key === 'Escape' && !reader.fontMenu.hidden) this.setReaderFontMenuOpen(false);
            });

            // Kapak açılmazsa (ör. görsel henüz önbellekte yokken internetsiz) kapak alanı tamamen
            // gizlenir: metin yine okunur.
            reader.coverImage?.addEventListener('error', () => {
                reader.cover.hidden = true;
                if (Date.now() < (reader.resumeUntil || 0)) this.applyResume();
            });
            reader.coverImage?.addEventListener('load', () => {
                reader.cover.classList.add('is-loaded');
                if (Date.now() < (reader.resumeUntil || 0)) this.applyResume();
            });
            reader.onScroll = () => {
                if (reader.frame !== null) return;
                reader.frame = window.requestAnimationFrame(() => {
                    reader.frame = null;
                    this.updateReaderProgress();
                });
            };
        }

        handleReaderClick(event) {
            const reader = this.reader;
            if (event.target.closest('[data-reader-font]')) {
                this.setReaderFontMenuOpen(reader.fontMenu.hidden);
                return true;
            }
            const fontStep = event.target.closest('[data-reader-font-step]');
            if (fontStep) {
                this.stepReaderFont(Number(fontStep.dataset.readerFontStep));
                return true;
            }
            const current = reader.article || reader.summary;
            if (event.target.closest('[data-reader-save]')) {
                if (current) this.toggleSaved(current);
                return true;
            }
            if (event.target.closest('[data-reader-share]')) {
                const shareUrl = current ? articleShareUrl(current) : '';
                if (shareUrl) window.shareArticle(shareUrl, String(current.title || ''));
                return true;
            }
            if (event.target.closest('[data-reader-category]')) {
                if (current) this.openCategoryOf(current);
                return true;
            }
            if (event.target.closest('[data-reader-retry]')) {
                if (reader.key) this.render({ view: 'article', key: reader.key }, { animate: false });
                return true;
            }
            return false;
        }

        // Kart/okuma sayfasındaki kategori etiketi sekmedeki kategori sayfasını açar (uygulamada kalınır).
        openCategoryOf(article) {
            const category = article?.category;
            if (category && this.cards.has(category)) {
                if (this.currentView === 'category' && this.currentCategory === category) {
                    window.scrollTo({ top: 0, left: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
                    return;
                }
                logArticleAction('Makale kategori değiştirme');
                this.openCategory(category);
                return;
            }
            const categoryUrl = window.safeExternalUrl(article?.category_url);
            if (categoryUrl) window.open(categoryUrl, '_blank', 'noopener');
        }

        applyReaderFont() {
            const reader = this.reader;
            reader.section?.style.setProperty('--reader-font-scale', String(READER_FONT_SCALES[reader.fontIndex]));
            reader.fontLevels?.forEach((level, index) => level.classList.toggle('is-on', index <= reader.fontIndex));
            reader.fontStepButtons?.forEach(button => {
                const nextIndex = reader.fontIndex + Number(button.dataset.readerFontStep);
                button.disabled = nextIndex < 0 || nextIndex >= READER_FONT_SCALES.length;
            });
        }

        stepReaderFont(direction) {
            const reader = this.reader;
            const nextIndex = reader.fontIndex + direction;
            if (nextIndex < 0 || nextIndex >= READER_FONT_SCALES.length) return;
            reader.fontIndex = nextIndex;
            writeStoredValue(READER_FONT_KEY, READER_FONT_SCALES[nextIndex]);
            this.applyReaderFont();
            this.updateReaderProgress();
        }

        setReaderFontMenuOpen(open) {
            const { fontMenu, fontButton } = this.reader;
            if (!fontMenu) return;
            fontMenu.hidden = !open;
            fontButton?.setAttribute('aria-expanded', String(open));
            fontButton?.classList.toggle('is-open', open);
        }

        // Listelerde (önizleme, kategori sayfaları, kaydedilenler) bilinen makale özeti: okuma sayfası
        // metin gelmeden başlığı, kategoriyi ve kapağı hemen gösterebilsin.
        findKnownArticle(key) {
            const matches = article => article && (article.slug === key || String(article.id) === key);
            for (const entry of this.entries.values()) {
                const found = entry.articles.find(matches);
                if (found) return found;
            }
            return this.saved.find(matches) || null;
        }

        rememberArticle(article) {
            [article.slug, String(article.id || '').toLowerCase()].filter(isArticleKey).forEach(key => {
                this.articleCache.delete(key);
                this.articleCache.set(key, article);
            });
            while (this.articleCache.size > ARTICLE_CACHE_SIZE) {
                this.articleCache.delete(this.articleCache.keys().next().value);
            }
        }

        async fetchArticle(key) {
            const response = await fetch(`/api/articles/${encodeURIComponent(key)}`, {
                headers: { Accept: 'application/json' }
            });
            if (response.status === 404 || response.status === 400) {
                const error = new Error('Makale bulunamadı');
                error.notFound = true;
                throw error;
            }
            if (!response.ok) throw new Error('Makale yüklenemedi');
            const data = await response.json();
            const article = data?.article;
            if (!article || !Array.isArray(article.content) || !article.content.length) {
                const error = new Error('Makale metni yok');
                error.notFound = true;
                throw error;
            }
            canonicalArticle(article);
            this.rememberArticle(article);
            return article;
        }

        // Başlık, kategori ve kapak bilinen özetle hemen çizilir; metin yüklenirken yerinde üç nokta döner.
        showReader(route, sequence, options = {}) {
            this.observer?.disconnect();
            const reader = this.reader;
            const changed = reader.key !== route.key;
            reader.key = route.key;
            const cached = this.articleCache.get(route.key) || null;
            reader.article = cached;
            reader.summary = cached || route.summary || this.findKnownArticle(route.key);
            // Makale kartından/listeden açılış ya da başka makaleye geçiş yeni bir okumadır: ilerleme sıfırdan
            // ("Son Okunanlar"dan gelindiyse kayıtlı yerden) başlar. Aynı makalenin yeniden çizilmesi (sekmeye dönüş) değildir.
            const pending = this.pendingResume?.key === route.key ? this.pendingResume : null;
            if (changed || pending) {
                const resume = pending?.progress || 0;
                reader.resumeProgress = resume;
                reader.lastProgress = resume;
                reader.noted = false;
                window.clearTimeout(reader.saveTimer);
                reader.saveTimer = null;
            }
            this.pendingResume = null;
            if (!reader.noted && this.noteReading(reader.resumeProgress || 0)) reader.noted = true;

            this.fillReaderHead(reader.summary);
            reader.status.hidden = true;
            reader.status.replaceChildren();
            reader.more.hidden = true;
            reader.moreList.replaceChildren();
            reader.content.replaceChildren(this.createLoader());
            reader.body.setAttribute('aria-busy', 'true');
            this.setView('article', { ...options, replay: changed && options.animate });
            this.attachReader();
            this.updateReaderProgress();

            if (cached) {
                this.fillReaderBody(cached);
                return Promise.resolve(true);
            }
            return this.loadReaderArticle(route.key, sequence);
        }

        async loadReaderArticle(key, sequence) {
            let article = null;
            let failure = null;
            try {
                article = await this.fetchArticle(key);
            } catch (error) {
                failure = error;
            }
            if (sequence !== this.renderSequence || this.reader.key !== key) return false;
            if (!article) {
                if (!failure?.notFound) console.warn('Makale yüklenemedi:', failure);
                this.showReaderError(failure);
                return false;
            }
            this.reader.article = article;
            this.reader.summary = article;
            if (!this.reader.noted && this.noteReading(this.reader.resumeProgress || 0)) this.reader.noted = true;
            this.fillReaderHead(article);
            this.fillReaderBody(article);
            return true;
        }

        fillReaderHead(article) {
            const reader = this.reader;
            const title = String(article?.title || '');
            reader.title.textContent = title;
            reader.barTitle.textContent = title;
            reader.title.hidden = !title;

            const metaParts = [];
            if (article?.date) metaParts.push({ icon: 'fa-regular fa-calendar', text: String(article.date) });
            const minutes = Number(article?.reading_minutes) || 0;
            if (minutes > 0) metaParts.push({ icon: 'fa-regular fa-clock', text: `${minutes} dk okuma` });
            // Kategori satırın sonundadır; dokununca sekmedeki kategori sayfası açılır.
            const category = String(article?.category || '');
            if (category) metaParts.push({ icon: 'fa-regular fa-folder', text: category, category: true });
            reader.meta.replaceChildren(...metaParts.map(part => {
                const item = document.createElement(part.category ? 'button' : 'span');
                item.className = 'articles-reader-meta-item';
                if (part.category) {
                    item.type = 'button';
                    item.dataset.readerCategory = '';
                    item.classList.add('articles-reader-meta-category');
                }
                const icon = document.createElement('i');
                icon.className = part.icon;
                icon.setAttribute('aria-hidden', 'true');
                item.append(icon, part.text);
                return item;
            }));
            reader.meta.hidden = !metaParts.length;

            this.setReaderCover(article);

            const articleId = String(article?.id || '');
            reader.saveButton.hidden = !articleId;
            reader.saveButton.dataset.articleId = articleId;
            this.syncSaveButton(reader.saveButton, Boolean(articleId) && this.isSaved(articleId));

            const sourceUrl = window.safeExternalUrl(article?.destination_url);
            reader.source.hidden = !sourceUrl;
            if (sourceUrl) {
                reader.sourceLink.href = sourceUrl;
                reader.sourceLink.textContent = sourceUrl;
            } else {
                reader.sourceLink.removeAttribute('href');
            }
        }

        setReaderCover(article) {
            const reader = this.reader;
            const cover = window.safeExternalUrl(article?.image_url);
            if (!cover) {
                reader.cover.hidden = true;
                reader.coverImage.removeAttribute('src');
                reader.coverBackdrop.removeAttribute('src');
                return;
            }
            // Aynı görsel zaten yüklüyse (özetten tam metne geçiş) yeniden istenmez.
            if (reader.coverImage.dataset.requested === cover) return;
            reader.coverImage.dataset.requested = cover;
            reader.cover.classList.remove('is-loaded');
            reader.cover.hidden = false;
            reader.coverImage.alt = String(article?.title || '');
            reader.coverImage.src = cover;
            reader.coverBackdrop.src = cover;
        }

        fillReaderBody(article) {
            const reader = this.reader;
            const fragment = document.createDocumentFragment();
            article.content.forEach(text => {
                const paragraph = document.createElement('p');
                // Paragraf içi satır sonları ("\n") CSS `white-space: pre-line` ile korunur.
                paragraph.textContent = String(text);
                fragment.appendChild(paragraph);
            });
            reader.content.replaceChildren(fragment);
            reader.body.removeAttribute('aria-busy');
            reader.status.hidden = true;
            this.upgradeSavedSnapshot(article);
            // Kaldığı yerden açılıyorsa önce oraya kaydırılır; kapak görseli yüklenince yükseklik değişeceğinden
            // kısa bir süre içinde yeniden uygulanır.
            reader.resumeUntil = Date.now() + 3000;
            this.applyResume();
            this.updateReaderProgress();
            this.renderReaderMore(article).catch(error => console.warn('Benzer makaleler gösterilemedi:', error));
        }

        showReaderError(error) {
            const reader = this.reader;
            reader.content.replaceChildren();
            reader.body.removeAttribute('aria-busy');
            const notFound = Boolean(error?.notFound);
            const offline = !notFound && navigator.onLine === false;
            const message = notFound
                ? (reader.summary ? 'Bu makalenin metni henüz uygulamada yok.' : 'Bu makale bulunamadı.')
                : offline
                    ? 'Bu makaleyi açmak için internet bağlantısı gerekiyor.'
                    : 'Makale yüklenemedi.';
            const text = document.createElement('span');
            text.textContent = message;
            const children = [text];
            if (!notFound) {
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'articles-retry';
                retry.dataset.readerRetry = '';
                retry.textContent = 'Yeniden dene';
                children.push(retry);
            }
            const sourceUrl = window.safeExternalUrl(reader.summary?.destination_url);
            if (sourceUrl && !offline) {
                const link = document.createElement('a');
                link.className = 'articles-retry';
                link.href = sourceUrl;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = 'Kaynak sitede aç';
                children.push(link);
            }
            reader.status.replaceChildren(...children);
            reader.status.classList.toggle('is-error', !notFound);
            reader.status.hidden = false;
            if (!reader.summary) {
                reader.title.hidden = true;
                reader.cover.hidden = true;
            }
        }

        // Okunan makale kayıtlıysa ve kayıt eski biçimdeyse (kısa ad, okuma süresi yok) sessizce güncellenir.
        upgradeSavedSnapshot(article) {
            const index = this.saved.findIndex(item => item.id === String(article.id));
            if (index < 0) return;
            const current = this.saved[index];
            if (current.slug === article.slug && current.reading_minutes === article.reading_minutes) return;
            const next = this.saved.slice();
            next[index] = { ...toSavedArticle(article), savedAt: current.savedAt };
            if (writeSavedArticles(next)) this.saved = next;
        }

        // Metnin altında aynı kategoriden sıradaki makaleler (önizlemeden; en fazla 3).
        async renderReaderMore(article) {
            const reader = this.reader;
            const key = reader.key;
            let entry = this.entries.get(article.category);
            if (!entry) {
                try {
                    await this.loadPreview();
                } catch (_error) {
                    return;
                }
                entry = this.entries.get(article.category);
            }
            if (reader.key !== key || this.currentView !== 'article' || !entry) return;
            const list = entry.articles;
            const index = list.findIndex(item => item.id === article.id);
            const ordered = index >= 0
                ? [...list.slice(index + 1), ...list.slice(0, index)]
                : list.filter(item => item.id !== article.id);
            const picks = ordered.filter(canReadInApp).slice(0, READER_MORE_COUNT);
            reader.moreList.replaceChildren(...picks.map((item, position) => this.createArticleCard(item, position)));
            reader.more.hidden = !picks.length;
        }

        // Okurken: üst çubuktaki ilerleme çizgisi.
        attachReader() {
            const reader = this.reader;
            if (reader.attached || this.currentView !== 'article' || !reader.section) return;
            reader.attached = true;
            window.addEventListener('scroll', reader.onScroll, { passive: true });
            window.addEventListener('resize', reader.onScroll, { passive: true });
            this.updateReaderProgress();
        }

        detachReader() {
            const reader = this.reader;
            if (!reader.attached) return;
            reader.attached = false;
            window.removeEventListener('scroll', reader.onScroll);
            window.removeEventListener('resize', reader.onScroll);
            this.setReaderFontMenuOpen(false);
            if (reader.frame !== null) {
                window.cancelAnimationFrame(reader.frame);
                reader.frame = null;
            }
        }

        updateReaderProgress() {
            const reader = this.reader;
            if (!reader.progress || this.currentView !== 'article') return;
            let progress = 0;
            if (!reader.body.hasAttribute('aria-busy') && reader.content.childElementCount) {
                const rect = reader.content.getBoundingClientRect();
                const total = rect.height - window.innerHeight * 0.6;
                progress = total <= 0 ? 1 : Math.min(1, Math.max(0, -(rect.top - window.innerHeight * 0.4) / total));
            }
            reader.progress.style.transform = `scaleX(${progress.toFixed(4)})`;
            if (!reader.body.hasAttribute('aria-busy') && reader.content.childElementCount) this.scheduleReadingSave(progress);
        }

        // ---------- Kart ----------

        // `matches` yalnız arama sonuçlarında gelir; başlık ve metindeki eşleşmeler vurgulanır.
        createArticleCard(article, index = 0, matches = null) {
            const card = document.createElement('div');
            card.className = 'article-card is-entering';
            card.style.setProperty('--card-index', String(index));
            const title = window.escapeHtml(article.title);
            const titleHtml = matches ? highlightHtml(article.title, matches.title) : title;
            const textHtml = matches ? highlightHtml(article.text, matches.text) : window.escapeHtml(article.text || '');
            const imageUrl = this.imageUrlFor(article);
            const destinationUrl = window.safeExternalUrl(article.destination_url);
            const readable = canReadInApp(article);
            const category = window.escapeHtml(article.category || 'Makale');
            const articleId = String(article.id || '');
            if (articleId) card.dataset.articleId = articleId;

            // Metni hazır makale uygulama içinde okunur; değilse (eski kayıt) kaynak sitede açılır.
            const open = () => {
                if (readable) this.openArticle(article);
                else if (destinationUrl) window.open(destinationUrl, '_blank', 'noopener');
            };
            if (readable || destinationUrl) {
                card.setAttribute('role', 'link');
                card.setAttribute('tabindex', '0');
                card.setAttribute('aria-label', `${article.title || 'Makale'} makalesini ${readable ? 'oku' : 'aç'}`);
            }

            card.innerHTML = `
            <div class="article-content-wrapper">
                <div class="article-card-header">
                    <div class="article-image">
                        <img alt="${title}" decoding="async" referrerpolicy="no-referrer">
                    </div>
                    <div class="article-content">
                        <div class="article-meta-row">
                            <button class="article-category" type="button">${category}</button>
                            <div class="article-actions">
                                <button class="article-save" type="button" aria-pressed="false"><i class="fa-regular fa-bookmark" aria-hidden="true"></i></button>
                                <button class="article-share" type="button" aria-label="Makaleyi paylaş">
                                    <svg class="article-share-icon" viewBox="0 0 24 24" fill="currentColor">
                                        <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/>
                                    </svg>
                                </button>
                            </div>
                        </div>
                        <div class="article-title">${titleHtml}</div>
                    </div>
                </div>
                <div class="article-text">${textHtml}</div>
            </div>
        `;

            const image = card.querySelector('.article-image img');
            image.addEventListener('error', () => {
                // Görsel açılmazsa varsayılan görsel gösterilir.
                const fallback = new URL(FALLBACK_IMAGE, window.location.origin).href;
                if (image.src !== fallback) {
                    image.closest('.article-image').classList.add('is-fallback');
                    image.src = fallback;
                }
            });
            image.src = imageUrl;

            card.querySelector('.article-category').addEventListener('click', event => {
                event.stopPropagation();
                this.openCategoryOf(article);
            });
            card.querySelector('.article-share').addEventListener('click', event => {
                event.stopPropagation();
                const shareUrl = articleShareUrl(article);
                if (shareUrl) window.shareArticle(shareUrl, String(article.title || ''));
            });

            const saveButton = card.querySelector('.article-save');
            if (articleId) {
                saveButton.dataset.articleId = articleId;
                this.syncSaveButton(saveButton, this.isSaved(articleId));
                saveButton.addEventListener('click', event => {
                    event.stopPropagation();
                    this.toggleSaved(article);
                });
            } else {
                saveButton.remove();
            }

            card.addEventListener('click', event => {
                // Kategori, kaydet ve paylaş düğmeleri kendi işlemlerini yapar.
                if (event.target.closest('.article-category, .article-save, .article-share')) return;
                logArticleAction('Makale kartına tıklama');
                open();
            });

            card.addEventListener('keydown', event => {
                if (!(readable || destinationUrl) || event.target !== card) return;
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    open();
                }
            });

            return card;
        }
    }

    // Global share fonksiyonu
    window.shareArticle = async function (url, title) {
        try {
            if (navigator.share) {
                await navigator.share({ title, url });
                showShareToast('Link panoya kopyalandı!');
            } else {
                await navigator.clipboard.writeText(url);
                showShareToast('Link panoya kopyalandı!');
            }
        } catch (error) {
            console.error('Paylaşım hatası:', error);

            // Fallback: clipboard'a kopyala
            try {
                await navigator.clipboard.writeText(url);
                showShareToast('Link panoya kopyalandı!');
            } catch (_clipboardError) {
                showShareToast('Paylaşım başarısız!');
            }
        }
    };

    // Toast mesajı fonksiyonu
    function showShareToast(message) {
        const existingToast = document.querySelector('.share-toast');
        if (existingToast) existingToast.remove();

        const toast = document.createElement('div');
        toast.className = 'share-toast share-success';
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('share-hide');
            setTimeout(() => {
                if (toast.parentNode) toast.remove();
            }, 300);
        }, 3000);
    }

    window.ArticlesManager = ArticlesManager;
    window.RoTaKipArticlesTab = {
        prepareBeforeReveal: true,
        // Sekme içinde gezinirken (liste ↔ okuma sayfası, geri tuşu) kabuk görünümü gizleyip yeniden
        // açmaz; geçişi makale görünümlerinin kendi efekti yapar.
        keepVisibleInTab: true,
        async init() {
            if (!window.articlesManager) {
                window.articlesManager = new ArticlesManager();
            }
            await window.articlesManager.ready;
            return window.articlesManager;
        },
        async resume() {
            const manager = await this.init();
            await manager.resume();
        },
        destroy() {
            // Makale DOM'u sekme önbelleğinde korunur; yalnızca kaydırma gözlemcileri bırakılır.
            window.articlesManager?.suspend();
        }
    };
})();

// ==================== Kitaplık › Kitaplar ====================
// Kitaplık ana sayfası koleksiyon kartlarından oluşur (Kur'an ve Evrad, Risale-i Nur, Makaleler). Karta dokununca
// alttan bir panel açılır: kitapların kapakları ya da (Makaleler'de) kategoriler.
// Kitaba dokununca doğrudan okuma ekranı açılır: kaldığı yerden, yoksa ilk sayfadan/sureden.
//   `?kitap=<slug>&sayfa=<n>`            Risale sayfaları, Cevşen bâbları ve Kur'an'ın basılı sayfaları
//                                        dikey akışta okunur (Kur'an ve Cevşen/Tesbihat: book-kuran.js, book-evrad.js).
//   `?kitap=tesbihat&sayfa=<n>&adim=<m>` Vakit ve metin içindeki kaldığı adım (evrad kitaplarında bölüm ve satır).
//   `?kitap=<slug>&sure=<n>[&ayet=<n>]`  Kur'an: o ayetin sayfasından akış açılır, ayete kaydırılır.
//   `?kitap=<slug>`                      kaldığı yere (yoksa başa) yönlenir.
// Kaldığı yer `rotakip:books:positions` (sayfa ve varsa adım ya da sure ve ayet) anahtarında tutulur ve girişli
// hesapta shared/account-sync.js ile hesaba eşitlenir. Fihrist, okuma araçları ve kişisel kayıtlar
// book-tools.js üzerinden bağlanır. İnternetsiz okuma için indirmeler ana sayfadaki
// "Kitapları indir" panelinde ve kitabın ⋮ menüsündedir (shared/book-downloads.js, book-offline.js).
// Veri: GET /api/books, /api/books/<slug>, /api/books/<slug>/sections (src/server/modules/books/).
// Görünüm geçişleri ve geri tuşu articles.js'teki ArticlesManager üzerinden yürür: `?kitap=` adresi orada
// `{ view: 'books' }` olur ve buradaki `show()` çağrılır. Kitap metni her zaman textContent ile çizilir.
(function () {
    'use strict';

    const TAB_PATH = '/kitaplik';
    const HISTORY_MARKER = 'rotakipArticles';
    const SLUG_PATTERN = /^[a-z0-9-]{1,80}$/;
    const SETTINGS_KEY = 'rotakip:books:reader';
    const KURAN_VIEW_KEY = 'rotakip:books:kuran-view';
    const POSITIONS_KEY = 'rotakip:books:positions';
    // Son alınan kitap listesi: ana sayfa (sayılar, kapaklar, son okunanlar) ilk karede hazır çizilsin diye.
    const LIST_CACHE_KEY = 'rotakip:books:list';
    // Son açılan makaleler (features/articles/articles.js yazar): [{ key, title, category, progress, at }].
    const ARTICLE_RECENT_KEY = 'rotakip:articles:recent';
    // Ana sayfanın sonundaki indirme düğmesi: { hide: hepsi inikken gizlensin mi, complete: son bilinen durumda hepsi inik mi }.
    // İndirmeler işçiden geç öğrenilir; düğme ilk karede bu kayda göre çizilir, sayfa boyu sonradan değişmez.
    const DOWNLOADS_BUTTON_KEY = 'rotakip:books:downloads-button';
    const POSITIONS_MAX = 60;
    const appearance = window.RoTaKipBookAppearance;
    const kuranPages = window.RoTaKipBookKuran;
    const evrad = window.RoTaKipBookEvrad;
    // Yazılı kitap kapağı (shared/book-cover.js; Tefekkür › Dinle › Risale-i Nur da kullanır).
    const bookCover = window.RoTaKipBookCover;
    const bookMenu = window.RoTaKipBookMenu;
    const downloads = window.RoTaKipBookDownloads;
    const bookOffline = window.RoTaKipBookOffline;
    const shortcutPicker = window.RoTaKipBookShortcutPicker;
    const KURAN_VIEWS = kuranPages.VIEWS;
    const MUSHAF_PAGE_COUNT = 604;
    // Bir okuma akışında (önceki ve sonraki sayfalarla) birlikte tutulan sure sayısı.
    const KURAN_SECTION_CACHE_LIMIT = 24;
    // Vakitler tek tek, diğer sayfalar bu büyüklükte gruplar halinde yüklenir.
    const PAGE_BATCH = 3;
    const POSITION_SAVE_MS = 400;
    const RECENT_MAX = 10;
    const SAVED_ARTICLES = 'Kaydedilenler';
    // Paragraf içindeki Arapça ifadeler: Arapça harfle başlayıp biten, arada boşluk/işaret olabilen koşu.
    // Ayet sonu işareti (۝) koşunun içinde kalır.
    const ARABIC_RUN = /[\p{Script_Extensions=Arabic}](?:[\p{Script_Extensions=Arabic}\p{M}\s\u06DD]*[\p{Script_Extensions=Arabic}\p{M}\u06DD])?/gu;
    const AYAH_END = /(\u06DD)/u;
// RNK metninde ½...½ arasındaki ifade kalın yazılır; ½ işaretleri metinde kalır ama çizilmez.
const BOLD_MARKED = /\u00BD([^\u00BD\n]{1,200})\u00BD/gu;
    const BESMELE_WORDS = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
    // Ana sayfadaki koleksiyon kartları. `watermark`: kartın arkasındaki soluk, harekeli Arapça hat; tek satır,
    // "N kitap" düğmesinin sağından başlayıp kapakların arkasına uzanır.
    const COLLECTIONS = Object.freeze([
        {
            key: 'kuran',
            title: "Kur'an ve Evrad",
            icon: 'fa-solid fa-book-quran',
            quote: '“Kur\'an\'ı hiç düşünmüyorlar mı?”',
            source: 'Nisâ, 82',
            watermark: 'الْقُرْآنُ الْكَرِيمُ',
            // Liste hiç alınmamışken (ilk ziyaret) gösterilen sayı ve kapaklar.
            fallback: [
                { title: "Kur'an-ı Kerim", kind: 'kuran' },
                { title: "Mealli Kur'an-ı Kerim", kind: 'kuran', contentOf: 'kuran-i-kerim' },
                { title: 'Cevşen-i Kebîr', kind: 'cevsen' },
                { title: 'Mealli Cevşen-i Kebîr', kind: 'cevsen', contentOf: 'cevsen-i-kebir' },
                { title: 'Tesbihat', kind: 'tesbihat' },
                { title: "Hizbü'l-Hakaik", kind: 'evrad' },
                { title: "Mealli Hizbü'l-Hakaik", kind: 'evrad', contentOf: 'hizbul-hakaik' },
                { title: "Hizbü'l-Kur'an", kind: 'evrad' },
                { title: 'Celcelûtiye', kind: 'evrad' },
                { title: "Kenzü'l-Arş", kind: 'evrad' }
            ],
            match: book => ['kuran', 'cevsen', 'tesbihat', 'evrad'].includes(book.kind)
        },
        {
            key: 'risale',
            title: 'Risale-i Nur',
            icon: 'fa-solid fa-book-open',
            quote: '“Göklerin ve yerin yaratılışını düşünürler.”',
            source: "Âl-i İmran, 191",
            watermark: 'رَسَائِلُ النُّورِ',
            fallbackCount: 15,
            fallback: ['Sözler', 'Mektubat', "Lem'alar"].map(title => ({ title, kind: 'risale', author: 'Bediüzzaman Said Nursi' })),
            match: book => book.kind === 'risale'
        },
        {
            key: 'makaleler',
            title: 'Makaleler',
            icon: 'fa-solid fa-feather',
            quote: '“Hiç bilenlerle bilmeyenler bir olur mu?”',
            source: 'Zümer, 9',
            watermark: 'مَقَالَاتٌ',
            articles: true
        }
    ]);

    function readJson(key, fallback) {
        try {
            const value = JSON.parse(window.localStorage.getItem(key) || 'null');
            return value && typeof value === 'object' ? value : fallback;
        } catch (_error) {
            return fallback;
        }
    }

    function writeJson(key, value) {
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
        } catch (_error) {
            // Depolama kapalıysa ayar yalnız bu oturumda geçerlidir.
        }
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    const RISALE_CREDIT = 'Metin: RNK Neşriyat (rnk.com.tr)';

    function reducedMotion() {
        return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    }

    function icon(name) {
        const node = el('i', name);
        node.setAttribute('aria-hidden', 'true');
        return node;
    }

    function positiveInt(value) {
        const number = Number(value);
        return Number.isInteger(number) && number > 0 ? number : null;
    }

    async function fetchJson(url) {
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`${url} → ${response.status}`);
        const data = await response.json();
        if (!data?.success) throw new Error(data?.message || 'Beklenmeyen yanıt');
        return data;
    }

    // Arapça metni ekler; ayet sonu işareti (۝) çiçek süsü olarak çizilir. Metin ve karakter konumları aynı kalır.
    function appendAyahEnds(parent, value) {
        String(value || '').split(AYAH_END).forEach(part => {
            if (part === '\u06DD') parent.appendChild(el('span', 'library-ayah-end', part));
            else if (part) parent.appendChild(document.createTextNode(part));
        });
    }

    // Metnin başındaki besmelenin uzunluğu (karakter); besmele yoksa 0.
    function besmeleLength(value) {
        let end = 0;
        for (const word of BESMELE_WORDS) {
            const next = /^\s*(\S+)/u.exec(value.slice(end));
            const skeleton = next?.[1].replace(/[\p{M}\u0640]/gu, '').replace(/[ٱأإآ]/gu, 'ا').replace(/ى/g, 'ي');
            if (skeleton !== word) return 0;
            end += next[0].length;
        }
        return end;
    }

    // Arapça blok: başındaki besmele kendi satırında durur. Hepsi tek öğede kalır, metin konumları değişmez.
    function appendArabicBlock(parent, value) {
        const text = String(value || '');
        const length = besmeleLength(text);
        if (length) parent.appendChild(el('span', 'library-besmele-line', text.slice(0, length)));
        appendAyahEnds(parent, text.slice(length));
    }

    // Paragraf metnini, içindeki Arapça ifadeleri sağdan sola yazılan ayrı parçalar olarak ekler.
    function appendMixedText(parent, text) {
        const value = String(text || '');
        let cursor = 0;
        for (const match of value.matchAll(BOLD_MARKED)) {
            appendMixedRuns(parent, value.slice(cursor, match.index));
            const strong = el('strong');
            strong.appendChild(el('span', 'library-half', '\u00BD'));
            appendMixedRuns(strong, match[1]);
            strong.appendChild(el('span', 'library-half', '\u00BD'));
            parent.appendChild(strong);
            cursor = match.index + match[0].length;
        }
        appendMixedRuns(parent, value.slice(cursor));
    }

    function appendMixedRuns(parent, value) {
        let cursor = 0;
        for (const match of value.matchAll(ARABIC_RUN)) {
            if (match.index > cursor) parent.appendChild(document.createTextNode(value.slice(cursor, match.index)));
            const span = el('span', 'library-inline-ar');
            appendAyahEnds(span, match[0]);
            span.dir = 'rtl';
            span.lang = 'ar';
            parent.appendChild(span);
            cursor = match.index + match[0].length;
        }
        if (cursor < value.length) parent.appendChild(document.createTextNode(value.slice(cursor)));
    }

    function mixedParagraph(className, text) {
        const paragraph = el('p', className);
        appendMixedText(paragraph, text);
        return paragraph;
    }

    function readRoute() {
        if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return null;
        const params = new URLSearchParams(window.location.search);
        const slug = String(params.get('kitap') || '').trim().toLowerCase();
        if (!SLUG_PATTERN.test(slug) || slug === 'elmalili-tefsiri') return null;
        const page = positiveInt(params.get('sayfa'));
        const sure = positiveInt(params.get('sure'));
        if (sure) return { slug, sure, ayet: positiveInt(params.get('ayet')) };
        if (page) return { slug, page, step: positiveInt(params.get('adim')) };
        return { slug };
    }

    // `?liste=isaretlerim|toplamalarim`: ☰ menüsü ve Sayfam kısayolları kitaplık ana sayfasında bu paneli açar (book-saved.js).
    function readSavedRoute() {
        if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return null;
        const list = new URLSearchParams(window.location.search).get('liste');
        const routes = window.RoTaKipBookSaved?.ROUTES;
        return routes && Object.hasOwn(routes, list) ? routes[list] : null;
    }

    // `?arama=<sorgu>`: kitaplarda arama görünümü (book-search.js). Sorgu boş olabilir.
    function readSearchRoute() {
        if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return null;
        const params = new URLSearchParams(window.location.search);
        return params.has('arama') ? String(params.get('arama')).trim().slice(0, 100) : null;
    }

    // Tefeül: Risale-i Nur'dan rastgele bir sayfa. Kitaplar sayfa sayılarıyla tartılır (her sayfa eşit şanslı);
    // her kitabın ilk sayfası (iç kapak) dışarıda kalır.
    function pickTefeulPage(books, random = Math.random()) {
        const candidates = books
            .filter(book => book.kind === 'risale' && !book.contentOf && Number.isInteger(book.firstPage) && book.lastPage > book.firstPage)
            .map(book => ({ book, count: book.lastPage - book.firstPage }));
        const total = candidates.reduce((sum, item) => sum + item.count, 0);
        if (!total) return null;
        let index = Math.min(total - 1, Math.floor(random * total));
        for (const { book, count } of candidates) {
            if (index < count) return { slug: book.slug, page: book.firstPage + 1 + index };
            index -= count;
        }
        return null;
    }

    function randomFraction() {
        if (window.crypto?.getRandomValues) return window.crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
        return Math.random();
    }

    function routeUrl(route) {
        const params = new URLSearchParams({ kitap: route.slug });
        if (route.sure) {
            params.set('sure', String(route.sure));
            if (route.ayet) params.set('ayet', String(route.ayet));
        } else if (route.page) {
            params.set('sayfa', String(route.page));
            if (route.step) params.set('adim', String(route.step));
        }
        return `${TAB_PATH}?${params.toString()}`;
    }

    // Kitabın içindekilerinden verilen sayfadaki (ya da öncesindeki) en yakın ana bölüm.
    function sectionTitleAt(book, page) {
        let title = '';
        for (const item of book?.toc || []) {
            if (item.level !== 1 || item.page > page) continue;
            title = item.title;
        }
        return title;
    }

    function bookMetaLine(book) {
        if (book.kind === 'kuran') return `${book.sectionCount || 114} sure · ${(book.ayahCount || 6236).toLocaleString('tr-TR')} ayet`;
        if (book.unit === 'bab' && book.sectionCount) return `${book.sectionCount} bölüm`;
        if (book.unit === 'vakit') return `${book.sectionCount} vakit · Arapça ve Türkçe okunuş`;
        if (book.pageCount) return `${book.pageCount} sayfa`;
        return '';
    }

    function bookSectionLabel(book, page) {
        if (book.unit === 'vakit') return sectionTitleAt(book, page) || `${page}. vakit`;
        return book.unit === 'bab' ? sectionTitleAt(book, page) || `Bölüm ${page}` : `Sayfa ${page}`;
    }

    // ---------- Kaldığı yer ----------

    function readPositions() {
        return readJson(POSITIONS_KEY, {});
    }

    function savePosition(slug, position) {
        const positions = readPositions();
        positions[slug] = { ...position, at: Date.now() };
        const kept = Object.entries(positions)
            .sort(([, a], [, b]) => (Number(b?.at) || 0) - (Number(a?.at) || 0))
            .slice(0, POSITIONS_MAX);
        writeJson(POSITIONS_KEY, Object.fromEntries(kept));
    }

    // Bölümleri uzun olan kitaplarda (Tesbihat, evrad) kaldığı yer bölümün içindeki satırla saklanır.
    function keepsStep(book) {
        return book?.unit === 'vakit' || book?.kind === 'evrad';
    }

    // Kitabın açılacağı yer: kaldığı yer, yoksa Risale'de ilk sayfa, Kur'an'da Fâtiha.
    function startRoute(book) {
        const saved = readPositions()[book.slug];
        if (book.kind === 'kuran') {
            const sure = positiveInt(saved?.sure);
            return sure && sure <= (book.sectionCount || 114)
                ? { slug: book.slug, sure, ayet: positiveInt(saved.ayet) }
                : { slug: book.slug, sure: 1 };
        }
        const page = positiveInt(saved?.page);
        if (!page || page < book.firstPage || page > book.lastPage) return { slug: book.slug, page: book.firstPage };
        return { slug: book.slug, page, step: keepsStep(book) ? positiveInt(saved.step) : null };
    }

    // Son okunanlar kartındaki zaman: "Az önce", "8 dk önce", "3 saat önce", "Dün", "4 gün önce", "12 Mart".
    function timeAgo(at) {
        const time = Number(at);
        if (!Number.isFinite(time) || time <= 0) return '';
        const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
        if (minutes < 1) return 'Az önce';
        if (minutes < 60) return `${minutes} dk önce`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} saat önce`;
        const days = Math.floor(hours / 24);
        if (days === 1) return 'Dün';
        if (days < 7) return `${days} gün önce`;
        return new Date(time).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
    }

    function positionLabel(book) {
        const saved = readPositions()[book.slug];
        if (!saved) return '';
        if (book.kind === 'kuran' && positiveInt(saved.sure)) {
            const name = book.toc?.find(item => item.index === saved.sure)?.title;
            const sure = name ? `${name} Suresi` : `${saved.sure}. sure`;
            return saved.ayet ? `Kaldığınız yer: ${sure}, ${saved.ayet}. ayet` : `Kaldığınız yer: ${sure}`;
        }
        if (!positiveInt(saved.page)) return '';
        const location = book.unit === 'sayfa' ? `s. ${saved.page}` : bookSectionLabel(book, saved.page);
        return `Kaldığınız yer: ${location}`;
    }

    class LibraryBooks {
        constructor() {
            this.manager = null;
            this.page = null;
            this.listPromise = null;
            this.books = this.readCachedList();
            this.bookCache = new Map();
            this.kuranSectionCache = new Map();
            this.reader = this.emptyReader();
            this.settings = this.loadSettings();
            this.kuranViews = readJson(KURAN_VIEW_KEY, {});
            this.evrad = evrad.preferences();
            this.sequence = 0;
            this.openedBookSlug = null;
            this.openSheet = null;
            this.onKeydown = event => this.handleKeydown(event);
            // Paneller tarayıcı geçmişine bir kayıt ekler: geri tuşu sayfadan çıkmaz, yalnız açık paneli kapatır.
            this.sheetEntry = false;
            // Kitap paneli koleksiyon panelinin üstünde açılınca alttaki panel; kendi geçmiş kaydı vardır.
            this.underSheet = null;
            this.swallowPop = false;
            this.popWaiter = null;
            // Fihristten gidilen bölümün dikey kayma animasyonları (slideTo).
            this.slide = null;
            this.slideRequest = 0;
            this.leaving = null;
        }

        emptyReader() {
            return {
                slug: null,
                book: null,
                kind: null,
                sure: null,
                pages: new Set(),
                first: null,
                last: null,
                nextFrom: null,
                loadingNext: false,
                loadingPrevious: false,
                observer: null,
                currentPage: null,
                batchSize: PAGE_BATCH,
                step: null,
                currentAyah: null,
                kuranView: null,
                kuranScrollY: 0,
                sheetPosition: null,
                saveTimer: 0,
                onScroll: null,
                frame: 0
            };
        }

        loadSettings() {
            const stored = readJson(SETTINGS_KEY, {});
            return appearance.preferences(stored);
        }

        // ArticlesManager hazır olunca bir kez çağrılır: kartlar çizilir, olaylar bağlanır.
        attach(manager) {
            if (this.manager) return;
            this.manager = manager;
            this.page = manager.page;
            this.collections = this.page.querySelector('#libraryCollections');
            this.recentList = this.page.querySelector('#libraryRecentList');
            this.favoritesList = this.page.querySelector('#libraryFavoritesList');
            this.recentArrows = this.page.querySelector('.library-recent-arrows');
            this.recentPrev = this.page.querySelector('.library-recent-arrow.is-prev');
            this.recentNext = this.page.querySelector('.library-recent-arrow.is-next');
            this.articlesPanel = this.page.querySelector('[data-library-articles]');
            this.readerSection = this.page.querySelector('.articles-view[data-view="book-reader"]');
            this.readerBody = this.page.querySelector('#libraryReaderBody');
            this.readerTitle = this.page.querySelector('#libraryReaderTitle');
            this.readerSubtitle = this.page.querySelector('#libraryReaderSubtitle');
            this.readerStatus = this.page.querySelector('#libraryReaderStatus');
            this.translationSelect = this.page.querySelector('[data-book-translation]');
            this.viewSwitch = window.RoTaKipBookView.create({
                root: this.page.querySelector('.book-view'),
                onSelect: view => this.setView(view)
            });
            this.tesbihatControls = this.page.querySelector('.library-tesbihat-control');
            this.settingsMenu = this.page.querySelector('#libraryReaderSettings');
            this.tools = window.RoTaKipBookTools.create(this, MUSHAF_PAGE_COUNT);
            this.searchBar = window.RoTaKipBookSearchBar?.create(this) || null;
            this.search = window.RoTaKipLibrarySearch?.create(this) || null;
            this.media = window.RoTaKipBookMedia.create(this);
            this.appearance = appearance.create(this, () => writeJson(SETTINGS_KEY, this.settings));
            this.appearance.apply();

            this.page.addEventListener('click', event => this.handleClick(event));
            bookMenu.bindHold(this.page, slug => bookMenu.open(this, slug));
            this.translationSelect?.addEventListener('change', () => this.setTranslation(this.translationSelect.value));
            this.articlesPanel?.addEventListener('click', event => manager.handlePageClick(event));

            this.offlineHint = bookOffline.createHint(this.readerSection);
            // Kitap kısayollarını bilmeyen uygulama sürümünde ve web sitesinde düğme gizli kalır.
            this.shortcutsButton = this.page.querySelector('[data-open-book-shortcuts]');
            shortcutPicker.isSupported().then(supported => { this.shortcutsButton.hidden = !supported; });
            this.downloadsButton = this.page.querySelector('[data-open-library-downloads]');
            this.downloadsButtonState = { hide: false, complete: false, ...readJson(DOWNLOADS_BUTTON_KEY, {}) };
            if (downloads.isSupported()) {
                this.renderDownloadsButton({ animate: false });
                navigator.serviceWorker.addEventListener('controllerchange', () => this.refreshDownloads());
                [downloads.CHANGE_EVENT, 'online', 'offline'].forEach(type => {
                    window.addEventListener(type, () => this.syncDownloadStatus());
                });
            }
            // Kaldığı yer başka cihazdan/sekmeden gelirse son okunanlar tazelenir.
            window.addEventListener('storage', event => {
                if (event.key === bookMenu.FAVORITES_KEY) this.renderFavorites();
                if (event.key !== POSITIONS_KEY && event.key !== ARTICLE_RECENT_KEY) return;
                this.renderRecent();
            });
            this.recentList?.addEventListener('scroll', () => this.updateRecentArrows(), { passive: true });
            if (window.ResizeObserver && this.recentList) new ResizeObserver(() => this.updateRecentArrows()).observe(this.recentList);
            this.renderCollections();
            // Kartların eni değişince (ekran döner, sekme görünür olur) ve hat yazı tipi gelince hat yeniden sığdırılır.
            if (window.ResizeObserver && this.collections) new ResizeObserver(() => this.fitWatermarks()).observe(this.collections);
            document.fonts?.load('40px "RoTaKip Hat"', 'رسائل').then(() => this.fitWatermarks()).catch(() => {});
            document.fonts?.load('44px "RoTaKip Cover"', 'Kitaplık Şerif').catch(() => {});
            this.loadList().catch(error => console.warn('Kitaplar yüklenemedi:', error));
            this.refreshDownloads();
        }

        // ---------- Veri ----------

        readCachedList() {
            const books = readJson(LIST_CACHE_KEY, {}).books;
            return Array.isArray(books) ? books.filter(book => book && book.kind !== 'tefsir' && typeof book.slug === 'string' && book.title) : [];
        }

        loadList() {
            if (!this.listPromise) {
                this.listPromise = fetchJson('/api/books')
                    .then(data => {
                        this.books = Array.isArray(data.books) ? data.books.filter(book => book.kind !== 'tefsir') : [];
                        writeJson(LIST_CACHE_KEY, { books: this.books });
                        this.renderCollections();
                        return this.books;
                    })
                    .catch(error => {
                        this.listPromise = null;
                        throw error;
                    });
            }
            return this.listPromise;
        }

        async loadBook(slug) {
            if (this.bookCache.has(slug)) return this.bookCache.get(slug);
            const data = await fetchJson(`/api/books/${encodeURIComponent(slug)}`);
            this.bookCache.set(slug, data.book);
            return data.book;
        }

        async loadSections(slug, from, count) {
            const params = new URLSearchParams({ from: String(from), count: String(count) });
            return fetchJson(`/api/books/${encodeURIComponent(slug)}/sections?${params.toString()}`);
        }

        refreshDownloads() {
            if (!downloads.isSupported()) return;
            // Sonuç, değişiklik olayıyla syncDownloadStatus'e gelir.
            downloads.refresh().catch(error => console.warn('İndirilen kitaplar okunamadı:', error));
        }

        // ---------- Ana sayfa: koleksiyon kartları ----------

        articleCategories() {
            return [...(this.manager?.cards?.keys() || [])].filter(category => category !== SAVED_ARTICLES);
        }

        // Son okunanlar: kitapların kaldığı yeri ile son açılan makaleler tek listede, en son okunan başta; yatay kaydırılır.
        renderRecent() {
            if (!this.recentList) return;
            const positions = readPositions();
            const articles = readJson(ARTICLE_RECENT_KEY, []);
            const recent = [
                ...this.books
                    .filter(book => positions[book.slug])
                    .map(book => ({ book, at: Number(positions[book.slug].at) || 0 })),
                ...(Array.isArray(articles) ? articles : [])
                    .filter(entry => entry && typeof entry.key === 'string' && typeof entry.title === 'string' && entry.title)
                    .map(entry => ({ article: entry, at: Number(entry.at) || 0 }))
            ].sort((a, b) => b.at - a.at).slice(0, RECENT_MAX);
            if (!recent.length) {
                // Bölüm hep durur; boş kart kitap kartlarıyla aynı yüksekliktedir, bir şey okununca yer değişmez.
                const item = el('li', 'library-recent-empty-item');
                const empty = el('div', 'library-recent-card library-recent-empty');
                const mark = el('span', 'library-recent-empty-mark');
                mark.setAttribute('aria-hidden', 'true');
                mark.appendChild(icon('fa-solid fa-book-open'));
                const text = el('span', 'library-recent-text');
                text.append(
                    el('span', 'library-recent-title', 'Henüz okunan bir kitap yok'),
                    el('span', 'library-recent-time', 'Bir kitap ya da makale açtığınızda kaldığınız yer burada durur.')
                );
                empty.append(mark, text);
                item.appendChild(empty);
                this.recentList.replaceChildren(item);
                window.requestAnimationFrame(() => this.updateRecentArrows());
                return;
            }
            this.recentList.replaceChildren(...recent.map(({ book, article, at }) => {
                const when = timeAgo(at);
                if (book) return this.createBookCard(book, when);
                // Makale: kapakta kategori, yanında makalenin adı; yarım kaldıysa altında ilerleme çizgisi.
                const item = el('li');
                const card = el('button', 'library-recent-card');
                card.type = 'button';
                const text = el('span', 'library-recent-text');
                card.dataset.articleRecent = article.key;
                const percent = Math.round((Number(article.progress) || 0) * 100);
                const title = el('span', 'library-recent-title is-article', article.title);
                title.lang = 'tr';
                text.append(title, el('span', 'library-recent-time', when));
                if (percent > 0 && percent < 97) {
                    const bar = el('span', 'library-recent-bar');
                    bar.appendChild(el('span', 'library-recent-bar-fill'));
                    bar.firstChild.style.width = `${percent}%`;
                    text.appendChild(bar);
                }
                card.append(bookCover.create({ title: article.category || 'Makale', kind: 'makale' }, 'recent'), text);
                card.setAttribute('aria-label', [article.title, percent > 0 && percent < 97 ? `%${percent} okundu` : '', when].filter(Boolean).join('. '));
                item.appendChild(card);
                return item;
            }));
            window.requestAnimationFrame(() => this.updateRecentArrows());
        }

        // Son okunanlar ve sık kullanılanlardaki kitap kartı; `detail` adın altındaki satırdır.
        createBookCard(book, detail) {
            const item = el('li');
            const card = el('button', 'library-recent-card');
            card.type = 'button';
            card.dataset.bookOpen = book.slug;
            card.style.setProperty('--title-word', String(bookCover.titleParts(book.title).longest));
            const text = el('span', 'library-recent-text');
            text.append(el('span', 'library-recent-title', book.title), el('span', 'library-recent-time', detail));
            card.append(bookCover.create(book, 'recent'), text);
            card.setAttribute('aria-label', [book.title, positionLabel(book), detail].filter(Boolean).join('. '));
            this.markOffline(card, book.slug);
            item.append(card, bookMenu.menuButton(book));
            return item;
        }

        // Sık kullanılanlar (kitap panelinden eklenir, book-menu.js): hiç yoksa bölüm görünmez.
        renderFavorites() {
            if (!this.favoritesList) return;
            const books = bookMenu.favorites().map(item => this.books.find(book => book.slug === item.id)).filter(Boolean);
            this.favoritesList.closest('.library-section').hidden = !books.length;
            this.favoritesList.replaceChildren(...books.map(book => this.createBookCard(book, bookMetaLine(book))));
        }

        // Kitap panelinin (book-menu.js) gösterdiği yer: açılacağı konum ve yazısı.
        placeOf(book) {
            const label = positionLabel(book);
            return { ...startRoute(book), saved: Boolean(label), label, meta: bookMetaLine(book) };
        }

        // Ok düğmeleri başlık satırındadır (kartların üstüne binmez): liste taşıyorsa görünür, uçtaki ok pasif olur.
        updateRecentArrows() {
            const list = this.recentList;
            if (!list || !this.recentArrows || !this.recentPrev || !this.recentNext) return;
            const max = list.scrollWidth - list.clientWidth;
            this.recentArrows.hidden = max <= 2;
            this.recentPrev.disabled = list.scrollLeft <= 2;
            this.recentNext.disabled = list.scrollLeft >= max - 2;
        }

        scrollRecent(direction) {
            const list = this.recentList;
            if (!list) return;
            const calm = reducedMotion();
            list.scrollBy({ left: direction * Math.max(220, list.clientWidth * 0.8), behavior: calm ? 'auto' : 'smooth' });
        }

        renderCollections() {
            this.renderRecent();
            this.renderFavorites();
            if (!this.collections) return;
            this.collections.replaceChildren();
            for (const collection of COLLECTIONS) {
                const loaded = collection.articles
                    ? this.articleCategories().map(category => ({ title: category, kind: 'makale' }))
                    : this.books.filter(collection.match);
                // Liste henüz gelmediyse (ya da alınamadıysa) bilinen sayı ve kapaklar gösterilir; "…" çıkmaz.
                const items = loaded.length ? loaded : (collection.fallback || []);
                const card = el('button', `library-collection library-collection-${collection.key}`);
                card.type = 'button';
                card.dataset.libraryCollection = collection.key;
                const unit = collection.articles ? 'kategori' : 'kitap';
                const count = loaded.length || collection.fallbackCount || items.length;
                card.setAttribute('aria-label', `${collection.title}${count ? `, ${count} ${unit}` : ''}`);

                const watermark = el('span', 'library-collection-watermark', collection.watermark);
                watermark.dir = 'rtl';
                watermark.lang = 'ar';
                const text = el('span', 'library-collection-text');
                const quote = el('span', 'library-collection-quote', collection.quote);
                quote.appendChild(el('span', 'library-collection-source', ` (${collection.source})`));
                const pill = el('span', 'library-collection-count');
                pill.append(icon(collection.icon), el('span', '', `${count} ${unit}`));
                text.append(el('span', 'library-collection-title', collection.title), quote, pill);

                const stack = el('span', 'library-collection-stack');
                stack.setAttribute('aria-hidden', 'true');
                items.slice(0, 3).reverse().forEach(item => stack.appendChild(bookCover.create(item, 'mini')));
                stack.style.setProperty('--stack-count', String(Math.min(3, items.length)));

                card.append(watermark, text, stack);
                this.collections.appendChild(card);
            }
            this.renderDownloadsButton();
            this.renderCollectionDownloads();
            this.fitWatermarks();
        }

        // Sekme açılırken önce tüm kartları ölç. offsetWidth ölçekten etkilenmez, bu yüzden
        // her ölçümden önce yazıyı büyütüp sayfa düzenini yeniden hesaplatmaya gerek yok.
        fitWatermarks() {
            const placements = [];
            this.collections?.querySelectorAll('.library-collection').forEach(card => {
                const box = card.getBoundingClientRect();
                const mark = card.querySelector('.library-collection-watermark');
                const pill = card.querySelector('.library-collection-count');
                if (!box.width || !mark || !pill) return;
                const cover = card.querySelector('.library-collection-stack > .library-cover:last-child')?.getBoundingClientRect();
                const start = pill.getBoundingClientRect().right - box.left + 10;
                const end = cover ? cover.left - box.left + cover.width * 0.6 : box.width * 0.85;
                const natural = mark.offsetWidth;
                if (!natural) return;
                const gap = Math.max(0, end - start);
                // Hat aralığın %75'ini, 100px tabanlı yazı boyutu kart yüksekliğinin %36'sını aşmaz.
                const scale = Math.min(0.75 * gap / natural, box.height * 0.36 / 100);
                const left = box.width > 520 ? start + (gap - natural * scale) / 2 : start;
                placements.push({ mark, scale, left });
            });
            for (const { mark, scale, left } of placements) {
                mark.style.setProperty('--watermark-scale', String(scale));
                mark.style.left = `${Math.round(left)}px`;
            }
        }

        // ---------- Alttan açılan paneller ----------

        // `over`: açık panel kapanmaz, yenisi üstünde açılır; geri tuşu ve Kapat alttaki panele döner.
        trackSheet(sheet, { over = false } = {}) {
            if (over && this.openSheet && !this.underSheet) {
                this.underSheet = this.openSheet;
                this.openSheet = sheet;
                window.history.pushState({ librarySheet: true }, '', window.location.href);
                return;
            }
            // Bekleyen konum kaydı panelin geçici geçmiş kaydını değiştirmesin.
            if (this.reader.saveTimer) {
                window.clearTimeout(this.reader.saveTimer);
                this.reader.saveTimer = 0;
                this.writePosition(this.reader);
            }
            if (this.openSheet && this.openSheet !== sheet) this.hideSheet(this.openSheet, { keepEntry: true });
            this.openSheet = sheet;
            if (!this.sheetEntry) {
                const reading = this.currentView() === 'book-reader';
                // Panel açıkken önceki sayfalar metnin başına eklenebilir. Okunan satırın
                // ekrandaki yeri aynı kalsa bile belgenin kaydırma değeri değişir.
                if (reading) {
                    this.stopSlide();
                    const anchor = this.readingAnchor() || this.readerBody;
                    this.reader.sheetPosition = { anchor, top: anchor.getBoundingClientRect().top };
                }
                // Yazı boyutu değişince girişteki piksel konumu geçersiz olur. Bu tercih
                // panel açılmadan önce, dönülecek geçmiş kaydı üzerinde ayarlanmalı.
                this.restoreScrollMode = reading && window.history.scrollRestoration === 'auto';
                if (this.restoreScrollMode) window.history.scrollRestoration = 'manual';
                window.history.pushState({ librarySheet: true }, '', window.location.href);
                if (this.restoreScrollMode) window.history.scrollRestoration = 'auto';
                this.sheetEntry = true;
            }
        }

        // Paneli kapatır. Varsayılan (Kapat düğmesi, arka plan, Escape): panelin geçmiş kaydı geri alınır ve
        // kayıt silinene kadar beklenen bir söz döner; ardından adresi değiştirecek işlemler buna bağlanır.
        // `passive`: gezinme zaten oldu (görünüm değişti, sekme terk edildi), kayıt kendiliğinden atlanır.
        // `keepEntry`: yerine başka bir panel açılıyor, kayıt kalır.
        // `stepBack`: yalnız bu panel kapanır, altında açık panel varsa o kalır (yoksa etkisizdir).
        async hideSheet(sheet = this.openSheet, { passive = false, keepEntry = false, stepBack = false } = {}) {
            if (!sheet || this.openSheet !== sheet) return;
            const reader = this.reader;
            const position = reader.sheetPosition;
            this.openSheet = null;
            sheet.close();
            this.tools?.sheetClosed(sheet);
            if (keepEntry) return;
            const under = this.underSheet;
            this.underSheet = null;
            if (under && stepBack) {
                this.openSheet = under;
                if (!passive) await this.popHistory(1);
                return;
            }
            under?.close();
            if (passive) this.sheetEntry = false;
            else await this.popSheetEntry(under ? 2 : 1);

            // Tarayıcı popstate sonrasında eski konumu uygulayabilir. Fihristten
            // seçilen yeni hedefe gitmeden önce bu kaymayı ilk karede düzelt.
            if (!position) return;
            await new Promise(resolve => window.requestAnimationFrame(resolve));
            if (reader !== this.reader || reader.sheetPosition !== position) return;
            reader.sheetPosition = null;
            if (!position.anchor.isConnected || this.currentView() !== 'book-reader') return;
            const delta = position.anchor.getBoundingClientRect().top - position.top;
            if (delta) window.scrollBy(0, delta);
            this.tools.resetScroll();
        }

        popSheetEntry(count = 1) {
            if (!this.sheetEntry) return Promise.resolve();
            this.sheetEntry = false;
            return this.popHistory(count);
        }

        popHistory(count) {
            return new Promise(resolve => {
                // Android WebView'da history.back() bazen popstate üretmez: kısa bir süre sonra devam edilir.
                const timer = window.setTimeout(() => this.finishPop(), 300);
                this.swallowPop = true;
                this.popWaiter = () => {
                    window.clearTimeout(timer);
                    resolve();
                };
                if (count > 1) window.history.go(-count);
                else window.history.back();
            });
        }

        finishPop() {
            this.swallowPop = false;
            const waiter = this.popWaiter;
            this.popWaiter = null;
            waiter?.();
        }

        // Kabuk, gezinmeye başlamadan önce panelin bu geri dönüşü işleyip işlemediğini sorar.
        consumeSheetPopState() {
            if (!this.swallowPop && !this.sheetEntry) {
                // Panelden başka bir sayfaya gidildiyse geride kalan geçici kaydı atla.
                if (!window.history.state?.librarySheet) return false;
                window.history.back();
                return true;
            }
            if (this.restoreScrollMode) {
                this.restoreScrollMode = false;
                window.setTimeout(() => { window.history.scrollRestoration = 'auto'; }, 0);
            }
            if (this.swallowPop) this.finishPop();
            else this.hideSheet(this.openSheet, { passive: true, stepBack: true });
            return true;
        }

        openCollection(key) {
            const collection = COLLECTIONS.find(item => item.key === key);
            if (!collection || this.openSheet || this.swallowPop) return;
            this.openLibrarySheet({
                title: collection.title,
                subtitle: `${collection.quote} (${collection.source})`,
                className: 'library-collection-sheet',
                onOpened: sheet => this.fillCollectionSheet(collection, sheet)
            });
        }

        fillCollectionSheet(collection, sheet) {
            if (collection.articles) {
                this.decorateCategoryCards();
                this.articlesPanel.hidden = false;
                sheet.body.appendChild(this.articlesPanel);
                return;
            }

            const books = this.books.filter(collection.match);
            if (books.length) sheet.body.appendChild(this.createTileGrid(books));
            else this.loadCollectionBooks(collection, sheet);
        }

        openLibrarySheet(options, { over = false } = {}) {
            const sheet = window.RoTaKipBottomSheet.open({
                ...options,
                onClose: () => this.hideSheet(sheet, { stepBack: true })
            });
            this.trackSheet(sheet, { over });
            sheet.body.addEventListener('click', event => this.handleClick(event));
            return sheet;
        }

        async loadCollectionBooks(collection, sheet) {
            const loader = this.manager.createLoader();
            loader.classList.add('is-compact');
            sheet.body.setAttribute('aria-busy', 'true');
            sheet.body.replaceChildren(loader);

            try {
                const books = (await this.loadList()).filter(collection.match);
                if (this.openSheet !== sheet) return;
                sheet.reveal(() => sheet.body.replaceChildren(books.length
                    ? this.createTileGrid(books)
                    : el('p', 'articles-status', 'Bu koleksiyonda henüz kitap yok.')));
            } catch (_error) {
                if (this.openSheet !== sheet) return;
                const retry = this.retryBox('Kitaplar yüklenemedi.', () => this.loadCollectionBooks(collection, sheet));
                sheet.body.replaceChildren(retry);
            } finally {
                sheet.body.removeAttribute('aria-busy');
            }
        }

        createTileGrid(books) {
            const grid = el('ul', 'library-tile-grid');
            bookMenu.bindHold(grid, slug => bookMenu.open(this, slug));
            const note = el('li', 'library-offline-note', 'İnternet yok. Yeşil ✓ olan kitapları okuyabilirsiniz.');
            note.hidden = !this.showsOffline();
            grid.append(note, ...books.map(book => this.createTile(book)));
            return grid;
        }

        // Makaleler panelindeki kategori düğmeleri kitap kutucukları gibi görünür: başa bir kapak eklenir
        // (düğmenin kendisi ve tıklaması ArticlesManager'ındır).
        decorateCategoryCards() {
            this.articlesPanel?.querySelectorAll('.articles-category-card:not([data-library-tile])').forEach(card => {
                const title = card.dataset.category || 'Kaydedilenler';
                card.dataset.libraryTile = '';
                card.style.setProperty('--title-word', String(bookCover.titleParts(title).longest));
                card.prepend(bookCover.create({ title, kind: 'makale' }, 'tile'));
            });
        }

        createTile(book) {
            const item = el('li');
            const tile = el('button', 'library-tile');
            tile.type = 'button';
            tile.dataset.bookOpen = book.slug;
            tile.dataset.bookSlug = book.slug;
            const text = el('span', 'library-tile-text');
            // Ad, en uzun kelimesi satıra sığacak puntoyla yazılır (books.css); kelime ortadan bölünmez.
            const { text: titleText, longest } = bookCover.titleParts(book.title);
            const title = el('span', 'library-tile-title', titleText);
            title.lang = 'tr';
            tile.style.setProperty('--title-word', String(longest));
            text.append(title);
            const label = positionLabel(book);
            const cover = bookCover.create(book, 'tile');
            tile.append(cover, text);
            tile.setAttribute('aria-label', `${book.title}. ${label || bookMetaLine(book)}${downloads.has(book.slug) ? '. İndirildi' : ''}`);
            this.markOffline(tile, book.slug);
            item.append(tile, bookMenu.menuButton(book));
            return item;
        }

        retryBox(message, onRetry) {
            const box = el('div', 'articles-status');
            box.setAttribute('role', 'status');
            box.append(el('p', '', message));
            const retry = el('button', 'articles-retry', 'Tekrar dene');
            retry.type = 'button';
            retry.addEventListener('click', onRetry, { once: true });
            box.appendChild(retry);
            return box;
        }

        // İnternet yokken kitap kartları: telefonda olanlarda ✓, olmayanlar soluk (books.css). İnternet varken fark yoktur.
        showsOffline() {
            return downloads.isSupported() && navigator.onLine === false && downloads.data().ready;
        }

        markOffline(card, slug) {
            const offline = this.showsOffline();
            card.classList.toggle('is-offline-ready', offline && downloads.has(slug));
            card.classList.toggle('is-offline-missing', offline && !downloads.has(slug));
        }

        syncDownloadStatus() {
            document.querySelectorAll('.library-tile[data-book-slug]').forEach(tile => {
                const label = tile.getAttribute('aria-label').replace(/\. İndirildi$/, '');
                tile.setAttribute('aria-label', downloads.has(tile.dataset.bookSlug) ? `${label}. İndirildi` : label);
            });
            document.querySelectorAll('.library-tile[data-book-open], .library-recent-card[data-book-open]')
                .forEach(card => this.markOffline(card, card.dataset.bookOpen));
            document.querySelectorAll('.library-offline-note').forEach(note => { note.hidden = !this.showsOffline(); });
            this.renderDownloadsButton();
            this.renderCollectionDownloads();
        }

        renderDownloadsButton({ animate = true } = {}) {
            const label = this.downloadsButton?.querySelector('[data-downloads-label]');
            if (!label || !downloads.isSupported()) return;
            const complete = this.allDownloaded();
            if (complete !== this.downloadsButtonState.complete) this.saveDownloadsButtonState({ complete });
            label.textContent = this.downloadsTitle();
            this.showDownloadsButton(!(complete && this.downloadsButtonState.hide), animate);
        }

        saveDownloadsButtonState(changes) {
            Object.assign(this.downloadsButtonState, changes);
            writeJson(DOWNLOADS_BUTTON_KEY, this.downloadsButtonState);
        }

        // Sayfa açıkken görünürlük değişirse yer birden değil, yumuşak geçişle açılıp kapanır: düğme tek başınaysa yüksekliği,
        // solunda Kitap kısayolları varsa satırdaki payı (flexGrow) değişir.
        showDownloadsButton(visible, animate) {
            if (visible === this.downloadsButtonVisible) return;
            this.downloadsButtonVisible = visible;
            const button = this.downloadsButton;
            this.downloadsButtonMotion?.cancel();
            this.downloadsButtonMotion = null;
            button.hidden = false;
            if (!animate || !button.offsetHeight || !button.animate || reducedMotion()) {
                button.hidden = !visible;
                return;
            }
            const styles = getComputedStyle(button);
            const sizes = this.shortcutsButton.hidden
                ? ['height', 'minHeight', 'paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth']
                : ['flexGrow', 'marginLeft', 'paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'];
            const open = { ...Object.fromEntries(sizes.map(key => [key, styles[key]])), opacity: 1 };
            const closed = Object.fromEntries(Object.keys(open).map(key => [key, '0']));
            const motion = button.animate(visible ? [closed, open] : [open, closed], { duration: 300, easing: 'ease' });
            this.downloadsButtonMotion = motion;
            motion.onfinish = () => { button.hidden = !visible; };
        }

        // Liste ya da indirmeler henüz okunmadıysa son bilinen durum geçerlidir.
        allDownloaded() {
            if (!downloads.data().ready || !this.books.length) return this.downloadsButtonState.complete;
            return COLLECTIONS.every(collection => this.collectionDownloadStatus(collection).complete);
        }

        downloadsTitle() {
            return this.allDownloaded() ? 'İndirilen kitaplar' : 'Kitapları indir';
        }

        collectionDownloadStatus(collection) {
            if (collection.articles) return { complete: downloads.has(collection.key), removable: downloads.has(collection.key) };
            const books = this.books.filter(collection.match);
            const slugs = new Set(books.map(book => book.slug));
            return {
                complete: books.length > 0 && books.every(book => downloads.has(book.slug)),
                // Kendiliğinden inen kitap (Tesbihat) koleksiyonla kaldırılmaz; tek başına "Kaldır" göstermez.
                removable: Object.entries(downloads.data().books)
                    .some(([slug, entry]) => !bookOffline.AUTO_DOWNLOADED_BOOKS.has(slug) && (slugs.has(slug) || collection.match(entry)))
            };
        }

        openDownloads() {
            if (this.openSheet || this.swallowPop || !downloads.isSupported()) return;
            const list = el('ul', 'library-downloads-list');
            for (const collection of COLLECTIONS) {
                const item = el('li', 'library-downloads-item');
                const title = el('h3', 'library-downloads-title', collection.title);
                const actions = el('div', 'library-download');
                actions.dataset.libraryDownload = collection.key;
                item.append(title, actions);
                list.appendChild(item);
            }
            const content = el('div', '');
            content.append(list, this.createDownloadsSwitch());
            this.renderCollectionDownloads(content);
            this.openLibrarySheet({
                title: this.downloadsTitle(),
                subtitle: 'İndirdikleriniz internetsiz de açılır.',
                className: 'library-downloads-sheet',
                content
            });
        }

        createDownloadsSwitch() {
            const row = el('button', 'library-downloads-switch');
            row.type = 'button';
            row.dataset.hideDownloadsButton = '';
            row.setAttribute('role', 'switch');
            const text = el('span', 'library-downloads-text', 'Kitaplık\'taki indirme düğmesini gizle');
            text.append(el('small', '', 'İndirilmemiş kitap olursa yeniden görünür.'));
            row.append(text, el('span', 'book-switch'));
            return row;
        }

        // Hepsi inince görünür. Gizleme seçiliyse eksik kitap varken de durur; seçim geri alınabilsin.
        renderDownloadsSwitch(container) {
            const row = container?.querySelector('[data-hide-downloads-button]');
            if (!row) return;
            const { hide } = this.downloadsButtonState;
            row.hidden = !hide && !this.allDownloaded();
            row.setAttribute('aria-checked', String(hide));
        }

        renderCollectionDownloads(container = this.openSheet?.body) {
            this.renderDownloadsSwitch(container);
            container?.querySelectorAll('[data-library-download]').forEach(holder => {
                const collection = COLLECTIONS.find(item => item.key === holder.dataset.libraryDownload);
                const active = downloads.active();
                if (active?.target === collection.key) {
                    const label = active.removing ? 'Kaldırılıyor…' : `İndiriliyor %${active.percent}`;
                    const current = holder.querySelector('.library-download-progress:not(.is-queued)');
                    if (current) {
                        current.textContent = label;
                        return;
                    }
                    const status = el('span', 'library-download-progress', label);
                    status.setAttribute('role', 'status');
                    holder.replaceChildren(status);
                    return;
                }
                const { complete, removable } = this.collectionDownloadStatus(collection);
                const queued = !complete && downloads.isQueued(collection.key);
                // İlerleme her yüzdede olay yayar; değişmeyen satır yeniden çizilmez, klavye odağı yerinde kalır.
                const drawn = [complete, removable, queued, Boolean(active), navigator.onLine, downloads.size(collection.key)].join();
                if (holder.dataset.drawn === drawn && !holder.querySelector('.library-download-progress:not(.is-queued)')) return;
                holder.dataset.drawn = drawn;
                holder.replaceChildren();
                if (complete) {
                    const done = el('span', 'library-download-done');
                    done.append(icon('fa-solid fa-circle-check'), el('span', '', 'İndirildi'));
                    holder.appendChild(done);
                } else if (queued) {
                    holder.append(el('span', 'library-download-progress is-queued', active || navigator.onLine ? 'Sırada' : 'İnternet gelince inecek'));
                    const cancel = el('button', 'library-button', 'Vazgeç');
                    cancel.type = 'button';
                    cancel.dataset.collectionTransfer = 'cancel';
                    cancel.setAttribute('aria-label', `${collection.title} indirmesinden vazgeç`);
                    holder.appendChild(cancel);
                } else {
                    const download = el('button', 'library-button');
                    download.type = 'button';
                    download.dataset.collectionTransfer = 'download';
                    const label = downloads.withSize(navigator.onLine === false ? 'İnternet gelince indir' : 'Tümünü indir', collection.key);
                    download.setAttribute('aria-label', `${collection.title}: ${label}`);
                    download.append(icon('fa-solid fa-download'), el('span', '', label));
                    holder.appendChild(download);
                }
                if (removable && !queued) {
                    const remove = el('button', 'library-icon-button');
                    remove.type = 'button';
                    remove.disabled = Boolean(active);
                    remove.dataset.collectionTransfer = 'remove';
                    remove.setAttribute('aria-label', `${collection.title} indirmelerini cihazdan kaldır`);
                    remove.title = 'Cihazdan kaldır';
                    remove.appendChild(icon('fa-regular fa-trash-can'));
                    holder.appendChild(remove);
                }
            });
        }

        transferCollection(key, action) {
            const title = bookOffline.COLLECTION_TITLES[key];
            if (action === 'remove') downloads.remove(key, title);
            else if (action === 'cancel') downloads.cancel(key);
            else downloads.start(key, title);
        }

        // ---------- Yönlendirme ----------

        currentView() {
            return this.manager?.currentView;
        }

        // Kitap panelinden kitabı aç: kaldığı yerden (yoksa baştan).
        // `position` verilirse (Toplama'daki bir parça gibi) kitap o yerde açılır.
        // `replace`: arama sonucundan, geri dönülmesi istenmeyen açılış (arama kaydının yerine geçer).
        async openBook(slug, position, { replace = false } = {}) {
            const listed = this.books.find(book => book.slug === slug);
            let book = listed;
            try {
                book = listed || await this.loadBook(slug);
            } catch (error) {
                console.warn('Kitap açılamadı:', error);
                this.showToast('Kitap açılamadı. İnternet bağlantınızı kontrol edin.');
                return;
            }
            const address = window.location.href;
            const sheet = this.openSheet;
            const paper = this.coverWithPaper();
            // Panel kâğıdın altında yerinde durur ve ekran örtülünce bir anda kalkar: aşağı kayarken yarım görünmez.
            await paper?.covered;
            // Kâğıt belirirken geri tuşuyla ya da başka yoldan sayfa değiştiyse kitap açılmaz.
            if (paper && (window.location.href !== address || this.openSheet !== sheet)) {
                paper.element.remove();
                return;
            }
            if (paper) {
                [sheet, this.underSheet].forEach(open => {
                    if (open) open.element.parentElement.hidden = true;
                });
            }
            // Panelin geçmiş kaydı silindikten sonra gezinilir: geçmişte fazladan kayıt kalmaz.
            await this.hideSheet();
            const target = position?.sure ? { slug, sure: position.sure, ayet: position.ayet }
                : position?.page ? { slug, page: position.page, step: positiveInt(position.step) } : null;
            this.navigate(target || startRoute(book), { replace });
            // Okuyucunun zemini aynı renktedir; kâğıt aynı karede kalkınca fark görünmez.
            paper?.element.remove();
        }

        // Okuyucu açılırken sayfanın zemini bir anda kitabın rengine döner; bu, parlama gibi görünür.
        // Zemin değişmeden önce ekran (açık panel dahil) aynı renkte bir kâğıtla yumuşakça örtülür.
        coverWithPaper() {
            if (this.currentView() === 'book-reader' || reducedMotion()) return null;
            const element = el('div', 'library-opening-paper');
            element.dataset.bookTheme = this.settings.theme;
            element.setAttribute('aria-hidden', 'true');
            document.body.appendChild(element);
            const animation = element.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
            return { element, covered: animation?.finished.catch(() => {}) };
        }

        navigate(route, { replace = false } = {}) {
            const view = this.currentView();
            if (view === 'home' || view === 'book-search') this.manager.scrollMemory.set(view, window.scrollY);
            if (view === 'book-reader') this.detachReader();
            if (replace) window.history.replaceState(window.history.state, '', routeUrl(route));
            else window.history.pushState({ [HISTORY_MARKER]: true }, '', routeUrl(route));
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            this.show(this.manager, { animate: true });
        }

        // Okuma ekranında geri: Kitaplık ana sayfasına. Sekme içinde açıldıysa tarayıcı geçmişi kullanılır,
        // doğrudan açılan bağlantıda geçmişten çıkılmaz.
        back() {
            if (window.history.state?.[HISTORY_MARKER]) {
                window.history.back();
                return;
            }
            window.history.replaceState({}, '', TAB_PATH);
            this.manager.render({ view: 'home' }, { animate: true });
        }

        hasSavedRoute() {
            return Boolean(readSavedRoute());
        }

        hasSearchRoute() {
            return Boolean(this.search) && readSearchRoute() !== null;
        }

        // Ana sayfadaki arama kutusu: arama görünümü açılır, klavye aynı dokunuşla gelsin diye kutu hemen odaklanır.
        openSearch() {
            if (!this.search || this.openSheet || this.swallowPop) return;
            this.manager.scrollMemory.set('home', window.scrollY);
            window.history.pushState({ [HISTORY_MARKER]: true }, '', `${TAB_PATH}?arama=`);
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            this.showSearch('', { animate: true, focus: true });
        }

        showSearch(query, options = {}) {
            this.manager.setView('book-search', options);
            // Genel bakış ⇄ kitap sonuçları arasında geçilince arama, dönülecek yeri kendisi verir.
            const top = this.search.show(query, { focus: options.focus }) ?? this.manager.scrollMemory.get('book-search');
            if (!options.focus && top !== undefined) window.scrollTo({ top, left: 0, behavior: 'auto' });
            return true;
        }

        // Tefeül düğmesi: fan döner, ardından Risale-i Nur'dan rastgele bir sayfa açılır.
        async openTefeul(button) {
            if (this.openSheet || this.swallowPop || this.tefeulBusy) return;
            this.tefeulBusy = true;
            try {
                let books = this.books;
                if (!pickTefeulPage(books)) books = await this.loadList();
                const target = pickTefeulPage(books, randomFraction());
                if (!target) throw new Error('Risale-i Nur kitapları bulunamadı');
                if (button && !reducedMotion()) {
                    button.classList.add('is-spinning');
                    await new Promise(resolve => window.setTimeout(resolve, 650));
                    button.classList.remove('is-spinning');
                }
                if (this.currentView() !== 'home') return;
                await this.openBook(target.slug, { page: target.page });
            } catch (error) {
                console.warn('Tefeül açılamadı:', error);
                this.showToast('Kitaplar alınamadı. İnternet bağlantınızı kontrol edin.');
            } finally {
                this.tefeulBusy = false;
            }
        }

        // İşaretlerim / Toplamalarım paneli; açık başka bir panel varsa önce kapanır.
        async openSaved(kind) {
            if (this.swallowPop) return;
            if (this.openSheet) await this.hideSheet();
            if (this.openSheet || this.swallowPop) return;
            window.RoTaKipBookSaved.open(this, kind);
        }

        // ArticlesManager, adres `?kitap=` taşıyınca çağırır.
        async show(manager, options = {}) {
            if (!this.manager) this.attach(manager);
            const route = readRoute();
            const search = route ? null : readSearchRoute();
            if (search !== null && this.search) return this.showSearch(search, options);
            if (!route) {
                const saved = readSavedRoute();
                window.history.replaceState({}, '', TAB_PATH);
                const shown = await this.manager.render({ view: 'home' }, options);
                if (saved) this.openSaved(saved);
                return shown;
            }
            const sequence = ++this.sequence;
            const opened = await this.showReader(route, sequence, options);
            // Arama sonucundan açıldıysa alttaki arama çubuğu görünür ve eşleşme boyanır (book-search-bar.js).
            if (opened && sequence === this.sequence) this.searchBar?.opened(route.slug);
            if (opened && sequence === this.sequence && this.openedBookSlug !== route.slug) {
                this.openedBookSlug = route.slug;
                manager.logBookOpen(route.slug);
            }
            return opened;
        }

        viewChanged(name) {
            if (name !== 'book-reader') {
                this.sequence++;
                this.openedBookSlug = null;
                this.detachReader();
            }
            if (name !== 'book-search') this.search?.leave();
            if (name !== 'book-reader') this.searchBar?.stop();
            if (name === 'home') this.renderRecent();
            if (name !== 'home' || this.openSheet?.element?.matches('.library-tafsir-sheet, .book-footnote-sheet, .book-appearance-sheet')) {
                this.hideSheet(this.openSheet, { passive: true });
            }
            this.closeSettings();
        }

        suspend() {
            this.sequence++;
            if (readRoute()?.slug !== this.openedBookSlug) this.openedBookSlug = null;
            this.detachReader();
            this.search?.leave();
            this.searchBar?.stop();
            this.hideSheet(this.openSheet, { passive: true });
            this.closeSettings();
        }

        // ---------- Okuma ekranı ----------

        async showReader(route, sequence, options) {
            const reader = this.reader;
            const resuming = this.currentView() === 'book-reader';
            const samePage = route.page && reader.slug === route.slug && reader.currentPage === route.page
                && (!keepsStep(reader.book) || (reader.step || null) === (route.step || null));
            const sameSure = route.sure && reader.slug === route.slug && reader.sure === route.sure
                && reader.currentAyah === (route.ayet || 1);
            this.manager.setView('book-reader', options);
            if (resuming && (samePage || sameSure) && this.readerBody.childElementCount) {
                // Başka sekmeden dönüş: tarayıcı kaydırmayı her zaman geri getirmez, sayfa başta kalınca okunan yer kaybolurdu.
                const returning = !reader.onScroll && reader.scrollTop !== undefined;
                if (returning && reader.width === this.readerBody.clientWidth) window.scrollTo({ top: reader.scrollTop, left: 0, behavior: 'auto' });
                else if (returning) this.restoreReadingLine();
                this.attachReader();
                return true;
            }
            this.detachReader();
            this.offlineHint.reset();
            this.reader = this.emptyReader();
            this.reader.fadeIn = !reducedMotion();
            this.closeSettings();
            this.viewSwitch.hide();
            if (this.translationSelect) this.translationSelect.parentElement.hidden = true;
            if (this.tesbihatControls) this.tesbihatControls.hidden = true;
            this.readerBody.replaceChildren(this.manager.createLoader());
            this.hideReaderStatus();
            // Üst çubuk yarım yazılmaz: kitap adı, sayfa ve başlık metinle birlikte belirir (book-tools.js refresh).
            this.readerTitle.textContent = '';
            this.readerSubtitle.textContent = '';
            try {
                const [book] = await Promise.all([this.loadBook(route.slug), this.media.load(route.slug)]);
                if (sequence !== this.sequence) return false;
                // Yalnız kitap adı verilmişse kaldığı yere (yoksa başa) yönlenilir.
                const target = route.page || route.sure ? route : startRoute(book);
                if (target !== route) window.history.replaceState(window.history.state, '', routeUrl(target));
                Object.assign(this.reader, { slug: route.slug, book, kind: book.kind });
                if (book.unit === 'vakit') this.reader.batchSize = 1;
                this.readerSection.dataset.kind = book.kind;
                this.appearance.apply();
                if (book.kind === 'kuran') {
                    this.setupQuranControls(book);
                    return await this.openKuran(target, sequence);
                }
                this.setupEvradControls(book);
                // Adım: vakitte metin içindeki yer, diğer kitaplarda paragraf (arama sonucu, Toplama parçası).
                const block = target.step ? target.step - 1 : null;
                await this.openPage(target.page || book.firstPage, block, sequence);
                return sequence === this.sequence;
            } catch (error) {
                if (sequence !== this.sequence) return false;
                console.warn('Kitap okunamadı:', error);
                const missing = await bookOffline.isMissing(route.slug);
                if (sequence !== this.sequence) return false;
                if (!this.readerTitle.textContent) this.readerTitle.textContent = this.reader.book?.title || '';
                this.readerBody.replaceChildren();
                if (missing) this.showOfflineBox(route.slug);
                else this.showReaderStatus('Sayfa yüklenemedi. İnternet bağlantınızı kontrol edin.');
                return false;
            }
        }

        offlineBox(slug, onRetry) {
            return bookOffline.createBox({ target: slug, title: this.books.find(book => book.slug === slug)?.title || 'Kitap', onRetry });
        }

        showOfflineBox(slug) {
            this.readerStatus.replaceChildren(this.offlineBox(slug, () => {
                if (readRoute()?.slug === slug) this.show(this.manager, { animate: false });
            }));
            this.readerStatus.hidden = false;
        }

        showReaderStatus(message) {
            this.readerStatus.replaceChildren(el('p', '', message));
            const retry = el('button', 'articles-retry', 'Tekrar dene');
            retry.type = 'button';
            retry.dataset.bookReaderRetry = '';
            this.readerStatus.appendChild(retry);
            this.readerStatus.hidden = false;
        }

        hideReaderStatus() {
            this.readerStatus.hidden = true;
            this.readerStatus.replaceChildren();
        }

        // --- Sayfalar: Risale sayfaları, Kur'an'ın basılı sayfaları, Cevşen bâbları ve Tesbihat vakitleri ---

        // Okunabilir sayfa aralığı: Kur'an'da basılı mushaf sayfaları, diğerlerinde sayfa/bâb/vakit numaraları.
        pageRange(book = this.reader.book) {
            if (book?.kind === 'kuran') return { first: 1, last: book.pageCount || MUSHAF_PAGE_COUNT };
            return { first: book.firstPage, last: book.lastPage };
        }

        // Kur'an'da sayfaların ayetleri surelerden toplanır; diğer kitapların sayfaları doğrudan gelir.
        loadPageBatch(book, from, count) {
            return book.kind === 'kuran' ? this.loadKuranPages(book, from, count) : this.loadSections(book.slug, from, count);
        }

        // `verse` ({ sure, ayet, head }): Kur'an'da kaydırılacak ayet ya da sure başı. `reveal`: istenen yer
        // kısa tesbihatta yoksa uzun tesbihata geçilir (görünüm değiştirilirken kapalıdır).
        async openPage(page, block, sequence = this.sequence, { verse = null, reveal = true } = {}) {
            const book = this.reader.book;
            const range = this.pageRange(book);
            const target = Math.min(Math.max(page, range.first), range.last);
            const data = await this.loadPageBatch(book, target, this.reader.batchSize);
            if (sequence !== this.sequence) return;
            const section = data.sections.find(item => item.index === target);
            if (section && Number.isInteger(block)) {
                if (reveal && this.evrad.length === 'kisa' && evrad.needsLong(book, section, block)) {
                    this.evrad.length = 'uzun';
                    evrad.save(this.evrad);
                    this.syncEvradControls();
                    this.showToast('Bu bölüm uzun tesbihatta; uzun tesbihat açıldı.');
                }
                // Dile göre çizilmeyen satırın yerine yanındaki (Arapçanın okunuşu ya da okunuşun Arapçası) açılır.
                // Evradda gizli mealin yerine üstündeki Arapçası açılır.
                block = evrad.nearestVisible(evrad.visibility(book, section, this.evrad), block, book.kind === 'evrad');
            }
            this.leaving?.();
            this.detachReader();
            Object.assign(this.reader, { pages: new Set(), first: data.from, last: data.to, nextFrom: data.next });
            // Üst ve alt uçlar görünür olunca önceki/sonraki sayfalar yüklenir (düğme yok).
            const top = el('div', 'library-reader-edge');
            top.id = 'libraryReaderTop';
            const pages = el('div', 'library-pages');
            pages.id = 'libraryPages';
            const end = el('div', 'library-reader-end');
            end.id = 'libraryReaderEnd';
            this.readerBody.replaceChildren(top, pages, end);
            data.sections.forEach(item => pages.appendChild(this.renderPage(item)));
            // Kitap açılırken metin yüklenince birden değil, belirerek gelir. Yalnız saydamlık değişir;
            // aşağıdaki kaydırma ölçümleri etkilenmez.
            if (this.reader.fadeIn) {
                this.reader.fadeIn = false;
                [pages, this.readerTitle, this.readerSubtitle].forEach(node => {
                    node.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
                });
            }
            this.updateTopEdge();
            this.updateEnd();
            this.reader.currentPage = target;
            let anchor = null;
            if (verse) {
                anchor = (verse.head && pages.querySelector(`[data-sure-head="${verse.sure}"]`))
                    || kuranPages.verseElement(pages, verse.sure, verse.ayet);
            } else if (block !== null && block !== undefined) {
                anchor = pages.querySelector(`[data-page="${target}"] [data-block="${block}"]`);
            }
            const pageElement = pages.querySelector(`[data-page="${target}"]`);
            // Önceki sayfalar eklendiğinde okuma çizgisi bir önceki sayfaya kaymasın.
            if (anchor || (pageElement && target !== range.first)) this.scrollToElement(anchor || pageElement);
            else window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            if (book.kind === 'kuran') this.syncKuranPosition(verse);
            else this.updateReaderPosition(target, anchor ? block + 1 : null);
            // Gözlemciler kaydırma yerleştikten sonra bağlanır; açılış sayfası yukarı itilmesin.
            window.requestAnimationFrame(() => {
                if (sequence === this.sequence && this.reader.book === book) this.attachReader();
            });
        }

        renderPage(section) {
            const book = this.reader.book;
            const page = el('section', 'library-page');
            page.dataset.page = String(section.index);
            this.reader.pages.add(section.index);
            const marker = el('div', 'library-page-marker');
            marker.appendChild(el('span', '', section.index));
            marker.setAttribute('aria-label', book.kind === 'kuran' ? `Sayfa ${section.index}` : bookSectionLabel(book, section.index));
            page.appendChild(marker);
            const appendArabic = kuranPages.appendArabic;
            if (book.kind === 'kuran') {
                kuranPages.renderParts(page, section.parts || [], {
                    view: this.reader.kuranView || this.kuranView(),
                    translation: this.translationSelect?.value || 'diyanet_vakfi',
                    markVerse: (node, chapter, ayah) => this.markVerse(node, chapter, ayah),
                    appendMixedText
                });
                this.media.render(page, section, book.slug);
                return page;
            }
            if (book.kind === 'tesbihat') {
                evrad.renderTesbihat(page, section, {
                    title: sectionTitleAt(book, section.index), prefs: this.evrad, appendArabic, appendMixedText
                });
            } else if (book.kind === 'cevsen') {
                evrad.renderCevsen(page, section, { view: evrad.cevsenView(this.evrad, book), appendArabic, appendMixedText });
            } else if (book.kind === 'evrad') {
                evrad.renderEvrad(page, section, { book, prefs: this.evrad, appendArabic, appendMixedText });
            } else {
                let previousNode = null;
                (section.blocks || []).forEach((block, index, blocks) => {
                    let node;
                    const layout = book.kind === 'risale' && section.risaleLayout?.[index];
                    if (layout && window.RoTaKipBookRisale) {
                        node = window.RoTaKipBookRisale.render(block, layout, appendMixedText);
                    } else if (block.t === 'h') {
                        // Kabuktaki genel h3 kuralı (base.css, font-size !important) okuma boyutunu ezmesin diye
                        // başlık, başlık rolü taşıyan paragraf olarak çizilir.
                        node = mixedParagraph('library-h', block.text);
                        node.setAttribute('role', 'heading');
                        node.setAttribute('aria-level', '3');
                    } else if (block.t === 'ar') {
                        node = el('p', 'library-ar');
                        appendArabicBlock(node, block.text);
                        node.dir = 'rtl';
                        node.lang = 'ar';
                    } else if (block.t === 'resim') {
                        node = el('figure', 'library-photo');
                        node.appendChild(icon('fa-regular fa-image'));
                        node.appendChild(el('figcaption', '', block.text || 'Fotoğraf'));
                    } else {
                        node = mixedParagraph('library-p', block.text);
                    }
                    node.dataset.block = String(index);
                    page.appendChild(node);
                    if (book.kind === 'risale' && previousNode) {
                        window.RoTaKipBookRisale?.placePageRef(previousNode, node, blocks[index - 1], block);
                    }
                    previousNode = node;
                });
            }
            if (!section.blocks?.length) {
                const message = book.unit === 'bab' ? 'Bu bölümde metin bulunamadı.' : 'Bu sayfa baskıda boştur.';
                page.appendChild(el('p', 'library-page-empty', message));
            }
            this.media.render(page, section, book.slug);
            const prayer = book.kind === 'tesbihat' && window.RoTaKipPrayerLog.PRAYERS[section.index - 1];
            if (prayer) page.appendChild(window.RoTaKipPrayerLog.createMarkButton(prayer.key));
            return page;
        }

        // Üst uç sabit yükseklikte durur ve yalnız sınıf değiştirir: yükleme göstergesi eklenip çıkarılınca
        // okunan sayfa kaymasın (önceki sayfalar eklenince kayma loadPreviousPages'te ayrıca giderilir).
        updateTopEdge() {
            const top = this.page.querySelector('#libraryReaderTop');
            if (!top) return;
            const hasPrevious = this.reader.first > this.pageRange().first;
            top.classList.toggle('has-more', hasPrevious);
            top.classList.toggle('is-loading', hasPrevious && this.reader.loadingPrevious);
        }

        updateEnd(failed = false) {
            const end = this.page.querySelector('#libraryReaderEnd');
            if (!end) return;
            end.replaceChildren();
            if (failed) {
                // Gözlemci uç görünür kaldıkça yeniden tetiklenmez: yükleme okurun isteğiyle tekrarlanır.
                end.classList.remove('is-done');
                const retry = () => {
                    this.updateEnd();
                    this.loadNextPages();
                };
                const box = this.retryBox('Sonraki sayfalar yüklenemedi.', retry);
                end.appendChild(box);
                // İnternet okurken kesildiyse ve kitap telefonda değilse neden durduğu ve çözümü yazılır.
                const { slug } = this.reader;
                bookOffline.isMissing(slug).then(missing => {
                    if (missing && box.isConnected) box.replaceWith(this.offlineBox(slug, retry));
                });
                return;
            }
            if (this.reader.nextFrom !== null && this.reader.nextFrom !== undefined) {
                end.appendChild(this.manager.createLoader());
                end.classList.remove('is-done');
                return;
            }
            end.classList.add('is-done');
            end.append(el('p', 'library-reader-end-text', `${this.reader.book.title} burada bitiyor.`));
            const back = el('button', 'library-button', 'Kitaplığa dön');
            back.type = 'button';
            back.dataset.bookBack = '';
            end.appendChild(back);
            // Evrad ve Risale-i Nur metinleri kaynağı belirtilerek kullanılır.
            const { kind, sources } = this.reader.book;
            const credits = kind === 'risale' ? [RISALE_CREDIT]
                : kind === 'evrad' ? (sources || []).map(source => source.attribution).filter(Boolean) : [];
            if (credits.length) end.append(el('p', 'library-reader-end-text library-reader-credits', credits.join('\n')));
        }

        async loadNextPages() {
            const reader = this.reader;
            if (reader.loadingNext || reader.nextFrom === null || reader.nextFrom === undefined) return;
            reader.loadingNext = true;
            const sequence = this.sequence;
            try {
                const data = await this.loadPageBatch(reader.book, reader.nextFrom, reader.batchSize);
                if (sequence !== this.sequence) return;
                const pages = this.page.querySelector('#libraryPages');
                data.sections.forEach(section => {
                    if (!reader.pages.has(section.index)) {
                        const page = this.renderPage(section);
                        pages.appendChild(page);
                        this.tools.decorate(page);
                        // Okur sona yükleme bitmeden vardıysa yeni metin bir anda belirmesin.
                        if (!reducedMotion()) page.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
                    }
                });
                reader.last = data.to;
                reader.nextFrom = data.next;
                this.updateEnd();
            } catch (error) {
                if (sequence !== this.sequence) return;
                console.warn('Sonraki sayfalar yüklenemedi:', error);
                this.updateEnd(true);
            } finally {
                reader.loadingNext = false;
            }
        }

        // Yukarı kaydırınca önceki sayfalar eklenir; okunan yer kaymasın diye eklenen yükseklik kadar kaydırılır.
        async loadPreviousPages() {
            const reader = this.reader;
            if (reader.loadingPrevious || !reader.book || reader.first <= this.pageRange(reader.book).first) return;
            reader.loadingPrevious = true;
            this.updateTopEdge();
            const sequence = this.sequence;
            const from = Math.max(this.pageRange(reader.book).first, reader.first - reader.batchSize);
            try {
                const data = await this.loadPageBatch(reader.book, from, reader.first - from);
                if (sequence !== this.sequence) return;
                const pages = this.page.querySelector('#libraryPages');
                const anchor = pages.firstElementChild;
                const before = anchor ? anchor.getBoundingClientRect().top : 0;
                const fragment = document.createDocumentFragment();
                data.sections.forEach(section => {
                    if (!reader.pages.has(section.index)) fragment.appendChild(this.renderPage(section));
                });
                const added = [...fragment.children];
                pages.prepend(fragment);
                reader.first = data.from;
                this.updateTopEdge();
                added.forEach(page => this.tools.decorate(page));
                if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
                this.tools.resetScroll();
            } catch (error) {
                console.warn('Önceki sayfalar yüklenemedi:', error);
                if (sequence === this.sequence) this.retryTopEdgeLater(reader);
            } finally {
                reader.loadingPrevious = false;
                if (sequence === this.sequence) this.updateTopEdge();
            }
        }

        // Üst uçta düğme yoktur: uç hâlâ görünürse gözlemci biraz sonra yeniden bağlanır ve yükleme tekrar denenir.
        retryTopEdgeLater(reader) {
            window.setTimeout(() => {
                const top = this.page.querySelector('#libraryReaderTop');
                if (reader !== this.reader || !reader.observer || !top) return;
                reader.observer.unobserve(top);
                reader.observer.observe(top);
            }, 4000);
        }

        // --- Kur'an: görünüm, meal ve tefsir ---

        setupQuranControls(book) {
            const select = this.translationSelect;
            if (!select) return;
            const options = Object.entries(book.translations || {});
            select.parentElement.hidden = !options.length;
            select.replaceChildren(...options.map(([key, name]) => new Option(name, key)));
            if (Object.hasOwn(book.translations || {}, this.settings.translation)) select.value = this.settings.translation;
        }

        setTranslation(key) {
            const { book } = this.reader;
            if (!Object.hasOwn(book?.translations || {}, key)) return;
            this.settings.translation = key;
            writeJson(SETTINGS_KEY, this.settings);
            this.closeSettings();
            const view = this.kuranView();
            this.setKuranView(view === 'arapca' ? 'ikisi' : view);
        }

        markVerse(node, section, ayah) {
            node.dataset.sure = String(section.index);
            node.dataset.ayah = String(ayah.n);
            if (ayah.page) node.dataset.versePage = String(ayah.page);
            node.tabIndex = 0;
            node.setAttribute('role', 'button');
            node.setAttribute('aria-haspopup', 'dialog');
            node.title = `${section.title} Suresi ${ayah.n}. ayetin tefsirini aç`;
        }

        openTafsir(verse) {
            const { book } = this.reader;
            if (book?.kind !== 'kuran' || this.openSheet || this.swallowPop) return;
            this.closeSettings();
            const sure = Number(verse.dataset.sure);
            const first = Number(verse.dataset.ayah);
            const last = Number(verse.dataset.mealTo) || first;
            const chapter = book.toc.find(item => item.index === sure)?.title || sure;
            const range = last > first ? `${first}–${last}. ayetler` : `${first}. ayet`;
            const content = el('div', 'library-tafsir');
            content.style.setProperty('--reader-font-scale', String(this.settings.latin / 20));
            content.style.setProperty('--library-serif-font', this.readerSection.style.getPropertyValue('--library-serif-font'));
            const text = el('div', 'library-tafsir-text');
            // Ortak mealde görünmeyen ayetler de tek tek seçilebilir.
            if (last > first) {
                const select = el('select', 'library-tafsir-select');
                select.setAttribute('aria-label', 'Tefsiri gösterilecek ayet');
                for (let i = first; i <= last; i++) select.add(new Option(`${i}. ayet`, i));
                select.addEventListener('change', () => this.loadTafsir(text, sure, Number(select.value)));
                content.appendChild(select);
            }
            content.appendChild(text);
            this.openLibrarySheet({
                title: `${chapter} Suresi · ${range}`,
                subtitle: book.tafsirName || 'Elmalılı Tefsiri',
                className: 'library-tafsir-sheet',
                content,
                onOpened: () => this.loadTafsir(text, sure, first)
            });
        }

        async loadTafsir(text, sure, ayah) {
            const sheet = this.openSheet;
            if (!sheet?.body?.contains(text)) return;
            const loader = this.manager.createLoader();
            loader.classList.add('is-compact');
            text.replaceChildren(loader);
            text.setAttribute('aria-busy', 'true');
            sheet.body.scrollTop = 0;
            try {
                const { tafsir } = await fetchJson(`/api/books/${this.reader.slug}/tafsir/${sure}/${ayah}`);
                if (sheet !== this.openSheet || !text.contains(loader)) return;
                const { from, to, mealOnly } = tafsir;
                const paragraphs = Array.isArray(tafsir.paragraphs) ? tafsir.paragraphs : [];
                const fragment = document.createDocumentFragment();
                if (!paragraphs.length || mealOnly) {
                    fragment.appendChild(el('p', 'library-tafsir-note', mealOnly
                        ? 'Kaynakta bu ayet için yalnızca meal yer alıyor.'
                        : 'Kaynakta bu ayet için açıklama bulunmuyor.'));
                } else if (from !== to) {
                    fragment.appendChild(el('p', 'library-tafsir-note', `${from}–${to}. ayetlerin ortak tefsiri`));
                }
                for (const paragraph of paragraphs) {
                    const node = el('p');
                    appendMixedText(node, paragraph);
                    fragment.appendChild(node);
                }
                sheet.reveal(() => text.replaceChildren(fragment));
                text.removeAttribute('aria-busy');
            } catch (error) {
                if (sheet !== this.openSheet || !text.contains(loader)) return;
                console.warn('Tefsir açılamadı:', error);
                text.replaceChildren(this.retryBox('Ayet tefsiri yüklenemedi.', () => this.loadTafsir(text, sure, ayah)));
                text.removeAttribute('aria-busy');
            }
        }

        kuranView() {
            const book = this.reader.book;
            const stored = this.kuranViews[book.slug];
            if (Object.hasOwn(KURAN_VIEWS, stored)) return stored;
            return book.defaultView === 'meal' ? 'ikisi' : 'arapca';
        }

        loadKuranSection(book, sure) {
            const cache = this.kuranSectionCache;
            const key = `${book.slug}:${sure}`;
            if (cache.has(key)) return cache.get(key);
            const request = this.loadSections(book.slug, sure, 1).then(data => {
                const section = data.sections[0];
                if (!section) throw new Error('Sure bulunamadı');
                return { section, previous: data.previous, next: data.next };
            }).catch(error => {
                if (cache.get(key) === request) cache.delete(key);
                throw error;
            });
            cache.set(key, request);
            if (cache.size > KURAN_SECTION_CACHE_LIMIT) cache.delete(cache.keys().next().value);
            return request;
        }

        // Kur'an'ı açar: sayfa numarasıyla ya da sure/ayetle (o ayetin sayfasından akış başlar, ayete kaydırılır).
        async openKuran(target, sequence = this.sequence, view = this.kuranView()) {
            const book = this.reader.book;
            this.reader.kuranView = view;
            this.readerSection.dataset.kuranView = view;
            this.viewSwitch.show(KURAN_VIEWS, view);
            if (target.page && !target.sure) {
                await this.openPage(target.page, null, sequence);
                return sequence === this.sequence;
            }
            const sure = Math.min(Math.max(target.sure || 1, 1), book.sectionCount || 114);
            const { section } = await this.loadKuranSection(book, sure);
            if (sequence !== this.sequence) return false;
            const ayah = section.ayat?.find(item => item.n === target.ayet) || section.ayat?.[0];
            const ayet = ayah?.n || 1;
            const page = ayah?.page || section.firstPage || book.toc?.find(entry => entry.index === sure)?.page || 1;
            await this.openPage(page, null, sequence, { verse: { sure, ayet, head: ayet === 1 } });
            return sequence === this.sequence;
        }

        // İstenen basılı sayfalar: her sayfa, o sayfadaki surelerin ayetlerinden oluşur.
        async loadKuranPages(book, from, count) {
            const last = this.pageRange(book).last;
            const to = Math.min(last, from + Math.max(1, count) - 1);
            const numbers = kuranPages.suresFor(book.toc || [], from, to, last);
            const loaded = await Promise.all(numbers.map(sure => this.loadKuranSection(book, sure)));
            const chapters = loaded.map(item => item.section);
            const sections = [];
            for (let page = from; page <= to; page++) sections.push({ index: page, parts: kuranPages.pageParts(chapters, page) });
            return { from, to, previous: from > 1 ? from - 1 : null, next: to < last ? to + 1 : null, sections };
        }

        // Okuma çizgisinin altına uzanan ilk ayet. Ayetler belge sırasında dizili, alt kenarları artan
        // sıradadır: ikili aramayla bulunur (uzun akışta her karede yüzlerce ölçüm yapılmaz).
        verseAtReadingLine() {
            const bar = this.readerSection.querySelector('.articles-reader-bar');
            const line = (bar?.offsetHeight || 0) + 12;
            const selector = this.reader.kuranView === 'arapca' ? '.library-mushaf-verse' : '.library-ayah';
            const verses = this.readerBody.querySelectorAll(selector);
            let low = 0;
            let high = verses.length;
            while (low < high) {
                const middle = Math.floor((low + high) / 2);
                if (verses[middle].getBoundingClientRect().bottom > line) high = middle;
                else low = middle + 1;
            }
            return verses[low] || null;
        }

        // Kur'an'da kaldığı yer ayettir: açılan ayet, yoksa okuma çizgisindeki ilk ayet.
        syncKuranPosition(verse = null) {
            const reader = this.reader;
            reader.kuranScrollY = window.scrollY;
            const node = verse ? kuranPages.verseElement(this.readerBody, verse.sure, verse.ayet) : this.verseAtReadingLine();
            if (!node) return;
            reader.sure = Number(node.dataset.sure);
            reader.currentAyah = verse ? verse.ayet : Number(node.dataset.ayah);
            reader.currentPage = Number(node.dataset.versePage) || reader.currentPage;
            this.saveCurrentPosition();
        }

        // --- Ortak okuyucu davranışları ---

        attachReader() {
            const reader = this.reader;
            if (reader.onScroll || !reader.book) return;
            this.tools.attach();
            let width = this.readerBody.clientWidth;
            reader.onScroll = () => {
                if (reader.frame) return;
                reader.frame = window.requestAnimationFrame(() => {
                    reader.frame = 0;
                    // Metin kayarken satırların ekrandaki yeri geçicidir; konum kayma bitince okunur.
                    if (this.openSheet || reader.sheetPosition || this.slide) return;
                    // Ekran dönünce önceki sayfaların satır sayısı değişse de aynı metinde kal.
                    if (width !== this.readerBody.clientWidth) {
                        width = this.readerBody.clientWidth;
                        this.restoreReadingLine();
                        return;
                    }
                    Object.assign(reader, { scrollTop: window.scrollY, width });
                    this.tools.onScroll();
                    if (reader.kind === 'kuran') {
                        this.updateKuranPosition();
                    } else {
                        this.updatePagePosition();
                        this.trackTesbihat();
                    }
                });
            };
            window.addEventListener('scroll', reader.onScroll, { passive: true });
            window.addEventListener('resize', reader.onScroll, { passive: true });
            document.addEventListener('keydown', this.onKeydown);
            this.trackTesbihat();
            const top = this.page.querySelector('#libraryReaderTop');
            const end = this.page.querySelector('#libraryReaderEnd');
            reader.observer = new IntersectionObserver(entries => {
                entries.forEach(entry => {
                    if (!entry.isIntersecting) return;
                    if (entry.target === end) this.loadNextPages();
                    else if (entry.target === top) this.loadPreviousPages();
                });
            }, { rootMargin: '1000px 0px 1000px 0px' });
            if (top) reader.observer.observe(top);
            if (end) reader.observer.observe(end);
        }

        // Üst kenardaki sayfa ile metin parçasını bul. Fihrist ve işaretler aynı sayfadaki
        // farklı başlıkları ayırt edebilir. Üst çubuk gizlenip açılırken okuma çizgisi sabittir.
        updatePagePosition() {
            const line = this.readerSection.querySelector('.articles-reader-bar').offsetHeight + 12;
            const pages = this.readerBody.querySelector('#libraryPages')?.children;
            if (!pages?.length) return;
            let low = 0;
            let high = pages.length - 1;
            while (low < high) {
                const mid = Math.floor((low + high) / 2);
                if (pages[mid].getBoundingClientRect().bottom <= line) low = mid + 1;
                else high = mid;
            }
            const page = pages[low];
            const items = page.children;
            let first = 0;
            let last = items.length - 1;
            while (first < last) {
                const middle = Math.floor((first + last) / 2);
                if (items[middle].getBoundingClientRect().bottom <= line) first = middle + 1;
                else last = middle;
            }
            const number = Number(page.dataset.page);
            // Dinle / İzle satırının numarası yoktur; önündeki metin parçası sayılır.
            let item = items[first].dataset.bookMediaUnit ? items[first - 1] : items[first];
            // Evradın Arapça görünümünde ayetler tek paragrafta akar; okuma çizgisindeki ayet sayılır.
            if (item?.dataset.evradFlow) {
                item = Array.from(item.children).find(ayah => ayah.getBoundingClientRect().bottom > line) || item.lastElementChild;
            }
            const block = item?.dataset.block;
            const step = block === undefined ? null : Number(block) + 1;
            if (number !== this.reader.currentPage || step !== this.reader.step) this.updateReaderPosition(number, step);
        }

        updateKuranPosition() {
            const reader = this.reader;
            if (this.openSheet || reader.kind !== 'kuran' || reader.kuranScrollY === window.scrollY) return;
            reader.kuranScrollY = window.scrollY;
            const verse = this.verseAtReadingLine();
            if (!verse) return;
            const sure = Number(verse.dataset.sure) || reader.sure;
            const ayet = Number(verse.dataset.ayah);
            if (sure === reader.sure && ayet === reader.currentAyah) return;
            reader.sure = sure;
            reader.currentAyah = ayet;
            reader.currentPage = Number(verse.dataset.versePage) || reader.currentPage;
            this.saveCurrentPosition();
        }

        detachReader() {
            this.stopSlide();
            this.leaving = null;
            this.reader.sheetPosition = null;
            this.tools?.detach();
            this.namazTracker?.stop();
            const reader = this.reader;
            if (reader.onScroll) {
                window.removeEventListener('scroll', reader.onScroll);
                window.removeEventListener('resize', reader.onScroll);
                reader.onScroll = null;
            }
            if (reader.frame) {
                window.cancelAnimationFrame(reader.frame);
                reader.frame = 0;
            }
            reader.observer?.disconnect();
            reader.observer = null;
            if (reader.saveTimer) {
                // Bekleyen kaldığı yer kaydı kaybolmasın.
                window.clearTimeout(reader.saveTimer);
                reader.saveTimer = 0;
                this.writePosition(reader);
            }
            if (!this.openSheet) document.removeEventListener('keydown', this.onKeydown);
        }

        // Tesbihat kitabında vakit başına bir sayfa vardır; vaktin sonuna gelinince 5te5 Namaz'da o vakit işaretlenebilir
        // (shared/prayer-log.js; Tesbihat'taki panelden açılır, başta kapalıdır).
        trackTesbihat() {
            const reader = this.reader;
            if (reader.kind !== 'tesbihat') return;
            const log = window.RoTaKipPrayerLog;
            this.namazTracker ||= log.createTesbihatTracker(() => {
                const page = this.readerBody.querySelector(`[data-page="${this.reader.currentPage}"]`);
                // Sondaki "kıldım" düğmesi ve altındaki yazı, alttaki bilgi satırının üstünde görünür olmalıdır.
                return Boolean(page) && page.getBoundingClientRect().bottom <= window.innerHeight - 40;
            });
            this.namazTracker.update(log.PRAYERS[reader.currentPage - 1]?.key || null);
        }

        // Görünen sayfa veya bâb, üst çubuktaki konumu belirler.
        updateReaderPosition(page, step = null) {
            const reader = this.reader;
            if (!reader.book || !Number.isInteger(page)) return;
            reader.currentPage = page;
            reader.step = step;
            this.saveCurrentPosition();
        }

        // Adres ve kaldığı yer kısa bir gecikmeyle yazılır (kaydırırken her karede değil).
        saveCurrentPosition() {
            const reader = this.reader;
            if (!reader.book) return;
            this.tools.refresh();
            this.offlineHint.seen(reader.book, reader.currentPage);
            window.clearTimeout(reader.saveTimer);
            reader.saveTimer = window.setTimeout(() => {
                reader.saveTimer = 0;
                if (this.reader !== reader || this.currentView() !== 'book-reader') return;
                this.writePosition(reader);
            }, POSITION_SAVE_MS);
        }

        writePosition(reader) {
            const route = reader.kind === 'kuran'
                ? { slug: reader.slug, sure: reader.sure, ayet: reader.currentAyah > 1 ? reader.currentAyah : null }
                : { slug: reader.slug, page: reader.currentPage };
            if (!route.sure && !route.page) return;
            if (keepsStep(reader.book) && reader.step) route.step = reader.step;
            const { slug, ...position } = route;
            savePosition(slug, position);
            const url = routeUrl(route);
            if (this.currentView() !== 'book-reader' || readRoute()?.slug !== slug) return;
            if (`${window.location.pathname}${window.location.search}` !== url) {
                window.history.replaceState(window.history.state, '', url);
            }
        }

        scrollToElement(element) {
            this.stopSlide();
            this.leaving?.();
            const bar = this.readerSection.querySelector('.articles-reader-bar');
            const offset = (bar?.getBoundingClientRect().height || 0) + 12;
            const top = Math.ceil(element.getBoundingClientRect().top + window.scrollY - offset);
            window.scrollTo({ top: Math.max(0, top), left: 0, behavior: 'auto' });
        }

        readingAnchor() {
            const { kind, sure, currentAyah, currentPage, step } = this.reader;
            if (kind === 'kuran' && sure) return kuranPages.verseElement(this.readerBody, sure, currentAyah || 1);
            return this.readerBody.querySelector(`[data-page="${currentPage}"]` + (step ? ` [data-block="${step - 1}"]` : ''));
        }

        restoreReadingLine() {
            const { currentPage, book } = this.reader;
            const anchor = this.readingAnchor();
            if (!anchor || (!window.scrollY && (currentPage === 1 || currentPage === book.firstPage))) return;
            this.scrollToElement(anchor);
            // Görünüm ayarları metni yeniden akıttıysa kapanışta önizlemedeki hizayı koru.
            if (this.reader.sheetPosition) this.reader.sheetPosition.top = anchor.getBoundingClientRect().top;
            this.tools.resetScroll();
        }

        turnPage(direction) {
            const { book, currentPage } = this.reader;
            if (!book || !currentPage) return;
            const page = currentPage + direction;
            let turned = null;
            if (book.kind === 'kuran') {
                if (page >= 1 && page <= MUSHAF_PAGE_COUNT) turned = this.goToMushafPage(page);
            } else if (page >= book.firstPage && page <= book.lastPage) {
                turned = this.goToPage(page, null);
            }
            if (!turned) return;
            const reader = this.reader;
            turned.then(() => {
                if (reader === this.reader && reader.currentPage === page) this.animatePageTurn(direction);
            });
        }

        // Yeni sayfa, çevrilen yönden hafifçe kayarak belirir. Arka plan sabit kalsın diye gövde değil
        // içindekiler oynatılır; dönüşüm animasyon bitince kalkar.
        animatePageTurn(direction) {
            if (reducedMotion()) return;
            const body = this.readerBody;
            const offset = `${direction * 28}px`;
            (this.pageTurnAnimations || []).forEach(animation => animation.cancel());
            const animations = Array.from(body.children).map(node => node.animate?.([
                { transform: `translateX(${offset})`, opacity: 0.25 },
                { transform: 'translateX(0)', opacity: 1 }
            ], { duration: 280, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)' })).filter(Boolean);
            if (!animations.length) return;
            this.pageTurnAnimations = animations;
            body.classList.add('is-page-turning');
            Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
                if (this.pageTurnAnimations === animations) body.classList.remove('is-page-turning');
            });
        }

        // Hedef, okunan yerin ilerisindeyse 1, gerisindeyse -1, aynı yerdeyse 0.
        directionTo({ sure, ayet, page, step }) {
            const { sure: currentSure, currentAyah, currentPage, step: currentStep } = this.reader;
            return Math.sign(sure
                ? (sure - currentSure) || ((ayet || 1) - (currentAyah || 1))
                : (page - currentPage) || ((step || 0) - (currentStep || 0)));
        }

        // Kitap menüsünden (fihrist, kayıtlar, sayfa numarası) seçilen yere `go` ile gidilir. Metin bir ekran boyu
        // kayar: ileri gidildiyse eski sayfa yukarı çıkarken yenisi alttan gelir, geri gidildiyse tersi olur.
        // Hedef bir ekrandan yakınsa aradaki gerçek mesafe kadar kayar.
        async slideTo(target, go) {
            const request = ++this.slideRequest;
            const reader = this.reader;
            const direction = this.directionTo(target);
            const pages = this.readerBody.querySelector('#libraryPages');
            this.stopSlide();
            // Eski sayfanın görüntüsü, metin değişmeden hemen önce alınır (scrollToElement, openPage).
            let old = null;
            let top = window.scrollY;
            const leaving = () => {
                this.leaving = null;
                top = window.scrollY;
                old = this.copyVisiblePages();
            };
            this.leaving = reducedMotion() ? null : leaving;
            await go();
            if (this.leaving === leaving) this.leaving = null;
            // Sayfa yüklenirken başka yere gidildiyse, panel açıldıysa ya da sayfa açılamadıysa kaydırılmaz.
            if (!old || request !== this.slideRequest || reader !== this.reader || this.openSheet) return;
            const screen = window.innerHeight;
            const moved = pages === this.readerBody.querySelector('#libraryPages') ? window.scrollY - top : null;
            const near = moved !== null && Math.abs(moved) < screen;
            const distance = near ? moved : (Math.sign(moved) || direction) * screen;
            if (!distance) return;
            const timing = { duration: 560, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' };
            const animations = Array.from(this.readerBody.children).map(node => node.animate?.([
                { transform: `translateY(${distance}px)` },
                { transform: 'translateY(0)' }
            ], timing));
            if (!near) {
                this.readerSection.appendChild(old);
                animations.push(old.animate?.([
                    { transform: 'translateY(0)' },
                    { transform: `translateY(${-distance}px)` }
                ], { ...timing, fill: 'forwards' }));
            }
            const slide = { old, animations: animations.filter(Boolean) };
            this.slide = slide;
            Promise.allSettled(slide.animations.map(animation => animation.finished)).then(() => {
                if (this.slide !== slide) return;
                this.stopSlide();
                reader.onScroll?.();
            });
        }

        // Ekranda görünen sayfaların kopyası: kayarken okuyucunun üstünde, aynı yerde durur.
        copyVisiblePages() {
            const pages = Array.from(this.readerBody.querySelector('#libraryPages')?.children || []).filter(page => {
                const { top, bottom } = page.getBoundingClientRect();
                return bottom > 0 && top < window.innerHeight;
            });
            if (!pages.length) return null;
            const { left, width } = this.readerBody.getBoundingClientRect();
            const text = el('div', 'library-reader-body');
            Object.assign(text.style, { left: `${left}px`, top: `${pages[0].getBoundingClientRect().top}px`, width: `${width}px` });
            text.append(...pages.map(page => page.cloneNode(true)));
            text.firstElementChild.style.marginTop = '0';
            text.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
            const old = el('div', 'library-old-page');
            old.setAttribute('aria-hidden', 'true');
            old.inert = true;
            old.appendChild(text);
            return old;
        }

        // Satırların yeri ölçülmeden önce kayma bitirilir; ölçüm animasyonun ara konumunu görmesin.
        stopSlide() {
            const slide = this.slide;
            this.slide = null;
            slide?.animations.forEach(animation => animation.cancel());
            slide?.old.remove();
        }

        // Fihristten, işaretten ya da sayfa numarasıyla bir sayfaya git: yüklüyse oraya kaydırılır,
        // değilse okuyucu o sayfadan yeniden açılır. Kur'an'da sayfa basılı mushaf sayfasıdır.
        goToPage(page, block, footnote) {
            const reader = this.reader;
            if (!reader.book) return Promise.resolve();
            const showNote = () => {
                if (!footnote || reader !== this.reader || reader.kind !== 'risale') return;
                const anchor = this.page.querySelector('#libraryPages [data-page="' + page + '"] [data-block="' + block + '"]');
                const button = Array.from(anchor?.querySelectorAll('[data-footnote]') || [])
                    .find(node => node.dataset.footnote === footnote);
                if (button) {
                    this.scrollToElement(button);
                    window.RoTaKipBookRisale.open(this, button, appendMixedText);
                }
            };
            if (reader.pages.has(page)) {
                const wanted = block !== null && block !== undefined;
                const blockTarget = wanted ? this.page.querySelector(`#libraryPages [data-page="${page}"] [data-block="${block}"]`) : null;
                const target = blockTarget || this.page.querySelector(`#libraryPages [data-page="${page}"]`);
                // Tesbihatta ve evradda seçili görünümde çizilmeyen bir satıra gidiliyorsa sayfa o satırla yeniden açılır.
                if (target && !(wanted && !blockTarget && ['tesbihat', 'evrad'].includes(reader.kind))) {
                    this.scrollToElement(target);
                    this.tools.resetScroll();
                    if (reader.kind === 'kuran') this.syncKuranPosition();
                    else this.updateReaderPosition(page, Number.isInteger(block) ? block + 1 : null);
                    showNote();
                    return Promise.resolve();
                }
            }
            const sequence = ++this.sequence;
            return this.openPage(page, block, sequence).then(() => {
                if (sequence === this.sequence) showNote();
            }).catch(error => {
                if (sequence !== this.sequence) return;
                console.warn('Sayfa açılamadı:', error);
                this.showToast('Sayfa yüklenemedi.');
            });
        }

        // Sure ya da ayet: akışta yüklüyse oraya kaydırılır, değilse o ayetin sayfasından açılır.
        // Dönen söz, ayet ekrana geldiğinde tamamlanır (arama çubuğu ardından eşleşmeyi boyar).
        goToSure(sure, ayet) {
            if (this.reader.kind !== 'kuran') return Promise.resolve();
            const head = !ayet || ayet === 1 ? this.readerBody.querySelector(`[data-sure-head="${sure}"]`) : null;
            const verse = kuranPages.verseElement(this.readerBody, sure, ayet || 1);
            if (verse) {
                this.scrollToElement(head || verse);
                this.tools.resetScroll();
                this.syncKuranPosition({ sure, ayet: ayet || 1 });
                return Promise.resolve();
            }
            const sequence = ++this.sequence;
            return this.openKuran({ sure, ayet }, sequence).catch(error => {
                if (sequence !== this.sequence) return;
                console.warn('Sure açılamadı:', error);
                this.showToast('Sure yüklenemedi.');
            });
        }

        goToMushafPage(page) {
            return this.goToPage(page, null);
        }

        // Kabuktaki paylaşım bildirimiyle aynı görünüm (shell/base.css `.share-toast`).
        showToast(message) {
            document.querySelector('.share-toast')?.remove();
            const toast = el('div', 'share-toast share-success', message);
            toast.setAttribute('role', 'status');
            document.body.appendChild(toast);
            window.setTimeout(() => {
                toast.classList.add('share-hide');
                window.setTimeout(() => toast.remove(), 300);
            }, 3000);
        }

        // ---------- Okuma ayarları (Aa) ----------

        // Fihrist'in üstündeki görünüm düğmesi (book-view.js).
        setView(view) {
            const { book } = this.reader;
            this.closeSettings();
            if (book?.kind === 'kuran') {
                this.setKuranView(view);
            } else if (book && evrad.viewsOf(book)) {
                this.evrad.cevsen[book.slug] = view;
                evrad.save(this.evrad);
                this.viewSwitch.set(view);
                this.redrawEvrad();
            }
        }

        // Görünüm değişince akış okunan ayetten yeniden çizilir; tercih ancak açılış başarılıysa saklanır.
        async setKuranView(view) {
            const { book, sure, currentAyah } = this.reader;
            if (book?.kind !== 'kuran' || !Object.hasOwn(KURAN_VIEWS, view)) return;
            const sequence = ++this.sequence;
            try {
                const opened = await this.openKuran({ sure: sure || 1, ayet: currentAyah || 1 }, sequence, view);
                if (!opened || sequence !== this.sequence) return;
                this.kuranViews[book.slug] = view;
                writeJson(KURAN_VIEW_KEY, this.kuranViews);
            } catch (error) {
                if (sequence !== this.sequence) return;
                const current = this.kuranView();
                this.reader.kuranView = current;
                this.readerSection.dataset.kuranView = current;
                this.viewSwitch.set(current);
                console.warn('Kur’an görünümü açılamadı:', error);
                this.showToast('Okuma görünümü yüklenemedi.');
            }
        }

        // Cevşen'in ve evradın görünüm düğmesi ve Tesbihat'ın Kısa/Uzun, Türkçe/Arapça düğmeleri (üst çubuğun alt satırı) yalnız o kitapta görünür.
        setupEvradControls(book) {
            const views = evrad.viewsOf(book);
            if (views) this.viewSwitch.show(views, evrad.cevsenView(this.evrad, book));
            if (this.tesbihatControls) this.tesbihatControls.hidden = book.kind !== 'tesbihat';
            this.syncEvradControls();
        }

        syncEvradControls() {
            this.tesbihatControls?.querySelectorAll('[data-evrad-length], [data-evrad-language]').forEach(button => {
                const { evradLength, evradLanguage } = button.dataset;
                const active = evradLength ? evradLength === this.evrad.length : evradLanguage === this.evrad.language;
                button.setAttribute('aria-pressed', String(active));
            });
        }

        // Tesbihat'ın uzunluğu ya da dili değişir.
        setEvrad(change) {
            if (Object.entries(change).every(([key, value]) => this.evrad[key] === value)) return;
            Object.assign(this.evrad, change);
            evrad.save(this.evrad);
            this.syncEvradControls();
            if (this.reader.book?.kind !== 'tesbihat') return;
            const language = this.evrad.language === 'ar' ? 'Arapça' : 'Türkçe';
            this.showToast(`${language} ${this.evrad.length === 'kisa' ? 'kısa' : 'uzun'} tesbihat`);
            this.redrawEvrad();
        }

        // Görünüm değişince açık sayfa okunan satırdan yeniden çizilir.
        redrawEvrad() {
            const { book, currentPage, step } = this.reader;
            const sequence = ++this.sequence;
            this.openPage(currentPage || book.firstPage, step ? step - 1 : null, sequence, { reveal: false }).catch(error => {
                if (sequence !== this.sequence) return;
                console.warn('Okuma görünümü açılamadı:', error);
                this.showToast('Okuma görünümü yüklenemedi.');
            });
        }

        toggleSettings(open) {
            const menu = this.settingsMenu;
            const button = this.page.querySelector('[data-book-settings]');
            if (!menu) return;
            const next = open ?? menu.hidden;
            menu.hidden = !next;
            button?.setAttribute('aria-expanded', String(next));
        }

        closeSettings() {
            if (this.settingsMenu && !this.settingsMenu.hidden) this.toggleSettings(false);
        }

        handleKeydown(event) {
            if (!event.defaultPrevented && (event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.book-word, .book-passage')) {
                event.preventDefault();
                event.target.click();
                return;
            }
            if (!event.defaultPrevented && (event.key === 'Enter' || event.key === ' ') &&
                event.target.matches?.('[data-sure][data-ayah][role="button"]')) {
                event.preventDefault();
                this.openTafsir(event.target);
                return;
            }
            // Arama kutusundaki Escape önce metni temizler (articles.js); panel o zaman kapanmaz.
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (this.openSheet) {
                this.hideSheet();
                event.preventDefault();
            } else if (this.settingsMenu && !this.settingsMenu.hidden) {
                this.toggleSettings(false);
                event.preventDefault();
            } else if (this.tools.escape()) {
                event.preventDefault();
            }
        }

        // ---------- Olaylar ----------

        handleClick(event) {
            const target = event.target;
            if (target.closest('[data-open-book-shortcuts]')) {
                shortcutPicker.open(this);
                return;
            }
            if (target.closest('[data-open-library-downloads]')) {
                this.openDownloads();
                return;
            }
            if (target.closest('[data-hide-downloads-button]')) {
                this.saveDownloadsButtonState({ hide: !this.downloadsButtonState.hide });
                this.syncDownloadStatus();
                return;
            }
            const transfer = target.closest('[data-collection-transfer]');
            if (transfer) {
                this.transferCollection(transfer.parentElement.dataset.libraryDownload, transfer.dataset.collectionTransfer);
                return;
            }
            const collection = target.closest('[data-library-collection]');
            if (collection) {
                this.openCollection(collection.dataset.libraryCollection);
                return;
            }
            const more = target.closest('[data-book-menu]');
            if (more) {
                bookMenu.open(this, more.dataset.bookMenu);
                return;
            }
            const open = target.closest('[data-book-open]');
            if (open) {
                this.openBook(open.dataset.bookOpen);
                return;
            }
            const tefeul = target.closest('[data-library-tefeul]');
            if (tefeul) {
                this.openTefeul(tefeul);
                return;
            }
            if (target.closest('[data-library-search-open]')) {
                this.openSearch();
                return;
            }
            const scroller = target.closest('[data-recent-scroll]');
            if (scroller) {
                this.scrollRecent(Number(scroller.dataset.recentScroll) || 1);
                return;
            }
            const recentArticle = target.closest('[data-article-recent]');
            if (recentArticle) {
                this.manager.openRecentArticle(recentArticle.dataset.articleRecent);
                return;
            }
            const evradOption = target.closest('.library-tesbihat-control [data-evrad-length], .library-tesbihat-control [data-evrad-language]');
            if (evradOption) {
                this.toggleSettings(false);
                const { evradLength, evradLanguage } = evradOption.dataset;
                this.setEvrad(evradLength ? { length: evradLength } : { language: evradLanguage });
                return;
            }
            if (target.closest('.book-appearance, #libraryReaderSettings') && this.appearance.handleClick(target)) return;
            if (!target.closest('[data-view="book-reader"]')) return;
            if (this.media.handleClick(target)) return;
            if (this.tools.handleClick(event)) return;

            const footnote = target.closest('button[data-footnote]');
            if (footnote) {
                window.RoTaKipBookRisale.open(this, footnote, appendMixedText);
                return;
            }

            const verse = target.closest('[data-sure][data-ayah][role="button"]');
            if (verse) {
                if (window.getSelection()?.isCollapsed !== false) this.openTafsir(verse);
                return;
            }

            if (target.closest('[data-book-reader-retry]')) {
                this.show(this.manager, { animate: false });
                return;
            }
            if (target.closest('[data-book-settings]')) {
                this.toggleSettings();
                return;
            }
            if (this.settingsMenu && !this.settingsMenu.hidden && !target.closest('#libraryReaderSettings')) {
                this.toggleSettings(false);
            }
        }
    }

    window.RoTaKipLibraryBooks = new LibraryBooks();
    window.RoTaKipLibraryBooks.pickTefeulPage = pickTefeulPage;
})();

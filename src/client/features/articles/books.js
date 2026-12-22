// ==================== Kitaplık › Kitaplar ====================
// Kitaplık ana sayfası koleksiyon kartlarından oluşur (Kur'an-ı Kerim, Risale-i Nur, Makaleler). Karta dokununca
// alttan bir panel açılır: kitapların kapakları ya da (Makaleler'de) makale araması ve kategoriler.
// Kitaba dokununca doğrudan okuma ekranı açılır: kaldığı yerden, yoksa ilk sayfadan/sureden.
//   `?kitap=<slug>&sayfa=<n>`            Risale sayfaları ve Cevşen bâbları dikey akışta okunur.
//   `?kitap=tesbihat&sayfa=<n>&adim=<m>` Vakit ve metin içindeki kaldığı adım.
//   `?kitap=<slug>&sure=<n>[&ayet=<n>]`  Kur'an: mushaf sayfası ya da sure görünümü.
//   `?kitap=<slug>`                      kaldığı yere (yoksa başa) yönlenir.
// Kaldığı yer `rotakip:books:positions` (sayfa ve varsa adım ya da sure ve ayet) anahtarında tutulur ve girişli
// hesapta shared/account-sync.js ile hesaba eşitlenir. Fihrist, okuma araçları ve kişisel kayıtlar
// book-tools.js üzerinden bağlanır. Çevrimdışı indirmeler ana sayfadaki İndirmeler panelindedir.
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
    const POSITIONS_MAX = 60;
    const appearance = window.RoTaKipBookAppearance;
    const KURAN_VIEWS = Object.freeze({ arapca: 'Mushaf', ikisi: 'Arapça + Meal', meal: 'Meal' });
    const MUSHAF_PAGE_COUNT = 604;
    const KURAN_SECTION_CACHE_LIMIT = 12;
    // Vakitler tek tek, diğer sayfalar bu büyüklükte gruplar halinde yüklenir.
    const PAGE_BATCH = 3;
    const POSITION_SAVE_MS = 400;
    const RECENT_MAX = 10;
    const SAVED_ARTICLES = 'Kaydedilenler';
    // Paragraf içindeki Arapça ifadeler: Arapça harfle başlayıp biten, arada boşluk/işaret olabilen koşu.
    const ARABIC_RUN = /[\p{Script_Extensions=Arabic}](?:[\p{Script_Extensions=Arabic}\p{M}\s]*[\p{Script_Extensions=Arabic}\p{M}])?/gu;
    // Ana sayfadaki koleksiyon kartları. `watermark`: kartın arkasındaki soluk, harekeli Arapça hat; tek satır,
    // "N kitap" düğmesinin sağından başlayıp kapakların arkasına uzanır.
    const COLLECTIONS = Object.freeze([
        {
            key: 'kuran',
            title: "Kur'an-ı Kerim",
            icon: 'fa-solid fa-book-quran',
            quote: '“Kur\'an\'ı hiç düşünmüyorlar mı?”',
            source: 'Nisâ, 82',
            watermark: 'الْقُرْآنُ الْكَرِيمُ',
            // Liste hiç alınmamışken (ilk ziyaret) gösterilen sayı ve kapaklar.
            fallback: [
                { title: "Kur'an-ı Kerim", kind: 'kuran' },
                { title: "Mealli Kur'an-ı Kerim", kind: 'kuran', contentOf: 'kuran-i-kerim' },
                { title: 'Cevşen-i Kebîr', kind: 'cevsen' },
                { title: 'Tesbihat', kind: 'tesbihat' }
            ],
            match: book => ['kuran', 'cevsen', 'tesbihat'].includes(book.kind)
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

    function icon(name) {
        const node = el('i', name);
        node.setAttribute('aria-hidden', 'true');
        return node;
    }

    function positiveInt(value) {
        const number = Number(value);
        return Number.isInteger(number) && number > 0 ? number : null;
    }

    function arabicDigits(number) {
        return String(number).replace(/\d/g, digit => String.fromCharCode(0x0660 + Number(digit)));
    }

    function openingAyah(section, ayah) {
        if (section.besmele !== 'ayet-basi' || ayah?.n !== 1 || typeof ayah.ar !== 'string') return null;
        const words = ayah.ar.split(' ');
        return { besmele: words.slice(0, 4).join(' '), text: words.slice(4).join(' ') };
    }

    async function fetchJson(url) {
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`${url} → ${response.status}`);
        const data = await response.json();
        if (!data?.success) throw new Error(data?.message || 'Beklenmeyen yanıt');
        return data;
    }

    // Paragraf metnini, içindeki Arapça ifadeleri sağdan sola yazılan ayrı parçalar olarak ekler.
    function appendMixedText(parent, text) {
        const value = String(text || '');
        let cursor = 0;
        for (const match of value.matchAll(ARABIC_RUN)) {
            if (match.index > cursor) parent.appendChild(document.createTextNode(value.slice(cursor, match.index)));
            const span = el('span', 'library-inline-ar', match[0]);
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
        return { slug: book.slug, page, step: book.unit === 'vakit' ? positiveInt(saved.step) : null };
    }

    // Kapak başlığı: tamlama ekindeki kısa çizgiden (Risale-i, Kur'an-ı, Asâ-yı) satır kırılmaz (araya
    // kelime birleştirici konur); "İşaratü'l-İ'caz" gibi uzun parçalar çizgiden sonra alt satıra geçebilir.
    const WORD_JOINER = String.fromCharCode(0x2060);
    function coverTitle(title) {
        const text = String(title || '').replace(/-(?=\p{L}{1,2}(?:\s|$))/gu, `-${WORD_JOINER}`);
        const parts = text.split(/\s+/).flatMap(word => word.split(new RegExp(`(?<=-)(?!${WORD_JOINER})`, 'u')))
            .map(part => part.replaceAll(WORD_JOINER, ''));
        const longest = Math.max(1, ...parts.map(part => part.length));
        return { text, longest, widest: Math.max(1, ...parts.map(capsWidth)) };
    }

    // Kapak yazı tipinde (Playfair, küçük büyük harf) bir parçanın yaklaşık eni, em cinsinden.
    function capsWidth(part) {
        let width = 0;
        for (const char of part) {
            const upper = char.toLocaleUpperCase('tr');
            let glyph = 0.64;
            if (/[MWĞ]/u.test(upper)) glyph = 0.95;
            else if (/[IİJ'’.,-]/u.test(upper)) glyph = 0.36;
            width += glyph * (/\p{Ll}/u.test(char) ? 0.8 : 1) + 0.02;
        }
        return width;
    }

    // Küçük büyük harf (small caps) elle kurulur: yazı tipinin kendi küçük büyük harfleri Türkçe i'yi
    // noktasız I yapar. Küçük harf koşuları Türkçe büyütülüp biraz küçük puntoyla yazılır.
    function smallCaps(target, text) {
        String(text).split(/(\p{Ll}+)/u).forEach((part, index) => {
            if (!part) return;
            if (index % 2) target.appendChild(el('span', 'library-cover-sc', part.toLocaleUpperCase('tr')));
            else target.appendChild(document.createTextNode(part));
        });
        return target;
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
            return saved.ayet ? `Kaldığın yer: ${saved.sure}. sure, ${saved.ayet}. ayet` : `Kaldığın yer: ${saved.sure}. sure`;
        }
        if (!positiveInt(saved.page)) return '';
        const location = book.unit === 'sayfa' ? `s. ${saved.page}` : bookSectionLabel(book, saved.page);
        return `Kaldığın yer: ${location}`;
    }

    class LibraryBooks {
        constructor() {
            this.manager = null;
            this.page = null;
            this.listPromise = null;
            this.books = this.readCachedList();
            this.bookCache = new Map();
            this.kuranSectionCache = new Map();
            this.downloads = { books: {}, articles: null };
            this.collectionTransfer = null;
            this.reader = this.emptyReader();
            this.settings = this.loadSettings();
            this.kuranViews = readJson(KURAN_VIEW_KEY, {});
            this.sequence = 0;
            this.openedBookSlug = null;
            this.openSheet = null;
            this.onKeydown = event => this.handleKeydown(event);
            // Paneller tarayıcı geçmişine bir kayıt ekler: geri tuşu sayfadan çıkmaz, yalnız açık paneli kapatır.
            this.sheetEntry = false;
            this.swallowPop = false;
            this.popWaiter = null;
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
                mushafPage: null,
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
            this.recentArrows = this.page.querySelector('.library-recent-arrows');
            this.recentPrev = this.page.querySelector('.library-recent-arrow.is-prev');
            this.recentNext = this.page.querySelector('.library-recent-arrow.is-next');
            this.articlesPanel = this.page.querySelector('[data-library-articles]');
            this.readerSection = this.page.querySelector('.articles-view[data-view="book-reader"]');
            this.readerBody = this.page.querySelector('#libraryReaderBody');
            this.readerTitle = this.page.querySelector('#libraryReaderTitle');
            this.readerSubtitle = this.page.querySelector('#libraryReaderSubtitle');
            this.readerStatus = this.page.querySelector('#libraryReaderStatus');
            this.kuranViewSelect = this.page.querySelector('[data-book-kuran-view]');
            this.translationSelect = this.page.querySelector('[data-book-translation]');
            this.settingsMenu = this.page.querySelector('#libraryReaderSettings');
            this.tools = window.RoTaKipBookTools.create(this, MUSHAF_PAGE_COUNT);
            this.search = window.RoTaKipLibrarySearch?.create(this) || null;
            this.appearance = appearance.create(this, () => writeJson(SETTINGS_KEY, this.settings));
            this.appearance.apply();

            this.page.addEventListener('click', event => this.handleClick(event));
            this.kuranViewSelect.addEventListener('change', () => this.setKuranView(this.kuranViewSelect.value));
            this.translationSelect?.addEventListener('change', () => this.setTranslation(this.translationSelect.value));
            this.articlesPanel?.addEventListener('click', event => manager.handlePageClick(event));

            if (window.RoTaKipBookDownloads?.isSupported()) {
                this.page.querySelector('[data-open-library-downloads]')?.removeAttribute('hidden');
                navigator.serviceWorker.addEventListener('controllerchange', () => this.refreshDownloads());
            }
            // Kaldığı yer başka cihazdan/sekmeden gelirse son okunanlar tazelenir.
            window.addEventListener('storage', event => {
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

        async refreshDownloads() {
            const api = window.RoTaKipBookDownloads;
            if (!api?.isSupported()) return;
            const previous = this.downloads;
            try {
                const downloads = await api.list();
                if (this.downloads === previous) {
                    this.downloads = downloads;
                    this.syncDownloadStatus();
                }
            } catch (error) {
                console.warn('İndirilen kitaplar okunamadı:', error);
            }
        }

        // ---------- Ana sayfa: koleksiyon kartları ----------

        articleCategories() {
            return [...(this.manager?.cards?.keys() || [])].filter(category => category !== SAVED_ARTICLES);
        }

        // Kapak: görsel yok; serif, küçük büyük harfli (small-caps) yazılı cilt kapağı. Yüz 200×320'lik sabit
        // bir alanda çizilip CSS'te --cover-scale ile küçültülür: Android WebView'in en küçük yazı sınırı
        // (8px) küçük kapaktaki yazıları büyütüp taşırmasın, her boyutta aynı görünsün.
        createCover(book, size = 'tile') {
            const cover = el('span', `library-cover is-${size}`);
            cover.setAttribute('aria-hidden', 'true');
            cover.lang = 'tr';
            cover.dataset.kind = book.kind || 'kitap';
            const face = el('span', 'library-cover-face');
            const top = el('span', 'library-cover-group');
            const kicker = { risale: "Risale-i Nur Külliyatı'ndan", makale: 'Ateizm Fikrine Cevaplar', tesbihat: 'Beş Vakit' }[book.kind]
                || (book.kind === 'kuran' ? (book.contentOf ? 'Türkçe Meal' : 'Mushaf-ı Şerif') : '');
            if (kicker) top.appendChild(smallCaps(el('span', 'library-cover-kicker'), kicker));
            top.appendChild(el('span', 'library-cover-ornament'));
            const bottom = el('span', 'library-cover-group');
            bottom.appendChild(el('span', 'library-cover-ornament'));
            if (book.author) bottom.appendChild(smallCaps(el('span', 'library-cover-author'), book.author));
            const { text, widest } = coverTitle(book.title);
            face.append(top, smallCaps(el('span', 'library-cover-title'), text), bottom);
            // Başlık, en uzun parçası kapağın enine sığacak kadar büyük yazılır (kelime ortadan bölünmez).
            // Çok kelimeli başlıklar alt alta dizildiğinden yükseklik de sınırlar (üst/alt yazılar sığmayı daraltır).
            const words = String(book.title).split(/\s+/).filter(Boolean).length;
            cover.style.setProperty('--cover-title-size', `${Math.min(56, Math.floor(172 / widest), Math.floor(126 / (Math.max(1, words) * 1.06)))}px`);
            cover.appendChild(face);
            return cover;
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
                    el('span', 'library-recent-title', 'Henüz okunan yok'),
                    el('span', 'library-recent-time', 'Bir kitap ya da makale açtığında kaldığın yer burada durur.')
                );
                empty.append(mark, text);
                item.appendChild(empty);
                this.recentList.replaceChildren(item);
                window.requestAnimationFrame(() => this.updateRecentArrows());
                return;
            }
            this.recentList.replaceChildren(...recent.map(({ book, article, at }) => {
                const item = el('li');
                const card = el('button', 'library-recent-card');
                card.type = 'button';
                const text = el('span', 'library-recent-text');
                const when = timeAgo(at);
                if (book) {
                    card.dataset.bookOpen = book.slug;
                    card.style.setProperty('--title-word', String(coverTitle(book.title).longest));
                    text.append(el('span', 'library-recent-title', book.title), el('span', 'library-recent-time', when));
                    card.append(this.createCover(book, 'recent'), text);
                    card.setAttribute('aria-label', [book.title, positionLabel(book), when].filter(Boolean).join('. '));
                } else {
                    // Makale: kapakta kategori, yanında makalenin adı; yarım kaldıysa altında ilerleme çizgisi.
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
                    card.append(this.createCover({ title: article.category || 'Makale', kind: 'makale' }, 'recent'), text);
                    card.setAttribute('aria-label', [article.title, percent > 0 && percent < 97 ? `%${percent} okundu` : '', when].filter(Boolean).join('. '));
                }
                item.appendChild(card);
                return item;
            }));
            window.requestAnimationFrame(() => this.updateRecentArrows());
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
            const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            list.scrollBy({ left: direction * Math.max(220, list.clientWidth * 0.8), behavior: calm ? 'auto' : 'smooth' });
        }

        renderCollections() {
            this.renderRecent();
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
                items.slice(0, 3).reverse().forEach(item => stack.appendChild(this.createCover(item, 'mini')));
                stack.style.setProperty('--stack-count', String(Math.min(3, items.length)));

                card.append(watermark, text, stack);
                this.collections.appendChild(card);
            }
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

        trackSheet(sheet) {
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
        async hideSheet(sheet = this.openSheet, { passive = false, keepEntry = false } = {}) {
            if (!sheet || this.openSheet !== sheet) return;
            const reader = this.reader;
            const position = reader.sheetPosition;
            this.openSheet = null;
            sheet.close();
            this.tools?.sheetClosed(sheet);
            if (keepEntry) return;
            if (passive) this.sheetEntry = false;
            else await this.popSheetEntry();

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

        popSheetEntry() {
            if (!this.sheetEntry) return Promise.resolve();
            this.sheetEntry = false;
            return new Promise(resolve => {
                // Android WebView'da history.back() bazen popstate üretmez: kısa bir süre sonra devam edilir.
                const timer = window.setTimeout(() => this.finishPop(), 300);
                this.swallowPop = true;
                this.popWaiter = () => {
                    window.clearTimeout(timer);
                    resolve();
                };
                window.history.back();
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
            else this.hideSheet(this.openSheet, { passive: true });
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

        openLibrarySheet(options) {
            const sheet = window.RoTaKipBottomSheet.open({
                ...options,
                onClose: () => this.hideSheet(sheet)
            });
            this.trackSheet(sheet);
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
                sheet.body.replaceChildren(books.length
                    ? this.createTileGrid(books)
                    : el('p', 'articles-status', 'Bu koleksiyonda henüz kitap yok.'));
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
            grid.append(...books.map(book => this.createTile(book)));
            return grid;
        }

        // Makaleler panelindeki kategori düğmeleri kitap kutucukları gibi görünür: başa bir kapak eklenir
        // (düğmenin kendisi ve tıklaması ArticlesManager'ındır).
        decorateCategoryCards() {
            this.articlesPanel?.querySelectorAll('.articles-category-card:not([data-library-tile])').forEach(card => {
                const title = card.dataset.category || 'Kaydedilenler';
                card.dataset.libraryTile = '';
                card.style.setProperty('--title-word', String(coverTitle(title).longest));
                card.prepend(this.createCover({ title, kind: 'makale' }, 'tile'));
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
            const { text: titleText, longest } = coverTitle(book.title);
            const title = el('span', 'library-tile-title', titleText);
            title.lang = 'tr';
            tile.style.setProperty('--title-word', String(longest));
            text.append(title);
            const label = positionLabel(book);
            const cover = this.createCover(book, 'tile');
            tile.append(cover, text);
            tile.setAttribute('aria-label', `${book.title}. ${label || bookMetaLine(book)}${this.downloads.books[book.slug] ? '. İndirildi' : ''}`);
            item.appendChild(tile);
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

        syncDownloadStatus() {
            document.querySelectorAll('.library-tile[data-book-slug]').forEach(tile => {
                const downloaded = Boolean(this.downloads.books[tile.dataset.bookSlug]);
                const label = tile.getAttribute('aria-label').replace(/\. İndirildi$/, '');
                tile.setAttribute('aria-label', downloaded ? `${label}. İndirildi` : label);
            });
            this.renderCollectionDownloads();
        }

        collectionDownloadStatus(collection) {
            if (collection.articles) {
                const downloaded = Boolean(this.downloads.articles);
                return { complete: downloaded, removable: downloaded };
            }
            const books = this.books.filter(collection.match);
            const slugs = new Set(books.map(book => book.slug));
            return {
                complete: books.length > 0 && books.every(book => this.downloads.books[book.slug]),
                removable: Object.entries(this.downloads.books).some(([slug, entry]) => slugs.has(slug) || collection.match(entry))
            };
        }

        openDownloads() {
            if (this.openSheet || this.swallowPop || !window.RoTaKipBookDownloads?.isSupported()) return;
            const list = el('ul', 'library-downloads-list');
            for (const collection of COLLECTIONS) {
                const item = el('li', 'library-downloads-item');
                const title = el('h3', 'library-downloads-title', collection.title);
                const actions = el('div', 'library-download');
                actions.dataset.libraryDownload = collection.key;
                item.append(title, actions);
                list.appendChild(item);
            }
            this.renderCollectionDownloads(list);
            this.openLibrarySheet({ title: 'İndirmeler', className: 'library-downloads-sheet', content: list });
        }

        renderCollectionDownloads(container = this.openSheet?.body) {
            container?.querySelectorAll('[data-library-download]').forEach(holder => {
                const collection = COLLECTIONS.find(item => item.key === holder.dataset.libraryDownload);
                const transfer = this.collectionTransfer;
                holder.replaceChildren();
                if (transfer?.key === collection.key) {
                    const status = el('span', 'library-download-progress', transfer.label);
                    status.setAttribute('role', 'status');
                    holder.appendChild(status);
                    return;
                }
                const { complete, removable } = this.collectionDownloadStatus(collection);
                if (complete) {
                    const done = el('span', 'library-download-done');
                    done.append(icon('fa-solid fa-circle-check'), el('span', '', 'Çevrimdışı okumaya hazır'));
                    holder.appendChild(done);
                } else {
                    const download = el('button', 'library-button');
                    download.type = 'button';
                    download.disabled = Boolean(transfer);
                    download.dataset.collectionTransfer = 'download';
                    download.setAttribute('aria-label', `${collection.title} koleksiyonunun tamamını indir`);
                    download.append(icon('fa-solid fa-download'), el('span', '', 'Tümünü indir'));
                    holder.appendChild(download);
                }
                if (removable) {
                    const remove = el('button', 'library-icon-button');
                    remove.type = 'button';
                    remove.disabled = Boolean(transfer);
                    remove.dataset.collectionTransfer = 'remove';
                    remove.setAttribute('aria-label', `${collection.title} indirmelerini cihazdan kaldır`);
                    remove.title = 'Cihazdan kaldır';
                    remove.appendChild(icon('fa-regular fa-trash-can'));
                    holder.appendChild(remove);
                }
            });
        }

        async transferCollection(key, action) {
            const api = window.RoTaKipBookDownloads;
            if (!api?.isSupported() || this.collectionTransfer) return;
            const removing = action === 'remove';
            const transfer = { key, label: removing ? 'Kaldırılıyor…' : 'İndiriliyor…' };
            this.collectionTransfer = transfer;
            this.renderCollectionDownloads();
            try {
                this.downloads = removing ? await api.remove(key) : await api.download(key, {
                    onProgress: (loaded, total) => {
                        if (!total) return;
                        const label = `İndiriliyor %${Math.min(99, Math.floor((loaded / total) * 100))}`;
                        if (label === transfer.label) return;
                        transfer.label = label;
                        const status = this.openSheet?.body?.querySelector(`[data-library-download="${key}"] .library-download-progress`);
                        if (status) status.textContent = label;
                    }
                });
                if (removing) this.showToast('Koleksiyon cihazdan kaldırıldı.');
            } catch (error) {
                console.warn('Koleksiyon işlemi tamamlanamadı:', error);
                this.showToast(removing ? 'Koleksiyon kaldırılamadı.' : 'Koleksiyon indirilemedi. Tekrar deneyin.');
                await this.refreshDownloads();
            } finally {
                this.collectionTransfer = null;
                this.syncDownloadStatus();
            }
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
            // Panelin geçmiş kaydı silindikten sonra gezinilir: geçmişte fazladan kayıt kalmaz.
            await this.hideSheet();
            const target = position?.sure ? { slug, sure: position.sure, ayet: position.ayet }
                : position?.page ? { slug, page: position.page, step: positiveInt(position.step) } : null;
            this.navigate(target || startRoute(book), { replace });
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
            this.search.show(query, { focus: options.focus });
            const top = this.manager.scrollMemory.get('book-search');
            if (!options.focus && top) window.scrollTo({ top, left: 0, behavior: 'auto' });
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
                if (button && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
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
            this.hideSheet(this.openSheet, { passive: true });
            this.closeSettings();
        }

        // ---------- Okuma ekranı ----------

        async showReader(route, sequence, options) {
            const reader = this.reader;
            const resuming = this.currentView() === 'book-reader';
            const samePage = route.page && reader.slug === route.slug && reader.currentPage === route.page
                && (reader.book?.unit !== 'vakit' || (reader.step || null) === (route.step || null));
            const sameSure = route.sure && reader.slug === route.slug && reader.sure === route.sure
                && reader.currentAyah === (route.ayet || 1);
            this.manager.setView('book-reader', options);
            if (resuming && (samePage || sameSure) && this.readerBody.childElementCount) {
                this.attachReader();
                return true;
            }
            this.detachReader();
            this.reader = this.emptyReader();
            this.closeSettings();
            this.kuranViewSelect.parentElement.hidden = true;
            if (this.translationSelect) this.translationSelect.parentElement.hidden = true;
            this.readerBody.replaceChildren(this.manager.createLoader());
            this.hideReaderStatus();
            this.readerTitle.textContent = '';
            this.readerSubtitle.textContent = '';
            try {
                const book = await this.loadBook(route.slug);
                if (sequence !== this.sequence) return false;
                // Yalnız kitap adı verilmişse kaldığı yere (yoksa başa) yönlenilir.
                const target = route.page || route.sure ? route : startRoute(book);
                if (target !== route) window.history.replaceState(window.history.state, '', routeUrl(target));
                Object.assign(this.reader, { slug: route.slug, book, kind: book.kind });
                if (book.unit === 'vakit') this.reader.batchSize = 1;
                this.readerTitle.textContent = book.title;
                this.readerSection.dataset.kind = book.kind;
                this.appearance.apply();
                if (book.kind === 'kuran') {
                    this.setupQuranControls(book);
                    if (target.page) return await this.openMushafPage(Math.min(target.page, MUSHAF_PAGE_COUNT), null, sequence, this.kuranView());
                    return await this.openSure(target.sure || 1, target.ayet, sequence);
                }
                // Adım: vakitte metin içindeki yer, diğer kitaplarda paragraf (arama sonucu, Toplama parçası).
                const block = target.step ? target.step - 1 : null;
                await this.openPage(target.page || book.firstPage, block, sequence);
                return true;
            } catch (error) {
                if (sequence !== this.sequence) return false;
                console.warn('Kitap okunamadı:', error);
                this.readerBody.replaceChildren();
                this.showReaderStatus('Sayfa yüklenemedi. İnternet bağlantınızı kontrol edin.');
                return false;
            }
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

        // --- Sayfalar, Cevşen bâbları ve Tesbihat vakitleri ---

        async openPage(page, block, sequence = this.sequence) {
            const book = this.reader.book;
            const target = Math.min(Math.max(page, book.firstPage), book.lastPage);
            const data = await this.loadSections(book.slug, target, this.reader.batchSize);
            if (sequence !== this.sequence) return;
            this.detachReader();
            Object.assign(this.reader, { pages: new Set(), first: data.from, last: data.to, sure: null, nextFrom: data.next });
            // Üst ve alt uçlar görünür olunca önceki/sonraki sayfalar yüklenir (düğme yok).
            const top = el('div', 'library-reader-edge');
            top.id = 'libraryReaderTop';
            const pages = el('div', 'library-pages');
            pages.id = 'libraryPages';
            const end = el('div', 'library-reader-end');
            end.id = 'libraryReaderEnd';
            this.readerBody.replaceChildren(top, pages, end);
            data.sections.forEach(section => pages.appendChild(this.renderPage(section)));
            this.updateTopEdge();
            this.updateEnd();
            this.reader.currentPage = target;
            const anchor = block !== null && block !== undefined
                ? pages.querySelector(`[data-page="${target}"] [data-block="${block}"]`)
                : null;
            const pageElement = pages.querySelector(`[data-page="${target}"]`);
            // Önceki sayfalar eklendiğinde okuma çizgisi bir önceki sayfaya kaymasın.
            if (anchor || (pageElement && target !== book.firstPage)) this.scrollToElement(anchor || pageElement);
            else window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            this.updateReaderPosition(target, anchor ? block + 1 : null);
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
            const label = bookSectionLabel(book, section.index);
            marker.appendChild(el('span', '', book.unit === 'sayfa' ? section.index : label));
            marker.setAttribute('aria-label', label);
            page.appendChild(marker);
            (section.blocks || []).forEach((block, index) => {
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
                    node = el('p', 'library-ar', block.text);
                    node.dir = 'rtl';
                    node.lang = 'ar';
                } else if (block.t === 'cevsen-line' || block.t === 'cevsen-refrain') {
                    node = this.renderCevsenBlock(block);
                } else if (block.t === 'pronunciation') {
                    node = mixedParagraph('library-p library-pronunciation', block.text);
                } else if (block.t === 'resim') {
                    node = el('figure', 'library-photo');
                    node.appendChild(icon('fa-regular fa-image'));
                    node.appendChild(el('figcaption', '', block.text || 'Fotoğraf'));
                } else {
                    node = mixedParagraph('library-p', block.text);
                }
                node.dataset.block = String(index);
                page.appendChild(node);
            });
            if (!section.blocks?.length) {
                const message = book.unit === 'bab' ? 'Bu bölümde metin bulunamadı.' : 'Bu sayfa baskıda boştur.';
                page.appendChild(el('p', 'library-page-empty', message));
            }
            return page;
        }

        renderCevsenBlock(block) {
            const line = el('div', 'library-cevsen-line');
            line.classList.toggle('is-refrain', block.t === 'cevsen-refrain');
            const arabic = el('p', 'library-ar', block.arabic);
            arabic.dir = 'rtl';
            arabic.lang = 'ar';
            line.append(
                arabic,
                mixedParagraph('library-p library-cevsen-pronunciation', block.transliteration),
                mixedParagraph('library-p', block.translation)
            );
            return line;
        }

        // Üst uç sabit yükseklikte durur ve yalnız sınıf değiştirir: yükleme göstergesi eklenip çıkarılınca
        // okunan sayfa kaymasın (önceki sayfalar eklenince kayma loadPreviousPages'te ayrıca giderilir).
        updateTopEdge() {
            const top = this.page.querySelector('#libraryReaderTop');
            if (!top) return;
            const hasPrevious = this.reader.first > this.reader.book.firstPage;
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
                end.appendChild(this.retryBox('Sonraki sayfalar yüklenemedi.', () => {
                    this.updateEnd();
                    this.loadNextPages();
                }));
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
        }

        async loadNextPages() {
            const reader = this.reader;
            if (reader.loadingNext || reader.nextFrom === null || reader.nextFrom === undefined) return;
            reader.loadingNext = true;
            const sequence = this.sequence;
            try {
                const data = await this.loadSections(reader.slug, reader.nextFrom, reader.batchSize);
                if (sequence !== this.sequence) return;
                const pages = this.page.querySelector('#libraryPages');
                data.sections.forEach(section => {
                    if (!reader.pages.has(section.index)) {
                        const page = this.renderPage(section);
                        pages.appendChild(page);
                        this.tools.decorate(page);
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
            if (reader.loadingPrevious || !reader.book || reader.first <= reader.book.firstPage) return;
            reader.loadingPrevious = true;
            this.updateTopEdge();
            const sequence = this.sequence;
            const from = Math.max(reader.book.firstPage, reader.first - reader.batchSize);
            try {
                const data = await this.loadSections(reader.slug, from, reader.first - from);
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

        // --- Kur'an: mushaf sayfası veya meal görünümü ---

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
                text.replaceChildren(fragment);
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

        async openSure(number, ayet, sequence = this.sequence, view = this.kuranView()) {
            const book = this.reader.book;
            const sure = Math.min(Math.max(number, 1), book.sectionCount || 114);
            const startPage = book.toc?.find(entry => entry.index === sure)?.page;
            if (view === 'arapca' && !ayet && startPage) {
                return this.openMushafPage(startPage, { sure, ayet: 1 }, sequence);
            }

            const data = await this.loadKuranSection(book, sure);
            if (sequence !== this.sequence) return false;
            const { section } = data;
            const verse = section.ayat?.find(item => item.n === ayet) || section.ayat?.[0];
            if (view === 'arapca' && verse?.page) {
                return this.openMushafPage(verse.page, { sure, ayet: verse.n }, sequence);
            }

            return this.showKuranContent({
                sure, ayet: verse?.n || 1, view, content: this.renderSure(section, data),
                scrollToVerse: Boolean(ayet)
            });
        }

        async openMushafPage(page, anchor, sequence = this.sequence, view = 'arapca') {
            const book = this.reader.book;
            const toc = book.toc || [];
            // Sonraki sure aynı sayfada başlayabileceğinden iki aralığa da dahil edilir.
            const sureNumbers = toc.filter((entry, index) => entry.page && entry.page <= page
                && page <= (toc[index + 1]?.page || MUSHAF_PAGE_COUNT)).map(entry => entry.index);
            const numbers = sureNumbers.length ? sureNumbers : [anchor?.sure || this.reader.sure || 1];
            const data = await Promise.all(numbers.map(sure => this.loadKuranSection(book, sure)));
            if (sequence !== this.sequence) return false;
            const parts = data.map(({ section }) => ({
                section,
                ayat: (section.ayat || []).filter(ayah => ayah.page === page)
            })).filter(part => part.ayat.length);
            if (!parts.length) throw new Error('Mushaf sayfası bulunamadı');

            const first = { sure: parts[0].section.index, ayet: parts[0].ayat[0].n };
            const matched = anchor && parts.some(part => part.section.index === anchor.sure && part.ayat.some(ayah => ayah.n === anchor.ayet));
            const { sure, ayet } = matched ? anchor : first;
            // Meal düzeninde de basılı sayfaya git, okurun seçtiği görünümü koru.
            if (view !== 'arapca') return this.openSure(sure, ayet, sequence, view);
            return this.showKuranContent({
                sure, ayet, view, page, content: this.renderMushafPage(page, parts),
                scrollToVerse: sure !== first.sure || ayet !== first.ayet
            });
        }

        showKuranContent({ sure, ayet, view, page = null, content, scrollToVerse }) {
            this.detachReader();
            Object.assign(this.reader, { sure, pages: new Set(), currentAyah: ayet, mushafPage: page });
            this.readerSection.dataset.kuranView = view;
            this.kuranViewSelect.value = view;
            this.kuranViewSelect.parentElement.hidden = false;
            this.readerBody.replaceChildren(content);
            const selector = page ? `[data-sure="${sure}"][data-ayah="${ayet}"]` : `[data-ayah="${ayet}"]`;
            const verse = this.readerBody.querySelector(selector);
            this.reader.currentPage = page || Number(verse?.dataset.versePage) || 1;
            let target = scrollToVerse ? verse : null;
            if (view === 'meal' && target?.dataset.mealFrom) {
                target = this.readerBody.querySelector(`[data-ayah="${target.dataset.mealFrom}"]`);
            }
            if (target) this.scrollToElement(target);
            else window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            this.reader.kuranScrollY = window.scrollY;
            this.saveCurrentPosition();
            window.requestAnimationFrame(() => {
                if (this.currentView() === 'book-reader' && this.readerBody.firstElementChild === content) this.attachReader();
            });
            return true;
        }

        renderMushafPage(page, parts) {
            const wrapper = el('div', 'library-mushaf');
            const leaf = el('article', 'library-mushaf-page');
            leaf.setAttribute('aria-label', `Mushaf sayfası ${page}`);
            const juz = parts[0].ayat[0].juz;
            const meta = el('div', 'library-mushaf-meta');
            meta.appendChild(el('span', '', `Sayfa ${page}`));
            meta.appendChild(el('span', 'library-tafsir-hint', 'Tefsir için ayete dokunun'));
            if (juz) meta.appendChild(el('span', '', `${juz}. Cüz`));
            leaf.appendChild(meta);
            for (const { section, ayat } of parts) {
                const opening = openingAyah(section, ayat[0]);
                if (ayat[0].n === 1) {
                    const title = el('h2', 'library-mushaf-title', section.arabicTitle || section.title);
                    if (section.arabicTitle) Object.assign(title, { dir: 'rtl', lang: 'ar' });
                    leaf.appendChild(title);
                    if (opening) leaf.appendChild(this.besmeleElement(opening.besmele));
                }

                const flow = el('p', 'library-mushaf-text');
                Object.assign(flow, { dir: 'rtl', lang: 'ar' });
                for (const ayah of ayat) {
                    const verse = el('span', 'library-mushaf-verse');
                    this.markVerse(verse, section, ayah);
                    const text = ayah.n === 1 && opening ? opening.text : ayah.ar;
                    verse.append(document.createTextNode(`${text}\u00a0`),
                        el('span', 'library-ayah-no', `﴿${arabicDigits(ayah.n)}﴾`));
                    if (ayah.secde && !text?.includes('۩')) {
                        const sajda = el('span', 'library-mushaf-sajda', '۩');
                        sajda.setAttribute('role', 'img');
                        sajda.setAttribute('aria-label', 'Secde ayeti');
                        verse.appendChild(sajda);
                    }
                    if (flow.childElementCount) flow.append(' ');
                    flow.appendChild(verse);
                }
                leaf.appendChild(flow);
            }
            wrapper.append(leaf, this.kuranNavigation(page > 1 ? page - 1 : null, page < MUSHAF_PAGE_COUNT ? page + 1 : null, 'sayfa'));
            return wrapper;
        }

        renderSure(section, data) {
            const wrapper = el('article', 'library-sure');
            const head = el('header', 'library-sure-head');
            const arabicTitle = el('p', 'library-sure-head-ar', section.arabicTitle);
            arabicTitle.dir = 'rtl';
            arabicTitle.lang = 'ar';
            head.append(
                arabicTitle,
                el('h2', 'library-sure-head-title', `${section.title} Suresi`),
                el('p', 'library-sure-head-meta', `${section.index}. sure · ${section.revelation} · ${section.ayahCount} ayet · sayfa ${section.firstPage}`)
            );
            const translation = this.translationSelect?.value || 'diyanet_vakfi';
            const translator = this.reader.book.translations?.[translation];
            if (translator) head.appendChild(el('p', 'library-sure-head-meta', `Meal: ${translator}`));
            head.appendChild(el('p', 'library-sure-head-meta library-tafsir-hint', 'Tefsir için ayete dokunun'));
            wrapper.appendChild(head);

            const ayat = Array.isArray(section.ayat) ? section.ayat : [];
            const opening = openingAyah(section, ayat[0]);
            if (opening) wrapper.appendChild(this.besmeleElement(opening.besmele));

            let lastPage = null;
            ayat.forEach((ayah, index) => {
                if (ayah.page !== lastPage && lastPage !== null) {
                    const marker = el('div', 'library-page-marker');
                    marker.appendChild(el('span', '', ayah.page));
                    wrapper.appendChild(marker);
                }
                lastPage = ayah.page;
                const item = el('div', 'library-ayah');
                this.markVerse(item, section, ayah);
                const meaning = ayah.translations?.[translation] || ayah;
                if (meaning.mealTo) item.dataset.mealTo = String(meaning.mealTo);
                if (meaning.mealFrom) {
                    item.dataset.mealFrom = String(meaning.mealFrom);
                    item.classList.add('is-meal-linked');
                }
                const arabic = el('p', 'library-ayah-ar');
                arabic.dir = 'rtl';
                arabic.lang = 'ar';
                arabic.appendChild(document.createTextNode(index === 0 && opening ? opening.text : ayah.ar));
                arabic.appendChild(document.createTextNode(' '));
                arabic.appendChild(el('span', 'library-ayah-no', `﴿${arabicDigits(ayah.n)}﴾`));
                item.appendChild(arabic);
                if (meaning.meal) {
                    const meal = el('p', 'library-ayah-meal');
                    const number = meaning.mealTo ? `${ayah.n}–${meaning.mealTo}.` : `${ayah.n}.`;
                    meal.appendChild(el('span', 'library-ayah-meal-no', number));
                    appendMixedText(meal, ` ${meaning.meal}`);
                    item.appendChild(meal);
                }
                if (ayah.secde) {
                    const sajda = el('span', 'library-sajda', 'Secde ayeti');
                    sajda.prepend(icon('fa-solid fa-person-praying'));
                    item.appendChild(sajda);
                }
                wrapper.appendChild(item);
            });

            wrapper.appendChild(this.kuranNavigation(data.previous, data.next, 'sure'));
            return wrapper;
        }

        besmeleElement(text) {
            return Object.assign(el('p', 'library-besmele', text), { dir: 'rtl', lang: 'ar' });
        }

        kuranNavigation(previousValue, nextValue, unit) {
            const nav = el('nav', 'library-sure-nav');
            const datasetKey = unit === 'sayfa' ? 'bookMushafPage' : 'bookSure';
            nav.setAttribute('aria-label', unit === 'sayfa' ? 'Mushaf sayfaları arasında geçiş' : 'Sureler arasında geçiş');
            if (previousValue) {
                const previous = el('button', 'library-button');
                previous.type = 'button';
                previous.dataset[datasetKey] = String(previousValue);
                previous.append(icon('fa-solid fa-chevron-left'), el('span', '', `Önceki ${unit}`));
                nav.appendChild(previous);
            }
            if (nextValue) {
                const next = el('button', 'library-button library-button-primary');
                next.type = 'button';
                next.dataset[datasetKey] = String(nextValue);
                next.append(el('span', '', `Sonraki ${unit}`), icon('fa-solid fa-chevron-right'));
                nav.appendChild(next);
            }
            return nav;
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
                    if (this.openSheet || reader.sheetPosition) return;
                    // Ekran dönünce önceki sayfaların satır sayısı değişse de aynı metinde kal.
                    if (width !== this.readerBody.clientWidth) {
                        width = this.readerBody.clientWidth;
                        this.restoreReadingLine();
                        return;
                    }
                    this.tools.onScroll();
                    if (reader.kind === 'kuran') {
                        this.updateKuranPosition();
                    } else {
                        this.updatePagePosition();
                    }
                });
            };
            window.addEventListener('scroll', reader.onScroll, { passive: true });
            window.addEventListener('resize', reader.onScroll, { passive: true });
            document.addEventListener('keydown', this.onKeydown);
            if (reader.kind !== 'kuran') {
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
            const block = items[first].dataset.block;
            const step = block === undefined ? null : Number(block) + 1;
            if (number !== this.reader.currentPage || step !== this.reader.step) this.updateReaderPosition(number, step);
        }

        updateKuranPosition() {
            const reader = this.reader;
            if (this.openSheet || reader.kind !== 'kuran' || reader.kuranScrollY === window.scrollY) return;
            reader.kuranScrollY = window.scrollY;
            const bar = this.readerSection.querySelector('.articles-reader-bar');
            const line = (bar?.offsetHeight || 0) + 12;
            const selector = reader.mushafPage ? '.library-mushaf-verse' : '.library-ayah';
            // Ayetler belge sırasında dizili, alt kenarları artan sıradadır: okuma çizgisinin altına uzanan
            // ilk ayet ikili aramayla bulunur (uzun surelerde her karede yüzlerce ölçüm yapılmaz).
            const verses = this.readerBody.querySelectorAll(selector);
            let low = 0;
            let high = verses.length;
            while (low < high) {
                const middle = Math.floor((low + high) / 2);
                if (verses[middle].getBoundingClientRect().bottom > line) high = middle;
                else low = middle + 1;
            }
            const verse = verses[low];
            if (!verse) return;
            const sure = Number(verse.dataset.sure) || reader.sure;
            const ayet = Number(verse.dataset.ayah);
            if (sure === reader.sure && ayet === reader.currentAyah) return;
            reader.sure = sure;
            reader.currentAyah = ayet;
            reader.currentPage = reader.mushafPage || Number(verse.dataset.versePage) || reader.currentPage;
            this.saveCurrentPosition();
        }

        detachReader() {
            this.reader.sheetPosition = null;
            this.tools?.detach();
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
            if (reader.book.unit === 'vakit' && reader.step) route.step = reader.step;
            const { slug, ...position } = route;
            savePosition(slug, position);
            const url = routeUrl(route);
            if (this.currentView() !== 'book-reader' || readRoute()?.slug !== slug) return;
            if (`${window.location.pathname}${window.location.search}` !== url) {
                window.history.replaceState(window.history.state, '', url);
            }
        }

        scrollToElement(element) {
            const bar = this.readerSection.querySelector('.articles-reader-bar');
            const offset = (bar?.getBoundingClientRect().height || 0) + 12;
            const top = Math.ceil(element.getBoundingClientRect().top + window.scrollY - offset);
            window.scrollTo({ top: Math.max(0, top), left: 0, behavior: 'auto' });
        }

        readingAnchor() {
            const { sure, currentAyah, currentPage, step } = this.reader;
            const selector = sure
                ? `[data-sure="${sure}"][data-ayah="${currentAyah}"]`
                : `[data-page="${currentPage}"]` + (step ? ` [data-block="${step - 1}"]` : '');
            let anchor = this.readerBody.querySelector(selector);
            if (anchor?.dataset.mealFrom && this.kuranViewSelect.value === 'meal') {
                anchor = this.readerBody.querySelector(`[data-ayah="${anchor.dataset.mealFrom}"]`);
            }
            return anchor;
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
            if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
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

        // İçindekilerden bir sayfaya git: yüklüyse oraya kaydırılır, değilse okuyucu o sayfadan yeniden açılır.
        goToPage(page, block, footnote) {
            const reader = this.reader;
            if (!reader.book || reader.kind === 'kuran') return;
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
                const target = (block !== null && block !== undefined
                    ? this.page.querySelector(`#libraryPages [data-page="${page}"] [data-block="${block}"]`)
                    : null) || this.page.querySelector(`#libraryPages [data-page="${page}"]`);
                if (target) {
                    this.scrollToElement(target);
                    this.tools.resetScroll();
                    this.updateReaderPosition(page, Number.isInteger(block) ? block + 1 : null);
                    showNote();
                    return Promise.resolve();
                }
            }
            const sequence = ++this.sequence;
            return this.openPage(page, block, sequence).then(() => {
                if (sequence === this.sequence) showNote();
            }).catch(error => {
                console.warn('Sayfa açılamadı:', error);
                this.showToast('Sayfa yüklenemedi.');
            });
        }

        goToSure(sure, ayet) {
            if (this.reader.kind !== 'kuran') return;
            const sequence = ++this.sequence;
            this.openSure(sure, ayet, sequence).catch(error => {
                if (sequence !== this.sequence) return;
                console.warn('Sure açılamadı:', error);
                this.showToast('Sure yüklenemedi.');
            });
        }

        goToMushafPage(page) {
            const sequence = ++this.sequence;
            return this.openMushafPage(page, null, sequence, this.kuranView()).catch(error => {
                if (sequence !== this.sequence) return;
                console.warn('Mushaf sayfası açılamadı:', error);
                this.showToast('Mushaf sayfası yüklenemedi.');
            });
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

        async setKuranView(view) {
            const { book, sure, currentAyah } = this.reader;
            if (book?.kind !== 'kuran' || !Object.hasOwn(KURAN_VIEWS, view)) return;
            const sequence = ++this.sequence;
            try {
                const opened = await this.openSure(sure || 1, currentAyah, sequence, view);
                if (!opened || sequence !== this.sequence) return;
                this.kuranViews[book.slug] = view;
                writeJson(KURAN_VIEW_KEY, this.kuranViews);
            } catch (error) {
                if (sequence !== this.sequence) return;
                this.kuranViewSelect.value = this.kuranView();
                console.warn('Kur’an görünümü açılamadı:', error);
                this.showToast('Okuma görünümü yüklenemedi.');
            }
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
            if (!event.defaultPrevented && (event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.book-word')) {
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
            if (target.closest('[data-open-library-downloads]')) {
                this.openDownloads();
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
            if (target.closest('.book-appearance, #libraryReaderSettings') && this.appearance.handleClick(target)) return;
            if (!target.closest('[data-view="book-reader"]')) return;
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
            const sure = target.closest('[data-book-sure]');
            if (sure) {
                this.goToSure(Number(sure.dataset.bookSure), positiveInt(sure.dataset.bookAyet));
                return;
            }
            const mushafPage = target.closest('[data-book-mushaf-page]');
            if (mushafPage) {
                this.goToMushafPage(Number(mushafPage.dataset.bookMushafPage));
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

// Kitaplık'ta internetsiz okumaya yönlendiren parçalar (yalnız uygulamada):
//  - Kutu: internet yokken açılmayan, telefonda olmayan kitap ya da makalede "İnternet gelince indir".
//  - Şerit: kitabı internetten okuyana bir kez, birkaç sayfa sonra, kitabı ya da koleksiyonu indirmeyi önerir.
// İndirme ve sıra: shared/book-downloads.js. Hiçbiri kullanıcı basmadan bir şey indirmez.
(function () {
    'use strict';

    const downloads = window.RoTaKipBookDownloads;
    // Uygulamanın kendiliğinden indirdiği kitap (offline-worker.js AUTO_DOWNLOADED_BOOKS): indirme önerilmez.
    const AUTO_DOWNLOADED_BOOKS = new Set(['tesbihat']);
    // Şeridin kitap başına kaç kez çıktığı: { <slug>: n }. Kapatılınca bir daha çıkmaz.
    const HINT_KEY = 'rotakip:books:offline-hint';
    const HINT_PAGES = 3;
    const HINT_MAX = 3;
    // Şeritteki ikinci düğme. Kur'an bölümünde yoktur: tek düğme bölümün tamamını indirir.
    const COLLECTION_LABELS = { risale: 'Tüm Risale-i Nur' };
    const COLLECTION_TITLES = { kuran: 'Kur\'an ve Evrad bölümü', risale: 'Risale-i Nur', makaleler: 'Makaleler' };
    // Şeritte kitabın adı "-i" ekiyle geçer; ek okunuşa göre değiştiğinden tek tek yazılır.
    const TITLE_SUFFIXES = {
        'kuran-i-kerim': 'i',
        'mealli-kuran-i-kerim': 'i',
        'cevsen-i-kebir': 'i',
        'mealli-cevsen-i-kebir': 'i',
        'hizbul-hakaik': 'i',
        'mealli-hizbul-hakaik': 'i',
        'hizbul-kuran': 'ı',
        celcelutiye: 'yi',
        'kenzul-ars': 'ı',
        sozler: 'i',
        mektubat: 'ı',
        lemalar: 'ı',
        sualar: 'ı',
        'asa-yi-musa': 'yı',
        'barla-lahikasi': 'nı',
        'kastamonu-lahikasi': 'nı',
        'emirdag-lahikasi-1': 'i',
        'emirdag-lahikasi-2': 'yi',
        'iman-ve-kufur-muvazeneleri': 'ni',
        'isaratul-icaz': 'ı',
        'mesnevi-i-nuriye': 'yi',
        muhakemat: 'ı',
        'sikke-i-tasdik-i-gaybi': 'yi',
        'tarihce-i-hayat': 'ı'
    };

    // Eki yazılmamış (yeni eklenen) kitapta genel cümle kalır.
    function offerText({ slug, title }) {
        const suffix = TITLE_SUFFIXES[slug];
        return `${suffix && title ? `${title}'${suffix}` : 'Bu kitabı'} internetsiz de okuyabilirsiniz.`;
    }

    function node(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    function actionButton(className, text, onClick) {
        const element = node('button', className, text);
        element.type = 'button';
        element.addEventListener('click', onClick);
        return element;
    }

    // Öğe sayfada durdukça indirme durumu ve bağlantı değişince yeniden çizilir; çağıran öğeyi hemen sayfaya ekler.
    function follow(element, draw) {
        const events = [downloads.CHANGE_EVENT, 'online', 'offline'];
        const update = () => {
            if (element.isConnected) draw();
            else events.forEach(type => window.removeEventListener(type, update));
        };
        events.forEach(type => window.addEventListener(type, update));
        draw();
    }

    function canDownload(slug) {
        return downloads.isSupported() && !AUTO_DOWNLOADED_BOOKS.has(slug);
    }

    // İnternet yok ve hedef telefonda değil: hata yerine kutu gösterilir.
    async function isMissing(target) {
        if (navigator.onLine !== false || !canDownload(target)) return false;
        try {
            await downloads.refresh();
        } catch (error) {
            console.warn('İndirilen kitaplar okunamadı:', error);
            return false;
        }
        return !downloads.has(target);
    }

    // `onRetry`: "Tekrar dene"; hedef inince de kendiliğinden çağrılır.
    function createBox({ target, title, onRetry }) {
        const article = target === 'makaleler';
        const box = node('div', 'book-offline-box');
        const heading = node('p', 'book-offline-title', article ? 'Bu makale telefonunuzda yok' : 'Bu kitap telefonunuzda yok');
        const text = node('p', 'book-offline-text');
        const actions = node('div', 'book-offline-actions');
        const save = actionButton('articles-retry book-offline-save', '', () => downloads.start(target, title));
        actions.append(save, actionButton('articles-retry', 'Tekrar dene', onRetry));
        box.append(heading, text, actions);
        let finished = false;
        const draw = () => {
            if (finished) return;
            if (downloads.has(target)) {
                finished = true;
                onRetry();
                return;
            }
            const active = downloads.active();
            const queued = downloads.isQueued(target);
            const loading = Boolean(active) && downloads.covers(active.target, target);
            save.hidden = queued || loading;
            const [now, later] = article
                ? ['Tüm makaleleri indir', 'İnternet gelince tüm makaleleri indir']
                : ['Kitabı indir', 'İnternet gelince indir'];
            save.textContent = downloads.withSize(navigator.onLine === false ? later : now, target);
            if (loading) text.textContent = `İndiriliyor %${active.percent}`;
            else if (queued) text.textContent = `${title}, internet gelince inecek. O sırada uygulama kapalıysa bir sonraki açışınızda iner.`;
            else text.textContent = `İndirdiğiniz ${article ? 'makaleler' : 'kitaplar'} internetsiz de açılır.`;
        };
        follow(box, draw);
        return box;
    }

    // ---------- Okurken çıkan şerit ----------

    function readHints() {
        try {
            const value = JSON.parse(window.localStorage.getItem(HINT_KEY) || '{}');
            return value && typeof value === 'object' ? value : {};
        } catch (_error) {
            return {};
        }
    }

    function writeHint(slug, count) {
        try {
            window.localStorage.setItem(HINT_KEY, JSON.stringify({ ...readHints(), [slug]: count }));
        } catch (_error) {
            // Depolama kapalıysa şerit yalnız bu açılışta bir kez çıkar.
        }
    }

    function createHint(host) {
        let strip = null;
        let slug = null;
        let pages = new Set();
        let shown = false;

        function close() {
            strip?.remove();
            strip = null;
        }

        function show(book) {
            shown = true;
            writeHint(slug, (Number(readHints()[slug]) || 0) + 1);
            const target = slug;
            const collection = downloads.collectionOf(target);
            const element = node('aside', 'book-offline-hint');
            element.setAttribute('aria-label', 'İnternetsiz okuma');
            const text = node('p', '');
            text.setAttribute('role', 'status');
            const actions = node('div', 'book-offline-hint-actions');
            // Kur'an ve Cevşen, mealli kitaplarıyla birlikte iner.
            const [mainTarget, mainTitle] = collection === 'kuran'
                ? [collection, COLLECTION_TITLES[collection]]
                : [target, book.title];
            actions.append(actionButton('is-main', downloads.withSize('İndir', mainTarget), () => downloads.start(mainTarget, mainTitle)));
            // Koleksiyondan geriye neredeyse yalnız bu kitap kaldıysa ikinci düğme aynı şeyi söylerdi.
            if (COLLECTION_LABELS[collection] && downloads.size(collection) > downloads.size(target) * 1.2) {
                actions.append(actionButton('', downloads.withSize(COLLECTION_LABELS[collection], collection),
                    () => downloads.start(collection, COLLECTION_TITLES[collection])));
            }
            // Adında "Kapat" geçmez: Android geri tuşu (native-app.js) kitaptan çıkmak yerine şeridi kapatmasın.
            const dismiss = actionButton('book-offline-hint-dismiss', '', () => {
                writeHint(target, HINT_MAX);
                close();
            });
            dismiss.setAttribute('aria-label', 'Öneriyi gizle');
            const cross = node('i', 'fa-solid fa-xmark');
            cross.setAttribute('aria-hidden', 'true');
            dismiss.append(cross);
            element.append(text, actions, dismiss);
            host.append(element);
            strip = element;
            follow(element, () => {
                const active = downloads.active();
                const loading = Boolean(active) && downloads.covers(active.target, target);
                if (downloads.has(target) || [target, collection].some(downloads.isQueued)) {
                    if (!loading) close();
                    return;
                }
                actions.hidden = loading;
                text.textContent = loading ? `İndiriliyor %${active.percent}` : offerText(book);
            });
        }

        return {
            // Okunan sayfa değiştikçe çağrılır.
            seen(book, page) {
                if (!book || !canDownload(book.slug)) return;
                if (slug !== book.slug) this.reset(book.slug);
                pages.add(page);
                if (shown || pages.size < HINT_PAGES || navigator.onLine === false || !downloads.data().ready) return;
                if (downloads.has(slug) || downloads.active() || [slug, downloads.collectionOf(slug)].some(downloads.isQueued)) return;
                if ((Number(readHints()[slug]) || 0) >= HINT_MAX) return;
                show(book);
            },
            reset(next = null) {
                close();
                slug = next;
                pages = new Set();
                shown = false;
            }
        };
    }

    window.RoTaKipBookOffline = { AUTO_DOWNLOADED_BOOKS, COLLECTION_TITLES, canDownload, isMissing, createBox, createHint, follow, offerText };
})();

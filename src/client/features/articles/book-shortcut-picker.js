// Kitaplık › Kitap kısayolları (yalnız Android uygulaması): ana ekrana konacak kısayolun listesi; dokunulan kitap doğrudan
// eklenir. Kısayol /kitaplik?kitap=<slug> açar, site kaldığı yere götürür. İkonu çizen ve kısayolu ekleyen kod:
// shared/book-shortcut.js. Tek kitabın ⋮ menüsündeki "Ana ekrana ekle" de onu kullanır (book-menu.js).
(function () {
    'use strict';

    const shortcut = window.RoTaKipBookShortcut;
    const downloads = window.RoTaKipBookDownloads;
    const bookCover = window.RoTaKipBookCover;
    // Kitap gibi eklenir; `/kitaplik?kitap=gunun-makalesi` adresini articles.js o günün makalesine çevirir.
    const DAILY_ARTICLE = Object.freeze({ slug: 'gunun-makalesi', title: 'Günün makalesi', kind: 'makale' });

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // Başlık, sitenin genel h3 stilini (çizgi, büyük yazı) almasın diye div'dir.
    function group(title, tiles) {
        const heading = el('div', 'library-shortcut-heading', title);
        heading.setAttribute('role', 'heading');
        heading.setAttribute('aria-level', '3');
        const grid = el('div', 'library-shortcut-grid');
        grid.append(...tiles);
        return [heading, grid];
    }

    function open(library) {
        if (library.openSheet || library.swallowPop) return;
        shortcut.preload();
        let chosen = false;

        async function choose(book) {
            if (chosen) return;
            chosen = true;
            await library.hideSheet();
            if (await shortcut.pin(book)) offerDownload(library, book);
            else library.showToast('Kısayol eklenemedi. Lütfen tekrar deneyin.');
        }

        function tile(book) {
            const button = el('button', 'library-shortcut-tile');
            button.type = 'button';
            button.setAttribute('aria-label', `${book.title} kısayolunu ekle`);
            // Ad, kapaktaki gibi ekten (Kur'an-ı) ve cilt numarasından önce bölünmez.
            button.append(bookCover.create(book, 'shortcut'), el('span', 'library-shortcut-name', bookCover.titleParts(book.title).text));
            button.addEventListener('click', () => choose(book));
            return button;
        }

        const content = el('div', 'library-shortcut-picker');
        // Gruplar Kitaplık'taki gibidir (books.js COLLECTIONS). Tesbihat kitabının yerine, Kur'an ve Evrad grubunun sonunda
        // vaktin tesbihatını açan kısayol durur.
        const draw = status => {
            const risale = library.books.filter(book => book.kind === 'risale');
            const others = library.books.filter(book => !['risale', 'tesbihat'].includes(book.kind));
            content.replaceChildren(...group('Kur\'an ve Evrad', [...others, shortcut.TESBIHAT].map(tile)));
            if (risale.length) content.append(...group('Risale-i Nur', risale.map(tile)));
            if (status) content.append(status);
            content.append(...group('Makaleler', [tile(DAILY_ARTICLE)]));
        };
        // Liste çoğunlukla hazırdır (son alınan liste saklanır); yoksa beklenir.
        const load = () => {
            if (library.books.length) {
                draw();
                return;
            }
            const status = el('p', 'library-shortcut-status', 'Kitaplar yükleniyor…');
            status.setAttribute('role', 'status');
            draw(status);
            library.loadList().then(() => draw()).catch(() => {
                draw(library.retryBox('Kitaplar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.', load));
            });
        };
        load();
        library.openLibrarySheet({
            title: 'Kitap kısayolları',
            subtitle: 'Ana ekrana eklemek istediğinize dokunun.',
            className: 'library-shortcut-sheet',
            content
        });
    }

    // Eklenen kitap telefonda değilse internetsiz de açılsın diye indirilmesi sorulur; onaylanmadan bir şey inmez.
    async function offerDownload(library, book) {
        // Tesbihat kitabı uygulamada kendiliğinden iner (offline-worker.js AUTO_DOWNLOADED_BOOKS).
        if (!downloads.isSupported() || book.kind === 'tesbihat') return;
        const article = book.kind === 'makale';
        const target = article ? 'makaleler' : book.slug;
        const address = window.location.href;
        try {
            await downloads.refresh();
        } catch (error) {
            console.warn('İndirilen kitaplar okunamadı:', error);
            return;
        }
        if (downloads.has(target) || downloads.isQueued(target) || downloads.active()?.target === target) return;
        // Bu arada başka sayfaya geçildiyse ya da başka panel açıldıysa sorulmaz.
        if (window.location.href !== address || library.openSheet || library.swallowPop) return;

        const content = el('div', 'library-shortcut-offer');
        const later = el('button', 'library-button', 'Şimdi değil');
        const accept = el('button', 'library-button library-button-primary', downloads.withSize('İndir', target));
        later.type = 'button';
        accept.type = 'button';
        later.addEventListener('click', () => library.hideSheet());
        accept.addEventListener('click', () => {
            library.hideSheet();
            downloads.start(target, article ? 'Makaleler' : book.title);
        }, { once: true });
        content.append(later, accept);
        library.openLibrarySheet({
            title: `${book.title} internetsiz de açılsın mı?`,
            subtitle: article ? 'Makalelerin tamamı telefonunuza iner.' : 'Kitap telefonunuza iner, internet yokken de kısayoldan açılır.',
            className: 'library-shortcut-sheet',
            content
        });
    }

    window.RoTaKipBookShortcutPicker = Object.freeze({ isSupported: shortcut.isSupported, open });
})();

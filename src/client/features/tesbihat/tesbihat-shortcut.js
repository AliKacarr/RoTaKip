// Bildirim ayarları › Kitap kısayolları (tesbihat-settings.js): ana ekrana konacak kısayolun listesi; dokunulan kitap
// doğrudan eklenir. Tesbihat'tan başka Kitaplık'taki kitaplar da eklenebilir; kitabın kısayolu /kitaplik?kitap=<slug> açar, site kaldığı yere götürür.
// İkonu çizen ve kısayolu ekleyen ortak kod: shared/book-shortcut.js.
(function () {
    const ns = window.RoTaKipTesbihat;
    const shortcut = window.RoTaKipBookShortcut;
    // Kitaplık'ın sakladığı son kitap listesi (features/articles/books.js yazar); panel beklemeden dolsun diye okunur.
    const LIST_CACHE_KEY = 'rotakip:books:list';
    // Kitap gibi eklenir; `/kitaplik?kitap=gunun-makalesi` adresini articles.js o günün makalesine çevirir.
    const DAILY_ARTICLE = Object.freeze({ slug: 'gunun-makalesi', title: 'Günün makalesi', kind: 'makale' });
    let booksPromise = null;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // Kitaplık'taki Tesbihat kitabı listede yer almaz: vaktin tesbihatını açan kısayol zaten ilk sıradadır.
    function selectable(books) {
        return Array.isArray(books)
            ? books.filter(book => book?.title && typeof book.slug === 'string' && !['tefsir', 'tesbihat'].includes(book.kind))
            : [];
    }

    function cachedBooks() {
        try {
            return selectable(JSON.parse(ns.readStorage(LIST_CACHE_KEY) || 'null')?.books);
        } catch (_error) {
            return [];
        }
    }

    function loadBooks() {
        if (!booksPromise) {
            booksPromise = fetch('/api/books')
                .then(response => {
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    return response.json();
                })
                .then(data => selectable(data.books))
                .catch(error => {
                    booksPromise = null;
                    throw error;
                });
        }
        return booksPromise;
    }

    function tileButton(title, cover, onClick) {
        const button = el('button', 'tesbihat-shortcut-tile');
        button.type = 'button';
        button.setAttribute('aria-label', `${title} kısayolunu ekle`);
        // Ad, kapaktaki gibi ekten (Kur'an-ı) ve cilt numarasından önce bölünmez.
        button.append(cover, el('span', 'tesbihat-shortcut-tile-name', window.RoTaKipBookCover.titleParts(title).text));
        button.addEventListener('click', onClick);
        return button;
    }

    function openPicker({ onSelect }) {
        shortcut.preload();
        ns.openSheet({
            title: 'Ana ekrana ekle',
            className: 'is-shortcut',
            render(body, close) {
                const list = el('div', 'tesbihat-shortcut-picker');
                body.append(el('p', 'tesbihat-shortcut-hint', 'Eklemek istediğinize dokunun. Kitaplar kaldığınız yerden açılır.'), list);
                const choose = book => {
                    close();
                    onSelect(book);
                };
                const bookTile = book => tileButton(book.title, window.RoTaKipBookCover.create(book, 'shortcut'), () => choose(book));
                const group = (title, tiles) => {
                    const heading = el('div', 'tesbihat-shortcut-heading', title);
                    heading.setAttribute('role', 'heading');
                    heading.setAttribute('aria-level', '3');
                    const grid = el('div', 'tesbihat-shortcut-grid');
                    grid.append(...tiles);
                    return [heading, grid];
                };
                // Gruplar, sıra ve kapaklar Kitaplık'taki gibidir (books.js COLLECTIONS): Tesbihat, Kur'an ve Evrad grubunun sonundadır.
                const draw = (books, status) => {
                    const risale = books.filter(book => book.kind === 'risale');
                    list.replaceChildren(...group('Kur\'an ve Evrad', [
                        ...books.filter(book => book.kind !== 'risale').map(bookTile),
                        bookTile(shortcut.TESBIHAT)
                    ]));
                    if (risale.length) list.append(...group('Risale-i Nur', risale.map(bookTile)));
                    if (status) list.append(status);
                    list.append(...group('Makaleler', [bookTile(DAILY_ARTICLE)]));
                };
                const load = () => {
                    const cached = cachedBooks();
                    draw(cached, cached.length ? null : el('p', 'tesbihat-shortcut-status', 'Kitaplar yükleniyor…'));
                    loadBooks().then(books => {
                        // Liste aynıysa yeniden çizilmez (kaydırma ve odak yerinde kalır).
                        if (JSON.stringify(books.map(book => [book.slug, book.title])) !== JSON.stringify(cached.map(book => [book.slug, book.title]))) draw(books);
                    }).catch(() => {
                        if (cached.length) return;
                        const status = el('p', 'tesbihat-shortcut-status', 'Kitaplar yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin. ');
                        const retry = el('button', 'tesbihat-shortcut-retry', 'Tekrar dene');
                        retry.type = 'button';
                        retry.addEventListener('click', load);
                        status.append(retry);
                        draw([], status);
                    });
                };
                load();
            }
        });
    }

    ns.shortcut = { openPicker };
})();

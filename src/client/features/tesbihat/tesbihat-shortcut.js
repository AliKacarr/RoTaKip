// Bildirim ayarları › Kitap kısayolları (tesbihat-settings.js): ana ekrana konacak kısayolun listesi; dokunulan kitap
// doğrudan eklenir. Tesbihat'tan başka Kitaplık'taki kitaplar da eklenebilir; kitabın kısayolu /kitaplik?kitap=<slug> açar, site kaldığı yere götürür.
// Uygulama tarafı BookShortcut.java. Kitabın ikonu burada çizilir: yeni kitap için uygulama güncellemesi gerekmez.
(function () {
    const ns = window.RoTaKipTesbihat;
    // Kitaplık'ın sakladığı son kitap listesi (features/articles/books.js yazar); panel beklemeden dolsun diye okunur.
    const LIST_CACHE_KEY = 'rotakip:books:list';
    const ICON_FACE = 'RoTaKip Shortcut';
    const ICON_SIZE = 432; // Uyarlanabilir ikon tuvali: 108dp @ xxxhdpi, görünen alan ortadaki 72dp.
    // Kitabın tuvale göre yüksekliği Tesbihat ikonuyla aynıdır (generate-tesbihat-shortcut-icon.py).
    const ICON_BOOK_HEIGHT = 0.53;
    const BOOK_RATIO = 0.78;
    // Kapak renkleri shared/book-cover.css ile aynı.
    const COLORS = {
        makale: ['#7db4f5', '#5a95e0', '#3f73bf'],
        risale: ['#e2463b', '#c92d25', '#a11d18'],
        kitap: ['#11907c', '#0c7364', '#085c50']
    };
    // Kitap gibi eklenir; `/kitaplik?kitap=gunun-makalesi` adresini articles.js o günün makalesine çevirir.
    const DAILY_ARTICLE = Object.freeze({ slug: 'gunun-makalesi', title: 'Günün makalesi', kind: 'makale' });
    let booksPromise = null;
    let facesPromise = null;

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

    function loadFaces() {
        if (!facesPromise) {
            const faces = [['latin', 'U+0000-00FF, U+0131, U+2000-206F'], ['latin-ext', 'U+0100-0130, U+0132-02AF, U+1E00-1EFF']];
            facesPromise = Promise.all(faces.map(([subset, unicodeRange]) => new window.FontFace(
                ICON_FACE, `url(/fonts/share/playfair-display-${subset}-700.woff2) format("woff2")`, { weight: '700', unicodeRange }
            ).load().then(face => document.fonts.add(face)))).catch(() => {
                // Yazı tipi inmezse ikon telefonun serif yazısıyla çizilir; sonraki seçimde yeniden denenir.
                facesPromise = null;
            });
        }
        return facesPromise;
    }

    // Başlığı kutuya sığan en büyük yazıyla satırlara böler. Kelime ortadan bölünmez; yalnız "İşaratü'l-İ'caz" gibi
    // uzun birleşikler çizgiden sonra ayrılabilir (Kur'an-ı, Asâ-yı gibi ekler ayrılmaz).
    function fitTitle(context, title, width, height) {
        const words = String(title).split(/(?<=\s)|(?<=-)(?=\p{L}[\p{L}'’]{2,})/u).filter(part => part.trim());
        for (let size = Math.floor(height / 2); size > 6; size -= 1) {
            context.font = `700 ${size}px "${ICON_FACE}", Georgia, serif`;
            const lines = [];
            for (const word of words) {
                const joined = lines.length ? lines[lines.length - 1] + word : word;
                if (lines.length && context.measureText(joined.trimEnd()).width <= width) lines[lines.length - 1] = joined;
                else lines.push(word);
            }
            const lineHeight = size * 1.1;
            if (lines.length * lineHeight <= height && lines.every(line => context.measureText(line.trimEnd()).width <= width)) {
                return { lines: lines.map(line => line.trimEnd()), lineHeight };
            }
        }
        return { lines: [title], lineHeight: 7 };
    }

    function drawIcon(book) {
        const size = ICON_SIZE;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, size, size);

        const height = size * ICON_BOOK_HEIGHT;
        const width = height * BOOK_RATIO;
        const left = (size - width) / 2;
        const top = (size - height) / 2;
        const cover = new Path2D();
        cover.roundRect(left, top, width, height, height * 0.04);
        const gradient = context.createLinearGradient(0, top, 0, top + height);
        (COLORS[book.kind] || COLORS.kitap).forEach((color, index) => gradient.addColorStop(index / 2, color));
        context.save();
        context.shadowColor = 'rgba(0, 0, 0, 0.4)';
        context.shadowBlur = height * 0.05;
        context.shadowOffsetX = height * 0.012;
        context.shadowOffsetY = height * 0.025;
        context.fillStyle = gradient;
        context.fill(cover);
        context.restore();

        // Sırt gölgesi ve ince çerçeve; küçük boyda okunmayan yazar ve külliyat adı yazılmaz.
        context.save();
        context.clip(cover);
        context.fillStyle = 'rgba(0, 0, 0, 0.2)';
        context.fillRect(left, top, width * 0.06, height);
        context.restore();
        const frame = { left: left + width * 0.11, top: top + height * 0.05, width: width * 0.84, height: height * 0.9 };
        context.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        context.lineWidth = Math.max(1, height * 0.01);
        context.strokeRect(frame.left, frame.top, frame.width, frame.height);

        const centerX = frame.left + frame.width / 2;
        const centerY = top + height / 2;
        context.fillStyle = 'rgba(255, 255, 255, 0.85)';
        [-1, 1].forEach(side => {
            const y = centerY + side * height * 0.36;
            const radius = height * 0.022;
            context.beginPath();
            context.moveTo(centerX, y - radius);
            context.lineTo(centerX + radius, y);
            context.lineTo(centerX, y + radius);
            context.lineTo(centerX - radius, y);
            context.fill();
        });

        const { lines, lineHeight } = fitTitle(context, book.title, frame.width * 0.95, height * 0.58);
        context.fillStyle = '#fff';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        lines.forEach((line, index) => context.fillText(line, centerX, centerY + (index - (lines.length - 1) / 2) * lineHeight));
        return canvas.toDataURL('image/png');
    }

    // Uygulamaya verilen kısayol: { slug, title, icon (base64 PNG) }
    async function prepare(book) {
        await loadFaces();
        return {
            slug: book.slug,
            title: book.title,
            icon: drawIcon(book).split(',')[1]
        };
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

    // onSelect(book | null); null: Tesbihat
    function openPicker({ onSelect }) {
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
                // Gruplar, sıra ve kapaklar Kitaplık'taki gibidir (books.js COLLECTIONS): Tesbihat, Kur'an-ı Kerim grubunun sonundadır.
                const draw = (books, status) => {
                    const cover = window.RoTaKipBookCover.create({ title: 'Tesbihat', kind: 'tesbihat' }, 'shortcut');
                    const risale = books.filter(book => book.kind === 'risale');
                    list.replaceChildren(...group('Kur\'an-ı Kerim', [
                        ...books.filter(book => book.kind !== 'risale').map(bookTile),
                        tileButton('Tesbihat', cover, () => choose(null))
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

    ns.shortcut = { openPicker, prepare };
})();

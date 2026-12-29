// Kitaplık'ta bir kitabın paneli: kartın sağ üstündeki üç noktaya basınca ya da kitaba uzun basınca açılır.
// Kaldığı yerden devam, sayfaya git, fihrist, işaretler, notlar, sık kullanılanlar ve ana ekrana ekle buradadır. Fihrist, işaretler
// ve notlar okuyucudaki kitap menüsünü (book-drawer.js) kitap açmadan kullanır.
(function () {
    'use strict';

    // Sık kullanılan kitaplar ([{ id: <slug>, at }], en son eklenen başta); shared/account-sync.js hesaba eşitler.
    const FAVORITES_KEY = 'rotakip:books:favorites';
    const FAVORITES_MAX = 60;
    const HOLD_MS = 480;
    const HOLD_MOVE_PX = 10;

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

    function readFavorites() {
        try {
            const list = JSON.parse(window.localStorage.getItem(FAVORITES_KEY) || '[]');
            return Array.isArray(list) ? list.filter(item => typeof item?.id === 'string') : [];
        } catch (_error) {
            return [];
        }
    }

    function toggleFavorite(slug) {
        const list = readFavorites();
        const rest = list.filter(item => item.id !== slug);
        const added = rest.length === list.length;
        window.localStorage.setItem(FAVORITES_KEY,
            JSON.stringify(added ? [{ id: slug, at: Date.now() }, ...rest].slice(0, FAVORITES_MAX) : rest));
        return added;
    }

    function menuButton(book) {
        const button = node('button', 'library-book-more');
        button.type = 'button';
        button.dataset.bookMenu = book.slug;
        button.setAttribute('aria-label', `${book.title} seçenekleri`);
        button.setAttribute('aria-haspopup', 'dialog');
        button.append(icon('fa-solid fa-ellipsis-vertical'));
        return button;
    }

    // Kitaba uzun basma: parmak kayarsa ya da liste kaydırılırsa iptal olur. Panel açıldıktan sonra
    // parmak kalkınca gelen tıklama kitabı açmaz (`held`).
    function bindHold(root, onHold) {
        let held = false;
        let timer = 0;
        let start = null;
        const cancel = () => {
            window.clearTimeout(timer);
            timer = 0;
        };
        // Panel açılınca aynı parmağın hareketi alttaki paneli sürüklemesin.
        const swallow = event => {
            event.stopPropagation();
            if (event.cancelable) event.preventDefault();
        };
        // Parmak kalkınca tıklama üretilmez; yoksa yeni panelin arka planına düşüp onu hemen kapatır.
        const release = event => {
            swallow(event);
            window.removeEventListener('touchmove', swallow, true);
            window.removeEventListener('touchend', release, true);
            window.removeEventListener('touchcancel', release, true);
        };
        root.addEventListener('pointerdown', event => {
            cancel();
            held = false;
            const book = event.target.closest('[data-book-open]');
            if (!book || !event.isPrimary || event.button) return;
            start = { x: event.clientX, y: event.clientY };
            timer = window.setTimeout(() => {
                timer = 0;
                held = true;
                if (event.pointerType === 'touch') {
                    window.addEventListener('touchmove', swallow, { capture: true, passive: false });
                    window.addEventListener('touchend', release, { capture: true, passive: false });
                    window.addEventListener('touchcancel', release, true);
                }
                navigator.vibrate?.(15);
                onHold(book.dataset.bookOpen);
            }, HOLD_MS);
        });
        root.addEventListener('pointermove', event => {
            if (timer && Math.hypot(event.clientX - start.x, event.clientY - start.y) > HOLD_MOVE_PX) cancel();
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(type, cancel);
        // Telefonun kendi uzun basma menüsü açılmasın; farede sağ tık menüsü kalır.
        root.addEventListener('contextmenu', event => {
            if ((timer || held) && event.target.closest('[data-book-open]')) event.preventDefault();
        });
        root.addEventListener('click', event => {
            // Klavyeyle açılışta (detail 0) basılı tutma yoktur.
            if (!held || !event.detail || !event.target.closest('[data-book-open]')) return;
            held = false;
            event.preventDefault();
            event.stopPropagation();
        }, true);
    }

    function continueLabel(book, place) {
        if (!place.saved) return 'Okumaya başla';
        if (place.page && book.unit === 'sayfa') return `${place.page}. sayfadan devam et`;
        if (place.page && book.unit === 'bab') return `${place.page}. bölümden devam et`;
        return 'Kaldığınız yerden devam et';
    }

    function open(library, slug) {
        const listed = library.books.find(book => book.slug === slug);
        if (!listed || library.swallowPop) return;
        let book = listed;
        const root = node('div', 'book-menu');

        const resume = node('button', 'book-menu-resume');
        resume.type = 'button';
        resume.dataset.bookOpen = slug;
        const resumeText = node('span');
        resume.append(icon('fa-solid fa-play'), resumeText);
        root.append(resume);

        function row(symbol, label, onClick, chevron = true) {
            const button = node('button', 'book-menu-row');
            button.type = 'button';
            const text = node('span', '', label);
            button.append(icon(symbol), text);
            if (chevron) button.append(icon('fa-solid fa-chevron-right'));
            button.addEventListener('click', () => onClick(button, text));
            root.append(button);
            return button;
        }

        // Tesbihat'ta sayfa yoktur (beş vakit); vakitler fihristtedir.
        if (listed.unit !== 'vakit') addPageJump();
        row('fa-solid fa-list-ul', 'Fihrist', () => openDrawer('toc'));
        row('fa-regular fa-bookmark', 'İşaretler', () => openDrawer('bookmark'));
        row('fa-regular fa-comment', 'Notlar', () => openDrawer('note'));
        const favorite = row('', '', () => {
            try {
                library.showToast(toggleFavorite(slug) ? 'Sık kullanılanlara eklendi.' : 'Sık kullanılanlardan çıkarıldı.');
            } catch (_error) {
                library.showToast('Kaydedilemedi. Cihazın depolama alanını kontrol edin.');
            }
            drawFavorite();
            library.renderFavorites();
        }, false);
        favorite.classList.add('is-separate');
        drawFavorite();
        addShortcut();
        if (window.RoTaKipBookOffline.canDownload(slug)) addDownload();

        function drawFavorite() {
            const added = readFavorites().some(item => item.id === slug);
            favorite.firstElementChild.className = `${added ? 'fa-solid' : 'fa-regular'} fa-star`;
            favorite.children[1].textContent = added ? 'Sık kullanılanlardan çıkar' : 'Sık kullanılanlara ekle';
        }

        // Ana ekran kısayolu (shared/book-shortcut.js); desteklemeyen uygulama sürümünde ve web sitesinde satır görünmez.
        function addShortcut() {
            const shortcut = window.RoTaKipBookShortcut;
            const button = row('fa-solid fa-house-medical', 'Ana ekrana ekle', async () => {
                button.disabled = true;
                const requested = await shortcut.pin(listed);
                button.disabled = false;
                if (!requested) library.showToast('Kısayol eklenemedi. Lütfen tekrar deneyin.');
            }, false);
            button.hidden = true;
            shortcut.isSupported().then(supported => {
                button.hidden = !supported;
                if (supported) shortcut.preload();
            });
        }

        // İnternetsiz okuma: indir ya da sıradan çıkar (shared/book-downloads.js). İnen kitapta satır kalkar; indirilenler
        // Kitaplık'taki İndirmeler panelinden kaldırılır.
        function addDownload() {
            const downloads = window.RoTaKipBookDownloads;
            const busy = () => {
                const active = downloads.active();
                return active && downloads.covers(active.target, slug) ? active : null;
            };
            const button = row('', '', () => {
                if (busy()) return;
                if (downloads.isQueued(slug)) downloads.cancel(slug);
                else downloads.start(slug, listed.title);
            }, false);
            window.RoTaKipBookOffline.follow(button, () => {
                const active = busy();
                let [symbol, label] = ['fa-solid fa-download', downloads.withSize(navigator.onLine === false ? 'İnternet gelince indir' : 'Kitabı indir', slug)];
                if (active) label = active.removing ? 'Kaldırılıyor…' : `İndiriliyor %${active.percent}`;
                else if (downloads.isQueued(slug)) [symbol, label] = ['fa-regular fa-clock', downloads.active() || navigator.onLine ? 'Sırada · Vazgeç' : 'İnternet gelince inecek · Vazgeç'];
                button.hidden = !active && downloads.has(slug);
                button.firstElementChild.className = symbol;
                button.children[1].textContent = label;
            });
        }

        function addPageJump() {
            const { first, last } = library.pageRange(listed);
            const unit = listed.unit === 'bab' ? 'bölüm' : 'sayfa';
            const form = node('form', 'book-menu-jump');
            form.hidden = true;
            form.noValidate = true;
            const input = node('input');
            Object.assign(input, { type: 'number', inputMode: 'numeric', enterKeyHint: 'go', min: first, max: last, step: 1, required: true, placeholder: `${first}–${last}` });
            input.setAttribute('aria-label', `Gidilecek ${unit} (${first}–${last})`);
            const go = node('button', '', 'Git');
            go.type = 'submit';
            const error = node('p', '', `${first} ile ${last} arasında bir ${unit} yazın.`);
            error.setAttribute('role', 'alert');
            error.hidden = true;
            form.append(input, go, error);
            form.addEventListener('submit', event => {
                event.preventDefault();
                error.hidden = input.checkValidity();
                if (error.hidden) library.openBook(slug, { page: input.valueAsNumber });
                else input.focus();
            });
            input.addEventListener('input', () => { error.hidden = true; });
            const toggle = row('fa-solid fa-hashtag', listed.unit === 'bab' ? 'Bölüme git' : 'Sayfaya git', button => {
                form.hidden = !form.hidden;
                button.setAttribute('aria-expanded', String(!form.hidden));
                if (!form.hidden) input.focus();
            });
            toggle.setAttribute('aria-expanded', 'false');
            root.append(form);
        }

        async function openDrawer(tab) {
            try {
                book = await library.loadBook(slug);
            } catch (error) {
                console.warn('Kitap bilgisi alınamadı:', error);
                if (library.openSheet === sheet) library.showToast('Kitap bilgisi alınamadı. İnternet bağlantınızı kontrol edin.');
                return;
            }
            if (library.openSheet === sheet) showDrawer(library, book, tab);
        }

        const sheet = library.openLibrarySheet({ title: listed.title, subtitle: ' ', className: 'book-menu-sheet', content: root }, { over: true });
        const subtitle = sheet.element.querySelector('.rk-sheet-subtitle');
        sheet.element.querySelector('.rk-sheet-header').prepend(window.RoTaKipBookCover.create(listed, 'menu'));

        function drawPlace() {
            const place = library.placeOf(book);
            subtitle.textContent = place.label || place.meta;
            resumeText.textContent = continueLabel(book, place);
        }
        drawPlace();
        // Sure ve bölüm adları kitabın ayrıntısındadır; fihrist de böylece beklemeden açılır.
        library.loadBook(slug).then(loaded => {
            book = loaded;
            if (library.openSheet === sheet) drawPlace();
        }).catch(() => {});
    }

    // Okuyucudaki kitap menüsü (Fihrist, İşaretler, Notlar, Toplama), kitap açılmadan.
    function showDrawer(library, book, tab) {
        const toast = message => library.showToast(message);
        const reading = window.RoTaKipBookReading;
        const selection = window.RoTaKipBookSelection;
        const marks = reading.marks(() => book, toast);
        const place = library.placeOf(book);
        const host = node('div', 'library-drawer-host');
        const api = {
            host, toast,
            book: () => book,
            position: () => reading.position({ book, sure: place.sure, currentAyah: place.ayet || 1, currentPage: place.page, step: place.step }),
            mushafPageCount: library.pageRange(book).last,
            go: position => library.openBook(book.slug, position),
            goTo: item => library.openBook(item.slug, item.position),
            copy: text => selection.copy(text, toast),
            share: text => selection.share(text, toast),
            items: marks.items,
            save: marks.save,
            remove: id => marks.remove(id),
            allItems: marks.all,
            saveItem: marks.save,
            removeItem: item => marks.remove(item.id, item.slug),
            refresh() {},
            bookOf: slug => slug === book.slug ? book : library.books.find(item => item.slug === slug),
            openSheet: options => library.openLibrarySheet(options),
            closeDrawer: () => library.hideSheet(sheet, { stepBack: true })
        };
        api.collections = window.RoTaKipBookCollections.create(api);
        const drawer = window.RoTaKipBookDrawer.create(api);
        const sheet = {
            element: host,
            close() {
                // Kapsayıcı, kapanış animasyonu bitince kalkar.
                drawer.close(() => host.remove());
            }
        };
        host.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            api.closeDrawer();
        });
        library.trackSheet(sheet);
        document.body.append(host);
        drawer.open(tab);
    }

    window.RoTaKipBookMenu = { FAVORITES_KEY, open, bindHold, menuButton, favorites: readFavorites };
})();

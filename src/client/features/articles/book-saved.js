// "İşaretlerim", "Toplamalarım" ve "Lügat": ☰ menüsü ile Sayfam'daki kısayollardan
// (`/kitaplik?liste=isaretlerim|toplamalarim|lugat`) açılan paneller. İlk ikisi tüm kitaplardaki kayıtları bir arada gösterir. Kayıtlar okuyucudakilerle aynıdır
// (`rotakip:books:marks`, Toplama adları `rotakip:books:collections`); kayda dokunmak kitabı o yerde açar.
// Görünüm için kitap menüsünün (book-drawer.css) sınıfları yeniden kullanılır.
(function () {
    'use strict';

    // Adres parametresi → panel türü.
    const ROUTES = { isaretlerim: 'marks', toplamalarim: 'collections', lugat: 'glossary' };
    const KINDS = { bookmark: 'İşaret', highlight: 'Vurgu', note: 'Not' };
    const FILTERS = [['all', 'Tümü'], ['bookmark', 'İşaret'], ['note', 'Not'], ['highlight', 'Vurgu']];
    const EMPTY = {
        all: 'Henüz işaret, not veya vurgu eklemediniz. Kitap okurken bir metni seçerek ekleyebilirsiniz.',
        bookmark: 'Henüz işaret eklemediniz.',
        note: 'Henüz not eklemediniz.',
        highlight: 'Henüz vurgu eklemediniz.'
    };
    const TITLES = {
        marks: ['İşaretlerim', 'İşaret · Not · Vurgu'],
        collections: ['Toplamalarım', 'Kitaplardan biriktirdiğin alıntılar']
    };

    function node(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined) el.textContent = text;
        return el;
    }

    function icon(name) {
        const el = node('i', name);
        el.setAttribute('aria-hidden', 'true');
        return el;
    }

    function button(className, onClick, label = '', symbol = '') {
        const el = node('button', className);
        el.type = 'button';
        el.addEventListener('click', onClick);
        if (symbol) {
            el.setAttribute('aria-label', label);
            el.title = label;
            el.append(icon(symbol));
        } else if (label) el.textContent = label;
        return el;
    }

    function fold(value) {
        return String(value || '').toLocaleLowerCase('tr').normalize('NFD')
            .replace(/\p{M}|[’‘'ʼ]/gu, '').replaceAll('ı', 'i').trim();
    }

    function pageLabel(book, page) {
        if (book?.unit === 'vakit') return page + '. vakit';
        if (book?.unit === 'bab') return 'Bölüm ' + page;
        return 's. ' + page;
    }

    function locationText(book, position) {
        return [position.label, position.page && pageLabel(book, position.page)].filter(Boolean).join(' · ');
    }

    // Lügat: kitap açmadan kelime anlamı arama. Kısa sözlük hemen, geniş Risale lügatı yüklenince devreye girer.
    function openGlossary(library) {
        const toast = message => library.showToast(message);
        const selection = window.RoTaKipBookSelection;
        const dictionary = window.RoTaKipBookGlossary.browse();
        const root = node('div', 'book-drawer book-saved');
        const search = node('form', 'book-drawer-search');
        const input = node('input');
        Object.assign(input, { type: 'search', enterKeyHint: 'search', autocomplete: 'off', maxLength: 64, placeholder: 'Kelime ara' });
        input.setAttribute('aria-label', 'Kelime ara');
        search.append(icon('fa-solid fa-magnifying-glass'), input);
        const list = node('div', 'book-drawer-list');
        root.append(search, list);
        let chosen = null;
        let results = [];
        let loading = !dictionary.ready();

        function meaning(entry) {
            const text = [entry.word, entry.script, entry.definition].filter(Boolean).join('\n');
            const at = results.indexOf(entry);
            const card = node('article', 'book-saved-meaning');
            const head = node('div', 'book-saved-meaning-head');
            const title = node('div', 'book-saved-meaning-title');
            title.append(node('strong', '', entry.word));
            if (entry.script) {
                const script = node('span', '', entry.script);
                Object.assign(script, { dir: 'rtl', lang: 'ota' });
                title.append(script);
            }
            // Listedeki önceki / sonraki madde, menü ve kapat (listeye dön).
            const step = (label, symbol, offset) => {
                const target = results[at + offset];
                const item = button('', () => {
                    chosen = target;
                    draw();
                }, label, symbol);
                item.disabled = !target;
                return item;
            };
            const menu = node('div', 'book-saved-menu');
            menu.hidden = true;
            const toggle = button('', () => {
                menu.hidden = !menu.hidden;
                toggle.setAttribute('aria-expanded', String(!menu.hidden));
            }, 'Lügat işlemleri', 'fa-solid fa-ellipsis-vertical');
            toggle.setAttribute('aria-expanded', 'false');
            for (const [name, symbol, action] of [
                ['Kopyala', 'fa-regular fa-copy', () => selection.copy(text, toast)],
                ['Paylaş', 'fa-solid fa-share-nodes', () => selection.share(text, toast)]
            ]) {
                const item = button('', () => {
                    menu.hidden = true;
                    toggle.setAttribute('aria-expanded', 'false');
                    action();
                });
                item.append(icon(symbol), document.createTextNode(' ' + name));
                menu.append(item);
            }
            card.addEventListener('click', event => {
                if (!toggle.contains(event.target)) menu.hidden = true;
            });
            const controls = node('div', 'book-saved-meaning-actions');
            controls.append(step('Önceki madde', 'fa-solid fa-angle-up', -1), step('Sonraki madde', 'fa-solid fa-angle-down', 1),
                toggle, button('', () => {
                    chosen = null;
                    draw();
                }, 'Listeye dön', 'fa-solid fa-xmark'), menu);
            head.append(title, controls);
            card.append(head, node('p', '', entry.definition));
            return card;
        }

        function draw() {
            const value = input.value.trim();
            list.replaceChildren();
            if (chosen) {
                list.append(meaning(chosen));
                return;
            }
            results = [];
            if (!value) {
                list.append(node('p', 'book-drawer-empty', 'Anlamını öğrenmek istediğin kelimeyi yaz. Şapkalı ve noktalı harfleri yazman gerekmez.'));
                return;
            }
            const exact = dictionary.find(value);
            const found = dictionary.suggest(value);
            if (exact && !found.includes(exact)) found.unshift(exact);
            results = found;
            for (const entry of found) {
                const row = node('div', 'book-drawer-row');
                row.append(button('book-drawer-link', () => {
                    chosen = entry;
                    draw();
                }, entry.word));
                list.append(row);
            }
            if (!found.length) {
                list.append(node('p', 'book-drawer-empty', loading ? 'Risale-i Nur lügati yükleniyor…' : 'Bu kelime lügatte bulunamadı.'));
                const external = node('a', 'book-saved-external', 'TDK Sözlük’te ara ↗');
                Object.assign(external, {
                    href: 'https://sozluk.gov.tr/?ara=' + encodeURIComponent(value),
                    target: '_blank', rel: 'noopener noreferrer'
                });
                list.append(external);
            }
        }

        search.addEventListener('submit', event => {
            event.preventDefault();
            const entry = dictionary.find(input.value);
            if (entry) {
                chosen = entry;
                draw();
            }
            input.blur();
        });
        input.addEventListener('input', () => {
            chosen = null;
            draw();
        });
        const sheet = library.openLibrarySheet({ title: 'Lügat', subtitle: 'Kelime anlamı ara', className: 'book-saved-sheet', content: root });
        draw();
        if (loading) {
            dictionary.load().then(() => {
                loading = false;
                if (library.openSheet === sheet && !chosen) draw();
            });
        }
        return sheet;
    }

    function open(library, kind) {
        if (kind === 'glossary') return openGlossary(library);
        const mode = kind === 'collections' ? 'collections' : 'marks';
        const toast = message => library.showToast(message);
        const marks = window.RoTaKipBookReading.marks(() => ({ slug: '' }), toast);
        const selection = window.RoTaKipBookSelection;
        const bookOf = slug => library.books.find(book => book.slug === slug);
        const api = {
            toast,
            allItems: marks.all,
            saveItem: marks.save,
            removeItem: item => marks.remove(item.id, item.slug),
            refresh() {},
            bookOf,
            openSheet: options => library.openLibrarySheet(options),
            goTo: item => library.openBook(item.slug, item.position),
            copy: text => selection.copy(text, toast),
            share: text => selection.share(text, toast)
        };
        const collections = mode === 'collections' ? window.RoTaKipBookCollections.create(api) : null;

        const root = node('div', 'book-drawer book-saved');
        const list = node('div', 'book-drawer-list');
        const search = node('form', 'book-drawer-search');
        const input = node('input');
        Object.assign(input, { type: 'search', enterKeyHint: 'search', autocomplete: 'off', placeholder: 'Kayıtlarda ara' });
        input.setAttribute('aria-label', 'Kayıtlarda ara');
        search.append(icon('fa-solid fa-magnifying-glass'), input);
        search.addEventListener('submit', event => event.preventDefault());
        let filter = 'all';
        const tabs = [];
        if (mode === 'marks') {
            const tabList = node('div', 'book-drawer-tabs');
            tabList.setAttribute('role', 'tablist');
            tabList.setAttribute('aria-label', 'Kayıt türü');
            for (const [key, label] of FILTERS) {
                const tab = button('book-drawer-tab', () => {
                    filter = key;
                    draw();
                }, label);
                tab.setAttribute('role', 'tab');
                tab.dataset.savedFilter = key;
                tabs.push(tab);
                tabList.append(tab);
            }
            root.append(tabList);
        }
        root.append(search, list);

        function recordCard(item, redraw) {
            const book = bookOf(item.slug);
            const where = locationText(book, item.position);
            const title = book?.title || item.bookTitle || '';
            const record = node('div', 'book-drawer-record');
            const link = button('book-drawer-link', () => api.goTo(item));
            const caption = node('small', '', [KINDS[item.type], title, where].filter(Boolean).join(' · '));
            if (item.type === 'highlight' && /^#[a-f0-9]{6}$/i.test(item.color)) {
                caption.style.borderInlineStart = '5px solid ' + item.color;
            }
            link.append(caption);
            if (item.text) link.append(node('span', '', item.text));
            if (item.note) link.append(node('strong', '', item.note));
            const actions = node('div', 'book-drawer-actions');
            const value = [item.text, item.note, [title, where].filter(Boolean).join(' · ')].filter(Boolean).join('\n\n');
            const reset = () => actions.replaceChildren(...buttons);
            const buttons = [
                button('', () => api.copy(value), 'Kopyala', 'fa-regular fa-copy'),
                button('', () => api.share(value), 'Paylaş', 'fa-solid fa-share-nodes')
            ];
            if (item.type === 'note') {
                buttons.push(button('', () => {
                    const editor = node('textarea');
                    Object.assign(editor, { value: item.note || '', maxLength: 2000, rows: 3 });
                    editor.setAttribute('aria-label', 'Notu düzenle');
                    actions.replaceChildren(editor, button('', reset, 'Vazgeç'), button('', () => {
                        const note = editor.value.trim();
                        if (!note) return toast('Not boş olamaz.');
                        if (marks.save({ ...item, note })) redraw();
                    }, 'Kaydet'));
                    editor.focus();
                }, 'Notu düzenle', 'fa-solid fa-pen'));
            }
            buttons.push(button('book-drawer-delete', () => {
                actions.replaceChildren(button('', reset, 'Vazgeç'), button('book-drawer-delete', () => {
                    if (api.removeItem(item)) redraw();
                }, 'Kaydı sil'));
            }, 'Sil', 'fa-regular fa-trash-can'));
            reset();
            record.append(link, actions);
            return record;
        }

        function redraw() {
            const top = list.scrollTop;
            draw();
            list.scrollTop = top;
        }

        function draw() {
            const query = fold(input.value);
            list.replaceChildren();
            if (mode === 'collections') {
                collections.render(list, query, redraw);
                if (!list.childElementCount) list.append(node('p', 'book-drawer-empty', query ? 'Sonuç bulunamadı.' : 'Henüz toplamanız yok.'));
                return;
            }
            for (const tab of tabs) {
                const selected = tab.dataset.savedFilter === filter;
                tab.setAttribute('aria-selected', String(selected));
                tab.tabIndex = selected ? 0 : -1;
            }
            const items = marks.all()
                .filter(item => KINDS[item.type] && (filter === 'all' || item.type === filter))
                .sort((a, b) => (b.at || 0) - (a.at || 0));
            for (const item of items) {
                const book = bookOf(item.slug);
                const where = locationText(book, item.position);
                if (!fold([KINDS[item.type], book?.title || item.bookTitle, where, item.text, item.note].join(' ')).includes(query)) continue;
                list.append(recordCard(item, redraw));
            }
            if (!list.childElementCount) list.append(node('p', 'book-drawer-empty', query ? 'Sonuç bulunamadı.' : EMPTY[filter]));
        }

        input.addEventListener('input', draw);
        const [title, subtitle] = TITLES[mode];
        const sheet = library.openLibrarySheet({ title, subtitle, className: 'book-saved-sheet', content: root });
        draw();
        // Kitap adları kitap listesinden gelir; liste henüz yoksa gelince yeniden çizilir.
        if (!library.books.length) {
            library.loadList().then(() => {
                if (library.openSheet === sheet) redraw();
            }).catch(() => {});
        }
        return sheet;
    }

    window.RoTaKipBookSaved = { open, ROUTES };
})();

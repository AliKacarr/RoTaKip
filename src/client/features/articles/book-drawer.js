(function () {
    'use strict';

    const tabs = [
        ['toc', 'Fihrist', 'fa-solid fa-list-ul'],
        ['bookmark', 'İşaretler', 'fa-regular fa-bookmark'],
        ['note', 'Notlar', 'fa-regular fa-comment'],
        ['collection', 'Toplama', 'fa-solid fa-layer-group']
    ];
    const kinds = { bookmark: 'İşaret', highlight: 'Vurgu', note: 'Not', collection: 'Alıntı' };
    const empty = {
        toc: 'Bu kitapta fihrist yok. Sayfa numarası yazarak ilerleyebilirsiniz.',
        bookmark: 'Bu kitapta henüz işaret veya vurgu yok.',
        note: 'Bu kitaba henüz not eklemediniz.',
        collection: 'Bir metin seçip Toplama’ya ekleyerek alıntılarınızı burada biriktirebilirsiniz.'
    };

    // book-drawer.css kapanış animasyonunun süresi.
    const LEAVE_MS = 180;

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
        el.onclick = onClick;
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
        if (book.unit === 'vakit') return page + '. vakit';
        if (book.unit === 'bab') return 'Bölüm ' + page;
        return 's. ' + page;
    }

    function locationText(book, position, uppercase = false) {
        const label = position.label || '';
        const page = position.page && pageLabel(book, position.page);
        return [uppercase ? label.toLocaleUpperCase('tr') : label, page].filter(Boolean).join(' · ');
    }

    // Başlıklardaki blok numarası sıfırdan, okuma adımı birden başlar.
    function tocRows(book, juzMode) {
        const toc = book.toc || [];
        if (book.kind !== 'kuran') return toc.map(entry => {
            const target = { page: entry.page };
            if (Number.isInteger(entry.block)) target.step = entry.block + 1;
            return { title: entry.title, depth: Math.max(0, (entry.level || 1) - 1), target };
        });
        if (juzMode) return book.juzs.map(entry => ({
            title: entry.index + '. Cüz',
            detail: [toc.find(sure => sure.index === entry.sure)?.title, entry.ayet + '. ayet'].filter(Boolean).join(' · '),
            index: entry.index, target: { sure: entry.sure, ayet: entry.ayet }
        }));
        return toc.map(entry => ({
            title: entry.index + '. ' + entry.title,
            detail: [entry.revelation, entry.ayahCount && entry.ayahCount + ' ayet'].filter(Boolean).join(' · '),
            arabic: entry.arabicTitle, index: entry.index, target: { sure: entry.index, ayet: 1 }
        }));
    }

    function currentRow(rows, position) {
        // Aynı basılı sayfada birden fazla alt başlık başlayabilir.
        const exact = rows.findLast(({ target, title }) => target.page === position.page
            && !target.sure && !target.step && position.label?.endsWith(title));
        if (exact && !position.step) return exact;
        return rows.findLast(({ target }) => {
            if (target.sure) return target.sure < position.sure
                || (target.sure === position.sure && target.ayet <= (position.ayet || 1));
            return target.page < position.page
                || (target.page === position.page && (target.step || 0) <= (position.step || 1));
        });
    }

    // Sayfa araması, üzerinde başlık olmayan bir sayfaya da gitmeli.
    function searchPage(book, query, mushafPageCount) {
        if (!/^\d+$/.test(query)) return null;
        const page = Number(query);
        const kuran = book.kind === 'kuran';
        const first = kuran ? 1 : book.firstPage;
        const last = kuran ? mushafPageCount : book.lastPage;
        return page >= first && page <= last ? page : null;
    }

    // Kitap menüsü ve kitaplık panellerindeki (İşaretlerim, Toplamalarım, Lügat) arama kutusu. Tarayıcının
    // temizleme düğmesi yerine kendi çarpı düğmemiz kullanılır; kutu boşken CSS ile gizlenir (:placeholder-shown),
    // böylece değer koddan silindiğinde de kendiliğinden kaybolur. Temizleyince `input` olayı yayılır.
    function searchBox(options = {}) {
        const form = node('form', 'book-drawer-search');
        const input = node('input');
        Object.assign(input, { type: 'search', autocomplete: 'off', placeholder: ' ', ...options });
        if (options.placeholder) input.setAttribute('aria-label', options.placeholder);
        const clear = button('book-drawer-search-clear', () => {
            input.value = '';
            input.focus();
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }, 'Aramayı temizle', 'fa-solid fa-xmark');
        // Dokunurken kutu odağını kaybetmesin (klavye kapanıp yeniden açılmasın).
        clear.addEventListener('mousedown', event => event.preventDefault());
        form.append(icon('fa-solid fa-magnifying-glass'), input, clear);
        return { form, input };
    }

    function create(api) {
        const overlay = node('div', 'book-drawer');
        const panel = node('div', 'book-drawer-panel');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-label', 'Kitap menüsü');
        const heading = node('div', 'book-drawer-heading');
        const title = node('span');
        const position = node('strong');
        heading.append(title, position, button('book-drawer-close', () => api.closeDrawer(), 'Kapat', 'fa-solid fa-xmark'));
        const tabList = node('div', 'book-drawer-tabs');
        tabList.setAttribute('role', 'tablist');
        tabList.setAttribute('aria-label', 'Kitap bölümleri ve kayıtlar');
        const content = node('div', 'book-drawer-content');
        content.id = 'libraryReaderDrawerBody';
        content.setAttribute('role', 'tabpanel');
        const modes = node('div', 'book-drawer-modes');
        const { form: search, input } = searchBox({ enterKeyHint: 'go' });
        const list = node('div', 'book-drawer-list');
        content.append(modes, search, list);
        panel.append(heading, tabList, content);
        // Kitaplık'taki kitap panelinden açılınca (book-menu.js) kapatılacak kitap yoktur.
        if (api.closeBook) {
            const exit = button('book-drawer-exit', api.closeBook);
            exit.append(icon('fa-solid fa-arrow-right-from-bracket'), node('span', '', 'Kitabı Kapat'));
            panel.append(exit);
        }
        overlay.append(panel);
        let opener, book, here, activeTab, juzMode, finishClose;

        const controls = tabs.map(([key, label, symbol]) => {
            const tab = button('book-drawer-tab', () => select(key));
            tab.id = 'libraryReaderTab-' + key;
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-controls', content.id);
            tab.append(icon(symbol), node('span', '', label));
            tabList.append(tab);
            return tab;
        });
        tabList.onkeydown = event => {
            const index = controls.indexOf(event.target);
            const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: controls.length - 1 }[event.key];
            if (!Number.isInteger(next)) return;
            event.preventDefault();
            controls[(next + controls.length) % controls.length].click();
        };
        // Escape ve Android geri tuşunu okuyucunun ortak geçmiş yönetimi karşılar.
        overlay.onclick = event => {
            event.stopPropagation();
            if (event.target === overlay) api.closeDrawer();
        };
        overlay.onkeydown = event => {
            if (event.key !== 'Tab') return;
            const focusable = [...panel.querySelectorAll('button,input,textarea')].filter(el => el.tabIndex >= 0 && el.getClientRects().length);
            const last = focusable.at(-1);
            const first = focusable[0];
            if (event.target !== (event.shiftKey ? first : last)) return;
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
        };
        input.oninput = () => render();
        search.onsubmit = event => {
            event.preventDefault();
            if (input.value.trim()) list.querySelector('.book-drawer-link:not([data-context])')?.click();
        };

        for (const [juz, label] of [[false, 'Sureler'], [true, 'Cüzler']]) {
            modes.append(button('book-drawer-mode', () => {
                juzMode = juz;
                render(true);
            }, label));
        }

        function select(key) {
            activeTab = key;
            controls.forEach((control, index) => {
                const selected = tabs[index][0] === key;
                control.tabIndex = selected ? 0 : -1;
                control.setAttribute('aria-selected', String(selected));
                if (selected) {
                    content.setAttribute('aria-labelledby', control.id);
                    control.focus({ preventScroll: true });
                }
            });
            modes.hidden = key !== 'toc' || !book.juzs?.length;
            input.value = '';
            input.placeholder = key !== 'toc' ? 'Kayıtlarda ara' : book.unit === 'bab' || book.unit === 'vakit'
                ? 'Başlık veya bölüm no' : 'Başlık veya sayfa no';
            input.setAttribute('aria-label', input.placeholder);
            render(true);
        }

        function rowElement(entry, current) {
            const row = node('div', 'book-drawer-row');
            const link = button('book-drawer-link', () => api.go(entry.target));
            const text = node('span', 'book-drawer-title', entry.title);
            if (entry.detail) text.append(node('small', '', entry.detail));
            link.append(text);
            if (entry.arabic) {
                const arabic = node('span', 'book-drawer-arabic', entry.arabic);
                arabic.dir = 'rtl';
                arabic.lang = 'ar';
                link.append(arabic);
            }
            if (entry === current) link.setAttribute('aria-current', 'location');
            row.append(link);
            return row;
        }

        function renderToc(query) {
            const page = searchPage(book, query, api.mushafPageCount);
            if (page) {
                const label = book.unit === 'sayfa' || book.kind === 'kuran' ? 'Sayfa ' + page : pageLabel(book, page);
                const jump = button('book-drawer-link book-drawer-jump', () => api.go({ page }), label);
                jump.append(icon('fa-solid fa-arrow-right'));
                list.append(jump);
            }
            const rows = tocRows(book, juzMode);
            const current = currentRow(rows, here);
            // Fihrist kademeli olabilir (Söz › Mebhas › Nokta): her kayıt kendinden önceki sığ kaydın altına girer.
            const tree = [];
            const stack = [];
            for (const entry of rows) {
                const item = { entry, children: [] };
                stack.length = Math.min(stack.length, entry.depth || 0);
                (stack.at(-1)?.children || tree).push(item);
                stack.push(item);
            }
            const matches = entry => /^\d+$/.test(query)
                ? entry.index === Number(query) || entry.target.page === Number(query)
                : fold([entry.title, entry.detail, entry.arabic].join(' ')).includes(query);
            // Eşleşen başlığın bütün altı görünür; eşleşmeyen başlık yalnızca eşleşen alt başlığı için kalır.
            const filter = ({ entry, children }) => {
                if (!query || matches(entry)) return { entry, children };
                const visible = children.map(filter).filter(Boolean);
                return visible.length ? { entry, children: visible, context: true } : null;
            };
            const holds = item => item.entry === current || item.children.some(holds);
            const append = (items, parent, depth) => {
                for (const item of items) {
                    const row = rowElement(item.entry, current);
                    row.style.setProperty('--toc-depth', String(depth));
                    if (item.context) row.firstElementChild.dataset.context = '';
                    parent.append(row);
                    if (!item.children.length) continue;
                    const sublist = node('div', 'book-drawer-children');
                    const toggle = button('book-drawer-toggle', () => expand(sublist.hidden),
                        item.entry.title + ' alt başlıkları', 'fa-solid fa-chevron-right');
                    function expand(expanded) {
                        sublist.hidden = !expanded;
                        toggle.setAttribute('aria-expanded', String(expanded));
                    }
                    expand(Boolean(query) || holds(item));
                    row.append(toggle);
                    append(item.children, sublist, depth + 1);
                    parent.append(sublist);
                }
            };
            append(tree.map(filter).filter(Boolean), list, 0);
        }

        function renderRecords(query) {
            for (const item of api.items()) {
                if (item.type !== activeTab && !(activeTab === 'bookmark' && item.type === 'highlight')) continue;
                const where = locationText(book, item.position);
                const label = [kinds[item.type], where].filter(Boolean).join(' · ');
                if (!fold([label, item.text, item.note].join(' ')).includes(query)) continue;
                const record = node('div', 'book-drawer-record');
                const link = button('book-drawer-link', () => api.go(item.position));
                const caption = node('small', '', label);
                if (item.type === 'highlight' && /^#[a-f0-9]{6}$/i.test(item.color)) {
                    caption.style.borderInlineStart = '5px solid ' + item.color;
                }
                link.append(caption);
                if (item.text) link.append(node('span', '', item.text));
                if (item.note) link.append(node('strong', '', item.note));
                const actions = node('div', 'book-drawer-actions');
                const value = [item.text, item.note, [book.title, where].filter(Boolean).join(' · ')].filter(Boolean).join('\n\n');
                const reset = () => actions.replaceChildren(...buttons);
                const buttons = [
                    button('', () => api.copy(value), 'Kopyala', 'fa-regular fa-copy'),
                    button('', () => api.share(value), 'Paylaş', 'fa-solid fa-share-nodes')
                ];
                if (item.type === 'note') buttons.push(button('', () => {
                    const editor = node('textarea');
                    Object.assign(editor, { value: item.note || '', maxLength: 2000, rows: 3 });
                    editor.setAttribute('aria-label', 'Notu düzenle');
                    actions.replaceChildren(editor, button('', reset, 'Vazgeç'), button('', () => {
                        const note = editor.value.trim();
                        if (!note) return api.toast('Not boş olamaz.');
                        if (api.save({ ...item, note })) refreshRecords();
                    }, 'Kaydet'));
                    editor.focus();
                }, 'Notu düzenle', 'fa-solid fa-pen'));
                buttons.push(button('book-drawer-delete', () => {
                    actions.replaceChildren(button('', reset, 'Vazgeç'), button('book-drawer-delete', () => {
                        if (api.remove(item.id)) refreshRecords();
                    }, 'Kaydı sil'));
                }, 'Sil', 'fa-regular fa-trash-can'));
                reset();
                record.append(link, actions);
                list.append(record);
            }
        }

        function refreshRecords() {
            const top = list.scrollTop;
            render();
            list.scrollTop = top;
            controls.find(tab => tab.tabIndex === 0)?.focus({ preventScroll: true });
        }

        function render(center = false) {
            const query = fold(input.value);
            list.replaceChildren();
            if (activeTab === 'toc') {
                modes.children[0].setAttribute('aria-pressed', String(!juzMode));
                modes.children[1].setAttribute('aria-pressed', String(juzMode));
                renderToc(query);
            } else if (activeTab === 'collection') {
                api.collections.render(list, query, () => {
                    const top = list.scrollTop;
                    render();
                    list.scrollTop = top;
                });
            } else renderRecords(query);
            if (!list.childElementCount) list.append(node('p', 'book-drawer-empty', query ? 'Sonuç bulunamadı.' : empty[activeTab]));
            list.scrollTop = 0;
            const current = center && !query && list.querySelector('[aria-current]');
            if (current) list.scrollTop = current.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
        }

        function open(tab = 'toc') {
            book = api.book();
            if (!book) return;
            // Kapanış animasyonu sürerken yeniden açılırsa önce o kapanış tamamlanır.
            finishClose?.();
            if (!overlay.isConnected) opener = document.activeElement;
            here = api.position();
            title.textContent = book.title.toLocaleUpperCase('tr');
            position.textContent = locationText(book, here, true);
            juzMode = false;
            api.collections.reset();
            api.host.append(overlay);
            select(tabs.some(([key]) => key === tab) ? tab : 'toc');
        }

        // Panel sola kayarak çıkar; `onClosed` panel gerçekten kaldırılınca çağrılır.
        function close(onClosed) {
            if (!overlay.isConnected || finishClose) return;
            opener?.focus({ preventScroll: true });
            opener = null;
            let timer = 0;
            finishClose = () => {
                window.clearTimeout?.(timer);
                finishClose = null;
                overlay.remove();
                overlay.className = 'book-drawer';
                list.replaceChildren();
                input.value = '';
                onClosed?.();
            };
            if (!window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
                finishClose();
                return;
            }
            overlay.className = 'book-drawer is-closing';
            timer = window.setTimeout(finishClose, LEAVE_MS);
        }

        return { open, close, isOpen: () => overlay.isConnected && !finishClose };
    }

    window.RoTaKipBookDrawer = { create, searchBox };
})();

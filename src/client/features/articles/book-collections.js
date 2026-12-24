// Toplama: farklı kitaplardan seçilen metinleri bir konu altında biriktirir.
// Toplamaların adları `rotakip:books:collections` anahtarında, parçalar ise diğer işaretlerle birlikte
// `rotakip:books:marks` içinde `type: 'collection'` kaydı olarak durur. Bir parça birden çok toplamaya
// girebilir (`collections: [id]`). `collections` alanı olmayan eski kayıtlar "Genel" toplamada görünür.
(function () {
    'use strict';

    const KEY = 'rotakip:books:collections';
    const MAX_COLLECTIONS = 100;
    const MAX_NAME = 40;
    const MAX_BYTES = 48 * 1024;
    const GENERAL = 'genel';

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function icon(name) {
        const node = element('i', name);
        node.setAttribute('aria-hidden', 'true');
        return node;
    }

    function button(className, onClick, label = '', symbol = '') {
        const node = element('button', className);
        node.type = 'button';
        node.addEventListener('click', onClick);
        if (symbol) {
            node.setAttribute('aria-label', label);
            node.title = label;
            node.append(icon(symbol));
        } else if (label) node.textContent = label;
        return node;
    }

    function fold(value) {
        return String(value || '').toLocaleLowerCase('tr').normalize('NFD')
            .replace(/\p{M}|[’‘'ʼ]/gu, '').replaceAll('ı', 'i').trim();
    }

    function questionButton(onClick) {
        const node = element('button', 'book-collect-question', '?');
        node.type = 'button';
        node.title = 'Toplama nedir?';
        node.setAttribute('aria-label', 'Toplama nedir?');
        node.addEventListener('click', onClick);
        return node;
    }

    function newId() {
        return window.crypto.randomUUID?.() || Array.from(window.crypto.getRandomValues(new Uint32Array(4))).join('-');
    }

    function same(a, b) {
        return a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');
    }

    function readList() {
        try {
            const list = JSON.parse(window.localStorage.getItem(KEY) || 'null');
            return Array.isArray(list) ? list.filter(item => typeof item?.id === 'string' && typeof item.name === 'string') : [];
        } catch (_error) {
            return [];
        }
    }

    // Toplama adları; ad çakışması aynı toplamaya döner, böylece aynı konu iki kez açılmaz.
    function names(toast) {
        function write(list) {
            try {
                const json = JSON.stringify(list);
                if (new TextEncoder().encode(json).length > MAX_BYTES) {
                    toast('Toplama sayısı sınıra ulaştı.');
                    return false;
                }
                window.localStorage.setItem(KEY, json);
                return true;
            } catch (_error) {
                toast('Toplama saklanamadı. Cihazın depolama alanını kontrol edin.');
                return false;
            }
        }
        function clean(name) {
            const value = String(name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
            if (!value) toast('Toplamaya bir ad yazın.');
            return value;
        }
        return {
            list: readList,
            add(name) {
                const value = clean(name);
                if (!value) return null;
                const list = readList();
                const found = list.find(item => same(item.name, value));
                if (found) return found;
                if (list.length >= MAX_COLLECTIONS) {
                    toast('Toplama sayısı sınıra ulaştı.');
                    return null;
                }
                const record = { id: newId(), name: value, at: Date.now() };
                return write([...list, record]) ? record : null;
            },
            rename(id, name) {
                const value = clean(name);
                if (!value) return false;
                const list = readList();
                if (list.some(item => item.id !== id && same(item.name, value))) {
                    toast('Bu adda bir toplama zaten var.');
                    return false;
                }
                return write(list.map(item => item.id === id ? { ...item, name: value } : item));
            },
            remove: id => write(readList().filter(item => item.id !== id))
        };
    }

    function create(api) {
        const store = names(api.toast);
        const state = { openId: null, creating: false, renaming: false, menu: false, confirm: false, help: false };

        function pieces() {
            return api.allItems().filter(item => item.type === 'collection');
        }

        // Silinmiş (başka cihazda kaldırılmış) toplamalara bağlı parçalar da "Genel"de kalır.
        function idsOf(item, known) {
            const ids = (Array.isArray(item.collections) ? item.collections : []).filter(id => known.has(id));
            return ids.length ? ids : [GENERAL];
        }

        function overview() {
            const defs = store.list();
            const known = new Set(defs.map(item => item.id));
            const all = pieces();
            const rows = defs.map(item => ({ ...item, items: [] }));
            const general = { id: GENERAL, name: 'Genel', virtual: true, items: [] };
            for (const piece of all) {
                for (const id of idsOf(piece, known)) {
                    (id === GENERAL ? general : rows.find(row => row.id === id)).items.push(piece);
                }
            }
            if (general.items.length) rows.unshift(general);
            return { rows, known };
        }

        function where(item) {
            const book = api.bookOf(item.slug);
            const position = item.position || {};
            let page = '';
            if (position.page) {
                page = book?.unit === 'vakit' ? position.page + '. vakit' : book?.unit === 'bab' ? 'Bölüm ' + position.page : 's. ' + position.page;
            }
            return [item.bookTitle || book?.title, position.sure ? position.label : page || position.label].filter(Boolean).join(' · ');
        }

        function plain(item) {
            return [`“${item.text}”`, item.note, '— ' + where(item)].filter(Boolean).join('\n');
        }

        function countLabel(count) {
            return count + ' parça';
        }

        function detach(item, id, known) {
            const rest = idsOf(item, known).filter(value => value !== id && value !== GENERAL);
            return rest.length ? api.saveItem({ ...item, collections: rest }) : api.removeItem(item);
        }

        function help(onDone, label) {
            const root = element('div', 'book-collect-help');
            root.append(element('p', 'book-collect-lead',
                'Toplama, farklı kitaplardan seçtiğiniz metinleri bir konu altında biriktirir. Sonra hepsini bir arada, sırayla okursunuz.'));
            const demo = element('div', 'book-collect-demo');
            demo.setAttribute('aria-hidden', 'true');
            for (const [text, source] of [['…cesaretin dahi menbaı, imandır…', 'Sözler 22'], ['…kader her şeye bakar…', 'Mektubat 45']]) {
                const card = element('span', 'book-collect-note');
                card.append(element('span', '', text), element('small', '', source));
                demo.append(card);
            }
            demo.append(icon('fa-solid fa-arrow-right'));
            const stack = element('span', 'book-collect-stack');
            stack.append(element('b', '', 'Kader'), element('small', '', '5 parça'));
            demo.append(stack);
            root.append(demo);
            const steps = element('ol', 'book-collect-steps');
            for (const [title, detail] of [
                ['Metni seçin', 'Toplamaya girecek parçayı kitapta seçin, Tümü › Toplama’ya dokunun.'],
                ['Toplamayı seçin ya da yenisini açın', 'Bir metin birden çok toplamaya girebilir.'],
                ['İsterseniz not ekleyin ve kaydedin', 'Not yalnız bu parçaya aittir.']
            ]) {
                const step = element('li');
                step.append(element('strong', '', title), element('span', '', detail));
                steps.append(step);
            }
            root.append(steps,
                element('p', 'book-collect-foot', 'Toplamalarınızı kitap menüsünde Toplama sekmesinde bulursunuz.'),
                button('book-collect-primary', onDone, label));
            return root;
        }

        // ---------- Metin seçince açılan "Toplamaya ekle" paneli ----------

        function open(quote, existing) {
            if (window.RoTaKipAuthGate?.requireAccount('Toplamaya metin eklemek') === false) return;
            const initial = new Set((existing?.collections || []).filter(id => store.list().some(item => item.id === id)));
            const selected = initial;
            let creating = false;
            let helping = false;
            let noting = Boolean(existing?.note);
            const content = element('div', 'book-collect');
            const note = element('textarea', 'book-collect-note-field');
            note.rows = 3;
            note.maxLength = 1000;
            note.placeholder = 'Bu parçaya notunuz…';
            note.setAttribute('aria-label', 'Parça notu');
            note.value = existing?.note || '';
            const sheet = api.openSheet({
                title: 'Toplamaya ekle',
                className: 'book-collect-sheet',
                backdropClassName: 'book-collect-backdrop',
                content
            });
            const heading = sheet.element.querySelector('.rk-sheet-title');
            const question = questionButton(() => {
                helping = !helping;
                draw();
            });
            sheet.element.querySelector('.rk-sheet-header').insertBefore(question, sheet.element.querySelector('.rk-sheet-close'));

            function save() {
                const record = {
                    ...existing, ...quote, type: 'collection', collections: [...selected],
                    bookTitle: api.book().title, note: note.value.trim()
                };
                if (!record.note) delete record.note;
                if (!api.saveItem(record)) return;
                sheet.close();
                api.refresh();
                api.toast(existing ? 'Toplama güncellendi.' : 'Alıntı toplamaya eklendi.');
            }

            function leave() {
                if (!api.removeItem(existing)) return;
                sheet.close();
                api.refresh();
                api.toast('Alıntı toplamadan çıkarıldı.');
            }

            function chips() {
                const row = element('div', 'book-collect-chips');
                for (const item of store.list()) {
                    const chip = button('book-collect-chip', () => {
                        if (!selected.delete(item.id)) selected.add(item.id);
                        draw();
                    }, item.name);
                    chip.setAttribute('aria-pressed', String(selected.has(item.id)));
                    row.append(chip);
                }
                if (!creating) {
                    row.append(button('book-collect-chip is-new', () => {
                        creating = true;
                        draw();
                    }, '+ Yeni toplama'));
                    return row;
                }
                const form = element('form', 'book-collect-new');
                const field = element('input');
                Object.assign(field, { type: 'text', maxLength: MAX_NAME, placeholder: 'Toplama adı', enterKeyHint: 'done', autocomplete: 'off' });
                field.setAttribute('aria-label', 'Yeni toplama adı');
                field.dataset.autofocus = '';
                const submit = element('button', 'book-collect-add', 'Ekle');
                submit.type = 'submit';
                form.append(field, submit, button('book-collect-cancel', () => {
                    creating = false;
                    draw();
                }, 'İptal'));
                form.addEventListener('submit', event => {
                    event.preventDefault();
                    const created = store.add(field.value);
                    if (!created) return field.focus();
                    selected.add(created.id);
                    creating = false;
                    draw();
                });
                row.append(form);
                window.requestAnimationFrame(() => field.focus({ preventScroll: true }));
                return row;
            }

            function draw() {
                heading.textContent = helping ? 'Toplama nedir?' : 'Toplamaya ekle';
                question.hidden = helping;
                if (helping) {
                    content.replaceChildren(help(() => {
                        helping = false;
                        draw();
                    }, 'Anladım, devam et'));
                    return;
                }
                const card = element('div', 'book-collect-quote');
                card.append(element('p', '', '“' + quote.text + '”'),
                    element('small', '', where({ slug: api.book().slug, position: quote.position })));
                const label = element('p', 'book-collect-label', 'Hangi toplamaya?');
                label.append(element('small', '', 'birden fazla seçilebilir'));
                content.replaceChildren(card, label, chips());
                if (noting) {
                    content.append(note);
                } else {
                    content.append(button('book-collect-link', () => {
                        noting = true;
                        draw();
                        note.focus({ preventScroll: true });
                    }, '+ Bu parçaya not ekle (isteğe bağlı)'));
                }
                const actions = element('div', 'book-collect-actions');
                const primary = button('book-collect-primary', save, selected.size ? (existing ? 'Kaydet' : 'Toplamaya ekle') : 'Toplama seç');
                primary.disabled = !selected.size;
                actions.append(button('book-collect-secondary', () => sheet.close(), 'Vazgeç'), primary);
                content.append(actions);
                if (existing) content.append(button('book-collect-remove', leave, 'Toplamadan çıkar'));
            }

            draw();
        }

        // ---------- Kitap menüsündeki Toplama sekmesi ----------

        function createRow(redraw) {
            const form = element('form', 'book-collect-new');
            const field = element('input');
            Object.assign(field, { type: 'text', maxLength: MAX_NAME, placeholder: 'Toplama adı', enterKeyHint: 'done', autocomplete: 'off' });
            field.setAttribute('aria-label', 'Yeni toplama adı');
            const submit = element('button', 'book-collect-add', 'Ekle');
            submit.type = 'submit';
            form.append(field, submit, button('book-collect-cancel', () => {
                state.creating = false;
                redraw();
            }, 'İptal'));
            form.addEventListener('submit', event => {
                event.preventDefault();
                const created = store.add(field.value);
                if (!created) return field.focus();
                state.creating = false;
                state.openId = created.id;
                redraw();
            });
            window.requestAnimationFrame(() => field.focus({ preventScroll: true }));
            return form;
        }

        function renderOverview(list, query, redraw) {
            const bar = element('div', 'book-collect-bar');
            if (state.creating) bar.append(createRow(redraw));
            else {
                const create = button('book-collect-create', () => {
                    if (window.RoTaKipAuthGate?.requireAccount('Toplama oluşturmak') === false) return;
                    state.creating = true;
                    redraw();
                });
                create.append(icon('fa-solid fa-plus'), document.createTextNode(' Yeni toplama'));
                bar.append(create, questionButton(() => {
                    state.help = !state.help;
                    redraw();
                }));
            }
            list.append(bar);
            if (state.help) {
                list.append(help(() => {
                    state.help = false;
                    redraw();
                }, 'Anladım'));
                return;
            }
            const { rows } = overview();
            const shown = rows.filter(row => !query || fold(row.name).includes(query));
            if (!shown.length) {
                list.append(element('p', 'book-drawer-empty', query ? 'Sonuç bulunamadı.'
                    : 'Henüz toplamanız yok. Bir metin seçip Tümü › Toplama’ya dokunun.'));
                return;
            }
            for (const row of shown) {
                const open = button('book-drawer-link book-collect-row', () => {
                    state.openId = row.id;
                    redraw();
                });
                const cover = element('span', 'book-collect-cover');
                cover.setAttribute('aria-hidden', 'true');
                const text = element('span', 'book-drawer-title', row.name);
                text.append(element('small', '', countLabel(row.items.length)));
                open.append(cover, text, icon('fa-solid fa-chevron-right'));
                const wrapper = element('div', 'book-drawer-row');
                wrapper.append(open);
                list.append(wrapper);
            }
        }

        function pieceCard(item, index, row, known, redraw) {
            const card = element('div', 'book-collect-piece');
            const link = button('book-drawer-link book-collect-card', () => api.goTo(item));
            link.append(element('span', 'book-collect-no', String(index + 1)), element('span', 'book-collect-text', item.text),
                element('small', '', where(item)));
            if (item.note) link.append(element('strong', '', item.note));
            const actions = element('div', 'book-drawer-actions');
            const reset = () => actions.replaceChildren(...buttons);
            const buttons = [
                button('', () => api.copy(plain(item)), 'Kopyala', 'fa-regular fa-copy'),
                button('', () => api.share(plain(item)), 'Paylaş', 'fa-solid fa-share-nodes'),
                button('', () => {
                    const editor = element('textarea');
                    Object.assign(editor, { value: item.note || '', maxLength: 1000, rows: 3 });
                    editor.setAttribute('aria-label', 'Parça notu');
                    actions.replaceChildren(editor, button('', reset, 'Vazgeç'), button('', () => {
                        const value = editor.value.trim();
                        const next = { ...item };
                        if (value) next.note = value;
                        else delete next.note;
                        if (api.saveItem(next)) redraw();
                    }, 'Kaydet'));
                    editor.focus();
                }, 'Not', 'fa-regular fa-comment'),
                button('book-drawer-delete', () => {
                    actions.replaceChildren(button('', reset, 'Vazgeç'), button('book-drawer-delete', () => {
                        if (detach(item, row.id, known)) {
                            api.refresh();
                            redraw();
                        }
                    }, 'Toplamadan çıkar'));
                }, 'Toplamadan çıkar', 'fa-regular fa-trash-can')
            ];
            reset();
            card.append(link, actions);
            return card;
        }

        function renderDetail(list, query, redraw) {
            const { rows, known } = overview();
            const row = rows.find(item => item.id === state.openId);
            if (!row) {
                state.openId = null;
                renderOverview(list, query, redraw);
                return;
            }
            const head = element('div', 'book-collect-head');
            const back = () => {
                Object.assign(state, { openId: null, renaming: false, menu: false, confirm: false });
                redraw();
            };
            head.append(button('book-collect-back', back, 'Toplamalara dön', 'fa-solid fa-arrow-left'));
            const titles = element('div', 'book-collect-titles');
            if (state.renaming) {
                const form = element('form', 'book-collect-new');
                const field = element('input');
                Object.assign(field, { type: 'text', maxLength: MAX_NAME, value: row.name, enterKeyHint: 'done', autocomplete: 'off' });
                field.setAttribute('aria-label', 'Toplama adı');
                const submit = element('button', 'book-collect-add', 'Kaydet');
                submit.type = 'submit';
                form.append(field, submit);
                form.addEventListener('submit', event => {
                    event.preventDefault();
                    if (!store.rename(row.id, field.value)) return field.focus();
                    state.renaming = false;
                    redraw();
                });
                titles.append(form);
                window.requestAnimationFrame(() => field.focus({ preventScroll: true }));
            } else {
                titles.append(element('h3', '', row.name), element('small', '', 'Toplamalar › ' + countLabel(row.items.length)));
            }
            head.append(titles);
            if (!row.virtual) {
                head.append(button('book-collect-more', () => {
                    state.menu = !state.menu;
                    state.confirm = false;
                    redraw();
                }, 'Toplama seçenekleri', 'fa-solid fa-ellipsis-vertical'));
            }
            list.append(head);
            if (state.menu && !row.virtual) {
                const menu = element('div', 'book-collect-menu');
                if (state.confirm) {
                    menu.append(element('span', '', 'Toplama silinsin mi? Parçalar kitaplarında kalır.'),
                        button('', () => {
                            state.confirm = false;
                            redraw();
                        }, 'Vazgeç'),
                        button('book-drawer-delete', () => {
                            for (const item of row.items) detach(item, row.id, known);
                            store.remove(row.id);
                            Object.assign(state, { openId: null, menu: false, confirm: false });
                            api.refresh();
                            redraw();
                        }, 'Sil'));
                } else {
                    menu.append(
                        button('', () => {
                            Object.assign(state, { renaming: true, menu: false });
                            redraw();
                        }, 'Adı değiştir'),
                        button('', () => api.copy(row.items.map(plain).join('\n\n')), 'Hepsini kopyala'),
                        button('book-drawer-delete', () => {
                            state.confirm = true;
                            redraw();
                        }, 'Toplamayı sil'));
                }
                list.append(menu);
            }
            const shown = row.items.filter(item => !query || fold([item.text, item.note, where(item)].join(' ')).includes(query));
            if (!shown.length) {
                list.append(element('p', 'book-drawer-empty', query ? 'Sonuç bulunamadı.' : 'Bu toplamada henüz parça yok.'));
                return;
            }
            shown.forEach((item, index) => list.append(pieceCard(item, index, row, known, redraw)));
        }

        function render(list, query, redraw) {
            if (state.openId) renderDetail(list, query, redraw);
            else renderOverview(list, query, redraw);
        }

        function reset() {
            Object.assign(state, { openId: null, creating: false, renaming: false, menu: false, confirm: false, help: false });
        }

        return { open, render, reset };
    }

    window.RoTaKipBookCollections = { create, KEY };
})();

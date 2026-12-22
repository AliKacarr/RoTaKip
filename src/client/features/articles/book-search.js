// Kitaplık › Ara (`/kitaplik?arama=<sorgu>`): Risale-i Nur, Kur'an-ı Kerim, Cevşen ve Tesbihat'ın metninde
// arama. Ana sayfadaki arama kutusu bu görünümü açar (books.js `openSearch`). Arama sunucudadır:
// GET /api/books/search (src/server/modules/books/book-search.service.js). Aranacak kitaplar ve arama ayarları
// cihazda `rotakip:books:search-settings` anahtarında tutulur; son aramalar okuyucudaki "Kitapta ara" ile
// ortaktır (book-search-sheet.js). Sonuca dokununca kitap o yerde açılır; "Kitap açıldığında buraya geri
// dönülebilsin" açıkken geri tuşu sonuç listesine döner, kapalıyken arama geçmişten çıkar.
(function () {
    'use strict';

    const SETTINGS_KEY = 'rotakip:books:search-settings';
    const SEARCH_KINDS = ['kuran', 'cevsen', 'tesbihat', 'risale'];
    const LIVE_DELAY_MS = 450;
    const MIN_LETTERS = 2;
    const MODES = [
        ['all', 'Kelimelerin tümünü içeren', 'iman hakikat › ikisi de geçen yerler', 'Kelimelerin tümü'],
        ['exact', 'Aynen yazıldığı gibi', 'iman hakikat › yalnız bu sırayla, bitişik', 'Aynen yazıldığı gibi'],
        ['any', 'Kelimelerin herhangi birini içeren', 'iman hakikat › biri geçse yeter', 'Herhangi biri']
    ];
    const OPTIONS = [
        ['quotes', 'Tırnaklıları da getir (yazılmasa da)', 'kuran › Kur’an'],
        ['hats', 'Şapkalıları da getir (yazılmasa da)', 'hakiki › hakikî'],
        ['similar', 'Benzer harfleri bul (ç/c, ş/s gibi)', 'sukur › şükür (c/ç, s/ş gibi)']
    ];
    // "Aranacak kitaplar" panelindeki raflar.
    const SHELVES = [
        { key: 'kuran', title: "Kur'an, Evrad ve Ezkâr", match: book => book.kind !== 'risale' },
        { key: 'risale', title: 'Risale-i Nur Külliyatı', match: book => book.kind === 'risale' }
    ];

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

    function readSettings() {
        let stored = {};
        try {
            stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}') || {};
        } catch (_error) {
            stored = {};
        }
        return {
            mode: MODES.some(([key]) => key === stored.mode) ? stored.mode : 'all',
            quotes: stored.quotes !== false,
            hats: stored.hats !== false,
            similar: stored.similar !== false,
            returnable: stored.returnable !== false,
            // Seçilmeyen kitaplar saklanır: sonradan eklenen kitap kendiliğinden aramaya girer.
            excluded: Array.isArray(stored.excluded) ? stored.excluded.filter(slug => typeof slug === 'string') : []
        };
    }

    function writeSettings(settings) {
        try {
            window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch (_error) {
            // Depolama kapalıysa ayarlar yalnız bu oturumda geçerlidir.
        }
    }

    function letterCount(text) {
        return (String(text).match(/[\p{L}\p{N}]/gu) || []).length;
    }

    // Tek tik (☑), tire (☐-) ya da boş kutu: rafta ya da tümünde bir kısmı seçiliyse yarım.
    function checkbox(state) {
        const box = node('span', 'library-search-check');
        box.dataset.state = state;
        box.setAttribute('aria-hidden', 'true');
        box.append(icon(state === 'mixed' ? 'fa-solid fa-minus' : 'fa-solid fa-check'));
        return box;
    }

    function create(library) {
        const section = library.page.querySelector('.articles-view[data-view="book-search"]');
        if (!section) return null;
        const form = section.querySelector('[data-library-search-form]');
        const input = form.elements.q;
        const clear = form.querySelector('[data-library-search-clear]');
        const voice = form.querySelector('[data-library-search-voice]');
        const booksChip = section.querySelector('[data-library-search-books]');
        const settingsChip = section.querySelector('[data-library-search-settings]');
        const summary = section.querySelector('.library-search-summary');
        const list = section.querySelector('.library-search-results');
        const more = section.querySelector('.library-search-more');
        const intro = section.querySelector('.library-search-intro');
        const history = section.querySelector('.library-search-history');
        const historyList = history.querySelector('ul');
        const sheetTools = window.RoTaKipBookSearchSheet;
        const settings = readSettings();
        const state = { query: '', key: '', next: null, total: 0, loading: false, controller: null, sequence: 0, timer: 0 };
        let observer = null;
        let warmed = false;

        function searchableBooks() {
            return library.books.filter(book => SEARCH_KINDS.includes(book.kind) && !book.contentOf);
        }

        function selectedBooks() {
            const excluded = new Set(settings.excluded);
            return searchableBooks().filter(book => !excluded.has(book.slug));
        }

        function updateChips() {
            const books = searchableBooks();
            const selected = selectedBooks().length;
            booksChip.querySelector('span').textContent = books.length ? `${selected} kitap` : 'Kitaplar';
            booksChip.classList.toggle('is-narrowed', Boolean(books.length) && selected < books.length);
            settingsChip.querySelector('span').textContent = MODES.find(([key]) => key === settings.mode)[3];
        }

        function requestKey(query) {
            const excluded = [...settings.excluded].sort().join(',');
            return [query, settings.mode, settings.quotes, settings.hats, settings.similar, excluded].join('|');
        }

        function setUrl(query) {
            if (library.currentView() !== 'book-search') return;
            const url = `/kitaplik?arama=${encodeURIComponent(query)}`;
            if (`${window.location.pathname}${window.location.search}` !== url) {
                window.history.replaceState(window.history.state, '', url);
            }
        }

        function setSummary(text) {
            summary.textContent = text;
            summary.hidden = !text;
        }

        function showIntro() {
            list.replaceChildren();
            more.hidden = true;
            setSummary('');
            const items = sheetTools?.readHistory?.() || [];
            historyList.replaceChildren(...items.slice(0, 10).map(item => {
                const row = node('li');
                const button = node('button', 'library-search-history-item');
                button.type = 'button';
                button.dataset.librarySearchHistory = item;
                button.append(icon('fa-solid fa-clock-rotate-left'), node('span', '', item));
                row.append(button);
                return row;
            }));
            history.hidden = !items.length;
            intro.hidden = false;
        }

        function remember(query) {
            if (!sheetTools?.readHistory) return;
            sheetTools.writeHistory(sheetTools.addToHistory(sheetTools.readHistory(), query));
        }

        function cancel() {
            window.clearTimeout(state.timer);
            state.timer = 0;
            state.controller?.abort();
            state.controller = null;
            state.sequence += 1;
            state.loading = false;
        }

        function renderHit(hit) {
            const row = node('li');
            const button = node('button', 'library-search-hit');
            button.type = 'button';
            button.dataset.librarySearchHit = '';
            button.hitData = hit;
            const meta = node('span', 'library-search-hit-meta');
            meta.append(node('strong', '', hit.title), node('span', '', hit.location));
            const text = node('span', 'library-search-hit-text');
            if (hit.arabic) {
                text.dir = 'rtl';
                text.classList.add('is-arabic');
            }
            let cursor = 0;
            for (const [from, to] of hit.highlights || []) {
                if (from < cursor) continue;
                if (from > cursor) text.append(hit.excerpt.slice(cursor, from));
                text.append(node('mark', '', hit.excerpt.slice(from, to)));
                cursor = to;
            }
            if (cursor < hit.excerpt.length) text.append(hit.excerpt.slice(cursor));
            button.append(meta, text);
            row.append(button);
            return row;
        }

        function failureMessage(error) {
            if (navigator.onLine === false) return 'Arama için internet bağlantısı gerekiyor.';
            return error?.message && error.status === 400 ? error.message : 'Arama yapılamadı. Lütfen tekrar deneyin.';
        }

        async function fetchPage(query, offset) {
            const params = new URLSearchParams({
                q: query,
                mode: settings.mode,
                quotes: settings.quotes ? '1' : '0',
                hats: settings.hats ? '1' : '0',
                similar: settings.similar ? '1' : '0'
            });
            if (settings.excluded.length) params.set('books', selectedBooks().map(book => book.slug).join(','));
            if (offset) params.set('offset', String(offset));
            state.controller = new AbortController();
            const response = await fetch(`/api/books/search?${params.toString()}`, {
                signal: state.controller.signal,
                headers: { Accept: 'application/json' }
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) {
                const error = new Error(data?.message || 'Arama yapılamadı');
                error.status = response.status;
                throw error;
            }
            return data;
        }

        async function run(query, { force = false } = {}) {
            const text = query.trim();
            if (letterCount(text) < MIN_LETTERS) {
                cancel();
                state.query = '';
                state.key = '';
                setUrl(text);
                showIntro();
                return;
            }
            const key = requestKey(text);
            if (!force && key === state.key) return;
            if (!library.books.length) await library.loadList().catch(() => {});
            if (settings.excluded.length && !selectedBooks().length) {
                setSummary('Aranacak kitap seçilmedi.');
                return;
            }
            cancel();
            const sequence = state.sequence;
            Object.assign(state, { query: text, key, next: null, total: 0, loading: true });
            setUrl(text);
            intro.hidden = true;
            more.hidden = true;
            setSummary('Aranıyor…');
            list.setAttribute('aria-busy', 'true');
            list.replaceChildren(library.manager.createLoader());
            try {
                const data = await fetchPage(text, 0);
                if (sequence !== state.sequence) return;
                state.next = data.next;
                state.total = data.total;
                list.replaceChildren(...data.hits.map(renderHit));
                const bookCount = Object.keys(data.counts || {}).length;
                setSummary(data.total
                    ? `${data.total.toLocaleString('tr-TR')} sonuç · ${bookCount} kitapta`
                    : 'Eşleşme bulunamadı. Arama ayarlarını genişletmeyi deneyin.');
            } catch (error) {
                if (error?.name === 'AbortError' || sequence !== state.sequence) return;
                state.key = '';
                list.replaceChildren();
                setSummary(failureMessage(error));
            } finally {
                if (sequence === state.sequence) {
                    state.loading = false;
                    list.removeAttribute('aria-busy');
                    updateMore();
                }
            }
        }

        async function loadMore() {
            if (state.loading || state.next === null) return;
            const sequence = state.sequence;
            state.loading = true;
            more.querySelector('button').disabled = true;
            more.querySelector('span').textContent = 'Yükleniyor…';
            try {
                const data = await fetchPage(state.query, state.next);
                if (sequence !== state.sequence) return;
                state.next = data.next;
                list.append(...data.hits.map(renderHit));
            } catch (error) {
                if (error?.name === 'AbortError' || sequence !== state.sequence) return;
                library.showToast(failureMessage(error));
            } finally {
                if (sequence === state.sequence) {
                    state.loading = false;
                    updateMore();
                }
            }
        }

        function updateMore() {
            more.hidden = state.next === null;
            const button = more.querySelector('button');
            button.disabled = false;
            more.querySelector('span').textContent = 'Daha fazla sonuç';
            observer?.disconnect();
            if (!more.hidden && window.IntersectionObserver) {
                observer ||= new IntersectionObserver(entries => {
                    if (entries.some(entry => entry.isIntersecting) && library.currentView() === 'book-search') loadMore();
                }, { rootMargin: '400px 0px' });
                observer.observe(more);
            }
        }

        function schedule() {
            window.clearTimeout(state.timer);
            state.timer = window.setTimeout(() => {
                state.timer = 0;
                run(input.value);
            }, LIVE_DELAY_MS);
        }

        function rerun() {
            updateChips();
            if (state.query) run(state.query, { force: true });
        }

        // ---------- Aranacak kitaplar ----------

        function openBooks() {
            if (library.openSheet || library.swallowPop) return;
            const books = searchableBooks();
            if (!books.length) {
                library.loadList().then(() => {
                    updateChips();
                    if (searchableBooks().length) openBooks();
                }).catch(() => library.showToast('Kitap listesi alınamadı.'));
                return;
            }
            const draft = new Set(selectedBooks().map(book => book.slug));
            const expanded = new Set();
            const shelves = SHELVES.map(shelf => ({ ...shelf, books: books.filter(shelf.match) })).filter(shelf => shelf.books.length);
            const content = node('div', 'library-search-picker');
            const rows = node('div', 'library-search-picker-list');
            const actions = node('div', 'library-search-sheet-actions');
            const cancelButton = node('button', 'library-search-sheet-button', 'Vazgeç');
            const apply = node('button', 'library-search-sheet-button is-primary', 'Uygula');
            cancelButton.type = 'button';
            apply.type = 'button';
            actions.append(cancelButton, apply);
            content.append(rows, actions);
            let sheet = null;

            const stateOf = items => {
                const chosen = items.filter(book => draft.has(book.slug)).length;
                return chosen === items.length ? 'on' : chosen ? 'mixed' : 'off';
            };

            function choiceRow(className, title, lead, checkState, onToggle) {
                const row = node('button', `library-search-choice ${className}`);
                row.type = 'button';
                row.setAttribute('role', 'checkbox');
                row.setAttribute('aria-checked', checkState === 'on' ? 'true' : checkState === 'mixed' ? 'mixed' : 'false');
                const text = node('span', 'library-search-choice-text');
                text.append(node('strong', '', title));
                if (lead) text.append(node('small', '', lead));
                row.append(checkbox(checkState), text);
                row.addEventListener('click', onToggle);
                return row;
            }

            function setAll(items, on) {
                items.forEach(book => (on ? draft.add(book.slug) : draft.delete(book.slug)));
                render();
            }

            function render() {
                const all = stateOf(books);
                const children = [choiceRow('is-all', 'Tümünü seç', '', all, () => setAll(books, all !== 'on'))];
                for (const shelf of shelves) {
                    const shelfState = stateOf(shelf.books);
                    const chosen = shelf.books.filter(book => draft.has(book.slug)).length;
                    const group = node('div', 'library-search-shelf');
                    const head = node('div', 'library-search-shelf-head');
                    const toggle = node('button', 'library-search-shelf-toggle');
                    toggle.type = 'button';
                    const open = expanded.has(shelf.key);
                    toggle.setAttribute('aria-expanded', String(open));
                    toggle.setAttribute('aria-label', `${shelf.title}: kitapları ${open ? 'gizle' : 'göster'}`);
                    toggle.append(icon('fa-solid fa-chevron-down'));
                    toggle.addEventListener('click', () => {
                        if (open) expanded.delete(shelf.key);
                        else expanded.add(shelf.key);
                        render();
                    });
                    head.append(
                        choiceRow('is-shelf', shelf.title, `${chosen} / ${shelf.books.length} kitap`, shelfState,
                            () => setAll(shelf.books, shelfState !== 'on')),
                        toggle
                    );
                    group.append(head);
                    if (open) {
                        const inner = node('div', 'library-search-shelf-books');
                        inner.append(...shelf.books.map(book => choiceRow('is-book', book.title, '',
                            draft.has(book.slug) ? 'on' : 'off', () => {
                                if (draft.has(book.slug)) draft.delete(book.slug);
                                else draft.add(book.slug);
                                render();
                            })));
                        group.append(inner);
                    }
                    children.push(group);
                }
                rows.replaceChildren(...children);
                apply.disabled = !draft.size;
                const subtitle = sheet?.element.querySelector('.rk-sheet-subtitle');
                if (subtitle) subtitle.textContent = `${draft.size} / ${books.length} kitap seçili · ${shelves.length} raf`;
            }

            cancelButton.addEventListener('click', () => library.hideSheet());
            apply.addEventListener('click', () => {
                if (!draft.size) return;
                settings.excluded = books.filter(book => !draft.has(book.slug)).map(book => book.slug);
                writeSettings(settings);
                library.hideSheet();
                rerun();
            });
            sheet = library.openLibrarySheet({
                title: 'Aranacak kitaplar',
                subtitle: `${draft.size} / ${books.length} kitap seçili · ${shelves.length} raf`,
                className: 'library-search-sheet',
                content
            });
            render();
        }

        // ---------- Arama ayarları ----------

        function openSettings() {
            if (library.openSheet || library.swallowPop) return;
            const content = node('div', 'library-search-settings');
            const modes = node('div', 'library-search-modes');
            modes.setAttribute('role', 'radiogroup');
            modes.setAttribute('aria-label', 'Kelimeler');

            function renderModes() {
                modes.replaceChildren(...MODES.map(([key, title, example]) => {
                    const row = node('button', 'library-search-mode');
                    row.type = 'button';
                    row.setAttribute('role', 'radio');
                    row.setAttribute('aria-checked', String(settings.mode === key));
                    const text = node('span', 'library-search-choice-text');
                    text.append(node('strong', '', title), node('small', '', example));
                    row.append(node('span', 'library-search-radio'), text);
                    row.addEventListener('click', () => {
                        if (settings.mode === key) return;
                        settings.mode = key;
                        writeSettings(settings);
                        renderModes();
                        rerun();
                    });
                    return row;
                }));
            }

            function option(key, title, example) {
                const row = node('button', 'library-search-choice is-option');
                row.type = 'button';
                row.setAttribute('role', 'checkbox');
                const draw = () => {
                    row.setAttribute('aria-checked', String(settings[key]));
                    const text = node('span', 'library-search-choice-text');
                    text.append(node('strong', '', title));
                    if (example) text.append(node('small', '', example));
                    row.replaceChildren(checkbox(settings[key] ? 'on' : 'off'), text);
                };
                row.addEventListener('click', () => {
                    settings[key] = !settings[key];
                    writeSettings(settings);
                    draw();
                    if (key !== 'returnable') rerun();
                });
                draw();
                return row;
            }

            renderModes();
            const done = node('button', 'library-search-sheet-button is-primary', 'Tamam');
            done.type = 'button';
            done.addEventListener('click', () => library.hideSheet());
            const actions = node('div', 'library-search-sheet-actions is-single');
            actions.append(done);
            content.append(
                node('p', 'library-search-settings-title', 'Kelimeler'), modes,
                node('p', 'library-search-settings-title', 'Benzeşmeler'),
                ...OPTIONS.map(([key, title, example]) => option(key, title, example)),
                node('p', 'library-search-settings-title', 'Diğer ayarlar'),
                option('returnable', 'Kitap açıldığında buraya geri dönülebilsin', ''),
                actions
            );
            library.openLibrarySheet({ title: 'Arama ayarları', className: 'library-search-sheet', content });
        }

        // ---------- Sesle arama (destekleyen tarayıcılarda) ----------

        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        let recognition = null;
        if (Recognition && voice) {
            voice.hidden = false;
            voice.addEventListener('click', () => {
                if (recognition) {
                    recognition.stop();
                    return;
                }
                recognition = new Recognition();
                recognition.lang = 'tr-TR';
                recognition.interimResults = false;
                recognition.maxAlternatives = 1;
                voice.classList.add('is-listening');
                recognition.addEventListener('result', event => {
                    const text = event.results?.[0]?.[0]?.transcript?.trim();
                    if (!text) return;
                    input.value = text;
                    clear.hidden = false;
                    remember(text);
                    run(text);
                });
                recognition.addEventListener('end', () => {
                    recognition = null;
                    voice.classList.remove('is-listening');
                });
                recognition.addEventListener('error', () => library.showToast('Ses anlaşılamadı.'));
                try {
                    recognition.start();
                } catch (_error) {
                    recognition = null;
                    voice.classList.remove('is-listening');
                }
            });
        }

        // ---------- Olaylar ----------

        form.addEventListener('submit', event => {
            event.preventDefault();
            const text = input.value.trim();
            if (letterCount(text) < MIN_LETTERS) {
                library.showToast('En az iki harf yazın.');
                return;
            }
            remember(text);
            input.blur();
            window.clearTimeout(state.timer);
            run(text);
        });
        input.addEventListener('input', () => {
            clear.hidden = !input.value;
            schedule();
        });
        input.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !input.value) return;
            event.preventDefault();
            input.value = '';
            clear.hidden = true;
            run('');
        });
        clear.addEventListener('click', () => {
            input.value = '';
            clear.hidden = true;
            run('');
            input.focus();
        });
        booksChip.addEventListener('click', openBooks);
        settingsChip.addEventListener('click', openSettings);
        more.querySelector('button').addEventListener('click', loadMore);
        history.querySelector('[data-library-search-history-clear]').addEventListener('click', () => {
            sheetTools?.writeHistory?.([]);
            showIntro();
        });
        section.addEventListener('click', event => {
            const past = event.target.closest('[data-library-search-history]');
            if (past) {
                input.value = past.dataset.librarySearchHistory;
                clear.hidden = false;
                remember(input.value);
                run(input.value);
                return;
            }
            const hit = event.target.closest('[data-library-search-hit]')?.hitData;
            if (!hit) return;
            remember(state.query);
            library.openBook(hit.slug, hit.position, { replace: !settings.returnable });
        });

        // books.js, adres `?arama=` taşıyınca çağırır. Aynı aramaya geri dönülünce sonuçlar korunur.
        function show(query, { focus = false } = {}) {
            updateChips();
            // Sunucu metinleri ilk aramada belleğe alır; ekran açılınca bir kez önceden hazırlatılır.
            if (!warmed) {
                warmed = true;
                fetch('/api/books/search?warm=1', { headers: { Accept: 'application/json' } }).catch(() => { warmed = false; });
            }
            if (!library.books.length) library.loadList().then(updateChips).catch(() => {});
            if (input.value.trim() !== query || !state.query) {
                input.value = query;
                clear.hidden = !query;
                run(query);
            } else {
                updateMore();
            }
            if (focus) input.focus();
        }

        function leave() {
            observer?.disconnect();
            window.clearTimeout(state.timer);
            recognition?.abort();
        }

        return { show, leave };
    }

    window.RoTaKipLibrarySearch = { create };
})();

// Okuyucudaki arama çubuğu: Kitaplık › Ara'da bir kitabın sonuçlarından (book-search.js) kitap açılınca altta
// "Allah · 3 / 135 · Sözler" çubuğu görünür. ⌃ ⌄ aynı kitapta önceki/sonraki sonuca gider (books.js `goToPage` /
// `goToSure`; geçmişe kayıt eklenmez), açılan paragraftaki eşleşmeler CSS Custom Highlight API ile boyanır
// (DOM değişmez; işaret ve vurguların konumları bozulmaz). Liste düğmesi sonuç listesine döner, × çubuğu kapatır.
// Yüklenmemiş sonuçlar GET /api/books/search?books=<slug>&offset=<n> ile 30'ar alınır.
(function () {
    'use strict';

    const HISTORY_MARKER = 'rotakipArticles';
    const HIGHLIGHT_NAME = 'library-search';

    function node(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    function iconButton(action, label, iconName) {
        const button = node('button');
        button.type = 'button';
        button.dataset.searchBar = action;
        button.setAttribute('aria-label', label);
        button.title = label;
        const icon = node('i', iconName);
        icon.setAttribute('aria-hidden', 'true');
        button.append(icon);
        return button;
    }

    function escapeRegex(text) {
        return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Sonuçta işaretlenen metin parçaları (paragrafın tamamı varsa ondan): okuyucuda aynen aranır.
    function termsOf(hit) {
        const source = hit.paragraph || hit;
        const terms = new Set();
        for (const [from, to] of source.highlights || []) {
            const term = source.excerpt.slice(from, to).trim();
            if (term) terms.add(term);
        }
        return [...terms].sort((a, b) => b.length - a.length);
    }

    // Öğenin metin düğümleri birleştirilip terimler aranır; eşleşme birkaç düğüme yayılabilir (renkli cümle,
    // kalın yazı, lafzatullah).
    function findRanges(element, terms) {
        if (!terms.length) return [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let text = '';
        for (let current = walker.nextNode(); current; current = walker.nextNode()) {
            nodes.push({ node: current, start: text.length });
            text += current.data;
        }
        const locate = offset => {
            let low = 0;
            let high = nodes.length - 1;
            while (low < high) {
                const middle = Math.ceil((low + high) / 2);
                if (nodes[middle].start <= offset) low = middle;
                else high = middle - 1;
            }
            return nodes[low];
        };
        const pattern = new RegExp(terms.map(term => escapeRegex(term).replace(/\s+/g, '\\s+')).join('|'), 'gu');
        const ranges = [];
        for (const match of text.matchAll(pattern)) {
            if (!match[0].length) continue;
            const start = locate(match.index);
            const end = locate(match.index + match[0].length - 1);
            const range = document.createRange();
            range.setStart(start.node, match.index - start.start);
            range.setEnd(end.node, match.index + match[0].length - end.start);
            ranges.push(range);
        }
        return ranges;
    }

    function create(library) {
        const controls = library.readerSection?.querySelector('.book-controls');
        if (!controls) return null;
        const supported = Boolean(window.CSS?.highlights && typeof window.Highlight === 'function');
        const bar = node('div', 'book-search-bar');
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Arama sonuçları');
        bar.hidden = true;
        const list = iconButton('list', 'Sonuç listesine dön', 'fa-solid fa-arrow-left');
        const text = node('div', 'book-search-bar-text');
        const query = node('strong');
        const status = node('small');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        text.append(query, status);
        const previous = iconButton('previous', 'Önceki sonuç', 'fa-solid fa-chevron-up');
        const next = iconButton('next', 'Sonraki sonuç', 'fa-solid fa-chevron-down');
        const close = iconButton('close', 'Aramayı kapat', 'fa-solid fa-xmark');
        bar.addEventListener('animationend', () => bar.classList.remove('is-entering'));
        bar.append(list, text, previous, next, node('span', 'book-search-bar-rule'), close);
        controls.insertBefore(bar, controls.querySelector('.book-foot'));

        // { query, params, slug, title, total, hits, index, returnUrl, returnable, loading, sequence }
        let context = null;

        function clearHighlight() {
            if (supported) window.CSS.highlights.delete(HIGHLIGHT_NAME);
        }

        function render() {
            if (!context) return;
            query.textContent = context.query;
            status.textContent = `${(context.index + 1).toLocaleString('tr-TR')} / ${context.total.toLocaleString('tr-TR')} · ${context.title}`;
            previous.disabled = context.loading || context.index <= 0;
            next.disabled = context.loading || context.index >= context.total - 1;
        }

        function stop() {
            context = null;
            bar.hidden = true;
            bar.classList.remove('is-entering');
            clearHighlight();
        }

        // Sonucun okuyucudaki yeri: Kur'an'da ayet, diğerlerinde sayfadaki paragraf.
        function elementOf(hit) {
            const { position } = hit;
            if (position.sure) return window.RoTaKipBookKuran?.verseElement(library.readerBody, position.sure, position.ayet) || null;
            return library.readerBody.querySelector(`#libraryPages [data-page="${position.page}"] [data-block="${position.step - 1}"]`);
        }

        function highlight(hit) {
            clearHighlight();
            const element = elementOf(hit);
            if (!element) return;
            const ranges = findRanges(element, termsOf(hit));
            if (!ranges.length || !supported) return;
            window.CSS.highlights.set(HIGHLIGHT_NAME, new window.Highlight(...ranges));
            // Uzun paragrafta eşleşme ekranın altında kaldıysa okuma yerine getirilir.
            const rect = ranges[0].getBoundingClientRect();
            if (rect.bottom > window.innerHeight - 150 || rect.top < 0) {
                window.scrollBy({ top: rect.top - window.innerHeight * 0.35, left: 0, behavior: 'auto' });
                library.tools?.resetScroll();
            }
        }

        function highlightSoon(hit) {
            window.requestAnimationFrame(() => {
                if (context && library.currentView() === 'book-reader') highlight(hit);
            });
        }

        // book-search.js, sonuç kitabı açılmadan hemen önce çağırır.
        function start(options) {
            clearHighlight();
            context = { ...options, loading: false, sequence: 0 };
        }

        // books.js: okuyucu bir kitabı açtıktan sonra. Başka bir kitap açıldıysa arama biter.
        function opened(slug) {
            if (!context) return;
            if (context.slug !== slug) {
                stop();
                return;
            }
            if (bar.hidden) {
                bar.hidden = false;
                bar.classList.add('is-entering');
            }
            render();
            const hit = context.hits[context.index];
            if (hit) highlightSoon(hit);
        }

        async function loadMore() {
            const params = new URLSearchParams(context.params);
            params.set('books', context.slug);
            params.set('offset', String(context.hits.length));
            const response = await fetch(`/api/books/search?${params.toString()}`, { headers: { Accept: 'application/json' } });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data?.success) throw new Error(data?.message || 'Arama yapılamadı');
            return data;
        }

        async function step(direction) {
            if (!context || context.loading) return;
            const current = context;
            const index = current.index + direction;
            if (index < 0 || index >= current.total) return;
            const sequence = ++current.sequence;
            if (!current.hits[index]) {
                current.loading = true;
                render();
                try {
                    const data = await loadMore();
                    if (context !== current || sequence !== current.sequence) return;
                    current.hits.push(...data.hits);
                    current.total = data.total;
                } catch (_error) {
                    if (context !== current) return;
                    library.showToast(navigator.onLine === false ? 'Arama için internet bağlantısı gerekiyor.' : 'Sonuçlar alınamadı.');
                } finally {
                    if (context === current) {
                        current.loading = false;
                        render();
                    }
                }
            }
            const hit = current.hits[index];
            if (!hit || context !== current) return;
            current.index = index;
            render();
            clearHighlight();
            const { position } = hit;
            await (position.sure
                ? library.goToSure(position.sure, position.ayet)
                : library.goToPage(position.page, position.step - 1, position.footnote));
            if (context === current && sequence === current.sequence && current.index === index) highlightSoon(hit);
        }

        function returnToResults() {
            if (!context) return;
            const { returnUrl, returnable } = context;
            if (returnable && window.history.state?.[HISTORY_MARKER]) {
                window.history.back();
                return;
            }
            window.history.pushState({ [HISTORY_MARKER]: true, librarySearchDetail: true }, '', returnUrl);
            library.show(library.manager, { animate: true });
        }

        bar.addEventListener('click', event => {
            const action = event.target.closest('[data-search-bar]')?.dataset.searchBar;
            if (action === 'previous') step(-1);
            else if (action === 'next') step(1);
            else if (action === 'list') returnToResults();
            else if (action === 'close') stop();
        });

        return { start, opened, stop, isActive: () => Boolean(context) };
    }

    window.RoTaKipBookSearchBar = { create, findRanges };
})();

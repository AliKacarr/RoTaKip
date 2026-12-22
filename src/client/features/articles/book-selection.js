// Kitap seçimi, alıntılar ve metin üzerine kaydedilen vurgular.
(function () {
    'use strict';

    const COLORS = {
        '#f44336': 'Kırmızı', '#ffeb3b': 'Sarı', '#00bcd4': 'Turkuaz',
        '#ff9800': 'Turuncu', '#4caf50': 'Yeşil', '#e91e63': 'Pembe'
    };
    const STYLES = { fill: 'Arka plan', underline: 'Altını çiz', ink: 'Yazı rengi' };
    const BLOCKS = [
        '.library-page [data-block]:not(.library-cevsen-line)', '.library-cevsen-line > p', '.library-cevsen-line > .library-cevsen-ar',
        '.library-ayah-ar', '.library-ayah-meal', '.library-mushaf-verse', '.library-besmele'
    ].join(', ');
    const DEFAULT_COLOR = '#ffeb3b';

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    async function copy(text, toast, success = 'Metin kopyalandı.') {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const field = element('textarea');
                field.value = text;
                field.readOnly = true;
                field.style.cssText = 'position:fixed;top:0;opacity:0';
                document.body.appendChild(field);
                try {
                    field.select();
                    if (!document.execCommand('copy')) throw new Error();
                } finally {
                    field.remove();
                }
            }
            toast(success);
        } catch {
            toast('Metin kopyalanamadı.');
        }
    }

    async function share(text, toast) {
        if (navigator.share) {
            try {
                await navigator.share({ text });
                return;
            } catch (error) {
                if (error.name === 'AbortError') return;
            }
        }
        await copy(text, toast, 'Paylaşım açılamadı. Metin kopyalandı.');
    }

    function followingVerse(node) {
        const next = node.nextElementSibling;
        return next?.closest('[data-sure]') || next?.querySelector('[data-sure]');
    }

    // Anahtarlar sayfanın DOM içindeki sırasından bağımsızdır. Aynı ayetin Arapça
    // metni Mushaf ve çift görünümde aynı anahtarı kullanır, mealler ayrı tutulur.
    function blockKey(node) {
        const block = node.closest('[data-block]');
        if (block) {
            const line = block === node ? '' : '/' + Array.prototype.indexOf.call(block.children, node);
            return 'p/' + block.closest('[data-page]').dataset.page + '/' + block.dataset.block + line;
        }
        const opening = node.classList.contains('library-besmele');
        const verse = opening ? followingVerse(node) : node.closest('[data-sure]');
        if (!verse) return null;
        let type = opening ? 'besmele' : 'ar';
        if (node.classList.contains('library-ayah-meal')) {
            type = 'meal/' + (node.closest('.library-reader')?.querySelector('[data-book-translation]')?.value || '');
        }
        return 'v/' + verse.dataset.sure + '/' + verse.dataset.ayah + '/' + type;
    }

    function readSelection(api, range) {
        if (!api.body.contains(range.commonAncestorContainer)) return null;
        const ancestor = range.commonAncestorContainer;
        const scope = ancestor.nodeType === 1 ? ancestor : ancestor.parentElement;
        const single = scope.closest(BLOCKS);
        const parts = [];
        let first;
        for (const block of single ? [single] : scope.querySelectorAll(BLOCKS)) {
            if (!range.intersectsNode(block) || !block.getClientRects().length) continue;
            const key = blockKey(block);
            if (!key) continue;
            const clipped = document.createRange();
            clipped.selectNodeContents(block);
            let start = 0;
            if (block.contains(range.startContainer)) {
                clipped.setEnd(range.startContainer, range.startOffset);
                start = clipped.toString().length;
                clipped.selectNodeContents(block);
                clipped.setStart(range.startContainer, range.startOffset);
            }
            if (block.contains(range.endContainer)) clipped.setEnd(range.endContainer, range.endOffset);
            const value = clipped.toString();
            const pieces = window.RoTaKipBookRisale?.selectionParts(block, start, value) || [{ start, value }];
            for (const piece of pieces) {
                const text = piece.value.trim();
                if (!text) continue;
                first ||= block.classList.contains('library-besmele') ? followingVerse(block) : block;
                parts.push({ key, start: piece.start + piece.value.indexOf(text), text });
            }
        }
        if (!parts.length) return null;
        const text = parts.map((part, i) => {
            if (!i) return part.text;
            return (parts[i - 1].key === part.key ? ' ' : '\n') + part.text;
        }).join('');
        return { position: api.position(first), text, parts };
    }

    function sameQuote(a, b) {
        return Array.isArray(a.parts) && a.parts.length === b.parts.length && a.parts.every((part, i) => {
            const other = b.parts[i];
            return part?.key === other.key && part.start === other.start && part.text === other.text;
        });
    }

    function singleTerm(text, risale) {
        const term = text.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
        const parts = risale ? term.split(/['’ʼ‘]?[-‑‐]y?[ıiİuü]\s+/iu) : [term];
        if (parts.length <= 3 && parts.every(part => /^[\p{L}\p{M}]+(?:['’ʼ‘-][\p{L}\p{M}]+)*$/u.test(part))) {
            return term;
        }
    }

    // Düz metindeki konum; iç içe Arapça ifadeler, cümle renklendirmesi ve
    // örtüşen vurgular metni birden fazla DOM düğümüne bölse de geçerlidir.
    function markPart(block, part, item) {
        const { start, text } = part;
        if (!Number.isInteger(start) || start < 0 || !text || typeof text !== 'string') return;
        const end = start + text.length;
        if (block.textContent.slice(start, end).replace(/\u00a0/g, ' ') !== text.replace(/\u00a0/g, ' ')) return;
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        const ranges = [];
        let cursor = 0;
        while (cursor < end && walker.nextNode()) {
            const node = walker.currentNode;
            if (cursor + node.length > start && node.length) {
                const range = document.createRange();
                range.setStart(node, Math.max(start - cursor, 0));
                range.setEnd(node, Math.min(end - cursor, node.length));
                ranges.push(range);
            }
            cursor += node.length;
        }
        for (const range of ranges) {
            const mark = element('span', 'book-mark');
            mark.dataset.bookMark = item.id;
            if (item.type === 'note') {
                mark.dataset.mode = 'note';
                mark.title = 'Notu aç';
            } else {
                mark.dataset.mode = Object.hasOwn(STYLES, item.mode) ? item.mode : 'fill';
                mark.style.setProperty('--book-mark-color', Object.hasOwn(COLORS, item.color) ? item.color : DEFAULT_COLOR);
                mark.classList.toggle('is-bold', Boolean(item.bold));
                mark.classList.toggle('is-italic', Boolean(item.italic));
            }
            range.surroundContents(mark);
        }
    }

    // Kaydedilen işaretin, notun ya da Toplama'ya eklenen parçanın ilk satırına, sayfanın sağ kenarında duran küçük bir
    // bayrak koyar: işaret kırmızı, not kehribar renkli konuşma balonu, Toplama petrol mavisi katman simgesidir.
    // Bayrak metne boş bir satır içi öğe olarak girer: metni (textContent) değiştirmez, konumu
    // ise bulunduğu satırdan alır; böylece yazı boyutu değişince de doğru satırda kalır.
    const FLAGS = {
        bookmark: { className: '', label: 'İşaret', icon: 'fa-solid fa-bookmark' },
        note: { className: 'is-note', label: 'Not', icon: 'fa-solid fa-comment' },
        collection: { className: 'is-collection', label: 'Toplama', icon: 'fa-solid fa-layer-group' }
    };

    function placeFlag(block, part, item, placed) {
        const { start, text } = part;
        if (!Number.isInteger(start) || start < 0 || !text || typeof text !== 'string') return;
        if (block.textContent.slice(start, start + text.length).replace(/\u00a0/g, ' ') !== text.replace(/\u00a0/g, ' ')) return;
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        let cursor = 0;
        let target;
        while (walker.nextNode()) {
            const node = walker.currentNode;
            if (node.length && start < cursor + node.length) {
                target = { node, offset: start - cursor };
                break;
            }
            cursor += node.length;
        }
        if (!target) return;
        const kind = FLAGS[item.type] || FLAGS.bookmark;
        const flag = element('span', 'book-flag ' + kind.className);
        flag.dataset.bookFlag = item.id;
        // Aynı yere işaret, not ve toplama birlikte konduysa üst üste binmesinler.
        const spot = part.key + ':' + start;
        const stack = placed.get(spot) || 0;
        if (stack) flag.className += stack === 1 ? ' is-stacked' : ' is-stacked-2';
        placed.set(spot, stack + 1);
        flag.setAttribute('role', 'button');
        flag.setAttribute('aria-label', kind.label);
        const icon = element('i', kind.icon);
        icon.setAttribute('aria-hidden', 'true');
        flag.append(icon);
        const range = document.createRange();
        range.setStart(target.node, target.offset);
        range.setEnd(target.node, target.offset);
        range.insertNode(flag);
        block.classList.add('has-book-flag');
    }

    function decorateBlocks(root, items, prepareText) {
        const parents = new Set();
        for (const mark of root.querySelectorAll('[data-book-mark]')) {
            parents.add(mark.parentNode);
            mark.replaceWith(...mark.childNodes);
        }
        for (const flag of root.querySelectorAll('[data-book-flag]')) {
            parents.add(flag.parentNode);
            flag.closest(BLOCKS)?.classList.remove('has-book-flag');
            flag.remove();
        }
        for (const parent of parents) parent.normalize();
        prepareText?.(root);
        const index = new Map();
        const flags = new Map();
        const placed = new Map();
        for (const item of [...items].reverse()) {
            if (!Array.isArray(item.parts)) continue;
            if (item.type === 'bookmark' || item.type === 'collection' || item.type === 'note') {
                const part = item.parts[0];
                if (part?.key) {
                    if (!flags.has(part.key)) flags.set(part.key, []);
                    flags.get(part.key).push({ part, item });
                }
                if (item.type !== 'note') continue;
            }
            if (!['highlight', 'note'].includes(item.type)) continue;
            for (const part of item.parts) {
                if (!part?.key) continue;
                if (!index.has(part.key)) index.set(part.key, []);
                index.get(part.key).push({ part, item });
            }
        }
        if (!index.size && !flags.size) return;
        for (const block of root.matches?.(BLOCKS) ? [root] : root.querySelectorAll(BLOCKS)) {
            const key = blockKey(block);
            for (const { part, item } of index.get(key) || []) markPart(block, part, item);
            for (const { part, item } of flags.get(key) || []) placeFlag(block, part, item, placed);
        }
    }

    function create(api) {
        const { body, host, toast } = api;
        const bar = element('div', 'book-selection');
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', 'Seçili metin araçları');
        bar.hidden = true;
        let active;
        let anchor;
        let timer;
        let listeners;
        let nativeSelection = false;

        function decorate(root = body) {
            decorateBlocks(root, api.items(), api.prepareText);
        }

        function close() {
            window.clearTimeout(timer);
            if (nativeSelection && body.contains(window.getSelection()?.anchorNode)) window.getSelection().removeAllRanges();
            nativeSelection = false;
            active = null;
            bar.hidden = true;
            bar.replaceChildren();
        }

        function place() {
            if (!active) return;
            const viewport = window.visualViewport;
            const top = viewport?.offsetTop || 0;
            const bottom = top + (viewport?.height || window.innerHeight);
            const edge = Math.max(top + 8,
                (host.querySelector('.library-reader-bar')?.getBoundingClientRect().bottom || 0) + 6,
                // Lügat paneli üste sabittir; offsetHeight açılış animasyonunun dönüşümünden etkilenmez.
                (host.querySelector('.book-glossary:not([hidden])')?.offsetHeight || 0) + 6);
            const max = Math.max(top + 8, bottom - bar.offsetHeight - 40);
            const before = anchor.top - window.scrollY - bar.offsetHeight - 24;
            const after = anchor.bottom - window.scrollY + 28;
            const y = before >= edge || after > max ? before : after;
            bar.style.top = Math.min(max, Math.max(edge, y)) + 'px';
            const half = bar.offsetWidth / 2 + 7;
            bar.style.left = Math.max(half, Math.min(window.innerWidth - half, anchor.x)) + 'px';
        }

        function render(panel, ...content) {
            bar.dataset.panel = panel;
            bar.replaceChildren(...content);
            bar.hidden = false;
            place();
        }

        function button(label, action, icon, pressed) {
            const node = element('button');
            node.type = 'button';
            node.setAttribute('aria-label', label);
            node.title = label;
            if (pressed !== undefined) node.setAttribute('aria-pressed', String(pressed));
            if (icon) {
                const glyph = element('i', icon);
                glyph.setAttribute('aria-hidden', 'true');
                node.append(glyph);
            }
            node.append(element('span', 'book-selection-label', label));
            node.addEventListener('click', action);
            return node;
        }

        function record(type) {
            return api.items().find(item => item.type === type && sameQuote(item, active));
        }

        function save(type, data = {}) {
            return api.save({ ...record(type), ...active, type, ...data });
        }

        function saveBookmark() {
            if (!save('bookmark')) return;
            close();
            decorate();
            toast('Okuma yeri işaretlendi.');
        }

        function actions() {
            const color = record('highlight')?.color;
            const flagged = record('bookmark');
            const highlight = button('Vurgula', () => palette({}), 'book-selection-color');
            highlight.firstChild.style.backgroundColor = Object.hasOwn(COLORS, color) ? color : DEFAULT_COLOR;
            render('actions',
                highlight,
                button('Not', editNote, 'fa-solid fa-pencil'),
                button('Kopyala', () => { copy(active.text, toast); close(); }, 'fa-regular fa-copy'),
                button('Paylaş', () => { share(active.text, toast); close(); }, 'fa-solid fa-share-nodes'),
                flagged
                    ? button('İşareti kaldır', () => remove(flagged), 'fa-solid fa-bookmark', true)
                    : button('İşaretle', saveBookmark, 'fa-regular fa-bookmark'),
                button('Tümü', more, 'fa-solid fa-table-cells-large')
            );
        }

        function more() {
            render('more',
                button('Geri', actions, 'fa-solid fa-chevron-left'),
                button('Hızlı lügat', () => {
                    const risale = api.book?.()?.kind === 'risale';
                    const word = singleTerm(active.text, risale);
                    if (!word) return toast(risale ? 'Lügat için bir kelime veya tamlama seçin.' : 'Lügat için tek kelime seçin.');
                    api.lookup(word);
                    place();
                }, 'fa-solid fa-book-atlas'),
                button('Toplama', () => {
                    const { text, parts, position } = active;
                    const existing = record('collection');
                    close();
                    api.openCollect({ text, parts, position }, existing);
                }, 'fa-solid fa-layer-group', Boolean(record('collection'))),
                button('Araçlar', () => { close(); api.openTools(); }, 'fa-solid fa-table-cells')
            );
        }

        function release() {
            if (nativeSelection) window.getSelection().removeAllRanges();
            nativeSelection = false;
        }

        function remove(item) {
            if (!api.remove(item.id)) return;
            close();
            decorate();
            toast({ note: 'Not silindi.', bookmark: 'İşaret kaldırıldı.' }[item.type] || 'Vurgu kaldırıldı.');
        }

        function editNote() {
            release();
            const note = record('note');
            const field = element('textarea');
            field.rows = 3;
            field.maxLength = 2000;
            field.placeholder = 'Notunuzu yazın…';
            field.setAttribute('aria-label', 'Notunuz');
            field.value = note?.note || '';
            const row = element('div', 'book-selection-row');
            row.append(button('İptal', actions));
            if (note) row.append(button('Sil', () => remove(note), 'fa-solid fa-trash-can'));
            row.append(button('Kaydet', () => {
                if (!field.value.trim()) {
                    field.focus();
                    return toast('Bir not yazın.');
                }
                if (!save('note', { note: field.value.trim() })) return;
                close();
                decorate();
                toast('Not kaydedildi.');
            }));
            render('note', field, row);
            field.focus({ preventScroll: true });
        }

        function palette(change) {
            const current = record('highlight');
            let item = current;
            if (!current || Object.keys(change).length) {
                item = save('highlight', { color: DEFAULT_COLOR, mode: 'fill', ...current, ...change });
                if (!item) return;
                release();
                decorate();
            }
            const modes = element('div', 'book-selection-row');
            const colors = element('div', 'book-selection-row');
            const controls = element('div', 'book-selection-row');
            for (const [mode, label] of Object.entries(STYLES)) {
                const option = button(label, () => palette({ mode }), '', item.mode === mode);
                option.dataset.mode = mode;
                option.append(element('b', '', 'A'));
                modes.append(option);
            }
            colors.append(button('Geri', actions, 'fa-solid fa-chevron-left'));
            for (const [color, label] of Object.entries(COLORS)) {
                const option = button(label, () => palette({ color }), 'book-selection-color', item.color === color);
                option.firstChild.style.backgroundColor = color;
                colors.append(option);
            }
            controls.append(
                button('Kalın', () => palette({ bold: !item.bold }), 'fa-solid fa-bold', Boolean(item.bold)),
                button('İtalik', () => palette({ italic: !item.italic }), 'fa-solid fa-italic', Boolean(item.italic)),
                button('Sil', () => remove(item), 'fa-regular fa-trash-can'),
                button('Tamam', close)
            );
            bar.style.setProperty('--book-selection-sample', Object.hasOwn(COLORS, item.color) ? item.color : DEFAULT_COLOR);
            render('palette', modes, colors, controls);
        }

        function show(quote, rect, native) {
            active = quote;
            nativeSelection = native;
            anchor = {
                x: rect.left + rect.width / 2,
                top: rect.top + window.scrollY,
                bottom: rect.bottom + window.scrollY
            };
            const word = singleTerm(quote.text, api.book?.()?.kind === 'risale');
            if (word && native) api.lookup(word, { silent: true });
            actions();
        }

        function selectionChanged() {
            window.clearTimeout(timer);
            const selection = window.getSelection();
            if (!selection?.rangeCount || selection.isCollapsed || !body.contains(selection.anchorNode)) {
                if (nativeSelection && !bar.contains(document.activeElement)) close();
                return;
            }
            // Parmağın seçim tutamacını hareket ettirdiği her adımda lügat açılmasın.
            timer = window.setTimeout(() => {
                if (selection.isCollapsed || !selection.rangeCount) return;
                const range = selection.getRangeAt(0);
                const quote = readSelection(api, range);
                if (!quote) return close();
                show(quote, range.getBoundingClientRect(), true);
            }, 120);
        }

        function bookClick(event) {
            if (window.getSelection()?.isCollapsed === false) return;
            const mark = event.target.closest('[data-book-mark], [data-book-flag]');
            if (!mark) return close();
            event.stopPropagation();
            const item = api.items().find(entry => entry.id === (mark.dataset.bookMark || mark.dataset.bookFlag));
            if (!item) return close();
            const { text, parts, position } = item;
            if (item.type === 'collection') {
                close();
                api.openCollect({ text, parts, position }, item);
                return;
            }
            show({ text, parts, position }, mark.getBoundingClientRect(), false);
            if (item.type === 'note') editNote();
        }

        function attach() {
            if (listeners) return;
            listeners = new AbortController();
            const { signal } = listeners;
            host.appendChild(bar);
            decorate();
            document.addEventListener('selectionchange', selectionChanged, { signal });
            body.addEventListener('click', bookClick, { capture: true, signal });
            body.addEventListener('contextmenu', event => {
                if (event.target.closest(BLOCKS) && window.getSelection()?.isCollapsed === false) event.preventDefault();
            }, { signal });
            window.addEventListener('resize', place, { signal });
            window.addEventListener('scroll', place, { passive: true, signal });
            window.visualViewport?.addEventListener('resize', place, { signal });
        }

        function detach() {
            listeners?.abort();
            listeners = null;
            close();
            bar.remove();
        }

        // Düğmenin odağı devralarak yerel seçimi tıklama gelmeden silmesini önle.
        bar.addEventListener('pointerdown', event => {
            if (event.target.closest('button')) event.preventDefault();
        });
        bar.addEventListener('click', event => event.stopPropagation());
        return { attach, detach, decorate, close, isOpen: () => Boolean(active) };
    }

    window.RoTaKipBookSelection = { create, copy, share };
})();

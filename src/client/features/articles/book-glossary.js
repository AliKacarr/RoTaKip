/* Kitaplık • Hızlı lügat. Kısa sözlük her zaman, ortak geniş paket Risale kitaplarında kullanılır. */
(function () {
    'use strict';

    // İsim çekimlerine bakarken kelimenin başını keserek rasgele eşleşme üretme.
    const ENDING = /^'?(?:lar|ler)?(?:[ıiuü]?[mn]|[ıiuü]m[ıiuü]z|[ıiuü]n[ıiuü]z|s?[ıiuü]|l[ıiuü])?(?:[ny]?[aeıiuü]|n?[dt][ae](?:n|ki)?|n?[ıiuü]n|yl[ae]|l[ae]|[dt][ıiuü]r)?$/;
    const WORD = /\p{L}[\p{L}\p{M}]*(?:['’ʼ‘][\p{L}\p{M}]+)*/gu;
    const GLOSSARY_URL = '/api/books/glossary/risale';
    let basic;
    let risale;
    let pending;

    function key(value) {
        return value.normalize('NFC').toLocaleLowerCase('tr-TR')
            .replace(/[’ʼ‘]/g, "'")
            .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
            .replace(/ٱ/g, 'ا').replace(/ی/g, 'ي');
    }

    function simplify(id) {
        return id.replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
    }

    function loadDictionary(data) {
        const entries = data ? [...basic.entries] : [];
        const index = new Map(data ? basic.index : []);
        function add(entry) {
            const { word, script, aliases = [] } = entry;
            entry.prefix = simplify(key(word));
            entry.scriptKey = script ? key(script) : '';
            entries.push(entry);
            const forms = [word, ...aliases];
            if (script) forms.push(script);
            // Şapkasız yazılışı ayrı bir anlama gelen sözcükleri karıştırma.
            if (!['âdem', 'âdet', 'âlem', 'sûre', 'yakîn', 'hayâ', 'cihât', 'şehîr', 'sânî'].includes(word)) {
                forms.push(entry.prefix);
            }
            for (const form of forms) {
                const id = key(form);
                if (data && basic.index.has(id)) continue;
                // Aynı yazılış birden fazla maddeye karşılık gelebilir (âlem, âlim).
                if (!index.has(id)) index.set(id, entry);
                else if (index.get(id) !== entry) index.set(id, null);
            }
        }
        if (data) {
            for (const entry of data.entries) add(entry);
            // “Kalbî” sıfatı, “kalbin” ve “kalbimde” gibi çekimleri gölgelemesin.
            for (const { word } of data.entries) {
                if (!word.endsWith('î')) continue;
                const id = simplify(key(word));
                if (index.has(id.slice(0, -1)) && index.get(id)?.word === word) index.delete(id);
            }
        } else {
            for (const row of window.RoTaKipBookGlossaryData.split(/\r?\n/)) {
                const [word, script, definition, aliases] = row.split('|');
                add({ word, script, definition, aliases: aliases?.split(',') });
            }
        }
        return { entries, index };
    }

    async function fetchRisale() {
        // Android'de saklamayı offline-worker üstlenir. Web'de son sağlam yanıtı koru.
        let cache;
        try {
            if (!window.isNativeApp?.() || !window.navigator?.serviceWorker?.controller) {
                cache = await window.caches?.open('rotakip-books-v1');
            }
        } catch (_error) {
            // Depolama kapalı olsa da çevrimiçi sözlük kullanılabilir.
        }
        try {
            const response = await window.fetch(GLOSSARY_URL);
            if (!response.ok) throw new Error('Lügat alınamadı.');
            const copy = cache && response.clone();
            const data = await response.json();
            if (!data?.success || !data.contentVersion || !Array.isArray(data.entries) || !data.entries.length
                || !data.entries.every(entry => typeof entry?.word === 'string' && entry.word
                    && typeof entry.definition === 'string' && entry.definition)) {
                throw new Error('Lügat paketi geçersiz.');
            }
            const result = loadDictionary(data);
            if (cache) await cache.put(GLOSSARY_URL, copy).catch(() => {});
            return result;
        } catch (error) {
            const saved = await cache?.match(GLOSSARY_URL);
            if (!saved) throw error;
            return loadDictionary(await saved.json());
        }
    }

    function find(value, dictionary) {
        const { index } = dictionary;
        const id = key(value);
        if (index.has(id)) return index.get(id);
        if (/^\p{Script=Arabic}/u.test(id)) {
            return id.startsWith('ال') && id.length > 4 ? index.get(id.slice(2)) : null;
        }
        const simplified = simplify(id);
        if (index.has(simplified)) return index.get(simplified);
        for (let length = id.length - 1; length >= Math.max(3, id.length - 14); length--) {
            if (ENDING.test(id.slice(length))) {
                const match = index.get(id.slice(0, length)) || index.get(simplified.slice(0, length));
                if (match) return match;
            }
        }
        return null;
    }

    // Cümleler bölündükten sonra, kişisel vurgular tekrar uygulanmadan önce çalışır.
    // Metin aynı kalır, notlar ve vurgular aynı karakter aralıklarını kullanır.
    function decorate(root, enabled, dictionary) {
        const version = dictionary === risale ? 'risale' : '1';
        if (!enabled || (version === 'risale' && root.querySelector?.('[data-glossed="1"]'))) {
            const parents = new Set();
            for (const word of root.querySelectorAll('.book-word')) {
                parents.add(word.parentNode);
                word.replaceWith(...word.childNodes);
            }
            for (const parent of parents) parent.normalize();
            for (const block of root.querySelectorAll('[data-glossed]')) delete block.dataset.glossed;
            if (!enabled) return;
        }
        const matches = new Map();
        const blocks = '.library-page p, .library-ayah-ar, .library-ayah-meal, .library-mushaf-verse, .library-besmele';
        for (const block of root.querySelectorAll(blocks)) {
            if (block.dataset.glossed) continue;
            block.dataset.glossed = version;
            const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
            const nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);
            for (const node of nodes) {
                const text = node.data;
                let start = 0;
                let fragment;
                for (const match of text.matchAll(WORD)) {
                    const word = match[0];
                    if (!matches.has(word)) matches.set(word, Boolean(find(word, dictionary)));
                    if (!matches.get(word)) continue;
                    fragment ||= document.createDocumentFragment();
                    const link = element('span', 'book-word', word);
                    link.setAttribute('role', 'button');
                    link.tabIndex = 0;
                    link.setAttribute('aria-label', word + ' anlamı');
                    fragment.append(text.slice(start, match.index), link);
                    start = match.index + word.length;
                }
                if (!fragment) continue;
                fragment.append(text.slice(start));
                node.replaceWith(fragment);
            }
        }
    }

    function wordAt(body, { clientX: x, clientY: y }) {
        const caret = document.caretPositionFromPoint?.(x, y);
        const range = caret ? document.createRange() : document.caretRangeFromPoint?.(x, y);
        if (!range) return '';
        const node = caret?.offsetNode || range.startContainer;
        const offset = caret?.offset ?? range.startOffset;
        if (node.nodeType !== 3 || !body.contains(node)) return '';
        const block = node.parentElement.closest('p, h2, .library-mushaf-verse');
        if (!block || block.closest('button, nav, .library-reader-end, .library-sure-head')) return '';

        // Caret, satırın boşluğuna dokunulduğunda da en yakın karakteri verir.
        // Yalnızca gerçekten dokunulan harfi ve o harfin bulunduğu sözcüğü al.
        for (const i of [offset, offset - 1]) {
            if (i < 0 || i >= node.length || !/[\p{L}\p{M}'’ʼ‘]/u.test(node.data[i])) continue;
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rect = range.getBoundingClientRect();
            if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
            // Vurgu etiketleri bir sözcüğü birkaç metin düğümüne bölebilir.
            range.selectNodeContents(block);
            range.setEnd(node, i);
            const start = range.toString().length;
            for (const match of block.textContent.matchAll(WORD)) {
                if (start < match.index) break;
                if (start < match.index + match[0].length) return match[0];
            }
        }
        return '';
    }

    function element(tag, className, text) {
        const item = document.createElement(tag);
        item.className = className;
        if (text) item.textContent = text;
        return item;
    }

    function button(label, icon, action) {
        const item = element('button', 'book-glossary-button');
        item.type = 'button';
        item.setAttribute('aria-label', label);
        item.title = label;
        const glyph = element('i', icon);
        glyph.setAttribute('aria-hidden', 'true');
        item.append(glyph);
        item.addEventListener('click', action);
        return item;
    }

    function create(api) {
        basic ||= loadDictionary();
        const isRisale = () => api.book?.()?.kind === 'risale';
        const current = () => isRisale() && risale ? risale : basic;
        let panel;
        let lookupId = 0;

        function prepare() {
            if (!isRisale() || risale) return null;
            pending ||= fetchRisale().then(result => {
                risale = result;
                return true;
            }).catch(() => false).finally(() => { pending = null; });
            return pending;
        }

        function close() {
            lookupId++;
            panel?.remove();
            panel = null;
        }

        function addMenu(header, text) {
            const menu = element('div', 'book-glossary-menu');
            const toggle = button('Lügat işlemleri', 'fa-solid fa-ellipsis-vertical', () => setOpen(menu.hidden));
            const setOpen = open => {
                menu.hidden = !open;
                toggle.setAttribute('aria-expanded', String(open));
            };
            setOpen(false);
            for (const [label, icon, action] of [
                ['Kopyala', 'fa-regular fa-copy', api.copy],
                ['Paylaş', 'fa-solid fa-share-nodes', api.share]
            ]) {
                const item = button(label, icon, () => {
                    setOpen(false);
                    action(text);
                });
                item.append(label);
                menu.append(item);
            }
            header.append(toggle, menu);
            panel.addEventListener('click', event => {
                if (!toggle.contains(event.target)) setOpen(false);
            });
        }

        function addSearch(word) {
            const form = element('form', 'book-glossary-search');
            const field = element('input', 'book-glossary-field');
            field.type = 'search';
            field.maxLength = 64;
            field.placeholder = 'Lügatte ara';
            field.setAttribute('aria-label', field.placeholder);
            field.value = word;
            const submit = button('Ara', 'fa-solid fa-magnifying-glass', () => lookup(field.value));
            form.addEventListener('submit', event => {
                event.preventDefault();
                lookup(field.value);
            });
            form.append(field, submit);
            const results = element('div', 'book-glossary-results');
            const external = element('a', 'book-glossary-external', 'TDK Sözlük’te ara ↗');
            external.target = '_blank';
            external.rel = 'noopener noreferrer';
            const update = () => {
                const input = key(field.value.trim());
                external.hidden = !input;
                external.href = 'https://sozluk.gov.tr/?ara=' + encodeURIComponent(input);
                results.replaceChildren();
                const prefix = simplify(input);
                for (const entry of current().entries) {
                    if (!entry.prefix.startsWith(prefix) && !entry.scriptKey.startsWith(input)
                        && !entry.aliases?.some(alias => simplify(key(alias)).startsWith(prefix))) continue;
                    const result = element('button', 'book-glossary-suggestion', entry.word);
                    result.type = 'button';
                    result.addEventListener('click', () => lookup(entry.word));
                    results.append(result);
                    if (results.childElementCount === 5) break;
                }
            };
            field.addEventListener('input', () => {
                lookupId++;
                update();
            });
            update();
            panel.append(form, results, external);
        }

        function lookup(value, { silent = false } = {}) {
            const word = String(value || '').trim().replace(/^[^\p{L}]+|[^\p{L}\p{M}]+$/gu, '').slice(0, 64);
            const entry = find(word, current());
            close();
            if (!entry && isRisale() && pending) {
                const id = lookupId;
                pending.then(() => {
                    if (id === lookupId && isRisale()) lookup(word, { silent });
                });
            }
            if (!entry && silent) return false;
            panel = element('aside', 'book-glossary');
            panel.setAttribute('aria-label', 'Hızlı lügat');
            panel.addEventListener('click', event => event.stopPropagation());
            panel.addEventListener('pointerdown', event => {
                if (event.target.closest('button')) event.preventDefault();
            });
            const header = element('div', 'book-glossary-heading');
            const title = element('strong', 'book-glossary-title', entry?.word || word || 'Hızlı lügat');
            title.dir = 'auto';
            header.append(title);
            if (entry?.script) {
                const spelling = element('span', 'book-glossary-script', entry.script);
                spelling.dir = 'rtl';
                spelling.lang = 'ota';
                header.append(spelling);
            }
            if (entry) {
                addMenu(header, [entry.word, entry.script, entry.definition].filter(Boolean).join('\n'));
            }
            header.append(button('Lügati kapat', 'fa-solid fa-xmark', close));
            panel.append(header);
            if (entry || word) {
                const fallback = isRisale() && !risale
                    ? (pending ? 'Risale-i Nur lügati yükleniyor…' : 'Geniş lügat yüklenemedi. Kelime kısa lügatte bulunamadı.')
                    : 'Bu kelime lügatte bulunamadı.';
                const message = element('div', 'book-glossary-meaning', entry?.definition || fallback);
                message.setAttribute('role', 'status');
                panel.append(message);
            }
            if (!entry) addSearch(word);
            const grip = element('div', 'book-glossary-grip');
            grip.setAttribute('aria-hidden', 'true');
            grip.addEventListener('pointerdown', event => {
                grip.setPointerCapture(event.pointerId);
                grip.onpointerup = end => {
                    if (end.clientY < event.clientY - 12) close();
                };
            });
            panel.append(grip);
            api.host.append(panel);
            return Boolean(entry);
        }

        return {
            prepare, lookup, close, isOpen: () => Boolean(panel),
            decorate: (root, enabled) => decorate(root, enabled, current()),
            wordAt: event => wordAt(api.body, event)
        };
    }

    window.RoTaKipBookGlossary = { create };
})();

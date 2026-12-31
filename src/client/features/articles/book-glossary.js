/* Kitaplık • Hızlı lügat. Kısa sözlük her zaman, ortak geniş paket Risale kitaplarında kullanılır. */
(function () {
    'use strict';

    // İsim çekimlerine bakarken kelimenin başını keserek rasgele eşleşme üretme.
    const ENDING = /^'?(?:lar|ler)?(?:[ıiuü]?[mn]|[ıiuü]m[ıiuü]z|[ıiuü]n[ıiuü]z|s?[ıiuü]|l[ıiuü])?(?:[ny]?[aeıiuü]|n?[dt][ae](?:n|ki)?|n?[ıiuü]n|yl[ae]|l[ae]|[dt][ıiuü]r)?$/;
    const WORD = /\p{L}[\p{L}\p{M}]*(?:['’ʼ‘][\p{L}\p{M}]+)*/gu;
    const NEXT_PART = /['’ʼ‘]?[-‑‐]y?[ıiİuü]\s+\p{L}[\p{L}\p{M}]*(?:['’ʼ‘][\p{L}\p{M}]+)*/iuy;
    const DISTINCT_SPELLINGS = new Set([
        'âdem', 'âdet', 'âlem', 'sûre', 'yakîn', 'hayâ', 'cihât', 'şehîr', 'sânî',
        'âl', 'âlî', 'dâhî', 'dâr', 'hâlî', 'nâs', 'nâr', 'kâr', 'âb', 'sû', 'hû', 'cây',
        'benî', 'zîr', 'âmm', 'atâ', 'âlemîn', 'muhakkikîn', 'müslimîn', 'yakînî', 'surî',
        'âyâ', 'asâ', 'fehîm', 'îma', 'sâmi', 'yâr', 'râz', 'âmâ', 'hûr', 'sâtı', 'çâr', 'pîr',
        'fâsıl', 'şefî', 'dâd', 'dâhiye', 'def’î', 'zıllî', 'evvelîn', 'mükellefîn', 'bâr', 'bâz', 'alâ'
    ]);
    // "yedi", "adlı", "inse" gibi sözcükler kısa köklerin çekimi sayılmasın.
    const EXACT_FORMS = new Set([
        'yed', 'adl', 'ins', 'hat', 'ayn', 'ber', 'bende', 'heme', 'kal', 'dem', 'tab', 'cûd', 'avn',
        'sur', 'kut', 'sad', 'asm', 'ekl', 'elf', 'hayt', 'kalen', 'fevz', 'fer', 'ind', 'neml', 'teşri',
        'keş', 'kayser', 'atid', 'ser', 'add'
    ]);
    const GLOSSARY_URL = '/api/books/glossary/risale';
    let basic;
    let risale;
    let pending;

    function key(value) {
        return value.normalize('NFC').toLocaleLowerCase('tr-TR')
            .replace(/[’ʼ‘]/g, "'")
            .replace(/[‑‐]/g, '-').replace(/'(?=-)/g, '').replace(/\s+/g, ' ')
            .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
            .replace(/ٱ/g, 'ا').replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/ە/g, 'ه');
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
            if (!DISTINCT_SPELLINGS.has(word)) {
                forms.push(entry.prefix);
            }
            for (const form of forms) {
                const id = key(form);
                // Latin yazımda kısa sözlüğü koru. Ortak Arap harfli yazımlarda bir anlamı rastgele seçme.
                if (data && id !== entry.scriptKey && basic.index.has(id)) continue;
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
                // Şapkasız yazılışı açıkça verilen madde (safi, ümmi) korunur.
                if (index.get(id)?.aliases?.includes(id)) continue;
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

    // Arapça ibare paketi (sunucuda `risale-ibare`). Bozuksa lügat yine çalışır, yalnız ibareler tanınmaz.
    function loadPassages(data) {
        const ibare = window.RoTaKipBookIbare;
        if (!ibare || !data?.contentVersion || !Array.isArray(data.entries) || !data.entries.length
            || !data.ayat || typeof data.ayat !== 'object' || !data.sures || typeof data.sures !== 'object') return null;
        const valid = data.entries.every(entry => typeof entry?.key === 'string' && entry.key && (Array.isArray(entry.ref)
            ? entry.ref.length === 3 && entry.ref.every(Number.isInteger)
                && typeof data.ayat[entry.ref[0] + ':' + entry.ref[1]] === 'string'
            : typeof entry.meaning === 'string' && entry.meaning));
        return valid ? { ...data, index: ibare.createIndex(data.entries) } : null;
    }

    function loadPack(data) {
        const result = loadDictionary(data);
        result.passages = loadPassages(data.passages);
        return result;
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
            const result = loadPack(data);
            if (cache) await cache.put(GLOSSARY_URL, copy).catch(() => {});
            return result;
        } catch (error) {
            const saved = await cache?.match(GLOSSARY_URL);
            if (!saved) throw error;
            return loadPack(await saved.json());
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
                const stem = id.slice(0, length);
                if (EXACT_FORMS.has(stem) && id[length] !== "'") continue;
                const match = index.get(stem) || index.get(simplified.slice(0, length));
                if (match) return match;
            }
        }
        return null;
    }

    // Yazılan harflerle başlayan maddeler (şapkasız, Arap harfli ve takma yazılışlar dahil).
    function suggest(dictionary, value, limit) {
        const input = key(String(value || '').trim());
        if (!input) return [];
        const prefix = simplify(input);
        const found = [];
        for (const entry of dictionary.entries) {
            if (!entry.prefix.startsWith(prefix) && !entry.scriptKey.startsWith(input)
                && !entry.aliases?.some(alias => simplify(key(alias)).startsWith(prefix))) continue;
            found.push(entry);
            if (found.length === limit) break;
        }
        return found;
    }

    // Kitap dışında (Araçlarım › Lügat) kullanılan arama: kısa sözlük hemen, geniş paket yüklenince.
    function browse() {
        basic ||= loadDictionary();
        const current = () => risale || basic;
        return {
            ready: () => Boolean(risale),
            load() {
                if (risale) return Promise.resolve(true);
                pending ||= fetchRisale().then(result => {
                    risale = result;
                    return true;
                }).catch(() => false).finally(() => { pending = null; });
                return pending;
            },
            suggest: (value, limit = 40) => suggest(current(), value, limit),
            find: value => find(String(value || '').trim().slice(0, 64), current())
        };
    }

    // En uzun kayıtlı terkibi tek bağlantı yap. Bilinmeyen terkipte tek tek kelimelere dön.
    function markedTerm(text, match, dictionary, matches) {
        let word = match[0];
        let end = match.index + word.length;
        if (dictionary === risale && /['’ʼ‘‑‐-]/.test(text[end])) {
            for (let i = 0; i < 2; i++) {
                NEXT_PART.lastIndex = end;
                if (!NEXT_PART.test(text)) break;
                end = NEXT_PART.lastIndex;
                const term = text.slice(match.index, end);
                if (!matches.has(term)) matches.set(term, Boolean(find(term, dictionary)));
                if (matches.get(term)) word = term;
            }
        }
        if (!matches.has(word)) matches.set(word, Boolean(find(word, dictionary)));
        return matches.get(word) ? word : null;
    }

    // Tanınan Arapça ibareleri (ayet alıntısı ya da açıklaması yazılmış ibare) dokunulabilir yapar. İbare
    // birkaç metin düğümüne (vurgu, hâşiye) yayılabilir: her parça aynı kaydı taşır, metin değişmez.
    const passageOf = new WeakMap();

    function markPassages(block, passages) {
        const text = block.textContent;
        const found = window.RoTaKipBookIbare.segments(text, passages.index);
        if (!found.length) return;
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        const nodes = [];
        for (let offset = 0; walker.nextNode(); offset += walker.currentNode.data.length) {
            nodes.push({ node: walker.currentNode, start: offset });
        }
        // Sondan başa: bölünen düğümün baş kısmı aynı nesnede, aynı konumda kalır.
        for (const segment of found.reverse()) {
            const record = { entry: segment.entry, text: text.slice(segment.start, segment.end).replace(/\s+/g, ' ').trim() };
            for (let i = nodes.length - 1; i >= 0; i--) {
                const { node, start } = nodes[i];
                const length = node.data.length;
                if (start + length <= segment.start || start >= segment.end) continue;
                let part = node;
                const to = Math.min(segment.end - start, length);
                const from = Math.max(segment.start - start, 0);
                if (to < length) part.splitText(to);
                if (from > 0) part = part.splitText(from);
                if (!part.data.trim()) continue;
                const link = element('span', 'book-passage');
                link.setAttribute('role', 'button');
                link.tabIndex = 0;
                link.setAttribute('aria-label', 'Arapça ibarenin anlamı');
                passageOf.set(link, record);
                part.replaceWith(link);
                link.append(part);
            }
        }
    }

    // Cümleler bölündükten sonra, kişisel vurgular tekrar uygulanmadan önce çalışır.
    // Metin aynı kalır, notlar ve vurgular aynı karakter aralıklarını kullanır.
    // Hızlı lügat (`enabled`) kapalıyken Risale'de yalnız Arapça ibareler ve kelimeler işaretlenir; görünüşleri
    // düz metin gibidir (renk ve çizgi .has-glossary ile gelir), dokununca anlamları yine açılır.
    function decorate(root, enabled, dictionary) {
        const passages = dictionary === risale ? risale?.passages : null;
        let version = dictionary === risale ? 'arapca' : '';
        if (enabled) version = dictionary === risale ? 'risale' : '1';
        if (Array.from(root.querySelectorAll('[data-glossed]')).some(block => block.dataset.glossed !== version)) {
            const parents = new Set();
            for (const word of root.querySelectorAll('.book-word, .book-passage')) {
                parents.add(word.parentNode);
                word.replaceWith(...word.childNodes);
            }
            for (const parent of parents) parent.normalize();
            for (const block of root.querySelectorAll('[data-glossed]')) delete block.dataset.glossed;
        }
        if (!version) return;
        const matches = new Map();
        const blocks = '.library-page p, .library-ayah-ar, .library-ayah-meal, .library-mushaf-verse, .library-besmele, .tefekkur-pencere-text p';
        for (const block of root.querySelectorAll(blocks)) {
            if (block.dataset.glossed) continue;
            block.dataset.glossed = version;
            if (passages && /[\u0621-\u064A]/.test(block.textContent)) markPassages(block, passages);
            if (!enabled && !/[\u0621-\u064A]/.test(block.textContent)) continue;
            const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
            const nodes = [];
            while (walker.nextNode()) {
                // İbarenin içindeki kelimeler ayrıca renklenmez; dokunuş ibarenin tamamını açar.
                if (!passages || !walker.currentNode.parentNode?.closest('.book-passage')) nodes.push(walker.currentNode);
            }
            for (const node of nodes) {
                const text = node.data;
                let start = 0;
                let fragment;
                for (const match of text.matchAll(WORD)) {
                    if (match.index < start || (!enabled && !/^\p{Script=Arabic}/u.test(match[0]))) continue;
                    const word = markedTerm(text, match, dictionary, matches);
                    if (!word) continue;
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

    function addTextMenu(panel, header, text, api, label) {
        const menu = element('div', 'book-glossary-menu');
        const toggle = button(label, 'fa-solid fa-ellipsis-vertical', () => setOpen(menu.hidden));
        const setOpen = open => {
            menu.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
        };
        setOpen(false);
        for (const [name, icon, action] of [
            ['Kopyala', 'fa-regular fa-copy', api.copy],
            ['Paylaş', 'fa-solid fa-share-nodes', api.share]
        ]) {
            const item = button(name, icon, () => {
                setOpen(false);
                toggle.focus({ preventScroll: true });
                action(text);
            });
            item.append(name);
            menu.append(item);
        }
        header.append(toggle, menu);
        panel.addEventListener('click', event => {
            if (!toggle.contains(event.target)) setOpen(false);
        });
        panel.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || menu.hidden) return;
            event.preventDefault();
            setOpen(false);
            toggle.focus({ preventScroll: true });
        });
    }

    function enableDrag(panel, close) {
        let drag;
        panel.addEventListener('pointerdown', event => {
            if (event.target.closest('button')) {
                event.preventDefault();
                return;
            }
            if (drag || event.button !== 0 || !event.isPrimary || event.target.closest('input, a, form, .book-glossary-menu, .book-glossary-results')) return;
            const header = event.target.closest('.book-glossary-heading');
            if (!header && !event.target.closest('.book-glossary-grip') && panel.scrollHeight > panel.clientHeight) return;
            panel.setPointerCapture(event.pointerId);
            const height = panel.offsetHeight;
            // Başlık ekranın üst kenarına çok yakın, parmak burada daha az yol alabilir.
            const threshold = Math.min(header ? 20 : 80, height * .25);
            drag = { id: event.pointerId, start: event.clientY, distance: 0, height, threshold };
        });
        panel.addEventListener('pointermove', event => {
            if (event.pointerId !== drag?.id || panel.inert) return;
            const distance = Math.max(0, Math.min(drag.height, drag.start - event.clientY));
            if (!drag.distance && distance < 4) return;
            drag.distance = distance;
            if (!panel.classList.contains('is-dragging')) {
                panel.classList.remove('is-entering');
                panel.classList.add('is-dragging');
            }
            panel.style.setProperty('--glossary-drag', -distance + 'px');
        });
        function release(event) {
            if (event.pointerId !== drag?.id) return;
            const { distance, threshold } = drag;
            drag = null;
            if (panel.inert || !panel.classList.contains('is-dragging')) return;
            if (event.type === 'pointerup' && distance >= threshold) {
                close();
                return;
            }
            panel.classList.remove('is-dragging');
            panel.style.removeProperty('--glossary-drag');
        }
        panel.addEventListener('pointerup', release);
        panel.addEventListener('pointercancel', release);
        panel.addEventListener('lostpointercapture', release);
    }

    function create(api) {
        basic ||= loadDictionary();
        const isRisale = () => api.book?.()?.kind === 'risale';
        const current = () => isRisale() && risale ? risale : basic;
        let panel;
        let leaving;
        let lookupId = 0;

        function prepare() {
            if (!isRisale() || risale) return null;
            pending ||= fetchRisale().then(result => {
                risale = result;
                return true;
            }).catch(() => false).finally(() => { pending = null; });
            return pending;
        }

        function close({ immediate = false } = {}) {
            lookupId++;
            if (immediate) {
                leaving?.remove();
                leaving = null;
            }
            if (!panel) return;
            const old = panel;
            panel = null;
            if (immediate) return old.remove();
            old.inert = true;
            old.className = 'book-glossary is-closing';
            const motion = old.getAnimations?.().find(item => item.transitionProperty === 'transform');
            if (!motion) return old.remove();
            leaving = old;
            const finish = () => {
                if (leaving !== old) return;
                old.remove();
                leaving = null;
            };
            motion.finished.then(finish, finish);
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
                for (const entry of suggest(current(), field.value, 5)) {
                    const result = element('button', 'book-glossary-suggestion', entry.word);
                    result.type = 'button';
                    result.addEventListener('click', () => lookup(entry.word));
                    results.append(result);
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
            const wasOpen = Boolean(panel);
            close({ immediate: true });
            if (!entry && isRisale() && pending) {
                const id = lookupId;
                pending.then(() => {
                    if (id === lookupId && isRisale()) lookup(word, { silent });
                });
            }
            if (!entry && silent) return false;
            panel = element('aside', wasOpen ? 'book-glossary' : 'book-glossary is-entering');
            panel.setAttribute('aria-label', 'Hızlı lügat');
            panel.addEventListener('click', event => event.stopPropagation());
            enableDrag(panel, close);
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
                addTextMenu(panel, header, [entry.word, entry.script, entry.definition].filter(Boolean).join('\n'), api, 'Lügat işlemleri');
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
            panel.append(grip);
            api.host.append(panel);
            return Boolean(entry);
        }

        function ayahTitle(passages, [sure, from, to]) {
            const name = passages.sures[sure] || sure + '.';
            return name + ' Sûresi, ' + (from === to ? from + '. ayet' : from + '-' + to + '. ayetler');
        }

        // Ortak meali olan ayetler (Diyanet Vakfı "(5-7) …") bir kez yazılır.
        function ayahMeaning(passages, [sure, from, to]) {
            const lines = [];
            let previous;
            for (let n = from; n <= to; n++) {
                const meal = passages.ayat[sure + ':' + n];
                if (!meal || meal === previous) continue;
                previous = meal;
                lines.push(from === to || meal.startsWith('(') ? meal : n + '. ' + meal);
            }
            return lines.join('\n');
        }

        // Tanınan Arapça ibare: ayet alıntısında sure, ayet ve meal; diğerlerinde RoTaKip'in açıklaması.
        function lookupPassage(target) {
            const record = passageOf.get(target);
            const passages = risale?.passages;
            if (!record || !passages) return false;
            const { entry, text } = record;
            const wasOpen = Boolean(panel);
            close({ immediate: true });
            panel = element('aside', wasOpen ? 'book-glossary is-passage' : 'book-glossary is-passage is-entering');
            panel.setAttribute('aria-label', 'Arapça ibare');
            panel.addEventListener('click', event => event.stopPropagation());
            enableDrag(panel, close);
            const header = element('div', 'book-glossary-heading');
            const label = entry.ref ? ayahTitle(passages, entry.ref) : entry.source || 'Arapça ibare';
            const meaning = entry.ref ? ayahMeaning(passages, entry.ref) : entry.meaning;
            header.append(element('strong', 'book-glossary-title', label));
            addTextMenu(panel, header, [text, label, meaning].join('\n'), api, 'İbare işlemleri');
            header.append(button('Lügati kapat', 'fa-solid fa-xmark', close));
            panel.append(header);
            const arabic = element('p', 'book-glossary-passage', text);
            arabic.dir = 'rtl';
            arabic.lang = 'ar';
            panel.append(arabic);
            if (entry.partial) panel.append(element('p', 'book-glossary-note', 'Ayetin bir kısmı. Meal ayetin tamamınındır.'));
            const message = element('div', 'book-glossary-meaning', meaning);
            message.setAttribute('role', 'status');
            panel.append(message);
            if (entry.ref && api.goTo) {
                const [sure, ayet, last] = entry.ref;
                const open = element('button', 'book-glossary-open', ayet === last ? 'Ayeti Kur’an’da aç' : 'Ayetleri Kur’an’da aç');
                open.type = 'button';
                open.addEventListener('click', () => {
                    close();
                    api.goTo({ slug: 'kuran-i-kerim', position: { sure, ayet } });
                });
                panel.append(open);
            }
            const grip = element('div', 'book-glossary-grip');
            grip.setAttribute('aria-hidden', 'true');
            panel.append(grip);
            api.host.append(panel);
            return true;
        }

        // Seçimin (basılı tutma) içinde kaldığı ibare. Tarayıcı seçimin sonunu komşu düğüme koyabildiği için
        // düğümlere değil, seçilen harflerin ibarenin parçası olmasına bakılır.
        function findPassage(root, range) {
            const text = range.toString();
            const id = /\p{Script=Latin}/u.test(text) ? '' : window.RoTaKipBookIbare.keyOf(text);
            if (!id) return null;
            const matches = Array.from(root.querySelectorAll('.book-passage'))
                .filter(node => range.intersectsNode(node) && passageOf.get(node)?.entry.key.includes(id));
            // Yan yana iki ibarede aynı kelime geçebilir: seçimin başladığı ibare önceliklidir.
            return matches.find(node => node.contains(range.startContainer)) || matches[0] || null;
        }

        return {
            prepare, lookup, lookupPassage, findPassage, close, isOpen: () => Boolean(panel),
            decorate: (root, enabled) => decorate(root, enabled, current())
        };
    }

    window.RoTaKipBookGlossary = { create, addTextMenu, browse };
})();

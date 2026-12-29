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

    // Fosforlu kalem darbesi: her vurgunun kimliğinden (aynı kimlik hep aynı çizimi verir) üretilen bir SVG.
    // Kenarlar rastgele dalgalıdır, uçlar düzensizdir, sağ uç hafif yukarıdadır; dolgunun tonu soldan sağa
    // değişir ve içinde açık/koyu fırça izleri vardır. Arka plan olarak %100 x %100 gerildiği için genişliğe
    // göre uzar; yarı saydam olduğundan yazı rengi korunur.
    const markArtCache = new Map();

    function seededRandom(seed) {
        let state = seed >>> 0;
        return function () {
            state = (state + 0x6D2B79F5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Noktalardan geçen yumuşak eğri (Catmull-Rom'dan Bézier'e); ilk noktaya çizgiyle gidilmez, "C" parçaları döner.
    function smoothCurve(points) {
        let path = '';
        for (let i = 0; i < points.length - 1; i += 1) {
            const p0 = points[Math.max(i - 1, 0)];
            const p1 = points[i];
            const p2 = points[i + 1];
            const p3 = points[Math.min(i + 2, points.length - 1)];
            const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
            const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
            path += ` C${c1.map(n => n.toFixed(1))} ${c2.map(n => n.toFixed(1))} ${p2.map(n => n.toFixed(1))}`;
        }
        return path;
    }

    function hexToRgb(hex) {
        const value = parseInt(String(hex).replace('#', ''), 16);
        return Number.isFinite(value) ? [(value >> 16) & 255, (value >> 8) & 255, value & 255] : [255, 235, 59];
    }

    // amount > 0 beyaza, < 0 siyaha doğru karıştırır.
    function shade(rgb, amount) {
        const target = amount >= 0 ? 255 : 0;
        const weight = Math.abs(amount);
        return rgb.map(channel => Math.round(channel + (target - channel) * weight));
    }

    // joins: bu parçanın solunda/sağında aynı vurgunun devam eden parçası varsa o birleşim noktasının numarası.
    // Birleşim noktasının yüksekliği ve tonu yalnızca numarasından üretildiği için iki komşu parça aynı kenarı çizer;
    // böylece birden fazla düğüme bölünmüş (örn. lügatlı kelimeler) vurgu tek darbe gibi görünür.
    function buildMarkArt(color, seed, dark, steps, calm, strong, joins = {}) {
        const rand = seededRandom(seed);
        const W = 200;
        const STEPS = steps;
        const lean = rand() * 3 * calm;
        const top = [];
        const bottom = [];
        for (let i = 0; i <= STEPS; i += 1) {
            const x = Math.min(Math.max(i * W / STEPS + (i > 0 && i < STEPS ? (rand() - 0.5) * 8 : 0), 0), W);
            const rise = (1 - i / STEPS) * lean;
            top.push([x, 1 + rise + rand() * 4.5 * calm]);
            bottom.push([x, 32 + rise + rand() * 4.5 * calm]);
        }
        const base = hexToRgb(color);
        const alpha = strong ? (dark ? 0.62 : 0.88) : (dark ? 0.44 : 0.66);
        const stopValues = random => ({
            tint: strong ? (random() - 0.6) * 0.2 : (random() - 0.55) * (dark ? 0.3 : 0.4),
            opacity: Math.min(alpha * (0.7 + random() * 0.42), 0.95)
        });
        const joinPoint = number => {
            if (number === undefined || number === null) return null;
            const random = seededRandom(seed + 7919 * (number + 1));
            // Birleşimde ton orta değerde tutulur; uçlardaki aşırı açık/koyu bir şerit birleşim yerini belli eder.
            return { top: 1 + random() * 3, bottom: 32 + random() * 3, tint: 0, opacity: alpha * (0.9 + random() * 0.1) };
        };
        const joinLeft = joinPoint(joins.left);
        const joinRight = joinPoint(joins.right);
        const leftTop = 1 + rand() * 4;
        const leftBottom = 1 + rand() * 4;
        const rightTop = W - 1 - rand() * 4;
        const rightBottom = W - 1 - rand() * 4;
        top[0] = joinLeft ? [0, joinLeft.top] : [leftTop, top[0][1]];
        bottom[0] = joinLeft ? [0, joinLeft.bottom] : [leftBottom, bottom[0][1]];
        top[STEPS] = joinRight ? [W, joinRight.top] : [rightTop, top[STEPS][1]];
        bottom[STEPS] = joinRight ? [W, joinRight.bottom] : [rightBottom, bottom[STEPS][1]];
        const bottomBack = bottom.slice().reverse();
        const mid = (a, b) => ((a + b) / 2).toFixed(1);
        const point = p => p.map(n => n.toFixed(1));
        const rightControl = joinRight ? null : `${(W - rand() * 2).toFixed(1)},${mid(top[STEPS][1], bottom[STEPS][1])}`;
        const leftControl = joinLeft ? null : `${(rand() * 2).toFixed(1)},${mid(top[0][1], bottom[0][1])}`;
        const rightCap = rightControl ? ` Q${rightControl} ${point(bottomBack[0])}` : ` L${point(bottomBack[0])}`;
        const leftCap = leftControl ? ` Q${leftControl} ${point(top[0])}` : ` L${point(top[0])}`;
        const shape = `M${point(top[0])}${smoothCurve(top)}${rightCap}${smoothCurve(bottomBack)}${leftCap}Z`;
        // Kenar çizgisi kapalı biçimden değil açık parçalardan oluşur; birleşim noktalarında dikey çizgi kalmasın.
        const outline = `M${point(top[0])}${smoothCurve(top)} M${point(bottomBack[0])}${smoothCurve(bottomBack)}`
            + (rightControl ? ` M${point(top[STEPS])} Q${rightControl} ${point(bottomBack[0])}` : '')
            + (leftControl ? ` M${point(bottom[0])} Q${leftControl} ${point(top[0])}` : '');

        const stops = [0, 0.17, 0.39, 0.6, 0.82, 1].map((offset, i, all) => {
            const joined = i === 0 ? joinLeft : i === all.length - 1 ? joinRight : null;
            const { tint, opacity } = joined || stopValues(rand);
            return `<stop offset="${offset}" stop-color="rgb(${shade(base, tint)})" stop-opacity="${opacity.toFixed(2)}"/>`;
        }).join('');

        // İki fırça izi: biri açık (boya inceldiği yer), biri koyu (üst üste binen darbe).
        const streak = (y, thickness, fill, opacity) => {
            const start = 6 + rand() * 40;
            const end = W - 6 - rand() * 40;
            const wobble = (rand() - 0.5) * 4;
            return `<path d="M${start.toFixed(1)},${y} Q${((start + end) / 2).toFixed(1)},${(y + wobble).toFixed(1)} ${end.toFixed(1)},${(y + wobble / 2).toFixed(1)}`
                + ` L${end.toFixed(1)},${(y + thickness + wobble / 2).toFixed(1)} Q${((start + end) / 2).toFixed(1)},${(y + thickness + wobble).toFixed(1)} ${start.toFixed(1)},${y + thickness}Z"`
                + ` fill="${fill}" fill-opacity="${opacity}"/>`;
        };
        const lightStreak = streak(10 + Math.round(rand() * 6), 3 + rand() * 3, '#fff', dark ? 0.06 : 0.14);
        const darkStreak = streak(21 + Math.round(rand() * 6), 2 + rand() * 3, `rgb(${shade(base, -0.25)})`, dark ? 0.16 : 0.12);
        const edge = shade(base, strong ? -0.35 : -0.12);

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 40" preserveAspectRatio="none">`
            + `<defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient><clipPath id="c"><path d="${shape}"/></clipPath></defs>`
            + `<path d="${shape}" fill="url(#g)"/>`
            + `<g clip-path="url(#c)">${lightStreak}${darkStreak}</g>`
            + `<path d="${outline}" fill="none" stroke="rgb(${edge})" stroke-opacity="${strong ? 0.75 : (dark ? 0.3 : 0.38)}" stroke-width="${strong ? 1.8 : 1.3}" vector-effect="non-scaling-stroke"/>`
            + '</svg>';
        return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    // Renkli cümle özelliğinin arka planları (book-tools.css içindeki .book-sentence-N kurallarıyla aynı olmalı).
    const SENTENCE_BACKGROUNDS = [
        '#bcc3dd', '#eca3ae', '#c9e399', '#c1a4c0', '#f1bc9d', '#b7e9dd',
        '#cdcc9e', '#d1b8d8', '#a8daa5', '#daa8a1', '#acc0bf', '#e1e994'
    ];

    function hueOf(rgb) {
        const [r, g, b] = rgb.map(channel => channel / 255);
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        if (max === min) return null;
        const d = max - min;
        const hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return (hue * 60 + 360) % 360;
    }

    // Vurgu rengi altındaki cümle zeminine renk tonu bakımından yakınsa (örn. pembe vurgu, pembe cümle) vurgu
    // ayırt edilemez; böyle durumda daha dolgun ve koyu kenarlı bir darbe kullanılır.
    function clashesWithSentence(color, target) {
        const sentence = target?.closest?.('[class^="book-sentence-"]');
        const background = SENTENCE_BACKGROUNDS[Number.parseInt(sentence?.className.slice('book-sentence-'.length), 10)];
        if (!background) return false;
        const a = hueOf(hexToRgb(color));
        const b = hueOf(hexToRgb(background));
        if (a === null || b === null) return false;
        const gap = Math.abs(a - b);
        return Math.min(gap, 360 - gap) < 40;
    }

    // Darbe genişliğe gerildiği için dalga sayısı ve yüksekliği metnin uzunluğuna göre ayarlanır: kısa bir parçada
    // az ve sakin, uzun parçada çok ve belirgin dalga olur; yoksa dar bir darbede kenarlar sıkışıp kıvrılır.
    function markArt(item, length, strong = false, joins = {}) {
        const color = Object.hasOwn(COLORS, item.color) ? item.color : DEFAULT_COLOR;
        const id = String(item.id);
        const steps = Math.min(Math.max(Math.round(length / 6), 1), 7);
        const calm = Math.min(Math.max(length / 30, 0.2), 1);
        const key = [color, id, steps, calm.toFixed(1), strong ? 's' : '', joins.left ?? '', joins.right ?? ''].join('|');
        let art = markArtCache.get(key);
        if (!art) {
            let seed = 0;
            for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
            art = { light: buildMarkArt(color, seed, false, steps, calm, strong, joins), dark: buildMarkArt(color, seed, true, steps, calm, strong, joins) };
            markArtCache.set(key, art);
        }
        return art;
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
        // Aynı vurgu birden fazla düğüme bölünmüşse (lügatlı kelime, cümle renkleri) komşu parçalar birleşir.
        const markColor = Object.hasOwn(COLORS, item.color) ? item.color : DEFAULT_COLOR;
        const clash = item.type !== 'note' && ranges.some(range => clashesWithSentence(markColor, range.startContainer.parentElement));
        ranges.forEach((range, i) => {
            const mark = element('span', 'book-mark');
            mark.dataset.bookMark = item.id;
            if (item.type === 'note') {
                mark.dataset.mode = 'note';
                mark.title = 'Notu aç';
            } else {
                mark.dataset.mode = Object.hasOwn(STYLES, item.mode) ? item.mode : 'fill';
                const length = range.toString().length;
                const joins = {};
                if (i > 0) joins.left = i - 1;
                if (i < ranges.length - 1) joins.right = i;
                const joined = [joins.left !== undefined && 'left', joins.right !== undefined && 'right'].filter(Boolean).join(' ');
                if (joined) mark.dataset.join = joined;
                const art = markArt(item, length, false, joins);
                mark.style.setProperty('--book-mark-art', art.light);
                mark.style.setProperty('--book-mark-art-dark', art.dark);
                if (clash) {
                    const strong = markArt(item, length, true, joins);
                    mark.dataset.clash = '1';
                    mark.style.setProperty('--book-mark-art-strong', strong.light);
                    mark.style.setProperty('--book-mark-art-strong-dark', strong.dark);
                }
                mark.style.setProperty('--book-mark-color', markColor);
                mark.classList.toggle('is-bold', Boolean(item.bold));
                mark.classList.toggle('is-italic', Boolean(item.italic));
            }
            range.surroundContents(mark);
        });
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
        let passage = null;

        function decorate(root = body) {
            decorateBlocks(root, api.items(), api.prepareText);
            window.RoTaKipArabicMarks?.decorate(root);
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
                    if (!word && passage && api.lookupPassage(passage)) return place();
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
                button('Sil', () => remove(item), 'fa-regular fa-trash-can')
            );
            bar.style.setProperty('--book-selection-sample', Object.hasOwn(COLORS, item.color) ? item.color : DEFAULT_COLOR);
            render('palette', modes, colors, controls);
        }

        function show(quote, rect, native, range) {
            active = quote;
            nativeSelection = native;
            passage = range ? api.findPassage(range) : null;
            anchor = {
                x: rect.left + rect.width / 2,
                top: rect.top + window.scrollY,
                bottom: rect.bottom + window.scrollY
            };
            // Arapça ibarede basılı tutmak da dokunmak gibi ibarenin tamamının anlamını açar.
            if (!passage || !api.lookupPassage(passage)) {
                const word = singleTerm(quote.text, api.book?.()?.kind === 'risale');
                if (word && native) api.lookup(word, { silent: true });
            }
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
                show(quote, range.getBoundingClientRect(), true, range);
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

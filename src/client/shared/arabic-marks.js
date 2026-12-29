// Arapça metindeki Türk mushafı işaretleri: duraklar (ط ج لا م…), çeken esre (alt elif), "med"/"kasr" ve şeddeli esre.
// Osman Taha yazı tipinde bu işaretlerin çizimi yoktur; tarayıcı onları (harfiyle birlikte) başka bir yazı tipinden,
// yanlış biçimde çizer: tı yerine küçük sin, alt elif yerine baklava. Yazı tipinin lisansı dosyayı değiştirmeye izin
// vermez; bu yüzden işaretin karakteri metinde görünmez kalır, yerine arabic-marks.css aynı yazı tipinin harfiyle çizer.
// Metin (textContent) aynı kalır: kayıtlı vurgular, arama ve kopyalama etkilenmez.
/* eslint-disable no-misleading-character-class -- Birleşen işaretler burada bilerek tek tek aranır. */
(function () {
    'use strict';

    // Diyanet'in kodlaması (Kur'an-ı Kerim metni ve Tesbihat aynı kodlamayı kullanır).
    const PAUSES = Object.freeze({
        '\u06DC': 'ط', '\u06DA': 'ج', '\u06D9': 'لا', '\u06D8': 'ز', '\u06D7': 'ق', '\u06D6': 'ص',
        '\u06E2': 'م', '\u06E0': 'قف', '\u06DF': 'ع'
    });
    const LONG_KASRA = /[\u06EA\u0656]/;
    const LABELS = Object.freeze({ '\u06EB': 'مد', '\u06EC': 'قصر', '\u06D4': 'سكته', '\u06E3': 'س' });
    // Kur'an'da birer kez geçen okuyuş notları: alt mim, ardından gelen durak karakteriyle birlikte tek işarettir.
    const READINGS = Object.freeze({
        '\u06ED\u06D9': 'اماله', '\u06ED\u06D7': 'ادغام', '\u06ED\u06D6': 'اشمام', '\u06ED\u06D8': 'تسهيل'
    });
    const LINKING_KASRA = '\u06E8';
    // Üç nokta (muânaka): yazı tipinde çizimi yok, noktaları CSS çizer.
    const THREE_DOTS = '\u06DB';
    const LETTER = /([\u0621-\u064A\u066E-\u066F\u0671-\u06D3\u06D5])([\u064B-\u0659\u0670\u06D4\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]*)/gu;
    const SPECIAL = /[\u0656\u06D4\u06D6-\u06DC\u06DF\u06E0\u06E2\u06E3\u06E8\u06EA-\u06ED]/;
    const SHADDA_KASRA = /\u0651[\u064B-\u0655\u0670]*[\u0650\u064D]|[\u0650\u064D][\u064B-\u0655\u0670]*\u0651/;
    // Yazı tipi lâm-elifin üstündeki küçük elifi (الْاٰخِرَةِ) satırın ortasına koyar; o da ayrıca çizilir.
    const MARKS = '[\\u064B-\\u0659\\u0670\\u06D4\\u06D6-\\u06DC\\u06DF-\\u06E8\\u06EA-\\u06ED]*';
    const LAM_ALIF = new RegExp(`ل${MARKS}ا${MARKS}\\u0670`, 'u');
    const AFTER_LAM = new RegExp(`ل${MARKS}$`, 'u');
    // Alt işaretin değmemesi için harfin satır altına ne kadar indiği.
    const DEEP = /[رزوؤ]/;
    const DEEP_AT_END = /[جحخسشصضعغقلمنىيئ]/;
    const DOTTED = /[بجيى]/;

    function hasMarks(text) {
        return SPECIAL.test(text) || SHADDA_KASRA.test(text) || LAM_ALIF.test(text);
    }

    // Harfin işaretleri: harfte kalan harekeler, altına çizilen işaretler ve ardından gelen duraklar.
    function readMarks(marks, onLamAlif) {
        const result = { vowels: '', below: [], after: [] };
        for (let i = 0; i < marks.length; i++) {
            const char = marks[i];
            const pair = char + (marks[i + 1] || '');
            if (Object.hasOwn(READINGS, pair)) {
                result.below.push({ char: pair, kind: 'label', sign: READINGS[pair] });
                i++;
            } else if (onLamAlif && char === '\u0670') result.below.push({ char, kind: 'dagger', sign: char });
            else if (LONG_KASRA.test(char)) result.below.push({ char, kind: 'kasra', sign: '\u0670' });
            else if (Object.hasOwn(LABELS, char)) result.below.push({ char, kind: 'label', sign: LABELS[char] });
            else if (Object.hasOwn(PAUSES, char)) result.after.push({ char, kind: 'pause', sign: PAUSES[char] });
            else if (char === THREE_DOTS) result.after.push({ char, kind: 'dots', sign: '' });
            else if (char === LINKING_KASRA) result.after.push({ char, kind: 'link', sign: '\u0650' });
            else result.vowels += char;
        }
        return result;
    }

    function depthOf(letter, isLast) {
        if (DEEP.test(letter) || (isLast && DEEP_AT_END.test(letter))) return 'deep';
        return DOTTED.test(letter) ? 'dotted' : '';
    }

    // Kelimeyi düz metin ve işaretli harf parçalarına ayırır.
    function parts(word) {
        const list = [];
        let cursor = 0;
        for (const match of word.matchAll(LETTER)) {
            const [whole, letter, marks] = match;
            const onLamAlif = letter === 'ا' && marks.includes('\u0670') && AFTER_LAM.test(word.slice(0, match.index));
            if (!onLamAlif && !hasMarks(marks)) continue;
            if (match.index > cursor) list.push(word.slice(cursor, match.index));
            const { vowels, below, after } = readMarks(marks, onLamAlif);
            list.push({
                text: letter + vowels, below, after,
                splitKasra: SHADDA_KASRA.test(vowels),
                depth: depthOf(letter, !/[\u0621-\u064A]/u.test(word.slice(match.index + whole.length)))
            });
            cursor = match.index + whole.length;
        }
        if (cursor < word.length) list.push(word.slice(cursor));
        return list;
    }

    function span(className, text) {
        const node = document.createElement('span');
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function signNode({ char, kind, sign }) {
        const node = span(`arabic-sign is-${kind}`);
        node.dataset.sign = sign;
        node.appendChild(span('arabic-sign-char', char));
        return node;
    }

    function wordNode(word) {
        const node = span('arabic-word');
        for (const part of parts(word)) {
            if (typeof part === 'string') {
                node.appendChild(document.createTextNode(part));
                continue;
            }
            if (!part.below.length && !part.splitKasra) node.appendChild(document.createTextNode(part.text));
            else {
                const letter = span('arabic-letter', part.text);
                if (part.splitKasra) letter.classList.add('has-split-kasra');
                if (part.depth) letter.classList.add(`is-${part.depth}`);
                if (/[\u0650\u064D]/.test(part.text)) letter.classList.add('has-kasra');
                letter.append(...part.below.map(signNode));
                node.appendChild(letter);
            }
            const signs = part.after.map(signNode);
            // Yüksek harekenin (tenvin, med) yanındaki durak değmesin.
            if (/[\u064B\u064C\u0653]/.test(part.text)) signs[0]?.classList.add('is-spaced');
            node.append(...signs);
        }
        return node;
    }

    // Cihaza daha önce indirilmiş Kur'an paketi eski (Medine) imlâdadır: aynı karakterler orada durak değildir
    // (ۢ iklâb mimi, ۟ okunmayan harf). O sayfada yalnız şeddeli esre düzeltilir.
    function isMedinaText(node, root, known) {
        const page = node.parentElement?.closest('[data-page]') || root;
        if (!known.has(page)) known.set(page, page.textContent.includes('\u0671'));
        return known.get(page);
    }

    function decorate(root) {
        if (!root) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) {
            const node = walker.currentNode;
            if (hasMarks(node.data) && !node.parentElement?.closest('.arabic-word')) nodes.push(node);
        }
        const known = new Map();
        for (const node of nodes) {
            const medina = isMedinaText(node, root, known);
            const fragment = document.createDocumentFragment();
            for (const token of node.data.split(/(\s+)/u)) {
                if (!token) continue;
                const draw = hasMarks(token) && !(medina && SPECIAL.test(token));
                fragment.appendChild(draw ? wordNode(token) : document.createTextNode(token));
            }
            node.replaceWith(fragment);
        }
    }

    window.RoTaKipArabicMarks = { decorate, parts };
})();

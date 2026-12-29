// Arapça metindeki Türk mushafı işaretleri: duraklar (ط ج لا م…), çeken esre (alt elif), "med"/"kasr" ve şeddeli esre.
// Osman Taha yazı tipinde bu işaretlerin çizimi yoktur; tarayıcı onları (harfiyle birlikte) başka bir yazı tipinden,
// yanlış biçimde çizer: tı yerine küçük sin, alt elif yerine baklava. Yazı tipinin lisansı dosyayı değiştirmeye izin
// vermez; bu yüzden işaretin karakteri metinde görünmez kalır, yerine arabic-marks.css aynı yazı tipinin harfiyle çizer.
// Yazı tipi medi (~) altındaki harekenin, hemzeyi de uzatma çizgisinin üstüne bindirir; onlar da ayrıca çizilir.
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
    const LAM_ALIF_DAGGER = new RegExp(`ل${MARKS}ا${MARKS}\\u0670`, 'u');
    // Hareke üstüne gelen med: يَٓا، قَالُٓوا، اِلَّٓا. Şeddesiz küçük elifin üstündekini (عَلٰٓى) yazı tipi doğru yere koyar.
    const MADDA = '\u0653';
    const RAISED_MADDA = /[\u064B\u064C\u064E\u064F\u0651\u0652][\u064B-\u0652\u0670]*\u0653(?![\u064B-\u0652\u0670])/;
    const DAGGER_ONLY = /^[^\u0651]*\u0670[^\u0651]*$/;
    // Hareke harfin üstündeyken üst kenarının satır çizgisinden yüksekliği (em) ve yatay yeri (harf eninin yüzdesi).
    const VOWEL_PLACES = Object.freeze({
        'ك': [0.83, 38], 'ل': [0.84, 34], 'غ': [0.78, 38], 'ذ': [0.76, 40], 'ف': [0.74, 45], 'ق': [0.74, 45],
        'ئ': [0.7, 42], 'ؤ': [0.7, 45], 'ش': [0.69, 47], 'خ': [0.69, 36], 'ث': [0.68, 39], 'ن': [0.67, 38],
        'ت': [0.67, 38], 'ظ': [0.67, 60], 'ه': [0.66, 43], 'د': [0.66, 44], 'ض': [0.64, 49], 'م': [0.63, 46],
        'ج': [0.63, 36], 'ح': [0.63, 36], 'ع': [0.63, 38], 'ص': [0.62, 50], 'ي': [0.61, 38], 'ى': [0.61, 38],
        'ب': [0.61, 38], 'س': [0.61, 45], 'ر': [0.58, 54], 'ط': [0.58, 60], 'و': [0.56, 45], 'ز': [0.55, 50]
    });
    const DEFAULT_PLACE = Object.freeze([0.7, 42]);
    const FATHA_HEIGHT = 0.14;
    const MARK_GAP = 0.05;
    const TATWEEL = 'ـ';
    const HAMZA = '\u0654';
    const HAMZA_VOWEL = /[\u064E\u064F]\u0654|\u0654[\u064E\u064F]/;
    // Yazı tipi lâm ile elifi tek çizimde birleştirir; ayrıca çizilen işaretler bu birleşmeyi bozmamalıdır.
    const LAM_ALIF = new RegExp(`^ل([\\u064B-\\u0653\\u0670]*)([اأإآ])(${MARKS})`, 'u');
    const JOINS_NEXT = /[بتثجحخسشصضطظعغفقكلمنهيئـ][\u064B-\u065F\u0670\u06D6-\u06ED]*$/u;
    const JOINER = '\u200D';
    const TATWEEL_HAMZA = /ـ[\u064B-\u0652\u0670]*\u0654/u;
    // Alt işaretin değmemesi için harfin satır altına ne kadar indiği.
    const DEEP = /[رزوؤ]/;
    const DEEP_AT_END = /[جحخسشصضعغقلمنىيئ]/;
    const DOTTED = /[بجيى]/;

    function hasMarks(text) {
        return SPECIAL.test(text) || SHADDA_KASRA.test(text) || LAM_ALIF_DAGGER.test(text)
            || needsPlacing(text);
    }

    function isRaised(marks) {
        return RAISED_MADDA.test(marks) && !DAGGER_ONLY.test(marks);
    }

    // Yazı tipinin üst üste bindirdiği işaretler var mı? (Tek harfin işaretleri ya da bütün metin.)
    function needsPlacing(text) {
        return RAISED_MADDA.test(text) || HAMZA_VOWEL.test(text) || TATWEEL_HAMZA.test(text);
    }

    // Şeddenin ve harekenin, üstüne göre yükselttiği pay (em).
    function vowelRise(marks) {
        const shadda = marks.includes('\u0651');
        if (/[\u064F\u064B\u064C]/.test(marks)) return shadda ? 0.24 : 0.1;
        if (shadda && marks.includes('\u0670')) return 0.23;
        if (shadda) return marks.includes('\u064E') ? 0.16 : 0.02;
        return 0;
    }

    function mark(char, y, x, sign = char) {
        return { char, kind: 'mark', sign, y: Math.round(y * 100) / 100, x };
    }

    // Hemzeli harf: hemze harfin, hareke hemzenin üstünde (esre altta) durur.
    function hamzaMarks(letter, marks) {
        const y = letter === TATWEEL ? 0.18 : 0.24;
        return [...marks].map(char => {
            if (char === HAMZA) return mark(char, y, 50);
            return mark(char, char === '\u0650' ? -0.06 : y + 0.26, 50);
        });
    }

    function raisedMadda(letter, vowels, char = MADDA) {
        const [top, x] = VOWEL_PLACES[letter] || DEFAULT_PLACE;
        return mark(char, top + vowelRise(vowels) + MARK_GAP, x, MADDA);
    }

    // İşaretli lâm-elif (لَٓا، الْاٰخِرَةِ، الْا۪يمَانِ): asıl metin yerini tutar ama görünmez; üstüne ayrıca çizilen
    // işaretler olmadan hâli, onun üstüne de işaretler çizilir. Böylece iki harf hep tek çizimde birleşir.
    function lamAlifPart(word, index) {
        const match = word.slice(index).match(LAM_ALIF);
        if (!match) return null;
        const [source, lamMarks, alif, alifMarks] = match;
        const raised = isRaised(lamMarks);
        const { vowels, below, after } = readMarks(alif, alifMarks, true);
        if (!raised && !below.length) return null;
        const joined = JOINS_NEXT.test(word.slice(0, index));
        const lamVowels = raised ? lamMarks.replace(MADDA, '') : lamMarks;
        const signs = below.map(item => ({ ...item, char: '' }));
        if (raised) {
            const rise = lamVowels.includes('\u0651') ? vowelRise(lamVowels) : 0;
            signs.unshift(mark('', 0.88 + rise + MARK_GAP, joined ? 70 : 81, MADDA));
        }
        return {
            source: source.slice(0, source.length - after.map(item => item.char).join('').length),
            text: (joined ? JOINER : '') + 'ل' + lamVowels + alif + vowels,
            below: signs, after, splitKasra: false, depth: ''
        };
    }

    // Harfin işaretleri: harfte kalan harekeler, altına ya da üstüne çizilen işaretler ve ardından gelen duraklar.
    function readMarks(letter, marks, onLamAlif = false) {
        const result = { vowels: '', below: [], after: [] };
        if (HAMZA_VOWEL.test(marks) || TATWEEL_HAMZA.test(letter + marks)) {
            const own = marks.match(/^[\u064B-\u0654\u0670]*/u)[0];
            result.below.push(...hamzaMarks(letter, own));
            marks = marks.slice(own.length);
        }
        const raised = isRaised(marks);
        for (let i = 0; i < marks.length; i++) {
            const char = marks[i];
            const pair = char + (marks[i + 1] || '');
            if (Object.hasOwn(READINGS, pair)) {
                result.below.push({ char: pair, kind: 'label', sign: READINGS[pair] });
                i++;
            } else if (char === MADDA && raised) result.below.push(raisedMadda(letter, result.vowels));
            else if (char === MADDA && result.below.length) {
                // Alt eliften sonra gelen med (بِهٖٓ): harfte kalsa metindeki karakter sırası değişirdi.
                const [top, x] = VOWEL_PLACES[letter] || DEFAULT_PLACE;
                result.below.push(mark(char, top - FATHA_HEIGHT, x));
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
            if (match.index < cursor) continue;
            const [whole, letter, marks] = match;
            const lamAlif = letter === 'ل' && lamAlifPart(word, match.index);
            if (lamAlif) {
                if (match.index > cursor) list.push(word.slice(cursor, match.index));
                list.push(lamAlif);
                cursor = match.index + lamAlif.source.length + lamAlif.after.map(item => item.char).join('').length;
                continue;
            }
            if (!hasMarks(letter + marks)) continue;
            if (match.index > cursor) list.push(word.slice(cursor, match.index));
            const { vowels, below, after } = readMarks(letter, marks);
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

    function signNode({ char, kind, sign, x, y }) {
        const node = span(`arabic-sign is-${kind}`);
        node.dataset.sign = sign;
        if (kind === 'mark') {
            node.style.setProperty('--mark-x', `${x}%`);
            node.style.setProperty('--mark-y', y);
        }
        if (char) node.appendChild(span('arabic-sign-char', char));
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
                const letter = span('arabic-letter', part.source ? '' : part.text);
                if (part.source) {
                    letter.classList.add('has-overlay');
                    letter.dataset.text = part.text;
                    letter.appendChild(span('arabic-source', part.source));
                }
                if (part.splitKasra) letter.classList.add('has-split-kasra');
                if (part.depth) letter.classList.add(`is-${part.depth}`);
                if (/[\u0650\u064D]/.test(part.text)) letter.classList.add('has-kasra');
                letter.append(...part.below.map(signNode));
                node.appendChild(letter);
            }
            const signs = part.after.map(signNode);
            // Yüksek harekenin (tenvin, med) yanındaki durak değmesin.
            const isTall = /[\u064B\u064C\u0653]/.test(part.text) || part.below.some(item => item.kind === 'mark');
            if (isTall) signs[0]?.classList.add('is-spaced');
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

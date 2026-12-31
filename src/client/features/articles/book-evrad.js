// ==================== Kitaplık › Cevşen, Tesbihat ve evrad sayfaları ====================
// Hepsi Risale gibi dikey akan sayfalarla okunur (Cevşen'de bâb, Tesbihat'ta vakit, evradda bölüm başına bir sayfa).
//   Cevşen:   Arapça (satırlar ❁ ile akar, nakarat kırmızı) ya da Okunuş ve meal (her satırın altında).
//   Tesbihat: Tesbihat sekmesindeki gibi Kısa/Uzun ve Arapça/Türkçe. Kısa tesbihat, uzun tesbihatın
//             `long` işaretli (Kelime-i Tevhid/Salavât ve Esmâ-i Hüsnâ) blokları çıkarılmış hâlidir.
//             Bölümler metinde başlıksızdır; yeni bölümün ilk blokları `start` ile * * * ayracı alır,
//             alt başlıklar (Ecirna Duası, Haşir Suresinin Ahiri…) yalnız fihristtedir.
//   Evrad:    (Hizbü'l-Hakaik, Hizbü'l-Kur'an, Celcelûtiye, Kenzü'l-Arş) Arapça ya da Arapça ve meal. Arapça
//             görünümde ardışık ayetler tek paragrafta akar. Metni scripts/import-evrad.js yazar.
// Kitabın blokları değişmez: gizlenen bloklar yalnız çizilmez, `data-block` sıra numaraları (kaldığı yer,
// işaretler, arama sonuçları) her görünümde aynıdır. Tercihler `rotakip:books:evrad` anahtarındadır.
(function () {
    'use strict';

    const STORAGE_KEY = 'rotakip:books:evrad';
    const BESMELE = 'بسم الله الرحمن الرحيم';
    const CEVSEN_VIEWS = Object.freeze({ arapca: 'Arapça', tam: 'Okunuş ve meal' });
    const EVRAD_VIEWS = Object.freeze({ arapca: 'Arapça', tam: 'Arapça ve meal' });
    const CEVSEN = 'cevsen-i-kebir';
    const DEFAULTS = Object.freeze({ length: 'uzun', language: 'ar' });

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function arabic(node) {
        node.dir = 'rtl';
        node.lang = 'ar';
        return node;
    }

    function plain(text) {
        return String(text || '').replace(/[\p{M}\u0640]/gu, '').replace(/[ٱأإآ]/gu, 'ا').replace(/\s+/g, ' ').trim();
    }

    function preferences() {
        let stored = null;
        try {
            stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
        } catch (_error) {
            stored = null;
        }
        return {
            length: stored?.length === 'kisa' ? 'kisa' : DEFAULTS.length,
            language: stored?.language === 'tr' ? 'tr' : DEFAULTS.language,
            // Kitap başına görünüm: { <slug>: <görünüm> }. Eski kayıtta tek kitabın görünümü düz yazıydı.
            cevsen: typeof stored?.cevsen === 'string' ? { [CEVSEN]: stored.cevsen } : { ...stored?.cevsen }
        };
    }

    // Kitabın görünüm düğmesindeki seçenekler; düğmesi olmayan kitapta null (Kenzü'l-Arş'ın meali yoktur).
    function viewsOf(book) {
        if (book.kind === 'cevsen') return CEVSEN_VIEWS;
        return book.kind === 'evrad' && book.hasMeal ? EVRAD_VIEWS : null;
    }

    // Mealli Cevşen, Cevşen'le aynı metindir; seçim yapılmadıysa okunuş ve mealle açılır.
    // Evrad kitaplarının görünümü de aynı kuralla (ve aynı `cevsen` haritasında) saklanır.
    function cevsenView(prefs, book) {
        const view = prefs.cevsen[book.slug];
        if (Object.hasOwn(CEVSEN_VIEWS, view)) return view;
        return book.defaultView === 'meal' ? 'tam' : 'arapca';
    }

    function save(prefs) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
        } catch (_error) {
            // Depolama kapalıysa tercih yalnız bu oturumda geçerlidir.
        }
    }

    // Bloğun bu tercihlerle görünüp görünmediği.
    function visibility(book, section, prefs) {
        const blocks = section.blocks || [];
        if (book.kind === 'evrad') {
            const meal = cevsenView(prefs, book) === 'tam';
            return blocks.map(block => meal || block.t !== 'meal');
        }
        if (book.kind !== 'tesbihat') return blocks.map(() => true);
        return blocks.map(block => {
            if (block.long && prefs.length === 'kisa') return false;
            if (block.t === 'ar') return prefs.language === 'ar';
            if (block.t === 'pronunciation') return prefs.language === 'tr';
            return true;
        });
    }

    // Gizli bir bloğa (dile göre) en yakın görünen blok: Arapça satırın okunuşu hemen ardındadır.
    // `before`: önce üsttekilere bakılır (evradda meal, Arapçasının altındadır).
    function nearestVisible(shown, index, before = false) {
        if (!Number.isInteger(index) || shown[index]) return index;
        if (before) for (let previous = index - 1; previous >= 0; previous--) if (shown[previous]) return previous;
        for (let next = index + 1; next < shown.length; next++) if (shown[next]) return next;
        for (let previous = index - 1; previous >= 0; previous--) if (shown[previous]) return previous;
        return null;
    }

    // Aranan/işaretli bir yer kısa tesbihatta yoksa uzun tesbihat açılır.
    function needsLong(book, section, index) {
        if (book.kind !== 'tesbihat' || !Number.isInteger(index)) return false;
        return Boolean(section.blocks?.[index]?.long);
    }

    function renderTesbihat(page, section, { title, prefs, appendArabic, appendMixedText }) {
        const shown = visibility({ kind: 'tesbihat' }, section, prefs);
        if (title) {
            const head = el('p', 'library-evrad-title', title.toLocaleUpperCase('tr'));
            head.lang = 'tr';
            head.setAttribute('role', 'heading');
            head.setAttribute('aria-level', '2');
            page.appendChild(head);
        }
        (section.blocks || []).forEach((block, index) => {
            if (!shown[index]) return;
            let node;
            if (block.t === 'ar') {
                node = arabic(el('p', 'library-ar'));
                node.classList.toggle('is-besmele', plain(block.text) === BESMELE);
                appendArabic(node, block.text);
            } else if (block.t === 'pronunciation') {
                node = el('p', 'library-p library-pronunciation');
                appendMixedText(node, block.text);
            } else {
                node = el('p', 'library-p library-evrad-note');
                appendMixedText(node, block.text);
            }
            node.classList.toggle('is-part-start', Boolean(block.start));
            node.dataset.block = String(index);
            page.appendChild(node);
        });
    }

    function startsWithYa(text) {
        return /^يا/u.test(plain(text));
    }

    function hasYa(text) {
        return /(?:^|\s)يا/u.test(plain(text));
    }

    // Okunuş ve meal: her satırın Arapçası, okunuşu ve anlamı alt alta.
    function cevsenLine(block, { appendArabic, appendMixedText }) {
        const line = el('div', 'library-cevsen-line');
        line.classList.toggle('is-refrain', block.t === 'cevsen-refrain');
        const ar = arabic(el('p', 'library-ar library-cevsen-ar'));
        appendArabic(ar, block.arabic);
        const pronunciation = el('p', 'library-p library-cevsen-pronunciation');
        appendMixedText(pronunciation, block.transliteration);
        const meaning = el('p', 'library-p');
        appendMixedText(meaning, block.translation);
        line.append(ar, pronunciation, meaning);
        return line;
    }

    // Arapça: ardışık satırlar tek paragrafta akar, isimler arasına ❁ konur; nakarat ayrı ve kırmızıdır.
    // Satır öğesinin ilk çocuğu Arapça metindir (işaret anahtarı Okunuş ve meal görünümüyle aynı kalır).
    function renderCevsen(page, section, { view, appendArabic, appendMixedText }) {
        let flow = null;
        let previous = null;
        (section.blocks || []).forEach((block, index) => {
            let node;
            if (view === 'tam') {
                node = cevsenLine(block, { appendArabic, appendMixedText });
            } else if (block.t === 'cevsen-line') {
                if (!flow) {
                    flow = arabic(el('p', 'library-cevsen-flow'));
                    page.appendChild(flow);
                    previous = null;
                }
                if (previous) {
                    flow.append(' ');
                    if (startsWithYa(block.arabic) && hasYa(previous.arabic)) {
                        const mark = el('span', 'library-ornament', '❁');
                        mark.setAttribute('aria-hidden', 'true');
                        flow.append(mark, ' ');
                    }
                }
                const line = el('span', 'library-cevsen-line');
                line.dataset.block = String(index);
                line.appendChild(appendArabic(el('span', 'library-cevsen-ar'), block.arabic));
                flow.appendChild(line);
                previous = block;
                return;
            } else {
                flow = null;
                node = el('div', 'library-cevsen-line is-refrain');
                node.appendChild(appendArabic(arabic(el('p', 'library-ar library-cevsen-ar')), block.arabic));
            }
            node.dataset.block = String(index);
            page.appendChild(node);
        });
    }

    function evradBlock(block, { appendArabic, appendMixedText }) {
        if (block.t === 'ar') {
            const node = arabic(el('p', 'library-ar'));
            node.classList.toggle('is-besmele', plain(block.text) === BESMELE);
            node.classList.toggle('is-note', Boolean(block.note));
            appendArabic(node, block.text);
            return node;
        }
        const node = el('p', { h: 'library-h', meal: 'library-p library-evrad-meal' }[block.t] || 'library-p library-evrad-note');
        if (block.t === 'h') {
            node.classList.toggle('is-part', Boolean(block.part));
            node.setAttribute('role', 'heading');
            node.setAttribute('aria-level', block.part ? '2' : '3');
        }
        appendMixedText(node, block.text);
        return node;
    }

    function renderEvrad(page, section, { book, prefs, appendArabic, appendMixedText }) {
        const shown = visibility(book, section, prefs);
        const flowing = cevsenView(prefs, book) === 'arapca';
        let flow = null;
        (section.blocks || []).forEach((block, index) => {
            if (!shown[index]) return;
            let node;
            if (flowing && block.ayet) {
                if (flow) {
                    flow.append(' ');
                } else {
                    flow = arabic(el('p', 'library-ar library-evrad-flow'));
                    flow.dataset.evradFlow = 'true';
                    page.appendChild(flow);
                }
                node = appendArabic(el('span', 'library-evrad-ayah'), block.text);
                flow.appendChild(node);
            } else {
                flow = null;
                node = evradBlock(block, { appendArabic, appendMixedText });
                page.appendChild(node);
            }
            node.dataset.block = String(index);
        });
    }

    window.RoTaKipBookEvrad = {
        viewsOf, cevsenView, preferences, save, visibility, nearestVisible, needsLong, renderTesbihat, renderCevsen, renderEvrad
    };
})();

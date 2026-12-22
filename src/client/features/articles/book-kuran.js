// ==================== Kitaplık › Kur'an sayfaları ====================
// Kur'an, Risale gibi basılı mushaf sayfalarıyla dikey akışta okunur. Sunucu sure sure verir
// (/api/books/<slug>/sections?from=<sure>&count=1); books.js istenen sayfaların surelerini yükler,
// buradaki `pageParts` her sayfanın ayetlerini toplar ve `renderParts` sayfayı çizer.
// Görünümler: Mushaf (ayetler satır içinde akar), Arapça + Meal (her ayetin altında meali), Meal.
// Arapça yardımcıları (`appendArabic`) Cevşen ve Tesbihat sayfalarında da kullanılır (book-evrad.js).
(function () {
    'use strict';

    const VIEWS = Object.freeze({ arapca: 'Mushaf', ikisi: 'Arapça + Meal', meal: 'Meal' });
    const MARKS = /[\p{M}\u0640]/gu;
    const ALEFS = /[ٱأإآ]/gu;
    // Lafzatullah (Allah, lillâh, billâh, vallâh…) kırmızı yazılır; "Allâhümme" ayrı kelimedir, boyanmaz.
    const LAFZ = /^[وفبلت]?ا?لله$/u;
    const AYAH_NUMBER = /^﴿[٠-٩]+﴾$/u;
    const ORNAMENT = '❁';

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

    function arabicDigits(number) {
        return String(number).replace(/\d/g, digit => String.fromCharCode(0x0660 + Number(digit)));
    }

    // Harekesiz, elif biçimleri birleştirilmiş iskelet: kelimeyi tanımak için.
    function skeleton(word) {
        return word.replace(MARKS, '').replace(ALEFS, 'ا');
    }

    // Arapça metni ekler: lafzatullah, metindeki ayet numaraları ve ❁ süsü ayrı renkli parçalara alınır.
    // Metin (textContent) değişmez; kayıtlı vurgular aynı konumda kalır.
    function appendArabic(parent, text) {
        let plain = '';
        const flush = () => {
            if (plain) parent.appendChild(document.createTextNode(plain));
            plain = '';
        };
        for (const token of String(text || '').split(/(\s+)/u)) {
            let className = '';
            if (token === ORNAMENT) className = 'library-ornament';
            else if (AYAH_NUMBER.test(token)) className = 'library-ayah-no';
            else if (token && !/^\s+$/u.test(token) && LAFZ.test(skeleton(token))) className = 'library-lafz';
            if (!className) {
                plain += token;
                continue;
            }
            flush();
            parent.appendChild(el('span', className, token));
        }
        flush();
        return parent;
    }

    function ayahNumber(n) {
        return el('span', 'library-ayah-no', `﴿${arabicDigits(n)}﴾`);
    }

    // Besmele ilk ayetin başındaysa yalnız gösterim için ayrılır (Fâtiha'da besmele ayettir, Tevbe'de yoktur).
    function openingAyah(section, ayah) {
        if (section.besmele !== 'ayet-basi' || ayah?.n !== 1 || typeof ayah.ar !== 'string') return null;
        const words = ayah.ar.split(' ');
        return { besmele: words.slice(0, 4).join(' '), text: words.slice(4).join(' ') };
    }

    // Verilen sayfa aralığına giren sureler. Sonraki sure aynı sayfada başlayabileceğinden sure,
    // sonraki surenin başladığı sayfayı da kapsar.
    function suresFor(toc, from, to, lastPage) {
        return toc.filter((entry, index) => entry.page && entry.page <= to && from <= (toc[index + 1]?.page || lastPage))
            .map(entry => entry.index);
    }

    // Yüklenen surelerden her sayfanın parçaları: [{ section, ayat }] (sure sırasıyla).
    function pageParts(sections, page) {
        return sections.map(section => ({
            section,
            ayat: (section.ayat || []).filter(ayah => ayah.page === page)
        })).filter(part => part.ayat.length);
    }

    function sureHead(section) {
        const head = el('header', 'library-sure-head');
        head.dataset.sureHead = String(section.index);
        const title = el('p', 'library-sure-title', `${section.index}-${section.title}`);
        title.setAttribute('role', 'heading');
        title.setAttribute('aria-level', '2');
        head.appendChild(title);
        if (section.arabicTitle) {
            const name = arabic(el('p', 'library-sure-name'));
            name.setAttribute('aria-hidden', 'true');
            name.append(
                el('span', '', section.arabicTitle),
                el('span', 'library-ornament', ORNAMENT),
                el('span', 'library-sure-name-no', arabicDigits(section.index))
            );
            head.appendChild(name);
        }
        return head;
    }

    function sajdaMark() {
        const sajda = el('span', 'library-mushaf-sajda', '۩');
        sajda.setAttribute('role', 'img');
        sajda.setAttribute('aria-label', 'Secde ayeti');
        return sajda;
    }

    // Mushaf: sayfadaki ayetler tek paragrafta, satır içinde akar.
    function flowParagraph(section, ayat, opening, markVerse) {
        const flow = arabic(el('p', 'library-mushaf-text'));
        for (const ayah of ayat) {
            const verse = el('span', 'library-mushaf-verse');
            markVerse(verse, section, ayah);
            const text = ayah.n === 1 && opening ? opening.text : ayah.ar;
            appendArabic(verse, text);
            verse.append('\u00a0', ayahNumber(ayah.n));
            if (ayah.secde && !text?.includes('۩')) verse.appendChild(sajdaMark());
            if (flow.childElementCount) flow.append(' ');
            flow.appendChild(verse);
        }
        return flow;
    }

    // Arapça + Meal ve Meal: her ayet ayrı bir öğedir. Birkaç ayete ortak meal ilk ayette yazılır;
    // Meal görünümünde ortak mealin diğer ayetleri hiç çizilmez.
    function verseBlock(section, ayah, opening, { view, translation, markVerse, appendMixedText }) {
        const meaning = ayah.translations?.[translation] || ayah;
        if (view === 'meal' && meaning.mealFrom) return null;
        const item = el('div', 'library-ayah');
        markVerse(item, section, ayah);
        if (meaning.mealTo) item.dataset.mealTo = String(meaning.mealTo);
        if (meaning.mealFrom) {
            item.dataset.mealFrom = String(meaning.mealFrom);
            item.classList.add('is-meal-linked');
        }
        if (view === 'ikisi') {
            const text = ayah.n === 1 && opening ? opening.text : ayah.ar;
            const line = arabic(el('p', 'library-ayah-ar'));
            appendArabic(line, text);
            line.append('\u00a0', ayahNumber(ayah.n));
            if (ayah.secde && !text?.includes('۩')) line.appendChild(sajdaMark());
            item.appendChild(line);
        }
        if (meaning.meal) {
            const meal = el('p', 'library-ayah-meal');
            meal.appendChild(el('span', 'library-ayah-meal-no', `${ayah.n}${meaning.mealTo ? `–${meaning.mealTo}` : ''} -`));
            appendMixedText(meal, ` ${meaning.meal}`);
            item.appendChild(meal);
        }
        if (view === 'meal' && ayah.secde) {
            const sajda = el('span', 'library-sajda', 'Secde ayeti');
            sajda.prepend(el('span', '', '۩ '));
            item.appendChild(sajda);
        }
        return item;
    }

    // Sayfanın içi: sure başı (başlık, Arapça adı, besmele) ve görünüme göre ayetler.
    function renderParts(page, parts, options) {
        for (const { section, ayat } of parts) {
            const opening = openingAyah(section, ayat[0]);
            if (ayat[0].n === 1) {
                page.appendChild(sureHead(section));
                if (opening && options.view !== 'meal') {
                    page.appendChild(arabic(el('p', 'library-besmele', opening.besmele)));
                }
            }
            if (options.view === 'arapca') {
                page.appendChild(flowParagraph(section, ayat, opening, options.markVerse));
                continue;
            }
            for (const ayah of ayat) {
                const node = verseBlock(section, ayah, opening, options);
                if (node) page.appendChild(node);
            }
        }
    }

    // Ayetin öğesi; Meal görünümünde ortak meale bağlı ayet, mealin yazıldığı ilk ayettedir.
    function verseElement(root, sure, ayet) {
        const exact = root.querySelector(`[data-sure="${sure}"][data-ayah="${ayet}"]`);
        if (exact) return exact;
        for (const node of root.querySelectorAll(`[data-sure="${sure}"][data-meal-to]`)) {
            if (Number(node.dataset.ayah) <= ayet && ayet <= Number(node.dataset.mealTo)) return node;
        }
        return null;
    }

    window.RoTaKipBookKuran = { VIEWS, appendArabic, arabicDigits, openingAyah, suresFor, pageParts, renderParts, verseElement };
})();

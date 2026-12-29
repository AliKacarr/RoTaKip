// Tesbihat › Araçlar › Aşr-ı Şerifler (`/tesbihat?arac=asri-serifler`, okuma `&asir=<aşır>`): cemaatle okunan seçme ayetler.
// Liste fragmandadır; ayetler (Arapça, okunuş, meal) ilk aşır açılınca /asri-serifler.json'dan bir kez yüklenir.
(function () {
    const ns = window.RoTaKipTesbihat;
    const TOOL = 'asri-serifler';
    const DATA_URL = '/asri-serifler.json';
    const PARTS_KEY = 'rotakip:asri-serifler-parts';
    const FONT_KEY = 'rotakip:asri-serifler-font';
    const PARTS = Object.freeze(['ar', 'okunus', 'meal']);
    const FONT_SCALES = Object.freeze([0.85, 1, 1.15, 1.3, 1.5]);
    const LIST_TITLE = 'Aşr-ı Şerifler';
    const LIST_SUBTITLE = "Kur'an'dan seçme ayetler";

    const state = { elements: null, data: null, loading: null, item: null, parts: new Set(PARTS), fontIndex: 1 };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function rowOf(key) {
        return Array.from(state.elements?.list?.querySelectorAll('[data-asir]') || []).find(row => row.dataset.asir === key) || null;
    }

    function rowTexts(row) {
        const name = row.querySelector('.tesbihat-asir-name');
        return { name: name.firstChild.textContent.trim(), range: name.querySelector('small').textContent };
    }

    function loadData() {
        if (state.data) return Promise.resolve(state.data);
        if (!state.loading) {
            state.loading = ns.fetchJson(DATA_URL)
                .then(data => { state.data = data; return data; })
                .finally(() => { state.loading = null; });
        }
        return state.loading;
    }

    // ---------- Görünüm seçimi ve yazı boyutu ----------
    function readPreferences() {
        const saved = (ns.readStorage(PARTS_KEY) || '').split(',').filter(part => PARTS.includes(part));
        if (saved.length) state.parts = new Set(saved);
        const fontIndex = Number(ns.readStorage(FONT_KEY) ?? 1);
        if (Number.isInteger(fontIndex) && FONT_SCALES[fontIndex]) state.fontIndex = fontIndex;
    }

    function applyPreferences() {
        const { reader, content } = state.elements;
        reader.querySelectorAll('[data-asir-part]').forEach(button => {
            button.setAttribute('aria-pressed', String(state.parts.has(button.dataset.asirPart)));
        });
        reader.querySelectorAll('[data-asir-font]').forEach(button => {
            button.disabled = !FONT_SCALES[state.fontIndex + Number(button.dataset.asirFont)];
        });
        PARTS.forEach(part => content.classList.toggle(`is-without-${part}`, !state.parts.has(part)));
        // Yalnız Arapça ya da yalnız okunuş açıkken ayetler mushaftaki gibi arka arkaya akar.
        content.classList.toggle('is-flow', state.parts.size === 1 && !state.parts.has('meal'));
        content.style.setProperty('--asir-font-scale', String(FONT_SCALES[state.fontIndex]));
    }

    function togglePart(part) {
        if (!state.parts.has(part)) state.parts.add(part);
        else if (state.parts.size > 1) state.parts.delete(part);
        else {
            ns.toast('En az bir metin açık kalmalı.', 'error');
            return;
        }
        ns.writeStorage(PARTS_KEY, PARTS.filter(name => state.parts.has(name)).join(','));
        applyPreferences();
    }

    function stepFont(step) {
        if (!FONT_SCALES[state.fontIndex + step]) return;
        state.fontIndex += step;
        ns.writeStorage(FONT_KEY, state.fontIndex);
        applyPreferences();
    }

    // ---------- Okuma ----------
    function arabicDigits(number) {
        return String(number).replace(/\d/g, digit => String.fromCharCode(0x0660 + Number(digit)));
    }

    // Numara son kelimeye bağlıdır; tek başına alt satıra düşmez.
    function arabicLine(text, number) {
        const line = el('p', 'tesbihat-asir-ar', text);
        line.lang = 'ar';
        line.dir = 'rtl';
        window.RoTaKipArabicMarks?.decorate(line);
        if (number) line.append('\u00a0', el('span', 'tesbihat-asir-no', `﴿${arabicDigits(number)}﴾`));
        return line;
    }

    function verseElement(ayah) {
        const verse = el('div', 'tesbihat-asir-verse');
        const okunus = el('p', 'tesbihat-asir-okunus', ayah.okunus);
        okunus.append('\u00a0', el('span', 'tesbihat-asir-no', `(${ayah.n})`));
        verse.append(arabicLine(ayah.ar, ayah.n), okunus, ' ');
        // Birkaç ayete ortak meal ilk ayette "2–3." numarasıyla yazılır.
        if (ayah.meal) {
            const meal = el('p', 'tesbihat-asir-meal');
            meal.append(el('strong', '', `${ayah.n}${ayah.mealTo ? `–${ayah.mealTo}` : ''}.`), ` ${ayah.meal}`);
            verse.append(meal);
        } else {
            verse.classList.add('is-meal-linked');
        }
        return verse;
    }

    function renderPassage(passage) {
        const { opening } = state.data;
        const head = el('div', 'tesbihat-asir-opening');
        head.append(...opening.ar.map(text => arabicLine(text)), ...opening.okunus.map(text => el('p', 'tesbihat-asir-okunus', text)));
        const verses = el('div', 'tesbihat-asir-verses');
        verses.append(...passage.ayat.map(verseElement));
        state.elements.content.replaceChildren(head, verses);
    }

    // Önceki / sonraki aşır, listenin sırasıyla.
    function renderNav(key) {
        const row = rowOf(key).closest('li');
        const link = (item, label, className) => {
            const source = item?.querySelector('[data-asir]');
            if (!source) return '';
            const node = el('a', className);
            node.href = source.href;
            node.dataset.asir = source.dataset.asir;
            const isNext = className === 'is-next';
            const caption = el('small', '', label);
            const arrow = el('i', `fa-solid fa-chevron-${isNext ? 'right' : 'left'}`);
            arrow.setAttribute('aria-hidden', 'true');
            caption[isNext ? 'append' : 'prepend'](arrow);
            node.append(caption, el('span', '', rowTexts(source).name));
            return node;
        };
        state.elements.nav.replaceChildren(...[
            link(row.previousElementSibling, 'Önceki', 'is-prev'),
            link(row.nextElementSibling, 'Sonraki', 'is-next')
        ].filter(Boolean));
    }

    function renderError(message) {
        const box = el('div', 'tesbihat-asir-status');
        const retry = el('button', '', 'Tekrar dene');
        retry.type = 'button';
        retry.dataset.asirRetry = '';
        box.append(el('strong', '', 'Ayetler yüklenemedi'), el('p', '', message), retry);
        state.elements.content.replaceChildren(box);
    }

    async function openPassage(key) {
        const { content, nav } = state.elements;
        nav.replaceChildren();
        if (!state.data) content.replaceChildren(el('p', 'tesbihat-asir-status', 'Ayetler yükleniyor…'));
        try {
            const data = await loadData();
            if (state.item !== key) return;
            renderPassage(data.passages.find(passage => passage.key === key));
            renderNav(key);
        } catch (error) {
            if (state.item === key) renderError(error.message);
        }
    }

    function onClick(event) {
        const part = event.target.closest('[data-asir-part]');
        if (part) return togglePart(part.dataset.asirPart);
        const font = event.target.closest('[data-asir-font]');
        if (font) return stepFont(Number(font.dataset.asirFont));
        if (event.target.closest('[data-asir-retry]')) return openPassage(state.item);
        const link = event.target.closest('a[data-asir]');
        // Ctrl/Cmd/Shift ile tıklanan bağlantı yeni sekmede ya da pencerede açılır.
        if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
        event.preventDefault();
        // Önceki/sonraki geçişi geçmişe eklenmez; geri oku her zaman listeye döner.
        return ns.navigate({ view: 'tool', tool: TOOL, item: link.dataset.asir }, { replace: Boolean(state.item) });
    }

    ns[TOOL] = {
        init() {
            const view = document.querySelector(`.tesbihat-tool-view[data-view="${TOOL}"]`);
            if (!view) return;
            state.elements = {
                view,
                title: document.getElementById('tesbihatAsriSeriflerTitle'),
                subtitle: document.getElementById('tesbihatAsriSeriflerSubtitle'),
                list: document.getElementById('tesbihatAsirList'),
                reader: document.getElementById('tesbihatAsirReader'),
                content: document.getElementById('tesbihatAsirContent'),
                nav: document.getElementById('tesbihatAsirNav')
            };
            readPreferences();
            applyPreferences();
            view.addEventListener('click', onClick);
        },
        hasItem(key) {
            return Boolean(key && rowOf(key));
        },
        async show(key) {
            if (!state.elements) return;
            const { title, subtitle, list, reader } = state.elements;
            const texts = key ? rowTexts(rowOf(key)) : { name: LIST_TITLE, range: LIST_SUBTITLE };
            state.item = key || null;
            title.textContent = texts.name;
            subtitle.textContent = texts.range;
            list.hidden = Boolean(key);
            reader.hidden = !key;
            if (key) await openPassage(key);
        },
        hide() {
            state.item = null;
        }
    };
})();

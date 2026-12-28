(function () {
    const ns = window.RoTaKipTefekkur;
    const S = ns.seriProgress;

    // Oku › Kâinat Kitabı: Otuz Üçüncü Söz'ün otuz üç penceresi. Liste sayfasında pencereler durur, okunan pencerenin ışığı
    // yanar; `?mod=<no>` pencerenin metnini açar. Metin ve ders videoları public/otuz-uc-pencere.json dosyasındadır
    // (scripts/import-otuz-uc-pencere.js); dersler seri sayfasında oynar (`?mod=dersler`). Lügat Kitaplık'ınkidir.
    const SECTION = 'kainat-kitabi';
    const LESSONS = 'dersler';
    const STORAGE_KEY = 'rotakip:tefekkur-pencere';
    const SIZE_KEY = 'rotakip:tefekkur-pencere-yazi';
    const STORE_VERSION = 1;
    const WINDOW_COUNT = 33;
    // Sözün girişi 0. pencere, sonundaki ihtar bitiş penceresidir; ikisi de otuz üç pencerenin sayısına girmez.
    const INTRO = '0';
    const ENDING = 'ihtar';
    const KEYS = Object.freeze([...Array.from({ length: WINDOW_COUNT + 1 }, (_value, index) => String(index)), ENDING]);
    // Bu ikisinde numara yerine resim durur: girişte atom, bitişte Kâinat Kitabı'nın ana sayfadaki Satürn'ü.
    const picture = shapes => `<svg class="tefekkur-pencere-picture" viewBox="0 0 32 32"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${shapes}</g></svg>`;
    const PICTURES = Object.freeze({
        [INTRO]: picture([0, 60, 120].map(angle => `<ellipse cx="16" cy="16" rx="14.5" ry="5.6" transform="rotate(${angle + 30} 16 16)"/>`).join('') + '<circle cx="16" cy="16" r="2.4" fill="currentColor" stroke="none"/>'),
        [ENDING]: picture('<circle cx="16" cy="16" r="10.5"/><path transform="translate(16 16) rotate(-45)" d="M10-3.19A17.4 3.9 0 0 1 17.4 0A17.4 3.9 0 0 1-17.4 0A17.4 3.9 0 0 1-10-3.19"/>')
    });
    // Listenin başındaki ayetler (Alak, 1-5) ve sonundaki vecize: ikisi de kâinat kitabını okumaya çağırır.
    const AYAT = Object.freeze([
        'ٱقْرَأْ بِٱسْمِ رَبِّكَ ٱلَّذِى خَلَقَ',
        'خَلَقَ ٱلْإِنسَٰنَ مِنْ عَلَقٍ',
        'ٱقْرَأْ وَرَبُّكَ ٱلْأَكْرَمُ',
        'ٱلَّذِى عَلَّمَ بِٱلْقَلَمِ',
        'عَلَّمَ ٱلْإِنسَٰنَ مَا لَمْ يَعْلَمْ'
    ]);
    const MEAL = 'Yaratan rabbinin adıyla oku! O, insanı alaktan (asılıp tutunan zigottan) yaratmıştır. Oku! Kalemle (yazmayı) öğreten, (böylece) insana bilmediğini bildiren rabbin sonsuz kerem sahibidir.';
    const VECIZE = 'Başını kaldır, gözünü aç, şu kâinat kitab-ı kebirine bir bak; göreceksin ki o kâinatın heyet-i mecmuası üstünde, büyüklüğü nisbetinde bir vuzuh ile hâtem-i vahdet okunuyor.';
    const SIZES = Object.freeze([17, 19, 21, 24, 27, 31]);
    const DEFAULT_SIZE = 2;
    // Metnin sonundaki düğme görülünce pencere kendiliğinden okunmuş sayılır; ama göz atıp sona kaydırılan sayılmasın diye
    // kelime başına en az bu kadar (dakikada 300 kelime, hızlı bir okuma) durulur. Beklemek istemeyen düğmeye basar.
    const READ_MS_PER_WORD = 200;
    const WORDS_PER_MINUTE = 130;
    const ARABIC_RUN = /[\p{Script_Extensions=Arabic}](?:[\p{Script_Extensions=Arabic}\p{M}\s\u06DD]*[\p{Script_Extensions=Arabic}\p{M}\u06DD])?/gu;

    const state = {
        elements: null,
        store: emptyStore(),
        chapters: [],
        // Açık görünüm: 'list', bir bölümün anahtarı ya da boş.
        shown: '',
        // Listede en son yanık çizilen pencereler; değişenlerin ışığı canlandırılır. Boşsa canlandırma yapılmaz.
        drawn: null,
        glossary: null,
        observer: null,
        readTimer: 0,
        countTimer: 0
    };

    // --- Kurallar (birim testlerle doğrulanır) ----------------------------------------------

    function emptyStore() {
        return { v: STORE_VERSION, okunan: {} };
    }

    function isChapter(key) {
        return typeof key === 'string' && KEYS.includes(key);
    }

    // Risalenin otuz üç penceresinden biri mi?
    function isNumbered(key) {
        return key !== INTRO && key !== ENDING;
    }

    // Kayıt: `okunan` = { <no>: { at } }.
    function normalizeStore(raw) {
        const store = emptyStore();
        if (!raw || typeof raw !== 'object' || raw.v !== STORE_VERSION) return store;
        const read = raw.okunan && typeof raw.okunan === 'object' ? raw.okunan : {};
        Object.keys(read).filter(isChapter).forEach(key => {
            store.okunan[key] = { at: Number(read[key]?.at) || 0 };
        });
        return store;
    }

    function readCount(store) {
        return Object.keys(store.okunan).filter(isNumbered).length;
    }

    function neighbor(key, offset) {
        return KEYS[KEYS.indexOf(key) + offset] || null;
    }

    function readingMinutes(words) {
        return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
    }

    // --- Kayıt --------------------------------------------------------------------------------

    function loadStore() {
        try {
            state.store = normalizeStore(JSON.parse(ns.readStorage(STORAGE_KEY) || 'null'));
        } catch (_error) {
            state.store = emptyStore();
        }
    }

    function saveStore() {
        ns.writeStorage(STORAGE_KEY, JSON.stringify(state.store));
    }

    function markRead(key) {
        if (!isChapter(key) || state.store.okunan[key]) return;
        state.store.okunan[key] = { at: Date.now() };
        saveStore();
        const mark = state.elements.reader.querySelector('[data-read-mark]');
        if (mark && state.shown === key) {
            mark.hidden = false;
            mark.classList.add('is-new');
            stopWatching();
            state.elements.reader.querySelector('[data-pencere-end]').innerHTML = doneHtml(true);
        }
        if (isNumbered(key) && readCount(state.store) === WINDOW_COUNT) ns.toast('Otuz üç pencerenin hepsini okudunuz.');
    }

    // --- Ortak parçalar -----------------------------------------------------------------------

    function chapterOf(key) {
        return state.chapters.find(chapter => chapter.key === key);
    }

    function chapterTitle(key) {
        if (key === INTRO) return 'Giriş';
        return key === ENDING ? 'Bitiş' : `${key}. Pencere`;
    }

    // Başlık ve ad birlikte; metin inmemişse ad yoktur, girişte ikisi aynı olduğundan bir kez yazılır.
    function chapterLabels(key) {
        return [...new Set([chapterTitle(key), chapterOf(key)?.ad])].filter(Boolean);
    }

    function glassHtml(key) {
        return `<span class="tefekkur-pencere-glass" aria-hidden="true"><b>${PICTURES[key] || key}</b></span>`;
    }

    function open(key, options) {
        return ns.navigate(key ? { view: 'pencere', bolum: SECTION, mod: key } : { view: 'pencereler', bolum: SECTION }, options);
    }

    async function loadChapters() {
        if (state.chapters.length) return;
        const data = await ns.seri.loadWindows();
        state.chapters = Array.isArray(data.bolumler) ? data.bolumler : [];
        state.lessons = data.seriler?.[S.memberSeries(SECTION, LESSONS)]?.items || [];
    }

    // Metin inene kadar sayfa yer tutucularla çizilir (`waiting`); hata olursa yeniden denenir. Metin sonradan geldiyse
    // (`arrived`) yazılar belirerek yerine oturur.
    async function withChapters(target, view, draw) {
        const arrived = !state.chapters.length;
        if (arrived) draw({ waiting: true });
        try {
            await loadChapters();
        } catch (error) {
            console.warn('Otuz Üç Pencere yüklenemedi:', error);
            if (state.shown !== view) return;
            target.innerHTML = '<p class="tefekkur-pencere-wait">Metin yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.<button type="button" class="tefekkur-seri-retry" data-pencere-retry>Tekrar dene</button></p>';
            return;
        }
        if (state.shown === view) draw({ arrived });
    }

    // --- Liste --------------------------------------------------------------------------------

    // Pencereler ve ışıkları metin inmeden de bellidir; o sırada yalnız adların yeri tutulur.
    function windowHtml(key, change) {
        const read = Boolean(state.store.okunan[key]);
        const name = chapterOf(key)?.ad;
        const label = [...chapterLabels(key), read && 'okundu'].filter(Boolean).join(', ');
        const classes = ['tefekkur-pencere', read && 'is-lit', change >= 0 && (read ? 'is-lighting' : 'is-dimming')].filter(Boolean).join(' ');
        return `<li><button type="button" class="${classes}"${change > 0 ? ` style="--turn:${change}"` : ''} data-pencere="${key}" aria-label="${window.escapeHtml(label)}">
            ${glassHtml(key)}
            <span class="tefekkur-pencere-name">${name ? window.escapeHtml(name) : ns.nurListe.textBone(64)}</span>
        </button></li>`;
    }

    // Çubuk `from` sayısından bugünkü sayıya uzar.
    function progressHtml(from) {
        const count = readCount(state.store);
        if (!count) return '';
        const percent = value => Math.round((value / WINDOW_COUNT) * 100);
        return `<div class="tefekkur-kuran-progress">
            <div class="tefekkur-kuran-progress-head"><strong>Okuduğunuz pencereler</strong><span>${count} / ${WINDOW_COUNT}</span></div>
            <div class="tefekkur-kuran-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${WINDOW_COUNT}" aria-valuenow="${count}" aria-label="Okuduğunuz pencereler"><span style="width:${percent(from)}%" data-width="${percent(count)}%"></span></div>
            ${count === WINDOW_COUNT ? '<button type="button" class="tefekkur-pencere-restart" data-pencere-restart>Baştan başla</button>' : ''}
        </div>`;
    }

    // Pencereleri aşağı itmesin diye kapalı durur; dokununca ayetlerin tamamı açılır.
    function ayatHtml() {
        const arabic = AYAT.join(' <span class="tefekkur-pencere-ayah">\u06DD</span> ');
        return `<details class="tefekkur-pencere-ayat">
            <summary><span><strong>Yaratan rabbinin adıyla oku!</strong> <small>Alak, 1-5</small></span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary>
            <blockquote class="tefekkur-pencere-quote"><p class="is-arabic" lang="ar" dir="rtl">${arabic}</p><p>${MEAL}</p></blockquote>
        </details>`;
    }

    function vecizeHtml() {
        return `<figure class="tefekkur-pencere-quote"><blockquote><p>${VECIZE}</p></blockquote><figcaption>Sözler, Yirmi İkinci Söz</figcaption></figure>`;
    }

    // Son çizimden beri okunan pencerenin ışığı liste açılınca yanar; otuz üçü tamamlanınca bütün pencereler sırayla parlar.
    function renderList({ arrived = false } = {}) {
        const { list } = state.elements;
        const lit = new Set(Object.keys(state.store.okunan));
        const before = state.drawn || lit;
        state.drawn = lit;
        const isChanged = key => before.has(key) !== lit.has(key);
        const completed = readCount(state.store) === WINDOW_COUNT && KEYS.some(key => isNumbered(key) && isChanged(key));
        const changed = KEYS.filter(key => (completed ? lit.has(key) : isChanged(key)));
        list.innerHTML = `
            ${ayatHtml()}
            ${progressHtml([...before].filter(isNumbered).length)}
            <ul class="tefekkur-pencere-grid${arrived ? ' is-arriving' : ''}">${KEYS.map(key => windowHtml(key, changed.indexOf(key))).join('')}</ul>
            ${vecizeHtml()}
        `;
        const bar = list.querySelector('[data-width]');
        if (bar) {
            void bar.offsetWidth;
            bar.style.width = bar.dataset.width;
        }
    }

    // Okuma sayfasından dönülünce o pencere ekranda değilse ortaya getirilir.
    function revealWindow(key) {
        const target = state.elements.list.querySelector(`.tefekkur-pencere-grid [data-pencere="${key}"]`);
        if (!target) return;
        const { top, bottom } = target.getBoundingClientRect();
        if (top < 0 || bottom > window.innerHeight * 0.88) target.scrollIntoView({ block: 'center' });
    }

    async function restart() {
        const confirmed = await ns.confirmDialog({
            title: 'Baştan başla',
            message: 'Okuduğunuz pencerelerin işaretleri silinecek.',
            confirmLabel: 'Baştan başla'
        });
        if (!confirmed) return;
        state.store = emptyStore();
        saveStore();
        if (state.shown === 'list') renderList();
    }

    // --- Okuma sayfası ------------------------------------------------------------------------

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    // Ayet sonu işareti (۝) çiçek süsü olarak çizilir.
    function appendArabic(parent, text) {
        text.split(/(\u06DD)/u).forEach(part => {
            if (part === '\u06DD') parent.append(element('span', 'tefekkur-pencere-ayah', part));
            else if (part) parent.append(part);
        });
    }

    // Türkçe metnin içindeki Arapça ibareler kendi yazı tipiyle, sağdan sola yazılır.
    function appendText(parent, text) {
        let cursor = 0;
        for (const match of text.matchAll(ARABIC_RUN)) {
            parent.append(text.slice(cursor, match.index));
            const arabic = element('span', 'tefekkur-pencere-inline-ar');
            arabic.lang = 'ar';
            arabic.dir = 'rtl';
            appendArabic(arabic, match[0]);
            parent.append(arabic);
            cursor = match.index + match[0].length;
        }
        parent.append(text.slice(cursor));
    }

    function footnoteButton(text) {
        const button = element('button', 'tefekkur-pencere-note');
        button.type = 'button';
        button.setAttribute('aria-label', 'Hâşiyeyi aç');
        button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', event => {
            event.stopPropagation();
            state.glossary.close();
            ns.openSheet({
                title: 'Hâşiye',
                labelId: 'tefekkurPencereNoteTitle',
                render(body) {
                    const content = element('div', 'tefekkur-pencere-note-text');
                    text.split(/\n+/).forEach(line => {
                        const paragraph = element('p');
                        appendText(paragraph, line);
                        content.append(paragraph);
                    });
                    body.append(content);
                }
            });
        });
        return button;
    }

    function paragraphNode({ t, m }) {
        const paragraph = element('p', t === 'ar' ? 'is-arabic' : t === 'h' ? 'is-heading' : '');
        if (t === 'ar') {
            paragraph.lang = 'ar';
            paragraph.dir = 'rtl';
        }
        m.forEach(part => {
            if (part.h) {
                paragraph.append(footnoteButton(part.h));
                return;
            }
            const target = part.k ? element('strong') : paragraph;
            if (t === 'ar') appendArabic(target, part.k || part);
            else appendText(target, part.k || part);
            if (part.k) paragraph.append(target);
        });
        // Ayetten sonra küçük harfle süren cümle ("sırrınca…") yeni paragraf gibi girintili başlamaz.
        if (!t.startsWith('a') && /^\p{Ll}/u.test(paragraph.textContent)) paragraph.classList.add('is-continuing');
        return paragraph;
    }

    function lessonsHtml(key) {
        const lessons = state.lessons.filter(item => String(item.pencere) === key);
        return lessons.map((item, index) => `<button type="button" class="tefekkur-pencere-lesson" data-pencere-lesson="${item.videoId}">
            <span class="tefekkur-pencere-lesson-thumb"><img class="${ns.fadeClass(S.thumbUrl(item))}" src="${S.thumbUrl(item)}" alt="" loading="lazy"><i class="fa-solid fa-play" aria-hidden="true"></i></span>
            <span class="tefekkur-pencere-lesson-text"><strong>${lessons.length > 1 ? `${index + 1}. ders: ${window.escapeHtml(item.baslik)}` : `${key}. pencerenin dersi`}</strong><small>Mehmed Yıldız · ${Math.round(item.sureSaniye / 60)} dk</small></span>
        </button>`).join('');
    }

    function stepHtml(key, side) {
        const target = neighbor(key, side === 'prev' ? -1 : 1);
        // Bitiş penceresinin sonrası yoktur; okunduğu bu düğmeyle bildirilir, listeye dönülünce ışığı yanar.
        if (key === ENDING && side === 'next') {
            return '<button type="button" class="is-next" data-pencere-finish aria-label="Bitir ve pencerelere dön"><span><small>Bitir</small><strong>Pencerelere dön</strong></span><i class="fa-solid fa-check" aria-hidden="true"></i></button>';
        }
        if (!target) return '<span></span>';
        const labels = chapterLabels(target);
        const name = labels.at(-1);
        const icon = `<i class="fa-solid ${side === 'prev' ? 'fa-arrow-left' : 'fa-arrow-right'}" aria-hidden="true"></i>`;
        const text = `<span>${labels.length > 1 ? `<small>${labels[0]}</small>` : ''}<strong>${window.escapeHtml(name)}</strong></span>`;
        return `<button type="button" class="is-${side}" data-pencere-step="${target}" aria-label="${side === 'prev' ? 'Önceki' : 'Sonraki'}: ${window.escapeHtml(labels.join(', '))}">${side === 'prev' ? icon + text : text + icon}</button>`;
    }

    // Halkanın içindeki kalan süre: bir dakikadan uzunsa 2:05, kısaysa yalnız saniye.
    function countText(ms) {
        const seconds = Math.ceil(ms / 1000);
        if (seconds <= 0) return '';
        return seconds < 60 ? String(seconds) : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }

    // Metnin sonundaki "Okudum" düğmesi: halkası asgari okuma süresince dolar, içinde kalan süre yazar; süre dolunca ya da basılınca "Okundu" yazısına döner.
    function doneHtml(read, words) {
        if (read) return '<p class="tefekkur-pencere-done is-read" role="status"><i class="fa-solid fa-circle-check" aria-hidden="true"></i>Okundu</p>';
        return `<button type="button" class="tefekkur-pencere-done" style="--read-ms:${words * READ_MS_PER_WORD}ms" data-pencere-done>
            <span class="tefekkur-pencere-count" aria-hidden="true">
                <svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="16.5"/><circle class="is-filling" cx="18" cy="18" r="16.5" pathLength="1"/></svg>
                <b data-pencere-count>${countText(words * READ_MS_PER_WORD)}</b>
            </span>Okudum
        </button>`;
    }

    function renderWaitingChapter(key) {
        const { textBone } = ns.nurListe;
        const paragraph = '<span class="tefekkur-nur-bone is-line"></span>'.repeat(4) + '<span class="tefekkur-nur-bone is-line is-short"></span>';
        state.elements.reader.dataset.enter = '';
        state.elements.reader.innerHTML = `
            <header class="tefekkur-pencere-head is-closed">${glassHtml(key)}<h5>${textBone(190)}</h5><p>${textBone(130)}</p></header>
            <div class="tefekkur-pencere-text tefekkur-nur-skeleton" role="status" aria-label="Yükleniyor"><p>${paragraph}</p><p>${paragraph}</p></div>
        `;
    }

    // `enter`: metnin geliş biçimi; next | prev (pencereden pencereye geçiş), arrive (metin sonradan indi) ya da boş.
    function renderChapter(key, enter) {
        const chapter = chapterOf(key);
        const { reader, title } = state.elements;
        const read = Boolean(state.store.okunan[key]);
        title.textContent = chapterTitle(key);
        reader.dataset.enter = enter;
        reader.innerHTML = `
            <header class="tefekkur-pencere-head">
                ${glassHtml(key)}
                <h5>${window.escapeHtml(isNumbered(key) ? `${chapter.ad} Penceresi` : chapter.ad)}</h5>
                <p>${readingMinutes(chapter.kelime)} dakikalık okuma<span data-read-mark${read ? '' : ' hidden'}> · <i class="fa-solid fa-circle-check" aria-hidden="true"></i> Okundu</span></p>
            </header>
            <div class="tefekkur-pencere-text"></div>
            <div class="tefekkur-pencere-end" data-pencere-end>${doneHtml(read, chapter.kelime)}</div>
            ${lessonsHtml(key)}
            <a class="tefekkur-pencere-lesson tefekkur-pencere-source" href="/kitaplik?kitap=sozler&amp;sayfa=${chapter.sayfa}" data-pencere-book>
                <span class="tefekkur-pencere-lesson-thumb">${window.RoTaKipBookCover.create({ title: 'Sözler', author: 'Bediüzzaman Said Nursi', kind: 'risale' }).outerHTML}</span>
                <span class="tefekkur-pencere-lesson-text"><strong>Kitaplık'ta aç</strong><small>Sözler · sayfa ${chapter.sayfa}</small></span>
            </a>
            <nav class="tefekkur-pencere-steps" aria-label="Pencereler arasında geçiş">${stepHtml(key, 'prev')}${stepHtml(key, 'next')}</nav>
        `;
        if (chapter.hasiye) reader.querySelector('h5').append(' ', footnoteButton(chapter.hasiye));
        const text = reader.querySelector('.tefekkur-pencere-text');
        text.append(...chapter.metin.map(paragraphNode));
        decorateText();
        state.glossary.prepare()?.then(loaded => {
            if (!loaded || state.shown !== key) return;
            text.classList.add('is-decorating');
            decorateText();
        });
        watchReading(chapter);
    }

    function decorateText() {
        const text = state.elements.reader.querySelector('.tefekkur-pencere-text');
        if (text) state.glossary.decorate(text.parentNode, true);
    }

    function stopWatching() {
        state.observer?.disconnect();
        state.observer = null;
        window.clearTimeout(state.readTimer);
        window.clearInterval(state.countTimer);
    }

    function watchReading({ key, kelime }) {
        stopWatching();
        if (state.store.okunan[key]) return;
        const readyAt = Date.now() + kelime * READ_MS_PER_WORD;
        const count = state.elements.reader.querySelector('[data-pencere-count]');
        state.countTimer = window.setInterval(() => {
            count.textContent = countText(readyAt - Date.now());
            if (!count.textContent) window.clearInterval(state.countTimer);
        }, 1000);
        state.observer = new IntersectionObserver(entries => {
            window.clearTimeout(state.readTimer);
            if (!entries.at(-1).isIntersecting) return;
            state.readTimer = window.setTimeout(() => markRead(key), Math.max(0, readyAt - Date.now()));
        }, { rootMargin: '0px 0px -80px' });
        state.observer.observe(state.elements.reader.querySelector('[data-pencere-end]'));
    }

    // --- Yazı boyutu (cihaz ayarıdır, hesaba eşitlenmez) ----------------------------------------

    function sizeIndex() {
        const stored = ns.readStorage(SIZE_KEY);
        const index = stored === null ? DEFAULT_SIZE : Number(stored);
        return Number.isInteger(index) && SIZES[index] ? index : DEFAULT_SIZE;
    }

    function applySize(index) {
        const { view } = state.elements;
        view.style.setProperty('--pencere-size', `${SIZES[index]}px`);
        view.querySelectorAll('[data-pencere-size]').forEach(button => {
            button.disabled = !SIZES[index + Number(button.dataset.pencereSize)];
        });
    }

    // --- Olaylar ------------------------------------------------------------------------------

    function goTo(url) {
        if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url);
        else window.location.assign(url);
    }

    // Lügat paneli ekranın üstünde, sekme görünümünün dışında açılır (görünüm geçişi `position: fixed` öğeleri kaydırır).
    function createGlossary() {
        const host = element('div', 'tefekkur-pencere-lugat');
        document.body.append(host);
        const toast = message => ns.toast(message);
        return window.RoTaKipBookGlossary.create({
            host,
            book: () => ({ kind: 'risale' }),
            copy: text => ns.copyText(text).then(() => toast('Metin kopyalandı.')).catch(() => ns.toast('Metin kopyalanamadı.', 'error')),
            share(text) {
                if (typeof navigator.share === 'function') navigator.share({ text }).catch(() => null);
                else this.copy(text);
            },
            goTo: ({ slug, position }) => goTo(`/kitaplik?${new URLSearchParams({ kitap: slug, sure: position.sure, ayet: position.ayet })}`)
        });
    }

    function handleListClick(event) {
        if (event.target.closest('[data-pencere-retry]')) return void showList();
        if (event.target.closest('[data-pencere-restart]')) return void restart();
        const button = event.target.closest('[data-pencere]');
        if (button) open(button.dataset.pencere);
    }

    // Lügat: kelimeye ya da Arapça ibareye dokununca anlamı açılır, boş yere dokununca kapanır.
    function lookup(target) {
        const passage = target.closest('.book-passage');
        if (passage && state.glossary.lookupPassage(passage)) return true;
        const word = target.closest('.book-word');
        if (word) state.glossary.lookup(word.textContent);
        else state.glossary.close();
        return Boolean(word);
    }

    function handleReaderClick(event) {
        const { target } = event;
        const step = target.closest('[data-pencere-step]');
        if (step) {
            // Sonrakine geçen, pencereyi okumuş demektir. Pencere değiştirmek geçmişe kayıt eklemez; geri tuşu listeye döner.
            if (step.classList.contains('is-next')) markRead(state.shown);
            open(step.dataset.pencereStep, { replace: true });
            return;
        }
        if (target.closest('[data-pencere-done]')) return void markRead(state.shown);
        if (target.closest('[data-pencere-finish]')) {
            markRead(state.shown);
            ns.back();
            return;
        }
        if (target.closest('[data-pencere-retry]')) return void showChapter(state.shown);
        const lesson = target.closest('[data-pencere-lesson]');
        if (lesson) return void ns.seri.openItem(S.memberSeries(SECTION, LESSONS), lesson.dataset.pencereLesson);
        const book = target.closest('[data-pencere-book]');
        if (book && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault();
            goTo(book.getAttribute('href'));
            return;
        }
        // Metin seçilirken lügat açılmaz.
        if (String(window.getSelection?.() || '')) return;
        lookup(target);
    }

    // --- Yaşam döngüsü ------------------------------------------------------------------------

    async function showList() {
        const from = state.shown;
        hide();
        state.shown = 'list';
        await withChapters(state.elements.list, 'list', renderList);
        if (state.shown !== 'list' || !state.chapters.length) return;
        // Tarayıcı geri tuşunda kaydırma yerini kendisi de düzeltir; pencere ondan sonra ortalanır.
        if (isChapter(from)) window.requestAnimationFrame(() => window.requestAnimationFrame(() => state.shown === 'list' && revealWindow(from)));
        // Okuma sayfası beklemesin: lügat ve ayetlerin yazı tipi önceden iner.
        state.glossary.prepare();
        document.fonts?.load?.('20px "KFGQPC Uthman Taha Naskh"', 'ب').catch(() => null);
    }

    function showChapter(key) {
        const step = isChapter(state.shown) ? KEYS.indexOf(key) - KEYS.indexOf(state.shown) : 0;
        hide();
        state.shown = key;
        state.elements.title.textContent = chapterTitle(key);
        return withChapters(state.elements.reader, key, ({ waiting, arrived }) => {
            if (waiting) return void renderWaitingChapter(key);
            renderChapter(key, arrived ? 'arrive' : step > 0 ? 'next' : step < 0 ? 'prev' : '');
        });
    }

    function hide() {
        state.shown = '';
        stopWatching();
        state.glossary?.close({ immediate: true });
    }

    ns.pencere = {
        KEYS,
        STORAGE_KEY,
        emptyStore,
        isChapter,
        neighbor,
        normalizeStore,
        readingMinutes,
        countText,
        init() {
            state.elements = {
                view: document.querySelector('.tefekkur-view[data-view="pencere"]'),
                list: document.getElementById('tefekkurPencerelerList'),
                title: document.getElementById('tefekkurPencereTitle'),
                reader: document.getElementById('tefekkurPencereReader')
            };
            state.glossary ||= createGlossary();
            const { view, list, reader } = state.elements;
            loadStore();
            state.drawn = new Set(Object.keys(state.store.okunan));
            applySize(sizeIndex());
            list.addEventListener('click', handleListClick);
            reader.addEventListener('click', handleReaderClick);
            reader.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                if (event.target.matches('.book-word, .book-passage') && lookup(event.target)) event.preventDefault();
            });
            view.addEventListener('click', event => {
                const button = event.target.closest('[data-pencere-size]');
                if (!button) return;
                const index = sizeIndex() + Number(button.dataset.pencereSize);
                if (!SIZES[index]) return;
                ns.writeStorage(SIZE_KEY, index);
                applySize(index);
            });
            document.addEventListener('keydown', event => {
                if (event.key === 'Escape' && !event.defaultPrevented && state.glossary.isOpen()) state.glossary.close();
            });
            // Hesaptaki kayıt sonradan gelirse ya da başka sekmede okunursa liste güncellenir.
            window.addEventListener('storage', event => {
                if (event.key !== STORAGE_KEY) return;
                loadStore();
                state.drawn = null;
                if (state.shown === 'list' && state.chapters.length) renderList();
            });
        },
        showList,
        showChapter,
        hide
    };
})();

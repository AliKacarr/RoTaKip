(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;
    const AUTHOR = 'Bediüzzaman Said Nursi';

    // Dinle › Risale-i Nur: kitap listesi. Kitaba dokununca seri sayfası açılır (tefekkur-seri.js, `?mod=<kitap>`);
    // ilerleme ve kaldığınız yer oradan okunur.
    const state = { elements: null, visible: false };

    // Kitaplık'taki kapağın aynısı (shared/book-cover.js).
    function coverHtml(book) {
        return window.RoTaKipBookCover.create({ title: book.baslik, author: AUTHOR, kind: 'risale' }).outerHTML;
    }

    function bookHtml(book) {
        const started = book.ratio > 0;
        const percent = Math.max(1, Math.floor(book.ratio * 100));
        const episodes = book.done > 0 ? `${book.done} / ${book.count} bölüm` : `${book.count} bölüm`;
        // Liste inmeden önce kitap adları görünür; bölüm sayısı ve süre gelince yerine oturur.
        const meta = book.count > 0 ? `${episodes} · ${S.formatHours(book.totalSeconds)}` : '';
        // Çubuğun yeri de baştan ayrılır; dolusu liste inince gelir.
        const hasBar = started || (book.count === 0 && book.begun);
        const label = [book.baslik, meta, started ? `yüzde ${percent} dinlendi` : ''].filter(Boolean).join(', ');
        return `<li><button type="button" class="tefekkur-risale-book" data-book="${book.slug}" aria-label="${window.escapeHtml(label)}">
            ${coverHtml(book)}
            <span class="tefekkur-risale-text">
                <strong>${window.escapeHtml(book.baslik)}</strong>
                <small>${meta}</small>
                ${hasBar ? `<span class="tefekkur-risale-bar" aria-hidden="true"><span style="width:${started ? Math.max(2, percent) : 0}%"></span></span>` : ''}
            </span>
            <span class="tefekkur-risale-state" aria-hidden="true">${started ? `%${percent}` : '<i class="fa-solid fa-chevron-right"></i>'}</span>
        </button></li>`;
    }

    // Devam kartı hep yerindedir: kitabın adı hemen yazılır, bölüm adı ve süre liste inince belirir (kartın boyu değişmez).
    function renderResume() {
        const { resume } = state.elements;
        const { slug, baslik, heard, item, start } = ns.seri.resumeBook();
        const time = start > 0 ? P.formatTime(start) : 'Baştan';
        resume.dataset.book = slug;
        resume.innerHTML = `
            <span class="tefekkur-kuran-resume-icon" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
            <span class="tefekkur-kuran-resume-text">
                <small>${heard ? 'Kaldığınız yerden devam edin' : 'Dinlemeye başlayın'}</small>
                <strong>${window.escapeHtml(baslik)}${item ? `<span class="tefekkur-risale-resume-episode"> · ${window.escapeHtml(item.baslik)}</span>` : ''}</strong>
            </span>
            ${heard ? `<span class="tefekkur-kuran-resume-time${item ? '' : ' is-waiting'}">${item ? time : '0:00'}</span>` : ''}
        `;
    }

    // `arrived`: bölüm listesi görünüm açıkken indi; sonradan gelen yazılar yumuşakça belirir.
    function render(arrived = false) {
        state.elements.view.classList.toggle('is-arriving', arrived);
        renderResume();
        state.elements.books.innerHTML = ns.seri.books().map(bookHtml).join('');
    }

    function openBook(slug) {
        return ns.navigate(S.routeOf(S.bookSeries(slug)));
    }

    // Sayfa bölüm listesini beklemeden çizilir; liste arkada iner.
    function show() {
        state.visible = true;
        const ready = ns.seri.books()[0].count > 0;
        render();
        if (ready) return;
        ns.seri.loadBooks().then(() => {
            if (state.visible) render(true);
        }).catch(error => {
            // Kitaplar yine açılabilir; kitabın sayfası hatayı ve "Tekrar dene"yi gösterir.
            console.warn('Risale-i Nur listesi alınamadı:', error);
        });
    }

    ns.risale = {
        init() {
            state.elements = {
                view: document.querySelector('.tefekkur-view[data-view="risale"]'),
                resume: document.getElementById('tefekkurRisaleResume'),
                books: document.getElementById('tefekkurRisaleBooks')
            };
            state.elements.books.addEventListener('click', event => {
                const button = event.target.closest('[data-book]');
                if (button) openBook(button.dataset.book);
            });
            state.elements.resume.addEventListener('click', async () => {
                await openBook(state.elements.resume.dataset.book);
                ns.seri.playCurrent();
            });
            // Hesaptaki kayıt sonradan gelirse kart ve yüzdeler güncellenir (kaydı önce tefekkur-seri.js okur).
            window.addEventListener('storage', event => {
                if (event.key === ns.seri.STORAGE_KEY && state.visible) render();
            });
        },
        show,
        hide() {
            state.visible = false;
        }
    };
})();

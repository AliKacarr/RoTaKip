(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;
    const SECTION = 'iman-sartlari';

    // İzle › İmanın Şartları: önce izlenecek şart seçilir. Satıra dokununca o şartın videoları seri sayfasında açılır
    // (tefekkur-seri.js, `?mod=<şart>`); ilerleme ve kaldığınız yer oradan okunur.
    const state = { elements: null, visible: false };

    // Satırlardaki Arapça: Âmentü'nün o şartı söyleyen ibaresi.
    const AMENTU = Object.freeze({
        allah: 'اٰمَنْتُ بِاللّٰهِ',
        melekler: 'وَمَلٰٓئِكَتِهِ',
        kitaplar: 'وَكُتُبِهِ',
        peygamberler: 'وَرُسُلِهِ',
        ahiret: 'وَالْيَوْمِ الْاٰخِرِ',
        kader: 'وَبِالْقَدَرِ'
    });

    // Liste inmeden önce şartların adları görünür; video sayısı gelince ayrılan yerine oturur. Kaç videonun izlendiği
    // ve çubuk yalnız başlanan şartta yazar.
    function tenetHtml(tenet) {
        const started = tenet.ratio > 0;
        const meta = S.countText(tenet, 'video', 'izlendi');
        const label = [tenet.baslik, meta].filter(Boolean).join(', ');
        return `<li><button type="button" class="tefekkur-risale-book" data-tenet="${tenet.slug}" aria-label="${window.escapeHtml(label)}">
            <span class="tefekkur-iman-arabic" lang="ar" dir="rtl" aria-hidden="true">${AMENTU[tenet.slug]}</span>
            <span class="tefekkur-risale-text">
                <strong>${window.escapeHtml(tenet.baslik)}</strong>
                <small>${meta}</small>
                ${started ? `<span class="tefekkur-risale-bar" aria-hidden="true"><span style="width:${Math.max(2, Math.floor(tenet.ratio * 100))}%"></span></span>` : ''}
            </span>
            <span class="tefekkur-risale-state" aria-hidden="true"><i class="fa-solid fa-chevron-right"></i></span>
        </button></li>`;
    }

    // Devam kartı yalnız yarım kalan bir şart varsa görünür.
    function renderResume() {
        const { resume } = state.elements;
        const { slug, baslik, heard, item, start } = ns.seri.resumeTenet();
        resume.hidden = !heard;
        if (!heard) return;
        resume.dataset.tenet = slug;
        resume.innerHTML = `
            <span class="tefekkur-kuran-resume-icon" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
            <span class="tefekkur-kuran-resume-text">
                <small>Kaldığınız yerden devam edin</small>
                <strong>${window.escapeHtml(item ? item.baslik : baslik)}</strong>
            </span>
            <span class="tefekkur-kuran-resume-time${item ? '' : ' is-waiting'}">${start > 0 ? P.formatTime(start) : 'Baştan'}</span>
        `;
    }

    function render() {
        renderResume();
        state.elements.tenets.innerHTML = ns.seri.tenets().map(tenetHtml).join('');
    }

    function openTenet(slug) {
        return ns.navigate(S.routeOf(S.memberSeries(SECTION, slug)));
    }

    // Sayfa video listesini beklemeden çizilir; liste arkada iner.
    function show() {
        state.visible = true;
        const ready = ns.seri.tenets()[0].count > 0;
        render();
        if (ready) return;
        ns.seri.loadTenets().then(() => {
            if (state.visible) render();
        }).catch(error => {
            // Şartlar yine açılabilir; şartın sayfası hatayı ve "Tekrar dene"yi gösterir.
            console.warn('İmanın Şartları listesi alınamadı:', error);
        });
    }

    ns.iman = {
        AMENTU,
        init() {
            state.elements = {
                resume: document.getElementById('tefekkurImanResume'),
                tenets: document.getElementById('tefekkurImanTenets')
            };
            state.elements.tenets.addEventListener('click', event => {
                const button = event.target.closest('[data-tenet]');
                if (button) openTenet(button.dataset.tenet);
            });
            state.elements.resume.addEventListener('click', async () => {
                await openTenet(state.elements.resume.dataset.tenet);
                ns.seri.playCurrent();
            });
            // Hesaptaki kayıt sonradan gelirse kart ve ilerleme güncellenir (kaydı önce tefekkur-seri.js okur).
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

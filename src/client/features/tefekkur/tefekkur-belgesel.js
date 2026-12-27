(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;
    const SECTION = 'belgesel';

    // İzle › Yaratılış Mucizeleri: konularına göre belgesel ve kısa video grupları. Gruba dokununca seri sayfası açılır (tefekkur-seri.js,
    // `?mod=<grup>`); ilerleme ve kaldığınız yer oradan okunur. Üstteki düğmeler listeyi konuya göre süzer; seçim
    // gruba girip dönünce korunur (`topic`: başlığın adı, boşsa "Tümü").
    const state = { elements: null, visible: false, topic: '' };

    const LIST_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v2H3zM3 11h10v2H3zM3 17h10v2H3zM16 10.5v9l6-4.5z"/></svg>';

    // Kart bir oynatma listesine benzer: arkasında kapağın renginde iki kat, köşesinde video sayısı ("16 video", başlanmışsa
    // "3 / 16 video"). Kanal adı yalnız ekran okuyucuya söylenir. Liste inmeden önce grup adları görünür; kapak, video
    // sayısı ve ilerleme gelince ayrılan yerlerine oturur.
    function groupHtml(group) {
        const cover = ns.seri.coverOf(group.series);
        const color = ns.seri.coverColorOf(group.series);
        const channel = ns.seri.channelOf(group.series);
        const meta = S.countText(group, 'video', 'izlendi');
        const badge = S.countText(group, 'video', '').trim();
        const percent = Math.max(1, Math.floor(group.ratio * 100));
        const label = [group.baslik, meta, channel].filter(Boolean).join(', ');
        return `<li data-slug="${group.slug}"><button type="button" class="tefekkur-belgesel-group" data-group="${group.slug}"${color ? ` style="--cover-color:${color}"` : ''} aria-label="${window.escapeHtml(label)}">
            <span class="tefekkur-belgesel-cover">
                ${cover ? `<img class="${ns.fadeClass(cover)}" src="${cover}" alt="" loading="lazy">` : ''}
                ${group.ratio > 0 ? `<span class="tefekkur-belgesel-bar" aria-hidden="true"><span style="width:${Math.max(2, percent)}%"></span></span>` : ''}
                ${badge ? `<span class="tefekkur-belgesel-count">${LIST_ICON}${badge}</span>` : ''}
            </span>
            <strong>${window.escapeHtml(group.baslik)}</strong>
        </button></li>`;
    }

    // Devam kartı yalnız yarım kalan bir grup varsa görünür.
    function renderResume() {
        const { resume } = state.elements;
        const { slug, baslik, heard, item, start } = ns.seri.resumeGroup();
        resume.hidden = !heard;
        if (!heard) return;
        resume.dataset.group = slug;
        resume.innerHTML = `
            <span class="tefekkur-kuran-resume-icon" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
            <span class="tefekkur-kuran-resume-text">
                <small>Kaldığınız yerden devam edin</small>
                <strong>${window.escapeHtml(item ? item.baslik : baslik)}</strong>
            </span>
            <span class="tefekkur-kuran-resume-time${item ? '' : ' is-waiting'}">${start > 0 ? P.formatTime(start) : 'Baştan'}</span>
        `;
    }

    // `arriving`: liste yeni indi; kartlar baştan çizildiğinden katların griden kapak rengine geçişi animasyonla yapılır.
    function render({ arriving = false } = {}) {
        renderResume();
        state.elements.groups.classList.toggle('is-arriving', arriving);
        state.elements.groups.innerHTML = ns.seri.groups().map(groupHtml).join('');
        applyTopic();
    }

    function filtersHtml() {
        const topics = ns.findSection(SECTION).basliklar.map(({ baslik }) => baslik);
        return ['', ...topics].map(topic => `<button type="button" data-topic="${window.escapeHtml(topic)}">${window.escapeHtml(topic || 'Tümü')}</button>`).join('');
    }

    // Kartlar yeniden çizilmez, yalnız gizlenir: kapaklar yeniden yüklenmez.
    function applyTopic() {
        const { filters, groups } = state.elements;
        const shown = ns.findSection(SECTION).basliklar.find(({ baslik }) => baslik === state.topic)?.gruplar;
        filters.querySelectorAll('button').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.topic === state.topic));
        });
        groups.querySelectorAll('li').forEach(item => {
            item.hidden = Boolean(shown) && !shown.includes(item.dataset.slug);
        });
    }

    function openGroup(slug) {
        return ns.navigate(S.routeOf(S.memberSeries(SECTION, slug)));
    }

    // Sayfa video listesini beklemeden çizilir; liste arkada iner.
    function show() {
        state.visible = true;
        const ready = ns.seri.groups()[0].count > 0;
        render();
        if (ready) return;
        ns.seri.loadGroups().then(() => {
            if (state.visible) render({ arriving: true });
        }).catch(error => {
            // Gruplar yine açılabilir; grubun sayfası hatayı ve "Tekrar dene"yi gösterir.
            console.warn('Belgesel listesi alınamadı:', error);
        });
    }

    ns.belgesel = {
        init() {
            state.elements = {
                resume: document.getElementById('tefekkurBelgeselResume'),
                filters: document.getElementById('tefekkurBelgeselFilters'),
                groups: document.getElementById('tefekkurBelgeselGroups')
            };
            state.elements.filters.innerHTML = filtersHtml();
            state.elements.filters.addEventListener('click', event => {
                const button = event.target.closest('[data-topic]');
                if (!button) return;
                state.topic = button.dataset.topic;
                applyTopic();
            });
            state.elements.groups.addEventListener('click', event => {
                const button = event.target.closest('[data-group]');
                if (button) openGroup(button.dataset.group);
            });
            // Sınıf kalırsa süzgeçte gizlenip yeniden görünen kartların animasyonu tekrarlanır.
            state.elements.groups.addEventListener('animationend', () => {
                state.elements.groups.classList.remove('is-arriving');
            });
            state.elements.resume.addEventListener('click', async () => {
                await openGroup(state.elements.resume.dataset.group);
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

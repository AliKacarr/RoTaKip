// İlk açılışta üst sekme çubuğunu tanıtan tek seferlik tur (ortak motor: shared/spotlight-tour.js).
(function () {
    const ns = window.RoTaKipVideos;
    const SEEN_STORAGE_KEY = 'rotakip:videos:tour-seen';
    const START_DELAY_MS = 900;
    const ACCENT = '#c4302b';

    const STEPS = Object.freeze([
        {
            selectors: ['.videos-section-tab[data-section="feed"]'],
            insetY: 9,
            title: 'Ana Sayfa',
            text: 'Önerilen videolar burada akar. Bir videoya dokununca izleme sayfası açılır.'
        },
        {
            selectors: ['.videos-section-tab[data-section="shorts"]'],
            insetY: 9,
            title: 'Shorts',
            text: 'Kısa dikey videolar kendiliğinden oynar. Yukarı kaydırarak sıradakine geçersin.'
        },
        {
            selectors: ['.videos-section-tab[data-section="library"]'],
            insetY: 9,
            title: 'Hesabım',
            text: 'İzleme geçmişin, beğendiklerin, kaydettiklerin ve abone olduğun kanallar burada durur.'
        },
        {
            selectors: ['.videos-channel-select'],
            title: 'Kanal seç',
            text: 'İzlemek istediğin kanalları işaretleyip Kaydet\'e bas; akış yalnızca onlardan gelsin.'
        }
    ]);

    function storageRead() {
        try {
            return window.localStorage.getItem(SEEN_STORAGE_KEY);
        } catch (_error) {
            return null;
        }
    }

    function storageMark() {
        try {
            window.localStorage.setItem(SEEN_STORAGE_KEY, '1');
        } catch (_error) {
            // Depolama kapalıysa tur her açılışta tekrarlanmasın diye oturum içinde bir kez gösterilir.
        }
    }

    let shownThisSession = false;
    let waiting = false;

    async function maybeStart() {
        const tour = window.RoTaKipSpotlightTour;
        if (!tour || waiting || tour.isOpen() || shownThisSession || storageRead() === '1') return;
        waiting = true;
        try {
            // Çerez izni ve konum sorusu varsa onlar bitince başlar.
            if (!(await tour.whenClear())) return;
            if (tour.isOpen() || shownThisSession || storageRead() === '1') return;
            // Beklerken sekmeden ya da akıştan çıkılmış olabilir; bu durumda işaretlenmez, sonra yeniden denenir.
            const page = document.querySelector('.videos');
            if (!page || !page.closest('.tab-view-videos')?.classList.contains('visible')) return;
            const feedView = page.querySelector('.videos-view[data-view="feed"]');
            if (!feedView || feedView.hidden) return;
            if (tour.start({ steps: STEPS, label: 'ÜST ÇUBUK', accent: ACCENT })) {
                shownThisSession = true;
                storageMark();
            }
        } finally {
            waiting = false;
        }
    }

    // Sekme açılış animasyonu ve ilk içerik otursun diye kısa bir gecikmeyle denenir.
    ns.tour = {
        schedule() {
            if (shownThisSession || storageRead() === '1') return;
            window.setTimeout(maybeStart, START_DELAY_MS);
        }
    };
})();

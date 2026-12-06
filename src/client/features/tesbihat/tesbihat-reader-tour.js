(function () {
    const ns = window.RoTaKipTesbihat;
    const SEEN_STORAGE_KEY = 'rotakip:tesbihat-reader-tour-seen';

    // Her adım, üst çubuktaki bir düğmeyi (ya da düğme grubunu) vurgular.
    const STEPS = Object.freeze([
        {
            selectors: ['#tesbihatLanguageToggle'],
            title: 'Arapça ya da Türkçe',
            text: 'Bu düğmeyle tesbihatı Arapça ya da Türkçe okuyabilirsin. Seçimin hatırlanır.'
        },
        {
            selectors: ['.tesbihat-reader-actions [data-font-step="-1"]', '.tesbihat-reader-actions [data-font-step="1"]'],
            title: 'Yazı boyutu',
            text: 'A− yazıyı küçültür, A+ büyütür. Gözüne en rahat gelen boyutu seç.'
        },
        {
            selectors: ['#tesbihatResetCounters'],
            title: 'Sayaçları sıfırla',
            text: 'Zikir sayaçlarının hepsini tek seferde sıfırlar. Yanlışlıkla silinmesin diye önce onay sorar.'
        }
    ]);

    let waiting = false;

    // Yalnızca tek seferlik: tur gösterildiği anda "görüldü" işaretlenir, tekrar açılmaz.
    // Çerez izni ve konum sorusu varsa onlar bitince başlar.
    ns.readerTour = {
        async maybeStart() {
            const tour = window.RoTaKipSpotlightTour;
            if (!tour || waiting || tour.isOpen() || ns.readStorage(SEEN_STORAGE_KEY) === '1') return;
            waiting = true;
            try {
                if (!(await tour.whenClear())) return;
                if (tour.isOpen() || ns.readStorage(SEEN_STORAGE_KEY) === '1') return;
                // Beklerken okuyucudan çıkılmış olabilir; bu durumda işaretlenmez, sonraki açılışta denenir.
                const readerView = document.querySelector('.tesbihat-view[data-view="reader"]');
                if (!readerView || readerView.hidden) return;
                if (tour.start({ steps: STEPS, label: 'ÜST ÇUBUK' })) ns.writeStorage(SEEN_STORAGE_KEY, '1');
            } finally {
                waiting = false;
            }
        }
    };
})();

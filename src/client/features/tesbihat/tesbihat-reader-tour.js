(function () {
    const ns = window.RoTaKipTesbihat;
    const SEEN_STORAGE_KEY = 'rotakip:tesbihat-reader-tour-seen';

    // Her adım, üst çubuktaki bir düğmeyi (ya da düğme grubunu) vurgular.
    const STEPS = Object.freeze([
        {
            selectors: ['#tesbihatLanguageSwitch'],
            title: 'Türkçe ya da Arapça',
            text: 'Buradan tesbihatı Türkçe ya da Arapça okuyabilirsin. Seçimin hatırlanır.'
        },
        {
            selectors: ['#tesbihatLengthSwitch'],
            title: 'Kısa ya da uzun',
            text: 'Tesbihatın kısa ya da uzun halini buradan seçebilirsin. Seçimin hatırlanır.'
        },
        {
            selectors: ['#tesbihatFontMenuButton'],
            title: 'Yazı boyutu',
            text: 'Aa düğmesi yazıyı küçültüp büyütmeni sağlar. Gözüne en rahat gelen boyutu seç.'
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

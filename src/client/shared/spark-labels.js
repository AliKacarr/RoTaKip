// "Son 30 gün" çubuk grafiklerinde en uzun ve en kısa çubuğun üstüne miktarını yazar (Sayfam, Ben ve Grup).
// Grafik SVG'si yatayda esnetildiğinden (preserveAspectRatio="none") yazı SVG'nin içine değil üstüne konur:
// kapsayıcı .rk-spark-plot, biçimi shared/spark-labels.css.
(function () {
    if (window.RoTaKipSparkLabels) return;

    const SHORT_UNITS = { dakika: 'dk' };
    // İki etiket bu kadar yakınsa (grafiğin yüzdesi) üst üste biner.
    const MIN_X_DISTANCE = 16;
    const MIN_Y_DISTANCE = 20;
    const EDGE = 7;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    /**
     * Etiketlenecek çubuklar. Aynı değerde birden çok çubuk varsa bugüne en yakını seçilir; en kısa çubuğun
     * etiketi en uzununkine binecekse bir önceki eşit çubuğa bakılır, hiçbiri uymazsa yazılmaz.
     * @param {{ value: number, x: number, top: number }[]} bars x: çubuğun ortası, top: tepesi (tabandan), yüzde
     */
    function pick(bars) {
        // Bugünden geriye doğru: eşitlerde ilk bulunan bugüne en yakın olandır.
        const valid = (bars || []).filter(bar => bar && Number.isFinite(bar.value) && bar.value > 0).reverse();
        if (!valid.length) return { highest: null, lowest: null };
        const values = valid.map(bar => bar.value);
        const max = Math.max(...values);
        const min = Math.min(...values);
        const highest = valid.find(bar => bar.value === max);
        const lowest = min === max ? null : valid.find(bar => bar.value === min
            && (Math.abs(bar.x - highest.x) >= MIN_X_DISTANCE || Math.abs(bar.top - highest.top) >= MIN_Y_DISTANCE));
        return { highest, lowest: lowest || null };
    }

    function labelMarkup(bar, kind, text) {
        // Birimli (geniş) etiket kenarda karttan taşmasın; kısa olan yalnız sayıdır, hep ortalanır.
        const edge = kind !== 'is-highest' ? '' : bar.x < EDGE ? ' is-start' : bar.x > 100 - EDGE ? ' is-end' : '';
        return `<span class="rk-spark-label ${kind}${edge}" style="left: ${bar.x.toFixed(2)}%; bottom: ${bar.top.toFixed(2)}%;">${text}</span>`;
    }

    // Birim yalnız en uzun çubukta yazar; en kısa çubuğun etiketi komşularına taşmasın diye yalnız sayıdır.
    function markup(bars, unit) {
        const { highest, lowest } = pick(bars);
        if (!highest) return '';
        const number = bar => bar.value.toLocaleString('tr-TR');
        const shortUnit = SHORT_UNITS[unit] || unit;
        return `<div class="rk-spark-labels" aria-hidden="true">${
            labelMarkup(highest, 'is-highest', `${number(highest)}${shortUnit ? ` ${escapeHtml(shortUnit)}` : ''}`)
        }${lowest ? labelMarkup(lowest, 'is-lowest', number(lowest)) : ''}</div>`;
    }

    window.RoTaKipSparkLabels = { pick, markup };
})();

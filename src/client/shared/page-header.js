// ==================== Sayfa üst çubuğu: düğme etiketleri ====================
// Üst çubuktaki yuvarlak düğmeler (`[data-header-hint]`, ör. Kitaplık › Tefeül) sayfada her belirişlerinde
// ikonun sağında kısa bir yazıyla hap biçiminde açılır. Düğme ekranda HINT_VISIBLE_MS kadar kaldıktan sonra yazı
// ikonun içine toplanır: sağ kenar yerinde kalır, ikon sola yaslı biçimde sağa ilerleyerek yazıyı soldan "yutar"
// ve yazı solar (ince uzun bir hamurun top hâline getirilmesi gibi). Sonunda düğme bugünkü yuvarlak ikona döner (bitişte ek bir esneme/zıplama yoktur: küçük ikonda titreme gibi görünür).
// Kullanıcı düğmeye bir kez bastıysa ne açtığını biliyordur: o düğmenin yazısı bu cihazda (localStorage) bir daha
// gösterilmez, düğme doğrudan ikon olarak çizilir. Her gün yenilenen düğmeler ayrıdır (DAILY_HINTS): Anlık Tefekkür'ün yazısı
// günün hediyesi açılınca, 5te5 Namaz'ınki bir vakit işaretlenince o gün; yalnız basılınca sayfa yeniden açılana kadar gizlenir.
// 5te5 Namaz'ın ikonu yoktur: kesik çizgili hap (`[data-header-dashes]`) küçülerek beş parçalı halkaya döner, sayı sonda belirir. Parçalar sayfaya eklenirken MutationObserver mikro
// görevde yakalandığından etiket, ilk çizimden önce yerleşir; düğme gizli sekmedeyken süre işlemez.
(function () {
    const STORAGE_KEY = 'rotakip:page-header-hints-used';
    const HINT_VISIBLE_MS = 3000;
    const COLLAPSE_MS = 720;
    const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';

    // Yazısı kalıcı olarak değil, günün işi bitince o gün gizlenen düğmeler.
    const DAILY_HINTS = Object.freeze({
        'tefekkur-anlik': isTodaysGiftOpened,
        'tesbihat-namaz': isPrayerMarkedToday
    });

    const used = readUsed();
    const timers = new WeakMap();
    let visibilityObserver = null;

    function readJson(key) {
        try {
            return JSON.parse(window.localStorage.getItem(key));
        } catch (_error) {
            return null;
        }
    }

    function readUsed() {
        const parsed = readJson(STORAGE_KEY);
        return new Set(Array.isArray(parsed) ? parsed.filter(id => !DAILY_HINTS[id]) : []);
    }

    // Kayıtları features/tefekkur/tefekkur-anlik.js yazar; o paket bu düğmeden sonra yüklendiği için buradan okunur.
    function isTodaysGiftOpened() {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
        const record = readJson('rotakip:tefekkur-anlik');
        if (record?.gun !== today) return false;
        const gift = readJson('rotakip:tefekkur-hediyeler')?.[record.key];
        return Boolean(gift?.acildi && gift.acildi >= gift.gun);
    }

    // Kaydı shared/prayer-log.js yazar. Gün orada imsakta değişir; gece yarısıyla imsak arasını tesbihat-namaz.js düzeltir.
    function isPrayerMarkedToday() {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
        return Object.keys(readJson('rotakip:namaz')?.days?.[today] || {}).length > 0;
    }

    function markUsed(id) {
        if (!id || used.has(id)) return;
        used.add(id);
        if (DAILY_HINTS[id]) return;
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...used]));
        } catch (_error) {
            // Depolama kapalıysa yazı yalnız bu sayfa yüklemesinde gizlenmiş olur.
        }
    }

    // Basılan düğme (yazısı açık olsun olmasın) kullanılmış sayılır; yazısı açıksa beklemeden toplanır.
    document.addEventListener('click', event => {
        const button = event.target.closest?.('[data-header-hint]');
        if (!button) return;
        markUsed(button.dataset.headerHint);
        if (button.classList.contains('is-labeled') && !button.classList.contains('is-collapsing')) collapse(button);
    }, true);

    function reducedMotion() {
        return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    }

    function finish(button) {
        button.classList.remove('is-labeled', 'is-collapsing');
        button.style.removeProperty('width');
        button.getAnimations?.({ subtree: true }).forEach(animation => animation.cancel());
    }

    function collapse(button) {
        forget(button);
        visibilityObserver?.unobserve(button);
        const label = button.querySelector('.app-page-header-action-label');
        const from = button.getBoundingClientRect().width;
        // Hedef boyut CSS'teki düğme boyutudur (yuvarlak: genişlik = yükseklik); sabit yazılırsa bitişte atlama olur.
        const size = button.getBoundingClientRect().height;
        if (!label || reducedMotion() || typeof button.animate !== 'function' || from <= size) {
            finish(button);
            return;
        }
        const dashes = button.querySelector('[data-header-dashes]');
        // Yazı sağ kenara sabitlenir (CSS: .is-collapsing); düğme daraldıkça sol kenarı ve ikon yazının üstünden geçer.
        if (!dashes) label.style.width = `${label.getBoundingClientRect().width}px`;
        button.classList.add('is-collapsing');
        const shrink = button.animate(
            [{ width: `${from}px` }, { width: `${size}px` }],
            { duration: COLLAPSE_MS, easing: EASE, fill: 'forwards' }
        );
        const effects = dashes ? shrinkToRing(button, label, dashes) : [label.animate(
            [{ opacity: 1 }, { opacity: 0.85, offset: 0.35 }, { opacity: 0 }],
            { duration: COLLAPSE_MS * 0.9, easing: 'ease-in', fill: 'forwards' }
        )];
        const done = () => {
            label.style.removeProperty('width');
            finish(button);
        };
        Promise.all([shrink, ...effects].map(animation => animation.finished)).then(done, done);
    }

    // Yazı hapla birlikte küçülüp solar, çizgilerin aralığı halkanınkine iner (başlangıç değerleri: tesbihat-namaz.css);
    // düğme yuvarlağa yaklaşınca sayı yerinde, yalnız solarak belirir (büyüme titreme gibi görünür).
    function shrinkToRing(button, label, dashes) {
        const timing = { duration: COLLAPSE_MS, easing: EASE, fill: 'forwards' };
        return [
            label.animate([
                { transform: 'scale(1)', opacity: 1 },
                { opacity: 0, offset: 0.75 },
                { transform: 'scale(0.25)', opacity: 0 }
            ], timing),
            dashes.animate([{}, { strokeDasharray: '0.75, 0.25', strokeDashoffset: '-0.125' }], timing),
            button.querySelector('i').animate(
                [{ opacity: 0 }, { opacity: 1 }],
                { duration: COLLAPSE_MS * 0.44, delay: COLLAPSE_MS * 0.56, easing: 'ease-out', fill: 'forwards' }
            )
        ];
    }

    // Geri sayım yalnızca düğme kullanıcıya gerçekten göründüğünde işler. IntersectionObserver üstünü örten
    // katmanları hesaba katmadığından şunlar sayılır: Ro Ta Kip yükleyicisi (kabuk `initial-tab-loading` sınıfı
    // ekler) ve `data-blocks-page-hints` işaretli, açık (`hidden` olmayan) tam ekran paneller (ör. Gruplar'ın
    // "hoş geldiniz" rehberi). Bunlar açıkken süre durur (işleyen sayım sıfırlanır), kalkınca 3 saniye baştan sayılır.
    const counting = new Set();
    const waiting = new Set();
    let blockerObserver = null;

    function blocked() {
        return document.body.classList.contains('initial-tab-loading')
            || Boolean(document.querySelector('[data-blocks-page-hints]:not([hidden])'));
    }

    function stopObservingIfIdle() {
        if (counting.size || waiting.size || !blockerObserver) return;
        blockerObserver.disconnect();
        blockerObserver = null;
    }

    function forget(button) {
        window.clearTimeout(timers.get(button));
        timers.delete(button);
        counting.delete(button);
        waiting.delete(button);
        stopObservingIfIdle();
    }

    function observeBlockers() {
        if (blockerObserver) return;
        blockerObserver = new MutationObserver(syncBlockers);
        blockerObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'hidden'], subtree: true });
    }

    function countable(button) {
        return button.isConnected && button.classList.contains('is-labeled') && !button.classList.contains('is-collapsing');
    }

    function armCountdown(button) {
        waiting.delete(button);
        counting.add(button);
        observeBlockers();
        timers.set(button, window.setTimeout(() => {
            timers.delete(button);
            counting.delete(button);
            stopObservingIfIdle();
            if (button.isConnected && button.classList.contains('is-labeled')) collapse(button);
        }, HINT_VISIBLE_MS));
    }

    function syncBlockers() {
        if (blocked()) {
            [...counting].forEach(button => {
                window.clearTimeout(timers.get(button));
                timers.delete(button);
                counting.delete(button);
                waiting.add(button);
            });
            return;
        }
        [...waiting].forEach(button => {
            if (countable(button)) armCountdown(button);
            else forget(button);
        });
    }

    function onVisibility(entries) {
        entries.forEach(entry => {
            const button = entry.target;
            forget(button);
            if (!entry.isIntersecting || !button.classList.contains('is-labeled')) return;
            if (blocked()) {
                waiting.add(button);
                observeBlockers();
            } else {
                armCountdown(button);
            }
        });
    }

    function prepare(button) {
        if (button.dataset.headerHintState) return;
        const id = button.dataset.headerHint;
        if (!id || used.has(id) || DAILY_HINTS[id]?.() || !('IntersectionObserver' in window)) {
            button.dataset.headerHintState = 'done';
            return;
        }
        button.dataset.headerHintState = 'pending';
        button.classList.add('is-labeled');
        visibilityObserver ||= new IntersectionObserver(onVisibility);
        visibilityObserver.observe(button);
    }

    function scan(root) {
        if (root.nodeType !== Node.ELEMENT_NODE) return;
        if (root.matches('[data-header-hint]')) prepare(root);
        root.querySelectorAll('[data-header-hint]').forEach(prepare);
    }

    function start() {
        scan(document.body);
        new MutationObserver(records => {
            records.forEach(record => record.addedNodes.forEach(scan));
        }).observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
})();

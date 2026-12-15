// ==================== Sayfa üst çubuğu: düğme etiketleri ====================
// Üst çubuktaki yuvarlak düğmeler (`[data-header-hint]`, ör. Tesbihat › Bildirimler) sayfada her belirişlerinde
// ikonun sağında kısa bir yazıyla hap biçiminde açılır. Düğme ekranda HINT_VISIBLE_MS kadar kaldıktan sonra yazı
// ikonun içine toplanır: sağ kenar yerinde kalır, ikon sola yaslı biçimde sağa ilerleyerek yazıyı soldan "yutar"
// ve yazı solar (ince uzun bir hamurun top hâline getirilmesi gibi). Sonunda düğme bugünkü yuvarlak ikona döner (bitişte ek bir esneme/zıplama yoktur: küçük ikonda titreme gibi görünür).
// Kullanıcı düğmeye bir kez bastıysa ne açtığını biliyordur: o düğmenin yazısı bu cihazda (localStorage) bir daha
// gösterilmez, düğme doğrudan ikon olarak çizilir. Parçalar sayfaya eklenirken MutationObserver mikro
// görevde yakalandığından etiket, ilk çizimden önce yerleşir; düğme gizli sekmedeyken süre işlemez.
(function () {
    const STORAGE_KEY = 'rotakip:page-header-hints-used';
    const HINT_VISIBLE_MS = 3000;
    const COLLAPSE_MS = 720;
    const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';

    const used = readUsed();
    const timers = new WeakMap();
    let visibilityObserver = null;

    function readUsed() {
        try {
            const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
            return new Set(Array.isArray(parsed) ? parsed : []);
        } catch (_error) {
            return new Set();
        }
    }

    function markUsed(id) {
        if (!id || used.has(id)) return;
        used.add(id);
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

    // `data-header-hint-skip="push-enabled"`: kullanıcı bildirimleri zaten açtıysa düğmenin yazıya ihtiyacı yoktur.
    // Durum tesbihat-home.js `readPushState` ile aynı sırayla okunur: OneSignal/yerel bildirim durumu (`rotakipPushEnabled`),
    // tarayıcı izni verilmemişse kapalı, son bilinen durum (`rotakip:push-enabled`). Bilinmiyorsa yazı gösterilir.
    function pushEnabled() {
        if (typeof window.rotakipPushEnabled === 'boolean') return window.rotakipPushEnabled;
        if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') return false;
        try {
            return window.localStorage.getItem('rotakip:push-enabled') === '1';
        } catch (_error) {
            return false;
        }
    }

    const SKIP_CHECKS = { 'push-enabled': pushEnabled };

    function shouldSkip(button) {
        return Boolean(SKIP_CHECKS[button.dataset.headerHintSkip]?.());
    }

    // Yazı çizildikten sonra koşul gerçekleşirse (ör. OneSignal geç yüklenip bildirimin açık olduğunu bildirir)
    // henüz toplanmamış yazı animasyonsuz kaldırılır.
    function dismissIfSkippable(button) {
        if (!button.classList.contains('is-labeled') || button.classList.contains('is-collapsing')) return;
        if (!shouldSkip(button)) return;
        forget(button);
        visibilityObserver?.unobserve(button);
        button.dataset.headerHintState = 'done';
        finish(button);
    }

    window.addEventListener('rotakip:push-state', event => {
        if (event.detail?.enabled !== true) return;
        document.querySelectorAll('[data-header-hint-skip="push-enabled"]').forEach(dismissIfSkippable);
    });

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
        // Yazı sağ kenara sabitlenir (CSS: .is-collapsing); düğme daraldıkça sol kenarı ve ikon yazının üstünden geçer.
        label.style.width = `${label.getBoundingClientRect().width}px`;
        button.classList.add('is-collapsing');
        const shrink = button.animate(
            [{ width: `${from}px` }, { width: `${size}px` }],
            { duration: COLLAPSE_MS, easing: EASE, fill: 'forwards' }
        );
        label.animate(
            [{ opacity: 1 }, { opacity: 0.85, offset: 0.35 }, { opacity: 0 }],
            { duration: COLLAPSE_MS * 0.9, easing: 'ease-in', fill: 'forwards' }
        );
        shrink.finished.then(() => {
            label.style.removeProperty('width');
            finish(button);
        }, () => {
            label.style.removeProperty('width');
            finish(button);
        });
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
        if (!id || used.has(id) || !('IntersectionObserver' in window) || shouldSkip(button)) {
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

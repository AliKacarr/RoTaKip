// Dikey kaydırma ve metin seçimi tarayıcıda kalır. Okuyucu yalnız yatay hareketi ve kenar dokunuşlarını alır.
(function () {
    'use strict';

    const LEFT_EDGE = 24;
    const SWIPE_DISTANCE = 52;
    const TAP_DISTANCE = 10;
    const TAP_DURATION = 450;
    const CONTROLS = '.library-reader-bar, .book-controls, .book-drawer, .book-glossary, .book-selection, [data-book-mark], [data-book-flag], button, a, input, textarea, select';

    // Kendi dokunuş işlevi olan metin: lügat kelimesi, Arapça ibare ve tefsir açan ayet. Kenar şeridine denk gelseler de
    // dokunuş onlarındır; sayfa çevirmek için kaydırma ya da metnin dışındaki boşluğa dokunma kullanılır.
    function opensOnTap(target) {
        return Boolean(target.closest('.book-word') || target.closest('.book-passage') || target.closest('[data-ayah][role="button"]'));
    }

    function edgeDirection(x) {
        const width = document.documentElement.clientWidth;
        const edge = Math.min(144, width * 0.22);
        if (x <= edge) return -1;
        if (x >= width - edge) return 1;
        return 0;
    }

    function bind(host, { enabled, turn, openDrawer }) {
        let press = null;
        let ignoreClick = false;

        function start(event) {
            press = null;
            ignoreClick = !event.isPrimary;
            if (!ignoreClick && event.button === 0 && enabled() && !event.target.closest(CONTROLS)) {
                press = {
                    id: event.pointerId, x: event.clientX, y: event.clientY,
                    time: event.timeStamp, moved: false, vertical: false
                };
            }
        }

        function move(event) {
            if (press?.id !== event.pointerId) return;
            const horizontal = Math.abs(event.clientX - press.x);
            const vertical = Math.abs(event.clientY - press.y);
            if (Math.max(horizontal, vertical) < TAP_DISTANCE) return;
            if (!press.moved) press.vertical = vertical > horizontal;
            press.moved = true;
        }

        function end(event) {
            if (press?.id !== event.pointerId) return;
            const dx = event.clientX - press.x;
            const dy = event.clientY - press.y;
            const vertical = press.vertical;
            const fromLeft = press.x <= LEFT_EDGE;
            ignoreClick = press.moved || Math.hypot(dx, dy) >= TAP_DISTANCE
                || event.timeStamp - press.time > TAP_DURATION;
            press = null;
            if (event.pointerType === 'mouse' || !enabled()) return;
            if (!ignoreClick) {
                if (opensOnTap(event.target)) return;
                // WebView ve mobil tarayıcılar, kaydırmadan hemen sonra click üretmeyebilir.
                const direction = edgeDirection(event.clientX);
                if (direction) {
                    ignoreClick = true;
                    turn(direction);
                }
                return;
            }
            if (vertical || Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
            if (fromLeft && dx > 0) openDrawer();
            else turn(-Math.sign(dx));
        }

        function click(event) {
            // Klavye ile çalıştırılan düğmelerin ve dokunmadan sonra üretilen click olayının ayrımı.
            if (!event.detail) return;
            if (ignoreClick) {
                ignoreClick = false;
                event.stopImmediatePropagation();
                event.preventDefault();
                return;
            }
            if (!enabled() || event.target.closest(CONTROLS) || opensOnTap(event.target)) return;
            const direction = edgeDirection(event.clientX);
            if (!direction) return;
            event.stopImmediatePropagation();
            event.preventDefault();
            turn(direction);
        }

        function cancel() {
            press = null;
        }

        host.addEventListener('pointerdown', start, { capture: true, passive: true });
        host.addEventListener('pointermove', move, { capture: true, passive: true });
        host.addEventListener('pointerup', end, { capture: true, passive: true });
        host.addEventListener('pointercancel', cancel, { capture: true, passive: true });
        host.addEventListener('click', click, true);
        return cancel;
    }

    window.RoTaKipBookGestures = { bind };
})();

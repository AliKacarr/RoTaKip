// İki parmakla ekranda görünen bölüm, ekran görüntüsü gibi kesilip ortasına göre büyür/küçülür; parmaklar
// kalkınca oran yazı boyutuna çevrilir ve metin yeniden dizilir. Tarayıcının kendi yakınlaştırması okuyucuda kapalıdır (books.css `touch-action: pan-y`).
(function () {
    'use strict';

    // Bu orandan küçük değişiklik yazı boyutunu değiştirmez; metin eski haline döner.
    const MIN_CHANGE = 0.03;
    // Parmak açıklığı yumuşatılır (4 kat açmak 2 kat büyütür) ve tek hareket boyutu en çok 2 katına çıkarır
    // ya da yarıya indirir: ince ayar yapılabilir, uç değerlere birkaç hareketle varılır.
    const SENSITIVITY = 0.5;
    const MAX_STEP = 2;
    const BLOCKS = '[data-block], p, h1, h2, h3, h4, li, blockquote, [data-page]';
    const CONTROLS = '.library-reader-bar, .book-controls, .book-drawer, .book-glossary, .book-selection';

    const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    // Ekranın ortasındaki paragraf ve o noktanın paragraf içindeki yüksekliği: yeni boyutta aynı satır
    // yine ekranın ortasına getirilir.
    function anchorAt(body, point) {
        const node = document.elementFromPoint(point.x, point.y)?.closest(BLOCKS);
        if (!node || !body.contains(node)) return null;
        const rect = node.getBoundingClientRect();
        return { node, ratio: rect.height ? (point.y - rect.top) / rect.height : 0 };
    }

    function bind(host, body, { enabled, limits, resize, reflowed }) {
        let pinch = null;

        function begin(event) {
            if (event.touches.length !== 2) {
                if (pinch) finish(false);
                return;
            }
            const [a, b] = event.touches;
            if (!enabled() || a.target.closest?.(CONTROLS) || b.target.closest?.(CONTROLS)) return;
            const start = distance(a, b);
            if (start < 24) return;
            const rect = body.getBoundingClientRect();
            const bar = host.querySelector('.library-reader-bar')?.getBoundingClientRect();
            const top = Math.max(0, bar?.bottom || 0);
            const bottom = window.innerHeight;
            const center = { x: window.innerWidth / 2, y: (top + bottom) / 2 };
            const [min, max] = limits();
            pinch = {
                start, center, scale: 1, min: Math.max(min, 1 / MAX_STEP), max: Math.min(max, MAX_STEP),
                anchor: anchorAt(body, center)
            };
            // Yalnız görünen bölüm kalır; küçülünce üstte ve altta da boşluk oluşur, metin parmaklarla kaymaz.
            body.style.clipPath = `inset(${Math.max(0, top - rect.top)}px 0 ${Math.max(0, rect.bottom - bottom)}px 0)`;
            body.style.transformOrigin = `${center.x - rect.left}px ${center.y - rect.top}px`;
            host.classList.add('is-pinching');
        }

        function move(event) {
            if (!pinch || event.touches.length !== 2) return;
            if (event.cancelable) event.preventDefault();
            const [a, b] = event.touches;
            const scale = (distance(a, b) / pinch.start) ** SENSITIVITY;
            pinch.scale = Math.min(pinch.max, Math.max(pinch.min, scale));
            body.style.transform = `scale(${pinch.scale})`;
        }

        function end(event) {
            if (pinch && event.touches.length < 2) finish(true);
        }

        function finish(apply) {
            const { scale, anchor, center } = pinch;
            pinch = null;
            body.style.transform = '';
            body.style.transformOrigin = '';
            body.style.clipPath = '';
            host.classList.remove('is-pinching');
            if (!apply || Math.abs(scale - 1) < MIN_CHANGE || !resize(scale)) return;
            const anchored = Boolean(anchor?.node.isConnected);
            if (anchored) {
                const rect = anchor.node.getBoundingClientRect();
                window.scrollBy(0, rect.top + anchor.ratio * rect.height - center.y);
            }
            reflowed(anchored);
        }

        function cancel() {
            if (pinch) finish(false);
        }

        host.addEventListener('touchstart', begin, { passive: true });
        host.addEventListener('touchmove', move, { passive: false });
        host.addEventListener('touchend', end, { passive: true });
        host.addEventListener('touchcancel', cancel, { passive: true });
    }

    window.RoTaKipBookPinch = { bind };
})();

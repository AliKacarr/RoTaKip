// Mini oynatıcıların (Tefekkür İlahi/Kur'an sahnesi, Videolar önizleme paneli) ekran kenarına yaslanması.
// Oynatıcı kenara doğru yeterince sürüklenip bırakılırsa yarım görünmek yerine tamamen ekran dışına
// kayar ve kenarda küçük bir sekme (chevron) kalır; sekmeye dokununca oynatıcı geri açılır. Ses/video
// durmaz. Oynatıcıya özel konum mantığı kendi dosyalarındadır; burada yalnız ortak ölçüler ve sekme var.
(function () {
    'use strict';

    const TAB_WIDTH = 30;
    // Sekmenin oynatıcının arkasına sokulan kısmı (birleşik görünsün diye).
    const TAB_OVERLAP = 6;
    // Oynatıcının yarısından fazlası ekran dışına çıkmışsa yeterince çekilmiş sayılır: sekme çıkmaya başlar ve
    // bırakılırsa oynatıcı geri dönmez, kenara yaslanır. Sekme, oynatıcı kenara doğru çekildikçe çekilen
    // her 1 px için TAB_GROWTH px büyür (TAB_WIDTH'e ulaşana kadar), yani oynatıcı en kenara varmadan tam açılır.
    // En fazla MIN_VISIBLE kadarı ekranda bırakılarak sürüklenebilir.
    const SNAP_VISIBLE_RATIO = 0.5;
    const TAB_GROWTH = 3;
    const MIN_VISIBLE = 20;
    // Gölge kenarda görünmesin diye ekran dışı konum biraz daha uzağa alınır.
    const HIDE_EXTRA = 56;
    const SETTLE_MS = 260;

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), Math.max(min, max));
    }

    // Sürükleme sırasındaki yerleşim. `rawLeft` parmağın gittiği (sınırlanmamış) sol koordinattır:
    //  - oynatıcı parmağı izler ve kenardan taşabilir (en az MIN_VISIBLE kadarı ekranda kalır);
    //  - ekranda kalan kısım genişliğinin yarısına (SNAP_VISIBLE_RATIO) inince oynatıcının kenardan uzak (iç)
    //    yanına, ona bitişik ve aynı yükseklikte beyaz sekme eklenir; her 1 px çekişte TAB_GROWTH px büyür
    //    (`progress` 0..1) ve oynatıcıyla birlikte hareket eder.
    // Dönüş: { side: 'left' | 'right' | null, progress, left } (`side`: sekmenin kenarı, null ise sekme yok;
    // `left`: oynatıcının uygulanacak sol koordinatı). `side` doluysa bırakınca oynatıcı kenara yaslanır.
    function dragPlacement(rawLeft, width) {
        const viewport = window.innerWidth;
        const left = clamp(rawLeft, -(width - MIN_VISIBLE), viewport - MIN_VISIBLE);
        const progressFor = visible => clamp(((width * SNAP_VISIBLE_RATIO - visible) * TAB_GROWTH) / TAB_WIDTH, 0, 1);
        const leftProgress = progressFor(left + width);
        const rightProgress = progressFor(viewport - left);
        if (leftProgress > 0) return { side: 'left', progress: leftProgress, left };
        if (rightProgress > 0) return { side: 'right', progress: rightProgress, left };
        return { side: null, progress: 0, left };
    }

    // Yaslanmış oynatıcının sol koordinatı (tamamen ekran dışı).
    function hiddenLeft(edge, width) {
        return edge === 'left' ? -(width + HIDE_EXTRA) : window.innerWidth + HIDE_EXTRA;
    }

    // Sekmeye dokununca açılan oynatıcının sol koordinatı.
    function openLeft(edge, width, margin) {
        return edge === 'left' ? margin : window.innerWidth - width - margin;
    }

    // Kenar sekmesini oluşturur; `onOpen` sekmeye dokunulunca çağrılır.
    function createTab({ label, onOpen }) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'mini-edge-tab';
        tab.hidden = true;
        tab.setAttribute('aria-label', label);
        tab.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
        tab.addEventListener('click', () => onOpen?.());
        document.body.appendChild(tab);
        return {
            element: tab,
            // Sekme oynatıcıyla aynı yükseklikte ve aynı hizada, oynatıcının kenardan uzak (iç) yanında durur
            // (hafifçe arkasına girer); oynatıcı ekran dışına çıkınca ekran kenarına oturur. Sağ kenarda sekme
            // oynatıcının solunda, sol kenarda sağındadır. Görünen genişlik `progress` (0..1) ile TAB_WIDTH'e doğru artar, kenarda tam TAB_WIDTH'tir
            // (oynatıcının altına giren kısım ek genişlik olarak eklenir). `radius`: oynatıcının köşe yuvarlaklığı.
            show(edge, stageLeft, stageTop, stageWidth, stageHeight, radius = 14, progress = 1) {
                const right = edge === 'right';
                const viewport = window.innerWidth;
                const glued = right ? stageLeft < viewport : stageLeft + stageWidth > 0;
                const tuck = glued ? TAB_OVERLAP : 0;
                const visible = TAB_WIDTH * progress;
                let left;
                if (right) left = Math.min(viewport - visible, stageLeft - visible);
                else left = Math.max(0, stageLeft + stageWidth - tuck);
                tab.dataset.edge = edge;
                tab.querySelector('i').className = `fa-solid ${right ? 'fa-chevron-left' : 'fa-chevron-right'}`;
                tab.style.left = `${Math.round(left)}px`;
                tab.style.top = `${Math.round(stageTop)}px`;
                tab.style.width = `${visible + tuck}px`;
                tab.style.height = `${Math.round(stageHeight)}px`;
                // Simge, görünen 30 px'lik kısmın ortasında kalsın.
                tab.querySelector('i').style.opacity = String(progress);
                tab.style.paddingLeft = !right && tuck ? `${tuck}px` : '';
                tab.style.paddingRight = right && tuck ? `${tuck}px` : '';
                tab.style.borderRadius = right ? `${radius}px 0 0 ${radius}px` : `0 ${radius}px ${radius}px 0`;
                tab.hidden = false;
            },
            hide() {
                tab.hidden = true;
            },
            remove() {
                tab.remove();
            }
        };
    }

    // Bırakma/açma geçişi için kısa süreli sınıf (konum animasyonu).
    function settle(element) {
        element.classList.add('is-settling');
        window.clearTimeout(element.miniSettleTimer);
        element.miniSettleTimer = window.setTimeout(() => element.classList.remove('is-settling'), SETTLE_MS);
    }

    window.RoTaKipMiniEdge = { clamp, dragPlacement, hiddenLeft, openLeft, createTab, settle };
})();

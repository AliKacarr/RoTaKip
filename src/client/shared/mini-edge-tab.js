// Mini oynatıcıların (Tefekkür İlahi/Kur'an sahnesi, Videolar önizleme paneli) ekran kenarına yaslanması.
// Oynatıcı kenara doğru yeterince sürüklenip bırakılırsa yarım görünmek yerine tamamen ekran dışına
// kayar ve kenarda küçük bir sekme (chevron) kalır (kenara doğru fırlatılırsa da öyle); sekmeye dokununca oynatıcı geri açılır. Ses/video
// durmaz. Oynatıcıya özel konum mantığı kendi dosyalarındadır; burada yalnız ortak ölçüler, açılış köşesi ve sekme var.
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
    const PULL_THRESHOLD = 6;
    // Fırlatma: bırakmadan önceki son FLING_WINDOW_MS içindeki yatay hız FLING_MIN_VELOCITY'yi (px/ms) aşıyor
    // ve hareket ağırlıkla yataysa oynatıcı (taşma şartı olmadan) o yöndeki kenara yaslanır. Telefon
    // genişliğinde (FLING_MEDIA) her yerden geçerlidir; geniş ekranda fare hareketleri kolayca bu hıza
    // ulaştığından yalnız oynatıcı fırlatıldığı kenara yakınsa (aradaki boşluk en fazla oynatıcı genişliği
    // × FLING_NEAR_EDGE_RATIO) geçerlidir, ortalardayken fırlatma yok sayılır.
    const FLING_WINDOW_MS = 100;
    const FLING_MIN_VELOCITY = 0.5;
    const FLING_MEDIA = '(max-width: 768px)';
    const FLING_NEAR_EDGE_RATIO = 1;

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), Math.max(min, max));
    }

    // Oynatıcının kullanabileceği yatay alan: sağda sayfa kaydırma çubuğu hariç (`position: fixed` öğeler
    // çubuğun soluna göre konumlanır; `innerWidth` çubuğu da sayıp sekmeyi çubuğun altına iterdi), solda
    // masaüstündeki sol menü çubuğunun sağ kenarı (telefonda alt menü olduğundan 0).
    function bounds() {
        const right = document.documentElement.clientWidth;
        let left = 0;
        const nav = document.getElementById('appNavigation');
        if (nav) {
            const rect = nav.getBoundingClientRect();
            if (rect.width > 0 && rect.left <= 1 && rect.right < right / 2 && rect.height >= window.innerHeight * 0.6) left = rect.right;
        }
        return { left, right };
    }

    // Sürükleme sırasındaki yerleşim. `rawLeft` parmağın gittiği (sınırlanmamış) sol koordinattır:
    //  - oynatıcı parmağı izler ve kenardan taşabilir (en az MIN_VISIBLE kadarı ekranda kalır);
    //  - ekranda kalan kısım genişliğinin yarısına (SNAP_VISIBLE_RATIO) inince oynatıcının kenardan uzak (iç)
    //    yanına, ona bitişik ve aynı yükseklikte beyaz sekme eklenir; her 1 px çekişte TAB_GROWTH px büyür
    //    (`progress` 0..1) ve oynatıcıyla birlikte hareket eder.
    // Dönüş: { side: 'left' | 'right' | null, progress, left } (`side`: sekmenin kenarı, null ise sekme yok;
    // `left`: oynatıcının uygulanacak sol koordinatı). `side` doluysa bırakınca oynatıcı kenara yaslanır.
    // `minVisible`: ekranda en az kalacak genişlik (kenardan içeri çekerken 0).
    function dragPlacement(rawLeft, width, minVisible = MIN_VISIBLE) {
        const area = bounds();
        const left = clamp(rawLeft, area.left - (width - minVisible), area.right - minVisible);
        const progressFor = visible => clamp(((width * SNAP_VISIBLE_RATIO - visible) * TAB_GROWTH) / TAB_WIDTH, 0, 1);
        const leftProgress = progressFor(left + width - area.left);
        const rightProgress = progressFor(area.right - left);
        if (leftProgress > 0) return { side: 'left', progress: leftProgress, left };
        if (rightProgress > 0) return { side: 'right', progress: rightProgress, left };
        return { side: null, progress: 0, left };
    }

    // Yaslanmış oynatıcının sol koordinatı (tamamen ekran dışı).
    function hiddenLeft(edge, width) {
        const area = bounds();
        return edge === 'left' ? area.left - (width + HIDE_EXTRA) : area.right + HIDE_EXTRA;
    }

    // Mini oynatıcıların ortak köşesi (sağ alt nokta); yeri mini-edge-tab.css'teki `--mini-*` değerleri belirler.
    let cornerMark = null;

    function corner() {
        if (!cornerMark) {
            cornerMark = document.createElement('div');
            cornerMark.className = 'mini-corner';
            cornerMark.setAttribute('aria-hidden', 'true');
            document.body.appendChild(cornerMark);
        }
        const rect = cornerMark.getBoundingClientRect();
        return { x: rect.right, y: rect.bottom, margin: parseFloat(window.getComputedStyle(cornerMark).right) || 0 };
    }

    // Verilen boydaki oynatıcının açılış konumu.
    function defaultPosition(width, height) {
        const { x, y } = corner();
        return { left: x - width, top: y - height };
    }

    // Sekmeye dokununca açılan oynatıcının sol koordinatı (kenara, köşedeki kadar uzak).
    function openLeft(edge, width) {
        const area = bounds();
        const { x, margin } = corner();
        return edge === 'left' ? area.left + margin : x - width;
    }

    // Kenar sekmesini oluşturur. `onOpen`: sekmeye dokunulunca (sürüklemeden) çağrılır. Sekme kenardan içeri
    // sürüklenirse oynatıcıyı dışarı çekmek için `onPullStart()`, `onPull(dx, dy)` (sürükleme başladığı
    // yere göre kaydı) ve `onPullEnd()` çağrılır; sürükleme sonundaki click `onOpen`'ı tetiklemez.
    function createTab({ label, onOpen, onPullStart, onPull, onPullEnd }) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'mini-edge-tab';
        tab.hidden = true;
        tab.setAttribute('aria-label', label);
        tab.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
        let drag = null;
        let pulled = false;
        let suppressClick = false;
        tab.addEventListener('pointerdown', event => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY };
            pulled = false;
            tab.setPointerCapture?.(event.pointerId);
        });
        tab.addEventListener('pointermove', event => {
            if (!drag || event.pointerId !== drag.id) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            if (!pulled && Math.hypot(dx, dy) < PULL_THRESHOLD) return;
            if (!pulled) {
                pulled = true;
                onPullStart?.();
            }
            onPull?.(dx, dy);
        });
        const finish = event => {
            if (!drag || event.pointerId !== drag.id) return;
            if (tab.hasPointerCapture?.(event.pointerId)) tab.releasePointerCapture(event.pointerId);
            drag = null;
            if (!pulled) return;
            pulled = false;
            suppressClick = true;
            onPullEnd?.();
        };
        tab.addEventListener('pointerup', finish);
        tab.addEventListener('pointercancel', finish);
        tab.addEventListener('click', () => {
            if (suppressClick) {
                suppressClick = false;
                return;
            }
            onOpen?.();
        });
        document.body.appendChild(tab);
        return {
            element: tab,
            // Sekme oynatıcıyla aynı yükseklikte ve aynı hizada, oynatıcının kenardan uzak (iç) yanında durur
            // (hafifçe arkasına girer); oynatıcı ekran dışına çıkınca ekran kenarına oturur. Sağ kenarda sekme
            // oynatıcının solunda, sol kenarda sağındadır. Görünen genişlik `progress` (0..1) ile TAB_WIDTH'e doğru artar, kenarda tam TAB_WIDTH'tir
            // (oynatıcının altına giren kısım ek genişlik olarak eklenir). `radius`: oynatıcının köşe yuvarlaklığı.
            show(edge, stageLeft, stageTop, stageWidth, stageHeight, radius = 14, progress = 1) {
                const right = edge === 'right';
                const area = bounds();
                const glued = right ? stageLeft < area.right : stageLeft + stageWidth > area.left;
                const tuck = glued ? TAB_OVERLAP : 0;
                const visible = TAB_WIDTH * progress;
                let left;
                if (right) left = Math.min(area.right - visible, stageLeft - visible);
                else left = Math.max(area.left, stageLeft + stageWidth - tuck);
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
                tab.style.opacity = '';
                tab.hidden = false;
            },
            hide() {
                // Sürükleme sürerken sekme yalnız saydamlaşır (gizlenirse işaretçi yakalaması kopabilir).
                if (pulled) {
                    tab.style.opacity = '0';
                    return;
                }
                tab.style.opacity = '';
                tab.hidden = true;
            },
            remove() {
                tab.remove();
            }
        };
    }

    // Sürükleme boyunca işaretçi konumlarını tutar; `side(event, rect)` bırakma anında (pointerup) oynatıcının
    // sağa/sola fırlatılıp fırlatılmadığını söyler: 'left' | 'right' | null. `rect`: oynatıcının o anki
    // { left, width } değeri (geniş ekrandaki kenara yakınlık şartı için).
    function createFlingTracker() {
        let samples = [];
        function add(event) {
            const time = event.timeStamp || performance.now();
            samples.push({ x: event.clientX, y: event.clientY, time });
            // Pencereden eski örnekler atılır; hızın ölçüleceği başlangıç için pencerenin hemen dışındaki tek örnek kalır.
            while (samples.length > 2 && time - samples[1].time >= FLING_WINDOW_MS) samples.shift();
        }
        return {
            reset(event) {
                samples = [];
                if (event) add(event);
            },
            add,
            side(event, rect) {
                if (event?.type !== 'pointerup') return null;
                add(event);
                const first = samples[0];
                const last = samples[samples.length - 1];
                const elapsed = last.time - first.time;
                if (samples.length < 2 || elapsed <= 0) return null;
                const vx = (last.x - first.x) / elapsed;
                const vy = (last.y - first.y) / elapsed;
                if (Math.abs(vx) < FLING_MIN_VELOCITY || Math.abs(vx) < Math.abs(vy)) return null;
                const side = vx > 0 ? 'right' : 'left';
                if (window.matchMedia(FLING_MEDIA).matches) return side;
                if (!rect) return null;
                const area = bounds();
                const gap = side === 'right' ? area.right - (rect.left + rect.width) : rect.left - area.left;
                return gap <= rect.width * FLING_NEAR_EDGE_RATIO ? side : null;
            }
        };
    }

    // Bırakma/açma geçişi için kısa süreli sınıf (konum animasyonu).
    function settle(element) {
        element.classList.add('is-settling');
        window.clearTimeout(element.miniSettleTimer);
        element.miniSettleTimer = window.setTimeout(() => element.classList.remove('is-settling'), SETTLE_MS);
    }

    window.RoTaKipMiniEdge = { bounds, clamp, defaultPosition, dragPlacement, hiddenLeft, openLeft, createTab, createFlingTracker, settle };
})();

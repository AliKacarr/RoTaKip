// Mini oynatıcının ekranda sürüklenmesi, ekran kenarına yaslanması ve diğer sekmelere taşınması. Konum yalnız
// mini oynatıcı açıkken tutulur; kapanıp yeniden kurulunca varsayılan konumda (sağ alt) başlar.
(function () {
    'use strict';

    const ns = window.RoTaKipVideos;
    const edgeApi = window.RoTaKipMiniEdge;
    const DRAG_THRESHOLD_PX = 6;
    const EDGE_MARGIN_PX = 8;

    let page = null;
    let stage = null;
    let handle = null;
    let drag = null;
    let moved = false;
    let position = null; // { left, top } px
    let edge = null; // 'left' | 'right': ekran kenarına yaslanmış (yalnız sekme görünür)
    let edgeTab = null;
    let placement = null; // sürükleme sırasındaki son yerleşim (bkz. RoTaKipMiniEdge.dragPlacement)
    const fling = edgeApi.createFlingTracker();

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), Math.max(min, max));
    }

    function clampPosition(left, top, rect) {
        const area = edgeApi.bounds();
        return {
            left: clamp(left, area.left + EDGE_MARGIN_PX, area.right - rect.width - EDGE_MARGIN_PX),
            top: clamp(top, EDGE_MARGIN_PX, window.innerHeight - rect.height - EDGE_MARGIN_PX)
        };
    }

    function applyPosition() {
        if (!stage || !position) return;
        const size = { width: stage.offsetWidth, height: stage.offsetHeight };
        let left;
        let side = null;
        let progress = 1;
        if (stage.classList.contains('is-dragging')) {
            // Sürüklerken sol koordinat ham (parmağın gittiği yer) tutulur; yerleşim ondan çıkar: oynatıcı
            // kenardan taşabilir; ekranda az kısmı kalınca yanına sekme eklenir (bırakılırsa kenara yaslanır).
            position = { left: position.left, top: clampPosition(0, position.top, size).top };
            const next = edgeApi.dragPlacement(position.left, size.width, pullOrigin ? 0 : undefined);
            placement = next;
            left = next.left;
            side = next.side;
            progress = next.progress;
        } else {
            position = clampPosition(position.left, position.top, size);
            left = edge ? edgeApi.hiddenLeft(edge, size.width) : position.left;
            side = edge;
        }
        stage.style.left = `${left}px`;
        stage.style.top = `${position.top}px`;
        stage.style.right = 'auto';
        stage.style.bottom = 'auto';
        stage.classList.add('is-moved');
        // Sekme oynatıcıyla aynı yükseklikte; kenarda ya da kenara yaklaşan oynatıcının arkasında durur.
        if (side) edgeTab.show(side, left, position.top, size.width, size.height, radiusOf(stage) || 14, progress);
        else edgeTab?.hide();
    }

    // Kenardaki sekme içeri sürüklenince oynatıcı ekran kenarından parmakla birlikte dışarı çıkar
    // (gizlemenin tersi). Bırakınca yarısından fazlası görünüyorsa açık kalır, değilse kenara geri yaslanır.
    let pullOrigin = null;

    function pullStart() {
        if (!stage || !edge || !position) return;
        pullOrigin = {
            left: edge === 'right' ? edgeApi.bounds().right : edgeApi.bounds().left - stage.offsetWidth,
            top: position.top
        };
        placement = null;
        stage.classList.add('is-dragging');
    }

    function pull(dx, dy) {
        if (!pullOrigin) return;
        position = { left: pullOrigin.left + dx, top: pullOrigin.top + dy };
        applyPosition();
    }

    function pullEnd() {
        if (!pullOrigin) return;
        pullOrigin = null;
        stage.classList.remove('is-dragging');
        edge = placement ? placement.side : null;
        placement = null;
        settleAll();
        applyPosition();
    }

    // Konum geçişi (oynatıcı + kenar sekmesi birlikte kayar).
    function settleAll() {
        edgeApi.settle(stage);
        if (edgeTab) edgeApi.settle(edgeTab.element);
    }

    // Kenardaki sekmeye dokununca oynatıcı o kenardan içeri açılır.
    function unfoldFromEdge() {
        if (!stage || !edge || !position) return;
        position = { left: edgeApi.openLeft(edge, stage.offsetWidth, EDGE_MARGIN_PX), top: position.top };
        edge = null;
        edgeApi.settle(stage);
        applyPosition();
    }

    function clearInline() {
        if (!stage) return;
        ['left', 'top', 'right', 'bottom'].forEach(property => stage.style.removeProperty(property));
        stage.classList.remove('is-moved', 'is-dragging', 'is-settling');
        edgeTab?.hide();
    }

    // Mini oynatıcı her yeniden kurulduğunda varsayılan konumda (sağ alt) başlar; kapanınca (ya da izleme
    // sayfasına büyüyünce) satır içi konum ve kenara yaslanma unutulur.
    function sync(active) {
        if (!stage) return;
        if (active) {
            applyPosition();
            return;
        }
        position = null;
        edge = null;
        placement = null;
        pullOrigin = null;
        clearInline();
    }

    // ---------- Küçülme animasyonu (FLIP) ----------
    // İzleme sayfasından akışa dönerken oynatıcı olduğu yerden mini konumuna (sağ alt) küçülerek kayar.
    // iframe taşınmaz ve yeniden yüklenmez: sahne CSS'te anında mini boyuta geçer, sonra eski konum ve
    // boyuta denk gelen ters dönüşümden (translate + scale) dönüşümsüz hale animasyonla getirilir.
    //
    // Sekme içi geri tuşu kabuktan geçer: kabuk görünümü önce `visible` sınıfı olmadan (translateY(16px),
    // is-preparing-return) hazırlar, sonra giriş animasyonuyla (0,4 sn, yine transform'lu) açar. Dönüşümlü
    // bir atanın içinde `position: fixed` ekrana değil o ataya (tüm sayfa kadar uzun görünüme) göre
    // konumlandığından sahne bu sürede ekranın çok altında ölçülür. Bu yüzden görünüm tamamen oturana
    // kadar (visible, gizli hazırlık yok, giriş animasyonu bitti) ölçüm yapılmaz; o sırada sahne eski,
    // büyük konumunda satır içi koordinatlarla tutulur.
    const SHRINK_MS = 460;
    const SHRINK_EASING = 'cubic-bezier(0.33, 0, 0.2, 1)';
    const SHRINK_VIEW_WAIT_MS = 1400;
    const HOLD_PROPERTIES = ['left', 'top', 'right', 'bottom', 'width'];

    function viewSettled() {
        // Sahne `body`'deki yuvadayken de sayfanın görünümüne bakılır.
        const view = page.closest('.tab-view');
        return !view
            || (view.classList.contains('visible')
                && !view.classList.contains('is-preparing-return')
                && view.getAnimations().length === 0);
    }

    function radiusOf(element) {
        return parseFloat(window.getComputedStyle(element).borderTopLeftRadius) || 0;
    }

    // Mini oynatıcıya geçmeden hemen önce çağrılır: sahnenin bulunduğu konum ve köşe yuvarlaklığı alınır.
    function capture() {
        if (edge || !stage || ns.prefersReducedMotion() || typeof stage.animate !== 'function') return null;
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        return { rect, radius: radiusOf(stage) };
    }

    function playShrink(first) {
        const last = stage.getBoundingClientRect();
        if (!last.width || !last.height) return;
        const scaleX = first.rect.width / last.width;
        const scaleY = first.rect.height / last.height;
        const dx = first.rect.left - last.left;
        const dy = first.rect.top - last.top;
        // Parmakla çekilerek küçüldüyse zaten mini yerindedir.
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scaleX - 1) < 0.01) return;
        // Ölçek köşe yuvarlaklığını da büyüteceğinden başlangıç değeri ölçeğe bölünür.
        const startRadius = `${first.radius / scaleX}px / ${first.radius / scaleY}px`;
        stage.getAnimations().forEach(animation => animation.cancel());
        stage.animate([
            {
                transformOrigin: 'top left',
                transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`,
                borderRadius: startRadius,
                boxShadow: '0 0 0 0 rgba(0, 0, 0, 0)'
            },
            {
                transformOrigin: 'top left',
                transform: 'none',
                borderRadius: `${radiusOf(stage)}px`,
                boxShadow: '0 14px 36px 0 rgba(0, 0, 0, 0.35)'
            }
        ], { duration: SHRINK_MS, easing: SHRINK_EASING });
    }

    // Mini sınıfı uygulandıktan (ve kayıtlı konum yerleştirildikten) sonra çağrılır.
    function shrinkFrom(first) {
        if (!first || !stage) return;
        if (viewSettled()) {
            playShrink(first);
            return;
        }
        // Görünüm henüz oturmadı: sahne eski konumunda tutulur (atanın dönüşümü koordinatlardan düşülür).
        const saved = HOLD_PROPERTIES.map(property => [property, stage.style.getPropertyValue(property)]);
        const hold = () => {
            stage.style.width = `${first.rect.width}px`;
            stage.style.right = 'auto';
            stage.style.bottom = 'auto';
            stage.style.left = `${first.rect.left}px`;
            stage.style.top = `${first.rect.top}px`;
            const placed = stage.getBoundingClientRect();
            stage.style.left = `${first.rect.left - (placed.left - first.rect.left)}px`;
            stage.style.top = `${first.rect.top - (placed.top - first.rect.top)}px`;
        };
        const release = () => saved.forEach(([property, value]) => {
            if (value) stage.style.setProperty(property, value);
            else stage.style.removeProperty(property);
        });
        const deadline = performance.now() + SHRINK_VIEW_WAIT_MS;
        const wait = () => {
            if (!stage.isConnected || !page?.classList.contains('has-mini-player')) {
                release();
                return;
            }
            if (viewSettled() || performance.now() > deadline) {
                release();
                playShrink(first);
                return;
            }
            hold();
            window.requestAnimationFrame(wait);
        };
        hold();
        window.requestAnimationFrame(wait);
    }

    function onPointerDown(event) {
        if (!page?.classList.contains('has-mini-player') || (event.button !== undefined && event.button > 0)) return;
        const rect = stage.getBoundingClientRect();
        drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, rect };
        moved = false;
        fling.reset(event);
    }

    function onPointerMove(event) {
        if (!drag || event.pointerId !== drag.id) return;
        fling.add(event);
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        // Yakalama yalnız sürükleme başlayınca yapılır; düz dokunuş düğmelere normal ulaşır.
        if (!moved) handle.setPointerCapture?.(event.pointerId);
        moved = true;
        stage.classList.add('is-dragging');
        position = { left: drag.rect.left + dx, top: drag.rect.top + dy };
        applyPosition();
    }

    function onPointerEnd(event) {
        if (!drag || event.pointerId !== drag.id) return;
        if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
        drag = null;
        const rect = stage.getBoundingClientRect();
        stage.classList.remove('is-dragging');
        if (!moved) return;
        // Oynatıcı kenara doğru fırlatıldıysa ya da yarısından fazlası ekran dışındaysa (sekme çıkmışsa)
        // bırakınca kenara yaslanır.
        edge = fling.side(event, rect) || (placement ? placement.side : null);
        placement = null;
        settleAll();
        applyPosition();
    }

    // Sürükleme sonunda tarayıcının ürettiği tıklama mini oynatıcıyı genişletmesin.
    function onClickCapture(event) {
        if (!moved) return;
        moved = false;
        event.preventDefault();
        event.stopPropagation();
    }

    function onResize() {
        if (position && page?.classList.contains('has-mini-player')) applyPosition();
    }

    // ---------- Sekmeler arası mini oynatıcı ----------
    // Kabuk başka bir sekmeye geçince Videolar görünümünü DOM'dan söker; içindeki iframe de kopardı. Bu yüzden
    // sekmeden çıkılırken sahne, görünüm sökülmeden önce `body`'deki kalıcı yuvaya taşınır (İlahi sahnesi gibi)
    // ve video diğer sekmelerde de mini oynatıcıda sürer. Yuva `.videos.has-mini-player` sınıflarını taşıdığından
    // mini oynatıcının stilleri aynen geçerlidir. `moveBefore` iframe'i yeniden yüklemeden taşır; desteklemeyen
    // tarayıcıda (ya da sökülmüş sayfaya geri dönüşte) oynatıcı kaldığı saniyeden yeniden kurulur.
    let dock = null;
    let home = null; // sahnenin sayfadaki yeri: { parent, next }

    function ensureDock() {
        if (dock) return dock;
        dock = document.createElement('div');
        dock.className = 'videos has-mini-player videos-mini-dock';
        dock.addEventListener('click', event => {
            const button = event.target.closest('[data-mini]');
            if (!button) return;
            event.preventDefault();
            ns.tab.onMiniAction(button.dataset.mini);
        });
        document.body.appendChild(dock);
        return dock;
    }

    function relocate(parent, before) {
        if (typeof parent.moveBefore === 'function' && stage.isConnected && parent.isConnected) {
            try {
                parent.moveBefore(stage, before);
                return;
            } catch (_error) {
                // Taşınamadı: aşağıdaki yeniden kurma yoluna düşülür.
            }
        }
        const playback = ns.watch.capturePlayback();
        ns.watch.disposePlayer();
        parent.insertBefore(stage, before);
        if (playback && parent.isConnected) ns.watch.restorePlayback(playback);
    }

    function isParked() {
        return Boolean(dock && stage && stage.parentNode === dock);
    }

    function park() {
        if (!stage || isParked()) return;
        home = { parent: stage.parentNode, next: stage.nextSibling };
        relocate(ensureDock(), null);
    }

    function unpark() {
        if (!stage || !home || !isParked()) return;
        const { parent, next } = home;
        home = null;
        relocate(parent, next && next.parentNode === parent ? next : parent.firstChild);
    }

    // Sahne yuvadayken sayfadaki yerini aynı boyda bir boşluk tutar (izleme sayfasının yerleşimi kaymaz).
    function holdPlace() {
        const gap = document.createElement('div');
        gap.className = 'videos-watch-stage-gap';
        if (home) home.parent.insertBefore(gap, home.next?.parentNode === home.parent ? home.next : home.parent.firstChild);
        return gap;
    }

    function init(root) {
        page = root;
        stage = root.querySelector('.videos-watch-stage');
        handle = root.querySelector('.videos-mini-controls');
        if (!stage || !handle) return;
        edgeTab = edgeApi.createTab({ label: 'Mini oynatıcıyı göster', onOpen: unfoldFromEdge, onPullStart: pullStart, onPull: pull, onPullEnd: pullEnd });
        handle.addEventListener('pointerdown', onPointerDown);
        handle.addEventListener('pointermove', onPointerMove);
        handle.addEventListener('pointerup', onPointerEnd);
        handle.addEventListener('pointercancel', onPointerEnd);
        stage.addEventListener('click', onClickCapture, true);
        window.addEventListener('resize', onResize);
    }

    ns.mini = { init, sync, capture, shrinkFrom, viewSettled, park, unpark, isParked, holdPlace };
})();

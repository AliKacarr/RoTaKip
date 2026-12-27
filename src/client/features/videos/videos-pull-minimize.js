// İzleme sayfası ↔ mini oynatıcı geçişi.
//  - Telefonda oynatıcı parmakla aşağı çekilince küçülerek sağ alttaki mini konumuna ilerler; izleme sayfası
//    solarken altından dönülecek görünüm (akış, arama, Hesabım) belirir. Bırakınca tamamlanır ya da geri döner.
//  - Mini oynatıcıya dokununca aynı hareket tersine oynar; izleme sayfası solmadan, dolu hâlde alttan yükselir.
//
// Video başka kökenden bir iframe'dir: üstündeki dokunuşlar sayfaya ulaşmaz, üstüne kapak konsa YouTube'un
// düğmeleri çalışmazdı. Bunun yerine iframe görünmez bir kaydırıcının (`.videos-watch-pull`) içinde yapışkan
// durur. iframe'in kendisi kaymadığından üstündeki dikey parmak hareketini tarayıcı bu kaydırıcıya aktarır;
// dokunuşlar oynatıcıda kalır. Kaydırıcı en alttayken (scrollTop = distance) oynatıcı büyük, en üstteyken minidir.
// Parmak kalkıp kayma durunca (`scrollend`) yolun kalanı ya da geri dönüş animasyonla tamamlanır.
(function () {
    'use strict';

    const ns = window.RoTaKipVideos;
    const PHONE_QUERY = window.matchMedia('(max-width: 768px)');
    const PULL_QUERY = window.matchMedia('(max-width: 768px) and (pointer: coarse)');
    const GROW_MS = 380;
    const SETTLE_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
    // Çekerken izleme sayfası yolun ilk beşte birinde tamamen solar, dönülecek görünüm ancak ondan sonra
    // belirir; iki sayfa hiçbir an birlikte görünmez.
    const FADE_END = 0.2;
    const PEEK_START = 0.22;
    const PEEK_END = 0.85;
    const RADIUS_END = 0.25;
    const FRAME_STOPS = [FADE_END, PEEK_START, RADIUS_END, PEEK_END];
    // Yolun bu kadarı aşıldıysa bırakınca küçülme tamamlanır. Hızlı itişte kayma zaten kendiliğinden ilerler.
    const COMMIT_PROGRESS = 0.25;
    // Bırakmadan hemen önceki hız (px/ms) bunu aşıyorsa yola değil hareketin yönüne bakılır.
    const FLICK_SPEED = 0.5;
    const FLICK_WINDOW_MS = 250;
    const SETTLE_MIN_MS = 160;
    const SETTLE_MAX_MS = 340;
    // `scrollend` olmayan tarayıcıda (eski Safari) kayma bu kadar durunca bırakılmış sayılır.
    const SCROLL_REST_MS = 160;
    const LEAVE_TIMEOUT_MS = 1500;
    const OUTSIDE_TIMEOUT_MS = 4000;
    const LANDING_TIMEOUT_MS = 2500;

    let page = null;
    let stage = null;
    let scroller = null;
    // 'idle' | 'pulling' (parmakla) | 'settling' (bırakıldı, uca gidiyor) | 'leaving' (mini konumda, gezinme bekleniyor) | 'growing' (izleme sayfasında
    // büyüyor) | 'outside' (başka sekmedeyken `body`'deki yuvada büyüyor)
    let state = 'idle';
    let distance = 0;
    let motion = null;
    let peeked = null;
    let animations = [];
    let timer = 0;
    let restTimer = 0;
    let gap = null;
    let samples = [];
    let lastPlace = null;
    let cover = null;

    // ---------- Ölçüler ----------

    // Mini oynatıcının varsayılan yeri CSS'tedir; görünmez bir örnekle ölçülür.
    function measureMini() {
        const probe = document.createElement('div');
        probe.className = 'videos has-mini-player videos-mini-dock';
        probe.innerHTML = '<div class="videos-watch-stage" style="visibility:hidden"></div>';
        document.body.appendChild(probe);
        const rect = probe.firstElementChild.getBoundingClientRect();
        probe.remove();
        return rect;
    }

    function createMotion(full, mini) {
        return {
            full,
            scale: mini.width / full.width,
            dx: mini.left - full.left,
            dy: mini.top - full.top,
            // Yazılar oynatıcının alt kenarıyla birlikte iner.
            shift: mini.bottom - full.bottom
        };
    }

    // Kaydırıcı oynatıcıyla birlikte küçüldüğünden tarayıcı parmağın yolunu ölçeğe böler. Bu iki hesap bunu
    // geri alır: oynatıcının ortası baştan sona parmakla aynı hızda iner.
    function pullDistance(full, mini) {
        const scale = mini.width / full.width;
        const travel = (mini.top + mini.height / 2) - (full.top + full.height / 2);
        return Math.round(travel * Math.log(1 / scale) / (1 - scale));
    }

    function progressAt(scrollTop) {
        const ratio = Math.min(1, Math.max(0, 1 - scrollTop / distance));
        return (1 - motion.scale ** ratio) / (1 - motion.scale);
    }

    // ---------- Çizim ----------

    // `progress`: 0 izleme sayfası, 1 mini oynatıcı.
    function stageFrame(progress) {
        const scale = 1 - (1 - motion.scale) * progress;
        const radius = 12 * Math.min(1, progress / RADIUS_END) / scale;
        return {
            transform: `translate(${motion.dx * progress}px, ${motion.dy * progress}px) scale(${scale})`,
            borderRadius: `${radius}px`,
            boxShadow: `0 14px 36px rgba(0, 0, 0, ${0.35 * progress})`
        };
    }

    function sheetFrame(progress) {
        return {
            transform: `translateY(${motion.shift * progress}px)`,
            opacity: String(Math.max(0, 1 - progress / FADE_END))
        };
    }

    // Büyürken solma yoktur (sayfa bir an beyaza dönüp parlardı): izleme sayfası dolu hâlde ekranın altından
    // yükselip dönülen görünümü örter. Mini oynatıcı taşınmış olsa da hep ekranın altından başlar.
    function riseFrame(progress) {
        return { transform: `translateY(${(window.innerHeight - motion.full.top) * progress}px)` };
    }

    function peekFrame(progress) {
        return { opacity: String(Math.min(1, Math.max(0, (progress - PEEK_START) / (PEEK_END - PEEK_START)))) };
    }

    // Geniş ekranda bilgi kabı kutu üretmez (`display: contents`); solma içindekilere uygulanır.
    function sheets(root = page) {
        const details = PHONE_QUERY.matches ? '.videos-watch-details' : '.videos-watch-info, .videos-comments-slot';
        return [...root.querySelectorAll(`${details}, .videos-watch-next`)];
    }

    function paint(progress) {
        Object.assign(stage.style, stageFrame(progress));
        const frame = sheetFrame(progress);
        sheets().forEach(sheet => Object.assign(sheet.style, frame));
        if (peeked) Object.assign(peeked.style, peekFrame(progress));
    }

    // Köşe yuvarlaklığı ve solma doğrusal ilerlemediğinden dönüm noktaları (`FRAME_STOPS`) da kare olarak verilir.
    function animate(element, frame, from, to, duration) {
        const stops = FRAME_STOPS.filter(stop => (stop - from) * (stop - to) < 0);
        const frames = [from, ...(to > from ? stops : stops.reverse()), to]
            .map(progress => ({ ...frame(progress), offset: (progress - from) / (to - from) }));
        return element.animate(frames, { duration, easing: SETTLE_EASING, fill: 'both' });
    }

    function stopAnimations() {
        animations.forEach(animation => animation.cancel());
        animations = [];
    }

    function play(from, to, duration, done) {
        const rising = page.classList.contains('is-rising');
        const current = [
            animate(stage, stageFrame, from, to, duration),
            ...sheets().map(sheet => animate(sheet, rising ? riseFrame : sheetFrame, from, to, duration))
        ];
        if (peeked && !rising) current.push(animate(peeked, peekFrame, from, to, duration));
        animations = current;
        current[0].finished.then(() => {
            if (animations === current) done();
        }).catch(() => {
            // Geçiş `reset` ile kesildi.
        });
    }

    // Dönülecek görünüm, dönüşte duracağı yerde (kayma konumuyla) izleme sayfasının arkasında gösterilir.
    function peek() {
        const base = ns.tab.returnBase();
        const view = base.view && page.querySelector(`.videos-view[data-view="${base.view}"]`);
        const watchView = page.querySelector('.videos-view[data-view="watch"]');
        if (!view || !PHONE_QUERY.matches) return;
        const area = watchView.getBoundingClientRect();
        view.style.top = `${area.top + window.scrollY - base.scrollY}px`;
        view.style.left = `${area.left}px`;
        view.style.width = `${area.width}px`;
        view.classList.add('is-peek');
        view.hidden = false;
        peeked = view;
    }

    function unpeek() {
        if (!peeked) return;
        peeked.classList.remove('is-peek');
        ['top', 'left', 'width', 'opacity'].forEach(property => peeked.style.removeProperty(property));
        peeked.hidden = peeked.dataset.view !== page.dataset.view;
        peeked = null;
    }

    function clearVisuals() {
        stopAnimations();
        [stage, ...sheets()].forEach(element => {
            ['transform', 'border-radius', 'box-shadow', 'opacity'].forEach(property => element.style.removeProperty(property));
        });
        page.classList.remove('is-pulling', 'is-rising');
        unpeek();
        motion = null;
    }

    // Süren geçiş ne olursa olsun bitirilir; görünüm değişmeden ve mini oynatıcı açılıp kapanmadan önce çağrılır.
    function reset() {
        if (!stage || state === 'idle') return;
        const wasOutside = state === 'outside';
        state = 'idle';
        window.clearTimeout(timer);
        window.clearTimeout(restTimer);
        clearVisuals();
        if (wasOutside) endOutside();
    }

    // ---------- Aşağı çekme ----------

    function disarm() {
        stage?.classList.remove('can-pull');
        // Mini oynatıcıda kırpılan iframe kaydırıcıdan taşar; kalan kayma görüntüyü kaydırırdı.
        if (scroller) scroller.scrollTop = 0;
        distance = 0;
    }

    // Çekme yalnız izleme sayfasında ve video mini oynatıcıda sürebilecekken açıktır; diğer durumlarda videonun
    // üstündeki hareket sayfayı kaydırır.
    function sync() {
        if (!stage || state !== 'idle') return;
        const available = PULL_QUERY.matches
            && ns.tab.isActive()
            && ns.tab.currentView() === 'watch'
            && !ns.tab.isMiniActive()
            && !document.fullscreenElement
            && ns.watch.canMinimize();
        const full = available ? stage.getBoundingClientRect() : null;
        if (!full?.width) {
            disarm();
            return;
        }
        const next = pullDistance(full, measureMini());
        if (next <= 0) {
            disarm();
            return;
        }
        if (stage.classList.contains('can-pull') && next === distance && Math.abs(scroller.scrollTop - distance) <= 1) return;
        distance = next;
        stage.style.setProperty('--pull-distance', `${distance}px`);
        stage.classList.add('can-pull');
        scroller.scrollTop = distance;
    }

    function beginPull() {
        ns.comments.closeAll();
        ns.watch.closeInfoSheet();
        motion = createMotion(stage.getBoundingClientRect(), measureMini());
        state = 'pulling';
        samples = [];
        page.classList.add('is-pulling');
        peek();
    }

    function onScroll() {
        if (!stage.classList.contains('can-pull') || (state !== 'idle' && state !== 'pulling')) return;
        const top = scroller.scrollTop;
        if (state === 'idle') {
            if (top >= distance - 1) return;
            // Parmak bir karede yolun tamamını alamaz: konum sıfırlanmıştır (ör. görünüm yeniden takıldı).
            if (top <= 1) {
                scroller.scrollTop = distance;
                return;
            }
            beginPull();
        }
        paint(progressAt(top));
        samples.push({ top, time: performance.now() });
        if ('onscrollend' in window) return;
        window.clearTimeout(restTimer);
        restTimer = window.setTimeout(onScrollEnd, SCROLL_REST_MS);
    }

    // Son andaki en yüksek hız; aşağı (küçülme) yönünde artı. Yön, son harekete göredir.
    function flickSpeed() {
        const since = performance.now() - FLICK_WINDOW_MS;
        const recent = samples.filter(sample => sample.time >= since);
        const last = samples.length - 1;
        if (recent.length < 2) return 0;
        const direction = Math.sign(samples[last - 1].top - samples[last].top);
        return recent.slice(1).reduce((fastest, sample, index) => {
            const speed = (recent[index].top - sample.top) / Math.max(1, sample.time - recent[index].time);
            return Math.sign(speed) === direction && Math.abs(speed) > Math.abs(fastest) ? speed : fastest;
        }, 0);
    }

    // Parmak kalktı ve kayma durdu.
    function onScrollEnd() {
        if (state !== 'pulling') return;
        window.clearTimeout(restTimer);
        const from = progressAt(scroller.scrollTop);
        const speed = flickSpeed();
        const minimize = Math.abs(speed) >= FLICK_SPEED ? speed > 0 : from >= COMMIT_PROGRESS;
        const to = minimize ? 1 : 0;
        const finish = to ? leave : restore;
        const remaining = Math.abs(to - from);
        if (remaining < 0.005) {
            finish();
            return;
        }
        state = 'settling';
        play(from, to, Math.max(SETTLE_MIN_MS, SETTLE_MAX_MS * Math.sqrt(remaining)), finish);
    }

    function restore() {
        reset();
        sync();
    }

    function leave() {
        state = 'leaving';
        paint(1);
        stopAnimations();
        // Gezinme olmazsa (ör. engellendi) izleme sayfası geri gelir.
        timer = window.setTimeout(restore, LEAVE_TIMEOUT_MS);
        ns.tab.leaveWatch();
    }

    // ---------- Mini oynatıcıdan büyüme ----------

    // Sayfanın ekrandaki yeri hatırlanır: başka sekmedeyken sayfa DOM'da olmadığından ölçülemez.
    function rememberPlace() {
        if (!stage || ns.mini.isParked()) return;
        const rect = page.getBoundingClientRect();
        lastPlace = { left: rect.left, top: rect.top + window.scrollY, width: rect.width, screen: document.documentElement.clientWidth };
    }

    // İzleme sayfası çizildikten sonra çağrılır: oynatıcı `first`teki (mini) yerinden büyük yerine gelir.
    function growFrom(first) {
        if (!first || !stage || state !== 'idle') return;
        const full = stage.getBoundingClientRect();
        if (!full.width || !first.rect.width) return;
        disarm();
        motion = createMotion(full, first.rect);
        state = 'growing';
        page.classList.add('is-pulling');
        peek();
        page.classList.toggle('is-rising', Boolean(peeked));
        play(1, 0, GROW_MS, restore);
    }

    // İzleme sayfasının, başka bir sekmenin üstünde yükselecek görüntüsü. Ekrana sığmayan satırlar kopyalanmaz.
    function createCover() {
        const copy = page.cloneNode(false);
        copy.className = 'videos is-pulling is-rising';
        copy.dataset.view = 'watch';
        Object.assign(copy.style, { left: `${lastPlace.left}px`, top: `${lastPlace.top}px`, width: `${lastPlace.width}px` });
        const view = page.querySelector('.videos-view[data-view="watch"]').cloneNode(true);
        view.hidden = false;
        view.querySelectorAll('.videos-watch-related > :nth-child(n + 5)').forEach(item => item.remove());
        view.querySelectorAll('img').forEach(image => {
            image.loading = 'eager';
            image.decoding = 'sync';
        });
        const space = document.createElement('div');
        space.className = 'videos-watch-stage-gap';
        view.querySelector('.videos-watch-main').prepend(space);
        copy.append(page.querySelector('.videos-sections').cloneNode(true), view);
        copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
        const element = document.createElement('div');
        element.className = 'videos-grow-cover';
        element.inert = true;
        element.append(copy);
        document.body.append(element);
        return { element, copy, space };
    }

    // Başka bir sekmedeyken: oynatıcı `body`'deki yuvasında büyürken izleme sayfasının görüntüsü o sekmenin üstüne
    // yükselir. Sekme ancak ekran örtülünce değişir (`open`); kabuğun sayfa geçişi (boş sayfa, belirme) görünmez.
    // Sayfa oturunca oynatıcı oradaki yerine taşınır (`land`). `false`: animasyon yapılamıyor.
    function growOutside(open) {
        if (!stage || state !== 'idle' || !ns.mini.isParked() || !PHONE_QUERY.matches) return false;
        const first = ns.mini.capture();
        if (!first || lastPlace?.screen !== document.documentElement.clientWidth) return false;
        ns.mini.sync(false);
        const { element, copy, space } = createCover();
        cover = element;
        const full = space.getBoundingClientRect();
        space.style.visibility = 'hidden';
        stage.classList.add('is-growing');
        Object.assign(stage.style, { left: `${full.left}px`, top: `${full.top}px`, width: `${full.width}px` });
        motion = createMotion(full, first.rect);
        state = 'outside';
        animations = [
            animate(stage, stageFrame, 1, 0, GROW_MS),
            ...sheets(copy).map(sheet => animate(sheet, riseFrame, 1, 0, GROW_MS)),
            animate(copy.querySelector('.videos-sections'), progress => ({ opacity: String(1 - progress) }), 1, 0, GROW_MS)
        ];
        animations[0].finished.then(() => {
            if (state !== 'outside') return;
            timer = window.setTimeout(() => {
                reset();
                ns.mini.sync(true);
            }, OUTSIDE_TIMEOUT_MS);
            open();
        }).catch(() => {
            // Geçiş `reset` ile kesildi.
        });
        return true;
    }

    function endOutside() {
        stage.classList.remove('is-growing');
        ['left', 'top', 'width'].forEach(property => stage.style.removeProperty(property));
        if (gap) {
            ns.mini.unpark();
            gap.remove();
            gap = null;
        }
        cover?.remove();
        cover = null;
    }

    // İzleme sayfası çizilirken: oynatıcı yuvada büyüyorsa yerine bir boşluk konur, taşıma büyüme ve sayfanın
    // giriş animasyonu bitince yapılır. `true`: taşımayı burası üstlendi.
    function land() {
        if (state !== 'outside') return false;
        if (gap) return true;
        gap = ns.mini.holdPlace();
        window.clearTimeout(timer);
        const deadline = performance.now() + LANDING_TIMEOUT_MS;
        const wait = () => {
            if (state !== 'outside') return;
            const ready = animations[0]?.playState === 'finished' && ns.mini.viewSettled();
            if (ready || performance.now() > deadline) {
                // Tarayıcı bazen akışın eski kaydırma konumunu bu sayfaya uygular; görüntü kalkmadan başa alınır.
                if (window.scrollY) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
                restore();
                return;
            }
            window.requestAnimationFrame(wait);
        };
        window.requestAnimationFrame(wait);
        return true;
    }

    function init(root) {
        page = root;
        stage = root.querySelector('.videos-watch-stage');
        scroller = root.querySelector('.videos-watch-pull');
        if (!stage || !scroller) return;
        scroller.addEventListener('scroll', onScroll, { passive: true });
        scroller.addEventListener('scrollend', onScrollEnd);
        window.addEventListener('resize', () => {
            if (state === 'pulling' || state === 'settling' || state === 'growing') reset();
            sync();
        }, { passive: true });
        document.addEventListener('fullscreenchange', sync);
    }

    ns.pullMinimize = { init, sync, disarm, reset, rememberPlace, growFrom, growOutside, land };
})();

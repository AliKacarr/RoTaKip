(function () {
    const ns = window.RoTaKipTefekkur;
    const PROGRESS_INTERVAL_MS = 500;
    // Sarma sonrası oynatıcı yeni konuma yetişene dek (en çok bu kadar) seçilen saniye gösterilir.
    const SEEK_SETTLE_MS = 4000;
    const SEEK_TOLERANCE_S = 2;

    // Alt çalar (`#tefekkurIlahiBar`): ilahi listesinde aşağı inilince oynatıcı ekrandan çıkar; müzik uygulamalarındaki gibi
    // alt menünün üstünde tek bir panel görünür. İçinde: kapak resmi, ilahi adı, kanal adı, süre çubuğu (sürükleyip saniye
    // değiştirme), geçen ve toplam süre, beğen, beğenme, paylaş (yan yana), önceki, oynat/duraklat, sonraki.
    // `document.body`'de yaşar (sahne gibi); sayfa görünümü DOM'dan sökülse bile `position: fixed` bozulmaz.
    //
    // Durumlar (`data-state`): loading (ilahi yükleniyor, henüz ses yok), playing, paused.
    let bar = null;
    let handlers = {};
    let observer = null;
    let watchedSlot = null;
    let engaged = false;
    let slotOut = false;
    let shown = false;
    let progressTimer = 0;
    // Süre çubuğu sürüklenirken zamanlayıcı değeri ezmesin.
    let scrubbing = false;
    // Bırakılan konum: oynatıcı oraya ulaşana kadar eski saniyeye geri sıçranmasın diye bu değer gösterilir.
    let seekTarget = null;
    let lastView = emptyView();

    function emptyView() {
        return { videoId: '', title: '', channel: '', state: 'paused', liked: false, disliked: false };
    }

    function formatTime(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const rest = String(total % 60).padStart(2, '0');
        return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
    }

    function createBar() {
        const element = document.createElement('div');
        element.id = 'tefekkurIlahiBar';
        element.className = 'tefekkur-ilahi-bar';
        element.dataset.state = 'paused';
        element.setAttribute('role', 'region');
        element.setAttribute('aria-label', 'Çalan ilahi');
        element.innerHTML = `
            <span class="tefekkur-ilahi-bar-thumb">
                <img alt="" decoding="async" hidden>
                <span class="tefekkur-ilahi-bar-status" aria-hidden="true">
                    <span class="tefekkur-ilahi-bar-eq"><i></i><i></i><i></i></span>
                    <span class="tefekkur-ilahi-bar-spinner"></span>
                </span>
            </span>
            <div class="tefekkur-ilahi-bar-text" aria-live="polite">
                <strong></strong>
                <small></small>
            </div>
            <div class="tefekkur-ilahi-bar-seek">
                <span class="tefekkur-ilahi-bar-time" data-time="current">0:00</span>
                <input type="range" min="0" max="0" step="1" value="0" disabled aria-label="İlahide konum">
                <span class="tefekkur-ilahi-bar-time" data-time="duration">0:00</span>
            </div>
            <div class="tefekkur-ilahi-bar-controls" role="group" aria-label="Oynatma kontrolleri">
                <div class="tefekkur-ilahi-bar-reactions">
                    <button type="button" class="is-react" data-bar="like" aria-label="Beğendim" title="Beğendim" aria-pressed="false"><i class="fa-regular fa-thumbs-up" aria-hidden="true"></i></button>
                    <button type="button" class="is-react" data-bar="dislike" aria-label="Beğenmedim" title="Beğenmedim" aria-pressed="false"><i class="fa-regular fa-thumbs-down" aria-hidden="true"></i></button>
                    <button type="button" class="is-react" data-bar="share" aria-label="Paylaş" title="Paylaş"><i class="fa-solid fa-share" aria-hidden="true"></i></button>
                </div>
                <div class="tefekkur-ilahi-bar-transport">
                    <button type="button" class="is-side" data-bar="prev" aria-label="Önceki" title="Önceki"><i class="fa-solid fa-backward-step" aria-hidden="true"></i></button>
                    <button type="button" class="is-main" data-bar="toggle" aria-label="Oynat"><i class="fa-solid fa-play" aria-hidden="true"></i></button>
                    <button type="button" class="is-side" data-bar="next" aria-label="Sonraki" title="Sonraki"><i class="fa-solid fa-forward-step" aria-hidden="true"></i></button>
                </div>
            </div>
        `;
        ns.revealImages(element);
        element.addEventListener('click', event => {
            const action = event.target.closest('[data-bar]')?.dataset.bar;
            if (action === 'prev') handlers.onPrev?.();
            else if (action === 'next') handlers.onNext?.();
            else if (action === 'toggle') handlers.onToggle?.();
            else if (action === 'like') handlers.onLike?.();
            else if (action === 'dislike') handlers.onDislike?.();
            else if (action === 'share') handlers.onShare?.();
        });
        const range = element.querySelector('input[type="range"]');
        // Sürüklerken yalnız süre yazısı ve dolgu güncellenir; bırakılınca (change) video o saniyeye sarılır.
        range.addEventListener('input', () => {
            scrubbing = true;
            paintSeek(Number(range.value), Number(range.max));
        });
        range.addEventListener('change', () => {
            const time = Number(range.value);
            ns.ilahiPlayer.seekTo(time);
            seekTarget = { time, until: Date.now() + SEEK_SETTLE_MS };
            scrubbing = false;
            updateProgress();
        });
        range.addEventListener('pointercancel', () => {
            scrubbing = false;
        });
        document.body.appendChild(element);
        return element;
    }

    function paintSeek(time, duration) {
        if (!bar) return;
        const percent = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;
        bar.style.setProperty('--ilahi-seek', `${percent}%`);
        bar.querySelector('[data-time="current"]').textContent = formatTime(time);
        bar.querySelector('[data-time="duration"]').textContent = formatTime(duration);
    }

    function updateProgress() {
        if (!bar || scrubbing) return;
        const duration = ns.ilahiPlayer.duration();
        let time = ns.ilahiPlayer.currentTime();
        if (seekTarget) {
            if (Date.now() > seekTarget.until || Math.abs(time - seekTarget.time) <= SEEK_TOLERANCE_S) seekTarget = null;
            else time = seekTarget.time;
        }
        const range = bar.querySelector('input[type="range"]');
        range.max = String(Math.floor(duration));
        range.value = String(Math.floor(time));
        range.disabled = !(duration > 0);
        paintSeek(time, duration);
    }

    function stopProgress() {
        window.clearInterval(progressTimer);
        progressTimer = 0;
    }

    function startProgress() {
        if (progressTimer) return;
        updateProgress();
        progressTimer = window.setInterval(updateProgress, PROGRESS_INTERVAL_MS);
    }

    function setReaction(button, active, kind) {
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
        button.querySelector('i').className = `${active ? 'fa-solid' : 'fa-regular'} fa-thumbs-${kind}`;
    }

    function render() {
        if (!bar) return;
        const { videoId, title, channel, liked, disliked } = lastView;
        // Süre çubuğuyla sarma sırasında oynatıcı kısa süre "yükleniyor" bildirir; kapaktaki halka olarak
        // yansıtılmaz (ilahi zaten çalıyordur).
        const state = seekTarget && lastView.state === 'loading' ? 'playing' : lastView.state;
        const playing = state !== 'paused';
        bar.dataset.state = state;
        bar.querySelector('strong').textContent = title;
        bar.querySelector('small').textContent = channel;
        const image = bar.querySelector('.tefekkur-ilahi-bar-thumb img');
        const source = videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg` : '';
        if (source && image.getAttribute('src') !== source) {
            image.className = ns.fadeClass(source);
            image.setAttribute('src', source);
        }
        image.hidden = !source;
        const toggle = bar.querySelector('[data-bar="toggle"]');
        toggle.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
        toggle.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
        setReaction(bar.querySelector('[data-bar="like"]'), liked, 'up');
        setReaction(bar.querySelector('[data-bar="dislike"]'), disliked, 'down');
    }

    function applyVisibility() {
        const active = engaged && Boolean(watchedSlot);
        const wanted = active && slotOut;
        document.body.classList.toggle('ilahi-bar-engaged', active);
        if (wanted === shown) return;
        shown = wanted;
        if (!bar && wanted) {
            bar = createBar();
            render();
        }
        document.body.classList.toggle('ilahi-bar-shown', shown);
        // "Yukarı çık" düğmesi çubukla birlikte gelir (kaydırma eşiği beklenmez).
        window.dispatchEvent(new CustomEvent('rotakip:scroll-to-top-visibility', { detail: { show: shown } }));
        if (!bar) return;
        bar.classList.toggle('is-shown', shown);
        // Görünmeyen çubuk kontrol sırasına girmesin.
        if (shown) bar.removeAttribute('inert');
        else bar.setAttribute('inert', '');
        if (shown) startProgress();
        else stopProgress();
    }

    function observe(slot) {
        observer?.disconnect();
        observer = null;
        slotOut = false;
        if (!slot) return;
        if (typeof IntersectionObserver !== 'function') return;
        observer = new IntersectionObserver(entries => {
            // Yer tutucu görünümden tamamen çıkınca çubuk gelir.
            slotOut = !entries[entries.length - 1].isIntersecting;
            applyVisibility();
        });
        observer.observe(slot);
    }

    ns.ilahiBar = {
        configure(nextHandlers) {
            handlers = nextHandlers || {};
        },
        // Çubuk, oynatıcı yer tutucusu ekran dışına çıktığında (ve bir ilahi başlatıldıysa) görünür.
        watch(slot) {
            watchedSlot = slot;
            observe(slot);
            applyVisibility();
        },
        unwatch() {
            watchedSlot = null;
            observe(null);
            applyVisibility();
        },
        // Kullanıcı bir ilahi başlatınca çubuk "etkin" olur; o zamana dek (yalnız hazır bekleyen oynatıcı) görünmez.
        engage() {
            if (engaged) return;
            engaged = true;
            applyVisibility();
        },
        reset() {
            engaged = false;
            scrubbing = false;
            seekTarget = null;
            applyVisibility();
            lastView = emptyView();
            render();
        },
        update(view) {
            const trackChanged = view.videoId !== undefined && view.videoId !== lastView.videoId;
            lastView = { ...lastView, ...view };
            render();
            if (trackChanged) {
                scrubbing = false;
                seekTarget = null;
                updateProgress();
            }
        }
    };
})();

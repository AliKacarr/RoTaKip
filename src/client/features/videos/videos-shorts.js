// ==================== Videolar: Shorts ====================
// /videolar?bolum=shorts[&v=<videoId>]. Dikey, tam ekran kaydırmalı akış: ekrana oturan short
// kendiliğinden oynar. Tek bir oynatıcı aktif slaytın üstüne konumlanır ve videolar arasında
// yeniden kullanılır; ses bir kez açılınca sonraki shorts'larda da açık kalır. Önce izlenmemiş
// shorts gelir; onlar bitince liste hemen sona ermez, izlenmiş shorts da en yeniden başlayarak eklenir.

(function () {
    const ns = window.RoTaKipVideos;
    const PAGE_SIZE = 12;
    const MAX_AUTO_PAGES = 4;
    const LOAD_AHEAD = 3;
    const PROGRESS_TICK_MS = 250;
    const PROGRESS_SAVE_EVERY = 16;
    const HOLD_SPEED_DELAY_MS = 350;
    const HOLD_SPEED_MOVE_PX = 10;
    const HOLD_SPEED_RATE = 2;
    const VOLUME_KEY = 'rotakip:videos:shorts-volume';
    const HOLD_SPEED_PULL_PX = 60;
    // Çift dokunuş: iki dokunuş arası en çok bu kadar ms ve bu kadar px; kalp serisi bu süre içinde sürer.
    const DOUBLE_TAP_MS = 280;
    const DOUBLE_TAP_DISTANCE_PX = 80;
    const HEART_LIFETIME_MS = 1500;
    const HOLD_SPEED_TOUCH_STATES = ['hold', 'lock-ready', 'locked-press', 'exit-ready'];
    const SPEED_HINTS = {
        hold: '<i class="fa-solid fa-arrow-down" aria-hidden="true"></i> 2x hızını sabitlemek için aşağı çekin',
        'lock-ready': '<i class="fa-solid fa-lock" aria-hidden="true"></i> 2x hızı sabitlemek için bırakın',
        'locked-press': '<i class="fa-solid fa-arrow-down" aria-hidden="true"></i> 2x hızdan çıkmak için aşağı çekin',
        'exit-ready': '2x hızdan çıkmak için bırakın'
    };

    function slideHtml(video, index) {
        const id = ns.escape(video.id);
        const liked = ns.store.isLiked(video.id);
        const saved = ns.store.isSaved(video.id);
        const action = (name, icons, label, active, inner, attributes = '') => `<button type="button" class="videos-short-action${active ? ' is-active' : ''}" data-action="${name}" data-video-id="${id}" aria-label="${label}" aria-pressed="${active ? 'true' : 'false'}" data-tooltip="${label}" data-icon="${icons.icon}" data-active-icon="${icons.activeIcon}"${attributes}><i class="${active ? icons.activeIcon : icons.icon}" aria-hidden="true"></i>${inner}</button>`;
        // Kalp: altında her zaman toplam beğeni (YouTube sayısı + kendi beğenim). Kaydet: web'de "Kaydet/Kaydedildi",
        // mobilde (CSS) kaydettiğim toplam short sayısı.
        const baseLikes = Number.isFinite(video.likes) ? video.likes : 0;
        const likeInner = `<span class="videos-short-count">${ns.escape(ns.formatViewsCompact(baseLikes + (liked ? 1 : 0)))}</span>`;
        const savedShorts = ns.store.saved().filter(item => item.type === 'shorts').length;
        const saveInner = `<span>${saved ? 'Kaydedildi' : 'Kaydet'}</span><span class="videos-short-count videos-short-save-total">${ns.escape(ns.formatViewsCompact(savedShorts))}</span>`;
        const muted = Boolean(shorts.muted);
        const fullscreen = document.fullscreenElement === document.documentElement;
        // Kanal/başlık ve eylem düğmeleri çerçevenin dışındadır: masaüstünde kanal/başlık ekranın sol altında,
        // eylemler videonun sağında ayrı bir sütundur; telefon/tablette (≤1023px) ikisi de çerçevenin üstüne biner.
        return `<article class="videos-short" data-video-id="${id}" data-index="${index}" aria-label="${ns.escape(video.title)}">
            <div class="videos-short-frame">
                <img class="videos-short-poster ${ns.fadeClass(ns.thumbnailUrl(video.id))}" src="${ns.escape(ns.thumbnailUrl(video.id))}" alt="" loading="${index < 2 ? 'eager' : 'lazy'}" decoding="async" referrerpolicy="no-referrer">
                <button type="button" class="videos-short-toggle" data-action="short-toggle" aria-label="Oynat veya duraklat"></button>
                <span class="videos-short-state" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
                <span class="videos-short-speed" aria-hidden="true">2x <i class="fa-solid fa-forward"></i></span>
                <span class="videos-short-speed-hint" aria-hidden="true"></span>
                <div class="videos-short-controls">
                    <button type="button" class="videos-short-control" data-action="short-play" aria-label="Oynat veya duraklat"><i class="fa-solid fa-pause videos-short-icon-pause" aria-hidden="true"></i><i class="fa-solid fa-play videos-short-icon-play" aria-hidden="true"></i></button>
                    <div class="videos-short-sound">
                        <button type="button" class="videos-short-control" data-action="shorts-sound" aria-label="${muted ? 'Sesi aç' : 'Sesi kapat'}" aria-pressed="${muted ? 'true' : 'false'}"><i class="fa-solid fa-volume-high videos-short-icon-unmuted" aria-hidden="true"></i><i class="fa-solid fa-volume-xmark videos-short-icon-muted" aria-hidden="true"></i></button>
                        <input type="range" class="videos-short-volume" min="0" max="100" step="1" value="${shorts.volume}" style="--vol: ${shorts.volume}%" aria-label="Ses düzeyi">
                    </div>
                    <div class="videos-short-control-group">
                        <button type="button" class="videos-short-control" data-action="shorts-more" aria-label="Diğer seçenekler" aria-haspopup="menu"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>
                        ${document.fullscreenEnabled && !window.isNativeApp?.() ? `<button type="button" class="videos-short-control" data-action="shorts-fullscreen" aria-label="${fullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}"><i class="fa-solid fa-expand videos-short-icon-expand" aria-hidden="true"></i><i class="fa-solid fa-compress videos-short-icon-compress" aria-hidden="true"></i></button>` : ''}
                    </div>
                </div>
                <div class="videos-short-seek" role="slider" tabindex="-1" aria-label="Short konumu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                    <span class="videos-short-progress" aria-hidden="true"><span></span></span>
                    <span class="videos-short-seek-thumb" aria-hidden="true"></span>
                </div>
            </div>
            <div class="videos-short-info">
                <div class="videos-short-channel-row">
                    <button type="button" class="videos-short-channel" data-channel-filter="${ns.escape(video.channelId)}">
                        ${ns.avatarHtml(video.channelId, video.channelName, 'videos-avatar-sm')}
                        <span>${ns.escape(ns.channelHandleLabel(video.channelId, video.channelName))}</span>
                    </button>
                    ${ns.subscribeButtonHtml(video.channelId, 'videos-subscribe-short')}
                </div>
                <p class="videos-short-title">${ns.escape(video.title)}</p>
            </div>
            <div class="videos-short-actions">
                ${action('like', ns.SHORT_LIKE_ICONS, 'Beğen', liked, likeInner, ` data-base-likes="${baseLikes}"`)}
                <button type="button" class="videos-short-action" data-action="short-comments" data-video-id="${id}" aria-label="Yorumlar" data-tooltip="Yorumlar" aria-expanded="false"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i><span>${ns.escape(ns.shortCommentsLabel(video.comments))}</span></button>
                ${action('save', ns.SAVE_ICONS, 'Kaydet', saved, saveInner)}
                <button type="button" class="videos-short-action" data-action="share" data-video-id="${id}" aria-label="Paylaş" data-tooltip="Paylaş"><i class="fa-solid fa-share" aria-hidden="true"></i><span>Paylaş</span></button>
                <a class="videos-short-action" href="${ns.escape(ns.youtubeUrl(video))}" target="_blank" rel="noopener noreferrer" aria-label="YouTube'da aç" data-tooltip="YouTube'da aç"><i class="fa-brands fa-youtube" aria-hidden="true"></i><span>YouTube</span></a>
            </div>
        </article>`;
    }

    function readVolume() {
        try {
            const stored = Number(window.localStorage.getItem(VOLUME_KEY));
            return window.localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(stored) ? Math.min(100, Math.max(0, Math.round(stored))) : 100;
        } catch (_error) {
            return 100;
        }
    }

    const shorts = {
        root: null,
        scroller: null,
        navPrev: null,
        navNext: null,
        layer: null,
        host: null,
        home: null,
        items: [],
        ids: new Set(),
        cursor: null,
        hasMore: false,
        // 'unwatched': izlenmemişler listelenir; sunucu sayfaları bitince 'watched' ile baştan izlenmişler.
        pass: 'unwatched',
        // Akışta seçili kanal(lar) (virgülle; ns.feed.channelId); doluysa Shorts yalnız onların short'larını gösterir
        // ("Tümü"nde boş). channelIds aynı kümedir.
        channelId: '',
        channelIds: new Set(),
        loading: false,
        prepared: false,
        stale: false,
        preparing: null,
        observer: null,
        activeIndex: -1,
        player: null,
        playerPromise: null,
        // Ses varsayılan olarak açıktır; tarayıcı yalnız hiç etkileşim olmamışken sesli oynatmayı engeller.
        muted: false,
        userMuted: false,
        // Ses düzeyi (0-100): sesin üstüne gelince açılan kaydırıcıyla ayarlanır, tarayıcıda hatırlanır.
        volume: readVolume(),
        scrubbing: false,
        speedState: '',
        lastHoldEnd: 0,
        tapTimer: null,
        lastTap: null,
        active: false,
        userPaused: false,
        progressTimer: null,
        progressTicks: 0,
        recorded: new Set(),
        sequence: 0,
        fitted: false,

        init(page) {
            this.root = page.querySelector('[data-view="shorts"]');
            this.scroller = page.querySelector('#videosShorts');
            this.navPrev = page.querySelector('[data-action="shorts-prev"]');
            this.navNext = page.querySelector('[data-action="shorts-next"]');
            this.layer = document.createElement('div');
            this.layer.className = 'videos-short-player';
            this.layer.setAttribute('aria-hidden', 'true');
            this.host = document.createElement('div');
            this.host.className = 'videos-short-player-host';
            this.layer.appendChild(this.host);

            document.addEventListener('keydown', event => this.onKeydown(event));
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) this.pause();
                else if (this.active && !this.userPaused) this.play();
            });
            window.addEventListener('resize', () => this.positionLayer(), { passive: true });
            this.bindSeek();
            this.bindHoldSpeed();
            this.scroller.addEventListener('input', event => {
                if (event.target.classList?.contains('videos-short-volume')) this.setVolume(Number(event.target.value));
            });
        },

        // Kaydırıcıdan gelen ses düzeyi: 0 sessize alır, 0'dan büyük değer sessizlikten çıkarır.
        setVolume(value) {
            this.volume = Math.min(100, Math.max(0, Math.round(value) || 0));
            try {
                window.localStorage.setItem(VOLUME_KEY, String(this.volume));
            } catch (_error) {
                // Depolama kapalı; ayar yalnız bu oturumda geçerli.
            }
            this.scroller.querySelectorAll('.videos-short-volume').forEach(input => {
                input.value = String(this.volume);
                input.style.setProperty('--vol', `${this.volume}%`);
            });
            const shouldMute = this.volume === 0;
            if (shouldMute !== this.muted) {
                this.muted = shouldMute;
                this.userMuted = shouldMute;
                if (this.player) {
                    if (shouldMute) this.player.mute();
                    else this.player.unMute();
                }
                ns.tab.syncShortsSound();
            }
            this.player?.setVolume?.(this.volume);
        },

        // Dokunmatik ekranda YouTube Shorts gibi: videoya basılı tutunca (HOLD_SPEED_DELAY_MS) 2x hızda oynar ve
        // kanal/başlık/eylemler gizlenir; parmak kalkınca normale döner. Basılıyken aşağı çekip (HOLD_SPEED_PULL_PX)
        // bırakınca 2x sabitlenir (parmak kalkınca Shorts normal görünür, yalnız üstte "2x" rozeti kalır);
        // sabit 2x'teyken yeniden basılı tutup aşağı çekip bırakmak 2x'ten çıkarır.
        // speedState: '' | 'hold' | 'lock-ready' | 'locked' | 'locked-press' | 'exit-ready'. Kaydırma başlarsa ya da
        // başka short'a geçilirse hız normale alınır.
        bindHoldSpeed() {
            let timer = null;
            let pointerId = null;
            let startX = 0;
            let startY = 0;
            const tracking = () => pointerId !== null;
            const stop = () => {
                window.clearTimeout(timer);
                timer = null;
                pointerId = null;
            };
            this.scroller.addEventListener('pointerdown', event => {
                if (event.pointerType !== 'touch' || !event.target.closest('.videos-short-toggle')) return;
                if (!this.player || this.player.isFallback || this.userPaused) return;
                stop();
                pointerId = event.pointerId;
                startX = event.clientX;
                startY = event.clientY;
                timer = window.setTimeout(() => {
                    timer = null;
                    this.setSpeedState(this.speedState === 'locked' ? 'locked-press' : 'hold');
                    if (navigator.vibrate) navigator.vibrate(12);
                }, HOLD_SPEED_DELAY_MS);
            });
            this.scroller.addEventListener('pointermove', event => {
                if (!tracking() || event.pointerId !== pointerId) return;
                const dy = event.clientY - startY;
                if (timer) {
                    // Parmak kayarsa bu bir kaydırma hareketidir; basılı tutma sayılmaz.
                    if (Math.hypot(event.clientX - startX, dy) > HOLD_SPEED_MOVE_PX) stop();
                    return;
                }
                const pulled = dy >= HOLD_SPEED_PULL_PX;
                const state = this.speedState;
                if (state === 'hold' || state === 'lock-ready') this.setSpeedState(pulled ? 'lock-ready' : 'hold');
                else if (state === 'locked-press' || state === 'exit-ready') this.setSpeedState(pulled ? 'exit-ready' : 'locked-press');
            });
            // Basılı tutma başladıysa tarayıcı kaydırması ve sayfa geri çekmesi engellenir.
            this.scroller.addEventListener('touchmove', event => {
                if (!tracking() || !event.cancelable) return;
                if (HOLD_SPEED_TOUCH_STATES.includes(this.speedState)) event.preventDefault();
            }, { passive: false });
            const finish = event => {
                if (!tracking() || event.pointerId !== pointerId) return;
                const state = this.speedState;
                const cancelled = event.type === 'pointercancel';
                stop();
                if (state === 'lock-ready' && !cancelled) this.setSpeedState('locked');
                else if (state === 'locked-press' || (state === 'exit-ready' && cancelled)) this.setSpeedState('locked');
                else if (state === 'hold' || state === 'lock-ready' || state === 'exit-ready') this.setSpeedState('');
            };
            this.scroller.addEventListener('pointerup', finish);
            this.scroller.addEventListener('pointercancel', finish);
            this.scroller.addEventListener('contextmenu', event => {
                if (event.target.closest('.videos-short-toggle')) event.preventDefault();
            });
        },

        setSpeedState(next) {
            const previous = this.speedState;
            if (next === previous) return;
            this.speedState = next;
            const slide = this.slideAt(this.activeIndex);
            if (slide) {
                // Sabit 2x'te (parmak kalkmışken) Shorts normal görünür: bilgi/eylemler gizlenmez, yönerge yazısı çıkmaz.
                slide.classList.toggle('is-fast', next !== '' && next !== 'locked');
                if (next) slide.dataset.speedState = next;
                else delete slide.dataset.speedState;
                const hint = slide.querySelector('.videos-short-speed-hint');
                if (hint) hint.innerHTML = SPEED_HINTS[next] || '';
            }
            if ((next === '') !== (previous === '')) {
                try {
                    this.player?.setRate?.(next ? HOLD_SPEED_RATE : 1);
                } catch (_error) {
                    // Oynatıcı henüz hazır değil.
                }
            }
            // Basılı tutma bittikten hemen sonra gelen "click" duraklatmasın.
            if (previous !== '') this.lastHoldEnd = performance.now();
        },

        setHome(home) {
            this.home = home;
        },

        // Liste ilk kez hazırlanır: izlenmemiş en yeni shorts; bağlantıyla gelen short en başa alınır.
        async prepare(startId) {
            if (this.prepared && (!startId || this.ids.has(startId))) return;
            if (this.preparing) {
                await this.preparing;
                if (!startId || this.ids.has(startId)) return;
            }
            this.preparing = (async () => {
                const sequence = this.sequence;
                if (!this.prepared) {
                    const home = this.home || await ns.tab.homeReady();
                    if (sequence !== this.sequence) return;
                    this.channelId = ns.feed.channelId || '';
                    this.channelIds = new Set(ns.feed.channelIds);
                    // Ana sayfanın shorts havuzu tüm kanalları kapsar; kanal seçiliyken sunucudan o kanalın
                    // short'ları baştan istenir (loadMore).
                    const page = this.channelId
                        ? { videos: [], nextCursor: null, hasMore: true }
                        : home?.shorts || { videos: [], nextCursor: null, hasMore: false };
                    this.pass = 'unwatched';
                    this.cursor = page.nextCursor;
                    this.hasMore = Boolean(this.channelId || (page.hasMore && page.nextCursor));
                    this.items = [];
                    this.ids.clear();
                    this.clearSlides();
                    this.append(page.videos);
                    this.advancePass();
                    this.prepared = true;
                }
                if (startId && !this.ids.has(startId)) {
                    const known = ns.videos.get(startId) || await ns.api.detail(startId).then(detail => detail.video).catch(() => null);
                    if (sequence !== this.sequence) return;
                    if (known && known.type === 'shorts') this.prepend(known);
                }
                if (this.items.length < LOAD_AHEAD && this.hasMore) await this.loadMore();
                if (!this.items.length && !this.hasMore) this.renderEnd();
            })().finally(() => {
                this.preparing = null;
            });
            await this.preparing;
        },

        visible(videos) {
            return (videos || []).filter(video => video
                && video.type === 'shorts'
                && !this.ids.has(video.id)
                && !ns.store.isDisliked(video.id)
                && (this.channelId ? this.channelIds.has(video.channelId) : !ns.store.isHidden(video.channelId))
                && ns.store.isCompleted(video.id) === (this.pass === 'watched'));
        },

        // İzlenmemişlerin sayfaları bitti: liste sona ermeden en baştan izlenmiş shorts istenir.
        advancePass() {
            if (this.hasMore || this.pass !== 'unwatched') return false;
            this.pass = 'watched';
            this.cursor = null;
            this.hasMore = true;
            return true;
        },

        append(videos) {
            // İzlenmemişler aşamasında en yeni shorts hep başta kalmasın diye sayfa içinde karıştırılır.
            const visible = this.visible(videos);
            const fresh = this.pass === 'unwatched' ? ns.mixFresh(visible) : visible;
            if (!fresh.length) return 0;
            this.scroller.querySelector('.videos-short-end')?.remove();
            const template = document.createElement('template');
            const fragment = document.createDocumentFragment();
            fresh.forEach(video => {
                template.innerHTML = slideHtml(video, this.items.length).trim();
                this.items.push(video);
                this.ids.add(video.id);
                const slide = template.content.firstElementChild;
                fragment.appendChild(slide);
                this.observer?.observe(slide);
            });
            this.scroller.appendChild(fragment);
            this.syncNav();
            return fresh.length;
        },

        prepend(video) {
            this.items.unshift(video);
            this.ids.add(video.id);
            const template = document.createElement('template');
            template.innerHTML = slideHtml(video, 0).trim();
            const slide = template.content.firstElementChild;
            this.scroller.prepend(slide);
            this.scroller.querySelectorAll('.videos-short').forEach((element, index) => {
                element.dataset.index = String(index);
            });
            this.observer?.observe(slide);
            if (this.activeIndex >= 0) this.activeIndex += 1;
            this.syncNav();
        },

        async loadMore() {
            if (this.loading || !this.hasMore) return;
            this.loading = true;
            const sequence = this.sequence;
            try {
                let added = 0;
                let pages = 0;
                while (this.hasMore && added < LOAD_AHEAD && pages < MAX_AUTO_PAGES) {
                    const page = await ns.api.feed({
                        type: 'shorts',
                        before: this.cursor,
                        channelId: this.channelId,
                        limit: PAGE_SIZE
                    });
                    if (sequence !== this.sequence) return;
                    this.cursor = page.nextCursor;
                    this.hasMore = Boolean(page.hasMore && page.nextCursor);
                    added += this.append(page.videos);
                    pages += 1;
                    this.advancePass();
                }
                if (!this.hasMore) this.renderEnd();
            } catch (error) {
                console.warn('Shorts yüklenemedi:', error);
            } finally {
                this.loading = false;
            }
        },

        renderEnd() {
            if (this.scroller.querySelector('.videos-short-end')) return;
            let message = this.items.length ? 'Tüm shorts\'ların sonuna geldiniz.' : 'Henüz short yok.';
            if (this.channelIds.size > 1) message = this.items.length ? 'Seçtiğiniz kanallardaki shorts\'ların sonuna geldiniz.' : 'Seçtiğiniz kanallarda henüz short yok.';
            else if (this.channelId) message = this.items.length ? 'Bu kanaldaki shorts\'ların sonuna geldiniz.' : 'Bu kanalda henüz short yok.';
            this.scroller.insertAdjacentHTML('beforeend', `<div class="videos-short-end">
                <i class="fa-solid fa-bolt" aria-hidden="true"></i>
                <p>${message}</p>
                <a class="videos-pill" href="${ns.TAB_PATH}" data-section-link="feed">Videolara göz at</a>
            </div>`);
        },

        // Slaytlar ve mesajlar silinir, oynatıcı katmanı yerinde kalır: iframe DOM'dan sökülüp geri takılırsa
        // yeniden yüklenir ve YouTube oynatıcı nesnesi ona bağlı kalamaz (short açılır ama oynamaz).
        clearSlides() {
            Array.from(this.scroller.children).forEach(child => {
                if (child !== this.layer) child.remove();
            });
            // Eski konumda kalan katman kaydırma alanını uzatmasın; bir sonraki oynatmada yeniden konumlanır.
            Object.assign(this.layer.style, { top: '0px', left: '0px', width: '0px', height: '0px' });
        },

        // Kanal listesi başka sekmede değişti: liste bir sonraki açılışta baştan hazırlanır.
        reset() {
            this.sequence += 1;
            this.prepared = false;
            this.pass = 'unwatched';
            this.home = null;
            this.stopPlayback();
            this.activeIndex = -1;
            this.items = [];
            this.ids.clear();
            this.clearSlides();
            this.syncNav();
        },

        async enter(route) {
            // Shorts'tan çıkılıp dönüldüğünde liste baştan hazırlanır: izlenenler (5 sn+) sona kayar.
            if (this.stale) {
                this.stale = false;
                this.reset();
            }
            // Akışta kanal seçimi değiştiyse liste o kanala göre baştan hazırlanır.
            if (this.prepared && this.channelId !== (ns.feed.channelId || '')) this.reset();
            this.active = true;
            this.userPaused = false;
            ns.tab.setShortsPaused(false);
            this.ensureObserver();
            const loading = !this.prepared;
            if (loading) {
                this.clearSlides();
                this.scroller.insertAdjacentHTML('beforeend', '<div class="videos-short-loading"><div class="videos-loader" aria-label="Shorts yükleniyor"><span></span><span></span><span></span></div></div>');
            }
            await this.prepare(route.videoId);
            if (!this.active) return;
            this.scroller.querySelector('.videos-short-loading')?.remove();
            this.scroller.querySelectorAll('.videos-short').forEach(slide => this.observer.observe(slide));
            const targetIndex = route.videoId ? this.items.findIndex(video => video.id === route.videoId) : -1;
            const index = targetIndex >= 0 ? targetIndex : Math.max(0, this.activeIndex);
            const slide = this.slideAt(index);
            if (slide) {
                this.scroller.scrollTo({ top: slide.offsetTop, behavior: 'auto' });
                this.activeIndex = -1;
                this.setActive(index);
            }
            this.scroller.focus({ preventScroll: true });
        },

        // Shorts ekranındayken kanal menüsünden seçim değişti: ekran değişmez, liste seçili kanallara göre baştan kurulur.
        async applyChannelSelection() {
            if (!this.active || this.channelId === (ns.feed.channelId || '')) return;
            ns.comments.closeAll();
            this.reset();
            await this.enter({ videoId: null });
        },

        activate() {
            if (!this.active) return;
            if (this.activeIndex >= 0) {
                const index = this.activeIndex;
                this.activeIndex = -1;
                this.setActive(index);
            }
        },

        leave() {
            this.active = false;
            this.stale = this.prepared;
            ns.comments.closeAll();
            ns.tab.setShortsPaused(false);
            this.saveProgress();
            this.stopPlayback();
            this.observer?.disconnect();
        },

        ensureObserver() {
            if (this.observer || !('IntersectionObserver' in window)) return;
            this.observer = new IntersectionObserver(entries => {
                // Yorum sayfası açıkken short küçültülmüştür (fitAbove); alan sıfıra yaklaşınca kesişim oranları anlamsızlaşır
                // ve komşu short yanlışlıkla aktif sayılıp oynardı.
                if (!this.active || this.fitted) return;
                const visible = entries
                    .filter(entry => entry.isIntersecting && entry.intersectionRatio >= 0.6)
                    .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
                if (visible) this.setActive(Number(visible.target.dataset.index));
            }, { root: this.scroller, threshold: [0.6, 0.9] });
        },

        slideAt(index) {
            return this.scroller.querySelector(`.videos-short[data-index="${index}"]`);
        },

        currentVideo() {
            return this.items[this.activeIndex] || null;
        },

        setActive(index) {
            if (!Number.isInteger(index) || index < 0 || index === this.activeIndex) return;
            const video = this.items[index];
            const slide = this.slideAt(index);
            if (!video || !slide) return;
            this.saveProgress();
            this.setSpeedState('');
            this.scroller.querySelector('.videos-short.is-active')?.classList.remove('is-active', 'is-paused');
            this.activeIndex = index;
            slide.classList.add('is-active');
            this.userPaused = false;
            ns.tab.setShortsPaused(false);
            this.syncNav();
            this.updateUrl(video.id);
            ns.comments.followShort(video);
            this.preloadAround(index);
            if (index >= this.items.length - LOAD_AHEAD) this.loadMore();
            if (ns.tab.isActive()) this.playActive();
        },

        // Masaüstündeki önceki/sonraki okları: ilk short'ta yukarı, sonuncusunda aşağı oku pasifleşir.
        syncNav() {
            if (this.navPrev) this.navPrev.disabled = !this.slideAt(this.activeIndex - 1);
            if (this.navNext) this.navNext.disabled = !this.slideAt(this.activeIndex + 1);
        },

        updateUrl(videoId) {
            if (!ns.tab.isActive() || ns.tab.currentView() !== 'shorts') return;
            const url = ns.shortsUrl(videoId);
            if (`${window.location.pathname}${window.location.search}` === url) return;
            window.history.replaceState(window.history.state, '', url);
        },

        preloadAround(index) {
            if (!ns.connectionAllowsPreparation()) return;
            this.items.slice(index + 1, index + 3).forEach(video => ns.preloadImage(ns.thumbnailUrl(video.id)));
        },

        positionLayer() {
            const slide = this.slideAt(this.activeIndex);
            if (!slide) return;
            const frame = slide.querySelector('.videos-short-frame');
            const width = frame.offsetWidth;
            const height = frame.offsetHeight;
            Object.assign(this.layer.style, {
                top: `${slide.offsetTop + frame.offsetTop}px`,
                left: `${slide.offsetLeft + frame.offsetLeft}px`,
                width: `${width}px`,
                height: `${height}px`
            });
            // Video çerçeveyi tamamen kaplar (taşan kenarlar kırpılır). iframe dikey olursa YouTube kendi
            // Shorts arayüzünü (yan ikonlar, kanal adı, başlık, logo) çizer; bu yüzden iframe yatay (16:9)
            // tutulur: dikey video ortada kalır, YouTube'un öğeleri iki yandaki boşluğa düşer ve çerçeve
            // dışında kırpılır.
            const scale = Math.max(width / 9, height / 16);
            const videoHeight = 16 * scale;
            const frameWidth = videoHeight * (16 / 9);
            Object.assign(this.host.style, {
                left: `${(width - frameWidth) / 2}px`,
                top: `${(height - videoHeight) / 2}px`,
                width: `${frameWidth}px`,
                height: `${videoHeight}px`
            });
        },

        async playActive() {
            const video = this.currentVideo();
            if (!video) return;
            if (this.layer.parentNode !== this.scroller) this.scroller.appendChild(this.layer);
            this.layer.classList.remove('is-playing');
            this.positionLayer();
            this.progressTicks = 0;
            this.setProgress(0);
            try {
                if (!this.playerPromise) {
                    const promise = ns.createPlayer(this.host, {
                        videoId: video.id,
                        muted: this.userMuted || navigator.userActivation?.hasBeenActive === false,
                        controls: false,
                        autoplay: true,
                        loop: true,
                        title: 'Short oynatıcı',
                        onState: state => this.onState(state),
                        onError: code => this.onError(code)
                    });
                    this.playerPromise = promise;
                    let player;
                    try {
                        player = await promise;
                    } catch (error) {
                        if (this.playerPromise === promise) this.playerPromise = null;
                        throw error;
                    }
                    if (this.playerPromise !== promise) {
                        player.destroy();
                        return;
                    }
                    this.player = player;
                    if (player.isFallback) this.layer.classList.add('is-playing');
                    if (!this.active) player.pause();
                    else if (this.currentVideo() && player.videoId() !== this.currentVideo().id) this.playActive();
                    return;
                }
                const player = await this.playerPromise;
                if (!this.active || this.player !== player || this.currentVideo()?.id !== video.id) return;
                player.load(video.id, { start: 0 });
                this.applySound(player);
                if (player.isFallback) this.layer.classList.add('is-playing');
            } catch (error) {
                console.warn('Short oynatılamadı:', error);
            }
        },

        disposePlayer() {
            this.stopProgressTimer();
            const player = this.player;
            this.player = null;
            this.playerPromise = null;
            player?.destroy();
            this.host.replaceChildren();
            this.layer.classList.remove('is-playing');
            this.speedState = '';
            this.root?.querySelectorAll('.videos-short.is-fast').forEach(slide => {
                slide.classList.remove('is-fast');
                delete slide.dataset.speedState;
            });
        },

        onState(state) {
            const video = this.currentVideo();
            if (!this.player || !video || this.player.videoId() !== video.id) return;
            const STATES = ns.PLAYER_STATES;
            const slide = this.slideAt(this.activeIndex);
            if (state === STATES.PLAYING) {
                if (!this.active || this.userPaused) {
                    this.player.pause();
                    return;
                }
                this.layer.classList.add('is-playing');
                slide?.classList.remove('is-paused', 'has-error');
                // Tarayıcı sesli oynatmaya izin vermediyse oynatıcı sessize alınmış olabilir.
                this.muted = this.player.isMuted();
                ns.tab.syncShortsSound();
                this.recordStart(video);
                this.startProgressTimer();
            } else if (state === STATES.PAUSED) {
                slide?.classList.toggle('is-paused', this.userPaused);
                this.stopProgressTimer();
                this.saveProgress();
                if (this.userPaused) this.syncProgress();
            }
        },

        onError(code) {
            const slide = this.slideAt(this.activeIndex);
            if (!slide) return;
            slide.classList.add('has-error');
            this.layer.classList.remove('is-playing');
            const frame = slide.querySelector('.videos-short-frame');
            if (!frame.querySelector('.videos-short-error')) {
                const video = this.currentVideo();
                frame.insertAdjacentHTML('beforeend', `<div class="videos-short-error"><p>${ns.escape(ns.playerErrorMessage(code))}</p>${video ? `<a class="videos-pill" href="${ns.escape(ns.youtubeUrl(video))}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-youtube" aria-hidden="true"></i> YouTube'da izle</a>` : ''}</div>`);
            }
        },

        recordStart(video) {
            if (this.recorded.has(video.id)) return;
            this.recorded.add(video.id);
            ns.store.recordProgress(video, this.player.currentTime(), this.player.duration() || video.duration);
        },

        saveProgress() {
            const video = this.currentVideo();
            if (!video || !this.player || this.player.isFallback || !this.recorded.has(video.id)) return;
            if (this.player.videoId() !== video.id) return;
            const position = this.player.currentTime();
            if (position > 0) ns.store.recordProgress(video, position, this.player.duration() || video.duration);
        },

        setProgress(ratio) {
            const slide = this.slideAt(this.activeIndex);
            const bar = slide?.querySelector('.videos-short-progress span');
            const clamped = Math.max(0, Math.min(1, ratio));
            if (bar) bar.style.transform = `scaleX(${clamped})`;
            const thumb = slide?.querySelector('.videos-short-seek-thumb');
            // Nokta uçlarda yarım kalıp kırpılmasın diye çubuğun içinde (6 px içeriden) ilerler; feed önizlemesiyle aynı.
            // Web'de çubuk kenarlardan --short-seek-inset kadar içeridedir.
            if (thumb) thumb.style.left = `calc(var(--short-seek-inset, 0px) + 6px + (100% - 2 * var(--short-seek-inset, 0px) - 12px) * ${clamped})`;
            slide?.querySelector('.videos-short-seek')?.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
        },

        syncProgress() {
            const duration = this.player?.duration();
            if (duration) this.setProgress(this.player.currentTime() / duration);
        },

        // Çubuğa dokunulan/sürüklenen yerde kırmızı daire çıkar ve short oraya sarılır (durdurmaya gerek yok); ← / → tuşları ±5 sn.
        seekToRatio(ratio) {
            const duration = this.player?.duration();
            if (!duration || this.player.isFallback) return;
            const clamped = Math.min(1, Math.max(0, ratio));
            this.player.seek(clamped * duration);
            this.setProgress(clamped);
        },

        seekBy(seconds) {
            const duration = this.player?.duration();
            if (duration) this.seekToRatio((this.player.currentTime() + seconds) / duration);
        },

        bindSeek() {
            const ratioFromEvent = (bar, event) => {
                const rect = (bar.querySelector('.videos-short-progress') || bar).getBoundingClientRect();
                return rect.width ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0;
            };
            let lastLiveSeek = 0;
            this.scroller.addEventListener('pointerdown', event => {
                const bar = event.target.closest('.videos-short-seek');
                if (!bar || !this.player) return;
                event.preventDefault();
                bar.setPointerCapture(event.pointerId);
                this.scrubbing = true;
                bar.classList.add('is-scrubbing');
                this.seekToRatio(ratioFromEvent(bar, event));
            });
            this.scroller.addEventListener('pointermove', event => {
                const bar = event.target.closest('.videos-short-seek');
                if (!this.scrubbing || !bar) return;
                const ratio = ratioFromEvent(bar, event);
                this.setProgress(ratio);
                // Sürüklerken kare de güncellensin; her harekette değil, kısa aralıklarla aranır.
                const now = performance.now();
                if (now - lastLiveSeek > 120) {
                    lastLiveSeek = now;
                    this.seekToRatio(ratio);
                }
            });
            const finish = event => {
                const bar = event.target.closest('.videos-short-seek');
                if (!this.scrubbing || !bar) return;
                this.scrubbing = false;
                bar.classList.remove('is-scrubbing');
                if (event.type === 'pointerup') this.seekToRatio(ratioFromEvent(bar, event));
            };
            this.scroller.addEventListener('pointerup', finish);
            this.scroller.addEventListener('pointercancel', finish);
            this.scroller.addEventListener('click', event => {
                if (event.target.closest('.videos-short-seek')) event.stopPropagation();
            });
        },

        startProgressTimer() {
            this.stopProgressTimer();
            this.progressTimer = window.setInterval(() => {
                if (!this.player || this.player.isFallback) return;
                const duration = this.player.duration();
                // Sürüklerken nokta parmağı/imleci izler; oynatıcının gecikmeli konumu onu geri çekmesin.
                if (duration && !this.scrubbing) this.setProgress(this.player.currentTime() / duration);
                this.progressTicks += 1;
                // Kaydetme normalde birkaç saniyede bir yapılır; 5. saniyeye ulaşılınca hemen "izlendi" işlenir.
                const reachedWatched = this.player.currentTime() >= ns.store.WATCHED_SECONDS && !ns.store.isCompleted(this.player.videoId());
                if (reachedWatched || this.progressTicks % PROGRESS_SAVE_EVERY === 0) this.saveProgress();
            }, PROGRESS_TICK_MS);
        },

        stopProgressTimer() {
            window.clearInterval(this.progressTimer);
            this.progressTimer = null;
        },

        stopPlayback() {
            this.stopProgressTimer();
            this.layer.classList.remove('is-playing');
            try {
                this.player?.pause();
            } catch (_error) {
                // Oynatıcı henüz hazır değil.
            }
        },

        pause() {
            this.stopProgressTimer();
            this.saveProgress();
            try {
                this.player?.pause();
            } catch (_error) {
                // Oynatıcı henüz hazır değil.
            }
        },

        play() {
            if (!this.player) {
                this.playActive();
                return;
            }
            if (this.player.videoId() !== this.currentVideo()?.id) {
                this.playActive();
                return;
            }
            this.player.play();
        },

        togglePlay() {
            const slide = this.slideAt(this.activeIndex);
            if (!slide) return;
            this.userPaused = !this.userPaused;
            slide.classList.toggle('is-paused', this.userPaused);
            // Shorts tam ekrandır; bölüm sekmeleri yalnız kullanıcı duraklatınca görünür.
            ns.tab.setShortsPaused(this.userPaused);
            if (this.userPaused) this.pause();
            else this.play();
        },

        // Kullanıcı sesi kapatmadıysa ses açık kalır; tarayıcı etkileşimsiz sesli oynatmayı engellemişse
        // video sessiz başlar ve ilk dokunuş (tap) sesi açar.
        applySound(player) {
            player.setVolume?.(this.volume);
            const soundAllowed = navigator.userActivation?.hasBeenActive !== false;
            if (this.userMuted || !soundAllowed) {
                player.mute();
                this.muted = true;
            } else {
                player.unMute();
                this.muted = false;
            }
            ns.tab.syncShortsSound();
        },

        // Videoya dokunma: sessiz başladıysa önce sesi açar, sonra oynat/duraklat işlevi görür.
        // Tek dokunuş, çift dokunuş olabileceği için kısa süre beklenir; ikinci dokunuş gelirse oynat/duraklat
        // yapılmaz, dokunulan yerde kalp çıkar ve short beğenilir (zaten beğenilmişse beğeni geri alınmaz).
        tap(event) {
            const now = performance.now();
            if (now - (this.lastHoldEnd || 0) < 400) return;
            const point = event && Number.isFinite(event.clientX) && (event.clientX || event.clientY)
                ? { x: event.clientX, y: event.clientY }
                : null;
            const previous = this.lastTap;
            const isDouble = Boolean(previous && point && now - previous.time < DOUBLE_TAP_MS
                && Math.hypot(point.x - previous.x, point.y - previous.y) < DOUBLE_TAP_DISTANCE_PX);
            window.clearTimeout(this.tapTimer);
            this.tapTimer = null;
            this.lastTap = point ? { time: now, x: point.x, y: point.y } : null;
            if (isDouble) {
                // Zaman damgası yenilendiği için hızlı art arda dokunuşlar kalp çıkarmaya devam eder.
                this.likeWithHeart(point);
                return;
            }
            if (!point) {
                this.singleTap();
                return;
            }
            this.tapTimer = window.setTimeout(() => {
                this.tapTimer = null;
                this.singleTap();
            }, DOUBLE_TAP_MS);
        },

        singleTap() {
            if (this.muted) this.toggleSound();
            else this.togglePlay();
        },

        likeWithHeart(point) {
            const video = this.currentVideo();
            const slide = this.slideAt(this.activeIndex);
            if (!video || !slide) return;
            if (!ns.signedInFor('Videoları beğenmek')) return;
            if (!ns.store.isLiked(video.id)) ns.store.toggleLike(video);
            this.showHeart(slide, point);
        },

        // Kalp, çerçeve ölçeklenmiş olsa bile (yorum sayfası açıkken) dokunulan noktada çıkar.
        showHeart(slide, point) {
            const frame = slide.querySelector('.videos-short-frame');
            if (!frame) return;
            const rect = frame.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const scale = frame.offsetWidth / rect.width;
            const heart = document.createElement('span');
            heart.className = 'videos-short-heart';
            heart.setAttribute('aria-hidden', 'true');
            heart.style.left = `${(point.x - rect.left) * scale}px`;
            heart.style.top = `${(point.y - rect.top) * scale}px`;
            heart.innerHTML = '<i class="fa-solid fa-heart"></i>';
            frame.appendChild(heart);
            window.setTimeout(() => heart.remove(), HEART_LIFETIME_MS);
        },

        // Dokunuş kullanıcı etkileşimi olduğundan tarayıcı sesli oynatmaya izin verir ('m' tuşu da sesi kapatır).
        toggleSound() {
            this.muted = !this.muted;
            this.userMuted = this.muted;
            if (this.player) {
                if (this.muted) this.player.mute();
                else {
                    this.player.unMute();
                    if (this.userPaused) this.togglePlay();
                    else this.player.play();
                }
            }
            if (!this.muted && !this.volume) this.setVolume(100);
            ns.tab.syncShortsSound();
        },

        // Duraklatılmış videodaki ses düğmesi: videoyu yeniden başlatmadan yalnız sesi açar/kapatır.
        toggleMute() {
            this.muted = !this.muted;
            this.userMuted = this.muted;
            if (this.player) {
                if (this.muted) this.player.mute();
                else this.player.unMute();
            }
            if (!this.muted && !this.volume) this.setVolume(100);
            ns.tab.syncShortsSound();
        },

        // "Bu kanalı önerme": kanalın sıradaki short'ları listeden çıkarılır; ekrandaki short o kanaldansa
        // bir sonrakine geçilir. Geride kalan slaytlara dokunulmaz (üstteki slaytı silmek kaydırmayı oynatır).
        dropChannel(channelId) {
            if (!channelId || !this.items.length || this.channelId) return;
            const current = Math.max(0, this.activeIndex);
            const slides = [...this.scroller.querySelectorAll('.videos-short')];
            const dropped = slides.filter((slide, index) => index > current && this.items[index]?.channelId === channelId);
            if (dropped.length) {
                dropped.forEach(slide => {
                    this.observer?.unobserve(slide);
                    slide.remove();
                });
                this.items = this.items.filter((video, index) => index <= current || video.channelId !== channelId);
                this.scroller.querySelectorAll('.videos-short').forEach((slide, index) => {
                    slide.dataset.index = String(index);
                });
                this.syncNav();
            }
            if (this.items[current]?.channelId !== channelId) return;
            if (this.slideAt(current + 1)) {
                this.step(1);
                return;
            }
            this.loadMore().then(() => {
                if (this.items[this.activeIndex]?.channelId === channelId) this.step(1);
            });
        },

        // Telefon/tablette yorum alt sayfası açıkken short, ekranın üstünde kalan alana (0…limit px) oranları korunarak
        // küçülür; limit 0 olunca (tam boy sayfa) görünmez, null eski hâline döndürür. Yalnız görünüm (transform)
        // değişir: kaydırma konumu ve oynatıcı yerinde kalır. Küçükken başka short'a geçilmez (step + CSS overflow).
        fitAbove(limit, animate = false) {
            const scroller = this.scroller;
            if (!scroller) return;
            scroller.style.transition = animate && !ns.prefersReducedMotion() ? 'transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
            if (limit === null) {
                this.fitted = false;
                scroller.style.transform = '';
                return;
            }
            const height = scroller.clientHeight;
            if (!height) return;
            // Dönüşümsüz üst kenar: konumlu üst öğe (dönüştürülmez) + offsetTop; animasyon ortasında da doğru kalır.
            const parent = scroller.offsetParent;
            const top = (parent ? parent.getBoundingClientRect().top + parent.clientTop : 0) + scroller.offsetTop;
            // Sıfır alan gözlemciyi şaşırttığı için tam boyda bile çok küçük (görünmez) bir ölçek kalır.
            const scale = Math.min(1, Math.max(0.001, limit / height));
            this.fitted = true;
            scroller.style.transform = `translateY(${-top}px) scale(${scale})`;
        },

        step(direction) {
            if (this.fitted) return;
            const slide = this.slideAt(this.activeIndex + direction);
            if (slide) this.scroller.scrollTo({ top: slide.offsetTop, behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
        },

        onKeydown(event) {
            if (!this.active || !ns.tab.isActive() || event.defaultPrevented) return;
            if (event.target.closest('input, textarea, select, [contenteditable="true"], .videos-comments')) return;
            if (event.key === 'ArrowDown' || event.key === 'j') {
                event.preventDefault();
                this.step(1);
            } else if (event.key === 'ArrowUp' || event.key === 'k') {
                event.preventDefault();
                this.step(-1);
            } else if (event.key === ' ' && !event.target.closest('button, a')) {
                event.preventDefault();
                this.togglePlay();
            } else if (event.key === 'm') {
                this.toggleSound();
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                this.seekBy(event.key === 'ArrowRight' ? 5 : -5);
            }
        },

        firstPosters(count) {
            return ns.unwatchedFirst(this.home?.shorts?.videos || [])
                .slice(0, count)
                .map(video => ns.thumbnailUrl(video.id));
        }
    };

    ns.shorts = shorts;
})();

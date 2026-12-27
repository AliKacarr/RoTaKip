// ==================== Videolar: izleme sayfası ====================
// /videolar?izle=<videoId>. Akıştan açılan video, eldeki bilgilerle beklemeden çizilir; "Sıradaki"
// listesi (önce aynı kanal, sonra en yeniler) sunucudan gelir. İzleme ilerlemesi cihazda saklanır
// ve yarım kalan video kaldığı yerden devam eder. Otomatik oynatma açıksa video bitince oynatıcının
// üstünde geri sayım çıkar ve süre dolunca "Sıradaki" listesindeki ilk uygun video açılır.

(function () {
    const ns = window.RoTaKipVideos;
    const PROGRESS_TICK_MS = 1000;
    const PROGRESS_SAVE_EVERY = 5;
    const AUTONEXT_SECONDS = 5;
    // "Sıradaki" listesi aşağı inildikçe uzar: sunucudaki en yeni videolardan sayfa sayfa eklenir.
    const MORE_PAGE_SIZE = 24;
    const MORE_MIN_PER_LOAD = 6;
    const MORE_MAX_PAGES = 4;
    // Bu eşiğin altında başlık ve bilgi satırı tek satırdır; sağdaki sığmayan kısım soluklaşır.
    const PHONE_QUERY = window.matchMedia('(max-width: 768px)');

    // Açıklamadaki http(s) bağlantıları tıklanabilir yapılır; metin önce kaçışlanır, bağlantı yalnız https?:// ile başlar.
    function linkifyDescription(text) {
        return ns.escape(text).replace(/https?:\/\/[^\s<]+/g, raw => {
            const url = raw.replace(/[.,;:!?)\]]+$/, '');
            const rest = raw.slice(url.length);
            return `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>${rest}`;
        });
    }

    // Kısa metin kutuda "daha fazla" gerektirmez; uzun ya da çok satırlı olan ilk üç satıra kırpılır.
    function descriptionNeedsToggle(text) {
        return text.length > 180 || text.split('\n').length > 3;
    }

    // YouTube'daki "Sıradaki video N içinde oynatılacak" katmanı.
    function autonextHtml(video, seconds) {
        const title = ns.escape(video.title);
        return `<div class="videos-autonext-inner">
            <div class="videos-autonext-head">
                <p class="videos-autonext-text">Sıradaki video <strong class="videos-autonext-count">${seconds}</strong> içinde oynatılacak</p>
                <button type="button" class="videos-autonext-close" data-action="autonext-cancel" aria-label="Otomatik oynatmayı iptal et"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
            <button type="button" class="videos-autonext-video" data-action="autonext-play" aria-label="Şimdi oynat: ${title}">
                <span class="videos-autonext-thumb">
                    <img class="${ns.fadeClass(ns.thumbnailUrl(video.id, 'mqdefault'))}" src="${ns.escape(ns.thumbnailUrl(video.id, 'mqdefault'))}" alt="" decoding="async" referrerpolicy="no-referrer">
                    ${ns.durationBadgeHtml(video)}
                </span>
                <span class="videos-autonext-info">
                    <span class="videos-autonext-title">${title}</span>
                    <span class="videos-autonext-channel">${ns.escape(video.channelName)}</span>
                </span>
            </button>
            <div class="videos-autonext-actions">
                <button type="button" class="videos-autonext-cancel" data-action="autonext-cancel">İptal</button>
                <button type="button" class="videos-autonext-play" data-action="autonext-play">Şimdi oynat</button>
            </div>
        </div>`;
    }

    function relatedItemHtml(video) {
        const id = ns.escape(video.id);
        const href = ns.escape(ns.itemUrl(video));
        const openAttribute = video.type === 'shorts' ? `data-open-short="${id}"` : `data-open-video="${id}"`;
        return `<a class="videos-row" href="${href}" ${openAttribute}>
            <span class="videos-row-thumb${video.type === 'shorts' ? ' is-short' : ''}">
                <img class="${ns.fadeClass(ns.thumbnailUrl(video.id, 'mqdefault'))}" src="${ns.escape(ns.thumbnailUrl(video.id, 'mqdefault'))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">
                ${video.type === 'shorts' ? '<span class="videos-badge"><i class="fa-solid fa-bolt" aria-hidden="true"></i></span>' : ns.durationBadgeHtml(video)}
                ${ns.progressHtml(video.id)}
            </span>
            <span class="videos-row-text">
                <span class="videos-row-title">${ns.escape(video.title)}</span>
                <span class="videos-row-meta">${ns.escape(video.channelName)}</span>
                <span class="videos-row-meta videos-row-stats">
                    <span class="videos-row-views" aria-label="${ns.escape(ns.formatViews(video.views))}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.5v13l11-6.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>${ns.escape(ns.formatViewCount(video.views))}</span>
                    ${ns.escape(ns.formatRelativeDate(video.publishedAt))}
                </span>
            </span>
        </a>`;
    }
    ns.relatedItemHtml = relatedItemHtml;

    // "Sıradaki" listesi: web'de yan yana küçük resimli satır; telefonda (CSS) YouTube mobildeki gibi tam
    // genişlikte küçük resim + altında kanal logosu, başlık, kanal/izlenme/tarih ve sağda ⋯ menüsü.
    // Logo bağlantının içinde (dokununca video açılır); ⋯ düğmesi bağlantının kardeşidir (iç içe etkileşim yok).
    function relatedEntryHtml(video) {
        const row = relatedItemHtml(video).replace(
            '<span class="videos-row-text">',
            `<span class="videos-row-channel">${ns.avatarHtml(video.channelId, video.channelName)}</span>
            <span class="videos-row-text">`
        );
        const menu = ns.iconButtonHtml({ action: 'menu', icon: 'fa-solid fa-ellipsis', label: 'Diğer seçenekler', videoId: video.id });
        return `<div class="videos-related-item">${row}${menu}</div>`;
    }

    // Sıradaki listesi yüklenirken (ilk açılış ve aşağı inildikçe) satırların boş küçük resim kutuları gösterilir.
    function relatedSkeletonHtml(count = 4) {
        const row = `<div class="videos-row is-skeleton" aria-hidden="true">
            <span class="videos-row-thumb"></span>
            <span class="videos-row-channel-skel"></span>
            <span class="videos-row-text"><span></span><span></span><span></span></span>
        </div>`;
        return `<div class="videos-related-skeleton" role="status" aria-label="Sıradaki videolar yükleniyor">${row.repeat(count)}</div>`;
    }

    // "Sıradaki" listesi bittiğinde (ya da hiç video yokken) akıştaki bitiş kartının benzeri: Tefekkür / Okuma önerisi.
    function relatedEndHtml() {
        const channelCount = ns.feed.channelIds.size;
        const title = channelCount > 1 ? 'Bu kanallarda hepsi bu kadar!' : channelCount ? 'Bu kanalda hepsi bu kadar!' : 'Hepsini gördünüz!';
        return `<div class="videos-end">
            <h3 class="videos-end-title">${title}</h3>
            <p class="videos-end-text">Önerilen videoların sonuna geldiniz. Ekrana ara verip bir kitap açın ya da biraz tefekküre dalın; yeni videolar yüklendikçe burada olacak.</p>
            <div class="videos-end-actions">
                <a class="videos-pill" href="/tefekkur" data-app-path="/tefekkur"><i class="fa-solid fa-star" aria-hidden="true"></i> Tefekküre dal</a>
                <a class="videos-pill" href="/kitaplik" data-app-path="/kitaplik"><i class="fa-solid fa-newspaper" aria-hidden="true"></i> Makale oku</a>
            </div>
            <div class="videos-end-links">
                <button type="button" class="videos-end-link" data-scroll-top><i class="fa-solid fa-arrow-up" aria-hidden="true"></i> Başa dön</button>
            </div>
        </div>`;
    }

    // Tek ses kuralı: video oynarken Tefekkür'deki radyo susar, ilahi / Kur'an / seri oynatıcıları kapanır
    // (mini oynatıcı diğer sekmelerde de sürdüğünden ikisi aynı anda açık olabilir).
    function stopTefekkurMedia() {
        const tefekkur = window.RoTaKipTefekkur;
        if (!tefekkur) return;
        if (tefekkur.radio?.activeKey()) tefekkur.radio.stop();
        if (tefekkur.ilahiPlayer?.exists()) tefekkur.ilahi?.dispose();
        tefekkur.kuran?.dispose();
        tefekkur.seri?.dispose();
        tefekkur.nurListe?.dispose();
        tefekkur.canli?.dispose();
        tefekkur.anlik?.dispose();
    }

    const watch = {
        root: null,
        playerHost: null,
        message: null,
        title: null,
        meta: null,
        channel: null,
        actions: null,
        related: null,
        player: null,
        playerPromise: null,
        video: null,
        videoId: '',
        sequence: 0,
        progressTimer: null,
        recordedThisView: false,
        active: false,
        stage: null,
        autoplayButton: null,
        relatedVideos: [],
        // Gösterilen geri sayım: { element, timer, video }.
        autonext: null,
        relatedStatus: null,
        relatedSentinel: null,
        relatedObserver: null,
        relatedIds: new Set(),
        moreCursor: null,
        relatedEpoch: 0,
        moreHasMore: false,
        moreLoading: false,

        init(page) {
            this.relatedStatus = page.querySelector('#videosWatchRelatedStatus');
            this.relatedSentinel = page.querySelector('#videosWatchRelatedSentinel');
            this.root = page.querySelector('[data-view="watch"]');
            this.stage = page.querySelector('.videos-watch-stage');
            this.autoplayButton = page.querySelector('[data-action="autoplay-toggle"]');
            this.syncAutoplayButton();
            this.playerHost = page.querySelector('#videosWatchPlayer');
            this.message = page.querySelector('#videosWatchMessage');
            this.title = page.querySelector('#videosWatchTitle');
            this.meta = page.querySelector('#videosWatchMeta');
            this.channel = page.querySelector('#videosWatchChannel');
            this.description = page.querySelector('#videosWatchDescription');
            this.summary = page.querySelector('#videosWatchSummary');
            this.summaryText = page.querySelector('#videosWatchSummaryText');
            // Telefonda "daha fazla bilgi" altta video bilgileri sayfasını açar.
            const openInfo = () => this.openInfoSheet();
            this.summary?.addEventListener('click', openInfo);
            this.summary?.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                openInfo();
            });
            window.addEventListener('resize', () => {
                this.syncFades();
                if (this.infoSheet && !this.infoSheet.hidden) {
                    if (PHONE_QUERY.matches) this.positionInfoSheet();
                    else this.closeInfoSheet();
                }
            }, { passive: true });
            this.description?.addEventListener('click', event => {
                if (event.target.closest('a')) return;
                const text = this.description.querySelector('.videos-watch-description-text');
                if (!text || !this.description.querySelector('[data-action="description-toggle"]')) return;
                this.descriptionOpen = !this.descriptionOpen;
                this.renderDescription(this.video);
            });
            this.actions = page.querySelector('#videosWatchActions');
            this.related = page.querySelector('#videosWatchRelated');
            ns.comments.init(page);
        },

        enter(route, { start = 0 } = {}) {
            this.active = true;
            const sameVideo = route.videoId === this.videoId;
            this.hideAutonext();
            if (sameVideo && this.video) {
                this.renderInfo(this.video);
                this.observeRelated();
                if (ns.tab.isActive()) this.ensurePlayer(start);
                return;
            }
            this.leavePlayback();
            const sequence = ++this.sequence;
            this.videoId = route.videoId;
            this.descriptionOpen = false;
            this.closeInfoSheet();
            this.recordedThisView = false;
            this.resetRelated();
            this.hideMessage();
            const known = ns.videos.get(route.videoId) || ns.store.historyEntry(route.videoId);
            this.video = known || null;
            if (known) this.renderInfo(known);
            else this.renderSkeleton();
            ns.comments.showWatch(known || { id: route.videoId });
            this.related.innerHTML = relatedSkeletonHtml(6);
            if (ns.tab.isActive()) this.ensurePlayer(start);

            ns.api.detail(route.videoId).then(detail => {
                if (sequence !== this.sequence) return;
                this.video = detail.video;
                this.renderInfo(detail.video);
                ns.comments.showWatch(detail.video);
                this.renderRelated(detail.related);
            }).catch(error => {
                if (sequence !== this.sequence) return;
                if (error.status === 404 || error.status === 400) {
                    if (!known) this.showNotFound();
                    this.related.innerHTML = '';
                    return;
                }
                console.warn('Video ayrıntısı yüklenemedi:', error);
                this.related.innerHTML = '<p class="videos-muted">Sıradaki videolar yüklenemedi.</p>';
            });
        },

        // Kabuk sekmeyi ilk kez gösterdiğinde (önceden ısıtılmış görünüm) oynatıcı başlatılır.
        activate() {
            if (this.active && this.videoId) this.ensurePlayer(0);
        },

        leave() {
            this.active = false;
            this.closeInfoSheet();
            ns.comments.closeSheet();
            this.hideAutonext();
            this.relatedObserver?.disconnect();
            this.leavePlayback();
        },

        // ---------- Otomatik oynatma ----------

        toggleAutoplay() {
            const enabled = !ns.store.isAutoplay();
            ns.store.setAutoplay(enabled);
            this.syncAutoplayButton();
            if (!enabled) this.hideAutonext();
            ns.toast(enabled ? 'Otomatik oynatma açık' : 'Otomatik oynatma kapalı');
        },

        // Açıkken düğme sağda ve oynat simgeli, kapalıyken solda ve duraklat simgeli (simgeler CSS ile değişir).
        syncAutoplayButton() {
            const button = this.autoplayButton;
            if (!button) return;
            const enabled = ns.store.isAutoplay();
            button.classList.toggle('is-on', enabled);
            button.setAttribute('aria-checked', enabled ? 'true' : 'false');
        },

        // Sıradaki: listede göründüğü sırayla Shorts ve canlı yayın olmayan ilk video (listede izlenmişler yoktur).
        nextVideo() {
            return this.relatedVideos.find(video => video
                && video.type !== 'shorts'
                && video.id !== this.videoId
                && !video.isLive
                && video.duration) || null;
        },

        // Video bittiğinde (yalnız izleme sayfası açıkken; mini oynatıcıda değil) geri sayım başlar.
        showAutonext() {
            this.hideAutonext();
            // Telefonda "Otomatik oynat" anahtarı yoktur (gizli); önceden kapatılmış olsa da sıradaki video oynar.
            if (!(ns.store.isAutoplay() || PHONE_QUERY.matches) || !this.active || !ns.tab.isActive()) return;
            if (ns.tab.currentView() !== 'watch' || ns.tab.isMiniActive()) return;
            const video = this.nextVideo();
            if (!video || !this.stage) return;
            const element = document.createElement('div');
            element.className = 'videos-autonext';
            element.setAttribute('role', 'dialog');
            element.setAttribute('aria-label', 'Sıradaki video');
            element.innerHTML = autonextHtml(video, AUTONEXT_SECONDS);
            this.stage.appendChild(element);
            let remaining = AUTONEXT_SECONDS;
            const timer = window.setInterval(() => {
                remaining -= 1;
                if (remaining <= 0) {
                    this.playNext();
                    return;
                }
                const count = element.querySelector('.videos-autonext-count');
                if (count) count.textContent = String(remaining);
            }, 1000);
            this.autonext = { element, timer, video };
        },

        hideAutonext() {
            if (!this.autonext) return;
            window.clearInterval(this.autonext.timer);
            this.autonext.element.remove();
            this.autonext = null;
        },

        playNext() {
            const video = this.autonext?.video;
            this.hideAutonext();
            if (video) ns.tab.navigateTo({ view: 'watch', videoId: video.id });
        },

        // ---------- Mini oynatıcı ----------
        // Akışa / kitaplığa dönüldüğünde oynayan (ya da duraklatılmış) video sağ altta küçük
        // oynatıcıda sürer. Oynatıcı taşınmaz (iframe yeniden yüklenirdi); sahnenin konumu CSS ile değişir.
        canMinimize() {
            if (!this.player || !this.videoId || !this.video) return false;
            const state = this.player.state();
            return this.player.isFallback || [ns.PLAYER_STATES.PLAYING, ns.PLAYER_STATES.PAUSED, ns.PLAYER_STATES.BUFFERING].includes(state);
        },

        togglePlay() {
            if (!this.player) return;
            if (this.player.state() === ns.PLAYER_STATES.PLAYING) this.player.pause();
            else this.player.play();
        },

        // Sahne iframe'i koruyarak taşınamadığında (bkz. videos-mini.js `relocate`) oynatıcı kaldığı yerden yeniden kurulur.
        capturePlayback() {
            const player = this.player;
            if (!player || !this.videoId) return null;
            this.saveProgress();
            const state = player.state();
            return {
                time: player.isFallback ? 0 : player.currentTime(),
                playing: player.isFallback || state === ns.PLAYER_STATES.PLAYING || state === ns.PLAYER_STATES.BUFFERING
            };
        },

        restorePlayback({ time, playing }) {
            this.ensurePlayer(time, { autoplay: playing });
        },

        syncMiniToggle(state) {
            // Sahne başka sekmedeyken `body`'deki yuvadadır; düğme sahnenin içinden aranır.
            const button = this.stage?.querySelector('.videos-mini-toggle');
            if (!button) return;
            const playing = state === ns.PLAYER_STATES.PLAYING || state === ns.PLAYER_STATES.BUFFERING;
            button.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
            button.querySelector('i').className = playing ? 'fa-solid fa-pause' : 'fa-solid fa-play';
        },

        // Sekmeden çıkılınca görünüm DOM'dan kalkar (iframe zaten durur); yalnız sayaçlar bırakılır.
        suspend() {
            this.active = false;
            this.closeInfoSheet();
            ns.comments.closeSheet();
            this.hideAutonext();
            this.relatedObserver?.disconnect();
            this.stopProgressTimer();
        },

        leavePlayback() {
            this.saveProgress();
            this.stopProgressTimer();
            try {
                this.player?.pause();
            } catch (_error) {
                // Oynatıcı henüz hazır değil.
            }
        },

        renderSkeleton() {
            // Görünmez boşluk karakteri başlık yer tutucusuna gerçek başlığın satır yüksekliğini verir.
            this.title.textContent = ' ';
            this.title.classList.add('is-skeleton');
            this.meta.textContent = '';
            // Video henüz bilinmiyorken kanal satırı ve eylemler yer tutucu hap/daire olarak görünür.
            const skel = '<span class="videos-watch-skel" aria-hidden="true"></span>';
            this.channel.innerHTML = '<span class="videos-watch-skel is-avatar" aria-hidden="true"></span><span class="videos-watch-skel is-pill" aria-hidden="true"></span>';
            this.actions.innerHTML = skel.repeat(4);
            if (this.description) this.description.hidden = true;
            // Telefondaki bilgi satırı da yer tutucuyla yerini korur; bilgi gelince bilgi kabı (ve altındaki
            // "Sıradaki" paneli) yükseklik değiştirip kaymaz.
            if (this.summaryText) this.summaryText.innerHTML = '<span class="videos-watch-skel is-line" aria-hidden="true"></span>';
            if (this.summary) {
                this.summary.classList.add('is-skeleton');
                this.summary.hidden = false;
            }
        },

        // YouTube mobil izleme sayfasına benzer (açık tema): başlık; "Kanal  49 Mn görüntüleme  3 gün önce"
        // satırı; solda kanal avatarı + "Abone ol" düğmesi, sağda yalnız simgeli eylemler.
        renderInfo(video) {
            if (!video) return;
            if (this.title.classList.contains('is-skeleton')) ns.markRevealing(this.title.parentElement);
            this.title.classList.remove('is-skeleton');
            this.title.textContent = video.title;
            // Kanal adı ve abone sayısı alttaki kanal satırındadır; üst satır yalnız hata iletisi için kullanılır.
            this.meta.textContent = '';
            const channelInfo = ns.channels.get(video.channelId);
            const subscribers = ns.formatSubscribers(channelInfo?.subscribers);
            this.channel.innerHTML = `<button type="button" class="videos-watch-avatar" data-channel-filter="${ns.escape(video.channelId)}" aria-label="${ns.escape(video.channelName)} kanalının videoları">
                    ${ns.avatarHtml(video.channelId, video.channelName, 'videos-avatar-md')}
                </button>
                <button type="button" class="videos-watch-channel-info" data-channel-filter="${ns.escape(video.channelId)}">
                    <span class="videos-watch-channel-name">${ns.escape(channelInfo?.name || video.channelName)}</span>
                    ${subscribers ? `<span class="videos-watch-channel-subs">${ns.escape(subscribers)}</span>` : ''}
                </button>
                ${ns.subscribeButtonHtml(video.channelId)}`;
            // Geniş ekranda beğen + beğenme tek gri hapta (aralarında çizgi), diğerleri gri yuvarlak düğmelerdir.
            const likeCount = Number.isFinite(video.likes) ? ns.formatViewsCompact(video.likes) : '';
            this.actions.innerHTML = [
                `<div class="videos-watch-reaction">${[
                    ns.iconButtonHtml({ action: 'like', ...ns.LIKE_ICONS, label: 'Beğen', active: ns.store.isLiked(video.id), videoId: video.id, text: likeCount, textClass: 'videos-watch-like-count' }),
                    ns.iconButtonHtml({ action: 'dislike', ...ns.DISLIKE_ICONS, label: 'Beğenme', active: ns.store.isDisliked(video.id), videoId: video.id })
                ].join('')}</div>`,
                ns.iconButtonHtml({ action: 'share', icon: 'fa-solid fa-share', label: 'Paylaş', videoId: video.id }),
                ns.iconButtonHtml({ action: 'save', ...ns.SAVE_ICONS, label: 'Kaydet', active: ns.store.isSaved(video.id), videoId: video.id }),
                ns.iconButtonHtml({ action: 'menu', icon: 'fa-solid fa-ellipsis', label: 'Diğer seçenekler', videoId: video.id })
            ].join('');
            this.renderSummary(video);
            this.renderDescription(video);
            if (this.infoSheet && !this.infoSheet.hidden) this.renderInfoSheet(video);
            requestAnimationFrame(() => this.syncFades());
            document.fonts?.ready?.then(() => this.syncFades());
        },

        // Telefonda başlığın altındaki tek satır: "@kanal  382 beğeni  7,4 B görüntüleme  1 gün önce"; sığmayan
        // sağ kısım soluklaşır, "daha fazla bilgi" sağda sabit kalır ve açıklama kutusunu açar.
        renderSummary(video) {
            if (!this.summary || !this.summaryText) return;
            const parts = [
                ns.channelHandleLabel(video.channelId, video.channelName),
                ns.formatLikes(video.likes),
                ns.formatViews(video.views),
                ns.formatRelativeDate(video.publishedAt)
            ].filter(Boolean);
            this.summaryText.innerHTML = parts.map((part, index) => `<span${index === 0 ? ' class="videos-watch-summary-channel"' : ''}>${ns.escape(part)}</span>`).join('');
            this.summary.classList.remove('is-skeleton');
            this.summary.hidden = false;
        },

        // ---------- Video bilgileri alt sayfası (telefon) ----------

        // Başlık, kanal, üç sayı (beğeni / görüntüleme / yıl + gün) ve açıklamanın tamamı; başlık satırından
        // aşağı çekince ya da ✕ / Esc ile kapanır. Konumu yapışkan oynatıcının altından başlar (yorum sayfası gibi).
        ensureInfoSheet() {
            if (this.infoSheet) return;
            const sheet = document.createElement('div');
            sheet.className = 'videos-info-sheet';
            sheet.hidden = true;
            sheet.setAttribute('role', 'dialog');
            sheet.setAttribute('aria-label', 'Video bilgileri');
            sheet.innerHTML = `<div class="videos-info-sheet-panel">
                <div class="videos-info-sheet-head">
                    <h2 class="videos-info-sheet-title"></h2>
                    <button type="button" class="videos-info-sheet-close" aria-label="Kapat"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </div>
                <div class="videos-info-sheet-body"></div>
            </div>`;
            document.body.appendChild(sheet);
            this.infoSheet = sheet;
            sheet.querySelector('.videos-info-sheet-close').addEventListener('click', () => this.closeInfoSheet());
            // Sayfa gövdede olduğundan kanal bağlantısı sayfadaki avatar düğmesine yönlendirilir (kanalın videoları açılır).
            sheet.addEventListener('click', event => {
                if (!event.target.closest('.videos-info-sheet-channel')) return;
                this.closeInfoSheet();
                this.channel?.querySelector('[data-channel-filter]')?.click();
            });
            document.addEventListener('keydown', event => {
                if (event.key === 'Escape' && !sheet.hidden) this.closeInfoSheet();
            });
            this.bindInfoSheetDrag(sheet);
        },

        bindInfoSheetDrag(sheet) {
            const head = sheet.querySelector('.videos-info-sheet-head');
            let drag = null;
            head.addEventListener('pointerdown', event => {
                if (drag || event.target.closest('button') || (event.pointerType === 'mouse' && event.button !== 0)) return;
                drag = { id: event.pointerId, startY: event.clientY, startTime: event.timeStamp, offset: 0, lastY: event.clientY, lastTime: event.timeStamp };
                head.setPointerCapture?.(event.pointerId);
                sheet.classList.add('is-dragging');
            });
            head.addEventListener('pointermove', event => {
                if (!drag || event.pointerId !== drag.id) return;
                drag.offset = Math.max(0, event.clientY - drag.startY);
                drag.lastY = event.clientY;
                drag.lastTime = event.timeStamp;
                sheet.style.transform = `translateY(${drag.offset}px)`;
            });
            const finish = event => {
                if (!drag || event.pointerId !== drag.id) return;
                const { offset, startY, startTime, lastY, lastTime } = drag;
                drag = null;
                sheet.classList.remove('is-dragging');
                const velocity = (lastY - startY) / Math.max(1, lastTime - startTime);
                if (event.type !== 'pointercancel' && (offset > sheet.offsetHeight * 0.25 || velocity > 0.6)) {
                    sheet.style.transform = 'translateY(100%)';
                    window.setTimeout(() => this.closeInfoSheet(), 200);
                } else {
                    sheet.style.transform = '';
                }
            };
            head.addEventListener('pointerup', finish);
            head.addEventListener('pointercancel', finish);
        },

        positionInfoSheet() {
            if (!this.infoSheet || this.infoSheet.hidden) return;
            const bottom = this.stage?.getBoundingClientRect().bottom || 0;
            this.infoSheet.style.setProperty('--sheet-top', bottom > 0 ? `${Math.round(bottom)}px` : '30dvh');
        },

        renderInfoSheet(video) {
            if (!this.infoSheet || !video) return;
            this.infoSheet.querySelector('.videos-info-sheet-title').textContent = video.title;
            const published = video.publishedAt ? new Date(video.publishedAt) : null;
            const validDate = published && !Number.isNaN(published.getTime());
            const stats = [];
            if (Number.isFinite(video.likes)) stats.push([ns.formatViewsCompact(video.likes), 'Beğeni sayısı']);
            stats.push([ns.formatViewsCompact(video.views), 'Görüntüleme']);
            if (validDate) stats.push([String(published.getFullYear()), published.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })]);
            let description = '';
            if (typeof video.description === 'string') {
                description = video.description
                    ? `<p class="videos-info-sheet-description">${linkifyDescription(video.description)}</p>`
                    : '<p class="videos-info-sheet-description is-empty">Bu videoda açıklama mevcut değil.</p>';
            }
            this.infoSheet.querySelector('.videos-info-sheet-body').innerHTML = `<button type="button" class="videos-info-sheet-channel" data-channel-filter="${ns.escape(video.channelId)}">
                    ${ns.avatarHtml(video.channelId, video.channelName, 'videos-avatar-md')}
                    <span>${ns.escape(ns.channels.get(video.channelId)?.name || video.channelName)}</span>
                </button>
                <div class="videos-info-sheet-stats">${stats.map(([value, label]) => `<div><strong>${ns.escape(value)}</strong><span>${ns.escape(label)}</span></div>`).join('')}</div>
                ${description}`;
        },

        openInfoSheet() {
            if (!this.video) return;
            this.ensureInfoSheet();
            this.renderInfoSheet(this.video);
            const wasHidden = this.infoSheet.hidden;
            this.infoSheet.hidden = false;
            this.positionInfoSheet();
            if (wasHidden) {
                window.requestAnimationFrame(() => this.infoSheet?.classList.add('is-open'));
                this.infoSheet.querySelector('.videos-info-sheet-close').focus({ preventScroll: true });
            }
        },

        closeInfoSheet() {
            if (!this.infoSheet || this.infoSheet.hidden) return;
            this.infoSheet.classList.remove('is-open', 'is-dragging');
            this.infoSheet.style.transform = '';
            this.infoSheet.hidden = true;
        },

        // Başlık ve bilgi satırı sığmıyorsa sağ kenarları soluklaşır (üç nokta yerine); yalnız taşınca açılır.
        syncFades() {
            [this.title, this.summaryText].forEach(element => {
                if (!element) return;
                element.classList.toggle('is-faded', element.scrollWidth > element.clientWidth + 1);
            });
        },

        // Gri açıklama kutusu: "168 B görüntüleme  2 gün önce", altında açıklama (üç satıra kırpılı, "daha fazla"
        // ile açılır). Açıklama yalnız sunucu ayrıntısıyla gelir; akıştan bilinen videoda önce yalnız sayılar görünür.
        renderDescription(video) {
            if (!this.description || !video) return;
            const date = ns.formatRelativeDate(video.publishedAt);
            const stats = [ns.formatViews(video.views), date].filter(Boolean).map(ns.escape).join('&nbsp;&nbsp;');
            let body = '';
            if (typeof video.description === 'string') {
                if (!video.description) {
                    body = '<p class="videos-watch-description-text is-empty">Bu videoda açıklama mevcut değil.</p>';
                } else {
                    const open = this.descriptionOpen;
                    const toggle = descriptionNeedsToggle(video.description);
                    body = `<p class="videos-watch-description-text${toggle && !open ? ' is-clamped' : ''}">${linkifyDescription(video.description)}</p>
                        ${toggle ? `<button type="button" class="videos-watch-description-toggle" data-action="description-toggle" aria-expanded="${open}">${open ? 'daha az' : 'daha fazla'}</button>` : ''}`;
                }
            }
            this.description.innerHTML = `<p class="videos-watch-description-stats">${stats}</p>${body}`;
            this.description.classList.toggle('is-expandable', Boolean(this.description.querySelector('[data-action="description-toggle"]')));
            this.description.hidden = false;
        },

        renderRelated(videos) {
            const list = this.visibleRelated(videos);
            this.relatedVideos = list;
            list.forEach(video => this.relatedIds.add(video.id));
            // Liste boşsa bir şey gösterilmez; yeni öneriler yüklenemezse bitiş kartı gelir (`showRelatedEnd`).
            this.related.innerHTML = list.map(relatedEntryHtml).join('');
            // Ayrıntıdaki ilk liste kısadır; aşağı inildikçe en yeni videolardan devamı eklenir.
            this.moreHasMore = true;
            this.observeRelated();
        },

        // Mini oynatıcıdayken liste gizlenir; yeniden gösterilince satırların belirme animasyonu baştan oynamasın.
        settleRelated() {
            this.related?.querySelectorAll('.videos-related-item').forEach(item => item.classList.add('is-shown'));
        },

        visibleRelated(videos) {
            return (videos || []).filter(video => video
                && video.id !== this.videoId
                && !this.relatedIds.has(video.id)
                && (!ns.feed.channelIds.size || ns.feed.channelIds.has(video.channelId))
                && !ns.store.isDisliked(video.id)
                // Tamamen ya da kısmen izlenmiş (geçmişte kaydı olan) videolar "Sıradaki" listesine girmez.
                && !ns.store.isCompleted(video.id)
                && !ns.store.historyEntry(video.id)
                && (!ns.store.isHidden(video.channelId) || video.channelId === this.video?.channelId));
        },

        resetRelated() {
            this.relatedVideos = [];
            this.relatedIds = new Set();
            this.moreCursor = null;
            this.moreHasMore = false;
            this.moreLoading = false;
            this.relatedEpoch += 1;
            this.relatedObserver?.disconnect();
            this.setRelatedStatus('');
        },

        // Kanal seçimi değişince "Sıradaki" listesi seçili kanallara göre baştan kurulur (açık video kesilmez).
        async applyChannelSelection() {
            if (!this.active || !this.video || !this.related) return;
            this.resetRelated();
            this.related.innerHTML = '';
            this.moreHasMore = true;
            await this.loadMoreRelated();
        },

        // Liste sonuna gelindiğinde (yeni öneri kalmadığında) bitiş kartı bir kez eklenir.
        showRelatedEnd() {
            if (!this.related || this.related.querySelector('.videos-end')) return;
            this.related.insertAdjacentHTML('beforeend', relatedEndHtml());
        },

        setRelatedStatus(html) {
            if (!this.relatedStatus) return;
            this.relatedStatus.innerHTML = html;
            this.relatedStatus.hidden = !html;
        },

        // Liste sonundaki gözcü ekrana yaklaşınca yeni öneriler yüklenir.
        observeRelated() {
            if (!this.active || !this.moreHasMore || !this.relatedSentinel || !('IntersectionObserver' in window)) return;
            if (!this.relatedObserver) {
                this.relatedObserver = new IntersectionObserver(entries => {
                    if (entries.some(entry => entry.isIntersecting)) this.loadMoreRelated();
                }, { rootMargin: '500px 0px' });
            }
            this.relatedObserver.disconnect();
            this.relatedObserver.observe(this.relatedSentinel);
        },

        async loadMoreRelated() {
            if (this.moreLoading || !this.moreHasMore || !this.video) return;
            const sequence = this.sequence;
            const epoch = this.relatedEpoch;
            const stale = () => sequence !== this.sequence || epoch !== this.relatedEpoch;
            this.moreLoading = true;
            let failed = false;
            this.setRelatedStatus(relatedSkeletonHtml(3));
            try {
                let added = 0;
                let pages = 0;
                while (this.moreHasMore && added < MORE_MIN_PER_LOAD && pages < MORE_MAX_PAGES) {
                    const page = await ns.api.feed({
                        type: this.video.type === 'shorts' ? 'shorts' : 'video',
                        channelId: ns.feed.channelId,
                        before: this.moreCursor,
                        limit: MORE_PAGE_SIZE
                    });
                    if (stale()) return;
                    this.moreCursor = page.nextCursor;
                    this.moreHasMore = Boolean(page.hasMore && page.nextCursor);
                    added += this.appendRelated(page.videos);
                    pages += 1;
                }
            } catch (error) {
                if (stale()) return;
                console.warn('Yeni öneriler yüklenemedi:', error);
                this.moreHasMore = false;
                failed = true;
            } finally {
                if (!stale()) {
                    this.moreLoading = false;
                    this.setRelatedStatus('');
                    if (!this.moreHasMore && !failed) this.showRelatedEnd();
                    // Gözcü hâlâ ekrana yakınsa (kısa liste) bir sonraki sayfa için yeniden izlenir.
                    this.observeRelated();
                }
            }
        },

        appendRelated(videos) {
            const fresh = ns.mixFresh(this.visibleRelated(videos));
            if (!fresh.length) return 0;
            this.related.querySelector('.videos-end')?.remove();
            fresh.forEach(video => this.relatedIds.add(video.id));
            this.relatedVideos.push(...fresh);
            this.related.insertAdjacentHTML('beforeend', fresh.map(relatedEntryHtml).join(''));
            return fresh.length;
        },

        refreshState() {
            if (this.video) this.renderInfo(this.video);
        },

        // "Bu kanalı önerme": kanalın "Sıradaki" listesindeki videoları kaldırılır (açık videonun kanalı hariç).
        dropChannel(channelId) {
            if (!channelId || !this.related || channelId === this.video?.channelId) return;
            this.relatedVideos = (this.relatedVideos || []).filter(video => video.channelId !== channelId);
            this.related.querySelectorAll('.videos-row').forEach(row => {
                const id = row.dataset.openVideo || row.dataset.openShort;
                if (ns.videos.get(id)?.channelId === channelId) (row.closest('.videos-related-item') || row).remove();
            });
        },

        showNotFound() {
            this.title.classList.remove('is-skeleton');
            this.title.textContent = 'Video bulunamadı';
            this.meta.textContent = 'Video kaldırılmış ya da bağlantı hatalı olabilir.';
            this.channel.innerHTML = `<a class="videos-pill" href="${ns.TAB_PATH}" data-section-link="feed">Videolara dön</a>`;
            this.actions.innerHTML = '';
            if (this.description) this.description.hidden = true;
            if (this.summary) {
                this.summary.classList.remove('is-skeleton');
                this.summary.hidden = true;
            }
            this.showMessage('Bu video bulunamadı.');
            this.leavePlayback();
        },

        showMessage(text, video = null) {
            this.message.innerHTML = `<p>${ns.escape(text)}</p>${video ? `<a class="videos-pill" href="${ns.escape(ns.youtubeUrl(video))}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-youtube" aria-hidden="true"></i> YouTube'da izle</a>` : ''}`;
            this.message.hidden = false;
        },

        hideMessage() {
            this.message.hidden = true;
            this.message.innerHTML = '';
        },

        async ensurePlayer(start = 0, { autoplay = true } = {}) {
            const videoId = this.videoId;
            if (!videoId) return;
            const resumeAt = start || ns.store.resumePosition(videoId);
            if (!this.playerPromise) {
                const promise = ns.createPlayer(this.playerHost, {
                    videoId,
                    autoplay,
                    controls: true,
                    start: resumeAt,
                    title: 'Video oynatıcı',
                    onState: state => this.onState(state),
                    onError: code => this.onError(code)
                });
                this.playerPromise = promise;
                try {
                    const player = await promise;
                    // Beklerken sekmeden çıkıldıysa (oynatıcılar atıldıysa) bu oynatıcı da kaldırılır.
                    if (this.playerPromise !== promise) {
                        player.destroy();
                        return;
                    }
                    this.player = player;
                    if (!this.active) player.pause();
                    else if (player.videoId() !== this.videoId) player.load(this.videoId, { start: ns.store.resumePosition(this.videoId) });
                    else if (player.isFallback) this.recordStart();
                } catch (error) {
                    if (this.playerPromise === promise) this.playerPromise = null;
                    console.warn('Oynatıcı açılamadı:', error);
                    this.showMessage('Oynatıcı açılamadı.', this.video);
                }
                return;
            }
            const player = await this.playerPromise.catch(() => null);
            if (!player || this.player !== player || this.videoId !== videoId || !this.active) return;
            if (player.videoId() !== videoId) {
                player.load(videoId, { start: resumeAt });
                if (player.isFallback) this.recordStart();
            } else if (player.state() !== ns.PLAYER_STATES.PLAYING) {
                player.play();
            }
        },

        // Sekmeden çıkılınca görünüm DOM'dan kaldırılır ve iframe kopar; dönüşte yeniden oluşturulur.
        disposePlayer() {
            this.hideAutonext();
            this.stopProgressTimer();
            const player = this.player;
            this.player = null;
            this.playerPromise = null;
            this.recordedThisView = false;
            player?.destroy();
            this.playerHost.replaceChildren();
        },

        onState(state) {
            if (!this.player || this.player.videoId() !== this.videoId) return;
            const STATES = ns.PLAYER_STATES;
            this.syncMiniToggle(state);
            ns.pullMinimize.sync();
            if (state === STATES.PLAYING) {
                this.hideMessage();
                // Kullanıcı videoyu yeniden başlattı / geri sardı: geri sayım iptal edilir.
                this.hideAutonext();
                if (!this.active) {
                    this.player.pause();
                    return;
                }
                stopTefekkurMedia();
                this.recordStart();
                this.startProgressTimer();
            } else if (state === STATES.PAUSED || state === STATES.BUFFERING) {
                this.saveProgress();
                if (state === STATES.PAUSED) this.stopProgressTimer();
            } else if (state === STATES.ENDED) {
                this.stopProgressTimer();
                if (this.video) ns.store.markCompleted(this.video);
                this.showAutonext();
            }
        },

        onError(code) {
            this.stopProgressTimer();
            this.showMessage(ns.playerErrorMessage(code), this.video || { id: this.videoId, type: 'video' });
        },

        // Oynatma başlayınca video geçmişe eklenir.
        recordStart() {
            if (this.recordedThisView || !this.video) return;
            this.recordedThisView = true;
            const position = this.player && !this.player.isFallback ? this.player.currentTime() : 0;
            ns.store.recordProgress(this.video, position, this.player?.duration() || this.video.duration);
        },

        saveProgress() {
            if (!this.player || this.player.isFallback || !this.video || !this.recordedThisView) return;
            if (this.player.videoId() !== this.video.id) return;
            const position = this.player.currentTime();
            if (position > 0) ns.store.recordProgress(this.video, position, this.player.duration() || this.video.duration);
        },

        startProgressTimer() {
            this.stopProgressTimer();
            let ticks = 0;
            this.progressTimer = window.setInterval(() => {
                ticks += 1;
                // Kaydetme birkaç saniyede bir yapılır; 5. saniyeye ulaşılınca hemen "izlendi" işlenir.
                const reachedWatched = Boolean(this.player && !this.player.isFallback && this.video)
                    && this.player.currentTime() >= ns.store.WATCHED_SECONDS && !ns.store.isCompleted(this.video.id);
                if (reachedWatched || ticks % PROGRESS_SAVE_EVERY === 0) this.saveProgress();
            }, PROGRESS_TICK_MS);
        },

        stopProgressTimer() {
            window.clearInterval(this.progressTimer);
            this.progressTimer = null;
        }
    };

    ns.watch = watch;
})();

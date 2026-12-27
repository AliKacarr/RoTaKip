// ==================== Videolar: ortak çekirdek ====================
// Videolar sekmesi üç bölümden oluşur: önizlemeli video akışı, dikey Shorts akışı ve cihazda
// saklanan Hesabım. Bu dosya bölümlerin paylaştığı ad alanını (window.RoTaKipVideos),
// biçimlendiricileri, kart parçalarını ve API istemcisini tanımlar.

(function () {
    const ns = window.RoTaKipVideos = window.RoTaKipVideos || {};

    ns.TAB_PATH = '/videolar';
    ns.HISTORY_MARKER = 'rotakipVideos';

    // ---------- Ortam ----------

    ns.prefersReducedMotion = function prefersReducedMotion() {
        return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    };

    // Kayıt bırakan işlemler (abone ol, beğen, kaydet, yorum…) hesap ister: girişsizse giriş kapısı
    // işleme özel açıklamayla açılır ve false döner (shared/auth-gate.js).
    ns.signedInFor = function signedInFor(action) {
        return window.RoTaKipAuthGate?.requireAccount?.(action) !== false;
    };

    ns.connectionAllowsPreparation = function connectionAllowsPreparation() {
        const connection = navigator.connection;
        if (!connection) return true;
        return !connection.saveData && !['slow-2g', '2g'].includes(connection.effectiveType);
    };

    ns.isTouchDevice = function isTouchDevice() {
        return Boolean(window.matchMedia && window.matchMedia('(hover: none)').matches);
    };

    ns.idle = function idle(callback, timeout = 2000) {
        if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout });
        else window.setTimeout(callback, 600);
    };

    // ---------- Biçimlendirme ----------

    ns.escape = function escape(value) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(value);
        return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'
        })[character]);
    };

    const compactNumber = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
    const relativeTime = new Intl.RelativeTimeFormat('tr', { numeric: 'always' });
    const RELATIVE_UNITS = [
        ['year', 365 * 24 * 3600],
        ['month', 30 * 24 * 3600],
        ['week', 7 * 24 * 3600],
        ['day', 24 * 3600],
        ['hour', 3600],
        ['minute', 60]
    ];

    // Yalnız sayı ("598", "5,3 B"); satırlarda "görüntüleme" yazısı yerine oynat simgesi kullanılır.
    ns.formatViewCount = function formatViewCount(views) {
        return compactNumber.format(Number(views) || 0);
    };

    ns.formatViews = function formatViews(views) {
        const value = Number(views) || 0;
        return `${compactNumber.format(value)} görüntüleme`;
    };

    // Kanal abone sayısı: "858 B abone", "1,84 Mn abone" (iki ondalık); sayı bilinmiyorsa boş döner.
    const subscriberNumber = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 2 });
    ns.formatSubscribers = function formatSubscribers(count) {
        if (!Number.isFinite(count) || count < 0) return '';
        return `${subscriberNumber.format(count)} abone`;
    };

    ns.formatLikes = function formatLikes(count) {
        if (!Number.isFinite(count) || count < 0) return '';
        return `${compactNumber.format(count)} beğeni`;
    };

    // Kart alt satırı için kısa biçim: yalnızca sayı ("466 B", "1,2 Mn").
    ns.formatViewsCompact = function formatViewsCompact(views) {
        return compactNumber.format(Number(views) || 0);
    };

    ns.formatRelativeDate = function formatRelativeDate(isoDate) {
        const time = Date.parse(isoDate || '');
        if (!Number.isFinite(time)) return '';
        const seconds = Math.round((time - Date.now()) / 1000);
        for (const [unit, size] of RELATIVE_UNITS) {
            if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
        }
        return 'az önce';
    };

    ns.formatDuration = function formatDuration(totalSeconds) {
        const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const rest = String(seconds % 60).padStart(2, '0');
        return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
    };

    ns.formatMeta = function formatMeta(video) {
        return [ns.formatViews(video.views), ns.formatRelativeDate(video.publishedAt)].filter(Boolean).join(' · ');
    };

    // ---------- Adresler ----------

    const VIDEO_ID_PATTERN = /^[\w-]{11}$/;
    ns.isVideoId = value => typeof value === 'string' && VIDEO_ID_PATTERN.test(value);

    ns.thumbnailUrl = function thumbnailUrl(videoId, quality = 'hqdefault') {
        return ns.isVideoId(videoId) ? `https://i.ytimg.com/vi/${videoId}/${quality}.jpg` : '';
    };

    ns.watchUrl = videoId => `${ns.TAB_PATH}?izle=${encodeURIComponent(videoId)}`;
    ns.shortsUrl = videoId => `${ns.TAB_PATH}?bolum=shorts${videoId ? `&v=${encodeURIComponent(videoId)}` : ''}`;
    ns.itemUrl = video => (video.type === 'shorts' ? ns.shortsUrl(video.id) : ns.watchUrl(video.id));
    ns.youtubeUrl = video => (video.type === 'shorts'
        ? `https://www.youtube.com/shorts/${encodeURIComponent(video.id)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`);

    // Kanal logoları yalnızca YouTube'un görsel sunucularından kabul edilir.
    ns.safeLogoUrl = function safeLogoUrl(value) {
        if (typeof value !== 'string' || !value) return '';
        try {
            const url = new URL(value);
            const host = url.hostname.toLowerCase();
            const allowed = url.protocol === 'https:'
                && (host.endsWith('.ggpht.com') || host.endsWith('.googleusercontent.com') || host.endsWith('.ytimg.com'));
            return allowed ? url.href : '';
        } catch (_error) {
            return '';
        }
    };

    // ---------- Video verisi ----------

    // Tüm listelerden gelen videolar kimliğe göre tutulur; izleme sayfası akıştan açılınca beklemeden çizilir.
    ns.videos = new Map();
    ns.channels = new Map();

    ns.rememberVideos = function rememberVideos(videos) {
        (videos || []).forEach(video => {
            if (video && ns.isVideoId(video.id)) ns.videos.set(video.id, video);
        });
        return videos || [];
    };

    // Listeler önce izlenmemişleri, sonra izlenmişleri (kendi sıralarını koruyarak) gösterir.
    ns.unwatchedFirst = function unwatchedFirst(videos) {
        const list = (videos || []).filter(Boolean);
        return [
            ...list.filter(video => !ns.store?.isCompleted(video.id)),
            ...list.filter(video => ns.store?.isCompleted(video.id))
        ];
    };

    // Listeler en yeniden eskiye gelir; izlenmemiş olduğu için en yeni videolar hep en üstte kalmasın diye
    // bir sayfadaki en yeni üçte biri ("taze") kalan eskilerle karıştırılır: sıralamanın yaklaşık %40'ı
    // taze videolardır. Tazeler ve eskiler kendi içlerinde rastgele sıralanır; böylece her hazırlıkta
    // (sayfa açılışı, bölümler arası dönüş) sıra değişir. Üst sıra taze değil eski bir videoyla başlar
    // (örüntü: eski, taze, eski, taze, eski, eski, taze, ...).
    const FRESH_MIX_RATIO = 0.4;
    const FRESH_MIX_BUCKET = 1 / 3;
    const FRESH_MIX_MIN_ITEMS = 4;

    function shuffled(items) {
        const copy = items.slice();
        for (let index = copy.length - 1; index > 0; index -= 1) {
            const swap = Math.floor(Math.random() * (index + 1));
            [copy[index], copy[swap]] = [copy[swap], copy[index]];
        }
        return copy;
    }

    ns.mixFresh = function mixFresh(videos) {
        const list = (videos || []).filter(Boolean);
        if (list.length < FRESH_MIX_MIN_ITEMS) return list;
        const freshCount = Math.max(1, Math.round(list.length * FRESH_MIX_BUCKET));
        const fresh = shuffled(list.slice(0, freshCount));
        const aged = shuffled(list.slice(freshCount));
        const mixed = [];
        let freshIndex = 0;
        let agedIndex = 0;
        for (let slot = 0; slot < list.length; slot += 1) {
            const wantFresh = Math.floor((slot + 1) * FRESH_MIX_RATIO + 0.5) > Math.floor(slot * FRESH_MIX_RATIO + 0.5);
            const takeFresh = (wantFresh && freshIndex < fresh.length) || agedIndex >= aged.length;
            mixed.push(takeFresh ? fresh[freshIndex++] : aged[agedIndex++]);
        }
        return mixed;
    };

    ns.rememberChannels = function rememberChannels(channels) {
        if (!Array.isArray(channels) || !channels.length) return;
        ns.channels = new Map(channels.map(channel => [channel.id, channel]));
    };

    // Kitaplıkta saklanan küçük video özeti (sunucuya gitmeden listeleri çizebilmek için).
    ns.snapshot = function snapshot(video) {
        return {
            id: video.id,
            title: String(video.title || '').slice(0, 200),
            channelId: video.channelId || '',
            channelName: String(video.channelName || '').slice(0, 100),
            duration: Number(video.duration) || 0,
            type: video.type === 'shorts' ? 'shorts' : 'video',
            publishedAt: video.publishedAt || null,
            views: Number(video.views) || 0
        };
    };

    // ---------- Parçalar ----------

    function channelHue(id) {
        let hash = 0;
        for (const character of String(id || '')) hash = ((hash * 31) + character.charCodeAt(0)) >>> 0;
        return hash % 360;
    }

    // Kart ve listelerde kanal için `video_channels.kanalHandle` (@kullanici) gösterilir; kanal listesi
    // henüz yüklenmediyse ya da kayıtta handle yoksa kanal adına dönülür.
    ns.channelHandleLabel = function channelHandleLabel(channelId, channelName) {
        const handle = String(ns.channels.get(channelId)?.handle || '').trim();
        return handle || String(channelName || '').trim();
    };

    // Küçük resimler ve kanal resimleri inene kadar görünmez (kutuları boş durur), inince yalnız saydamlıkla açılır.
    ns.fadeClass = src => window.photoFadeClass(src);

    // Yer tutucuların yerine gelen içerik yumuşakça açılsın diye kaba kısa süre `is-revealing` verilir (videos-base.css).
    // Efekt bitince sınıf kalkar: içerik art arda çizilirse açılış kesilmez, sonraki çizimlerde de tekrarlanmaz.
    const REVEAL_CLASS_MS = 600;
    ns.markRevealing = function markRevealing(container) {
        container.classList.add('is-revealing');
        window.setTimeout(() => container.classList.remove('is-revealing'), REVEAL_CLASS_MS);
    };

    ns.avatarHtml = function avatarHtml(channelId, channelName, className = '') {
        const channel = ns.channels.get(channelId);
        const name = (channel?.name || channelName || '').trim();
        const logo = ns.safeLogoUrl(channel?.logo);
        const initial = ns.escape((name.replace(/^[^\p{L}\p{N}]+/u, '').charAt(0) || '?').toLocaleUpperCase('tr'));
        const classes = `videos-avatar ${className}`.trim();
        if (logo) {
            return `<span class="${classes}" aria-hidden="true"><img class="${ns.fadeClass(logo)}" src="${ns.escape(logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()"><span class="videos-avatar-initial">${initial}</span></span>`;
        }
        return `<span class="${classes}" aria-hidden="true" style="--avatar-hue:${channelHue(channelId)}"><span class="videos-avatar-initial">${initial}</span></span>`;
    };

    // Kanal dışı kişiler (yorum yazarları) için avatar: güvenli resim varsa o, yoksa kimlikten renk tonlu baş harf.
    ns.personAvatarHtml = function personAvatarHtml({ seed, name, image = '', className = '' }) {
        const initial = ns.escape((String(name || '').replace(/^[^\p{L}\p{N}]+/u, '').charAt(0) || '?').toLocaleUpperCase('tr'));
        const classes = `videos-avatar ${className}`.trim();
        const logo = ns.safeLogoUrl(image);
        const img = logo ? `<img class="${ns.fadeClass(logo)}" src="${ns.escape(logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
        return `<span class="${classes}" aria-hidden="true" style="--avatar-hue:${channelHue(seed || name)}">${img}<span class="videos-avatar-initial">${initial}</span></span>`;
    };

    ns.durationBadgeHtml = function durationBadgeHtml(video) {
        if (video.isLive || !video.duration) return '<span class="videos-badge videos-badge-live">YAYIN</span>';
        return `<span class="videos-badge">${ns.formatDuration(video.duration)}</span>`;
    };

    ns.progressHtml = function progressHtml(videoId) {
        const ratio = ns.store?.progressRatio(videoId) || 0;
        if (ratio < 0.02) return '';
        return `<span class="videos-progress" aria-hidden="true"><span style="width:${Math.min(100, Math.round(ratio * 100))}%"></span></span>`;
    };

    ns.iconButtonHtml = function iconButtonHtml({ action, icon, activeIcon, label, active = false, videoId, text = '', textClass = '' }) {
        const iconClass = active && activeIcon ? activeIcon : icon;
        return `<button type="button" class="videos-icon-button${active ? ' is-active' : ''}" data-action="${action}" data-video-id="${ns.escape(videoId)}" aria-label="${ns.escape(label)}" aria-pressed="${active ? 'true' : 'false'}" data-icon="${icon}" data-active-icon="${activeIcon || icon}"><i class="${iconClass}" aria-hidden="true"></i>${text ? `<span${textClass ? ` class="${textClass}"` : ''}>${ns.escape(text)}</span>` : ''}</button>`;
    };

    ns.LIKE_ICONS = { icon: 'fa-regular fa-thumbs-up', activeIcon: 'fa-solid fa-thumbs-up' };
    ns.DISLIKE_ICONS = { icon: 'fa-regular fa-thumbs-down', activeIcon: 'fa-solid fa-thumbs-down' };
    ns.SHORT_LIKE_ICONS = { icon: 'fa-regular fa-heart', activeIcon: 'fa-solid fa-heart' };
    ns.SAVE_ICONS ={ icon: 'fa-regular fa-bookmark', activeIcon: 'fa-solid fa-bookmark' };

    // Beğen / kaydet düğmelerinin görünümü tek yerden güncellenir (aynı video birden çok listede olabilir).
    ns.syncActionButtons = function syncActionButtons(root) {
        if (!root || !ns.store) return;
        const isActive = { like: ns.store.isLiked, dislike: ns.store.isDisliked, save: ns.store.isSaved };
        root.querySelectorAll('[data-action="like"], [data-action="dislike"], [data-action="save"]').forEach(button => {
            const id = button.dataset.videoId;
            const active = isActive[button.dataset.action](id);
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
            const icon = button.querySelector('i');
            if (icon) icon.className = active ? button.dataset.activeIcon : button.dataset.icon;
            // Beğen düğmesindeki sayı etiket değildir (YouTube beğeni sayısı); yalnız metin etiketleri güncellenir.
            const label = button.querySelector('span:not(.videos-watch-like-count):not(.videos-short-count)');
            if (label && button.dataset.action === 'save') label.textContent = active ? 'Kaydedildi' : 'Kaydet';
            if (label && button.dataset.action === 'like') label.textContent = active ? 'Beğenildi' : 'Beğen';
            // Shorts: kalbin altında toplam beğeni (YouTube sayısı + kendi beğenim).
            const likeCount = button.dataset.action === 'like' ? button.querySelector('.videos-short-count') : null;
            if (likeCount) likeCount.textContent = ns.formatViewsCompact((Number(button.dataset.baseLikes) || 0) + (active ? 1 : 0));
        });
        // Shorts (mobil): Kaydet'in altında kaydettiğim toplam short sayısı.
        const savedShorts = ns.formatViewsCompact(ns.store.saved().filter(item => item.type === 'shorts').length);
        root.querySelectorAll('.videos-short-save-total').forEach(element => {
            element.textContent = savedShorts;
        });
    };

    // ---------- API ----------

    async function getJson(url, { signal } = {}) {
        const response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
        let body = null;
        try {
            body = await response.json();
        } catch (_error) {
            body = null;
        }
        if (!response.ok || !body?.success) {
            const error = new Error(body?.message || `Videolar yüklenemedi (${response.status})`);
            error.status = response.status;
            throw error;
        }
        return body;
    }

    // Yorum uçları: yazar anahtarı (varsa) yalnız `X-Comment-Token` başlığında gönderilir.
    async function requestJson(url, { method = 'GET', body = undefined, token = null } = {}) {
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (token) headers['X-Comment-Token'] = token;
        const response = await fetch(url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store'
        });
        let payload = null;
        try {
            payload = await response.json();
        } catch (_error) {
            payload = null;
        }
        if (!response.ok || !payload?.success) {
            const error = new Error(payload?.message || `İstek tamamlanamadı (${response.status})`);
            error.status = response.status;
            error.reason = payload?.reason || '';
            throw error;
        }
        return payload;
    }

    const commentToken = () => ns.store?.commentAuthor()?.token || null;
    const commentsUrl = videoId => `/api/videos/${encodeURIComponent(videoId)}/comments`;

    const homeRequests = new Map();
    const detailRequests = new Map();

    // Akış istekleri önerilmeyen kanalları (`exclude`) dışarıda bırakır; abone olunan kanallar
    // (`include`) varsa sunucu sayfanın çoğunu onlardan doldurur. Kanal seçiliyse ikisi de gönderilmez.
    function currentFilter() {
        return ns.store?.feedFilter() || { exclude: '', include: '', key: '|' };
    }

    function setFilterParams(params, filter) {
        if (filter.exclude) params.set('exclude', filter.exclude);
        if (filter.include) params.set('include', filter.include);
    }

    ns.api = {
        home(filter = currentFilter()) {
            if (homeRequests.has(filter.key)) return homeRequests.get(filter.key);
            const params = new URLSearchParams();
            setFilterParams(params, filter);
            const query = params.toString();
            const request = getJson(`/api/videos/home${query ? `?${query}` : ''}`).then(body => {
                ns.rememberChannels(body.channels);
                ns.rememberVideos(body.videos?.videos);
                ns.rememberVideos(body.shorts?.videos);
                return body;
            });
            homeRequests.set(filter.key, request);
            request.catch(() => homeRequests.delete(filter.key));
            return request;
        },
        forgetHome() {
            homeRequests.clear();
        },
        // channelId: seçili kanal ya da kanallar (virgülle; ns.feed.channelId); boşsa genel akış.
        // sort (yalnız kanal seçiliyken): 'yeni' (varsayılan) | 'populer' | 'eski'.
        async feed({ type, before, channelId = '', sort = '', limit = 12 }) {
            const params = new URLSearchParams({ type, limit: String(limit) });
            if (before) params.set('before', before);
            if (channelId) {
                params.set('channel', channelId);
                if (sort && sort !== 'yeni') params.set('sort', sort);
            } else setFilterParams(params, currentFilter());
            const body = await getJson(`/api/videos/feed?${params.toString()}`);
            ns.rememberVideos(body.videos);
            return body;
        },
        detail(videoId) {
            if (!ns.isVideoId(videoId)) return Promise.reject(new Error('Geçersiz video'));
            if (detailRequests.has(videoId)) return detailRequests.get(videoId);
            const request = getJson(`/api/videos/${encodeURIComponent(videoId)}`).then(body => {
                ns.rememberVideos([body.video]);
                ns.rememberVideos(body.related);
                return body;
            });
            detailRequests.set(videoId, request);
            request.catch(() => detailRequests.delete(videoId));
            if (detailRequests.size > 40) detailRequests.delete(detailRequests.keys().next().value);
            return request;
        },
        // Arama: type 'tumu' (videolar + ilk sayfada Shorts rafı ve kanal kartı) | 'video' | 'shorts' | 'yeni' (tarihe göre);
        // exact: yazım düzeltmesi yapılmaz ("Bunu arayın"). Önerilmeyen kanallar dışarıda kalır.
        async search({ query, type = 'tumu', offset = 0, limit = 0, exact = false, signal }) {
            const params = new URLSearchParams({ q: query });
            if (type !== 'tumu') params.set('type', type);
            if (offset) params.set('offset', String(offset));
            if (limit) params.set('limit', String(limit));
            if (exact) params.set('exact', '1');
            const { exclude } = currentFilter();
            if (exclude) params.set('exclude', exclude);
            const body = await getJson(`/api/videos/search?${params.toString()}`, { signal });
            ns.rememberVideos(body.videos);
            ns.rememberVideos(body.shorts);
            ns.rememberVideos(body.channel?.latest);
            ns.rememberVideos(body.channelShorts?.videos);
            return body;
        },
        async searchSuggest(query, { signal } = {}) {
            const params = new URLSearchParams({ q: query });
            const { exclude } = currentFilter();
            if (exclude) params.set('exclude', exclude);
            const body = await getJson(`/api/videos/search/suggest?${params.toString()}`, { signal });
            return body.suggestions || [];
        },
        comments(videoId) {
            if (!ns.isVideoId(videoId)) return Promise.reject(new Error('Geçersiz video'));
            return requestJson(commentsUrl(videoId), { token: commentToken() });
        },
        postComment(videoId, { text, parentId = null, name = null }) {
            return requestJson(commentsUrl(videoId), {
                method: 'POST',
                body: { text, parentId, name },
                token: commentToken()
            });
        },
        setCommentReaction(videoId, commentId, value) {
            return requestJson(`${commentsUrl(videoId)}/${encodeURIComponent(commentId)}/reaction`, {
                method: 'PUT',
                body: { value },
                token: commentToken()
            });
        },
        editComment(videoId, commentId, text) {
            return requestJson(`${commentsUrl(videoId)}/${encodeURIComponent(commentId)}`, {
                method: 'PUT',
                body: { text },
                token: commentToken()
            });
        },
        reportComment(videoId, commentId, reason) {
            return requestJson(`${commentsUrl(videoId)}/${encodeURIComponent(commentId)}/report`, {
                method: 'POST',
                body: { reason },
                token: commentToken()
            });
        },
        deleteComment(videoId, commentId) {
            return requestJson(`${commentsUrl(videoId)}/${encodeURIComponent(commentId)}`, {
                method: 'DELETE',
                token: commentToken()
            });
        },
        createCommentAuthor(name = null) {
            return requestJson('/api/video-comments/author', { method: 'POST', body: name ? { name } : {} });
        },
        renameCommentAuthor(name) {
            return requestJson('/api/video-comments/author', { method: 'PUT', body: { name }, token: commentToken() });
        }
    };

    // ---------- Görsel hazırlığı ----------

    const imageLoads = new Map();

    ns.preloadImage = function preloadImage(src) {
        if (!src) return Promise.resolve(false);
        if (imageLoads.has(src)) return imageLoads.get(src);
        const promise = new Promise(resolve => {
            const image = new Image();
            image.decoding = 'async';
            image.referrerPolicy = 'no-referrer';
            image.onload = () => resolve(true);
            image.onerror = () => resolve(false);
            image.src = src;
        });
        imageLoads.set(src, promise);
        return promise;
    };

    ns.waitForImages = function waitForImages(sources, timeoutMs = 1500) {
        const loads = sources.filter(Boolean).map(ns.preloadImage);
        if (!loads.length) return Promise.resolve();
        return Promise.race([
            Promise.all(loads),
            new Promise(resolve => window.setTimeout(resolve, timeoutMs))
        ]);
    };

    let preconnected = false;
    ns.preconnect = function preconnect() {
        if (preconnected) return;
        preconnected = true;
        ['https://i.ytimg.com', 'https://yt3.ggpht.com', 'https://www.youtube-nocookie.com'].forEach(href => {
            const link = document.createElement('link');
            link.rel = 'preconnect';
            link.href = href;
            link.crossOrigin = 'anonymous';
            document.head.appendChild(link);
        });
    };

    // ---------- Bildirim ve paylaşım ----------

    let toastTimer = null;
    let toastAction = null;
    // `action` verilirse ("Geri al" gibi) bildirimde bir düğme çıkar ve bildirim biraz daha uzun kalır.
    ns.toast = function toast(message, action = null) {
        let element = document.querySelector('.videos-toast');
        if (!element) {
            element = document.createElement('div');
            element.className = 'videos-toast';
            element.setAttribute('role', 'status');
            element.setAttribute('aria-live', 'polite');
            element.addEventListener('click', event => {
                if (!event.target.closest('.videos-toast-action')) return;
                const run = toastAction;
                toastAction = null;
                element.classList.remove('is-visible', 'has-action');
                window.clearTimeout(toastTimer);
                run?.();
            });
            document.body.appendChild(element);
        }
        toastAction = action?.onClick || null;
        element.replaceChildren(document.createTextNode(message));
        if (toastAction) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'videos-toast-action';
            button.textContent = action.label || 'Geri al';
            element.appendChild(button);
        }
        element.classList.toggle('has-action', Boolean(toastAction));
        element.classList.add('is-visible');
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => {
            element.classList.remove('is-visible', 'has-action');
            toastAction = null;
        }, toastAction ? 4500 : 2200);
    };

    // ---------- Abonelik düğmesi ----------

    // İzleme sayfası, Shorts ve Kanallar listesindeki abonelik düğmesi: abone değilken "Abone ol",
    // aboneyken soluk zil düğmesi; zile basmak abonelikten çıkma onayı açar (videos-tab.js).
    // Shorts'ta abone olunan kanalda düğme gösterilmez; yalnız "Abone ol"a basılan slaytta "Abone olundu"
    // yazısıyla kalır (abonelikten çıkmak için Shorts ⋯ menüsü de kullanılabilir).
    ns.channelLabel = function channelLabel(channelId, fallback = '') {
        const channel = ns.channels.get(channelId);
        return String(channel?.handle || channel?.name || fallback || 'Bu kanal').trim();
    };

    // Kırmızı Shorts simgesi (ana sayfa rafı ve kanal Shorts rafı başlıkları).
    ns.shortsLogoHtml = function shortsLogoHtml(className = 'videos-shorts-logo') {
        return `<svg class="${className}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="#f00" d="M17.77 10.32l-1.2-.5L18 9.06a3.74 3.74 0 0 0-3.5-6.62L6 7.94a3.92 3.92 0 0 0-.2 6.5l1.2.5L5.57 15.7a3.75 3.75 0 0 0 3.5 6.62l8.5-4.46a3.92 3.92 0 0 0 .2-6.54z"/><path fill="#fff" d="M10 14.65L15 12l-5-2.65z"/></svg>`;
    };

    const SUBSCRIBED_ICONS = '<i class="fa-regular fa-bell" aria-hidden="true"></i><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';

    // Shorts'ta abone olununca zil değil "Abone olundu" yazısı görünür; diğer yerlerde zil + ok.
    // `videos-subscribe-labeled` (arama sonucundaki kanal kartı): zil + "Abone olundu" + ok.
    const SUBSCRIBED_LABELED = '<i class="fa-regular fa-bell" aria-hidden="true"></i><span>Abone olundu</span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';

    // `videos-subscribe-plain` (Kanallar listesi): zilsiz "Abone olundu" + ok.
    const SUBSCRIBED_PLAIN = '<span>Abone olundu</span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';

    function subscribedContent(short, labeled = false, plain = false) {
        if (plain) return SUBSCRIBED_PLAIN;
        if (labeled) return SUBSCRIBED_LABELED;
        return short ? 'Abone olundu' : SUBSCRIBED_ICONS;
    }

    function applySubscribeState(button, subscribed) {
        const label = ns.channelLabel(button.dataset.channelId);
        const short = button.classList.contains('videos-subscribe-short');
        const labeled = button.classList.contains('videos-subscribe-labeled');
        const plain = button.classList.contains('videos-subscribe-plain');
        button.classList.toggle('is-subscribed', subscribed);
        button.setAttribute('aria-pressed', subscribed ? 'true' : 'false');
        button.setAttribute('aria-label', subscribed ? `${label} kanalına abonesiniz; abonelikten çıkmak için dokunun` : `${label} kanalına abone ol`);
        button.innerHTML = subscribed ? subscribedContent(short, labeled, plain) : 'Abone ol';
    }

    ns.subscribeButtonHtml = function subscribeButtonHtml(channelId, className = '') {
        if (!channelId) return '';
        const subscribed = Boolean(ns.store?.isSubscribed(channelId));
        const short = className.includes('videos-subscribe-short');
        const labeled = className.includes('videos-subscribe-labeled');
        const plain = className.includes('videos-subscribe-plain');
        const classes = `videos-subscribe${className ? ` ${className}` : ''}${subscribed ? ' is-subscribed' : ''}`;
        const label = ns.escape(ns.channelLabel(channelId));
        const ariaLabel = subscribed ? `${label} kanalına abonesiniz; abonelikten çıkmak için dokunun` : `${label} kanalına abone ol`;
        return `<button type="button" class="${classes}" data-action="subscribe-toggle" data-channel-id="${ns.escape(channelId)}" aria-pressed="${subscribed ? 'true' : 'false'}" aria-label="${ariaLabel}"${short && subscribed ? ' hidden' : ''}>${subscribed ? subscribedContent(short, labeled, plain) : 'Abone ol'}</button>`;
    };

    // `pressed`: az önce basılan düğme; Shorts'ta yalnız o düğme abone olunca zil olarak görünür kalır.
    ns.syncSubscribeButtons = function syncSubscribeButtons(root = document, pressed = null) {
        if (!ns.store) return;
        root.querySelectorAll('[data-action="subscribe-toggle"]').forEach(button => {
            const subscribed = ns.store.isSubscribed(button.dataset.channelId);
            applySubscribeState(button, subscribed);
            if (!button.classList.contains('videos-subscribe-short')) return;
            if (button === pressed) button.dataset.justSubscribed = 'true';
            if (!subscribed) delete button.dataset.justSubscribed;
            button.hidden = subscribed && button.dataset.justSubscribed !== 'true';
        });
    };

    ns.share = async function share(video) {
        if (!video) return;
        const url = new URL(ns.itemUrl(video), window.location.origin).href;
        if (navigator.share) {
            try {
                await navigator.share({ title: video.title, url });
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            ns.toast('Bağlantı kopyalandı');
        } catch (_error) {
            ns.toast('Bağlantı kopyalanamadı');
        }
    };

    // ---------- Etkinlik kaydı ----------

    // Bölüm geçişleri yalnızca yönetici panelindeki etkinlik kayıtlarına yazılır; sekmenin kendi
    // açılışı kabuk tarafından ayrıca kaydedilir. Hata sessizce yutulur.
    ns.logSection = async function logSection(section) {
        if (!section) return;
        const payload = JSON.stringify({
            action: 'videolar_bölüm_görüntüleme',
            section,
            deviceInfo: {
                userAgent: navigator.userAgent,
                screenWidth: window.screen.width,
                screenHeight: window.screen.height
            }
        });
        for (const endpoint of ['/api/visit-event', '/api/log-visit']) {
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload,
                    keepalive: true
                });
                if (response.ok) return;
            } catch (_error) {
                // Reklam engelleyici / ağ hatası: bir sonraki uç noktayı dene.
            }
        }
    };
})();

(() => {
/*
 * Gruplar (/gruplar): arama, "Davet linkim var", üye sayısı süzgeci, kişinin grupları ("Gruplarım") ve herkese açık
 * grupların bu ayki sıralaması (GET /api/groups/ranking; dakika ve sayfa birimleri ayrı sıralanır). Satırın tamamı
 * grubu açar; katılma seçenekleri grup sayfasındadır.
 */

/* ==================== Sabitler ==================== */
const CONFIG = {
    PAGE_SIZE: 50,
    MIN_SEARCH_LENGTH: 3,
    SEARCH_DEBOUNCE_MS: 300,
    SKELETON_ROWS: 6,
    TOAST_DURATION_MS: 4000,
    TOAST_HIDE_DELAY_MS: 300,
    NEXT_TOAST_DELAY_MS: 2000,
    GUEST_GUIDE_DISMISSED_KEY: 'rotakip-groups-guide-dismissed',
    FILTERS_KEY: 'rotakip:groups:ranking'
};

const DEFAULT_GROUP_IMAGE = '/images/open-book.webp';
const SIZE_LABELS = Object.freeze({ '': 'Tümü', 4: '4 kişilik', 16: '16 kişilik', 30: '30 kişilik', more: 'Daha fazla' });
// Sunucudaki dilimlerle aynı (group-ranking.service.js SIZE_BUCKETS): "4 kişilik" = 4 kişiye kadar.
const SIZE_RANGES = Object.freeze({ 4: [0, 4], 16: [5, 16], 30: [17, 30], more: [0, Infinity] });
const UNITS = Object.freeze({ dakika: { label: 'Dakika', short: 'dk' }, sayfa: { label: 'Sayfa', short: 'sayfa' } });

function navigateFromGroupDirectory(path) {
    if (typeof window.navigateRoTaKip === 'function') {
        window.navigateRoTaKip(path);
        return;
    }
    window.location.href = path;
}

// Daha önce yüklenen avatarlar liste yeniden çizilince solmadan (parıltısız) hazır görünür; yalnız ilk yükleme belirir.
const loadedImages = new Set();

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function normalizeUnit(value) {
    return value === 'dakika' ? 'dakika' : 'sayfa';
}

function foldText(value) {
    return String(value || '').toLocaleLowerCase('tr-TR');
}

function matchesSize(size, memberCount) {
    const range = SIZE_RANGES[size];
    return !range || (memberCount >= range[0] && memberCount <= range[1]);
}

function readFilters() {
    try {
        const saved = JSON.parse(localStorage.getItem(CONFIG.FILTERS_KEY) || '{}');
        return {
            size: Object.hasOwn(SIZE_RANGES, saved.size) ? String(saved.size) : '',
            unit: Object.hasOwn(UNITS, saved.unit) ? saved.unit : null
        };
    } catch (_error) {
        return { size: '', unit: null };
    }
}

function saveFilters(size, unit) {
    try {
        localStorage.setItem(CONFIG.FILTERS_KEY, JSON.stringify({ size, unit }));
    } catch (_error) {
        // Tercih kaydedilemezse süzgeç yalnız bu açılışta geçerli olur.
    }
}

/* ==================== Hesabın grupları ==================== */
const MembershipStore = {
    memberships: [],

    async refresh() {
        try {
            const response = await fetch('/api/auth/memberships');
            const data = response.ok ? await response.json() : { memberships: [] };
            this.memberships = Array.isArray(data.memberships) ? data.memberships : [];
        } catch (error) {
            console.error('Oturum grupları alınamadı:', error);
            this.memberships = [];
        }
    },

    list() {
        return this.memberships.slice();
    },

    // Hesap sisteminden önceki cihaz anahtarları (grup oturumu; eski katılma istekleri `jointogroups` — istekler artık
    // hesaba bağlıdır ve Sayfam'da görünür) temizlenir.
    clearLegacyKeys() {
        const keys = ['groups', 'groupid', 'userid', 'userAuthority', 'userName', 'groupName', 'name', 'firstDayOfWeek', 'jointogroups'];
        try {
            keys.forEach(key => localStorage.removeItem(key));
        } catch (_error) {
            // localStorage kapalıysa yapılacak bir şey yok.
        }
    }
};

/* ==================== Gruplar sayfası ==================== */
class GroupsPage {
    constructor() {
        const filters = readFilters();
        this.size = filters.size;
        // Birim seçilmemişse kişinin ilk grubunun birimiyle başlar.
        this.unit = filters.unit || (MembershipStore.list()[0]?.amountType === 'sayfa' ? 'sayfa' : 'dakika');

        this.ranking = [];
        this.rankingTotal = 0;
        this.mineRanks = new Map();
        this.hasLoaded = false;
        this.isLoading = false;
        this.loadToken = 0;

        this.searchQuery = '';
        this.searchResults = null;
        this.searchToken = 0;
        this.searchTimeout = null;

        this.resumeRefreshPromise = null;
        this.messageQueue = [];
        this.isShowingMessage = false;

        this.ready = this.init();
    }

    async init() {
        this.bindEvents();
        this.syncSizeChips();
        this.renderGuestGuide();
        this.render();
        await this.loadRanking({ reset: true });
    }

    async refreshForResume() {
        if (this.resumeRefreshPromise) return this.resumeRefreshPromise;

        this.resumeRefreshPromise = (async () => {
            await MembershipStore.refresh();
            this.renderGuestGuide();
            await Promise.all([
                this.loadRanking({ reset: true }),
                this.isSearching() ? this.performSearch() : null
            ]);
        })()
            .catch(error => console.error('Gruplar arka planda yenilenemedi:', error))
            .finally(() => { this.resumeRefreshPromise = null; });

        return this.resumeRefreshPromise;
    }

    bindEvents() {
        const searchInput = document.getElementById('searchInput');
        searchInput.addEventListener('input', event => this.handleSearch(event));
        document.getElementById('clearSearch').addEventListener('click', () => this.clearSearch());

        // Aramanın altındaki satır grup davet linkiyle katılmayı, sağ alttaki yüzen düğme grup kurmayı açar
        // (Sayfam'daki "Grup kur" ile aynı alttan açılan panel: features/sayfam/sayfam-create-group.js).
        const openCreateGroupBtn = document.getElementById('openCreateGroupBtn');
        const openGroupCreateFab = document.getElementById('openGroupCreateFab');
        openCreateGroupBtn.addEventListener('click', () => this.openInviteCodeSheet());
        openGroupCreateFab?.addEventListener('click', () => this.openCreateGroup());
        // Gruplar, Sayfam'daki "Tüm gruplar" bağlantısından açılır; geri dönüş Sayfam'a gider.
        document.getElementById('groupsBackButton')?.addEventListener('click', () => navigateFromGroupDirectory('/sayfam'));
        // Yarışmalar henüz hazır değil: düğme yerinde dursun, dokunana kısa bir bilgi gösterilsin.
        document.getElementById('groupsCompetitionsButton')?.addEventListener('click', () => this.showToast('Yarışmalar çok yakında burada olacak.', 'info'));

        document.getElementById('groupsSizeFilters')?.addEventListener('click', event => {
            const chip = event.target.closest('[data-size]');
            // "Tümü" düğmesi yok: seçili süzgece yeniden dokunmak süzgeci kaldırır (tüm gruplar).
            if (chip) this.setSize(chip.dataset.size === this.size ? '' : chip.dataset.size);
        });
        document.getElementById('groupsLoadMore')?.addEventListener('click', () => this.loadRanking());

        // Satırlar ve birim düğmeleri her çizimde yenilendiği için olaylar listede dinlenir.
        // load olayı kabarmaz; yakalama aşamasında dinlenir.
        document.getElementById('groupsList')?.addEventListener('load', event => {
            const image = event.target;
            if (!(image instanceof HTMLImageElement)) return;
            image.classList.add('is-loaded');
            if (image.dataset.src) loadedImages.add(image.dataset.src);
        }, true);
        document.getElementById('groupsList')?.addEventListener('click', event => {
            const unitButton = event.target.closest('[data-unit]');
            if (unitButton) {
                this.setUnit(unitButton.dataset.unit);
                return;
            }
            const row = event.target.closest('.groups-row[data-group-id]');
            if (row) this.openGroup(row.dataset.groupId);
        });

        const dismissGuestGuide = () => {
            try {
                localStorage.setItem(CONFIG.GUEST_GUIDE_DISMISSED_KEY, '1');
            } catch (error) {
                console.warn('Rehber tercihi kaydedilemedi:', error);
            }
            document.getElementById('groupsGuestGuide')?.setAttribute('hidden', '');
        };
        document.getElementById('groupsGuestGuideClose')?.addEventListener('click', dismissGuestGuide);
        document.getElementById('groupsGuestGuideAck')?.addEventListener('click', dismissGuestGuide);
        document.getElementById('groupsGuestGuide')?.addEventListener('click', event => {
            if (event.target === event.currentTarget) dismissGuestGuide();
        });
    }

    openGroup(groupId) {
        navigateFromGroupDirectory(`/grup/${encodeURIComponent(groupId)}/`);
    }

    // "Davet linkim var" paneli grup sayfasının misafir kartı ve Sayfam ile ortaktır (shared/group-membership.js).
    openInviteCodeSheet() {
        window.RoTaKipInviteCode?.open();
    }

    openCreateGroup() {
        window.RoTaKipSayfamCreateGroup?.open();
    }

    /* ---------- Süzgeçler ---------- */
    setSize(size) {
        const next = Object.hasOwn(SIZE_RANGES, size) ? String(size) : '';
        if (next === this.size) return;
        this.size = next;
        saveFilters(this.size, this.unit);
        this.syncSizeChips();
        this.loadRanking({ reset: true });
    }

    setUnit(unit) {
        if (!Object.hasOwn(UNITS, unit) || unit === this.unit) return;
        this.unit = unit;
        saveFilters(this.size, this.unit);
        // Liste yenilenene kadar beklemeden seçili düğme hemen güncellenir.
        document.querySelectorAll('#groupsList [data-unit]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.unit === unit));
        });
        this.loadRanking({ reset: true });
    }

    syncSizeChips() {
        document.querySelectorAll('#groupsSizeFilters [data-size]').forEach(chip => {
            chip.setAttribute('aria-pressed', String(chip.dataset.size === this.size));
        });
    }

    /* ---------- Veri ---------- */
    async loadRanking({ reset = false } = {}) {
        if (!reset && this.isLoading) return;
        const token = ++this.loadToken;
        const params = new URLSearchParams({
            skip: String(reset ? 0 : this.ranking.length),
            limit: String(CONFIG.PAGE_SIZE),
            unit: this.unit
        });
        if (this.size) params.set('size', this.size);
        const mineIds = MembershipStore.list().map(item => item.groupId);
        if (reset && mineIds.length) params.set('groups', mineIds.join(','));

        this.isLoading = true;
        // Liste daha önce yüklendiyse eski satırlar yerinde (soluk) kalır; yeni veri gelmeden DOM yeniden kurulmaz,
        // böylece süzgeç değişirken satırlar/görseller iki kez yanıp sönmez.
        if (this.hasLoaded) this.syncChrome();
        else this.render();
        try {
            const response = await fetch(`/api/groups/ranking?${params}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (token !== this.loadToken) return;
            const rows = Array.isArray(data.groups) ? data.groups : [];
            this.ranking = reset ? rows : [...this.ranking, ...rows];
            this.rankingTotal = Number(data.total) || 0;
            if (reset) this.mineRanks = new Map((data.mine || []).map(row => [row.groupId, row.rank]));
            this.hasLoaded = true;
        } catch (error) {
            if (token !== this.loadToken) return;
            console.error('Grup sıralaması yüklenemedi:', error);
            this.showError('Gruplar yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.');
        } finally {
            if (token === this.loadToken) {
                this.isLoading = false;
                this.render();
            }
        }
    }

    isSearching() {
        return this.searchQuery.length >= CONFIG.MIN_SEARCH_LENGTH;
    }

    handleSearch(event) {
        this.searchQuery = event.target.value.trim();
        document.getElementById('clearSearch').hidden = !this.searchQuery;

        clearTimeout(this.searchTimeout);
        if (!this.isSearching()) {
            this.searchToken += 1;
            this.searchResults = null;
            this.render();
            return;
        }
        this.searchTimeout = setTimeout(() => this.performSearch(), CONFIG.SEARCH_DEBOUNCE_MS);
    }

    async performSearch() {
        if (!this.isSearching()) return;
        const token = ++this.searchToken;
        this.searchResults = null;
        this.render();
        try {
            const response = await fetch(`/api/groups?search=${encodeURIComponent(this.searchQuery)}&limit=50`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (token !== this.searchToken) return;
            this.searchResults = Array.isArray(data.groups) ? data.groups : [];
        } catch (error) {
            if (token !== this.searchToken) return;
            console.error('Grup araması yapılamadı:', error);
            this.searchResults = [];
            this.showError('Arama yapılamadı. Lütfen tekrar deneyin.');
        }
        this.render();
    }

    clearSearch() {
        const searchInput = document.getElementById('searchInput');
        searchInput.value = '';
        this.searchQuery = '';
        this.searchResults = null;
        this.searchToken += 1;
        clearTimeout(this.searchTimeout);
        document.getElementById('clearSearch').hidden = true;
        this.render();
        searchInput.focus();
    }

    /* ---------- Çizim ---------- */
    render() {
        const list = document.getElementById('groupsList');
        if (!list) return;

        if (this.isSearching()) {
            list.innerHTML = this.searchHtml();
        } else {
            // Dakika/Sayfa düğmesi en üstteki panelde durur: "Gruplarım" varsa orada, yoksa sıralamanın bandında.
            const mine = this.mineHtml();
            list.innerHTML = `${mine}${this.rankingHtml({ withUnitSwitch: !mine })}`;
        }
        this.syncChrome();
    }

    // Listenin dışındaki durumlar (yükleniyor sınıfları, "Daha fazla yükle", sonuç yok) — DOM'u yeniden kurmadan.
    syncChrome() {
        const list = document.getElementById('groupsList');
        if (!list) return;
        const searching = this.isSearching();

        list.closest('.groups-section')?.classList.toggle('is-initial-loading', !this.hasLoaded);
        list.classList.toggle('is-refreshing', !searching && this.isLoading && this.hasLoaded);

        const sizeFilters = document.getElementById('groupsSizeFilters');
        if (sizeFilters) sizeFilters.hidden = searching;

        const loadMore = document.getElementById('groupsLoadMore');
        if (loadMore) {
            loadMore.hidden = searching || !this.hasLoaded || this.ranking.length >= this.rankingTotal;
            loadMore.disabled = this.isLoading;
            loadMore.textContent = this.isLoading ? 'Yükleniyor…' : 'Daha fazla yükle';
        }

        const noResults = document.getElementById('noResults');
        if (noResults) {
            noResults.hidden = !(searching && Array.isArray(this.searchResults)
                && this.searchResults.length === 0 && this.searchMine().length === 0);
        }
    }

    bandHtml(title, extra = '') {
        return `<div class="groups-band"><h3 class="groups-band-title">${escapeHtml(title)}</h3>${extra}</div>`;
    }

    unitSwitchHtml() {
        const buttons = Object.entries(UNITS).map(([unit, info]) =>
            `<button type="button" class="groups-unit-option" data-unit="${unit}" aria-pressed="${unit === this.unit}">${info.label}</button>`
        ).join('');
        return `<div class="groups-unit-switch" role="group" aria-label="Sıralama birimi">${buttons}</div>`;
    }

    skeletonHtml() {
        return Array.from({ length: CONFIG.SKELETON_ROWS }, () => `
            <div class="groups-row is-skeleton" aria-hidden="true">
                <span class="groups-row-rank"></span>
                <span class="groups-row-avatar"></span>
                <span class="groups-row-text"><span class="groups-skeleton-line"></span><span class="groups-skeleton-line is-short"></span></span>
            </div>`).join('');
    }

    // Gruplarım: kişinin bu büyüklükteki grupları (gizliler dahil). Sıra numarası yalnız grup seçili birimin
    // sıralamasındaysa görünür.
    mineHtml() {
        const groups = MembershipStore.list().filter(item => matchesSize(this.size, Number(item.memberCount) || 0));
        if (!groups.length) return '';
        // Sıralamada yer alanlar sıra numarasına göre (1, 2, 3…), sıralamada olmayanlar ("–") sonda ve bu ayki miktara göre.
        const rankOf = item => this.mineRanks.get(item.groupId) || Infinity;
        const amountOf = item => Number(item.monthStats?.total) || 0;
        groups.sort((a, b) => {
            const rankA = rankOf(a);
            const rankB = rankOf(b);
            if (rankA === rankB) return amountOf(b) - amountOf(a);
            return rankA < rankB ? -1 : 1;
        });
        const rows = groups.map(item => this.rowHtml({
            groupId: item.groupId,
            groupName: item.groupName,
            groupImage: item.groupImage,
            memberCount: item.memberCount,
            amount: item.monthStats?.total,
            amountType: item.amountType,
            rank: this.mineRanks.get(item.groupId) || null,
            authority: item.authority,
            isPrivate: item.visibility === 'private',
            showRank: true
        })).join('');
        return `<section class="groups-block is-mine" aria-label="Gruplarım">${this.bandHtml('Gruplarım', this.unitSwitchHtml())}${rows}</section>`;
    }

    rankingHtml({ withUnitSwitch = true } = {}) {
        const title = this.size ? `Sıralama · ${SIZE_LABELS[this.size]}` : 'Sıralama';
        let body;
        if (!this.hasLoaded) {
            body = this.skeletonHtml();
        } else if (!this.ranking.length) {
            body = `<p class="groups-empty">Bu süzgece uyan, ${UNITS[this.unit].label.toLocaleLowerCase('tr-TR')} ile okuyan grup henüz yok.</p>`;
        } else {
            body = this.ranking.map(row => this.rowHtml({
                groupId: row.groupId,
                groupName: row.groupName,
                groupImage: row.groupImage,
                memberCount: row.memberCount,
                amount: row.monthTotal,
                amountType: row.amountType,
                rank: row.rank,
                showRank: true
            })).join('');
        }
        return `<section class="groups-block" aria-label="Bu ayın sıralaması">${this.bandHtml(title, withUnitSwitch ? this.unitSwitchHtml() : '')}${body}</section>`;
    }

    searchMine() {
        const query = foldText(this.searchQuery);
        return MembershipStore.list().filter(item =>
            foldText(item.groupName).includes(query) || foldText(item.groupId).includes(query)
        );
    }

    searchHtml() {
        const mine = this.searchMine();
        const mineIds = new Set(mine.map(item => item.groupId));
        let html = '';
        if (mine.length) {
            html += `<section class="groups-block is-mine" aria-label="Gruplarım">${this.bandHtml('Gruplarım')}${mine.map(item => this.rowHtml({
                groupId: item.groupId,
                groupName: item.groupName,
                groupImage: item.groupImage,
                memberCount: item.memberCount,
                amount: item.monthStats?.total,
                amountType: item.amountType,
                authority: item.authority,
                isPrivate: item.visibility === 'private'
            })).join('')}</section>`;
        }
        if (!Array.isArray(this.searchResults)) {
            return `${html}<section class="groups-block">${this.bandHtml('Arama sonuçları')}${this.skeletonHtml()}</section>`;
        }
        const others = this.searchResults.filter(group => !mineIds.has(group.groupId));
        if (others.length) {
            html += `<section class="groups-block" aria-label="Arama sonuçları">${this.bandHtml('Arama sonuçları')}${others.map(group => this.rowHtml({
                groupId: group.groupId,
                groupName: group.groupName,
                groupImage: group.groupImage,
                memberCount: group.memberCount,
                amount: group.monthStats?.total,
                amountType: group.amountType
            })).join('')}</section>`;
        }
        return html;
    }

    rowHtml(row) {
        const unit = UNITS[normalizeUnit(row.amountType)];
        const amount = Math.max(0, Math.round(Number(row.amount) || 0));
        const memberCount = Number(row.memberCount) || 0;
        const imageSrc = typeof window.safeImageSrc === 'function'
            ? window.safeImageSrc(row.groupImage || DEFAULT_GROUP_IMAGE, DEFAULT_GROUP_IMAGE)
            : (row.groupImage || DEFAULT_GROUP_IMAGE);
        const rank = row.showRank
            ? `<span class="groups-row-rank${row.rank && row.rank <= 3 ? ` is-top-${row.rank}` : ''}">${row.rank || '–'}</span>`
            : '';
        const meta = [`${memberCount.toLocaleString('tr-TR')} üye`];
        if (row.authority === 'admin') meta.push('Yönetici');
        const lock = row.isPrivate
            ? '<i class="fa-solid fa-lock groups-row-lock" aria-label="Gizli grup" title="Gizli grup"></i>'
            : '';

        return `
            <button type="button" class="groups-row${row.showRank ? '' : ' is-unranked'}" data-group-id="${escapeHtml(row.groupId)}">
                ${rank}
                <span class="groups-row-avatar">
                    <img src="${escapeHtml(imageSrc)}" data-src="${escapeHtml(imageSrc)}" class="${loadedImages.has(imageSrc) ? 'is-loaded' : ''}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${DEFAULT_GROUP_IMAGE}'">
                </span>
                <span class="groups-row-text">
                    <strong class="groups-row-name">${escapeHtml(row.groupName || row.groupId)}${lock}</strong>
                    <small class="groups-row-meta">${escapeHtml(meta.join(' · '))}</small>
                </span>
                <span class="groups-row-amount${amount ? '' : ' is-zero'}">${amount.toLocaleString('tr-TR')} <small>${unit.short}</small></span>
            </button>`;
    }

    // Hiçbir grubu olmayan (ilk kez gelen) ziyaretçiye sayfadaki üç yolu anlatan kısa rehber.
    renderGuestGuide() {
        const guide = document.getElementById('groupsGuestGuide');
        if (!guide) return;
        let dismissed = false;
        try {
            dismissed = localStorage.getItem(CONFIG.GUEST_GUIDE_DISMISSED_KEY) === '1';
        } catch (error) {
            console.warn('Rehber tercihi okunamadı:', error);
        }
        this.guestGuideObserver?.disconnect();
        this.guestGuideObserver = null;

        // Kişisel hesapla girilmişse rehber gerekmez.
        if (dismissed || MembershipStore.list().length > 0 || window.RoTaKipAccount?.isSignedIn?.()) {
            guide.hidden = true;
            return;
        }
        if (!guide.hidden) return;

        // Panel, Ro Ta Kip yükleyicisi kalkmadan açılırsa animasyonu yükleyicinin arkasında biter; bu yüzden beklenir.
        const loaderActive = () => document.body.classList.contains('initial-tab-loading');
        if (!loaderActive()) {
            guide.hidden = false;
            return;
        }
        const observer = new MutationObserver(() => {
            if (loaderActive()) return;
            observer.disconnect();
            if (this.guestGuideObserver === observer) this.guestGuideObserver = null;
            guide.hidden = false;
        });
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        this.guestGuideObserver = observer;
    }

    /* ---------- Bildirimler ---------- */
    showError(message) {
        this.showToast(message, 'error');
    }

    // Toast mesajı (kuyrukla: aynı anda tek mesaj görünür).
    showToast(message, type = 'info') {
        this.messageQueue.push({ message, type });
        if (!this.isShowingMessage) this.processMessageQueue();
    }

    processMessageQueue() {
        if (this.messageQueue.length === 0) {
            this.isShowingMessage = false;
            return;
        }

        this.isShowingMessage = true;
        const { message, type } = this.messageQueue.shift();
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('toast-hide');
            setTimeout(() => {
                toast.remove();
                setTimeout(() => this.processMessageQueue(), CONFIG.NEXT_TOAST_DELAY_MS);
            }, CONFIG.TOAST_HIDE_DELAY_MS);
        }, CONFIG.TOAST_DURATION_MS);
    }
}

/* ==================== Yaşam döngüsü ==================== */
let groupsPageInstance = null;

async function logHomePageVisit(userName) {
    try {
        const deviceInfo = {
            userAgent: navigator.userAgent,
            screenWidth: window.screen.width,
            screenHeight: window.screen.height
        };

        await fetch('/api/log-home-visit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userName: userName || null, deviceInfo })
        });
    } catch (error) {
        console.error('Ana sayfa ziyaret logu gönderilemedi:', error);
    }
}

async function runGroupDirectoryInitialization() {
    MembershipStore.clearLegacyKeys();
    await MembershipStore.refresh();
    logHomePageVisit(null);

    groupsPageInstance = new GroupsPage();
    await groupsPageInstance.ready;

    if (typeof window.scheduleGoogleAnalyticsLoad === 'function') {
        window.scheduleGoogleAnalyticsLoad();
    }
    if (typeof window.scheduleOneSignalLoad === 'function') {
        window.scheduleOneSignalLoad();
    }
}

let groupDirectoryInitialization = null;

function initializeGroupDirectory() {
    if (!groupDirectoryInitialization) {
        groupDirectoryInitialization = runGroupDirectoryInitialization();
    }
    return groupDirectoryInitialization;
}

// /gruplar?kur=1 grup kurma panelini doğrudan açar; parametre adresten silinir.
function openCreateFromUrl() {
    const url = new URL(window.location.href);
    if (url.pathname.replace(/\/$/, '') !== '/gruplar' || url.searchParams.get('kur') !== '1') return;
    url.searchParams.delete('kur');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    groupsPageInstance?.openCreateGroup();
}

window.RoTaKipGroupsTab = {
    async init() {
        await initializeGroupDirectory();
        openCreateFromUrl();
    },
    async resume() {
        await groupsPageInstance?.refreshForResume();
        openCreateFromUrl();
    },
    destroy() {}
};

if (document.body.classList.contains('index-navigation-body')) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeGroupDirectory, { once: true });
    } else {
        initializeGroupDirectory();
    }
}
})();

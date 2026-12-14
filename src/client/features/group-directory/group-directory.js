(() => {
function setAvatarPickerButtonState(buttonId, isSelected) {
    const button = document.getElementById(buttonId);
    const label = button?.querySelector('.avatar-picker-label');
    if (label) label.textContent = isSelected ? 'Avatar seçildi' : 'Avatar seç';
    button?.classList.toggle('is-selected', isSelected);
}

/* ==================== LocalStorage Manager ==================== */
class LocalStorageManager {
    static loginUser(groupId, userId, authority, username, groupName) {
        const current = this.memberships.find(item => item.groupId === groupId);
        const membership = { groupId, userId: String(userId), authority, groupName };
        if (current) Object.assign(current, membership);
        else this.memberships.push(membership);
    }

    static async refreshMemberships() {
        try {
            const response = await fetch('/api/auth/memberships');
            const data = response.ok ? await response.json() : { memberships: [] };
            this.memberships = Array.isArray(data.memberships) ? data.memberships : [];
        } catch (error) {
            console.error('Oturum grupları alınamadı:', error);
            this.memberships = [];
        }
    }

    static getMemberships() {
        return this.memberships.slice();
    }

    static getGroups() {
        return Object.fromEntries(this.memberships.map(item => [item.groupId, item.userId]));
    }

    static removeUserFromGroup(groupId) {
        this.memberships = this.memberships.filter(item => item.groupId !== groupId);
    }

    static isAdmin() {
        return this.memberships.some(item => item.authority === 'admin');
    }

    static clearCookies() {
        const keysToRemove = ['groups', 'groupid', 'userid', 'userAuthority', 'userName', 'groupName', 'name', 'firstDayOfWeek'];
        keysToRemove.forEach(key => localStorage.removeItem(key));
    }

    // Katılma istekleri yönetimi
    static addJoinRequest(groupId, requestId) {
        const joinRequests = this.getJoinRequests();
        joinRequests[groupId] = String(requestId);
        localStorage.setItem('jointogroups', JSON.stringify(joinRequests));
    }

    static getJoinRequests() {
        const joinRequests = localStorage.getItem('jointogroups');
        return joinRequests ? JSON.parse(joinRequests) : {};
    }

    static removeJoinRequest(groupId) {
        const joinRequests = this.getJoinRequests();
        delete joinRequests[groupId];
        localStorage.setItem('jointogroups', JSON.stringify(joinRequests));
    }

    static hasJoinRequest(groupId) {
        const joinRequests = this.getJoinRequests();
        return Object.hasOwn(joinRequests, groupId);
    }

    static getJoinRequestId(groupId) {
        const joinRequests = this.getJoinRequests();
        return typeof joinRequests[groupId] === 'string' ? joinRequests[groupId] : null;
    }

}
LocalStorageManager.memberships = [];

/* ==================== Constants ==================== */
const CONFIG = {
    GROUPS_PER_PAGE: 6,
    SEARCH_DEBOUNCE_MS: 300,
    TOAST_DURATION_MS: 4000,
    TOAST_HIDE_DELAY_MS: 300,
    NEXT_TOAST_DELAY_MS: 2000,
    SCROLL_THRESHOLD_PX: 900, // Alta varmadan önce yüklemeye başla: kartlar kullanıcı dibe inene kadar hazır olur
    MIN_LOAD_INTERVAL_MS: 600,
    GUEST_GUIDE_DISMISSED_KEY: 'rotakip-groups-guide-dismissed'
};

function navigateFromGroupDirectory(path) {
    if (typeof window.navigateRoTaKip === 'function') {
        window.navigateRoTaKip(path);
        return;
    }
    window.location.href = path;
}

/* ==================== Groups Page Manager ==================== */
class GroupsPage {
    constructor() {
        // Data
        this.groups = [];
        this.filteredGroups = [];
        this.memberCounts = new Map();
        this.joinRequestStatuses = new Map();
        this.pendingCardRemovals = new Map();
        
        // Pagination
        this.currentPage = 0;
        this.groupsPerPage = CONFIG.GROUPS_PER_PAGE;
        
        // State
        this.isLoading = false;
        this.loadingCompletion = null;
        this.resumeRefreshPromise = null;
        this.searchQuery = '';
        /** Sunucudaki herkese açık grup toplamı (yalnızca arama boşken /api/groups yanıtından) */
        this.totalPublicGroups = null;
        this.selectedAvatarPath = null;
        this.selectedAdminAvatarPath = null;
        this.currentJoinGroup = null;
        this.avatarsLoaded = false; // Avatar'ların yüklenip yüklenmediğini takip et
        this.adminAvatarsLoaded = false; // Admin avatar'larının yüklenip yüklenmediğini takip et
        this.createGroupStage = 1; // 1: Group Info, 2: Admin Info
        this.isCreatingGroup = false; // Grup oluşturma isteği devam ediyor mu
        
        // Message Queue
        this.messageQueue = [];
        this.isShowingMessage = false;
        
        // Debounce Timer
        this.searchTimeout = null;

        // Kart alt şeridi genişliği değişince (döndürme, pencere boyutu) chip'ler yeniden sığdırılır.
        // Yalnız genişlik izlenir: sığdırma yüksekliği değiştirir ve döngü oluşturmamalıdır.
        const statsWidths = new WeakMap();
        this.statsResizeObserver = typeof ResizeObserver === 'function'
            ? new ResizeObserver(entries => entries.forEach(({ target, contentRect }) => {
                if (statsWidths.get(target) === contentRect.width) return;
                statsWidths.set(target, contentRect.width);
                this.fitStatChips(target);
            }))
            : null;
        // Yazı tipi geç yüklenirse chip genişlikleri değişir; bir kez yeniden ölçülür.
        document.fonts?.ready?.then(() => {
            document.querySelectorAll('#groupsGrid .group-stats').forEach(stats => this.fitStatChips(stats));
        });

        this.ready = this.init();
    }

    async init() {
        this.bindEvents();
        this.renderGuestGuide();
        this.setupInfiniteScroll();
        // Önce katılma isteklerini kontrol et, sonra grupları yükle
        await this.checkJoinRequestStatuses();
        await this.loadGroups(true); // reset=true ile başlat
        // Avatar'lar modal açıldığında lazy-load edilecek
    }

    async refreshForResume() {
        if (this.resumeRefreshPromise) return this.resumeRefreshPromise;

        this.resumeRefreshPromise = (async () => {
            if (this.loadingCompletion) await this.loadingCompletion;
            this.isLoading = true;

            try {
                await LocalStorageManager.refreshMemberships();
                this.renderGuestGuide();
                await this.checkJoinRequestStatuses();

                const response = await fetch(
                    `/api/groups?skip=0&limit=${this.groupsPerPage}&search=${this.searchQuery}`
                );
                if (!response.ok) throw new Error('Failed to refresh groups');

                const data = await response.json();
                const memberships = LocalStorageManager.getMemberships();
                const userGroupIds = new Set(memberships.map(item => item.groupId));
                const userGroups = memberships.map(item => ({
                    groupId: item.groupId,
                    groupName: item.groupName,
                    description: item.description,
                    groupImage: item.groupImage,
                    visibility: item.visibility,
                    amountType: item.amountType,
                    readingEditPolicy: item.readingEditPolicy,
                    autoMarkUnread: item.autoMarkUnread,
                    userAuthority: item.authority,
                    monthStats: item.monthStats
                }));
                const publicGroups = data.groups.filter(group => !userGroupIds.has(group.groupId));
                const nextMemberCounts = new Map(
                    memberships.map(item => [item.groupId, item.memberCount || 0])
                );

                await Promise.all(publicGroups.map(async group => {
                    try {
                        const countResponse = await fetch(`/api/groups/${group.groupId}/member-count`);
                        const countData = countResponse.ok ? await countResponse.json() : { count: 0 };
                        nextMemberCounts.set(group.groupId, countData.count || 0);
                    } catch (error) {
                        console.error(`Üye sayısı yenilenemedi (${group.groupId}):`, error);
                        nextMemberCounts.set(group.groupId, 0);
                    }
                }));

                this.pendingCardRemovals.forEach(timer => clearTimeout(timer));
                this.pendingCardRemovals.clear();
                this.groups = [...userGroups, ...publicGroups];
                this.filteredGroups = this.groups;
                this.memberCounts = nextMemberCounts;
                this.currentPage = 1;
                this.totalPublicGroups = !this.searchQuery && typeof data.total === 'number'
                    ? data.total
                    : null;
                this.isLoading = false;

                document.getElementById('groupsGrid')?.replaceChildren();
                this.renderGroups({ animateEntrance: false });
            } catch (error) {
                console.error('Gruplar arka planda yenilenemedi:', error);
            } finally {
                this.isLoading = false;
            }
        })().finally(() => {
            this.resumeRefreshPromise = null;
        });

        return this.resumeRefreshPromise;
    }

    bindEvents() {
        // Search functionality
        const searchInput = document.getElementById('searchInput');
        const clearSearch = document.getElementById('clearSearch');

        searchInput.addEventListener('input', this.handleSearch.bind(this));
        clearSearch.addEventListener('click', this.clearSearch.bind(this));

        // Create group modal
        // Aramanın yanındaki düğme davet koduyla katılmayı, sağ alttaki yüzen düğme grup kurmayı açar.
        const openCreateGroupBtn = document.getElementById('openCreateGroupBtn');
        const openGroupCreateFab = document.getElementById('openGroupCreateFab');
        const competitionsButton = document.getElementById('groupsCompetitionsButton');
        const closeModal = document.getElementById('closeModal');
        const cancelCreate = document.getElementById('cancelCreate');
        const createGroupForm = document.getElementById('createGroupForm');
        const modal = document.getElementById('createGroupModal');
        const nextToAdminInfo = document.getElementById('nextToAdminInfo');
        const backToGroupInfo = document.getElementById('backToGroupInfo');

        openCreateGroupBtn.addEventListener('click', () => this.openInviteCodeSheet());
        openGroupCreateFab?.addEventListener('click', () => this.openCreateModal());
        // Yarışmalar henüz hazır değil: düğme yerinde dursun, dokunana kısa bir bilgi gösterilsin.
        competitionsButton?.addEventListener('click', () => this.showToast('Yarışmalar çok yakında burada olacak.', 'info'));
        closeModal.addEventListener('click', () => this.closeCreateModal());
        cancelCreate.addEventListener('click', () => this.closeCreateModal());
        createGroupForm.addEventListener('submit', this.handleCreateGroup.bind(this));
        nextToAdminInfo.addEventListener('click', () => this.nextToAdminInfo());
        backToGroupInfo.addEventListener('click', () => this.backToGroupInfo());

        // Close modal when clicking outside
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                this.closeCreateModal();
            }
        });

        this.bindSheetSwipeClose(modal);

        // Hazır görseller modal'ı için dışına tıklama
        const readyImagesModal = document.getElementById('groupsDirectoryReadyImagesModal');
        if (readyImagesModal) {
            readyImagesModal.addEventListener('click', (e) => {
                if (e.target === readyImagesModal) {
                    this.closeReadyImagesModal();
                }
            });
        }

        // Join avatar modal'ı için dışına tıklama
        const joinAvatarModal = document.getElementById('joinAvatarModal');
        if (joinAvatarModal) {
            joinAvatarModal.addEventListener('click', (e) => {
                if (e.target === joinAvatarModal) {
                    if (avatarModalManager) {
                        avatarModalManager.toggleJoinAvatarModal();
                    }
                }
            });
        }

        // ESC key to close modals
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.closeCreateModal();
                this.closeReadyImagesModal();
                this.closeJoinModal();
                if (avatarModalManager) {
                    const joinModal = document.getElementById('joinAvatarModal');
                    const adminModal = document.getElementById('adminAvatarModal');
                    if (joinModal && joinModal.classList.contains('show')) {
                        avatarModalManager.toggleJoinAvatarModal();
                    }
                    if (adminModal && adminModal.classList.contains('show')) {
                        this.toggleAdminAvatarModal();
                    }
                }
            }
        });

        // Password toggle functionality
        const passwordToggle = document.getElementById('passwordToggle');
        if (passwordToggle) {
            passwordToggle.addEventListener('click', this.togglePasswordVisibility.bind(this));
        }

        // Visibility icon change functionality
        const visibilitySelect = document.getElementById('groupVisibilityInput');
        if (visibilitySelect) {
            visibilitySelect.addEventListener('change', this.updateVisibilityIcon.bind(this));
        }

        const groupImageInput = document.getElementById('groupImageInput');
        groupImageInput.addEventListener('change', (e) => {
            const fileInput = e.target;
            const fileInputText = document.querySelector('#groupInfoStage .file-input-text');
            if (fileInput.files.length > 0) {
                fileInputText.textContent = fileInput.files[0].name;
                fileInputText.style.color = '#1976d2';
                this.selectedAvatarPath = null;
                setAvatarPickerButtonState('readyImagesBtn', false);
            } else {
                fileInputText.textContent = 'Cihazdan yükle';
                fileInputText.style.color = '#1976d2';
            }
        });

        const adminProfileImageInput = document.getElementById('adminProfileImageInput');
        adminProfileImageInput.addEventListener('change', (e) => {
            const fileInput = e.target;
            const fileInputText = document.querySelector('#adminInfoStage .file-input-text');
            if (fileInput.files.length > 0) {
                fileInputText.textContent = fileInput.files[0].name;
                fileInputText.style.color = '#1976d2';
                this.selectedAdminAvatarPath = null;
                setAvatarPickerButtonState('adminAvatarBtn', false);
            } else {
                fileInputText.textContent = 'Cihazdan yükle';
                fileInputText.style.color = '#1976d2';
            }
        });

        // Join group modal events
        const closeJoinModal = document.getElementById('closeJoinModal');
        const cancelJoin = document.getElementById('cancelJoin');
        const joinGroupForm = document.getElementById('joinGroupForm');
        const joinModal = document.getElementById('joinGroupModal');
        const cancelJoinRequest = document.getElementById('cancelJoinRequest');
        const goToHomePage = document.getElementById('goToHomePage');

        closeJoinModal.addEventListener('click', () => this.closeJoinModal());
        cancelJoin.addEventListener('click', () => this.closeJoinModal());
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
        document.getElementById('groupsGuestGuide')?.addEventListener('click', (event) => {
            if (event.target === event.currentTarget) dismissGuestGuide();
        });
        joinGroupForm.addEventListener('submit', this.handleJoinGroupRequest.bind(this));
        cancelJoinRequest.addEventListener('click', this.handleCancelJoinRequest.bind(this));
        goToHomePage.addEventListener('click', () => this.goToHomePage());

        // Close join modal when clicking outside
        joinModal.addEventListener('click', (e) => {
            if (e.target === joinModal) {
                this.closeJoinModal();
            }
        });

        // Join modal password toggle
        const joinPasswordToggle = document.getElementById('joinPasswordToggle');
        if (joinPasswordToggle) {
            joinPasswordToggle.addEventListener('click', this.toggleJoinPasswordVisibility.bind(this));
        }

        // Join modal file input
        const joinProfileImageInput = document.getElementById('joinProfileImageInput');
        joinProfileImageInput.addEventListener('change', (e) => {
            const fileInput = e.target;
            const fileInputText = document.querySelector('#joinProfileImageInput').parentElement.querySelector('.file-input-text');
            if (fileInput.files.length > 0) {
                fileInputText.textContent = fileInput.files[0].name;
                fileInputText.style.color = '#1976d2';
                setAvatarPickerButtonState('joinAvatarBtn', false);
            } else {
                fileInputText.textContent = 'Cihazdan yükle';
                fileInputText.style.color = '#1976d2';
            }
        });
    }

    async loadGroups(reset = false) {
        if (this.isLoading) return this.loadingCompletion;

        let finishLoading;
        this.loadingCompletion = new Promise(resolve => { finishLoading = resolve; });

        // Spinner yalnızca sayfanın ilk, boş yüklenişinde gösterilir. Sonsuz
        // kaydırma istekleri mevcut kartları ve footer konumunu oynatmamalıdır.
        const isInitialLoad = reset && this.currentPage === 0 && this.groups.length === 0;
        this.isLoading = true;
        if (isInitialLoad) {
            this.showLoading(true, true);
        }

        try {
            // İlk yükleme ise önce kullanıcının gruplarını yükle
            if (reset && this.currentPage === 0) {
                await this.loadUserGroups();
                // Kullanıcının grupları yüklendikten sonra normal grupları yükle
                const skip = 0;
                const response = await fetch(`/api/groups?skip=${skip}&limit=${this.groupsPerPage}&search=${this.searchQuery}`);
                
                if (response.ok) {
                    const data = await response.json();
                    if (!this.searchQuery && typeof data.total === 'number') {
                        this.totalPublicGroups = data.total;
                    }
                    // Sadece kullanıcının gruplarında olmayan grupları ekle
                    const userGroupIds = new Set(Object.keys(LocalStorageManager.getGroups()));
                    
                    const newGroups = data.groups.filter(group => !userGroupIds.has(group.groupId));
                    this.groups = [...this.groups, ...newGroups];
                    this.filteredGroups = this.groups;
                    await this.loadMemberCounts(newGroups);
                    this.renderGroups();
                    this.currentPage++;
                }
            } else {
                // Normal infinite scroll
                this.showMoreLoader();
                const skip = this.currentPage * this.groupsPerPage;
                const exclude = encodeURIComponent(this.groups.map(g => g.groupId).join(','));
                const response = await fetch(`/api/groups?skip=${skip}&limit=${this.groupsPerPage}&search=${this.searchQuery}&exclude=${exclude}`);

                if (!response.ok) {
                    throw new Error('Failed to fetch groups');
                }

                const data = await response.json();

                if (!this.searchQuery && typeof data.total === 'number') {
                    this.totalPublicGroups = data.total;
                }

                // Sadece yeni grupları ekle (duplicate kontrolü)
                const existingGroupIds = new Set(this.groups.map(g => g.groupId));
                const newGroups = data.groups.filter(group => !existingGroupIds.has(group.groupId));
                this.groups = [...this.groups, ...newGroups];

                this.filteredGroups = this.groups;
                await this.loadMemberCounts(newGroups);
                this.hideMoreLoader();
                this.renderGroups({ entrance: 'fade' });
                this.currentPage++;

                // Eğer yüklenen grup sayısı limit'ten azsa, daha fazla grup yok demektir
                if (data.groups.length < this.groupsPerPage) {
                    return { groups: data.groups, hasMore: false };
                }

                return { groups: data.groups, hasMore: true };
            }

        } catch (error) {
            console.error('Error loading groups:', error);
            this.showError('Gruplar yüklenirken hata oluştu. Lütfen internet bağlantınızı kontrol edin ve sayfayı yenileyin.');
            return { groups: [], hasMore: false };
        } finally {
            this.isLoading = false;
            if (isInitialLoad) {
                this.showLoading(false);
            }
            this.hideMoreLoader();
            this.renderGroups();
            finishLoading();
            this.loadingCompletion = null;
        }
    }

    async loadUserGroups() {
        try {
            const memberships = LocalStorageManager.getMemberships();
            const userGroupsData = memberships.map(item => ({
                groupId: item.groupId,
                groupName: item.groupName,
                description: item.description,
                groupImage: item.groupImage,
                visibility: item.visibility,
                amountType: item.amountType,
                readingEditPolicy: item.readingEditPolicy,
                autoMarkUnread: item.autoMarkUnread,
                userAuthority: item.authority,
                monthStats: item.monthStats
            }));

            memberships.forEach(item => this.memberCounts.set(item.groupId, item.memberCount || 0));

            if (userGroupsData.length > 0) {
                // Kullanıcının gruplarını en başa ekle
                this.groups = [...userGroupsData, ...this.groups];
                this.filteredGroups = this.groups;
                this.renderGroups();
            }
        } catch (error) {
            console.error('Error loading user groups:', error);
        }
    }

    async loadMemberCounts(groups) {
        try {
            const promises = groups.map(async (group) => {
                if (!this.memberCounts.has(group.groupId)) {
                    const response = await fetch(`/api/groups/${group.groupId}/member-count`);
                    if (response.ok) {
                        const data = await response.json();
                        this.memberCounts.set(group.groupId, data.count);
                    } else {
                        this.memberCounts.set(group.groupId, 0);
                    }
                }
            });

            await Promise.all(promises);
        } catch (error) {
            console.error('Error loading member counts:', error);
        }
    }

    // Grupları öncelik sırasına göre sırala
    sortGroupsByPriority(groups) {
        const userGroups = LocalStorageManager.getGroups();
        const joinRequests = LocalStorageManager.getJoinRequests();
        
        return groups.sort((a, b) => {
            const aInUserGroups = Object.hasOwn(userGroups, a.groupId);
            const bInUserGroups = Object.hasOwn(userGroups, b.groupId);
            const aInJoinRequests = Object.hasOwn(joinRequests, a.groupId);
            const bInJoinRequests = Object.hasOwn(joinRequests, b.groupId);
            
            // 1. Öncelik: Yetki sahibi olduğumuz gruplar
            if (aInUserGroups && !bInUserGroups) return -1;
            if (!aInUserGroups && bInUserGroups) return 1;
            
            // 2. Öncelik: Katılma isteği gönderdiğimiz gruplar
            if (aInJoinRequests && !bInJoinRequests && !aInUserGroups && !bInUserGroups) return -1;
            if (!aInJoinRequests && bInJoinRequests && !aInUserGroups && !bInUserGroups) return 1;
            
            // 3. Rastgele sıralama (aynı öncelik seviyesindeki gruplar için)
            return 0;
        });
    }

    renderGroups(options = {}) {
        const groupsGrid = document.getElementById('groupsGrid');
        const noResults = document.getElementById('noResults');
        const noPublicGroups = document.getElementById('noPublicGroups');
        if (!groupsGrid || !noResults) return;
        
        // Grupları sırala: 1) Yetki sahibi olduğumuz gruplar, 2) Katılma isteği gönderdiğimiz gruplar, 3) Rastgele gruplar
        const sortedGroups = this.sortGroupsByPriority(this.filteredGroups);
        
        const cardsById = new Map(
            Array.from(groupsGrid.querySelectorAll('.group-card'))
                .map(card => [String(card.getAttribute('data-group-id')), card])
        );
        const resultsCardIds = new Set(sortedGroups.map(group => String(group.groupId)));

        // Remove cards that are no longer in the results
        cardsById.forEach((card, id) => {
            const isPersistentUserCard = this.searchQuery === '' && (
                card.classList.contains('user-group') ||
                Object.hasOwn(LocalStorageManager.getGroups(), id)
            );

            if (resultsCardIds.has(id) || isPersistentUserCard) {
                const pendingRemoval = this.pendingCardRemovals.get(id);
                if (pendingRemoval) {
                    clearTimeout(pendingRemoval);
                    this.pendingCardRemovals.delete(id);
                }
                card.classList.remove('hide');
                return;
            }

            if (this.pendingCardRemovals.has(id)) return;

            card.classList.add('hide');
            const removalTimer = setTimeout(() => {
                this.pendingCardRemovals.delete(id);

                const isStillInResults = this.filteredGroups.some(group => String(group.groupId) === id);
                if (isStillInResults) {
                    card.classList.remove('hide');
                    return;
                }

                card.remove();
            }, 300);
            this.pendingCardRemovals.set(id, removalTimer);
        });

        // Add new cards
        sortedGroups.forEach(group => {
            const groupId = String(group.groupId);
            if (!cardsById.has(groupId)) {
                const groupCard = this.createGroupCard(group);
                const animateEntrance = options.animateEntrance !== false
                    && !groupCard.classList.contains('user-group');
                if (animateEntrance && options.entrance === 'fade') {
                    // Kaydırınca gelen kartlar sayfa açılışındaki gibi yalnızca opaklıkla belirir.
                    groupCard.classList.add('is-entering');
                    groupCard.addEventListener('animationend', () => groupCard.classList.remove('is-entering'), { once: true });
                } else if (animateEntrance) {
                    groupCard.classList.add('hide');
                }
                groupsGrid.appendChild(groupCard);
                cardsById.set(groupId, groupCard);
                if (animateEntrance && options.entrance !== 'fade') {
                    setTimeout(() => groupCard.classList.remove('hide'), 50);
                }
            }
        });

        if (this.filteredGroups.length === 0 && !this.isLoading) {
            if (this.searchQuery) {
                noResults.style.display = 'block';
                if (noPublicGroups) noPublicGroups.style.display = 'none';
            } else if (this.totalPublicGroups === 0) {
                noResults.style.display = 'none';
                if (noPublicGroups) noPublicGroups.style.display = 'block';
            } else {
                noResults.style.display = 'none';
                if (noPublicGroups) noPublicGroups.style.display = 'none';
            }
        } else {
            noResults.style.display = 'none';
            if (noPublicGroups) noPublicGroups.style.display = 'none';
        }

        this.updateSectionHeadings();
    }

    // Hiçbir grubu olmayan (ilk kez gelen) ziyaretçiye kartlardaki iki yolu anlatan kısa rehber.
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

        if (dismissed || LocalStorageManager.getMemberships().length > 0) {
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

    // Üyesi olunan gruplar varsa listeyi "Gruplarım" ve "Diğer gruplar" diye ayırır (aramada ayrılmaz).
    updateSectionHeadings() {
        const grid = document.getElementById('groupsGrid');
        if (!grid) return;

        const anchors = new Map();
        if (!this.searchQuery) {
            const cards = Array.from(grid.querySelectorAll('.group-card'));
            const firstUserCard = cards.find(card => card.classList.contains('user-group'));
            const firstOtherCard = cards.find(card => !card.classList.contains('user-group'));
            if (firstUserCard && firstOtherCard) {
                anchors.set(firstUserCard, 'Gruplarım');
                anchors.set(firstOtherCard, 'Diğer gruplar');
            }
        }

        // Başlıklar yeniden kurulmaz: yalnız yeri ya da metni değişenler değiştirilir (titreme olmasın).
        grid.querySelectorAll('.groups-section-title').forEach(title => {
            const next = title.nextElementSibling;
            if (!next || anchors.get(next) !== title.textContent) title.remove();
        });
        anchors.forEach((text, card) => {
            if (card.previousElementSibling?.classList.contains('groups-section-title')) return;
            const title = document.createElement('h2');
            title.className = 'groups-section-title';
            title.textContent = text;
            card.before(title);
        });
    }


    handleSearch(e) {
        const query = e.target.value.trim().toLowerCase();
        this.searchQuery = query;

        const clearBtn = document.getElementById('clearSearch');
        clearBtn.style.display = query ? 'block' : 'none';

        // Debounce search
        clearTimeout(this.searchTimeout);
        this.searchTimeout = setTimeout(() => {
            this.performSearch();
        }, CONFIG.SEARCH_DEBOUNCE_MS);
    }

    async performSearch() {
        if (this.searchQuery === '') {
            this.filteredGroups = this.groups;
            this.renderGroups();
            return;
        }

        try {
            this.isLoading = true;
            this.showLoading(true);
            this.renderGroups();
            const response = await fetch(`/api/groups?search=${this.searchQuery}&limit=50`);

            if (!response.ok) {
                throw new Error('Search failed');
            }

            const data = await response.json();
            this.filteredGroups = data.groups;

            await this.loadMemberCounts(this.filteredGroups);

        } catch (error) {
            console.error('Search error:', error);
            this.showError('Search failed. Please try again.');
        } finally {
            this.isLoading = false;
            this.showLoading(false);
            this.renderGroups();
        }
    }

    clearSearch() {
        const searchInput = document.getElementById('searchInput');
        const clearBtn = document.getElementById('clearSearch');

        searchInput.value = '';
        this.searchQuery = '';
        clearBtn.style.display = 'none';

        this.filteredGroups = this.groups;
        this.renderGroups();
    }

    setupInfiniteScroll() {
        let ticking = false;
        let lastLoadTime = 0;
        let retryTimer = null;
        let hasMoreGroups = true;
        let loadedGroupIds = new Set();

        // Yalnızca Gruplar sekmesi görünürken yüklenir: başka sekmede (ör. Makaleler) en alta inmek
        // burada gizlice grup çekmesin.
        const isGridVisible = () => {
            const grid = document.getElementById('groupsGrid');
            return Boolean(grid && grid.offsetParent !== null);
        };

        const loadMoreIfNeeded = () => {
            if (this.isLoading || this.searchQuery !== '' || !hasMoreGroups || !isGridVisible()) return;
            const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
            if (scrollTop + clientHeight < scrollHeight - CONFIG.SCROLL_THRESHOLD_PX) return;
            const wait = CONFIG.MIN_LOAD_INTERVAL_MS - (Date.now() - lastLoadTime);
            if (wait > 0) {
                // Çok sık istek atılmasın; süre dolunca yeniden bakılır.
                window.clearTimeout(retryTimer);
                retryTimer = window.setTimeout(loadMoreIfNeeded, wait + 20);
                return;
            }
            lastLoadTime = Date.now();
            this.loadGroups();
        };

        window.addEventListener('scroll', () => {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(() => {
                ticking = false;
                loadMoreIfNeeded();
            });
        }, { passive: true });

        // hasMoreGroups'u güncellemek için loadGroups'u override et
        const originalLoadGroups = this.loadGroups.bind(this);
        this.loadGroups = async (reset = false) => {
            const result = await originalLoadGroups(reset);

            if (result && result.groups) {
                // Yeni gelen grupları kontrol et
                const newGroups = result.groups.filter(group => !loadedGroupIds.has(group.groupId));

                // Eğer yeni grup yoksa veya çok az varsa daha fazla grup yok demektir
                if (newGroups.length === 0 || result.groups.length < this.groupsPerPage) {
                    hasMoreGroups = false;
                }

                // Yüklenen grup ID'lerini kaydet
                result.groups.forEach(group => loadedGroupIds.add(group.groupId));
            }

            // Kartlar ekranı doldurmadıysa (geniş/uzun ekran) kaydırma olayı gelmez; yeniden bakılır.
            if (hasMoreGroups) window.setTimeout(loadMoreIfNeeded, CONFIG.MIN_LOAD_INTERVAL_MS + 50);

            return result;
        };
    }

    // Davet kodu paneli grup sayfasının misafir kartıyla ortaktır (shared/invite-code-sheet.js).
    openInviteCodeSheet() {
        window.RoTaKipInviteCode?.open();
    }

    // Telefonda alttan açılan "Yeni grup oluştur" panelini aşağı sürükleyerek kapatma (shared/bottom-sheet.js
    // ile aynı kural): içerik kaydırılmışsa önce kaydırma çalışır, panel ancak en üstteyken iner.
    bindSheetSwipeClose(modal) {
        const sheet = modal.querySelector('.group-modal-content');
        if (!sheet) return;
        const sheetMode = window.matchMedia('(max-width: 768px)');
        const drag = { state: 'idle', startX: 0, startY: 0, offset: 0, lastY: 0, lastTime: 0, velocity: 0 };

        const isScrolledInside = (target) => {
            for (let node = target; node; node = node.parentElement) {
                if (node.scrollTop > 0) {
                    const overflowY = window.getComputedStyle(node).overflowY;
                    if (overflowY === 'auto' || overflowY === 'scroll' || node.tagName === 'TEXTAREA') return true;
                }
                if (node === sheet) break;
            }
            return false;
        };

        const setOffset = (offset) => {
            drag.offset = offset;
            sheet.style.transform = `translateY(${offset}px)`;
            const progress = Math.min(1, offset / Math.max(1, sheet.offsetHeight));
            modal.style.background = `rgba(15, 23, 42, ${(0.56 * (1 - progress)).toFixed(3)})`;
        };

        const resetStyles = () => {
            sheet.style.transition = '';
            sheet.style.transform = '';
            modal.style.background = '';
        };

        sheet.addEventListener('touchstart', (event) => {
            drag.state = 'idle';
            if (!sheetMode.matches || event.touches.length !== 1) return;
            const target = event.target instanceof Element ? event.target : null;
            if (!target || isScrolledInside(target)) return;
            const touch = event.touches[0];
            drag.state = 'pending';
            drag.startX = touch.clientX;
            drag.startY = touch.clientY;
            drag.lastY = touch.clientY;
            drag.lastTime = event.timeStamp;
            drag.velocity = 0;
            drag.offset = 0;
        }, { passive: true });

        sheet.addEventListener('touchmove', (event) => {
            if (drag.state === 'idle') return;
            const touch = event.touches[0];
            const dx = touch.clientX - drag.startX;
            const dy = touch.clientY - drag.startY;
            if (drag.state === 'pending') {
                if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
                if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
                    drag.state = 'idle';
                    return;
                }
                drag.state = 'dragging';
                sheet.style.transition = 'none';
                if (document.activeElement instanceof HTMLElement && sheet.contains(document.activeElement)) {
                    document.activeElement.blur();
                }
            }
            if (event.cancelable) event.preventDefault();
            const elapsed = event.timeStamp - drag.lastTime;
            if (elapsed > 0) drag.velocity = (touch.clientY - drag.lastY) / elapsed;
            drag.lastY = touch.clientY;
            drag.lastTime = event.timeStamp;
            setOffset(Math.max(0, dy));
        }, { passive: false });

        const endDrag = () => {
            const wasDragging = drag.state === 'dragging';
            drag.state = 'idle';
            if (!wasDragging) return;
            const shouldClose = drag.offset > Math.min(120, sheet.offsetHeight * 0.3)
                || (drag.offset > 30 && drag.velocity > 0.5);
            if (!shouldClose) {
                sheet.style.transition = 'transform 0.2s ease';
                modal.style.background = '';
                sheet.style.transform = '';
                window.setTimeout(resetStyles, 220);
                return;
            }
            sheet.style.transition = 'transform 0.2s ease';
            sheet.style.transform = 'translateY(100%)';
            window.setTimeout(() => {
                this.closeCreateModal();
                // Panel gizlendikten sonra satır içi stilleri temizle ki bir sonraki açılış normal olsun.
                window.setTimeout(resetStyles, 320);
            }, 200);
        };
        sheet.addEventListener('touchend', endDrag);
        sheet.addEventListener('touchcancel', endDrag);
    }

    openCreateModal() {
        const modal = document.getElementById('createGroupModal');
        modal.style.display = 'flex';
        modal.style.opacity = '1';
        modal.style.visibility = 'visible';
        document.body.style.overflow = 'hidden';

        // Reset to stage 1
        this.createGroupStage = 1;
        this.showCreateGroupStage(1);

        // Update visibility icon based on current selection
        this.updateVisibilityIcon();
    }

    closeCreateModal() {
        const modal = document.getElementById('createGroupModal');
        const form = document.getElementById('createGroupForm');

        modal.style.opacity = '0';
        modal.style.visibility = 'hidden';
        setTimeout(() => {
            modal.style.display = 'none';
        }, 300);
        document.body.style.overflow = 'auto';
        form.reset();
        
        // Reset stages
        this.createGroupStage = 1;
        this.showCreateGroupStage(1);
        
        // Hazır avatar seçimini temizle
        this.selectedAvatarPath = null;
        this.selectedAdminAvatarPath = null;
        
        // Dosya seçim metinlerini sıfırla
        const groupFileInputText = document.querySelector('#groupInfoStage .file-input-text');
        const adminFileInputText = document.querySelector('#adminInfoStage .file-input-text');
        if (groupFileInputText) {
            groupFileInputText.textContent = 'Cihazdan yükle';
            groupFileInputText.style.color = '#1976d2';
        }
        if (adminFileInputText) {
            adminFileInputText.textContent = 'Cihazdan yükle';
            adminFileInputText.style.color = '#1976d2';
        }
        setAvatarPickerButtonState('readyImagesBtn', false);
        setAvatarPickerButtonState('adminAvatarBtn', false);

        if (adminPasswordError) {
            adminPasswordError.style.display = 'none';
        }
    }

    togglePasswordVisibility() {
        const passwordInput = document.getElementById('adminPasswordInput');
        const toggleIcon = document.querySelector('#passwordToggle i');
        
        if (passwordInput.type === 'password') {
            passwordInput.type = 'text';
            toggleIcon.className = 'fas fa-eye-slash';
        } else {
            passwordInput.type = 'password';
            toggleIcon.className = 'fas fa-eye';
        }
    }

    updateVisibilityIcon() {
        const visibilitySelect = document.getElementById('groupVisibilityInput');
        const visibilityIcon = document.querySelector('#groupVisibilityInput').parentElement.querySelector('.input-icon');
        const visibilityInfo = document.getElementById('createGroupVisibilityInfo');
        const infoSpan = visibilityInfo ? visibilityInfo.querySelector('span') : null;
        
        if (visibilitySelect.value === 'public') {
            visibilityIcon.className = 'fas fa-eye input-icon';
            if (infoSpan) infoSpan.textContent = 'Herkes bu grubu görüntüleyebilir.';
        } else if (visibilitySelect.value === 'private') {
            visibilityIcon.className = 'fas fa-eye-slash input-icon';
            if (infoSpan) infoSpan.textContent = 'Sadece üyeler grubu görüntüleyebilir.';
        }
    }

    // Stage management methods
    showCreateGroupStage(stage) {
        const groupInfoStage = document.getElementById('groupInfoStage');
        const adminInfoStage = document.getElementById('adminInfoStage');
        const nextBtn = document.getElementById('nextToAdminInfo');
        const backBtn = document.getElementById('backToGroupInfo');
        const createBtn = document.getElementById('createGroupBtn');
        const cancelBtn = document.getElementById('cancelCreate');
        const modalTitle = document.getElementById('createModalTitle');

        // Stage 1: Grup Bilgileri
        if (stage === 1) {
            groupInfoStage.style.display = 'block';
            adminInfoStage.style.display = 'none';
            
            nextBtn.style.display = 'block';
            backBtn.style.display = 'none';
            createBtn.style.display = 'none';
            cancelBtn.style.display = 'block';
            modalTitle.textContent = 'Yeni Grup Oluştur';
        }
        
        // Stage 2: Yönetici Bilgileri
        if (stage === 2) {
            groupInfoStage.style.display = 'none';
            adminInfoStage.style.display = 'block';
            
            nextBtn.style.display = 'none';
            backBtn.style.display = 'block';
            createBtn.style.display = 'block';
            cancelBtn.style.display = 'none';
            modalTitle.textContent = 'Yönetici Bilgileri';
        }
    }

    nextToAdminInfo() {
        // Validate group info stage
        const groupName = document.getElementById('groupNameInput').value.trim();
        const errors = [];

        if (!groupName) {
            errors.push('Grup ismi zorunludur.');
        }

        if (groupName.length > 40) {
            errors.push('Grup ismi 40 karakterden uzun olamaz.');
        }

        if (errors.length > 0) {
            this.showErrorMessage(errors.join('\n'));
            return;
        }

        this.createGroupStage = 2;
        this.showCreateGroupStage(2);
    }

    backToGroupInfo() {
        this.createGroupStage = 1;
        this.showCreateGroupStage(1);
    }

    // Admin avatar modal methods
    async toggleAdminAvatarModal() {
        const modal = document.getElementById('adminAvatarModal');
        if (modal) {
            const willBeVisible = !modal.classList.contains('show');
            modal.classList.toggle('show');
            
            // Modal açılıyorsa ve avatar'lar henüz yüklenmediyse, yükle
            if (willBeVisible && !this.adminAvatarsLoaded) {
                await this.loadAdminAvatarOptions();
                this.adminAvatarsLoaded = true;
            }
        }
    }

    async loadAdminAvatarOptions() {
        const avatarGrid = document.getElementById('adminAvatarGrid');
        if (!avatarGrid) return;

        try {
            window.avatarPicker?.showSkeleton(avatarGrid);
            const response = await fetch('/api/user-avatars');
            const avatars = await response.json();
            
            avatarGrid.innerHTML = '';
            
            avatars.forEach((avatar, index) => {
                const avatarItem = document.createElement('div');
                avatarItem.className = 'avatar-pick-item';
                avatarItem.innerHTML = `<img src="/userAvatars/${avatar}" alt="Avatar ${index + 1}">`;
                
                window.avatarPicker?.decorate(avatarItem, index);
                
                avatarItem.addEventListener('click', () => this.selectAdminAvatar(avatar));
                avatarGrid.appendChild(avatarItem);
            });
        } catch (error) {
            console.error('Admin avatar yükleme hatası:', error);
            avatarGrid.innerHTML = '<p>Avatar yüklenirken hata oluştu.</p>';
        }
    }

    selectAdminAvatar(avatar) {
        const fileInputText = document.querySelector('#adminInfoStage .file-input-text');
        if (fileInputText) {
            fileInputText.textContent = 'Cihazdan yükle';
            fileInputText.style.color = '#1976d2';
        }
        setAvatarPickerButtonState('adminAvatarBtn', true);
        
        this.selectedAdminAvatarPath = `/userAvatars/${avatar}`;
        
        const adminProfileImageInput = document.getElementById('adminProfileImageInput');
        if (adminProfileImageInput) {
            adminProfileImageInput.value = '';
        }
        
        this.toggleAdminAvatarModal();
    }

    setCreateGroupSubmitting(isSubmitting) {
        this.isCreatingGroup = isSubmitting;
        const createBtn = document.getElementById('createGroupBtn');
        if (!createBtn) return;
        if (isSubmitting) {
            createBtn.disabled = true;
            createBtn.dataset.originalText = createBtn.textContent;
            createBtn.textContent = 'Oluşturuluyor...';
        } else {
            createBtn.disabled = false;
            if (createBtn.dataset.originalText) {
                createBtn.textContent = createBtn.dataset.originalText;
                delete createBtn.dataset.originalText;
            }
        }
    }

    async handleCreateGroup(event) {
        event.preventDefault();
        if (this.isCreatingGroup) return;
        
        const groupNameEl = document.getElementById('groupNameInput');
        const groupDescEl = document.getElementById('groupDescInput');
        const adminUserNameEl = document.getElementById('adminUserNameInput');
        const adminNameEl = document.getElementById('adminNameInput');
        const adminPasswordEl = document.getElementById('adminPasswordInput');

        const groupName = groupNameEl ? groupNameEl.value.trim() : '';
        const groupDescription = groupDescEl ? groupDescEl.value.trim() : '';
        const adminUserName = adminUserNameEl ? adminUserNameEl.value.trim() : '';
        const adminName = adminNameEl ? adminNameEl.value.trim() : '';
        const adminPassword = adminPasswordEl ? adminPasswordEl.value.trim() : '';
        const groupImageInput = document.getElementById('groupImageInput');
        const adminProfileImageInput = document.getElementById('adminProfileImageInput');
        const visibility = document.getElementById('groupVisibilityInput').value;

        // Karakter limiti kontrolü
        const errors = [];

        // Kontroller
        if (!groupName || !adminUserName || !adminName || !adminPassword) {
            errors.push('Lütfen tüm zorunlu alanları doldurun.');
        }

        if (groupName.length > 40) {
            errors.push('Grup ismi 40 karakterden uzun olamaz.');
        }
        
        if (groupDescription.length > 200) {
            errors.push('Grup açıklaması 200 karakterden uzun olamaz.');
        }
        
        if (adminUserName.length > 40) {
            errors.push('Kullanıcı adı 40 karakterden uzun olamaz.');
        }
        
        if (adminName.length > 40) {
            errors.push('Yönetici adı 40 karakterden uzun olamaz.');
        }
        
        if (adminPassword.length > 40) {
            errors.push('Yönetici şifresi 40 karakterden uzun olamaz.');
        }
        if (adminPassword && adminPassword.length < 6) {
            errors.push('Yönetici şifresi en az 6 karakter olmalıdır.');
        }

        // Hata varsa göster
        if (errors.length > 0) {
            const adminPasswordError = document.getElementById('adminPasswordError');
            if (adminPasswordError) {
                adminPasswordError.textContent = errors.join('\n');
                adminPasswordError.style.display = 'block';
            }
            return;
        } else {
            const adminPasswordError = document.getElementById('adminPasswordError');
            if (adminPasswordError) {
                adminPasswordError.style.display = 'none';
            }
        }

        const formData = new FormData();
        formData.append('groupName', groupName);
        formData.append('description', groupDescription);
        formData.append('adminUserName', adminUserName);
        formData.append('adminName', adminName);
        formData.append('adminPassword', adminPassword);
        formData.append('visibility', visibility);
        
        // Grup resmi
        if (this.selectedAvatarPath) {
            formData.append('selectedGroupAvatarPath', this.selectedAvatarPath);
        } else if (groupImageInput.files[0]) {
            formData.append('groupImage', groupImageInput.files[0]);
        }
        
        // Admin profil resmi
        if (this.selectedAdminAvatarPath) {
            formData.append('selectedAdminAvatarPath', this.selectedAdminAvatarPath);
        } else if (adminProfileImageInput.files[0]) {
            formData.append('adminProfileImage', adminProfileImageInput.files[0]);
        }

        this.setCreateGroupSubmitting(true);
        try {
            const response = await fetch('/api/groups', {
                method: 'POST',
                body: formData
            });

            const result = await response.json();

            if (result.success) {
                // Yeni sistem ile admin girişi yap
                LocalStorageManager.loginUser(result.group.groupId, result.userId, 'admin', adminUserName, result.group.groupName, adminName);
                window.invalidateRoTaKipGroupCache?.(result.group.groupId);
                
                this.closeCreateModal();
                navigateFromGroupDirectory(`/grup/${encodeURIComponent(result.group.groupId)}/`);
            } else {
                alert(`Grup oluşturulamadı: ${result.error}`);
            }
        } catch (error) {
            console.error('Grup oluşturma hatası:', error);
            alert('Grup oluşturulurken bir hata oluştu.');
        } finally {
            this.setCreateGroupSubmitting(false);
        }
    }

    // Grup kartı oluşturma
    createGroupCard(group) {
        const memberCount = this.memberCounts.get(group.groupId) || 0;
        const openGroup = () => {
            navigateFromGroupDirectory(`/grup/${encodeURIComponent(group.groupId)}/`);
        };
        
        // Kullanıcının grupları için private kontrolü yapma
        const isUserGroup = Object.hasOwn(LocalStorageManager.getGroups(), group.groupId);
        
        const isPrivate = group.visibility === 'private' && !isUserGroup;

        let avatarHtml;
        if (group.groupImage) {
            avatarHtml = `<img src="${window.escapeHtml(window.safeImageSrc(group.groupImage, '/images/open-book.webp'))}" alt="${this.escapeHtml(group.groupName)}" class="group-avatar-image group-avatar-image-loading" onload="this.classList.remove('group-avatar-image-loading')" onerror="this.classList.remove('group-avatar-image-loading'); this.src='/images/open-book.webp'">`;
        } else {
            const groupInitial = group.groupName.charAt(0).toUpperCase();
            avatarHtml = `<span>${groupInitial}</span>`;
        }

        // Gizli grup için kilit ikonu (sadece kullanıcının grubu değilse)
        const lockIcon = isPrivate ? '<img src="/images/lock.webp" alt="Kilit" title="Gizli Grup" class="private-group-lock">' : '';
        
        const monthStatChip = this.getMonthStatHtml(group);

        // Kullanıcının grubu için özel işaret - yetkiye göre
        let userGroupIcon = '';
        if (isUserGroup) {
            const userAuthority = group.userAuthority || 'member';
            const iconClass = userAuthority === 'admin' ? 'fas fa-user-shield' : 'fas fa-user';
            const badgeClass = userAuthority === 'admin' ? 'user-group-badge admin-badge' : 'user-group-badge member-badge';
            userGroupIcon = `<div class="${badgeClass}"><i class="${iconClass}"></i></div>`;
        }

        const card = document.createElement('div');
        card.setAttribute('data-group-id', group.groupId);
        // Kullanıcının grubu ise özel class ekle
        if (isUserGroup) {
            card.className = isPrivate ? 'group-card private-group user-group' : 'group-card user-group';
        } else {
            card.className = isPrivate ? 'group-card private-group' : 'group-card';
        }

        card.innerHTML = `
            <div class="group-header">
                <div class="group-avatar">
                    ${avatarHtml}
                </div>
                <div class="group-info">
                    <h3 class="group-name">${this.escapeHtml(group.groupName)}</h3>
                    <p class="group-id">@${this.escapeHtml(group.groupId)}</p>
                </div>
                ${lockIcon}
                ${userGroupIcon}
            </div>
            <div>
               <span class="groupDescription">${this.escapeHtml((group.description || '').substring(0, 100))}</span>
            </div>

        <div class="group-stats">
            <div class="stat-item">
                <i class="fas fa-users"></i>
                <span class="member-count"><span class="memberCount">${memberCount}</span> üye</span>
            </div>
            ${monthStatChip}
        </div>
    `;

        // Kartta düğme yok: kartın tamamı grubu açar (private gruplar da dahil). Giriş / katılma seçenekleri grup sayfasındadır.
        card.addEventListener('click', openGroup);

        if (monthStatChip) this.statsResizeObserver?.observe(card.querySelector('.group-stats'));

        return card;
    }

    // Alt şeritteki iki chip yan yana sığmıyorsa ikincisi alt satıra düşmez: "Bu ay" öneki gizlenir (.is-compact).
    fitStatChips(stats) {
        const chips = stats.querySelectorAll('.stat-item');
        if (chips.length < 2 || !stats.clientWidth) return;
        stats.classList.remove('is-compact');
        if (chips[1].offsetTop > chips[0].offsetTop) stats.classList.add('is-compact');
    }

    // Kaydırarak yeni sayfa istenirken listenin altında Videolar sekmesindeki gibi üç noktalı yükleyici gösterilir.
    showMoreLoader() {
        const grid = document.getElementById('groupsGrid');
        if (!grid || document.getElementById('groupsMoreLoader')) return;
        const loader = document.createElement('div');
        loader.id = 'groupsMoreLoader';
        loader.className = 'groups-more-loader';
        loader.setAttribute('aria-label', 'Gruplar yükleniyor');
        loader.innerHTML = '<span></span><span></span><span></span>';
        grid.after(loader);
    }

    hideMoreLoader() {
        document.getElementById('groupsMoreLoader')?.remove();
    }

    showLoading(show, reservePageSpace = false) {
        const loadingSpinner = document.getElementById('loadingSpinner');
        if (!loadingSpinner) return;
        const groupsSection = loadingSpinner.closest('.groups-section');

        loadingSpinner.style.display = show ? 'block' : 'none';
        groupsSection?.classList.toggle('is-initial-loading', show && reservePageSpace);
    }

    showError(message) {
        const toast = document.createElement('div');
        toast.className = 'toast toast-error';
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => {
            toast.classList.add('toast-hide');
            setTimeout(() => {
                if (document.body.contains(toast)) {
                    document.body.removeChild(toast);
                }
            }, 300);
        }, 3000);
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Hazır görseller modal'ını aç/kapat
    toggleReadyImagesModal() {
        const modal = document.getElementById('groupsDirectoryReadyImagesModal');
        if (modal.classList.contains('show')) {
            this.closeReadyImagesModal();
        } else {
            this.openReadyImagesModal();
        }
    }

    async openReadyImagesModal() {
        const modal = document.getElementById('groupsDirectoryReadyImagesModal');
        modal.classList.add('show');
        document.body.style.overflow = 'hidden';
        
        // Avatar'ları sadece ilk açılışta yükle
        if (!this.avatarsLoaded) {
            await this.loadAvatarOptions();
            this.avatarsLoaded = true;
        }
    }

    closeReadyImagesModal() {
        const modal = document.getElementById('groupsDirectoryReadyImagesModal');
        modal.classList.remove('show');
        document.body.style.overflow = 'auto';
    }

    // Hazır avatar seçeneklerini yükle
    async loadAvatarOptions() {
        try {
            window.avatarPicker?.showSkeleton(document.getElementById('groupsDirectoryAvatarGrid'));
            const response = await fetch('/api/group-avatars');
            if (response.ok) {
                const avatars = await response.json();
                const avatarGrid = document.getElementById('groupsDirectoryAvatarGrid');
                
                avatarGrid.innerHTML = '';
                
                if (avatars.length === 0) {
                    avatarGrid.innerHTML = `
                        <div style="grid-column: 1 / -1; text-align: center; padding: 20px; color: #6c757d;">
                            <i class="fa-solid fa-images" style="font-size: 24px; margin-bottom: 10px; display: block;"></i>
                            <p>Henüz hazır görsel bulunmuyor.</p>
                            <small>groupAvatars klasörüne resim dosyaları ekleyin.</small>
                        </div>
                    `;
                    return;
                }
                
                avatars.forEach((avatar, index) => {
                    const avatarItem = document.createElement('div');
                    avatarItem.className = 'avatar-pick-item';
                    avatarItem.dataset.avatarPath = avatar.path;
                    
                    avatarItem.innerHTML = `
                        <img src="${avatar.path}" alt="Avatar">
                        <div class="avatar-pick-check">
                            <i class="fa-solid fa-check"></i>
                        </div>
                    `;
                    
                    window.avatarPicker?.decorate(avatarItem, index);
                    
                    avatarItem.addEventListener('click', () => this.selectAvatar(avatar.path, avatarItem));
                    avatarGrid.appendChild(avatarItem);
                });
            } else {
                console.error('Avatar seçenekleri yüklenemedi');
            }
        } catch (error) {
            console.error('Avatar yükleme hatası:', error);
        }
    }

    // Avatar seç
    selectAvatar(avatarPath, avatarElement) {
        // Önceki seçimi kaldır
        document.querySelectorAll('#groupsDirectoryAvatarGrid .avatar-pick-item').forEach(item => {
            item.classList.remove('selected');
        });
        
        // Yeni seçimi işaretle
        avatarElement.classList.add('selected');
        
        // Modal'ı kapat
        this.closeReadyImagesModal();
        
        // Seçilen avatar'ı sakla (grup oluşturulurken kullanılacak)
        this.selectedAvatarPath = avatarPath;
        
        // Dosya input'unu temizle
        const fileInput = document.getElementById('groupImageInput');
        fileInput.value = '';
        
        // Avatar seçimini kendi düğmesinde göster
        const fileInputText = document.querySelector('.file-input-text');
        fileInputText.textContent = 'Cihazdan yükle';
        fileInputText.style.color = '#1976d2';
        setAvatarPickerButtonState('readyImagesBtn', true);
    }

    // Katılma isteği durumlarını kontrol et
    async checkJoinRequestStatuses() {
        const joinRequests = LocalStorageManager.getJoinRequests();
        const entries = Object.entries(joinRequests);
        
        if (entries.length === 0) return;

        let membershipChanged = false;

        // Kabul edilen istekler oturumu değiştirdiği için kontrolleri sırayla yap.
        for (const [groupId, storedRequest] of entries) {
            if (typeof storedRequest !== 'string') {
                LocalStorageManager.removeJoinRequest(groupId);
                continue;
            }
            const requestId = storedRequest;
            try {
                const response = await fetch(`/api/join-request-status-by-id/${requestId}`, {
                    method: 'POST'
                });
                if (!response.ok) {
                    LocalStorageManager.removeJoinRequest(groupId);
                    continue;
                }
                
                const data = await response.json();
                
                switch (data.status) {
                    case 'none':
                        LocalStorageManager.removeJoinRequest(groupId);
                        break;
                        
                    case 'accepted':
                        LocalStorageManager.removeJoinRequest(groupId);
                        window.invalidateRoTaKipGroupCache?.(groupId);
                        membershipChanged = true;
                        this.showSuccessMessage(
                            `"${data.groupName || 'Bilinmeyen Grup'}" grubuna katılma isteğiniz kabul edildi!`
                        );
                        break;
                        
                    case 'rejected':
                        await fetch(`/api/delete-join-request/${requestId}`, {
                            method: 'DELETE'
                        });
                        LocalStorageManager.removeJoinRequest(groupId);
                        this.showErrorMessage(
                            `"${data.groupName || 'Bilinmeyen Grup'}" grubuna katılma isteğiniz reddedildi.`
                        );
                        break;
                        
                    case 'pending':
                        this.joinRequestStatuses.set(groupId, data);
                        break;
                }
            } catch (error) {
                console.error(`Katılma isteği durum kontrol hatası (${groupId}):`, error);
                LocalStorageManager.removeJoinRequest(groupId);
            }
        }

        // Kabul endpoint'i üyeliği sunucu oturumuna ekler. Kart oluşturulmadan önce
        // grup adı, resmi, açıklaması ve üye sayısını tam olarak yeniden al.
        if (membershipChanged) {
            await LocalStorageManager.refreshMemberships();
        }
    }

    // Grubun bu ayki okuması; henüz okuma yoksa (ya da veri gelmediyse) kartta hiç gösterilmez.
    getMonthStatHtml(group) {
        const total = Number(group.monthStats?.total) || 0;
        if (total <= 0) return '';
        const unit = group.amountType === 'dakika' ? 'dk' : 'sayfa';
        return `<div class="stat-item"><i class="fas fa-book-open"></i><span class="member-count"><span class="stat-prefix">Bu ay </span><span class="memberCount">${total.toLocaleString('tr-TR')}</span> ${unit}</span></div>`;
    }

    // Katılma modalını aç
    openJoinModal(group) {
        this.currentJoinGroup = group;
        
        // Eğer zaten istek varsa iptal etme onayı göster
        if (LocalStorageManager.hasJoinRequest(group.groupId)) {
            this.showCancelConfirmModal(group);
            return;
        }
        
        // Modal içeriğini güncelle
        document.getElementById('joinGroupName').textContent = group.groupName;
        document.getElementById('joinGroupId').textContent = `@${group.groupId}`;
        document.getElementById('joinGroupAvatar').src = group.groupImage || '/images/open-book.webp';
        
        // Formu sıfırla
        document.getElementById('joinGroupForm').reset();
        const joinFileInputText = document.querySelector('#joinProfileImageInput').parentElement.querySelector('.file-input-text');
        joinFileInputText.textContent = 'Cihazdan yükle';
        joinFileInputText.style.color = '#1976d2';
        setAvatarPickerButtonState('joinAvatarBtn', false);
        
        // Form alanlarını tekrar göster (sadece join modal içinde)
        const joinModal = document.getElementById('joinGroupModal');
        joinModal.querySelector('.join-modal-content').classList.remove('is-success');
        const joinInfoSection = joinModal.querySelector('.join-info-section');
        const formSections = joinModal.querySelectorAll('.form-section');
        
        if (joinInfoSection) {
            joinInfoSection.style.display = 'block';
        }
        
        formSections.forEach(section => {
            section.style.display = 'block';
        });
        
        // Durum mesajını ve açıklamayı gizle
        document.getElementById('joinStatusMessage').style.display = 'none';
        
        // Butonları sıfırla
        document.getElementById('submitJoinRequest').style.display = 'block';
        document.getElementById('cancelJoin').style.display = 'block';
        const successActions = document.getElementById('successActions');
        successActions.style.display = 'none';
        successActions.classList.remove('show');
        
        // Modal'ı göster
        const modal = document.getElementById('joinGroupModal');
        modal.style.display = 'flex';
        modal.style.opacity = '1';
        modal.style.visibility = 'visible';
        document.body.style.overflow = 'hidden';
    }

    // Katılma modalını kapat
    closeJoinModal() {
        const modal = document.getElementById('joinGroupModal');
        modal.style.opacity = '0';
        modal.style.visibility = 'hidden';
        setTimeout(() => {
            modal.style.display = 'none';
        }, 300);
        document.body.style.overflow = 'auto';
        this.currentJoinGroup = null;
    }

    // Katılma isteği gönder
    async handleJoinGroupRequest(event) {
        event.preventDefault();
        
        if (!this.currentJoinGroup) return;

        const userNameEl = document.getElementById('joinUserNameInput');
        const memberNameEl = document.getElementById('joinMemberNameInput');
        const memberPasswordEl = document.getElementById('joinMemberPasswordInput');
        const profileImageInput = document.getElementById('joinProfileImageInput');

        // Kayıt öncesi trim
        const userName = userNameEl ? userNameEl.value.trim() : '';
        const memberName = memberNameEl ? memberNameEl.value.trim() : '';
        const memberPassword = memberPasswordEl ? memberPasswordEl.value.trim() : '';

        // Validasyon
        const errors = [];
        if (!userName || !memberName || !memberPassword) {
            errors.push('Lütfen tüm zorunlu alanları doldurun.');
        }
        if (userName.length > 40) {
            errors.push('Kullanıcı adı 40 karakterden uzun olamaz.');
        }
        if (memberName.length > 40) {
            errors.push('Üye adı 40 karakterden uzun olamaz.');
        }
        if (memberPassword.length > 40) {
            errors.push('Üye şifresi 40 karakterden uzun olamaz.');
        }
        if (memberPassword && memberPassword.length < 6) {
            errors.push('Üye şifresi en az 6 karakter olmalıdır.');
        }

        if (errors.length > 0) {
            const errorDiv = document.getElementById('joinPasswordError');
            errorDiv.textContent = errors.join('\n');
            errorDiv.style.display = 'block';
            return;
        } else {
            document.getElementById('joinPasswordError').style.display = 'none';
        }

        const formData = new FormData();
        formData.append('groupId', this.currentJoinGroup.groupId);
        formData.append('userName', userName);
        formData.append('memberName', memberName);
        formData.append('userPassword', memberPassword);
        
        if (profileImageInput.files[0]) {
            formData.append('profileImage', profileImageInput.files[0]);
        }
        
        const selectedAvatarPath = avatarModalManager ? avatarModalManager.getSelectedAvatarPath() : null;
        if (selectedAvatarPath) {
            formData.append('selectedAvatarPath', selectedAvatarPath);
        }

        try {
            const response = await fetch('/api/join-group-request', {
                method: 'POST',
                body: formData
            });

            const result = await response.json();

            if (result.success) {
                // Başarılı
                LocalStorageManager.addJoinRequest(this.currentJoinGroup.groupId, result.requestId);
                this.joinRequestStatuses.set(this.currentJoinGroup.groupId, { status: 'pending' });
                
                // UI'yi güncelle - başarı paneli göster
                this.showSuccessPanel();
            } else {
                this.showErrorMessage(result.error || 'Katılma isteği gönderilemedi.');
            }
        } catch (error) {
            console.error('Katılma isteği hatası:', error);
            this.showErrorMessage('Katılma isteği gönderilirken bir hata oluştu.');
        }
    }

    // Katılma isteğini iptal et
    async handleCancelJoinRequest(group = null) {
        const targetGroup = group || this.currentJoinGroup;
        
        if (!targetGroup || !targetGroup.groupId) {
            console.error('Grup bilgisi bulunamadı');
            return;
        }

        const requestId = LocalStorageManager.getJoinRequestId(targetGroup.groupId);
        if (!requestId) {
            console.error('RequestId bulunamadı:', targetGroup.groupId);
            return;
        }

        try {
            const response = await fetch(`/api/cancel-join-request-by-id/${requestId}`, {
                method: 'DELETE'
            });

            const result = await response.json();

            if (result.success) {
                // Başarılı
                LocalStorageManager.removeJoinRequest(targetGroup.groupId);
                this.joinRequestStatuses.delete(targetGroup.groupId);
                
                // Modal'ı kapat
                this.closeJoinModal();

                this.showSuccessMessage('Katılma isteği iptal edildi.');
            } else {
                this.showErrorMessage(result.error || 'Katılma isteği iptal edilemedi.');
            }
        } catch (error) {
            console.error('Katılma isteği iptal hatası:', error);
            this.showErrorMessage('Katılma isteği iptal edilirken bir hata oluştu.');
        }
    }

    // Join modal şifre görünürlüğü
    toggleJoinPasswordVisibility() {
        const passwordInput = document.getElementById('joinMemberPasswordInput');
        const toggleIcon = document.querySelector('#joinPasswordToggle i');
        
        if (passwordInput.type === 'password') {
            passwordInput.type = 'text';
            toggleIcon.className = 'fas fa-eye-slash';
        } else {
            passwordInput.type = 'password';
            toggleIcon.className = 'fas fa-eye';
        }
    }

    // Grubu görüntüle
    goToHomePage() {
        if (this.currentJoinGroup) {
            // Grup sayfasına yönlendir
            navigateFromGroupDirectory(`/grup/${encodeURIComponent(this.currentJoinGroup.groupId)}/`);
        } else {
            this.closeJoinModal();
        }
    }

    // Başarı mesajı göster
    showSuccessMessage(message) {
        this.showToast(message, 'success');
    }

    // Hata mesajı göster
    showErrorMessage(message) {
        this.showToast(message, 'error');
    }

    // Toast mesajı göster (kuyruk sistemi ile)
    showToast(message, type = 'info') {
        // Mesajı kuyruğa ekle
        this.messageQueue.push({ message, type });
        
        // Eğer şu anda mesaj gösterilmiyorsa, kuyruktan mesaj göster
        if (!this.isShowingMessage) {
            this.processMessageQueue();
        }
    }

    // Mesaj kuyruğunu işle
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
                if (document.body.contains(toast)) {
                    document.body.removeChild(toast);
                }
                setTimeout(() => { 
                    this.processMessageQueue(); 
                }, CONFIG.NEXT_TOAST_DELAY_MS);
            }, CONFIG.TOAST_HIDE_DELAY_MS);
        }, CONFIG.TOAST_DURATION_MS);
    }

    // Başarı paneli göster
    showSuccessPanel() {
        // Form alanlarını gizle; grup başlığı ve kapatma butonu görünür kalır
        const joinModal = document.getElementById('joinGroupModal');
        joinModal.querySelector('.join-modal-content').classList.add('is-success');
        const formSections = joinModal.querySelectorAll('.form-section');
        
        formSections.forEach(section => {
            section.style.display = 'none';
        });
        
        // Normal butonları gizle, başarı butonlarını göster
        document.getElementById('cancelJoin').style.display = 'none';
        document.getElementById('submitJoinRequest').style.display = 'none';
        const successActions = document.getElementById('successActions');
        successActions.style.display = 'flex';
        successActions.classList.add('show');
        
        // Başarı mesajını göster
        document.getElementById('joinStatusMessage').style.display = 'flex';
        
        // Debug: Butonları kontrol et
        const cancelJoinRequest = document.getElementById('cancelJoinRequest');
        const goToHomePage = document.getElementById('goToHomePage');

        
        // Eski event listener'ları kaldır
        cancelJoinRequest.replaceWith(cancelJoinRequest.cloneNode(true));
        goToHomePage.replaceWith(goToHomePage.cloneNode(true));
        
        // Yeni event listener'ları ekle
        document.getElementById('cancelJoinRequest').addEventListener('click', () => {
            this.handleCancelJoinRequest(this.currentJoinGroup);
        });
        document.getElementById('goToHomePage').addEventListener('click', () => {
            this.goToHomePage();
        });
    }

    // İptal etme onay modalı göster
    showCancelConfirmModal(group) {
        const confirmModal = document.createElement('div');
        confirmModal.className = 'modal confirm-modal';
        confirmModal.innerHTML = `
            <div class="confirm-modal-content">
                <div class="confirm-modal-icon">
                    <i class="fas fa-question"></i>
                </div>
                <h3 class="confirm-modal-title">İsteği İptal Et</h3>
                <p class="confirm-modal-text">
                    <strong>${this.escapeHtml(group.groupName)}</strong> grubuna gönderdiğiniz katılma isteğini iptal etmek istediğinizden emin misiniz?
                </p>
                <div class="confirm-modal-actions">
                    <button id="cancelConfirmNo" class="btn-cancel-no">Hayır</button>
                    <button id="cancelConfirmYes" class="btn-cancel-yes">Evet, İptal Et</button>
                </div>
            </div>
        `;
        
        document.body.appendChild(confirmModal);
        
        // Event listener'lar
        document.getElementById('cancelConfirmNo').addEventListener('click', () => {
            document.body.removeChild(confirmModal);
        });
        
        document.getElementById('cancelConfirmYes').addEventListener('click', () => {
            document.body.removeChild(confirmModal);
            this.handleCancelJoinRequest(group);
        });
        
        // Dışına tıklama
        confirmModal.addEventListener('click', (e) => {
            if (e.target === confirmModal) {
                document.body.removeChild(confirmModal);
            }
        });
    }
}

/* ==================== Avatar Modal Management ==================== */
class AvatarModalManager {
    constructor() {
        this.selectedJoinAvatarPath = null;
        this.joinAvatarsLoaded = false; // Avatar'ların yüklenip yüklenme diğini takip et
    }

    async toggleJoinAvatarModal() {
        const modal = document.getElementById('joinAvatarModal');
        if (modal) {
            const willBeVisible = !modal.classList.contains('show');
            modal.classList.toggle('show');
            
            // Modal açılıyorsa ve avatar'lar henüz yüklenmediyse, yükle
            if (willBeVisible && !this.joinAvatarsLoaded) {
                await this.loadJoinAvatarOptions();
                this.joinAvatarsLoaded = true;
            }
        }
    }

    async loadJoinAvatarOptions() {
        const avatarGrid = document.getElementById('joinAvatarGrid');
        if (!avatarGrid) return;

        try {
            window.avatarPicker?.showSkeleton(avatarGrid);
            const response = await fetch('/api/user-avatars');
            const avatars = await response.json();
            
            avatarGrid.innerHTML = '';
            
            avatars.forEach((avatar, index) => {
                const avatarItem = document.createElement('div');
                avatarItem.className = 'avatar-pick-item';
                avatarItem.innerHTML = `<img src="/userAvatars/${avatar}" alt="Avatar ${index + 1}">`;
                
                window.avatarPicker?.decorate(avatarItem, index);
                
                avatarItem.addEventListener('click', () => this.selectJoinAvatar(avatar));
                avatarGrid.appendChild(avatarItem);
            });
        } catch (error) {
            console.error('Avatar yükleme hatası:', error);
            avatarGrid.innerHTML = '<p>Avatar yüklenirken hata oluştu.</p>';
        }
    }

    selectJoinAvatar(avatar) {
        const fileInputText = document.querySelector('#joinGroupModal .file-input-text');
        if (fileInputText) {
            fileInputText.textContent = 'Cihazdan yükle';
            fileInputText.style.color = '#1976d2';
        }
        setAvatarPickerButtonState('joinAvatarBtn', true);
        
        this.selectedJoinAvatarPath = `/userAvatars/${avatar}`;
        
        const joinProfileImageInput = document.getElementById('joinProfileImageInput');
        if (joinProfileImageInput) {
            joinProfileImageInput.value = '';
        }
        
        this.toggleJoinAvatarModal();
    }

    getSelectedAvatarPath() {
        return this.selectedJoinAvatarPath;
    }

    resetSelection() {
        this.selectedJoinAvatarPath = null;
    }
}

/* ==================== Global Instances ==================== */
let groupsPageInstance = null;
let avatarModalManager = null;

async function logHomePageVisit(userName) {
    try {
        const deviceInfo = {
            userAgent: navigator.userAgent,
            screenWidth: window.screen.width,
            screenHeight: window.screen.height
        };

        await fetch('/api/log-home-visit', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                userName: userName || null,
                deviceInfo
            })
        });
    } catch (error) {
        console.error('Ana sayfa ziyaret logu gönderilemedi:', error);
    }
}

/* ==================== Lifecycle ==================== */
async function runGroupDirectoryInitialization() {
    LocalStorageManager.clearCookies();
    await LocalStorageManager.refreshMemberships();
    logHomePageVisit(null);
    
    // 2. Avatar modal manager'ı başlat
    avatarModalManager = new AvatarModalManager();
    
    // 3. Groups page'i başlat
    groupsPageInstance = new GroupsPage();
    await groupsPageInstance.ready;
    
    // 4. Ready images modal butonları
    const readyImagesBtn = document.getElementById('readyImagesBtn');
    const closeReadyImagesModal = document.getElementById('closeReadyImagesModal');
    
    if (readyImagesBtn) {
        readyImagesBtn.addEventListener('click', () => {
            if (groupsPageInstance) {
                groupsPageInstance.toggleReadyImagesModal();
            }
        });
    }
    
    if (closeReadyImagesModal) {
        closeReadyImagesModal.addEventListener('click', () => {
            if (groupsPageInstance) {
                groupsPageInstance.closeReadyImagesModal();
            }
        });
    }
    
    // 5. Join avatar modal butonları
    const joinAvatarBtn = document.getElementById('joinAvatarBtn');
    const closeJoinAvatarModal = document.getElementById('closeJoinAvatarModal');
    
    if (joinAvatarBtn) {
        joinAvatarBtn.addEventListener('click', () => avatarModalManager.toggleJoinAvatarModal());
    }
    
    if (closeJoinAvatarModal) {
        closeJoinAvatarModal.addEventListener('click', () => avatarModalManager.toggleJoinAvatarModal());
    }
    
    // 6. Admin avatar modal butonları
    const adminAvatarBtn = document.getElementById('adminAvatarBtn');
    const closeAdminAvatarModal = document.getElementById('closeAdminAvatarModal');
    
    if (adminAvatarBtn) {
        adminAvatarBtn.addEventListener('click', () => {
            if (groupsPageInstance) {
                groupsPageInstance.toggleAdminAvatarModal();
            }
        });
    }
    
    if (closeAdminAvatarModal) {
        closeAdminAvatarModal.addEventListener('click', () => {
            if (groupsPageInstance) {
                groupsPageInstance.toggleAdminAvatarModal();
            }
        });
    }
    
    // 7. Join profile image input change listener
    const joinProfileImageInput = document.getElementById('joinProfileImageInput');
    if (joinProfileImageInput) {
        joinProfileImageInput.addEventListener('change', function() {
            if (this.files.length > 0) {
                const fileInputText = document.querySelector('#joinGroupModal .file-input-text');
                if (fileInputText) {
                    fileInputText.textContent = this.files[0].name;
                }
                
                // Avatar seçimini sıfırla (tek seçim mantığı)
                avatarModalManager.resetSelection();
            }
        });
    }
    
    // 8. Admin profile image input change listener
    const adminProfileImageInput = document.getElementById('adminProfileImageInput');
    if (adminProfileImageInput) {
        adminProfileImageInput.addEventListener('change', function() {
            if (this.files.length > 0) {
                const fileInputText = document.querySelector('#adminInfoStage .file-input-text');
                if (fileInputText) {
                    fileInputText.textContent = this.files[0].name;
                }
                
                // Admin avatar seçimini sıfırla (tek seçim mantığı)
                if (groupsPageInstance) {
                    groupsPageInstance.selectedAdminAvatarPath = null;
                }
            }
        });
    }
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

window.RoTaKipGroupsTab = {
    init: initializeGroupDirectory,
    async resume() {
        await groupsPageInstance?.refreshForResume();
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

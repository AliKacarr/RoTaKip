// ==================== Sayfam ====================
// Kişisel hesabın sayfası (/sayfam): profil kartı (hesabın giriş serisiyle), Bekleyenler, Zinciri Kırma (Bireysel alışkanlıklarım: sayfam-chain.js; Grup alışkanlıklarım: hesabın grupları, aktif olanlarda
// üye sayısı ve bu ayki toplam), Kısayollar (☰ menüsüyle aynı altı bağlantı) ve dişli düğmesiyle açılan Ayarlar paneli
// (profili düzenle, kullanıcı adı, şifre, Google hesabı, çıkış, hesabı silme).
// Hesap verisi window.RoTaKipAccount'tan (shared/account-store.js) gelir; `rotakip:account-changed`
// olayında yeniden çizilir. Paneller ortak alttan açılan paneli (shared/bottom-sheet.js) kullanır.
(function () {
    if (window.RoTaKipSayfamTab) return;

    const DEFAULT_IMAGE = '/images/default.png';
    const DEFAULT_GROUP_IMAGE = '/images/open-book.webp';
    let initialized = false;
    let groupDetails = new Map();
    let groupDetailsPromise = null;
    let avatarListPromise = null;

    function account() {
        return window.RoTaKipAccount;
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    // Grubun görseli yoksa varsayılan açık kitap görseli (open-book.webp) gösterilir.
    function groupImageHtml(_name, image) {
        const src = image || DEFAULT_GROUP_IMAGE;
        return `<img class="sayfam-group-image sayfam-photo ${window.photoFadeClass(src)}" src="${escapeHtml(src)}" data-src="${escapeHtml(src)}" alt="" width="48" height="48" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_GROUP_IMAGE}'">`;
    }

    function imageUrl(value) {
        return typeof value === 'string' && value ? value : DEFAULT_IMAGE;
    }

    function navigate(path) {
        if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(path);
        else window.location.href = path;
    }

    function page() {
        return document.querySelector('.sayfam-page');
    }

    // ---------- Profil kartı ----------
    // Kartın boş kalan yeri: bu ay en çok okuduğum grubun bu ayki miktarı ve toplam okuması en çok olan grubun toplamı
    // (birim grubun sayfa/dakikasıdır); her kutuda grubun adı yazar.
    function profileStatsHtml(current) {
        const number = value => (Number(value) || 0).toLocaleString('tr-TR');
        const unitOf = group => (group.amountType === 'dakika' ? 'dk' : 'sayfa');
        // Seri kutusu düğmedir: Giriş serisi panelini açar (sayfam-streak.js).
        const item = (name, icon, value, label, color, groupName = '', extraClass = '', attrs = '') => {
            const tag = attrs ? 'button' : 'div';
            return `
            <${tag} class="sayfam-profile-stat${extraClass}" data-reveal="${name}" style="--stat-color:${color}"${attrs ? ` type="button" ${attrs}` : ''}>
                <i class="${icon}" aria-hidden="true"></i>
                <strong>${value}</strong>
                <span>${label}</span>
                ${groupName ? `<small title="${escapeHtml(groupName)}">${escapeHtml(groupName)}</small>` : ''}
                ${attrs ? '<i class="fa-solid fa-chevron-right sayfam-profile-stat-arrow" aria-hidden="true"></i>' : ''}
            </${tag}>`;
        };
        // Sayılar gelene kadar kutunun aynı boyda yer tutucusu: kart sonradan uzayıp alttakileri itmez.
        // Kutunun rengi baştan görünür; içindeki yazılar yalnız boyu tutar, sayılar gelince yumuşakça açılır (drawWithReveal).
        const pendingItem = (name, icon, label, color, { extraClass = '', groupLine = true } = {}) => `
            <div class="sayfam-profile-stat is-pending${extraClass}" data-reveal="${name}" style="--stat-color:${color}" aria-hidden="true">
                <i class="${icon}"></i>
                <strong>000 sayfa</strong>
                <span>${label}</span>
                ${groupLine ? '<small>Grup adı</small>' : '<i class="fa-solid fa-chevron-right sayfam-profile-stat-arrow"></i>'}
            </div>`;
        const items = [];
        if (current.groups.some(group => group.active)) {
            const month = summary()?.topGroup('monthAmount');
            const total = summary()?.topGroup('totalAmount');
            if (month?.me && total?.me) {
                items.push(
                    item('month', 'fa-regular fa-calendar', `${number(month.me.monthAmount)} ${unitOf(month)}`, 'Bu ay en çok', 'var(--sf-accent)', month.groupName),
                    item('total', 'fa-solid fa-book-open', `${number(total.me.totalAmount)} ${unitOf(total)}`, 'Toplam en çok', '#16a34a', total.groupName)
                );
            } else if (summary()?.isPending()) {
                items.push(
                    pendingItem('month', 'fa-regular fa-calendar', 'Bu ay en çok', 'var(--sf-accent)'),
                    pendingItem('total', 'fa-solid fa-book-open', 'Toplam en çok', '#16a34a')
                );
            }
        }
        // Hesabın giriş serisi (gruplardan bağımsız); 0 ise görünmez. Webde özet kutusu, telefonda
        // kartın sağ üstündeki rozet (profileStreakBadgeHtml); telefonda bu kutu CSS ile gizlenir.
        const streak = loginStreakValue(current.account);
        const onlyStreak = !items.length;
        if (streak > 0) items.push(item('streak', 'fa-solid fa-fire', `${number(streak)} gün`, 'Giriş serisi', '#f97316', '', ' is-streak', 'data-sayfam-streak aria-haspopup="dialog" title="Giriş serinizi görün"'));
        else if (isLoginStreakPending(current.account)) items.push(pendingItem('streak', 'fa-solid fa-fire', 'Giriş serisi', '#f97316', { extraClass: ' is-streak', groupLine: false }));
        return items.length ? `<div class="sayfam-profile-stats${onlyStreak ? ' is-streak-only' : ''}">${items.join('')}</div>` : '';
    }

    // Telefonda adın ve özet kutularının arasındaki ince şerit: ikon + "N gün seri" (webde gizli; web özet kutusu kullanır).
    // Dokununca Giriş serisi paneli açılır (sayfam-streak.js).
    function profileStreakBadgeHtml(user) {
        const streak = loginStreakValue(user);
        if (streak <= 0 && isLoginStreakPending(user)) {
            return `
            <div class="sayfam-profile-streak is-pending" data-reveal="streak-badge" aria-hidden="true">
                <i class="fa-solid fa-fire"></i>
                <strong>0 gün seri</strong>
            </div>`;
        }
        if (streak <= 0) return '';
        const label = `${streak.toLocaleString('tr-TR')} günlük giriş serisi`;
        return `
            <button type="button" class="sayfam-profile-streak" data-reveal="streak-badge" title="${label}" aria-label="${label}" aria-haspopup="dialog" data-sayfam-streak>
                <i class="fa-solid fa-fire" aria-hidden="true"></i>
                <strong>${streak.toLocaleString('tr-TR')} gün seri</strong>
                <i class="fa-solid fa-chevron-right sayfam-profile-streak-arrow" aria-hidden="true"></i>
            </button>`;
    }

    // ---------- Giriş serisi ----------
    // Hesabın tek giriş serisi (gruplardan bağımsız): Sayfam açıldıkça sunucu günde bir kez sayar.
    // Günün ilk sayımında (isNewDay) karşılama bildirimi çıkar; aynı gün tekrar açınca çıkmaz.
    // Sunucunun son yanıtı: güncel ve en uzun seri, son sayılan günler, İstanbul'a göre bugün (Giriş serisi paneli).
    const EMPTY_LOGIN_STREAK = { accountId: null, value: null, longest: 0, days: [], today: null };
    let loginStreak = EMPTY_LOGIN_STREAK;
    let loginStreakPromise = null;
    let loginStreakFailed = false;

    // Bu hesabın serisi henüz sunucudan gelmedi (yer tutucu gösterilir); alınamadıysa beklenmez.
    function isLoginStreakPending(user) {
        return loginStreak.accountId !== user._id && !loginStreakFailed;
    }

    function loginStreakValue(user) {
        if (loginStreak.accountId === user._id && loginStreak.value != null) return loginStreak.value;
        return Number(user.loginStreak) || 0;
    }

    function loginStreakDetails() {
        const user = account()?.current().account;
        if (!user || loginStreak.accountId !== user._id || !loginStreak.today) return null;
        return { streak: loginStreak.value, longest: loginStreak.longest, days: loginStreak.days, today: loginStreak.today };
    }

    // Seri henüz alınmadıysa panel "yükleniyor" ile açılır, yanıt gelince dolar.
    function openStreakPanel() {
        const panel = window.RoTaKipSayfamStreak;
        if (!panel) return;
        const details = loginStreakDetails();
        panel.open(details, details ? null : recordLoginStreak().then(loginStreakDetails));
    }

    function showStreakToast(name, value) {
        document.querySelectorAll('.toast-streak').forEach(existing => existing.remove());
        const toast = document.createElement('div');
        toast.className = 'toast toast-streak';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        const text = value > 1
            ? `Giriş seriniz <strong>${value.toLocaleString('tr-TR')} gün</strong> oldu.`
            : 'Bugün yeni bir giriş serisi başladı.';
        toast.innerHTML = `
            <div class="toast-streak-row">
                <div class="toast-streak-icon"><img src="/images/fire.webp" alt="" width="34" height="34"></div>
                <div>
                    <div class="toast-streak-title">Hoş geldiniz ${escapeHtml(name)}!</div>
                    <div class="toast-streak-text">${text}</div>
                </div>
            </div>`;
        document.body.appendChild(toast);
        window.setTimeout(() => {
            toast.classList.add('toast-hide');
            window.setTimeout(() => toast.remove(), 300);
        }, 5000);
    }

    function recordLoginStreak() {
        const user = account()?.current().account;
        if (!user) return Promise.resolve();
        if (loginStreakPromise) return loginStreakPromise;
        const accountId = user._id;
        loginStreakPromise = fetch('/api/account/login-streak', {
            method: 'POST',
            headers: { Accept: 'application/json' },
            cache: 'no-store'
        })
            .then(response => (response.ok ? response.json() : null))
            .then(data => {
                const current = account()?.current().account;
                if (current?._id !== accountId) return;
                loginStreakFailed = !data;
                if (!data) return;
                loginStreak = {
                    accountId,
                    value: Number(data.loginStreak) || 0,
                    longest: Number(data.longestLoginStreak) || 0,
                    days: Array.isArray(data.loginDays) ? data.loginDays : [],
                    today: typeof data.today === 'string' ? data.today : null
                };
                render();
                // Bildirim yalnız Sayfam ekrandayken gösterilir (istek sürerken başka sekmeye geçildiyse çıkmaz).
                // Giriş serisi panelindeki "Her gün ilk açılışta göster" kapalıysa bildirim çıkmaz (varsayılan açık).
                const toastEnabled = window.RoTaKipSayfamStreak?.isDaily() ?? true;
                if (data.isNewDay && toastEnabled && page()?.isConnected && page().offsetParent !== null) {
                    showStreakToast(current.name || current.username, loginStreak.value);
                }
            })
            .catch(error => {
                loginStreakFailed = true;
                console.warn('Giriş serisi güncellenemedi:', error);
            })
            .finally(() => {
                loginStreakPromise = null;
            });
        return loginStreakPromise;
    }

    // Sayfam açılırken kart birkaç kez çizilir (hesap, seri, okuma özeti yanıtları); resim aynıysa öğesi
    // yerinde kalır, yalnız yanındaki bilgiler yenilenir. Yoksa resim her çizimde yanıp söner.
    function renderProfile(current) {
        const container = document.getElementById('sayfamProfile');
        if (!container) return;
        const user = current.account;
        if (!user) {
            container.innerHTML = `
                <div class="sayfam-signed-out">
                    <p>Hesabınıza giriş yaparak gruplarınızı ve kaydettiklerinizi burada görün.</p>
                    <button type="button" class="sayfam-action-button is-primary" data-sayfam-login>Giriş yap</button>
                </div>`;
            return;
        }
        const avatarSrc = imageUrl(user.profileImage);
        let ring = container.querySelector(':scope > .sayfam-avatar-ring');
        if (ring?.dataset.src !== avatarSrc) {
            container.innerHTML = `
            <span class="sayfam-avatar-ring" data-src="${escapeHtml(avatarSrc)}" data-sayfam-edit-profile>
                <img class="sayfam-avatar sayfam-photo ${window.photoFadeClass(avatarSrc)}" src="${escapeHtml(avatarSrc)}" data-src="${escapeHtml(avatarSrc)}" alt="" width="56" height="56" decoding="sync" onerror="this.onerror=null;this.src='${DEFAULT_IMAGE}'">
            </span>`;
            ring = container.querySelector(':scope > .sayfam-avatar-ring');
        }
        while (ring.nextSibling) ring.nextSibling.remove();
        ring.insertAdjacentHTML('afterend', `
            <div class="sayfam-profile-text">
                <div class="sayfam-profile-identity" data-sayfam-edit-profile>
                    <div class="sayfam-name-row">
                        <p class="sayfam-name">${escapeHtml(user.name || user.username)}</p>
                        <button type="button" class="sayfam-edit-button" data-sayfam-edit-profile aria-label="Profili düzenle" title="Profili düzenle">
                            <i class="fa-solid fa-pen" aria-hidden="true"></i>
                        </button>
                    </div>
                    <p class="sayfam-username">@${escapeHtml(user.username)}</p>
                </div>
            </div>
            ${profileStreakBadgeHtml(user)}
            ${profileStatsHtml(current)}
            ${user.usernamePending ? `
            <div class="sayfam-notice">
                <span>Kullanıcı adınız otomatik oluşturuldu. İsterseniz değiştirin.</span>
                <button type="button" data-sayfam-username>Kullanıcı adını belirle</button>
            </div>` : ''}`);
    }

    // ---------- Zinciri Kırma › Grup alışkanlıklarım ----------
    function loadGroupDetails() {
        if (!groupDetailsPromise) {
            groupDetailsPromise = fetch('/api/auth/memberships', { cache: 'no-store' })
                .then(response => (response.ok ? response.json() : { memberships: [] }))
                .then(data => {
                    groupDetails = new Map((data.memberships || []).map(item => [item.groupId, item]));
                })
                .catch(() => {})
                .finally(() => {
                    groupDetailsPromise = null;
                });
        }
        return groupDetailsPromise;
    }

    // Satır özeti (HTML döner): üye sayısı · kişisel güncel seri · bu ayki kişisel miktar.
    // Web'de üç değer sabit genişlikli sütunlardır (boş olan yer tutucuyla), telefonda adın altında noktayla ayrılır ve ay adı gizlenir.
    function groupMetaHtml(group, detail) {
        if (!group.active) return 'Pasif üyelik · yöneticinle iletişime geç';
        const mine = summary()?.forGroup(group.groupId);
        const memberCount = mine?.memberCount || detail?.memberCount;
        const streak = Number(mine?.me?.streak) || 0;
        const monthAmount = Number(mine?.me?.monthAmount) || 0;
        const monthName = new Date().toLocaleDateString('tr-TR', { month: 'long', timeZone: 'Europe/Istanbul' });
        const items = [
            ['members', memberCount ? `<i class="fa-solid fa-users" aria-hidden="true"></i> ${memberCount} üye` : ''],
            ['streak', streak > 0 ? `<i class="fa-solid fa-fire" aria-hidden="true"></i> ${streak.toLocaleString('tr-TR')} gün` : ''],
            ['month', monthAmount > 0 ? `<i class="fa-regular fa-calendar" aria-hidden="true"></i> ${monthAmount.toLocaleString('tr-TR')} ${(mine.amountType || detail?.amountType) === 'dakika' ? 'dk' : 'sayfa'}<span class="sayfam-meta-month-name"> (${monthName})</span>` : '']
        ];
        if (!items.some(([, html]) => html)) return escapeHtml(group.visibility === 'private' ? 'Gizli grup' : 'Grup');
        let hasPrevious = false;
        return items.map(([name, html]) => {
            const dot = html && hasPrevious ? '<span class="sayfam-meta-dot" aria-hidden="true">·</span>' : '';
            if (html) hasPrevious = true;
            return `${dot}<span class="sayfam-meta-item sayfam-meta-${name}${html ? '' : ' is-empty'}">${html}</span>`;
        }).join('');
    }

    function renderGroups(current) {
        const list = document.getElementById('sayfamGroupList');
        if (!list) return;
        const countLabel = document.getElementById('sayfamGroupCount');
        const activeCount = current.account ? current.groups.filter(group => group.active).length : 0;
        if (countLabel) {
            countLabel.textContent = `(${activeCount})`;
            countLabel.hidden = !activeCount;
        }
        if (!current.account) {
            list.innerHTML = '';
            return;
        }
        const groups = current.groups.slice().sort((a, b) => Number(b.active) - Number(a.active));
        if (!groups.length) {
            // Bekleyen davet ya da istek varsa boş durum onu anlatır.
            const emptyText = (pending.invitations || []).length
                ? 'Davetiniz onayınızı bekliyor. Yukarıdan katılabilirsiniz.'
                : (pending.requests || []).length
                    ? 'Katılma isteğiniz onay bekliyor. Onaylanınca grubunuz burada görünür.'
                    : 'Henüz bir grupta değilsiniz. Gruplara göz atın, davet linkiyle katılın ya da yeni bir grup kurun.';
            list.innerHTML = `
                <div class="sayfam-empty">
                    <i class="fa-solid fa-users" aria-hidden="true"></i>
                    <p>${emptyText}</p>
                </div>`;
            return;
        }
        window.setHtmlKeepingImages(list, groups.map(group => {
            const detail = groupDetails.get(group.groupId);
            // Özet gelene kadar satırın alt yazısı yer tutar, görünmez; önce "Grup" yazıp sonra değişmez.
            const waiting = group.active && summary()?.isPending();
            const role = group.authority === 'admin' ? '<span class="sayfam-badge">Yönetici</span>' : '';
            return `
                <a class="sayfam-row sayfam-group-row${group.active ? '' : ' is-passive'}" href="/grup/${encodeURIComponent(group.groupId)}/" data-sayfam-route ${group.active ? '' : 'data-passive="true"'}>
                    ${groupImageHtml(group.groupName, group.groupImage || detail?.groupImage)}
                    <span class="sayfam-row-text">
                        <strong>${escapeHtml(group.groupName)} ${role}</strong>
                        <small data-reveal="group-${escapeHtml(group.groupId)}"${waiting ? ' class="is-pending"' : ''}>${groupMetaHtml(group, detail)}</small>
                    </span>
                    <i class="fa-solid fa-chevron-right sayfam-row-chevron" aria-hidden="true"></i>
                </a>`;
        }).join(''));
    }

    // ---------- Bekleyenler: gelen davetler ve gönderilen katılma istekleri ----------
    let pending = { invitations: [], requests: [] };

    async function loadPending() {
        if (!account()?.isSignedIn()) {
            pending = { invitations: [], requests: [] };
            return;
        }
        try {
            const response = await fetch('/api/account/pending', { cache: 'no-store' });
            if (response.ok) pending = await response.json();
        } catch (_error) {
            // İnternet yoksa son liste kalır.
        }
    }

    function renderPending() {
        const section = document.getElementById('sayfamPending');
        const list = document.getElementById('sayfamPendingList');
        if (!section || !list) return;
        const invitations = pending.invitations || [];
        const requests = pending.requests || [];
        section.hidden = !account()?.isSignedIn() || (!invitations.length && !requests.length);
        window.setHtmlKeepingImages(list, [
            ...invitations.map(item => `
                <div class="sayfam-row sayfam-pending-row">
                    ${groupImageHtml(item.groupName, item.groupImage)}
                    <span class="sayfam-row-text">
                        <strong>${escapeHtml(item.groupName)}</strong>
                        <small>${item.invitedByName ? `${escapeHtml(item.invitedByName)} sizi davet etti` : 'Gruba davet edildiniz'}</small>
                    </span>
                    <span class="sayfam-pending-actions">
                        <button type="button" class="sayfam-mini-button" data-invitation-reject="${escapeHtml(item._id)}" aria-label="Daveti reddet"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                        <button type="button" class="sayfam-mini-button is-primary" data-invitation-accept="${escapeHtml(item._id)}" data-group-id="${escapeHtml(item.groupId)}">Katıl</button>
                    </span>
                </div>`),
            ...requests.map(item => `
                <div class="sayfam-row sayfam-pending-row">
                    ${groupImageHtml(item.groupName, item.groupImage)}
                    <span class="sayfam-row-text">
                        <strong>${escapeHtml(item.groupName)}</strong>
                        <small>Katılma isteğiniz onay bekliyor</small>
                    </span>
                    <button type="button" class="sayfam-mini-button" data-request-cancel="${escapeHtml(item.groupId)}">Geri çek</button>
                </div>`)
        ].join(''));
    }

    async function handlePendingAction(button) {
        button.disabled = true;
        const post = (method, url) => fetch(url, { method, headers: { Accept: 'application/json' } }).then(async response => {
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || 'İşlem tamamlanamadı');
            return data;
        });
        try {
            if (button.dataset.invitationAccept) {
                await post('POST', `/api/account/invitations/${encodeURIComponent(button.dataset.invitationAccept)}/accept`);
                await account().refresh();
                navigate(`/grup/${encodeURIComponent(button.dataset.groupId)}/`);
                return;
            }
            if (button.dataset.invitationReject) {
                await post('POST', `/api/account/invitations/${encodeURIComponent(button.dataset.invitationReject)}/reject`);
            } else if (button.dataset.requestCancel) {
                await post('DELETE', `/api/groups/${encodeURIComponent(button.dataset.requestCancel)}/join-requests/mine`);
            }
            await loadPending();
            render();
        } catch (error) {
            button.disabled = false;
            window.alert(error.message);
        }
    }

    // /katil/<kod> → /sayfam?katil=<kod>: linkle katılma paneli açılır, parametre adresten silinir.
    function openJoinLinkFromUrl() {
        const url = new URL(window.location.href);
        const code = url.searchParams.get('katil');
        if (!code || url.pathname.replace(/\/$/, '') !== '/sayfam') return;
        url.searchParams.delete('katil');
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        if (!account()?.isSignedIn()) {
            // Giriş kapısı açık: girişten sonra (Sayfam yenilenince) yeniden denenir.
            pendingJoinCode = code;
            return;
        }
        window.RoTaKipGroupMembership?.openLinkCode(code);
    }

    let pendingJoinCode = null;

    function render() {
        const current = account() ? account().current() : { account: null, groups: [] };
        window.drawWithReveal(page(), () => {
            renderProfile(current);
            renderPending();
            window.RoTaKipSayfamChain?.render();
            renderGroups(current);
        });
    }

    function summary() {
        return window.RoTaKipSayfamSummary;
    }

    async function refresh() {
        if (!account()) return;
        window.retryFailedImages(page());
        render();
        await account().refresh();
        openJoinLinkFromUrl();
        if (pendingJoinCode && account().isSignedIn()) {
            const code = pendingJoinCode;
            pendingJoinCode = null;
            window.RoTaKipGroupMembership?.openLinkCode(code);
        }
        render();
        await Promise.all([loadGroupDetails(), loadPending(), summary()?.load(), recordLoginStreak()]);
        render();
    }

    // ---------- Ayarlar ----------
    function openSheet(options) {
        if (!window.RoTaKipBottomSheet) return null;
        return window.RoTaKipBottomSheet.open({ className: 'sayfam-sheet', ...options });
    }

    function formMessage(form, message, type = 'error') {
        const element = form.querySelector('.sayfam-form-message');
        if (!element) return;
        element.textContent = message || '';
        element.hidden = !message;
        element.classList.toggle('is-success', type === 'success');
    }

    function setFormBusy(form, busy) {
        form.querySelectorAll('button, input').forEach(element => { element.disabled = busy; });
    }

    function openSettings() {
        const current = account().current();
        const user = current.account;
        if (!user) {
            window.RoTaKipAuthGate?.open();
            return;
        }
        const content = document.createElement('div');
        content.className = 'sayfam-settings';
        content.innerHTML = `
            <div class="sayfam-settings-group">
                <button type="button" class="sayfam-settings-row" data-action="profile">
                    <i class="fa-solid fa-pen" aria-hidden="true"></i>
                    <span><strong>Profili düzenle</strong><small>Ad ve profil resmi</small></span>
                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </button>
                <button type="button" class="sayfam-settings-row" data-action="username">
                    <i class="fa-solid fa-at" aria-hidden="true"></i>
                    <span><strong>Kullanıcı adı</strong><small>@${escapeHtml(user.username)}</small></span>
                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </button>
                <button type="button" class="sayfam-settings-row" data-action="password">
                    <i class="fa-solid fa-key" aria-hidden="true"></i>
                    <span><strong>${user.hasPassword ? 'Şifreyi değiştir' : 'Şifre oluştur'}</strong><small>${user.hasPassword ? 'Diğer cihazlardaki oturumların kapanır' : 'Google olmadan da giriş yapabilmek için'}</small></span>
                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </button>
                <button type="button" class="sayfam-settings-row" data-action="google">
                    <i class="fa-brands fa-google" aria-hidden="true"></i>
                    <span><strong>Google hesabı</strong><small>${user.hasGoogle ? escapeHtml(user.email || 'Bağlı') : 'Bağlı değil · şifrenizi unutursanız Google ile girebilirsiniz'}</small></span>
                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </button>
            </div>
            <div class="sayfam-settings-group">
                <button type="button" class="sayfam-settings-row" data-action="logout">
                    <i class="fa-solid fa-arrow-right-from-bracket" aria-hidden="true"></i>
                    <span><strong>Çıkış yap</strong></span>
                </button>
                <button type="button" class="sayfam-settings-row is-danger" data-action="delete">
                    <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                    <span><strong>Hesabımı sil</strong><small>Hesabınız ve tüm kayıtlarınız kalıcı olarak silinir</small></span>
                </button>
            </div>
            <a class="sayfam-settings-help" href="/politikalar/hesap-silme.html" target="_blank" rel="noopener">Hesap silme nasıl çalışır?</a>`;
        const sheet = openSheet({ title: 'Ayarlar', content });
        if (!sheet) return;
        const actions = {
            profile: openProfileEditor,
            username: openUsernameEditor,
            password: openPasswordEditor,
            google: openGoogleSettings,
            logout: confirmLogout,
            delete: openDeleteAccount
        };
        content.addEventListener('click', event => {
            const row = event.target.closest('[data-action]');
            if (!row) return;
            sheet.close();
            window.setTimeout(() => actions[row.dataset.action]?.(), 120);
        });
    }

    function loadAvatarList() {
        if (!avatarListPromise) {
            avatarListPromise = fetch('/api/user-avatars')
                .then(response => (response.ok ? response.json() : []))
                .then(list => (Array.isArray(list) ? list : []))
                .catch(() => {
                    avatarListPromise = null;
                    return [];
                });
        }
        return avatarListPromise;
    }

    function openProfileEditor() {
        const user = account().current().account;
        if (!user) return;
        const form = document.createElement('form');
        form.className = 'sayfam-form';
        form.noValidate = true;
        form.innerHTML = `
            <div class="sayfam-profile-image-editor">
                <span class="sayfam-avatar-ring is-large"><img class="sayfam-avatar is-large sayfam-photo ${window.photoFadeClass(imageUrl(user.profileImage))}" src="${escapeHtml(imageUrl(user.profileImage))}" alt="" width="88" height="88" onerror="this.onerror=null;this.src='${DEFAULT_IMAGE}'"></span>
                <div class="sayfam-profile-image-actions">
                    <label class="sayfam-action-button">
                        <i class="fa-solid fa-camera" aria-hidden="true"></i> Fotoğraf yükle
                        <input type="file" name="image" accept="image/*" hidden>
                    </label>
                    <button type="button" class="sayfam-action-button" data-remove-image>Resmi kaldır</button>
                </div>
            </div>
            <label class="sayfam-field">
                <span>Adınız</span>
                <input type="text" name="name" maxlength="40" autocomplete="name" value="${escapeHtml(user.name || '')}">
            </label>
            <p class="sayfam-form-label">Hazır avatarlar</p>
            <div class="sayfam-avatar-grid" aria-label="Hazır avatarlar" aria-busy="true">${'<span class="sayfam-avatar-option" aria-hidden="true"></span>'.repeat(12)}</div>
            <p class="sayfam-form-message" role="alert" hidden></p>
            <button type="submit" class="sayfam-submit">Kaydet</button>`;
        const sheet = openSheet({ title: 'Profili düzenle', content: form });
        if (!sheet) return;
        const preview = form.querySelector('.sayfam-avatar');
        // Resim seçimleri taslaktır; Kaydet'e basılınca uygulanır: { type: 'avatar'|'file'|'remove', ... } | null
        let imageDraft = null;
        let previewUrl = null;

        const showPreview = src => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = null;
            preview.src = src;
        };

        loadAvatarList().then(list => {
            const grid = form.querySelector('.sayfam-avatar-grid');
            grid.removeAttribute('aria-busy');
            if (!list.length) {
                grid.innerHTML = '<span class="sayfam-avatar-loading">Avatarlar yüklenemedi.</span>';
                return;
            }
            grid.innerHTML = list.map(name => `
                <button type="button" class="sayfam-avatar-option" data-avatar="/userAvatars/${escapeHtml(name)}" aria-label="Avatarı seç">
                    <img class="sayfam-photo ${window.photoFadeClass(`/userAvatars/${name}`)}" src="/userAvatars/${escapeHtml(name)}" alt="" loading="lazy" width="56" height="56">
                </button>`).join('');
        });

        form.addEventListener('click', event => {
            const option = event.target.closest('[data-avatar]');
            if (option) {
                imageDraft = { type: 'avatar', path: option.dataset.avatar };
                showPreview(option.dataset.avatar);
                formMessage(form, '');
                return;
            }
            if (event.target.closest('[data-remove-image]')) {
                imageDraft = { type: 'remove' };
                showPreview(DEFAULT_IMAGE);
                formMessage(form, '');
            }
        });

        form.elements.image.addEventListener('change', event => {
            const file = event.target.files?.[0];
            if (!file) return;
            imageDraft = { type: 'file', file };
            const url = URL.createObjectURL(file);
            showPreview(url);
            previewUrl = url;
            formMessage(form, '');
            event.target.value = '';
        });

        form.addEventListener('submit', async event => {
            event.preventDefault();
            const name = form.elements.name.value.trim();
            if (!name) {
                formMessage(form, 'Ad boş olamaz.');
                return;
            }
            setFormBusy(form, true);
            try {
                if (imageDraft?.type === 'avatar') await account().setAvatar(imageDraft.path);
                else if (imageDraft?.type === 'file') await account().uploadProfileImage(imageDraft.file);
                else if (imageDraft?.type === 'remove') await account().removeProfileImage();
                imageDraft = null;
                if (name !== (account().current().account?.name || '')) await account().updateProfile({ name });
                sheet.close();
            } catch (error) {
                formMessage(form, error.message);
                setFormBusy(form, false);
            }
        });
    }

    // Kullanıcı adı 3 günde bir değişir: kilitliyse açıklama metni, değilse null.
    function usernameCooldownText(user) {
        const next = user?.usernameNextChangeAt ? new Date(user.usernameNextChangeAt) : null;
        if (!next || Number.isNaN(next.getTime()) || next.getTime() <= Date.now()) return null;
        const when = next.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
        return `Kullanıcı adını 3 günde bir değiştirebilirsiniz. ${when} tarihinden sonra tekrar değiştirebilirsiniz.`;
    }

    // Kullanıcı adı alanına yazarken uygunluğu denetler (durum metni .is-ok / .is-error).
    function bindUsernameCheck(input, status, currentUsername) {
        let timer = null;
        let sequence = 0;
        input.addEventListener('input', () => {
            window.clearTimeout(timer);
            const value = input.value.trim();
            const current = ++sequence;
            status.classList.remove('is-ok', 'is-error');
            if (!value || value === currentUsername) return;
            timer = window.setTimeout(async () => {
                try {
                    const result = await account().checkUsername(value);
                    if (current !== sequence) return;
                    status.textContent = result.available ? 'Bu kullanıcı adı uygun.' : result.error;
                    status.classList.toggle('is-ok', Boolean(result.available));
                    status.classList.toggle('is-error', !result.available);
                } catch (_error) {
                    // Gönderimde sunucu yine denetler.
                }
            }, 350);
        });
    }

    function openUsernameEditor() {
        const user = account().current().account;
        if (!user) return;
        const form = document.createElement('form');
        form.className = 'sayfam-form';
        form.noValidate = true;
        form.innerHTML = `
            <label class="sayfam-field">
                <span>Kullanıcı adı</span>
                <input type="text" name="username" maxlength="30" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value="${escapeHtml(user.username)}">
                <small class="sayfam-hint" data-username-status>Küçük harf, rakam, nokta ve alt çizgi; 3-30 karakter.</small>
            </label>
            <p class="sayfam-form-message" role="alert" hidden></p>
            <button type="submit" class="sayfam-submit">Kaydet</button>`;
        const sheet = openSheet({ title: 'Kullanıcı adı', subtitle: 'Giriş yapmak ve davet için bulunmak bu adla olur.', content: form });
        if (!sheet) return;
        const input = form.elements.username;
        const status = form.querySelector('[data-username-status]');
        const cooldown = usernameCooldownText(user);
        if (cooldown) {
            status.textContent = cooldown;
            input.disabled = true;
            form.querySelector('.sayfam-submit').disabled = true;
        }
        bindUsernameCheck(input, status, user.username);
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const username = input.value.trim();
            if (!username) return;
            setFormBusy(form, true);
            try {
                await account().updateProfile({ username });
                sheet.close();
            } catch (error) {
                formMessage(form, error.message);
                setFormBusy(form, false);
            }
        });
        window.setTimeout(() => input.focus({ preventScroll: true }), 80);
    }

    function openPasswordEditor() {
        const user = account().current().account;
        if (!user) return;
        const form = document.createElement('form');
        form.className = 'sayfam-form';
        form.noValidate = true;
        form.innerHTML = `
            <input type="text" name="username" value="${escapeHtml(user.username)}" autocomplete="username" hidden>
            ${user.hasPassword ? `
            <label class="sayfam-field">
                <span>Mevcut şifre</span>
                <input type="password" name="currentPassword" autocomplete="current-password" maxlength="72">
            </label>` : ''}
            <label class="sayfam-field">
                <span>Yeni şifre</span>
                <input type="password" name="newPassword" autocomplete="new-password" minlength="8" maxlength="72">
                <small class="sayfam-hint">En az 8 karakter.</small>
            </label>
            <p class="sayfam-form-message" role="alert" hidden></p>
            <button type="submit" class="sayfam-submit">${user.hasPassword ? 'Şifreyi değiştir' : 'Şifre oluştur'}</button>`;
        const sheet = openSheet({ title: user.hasPassword ? 'Şifreyi değiştir' : 'Şifre oluştur', content: form });
        if (!sheet) return;
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const newPassword = form.elements.newPassword.value;
            if (newPassword.length < 8) {
                formMessage(form, 'Yeni şifre en az 8 karakter olmalıdır.');
                return;
            }
            setFormBusy(form, true);
            try {
                await account().changePassword(form.elements.currentPassword?.value || '', newPassword);
                await account().refresh();
                formMessage(form, 'Şifreniz güncellendi.', 'success');
                window.setTimeout(() => sheet.close(), 900);
            } catch (error) {
                formMessage(form, error.message);
                setFormBusy(form, false);
            }
        });
    }

    function openGoogleSettings() {
        const user = account().current().account;
        if (!user) return;
        const content = document.createElement('div');
        content.className = 'sayfam-form';
        if (user.hasGoogle) {
            content.innerHTML = `
                <p class="sayfam-text">Hesabın <strong>${escapeHtml(user.email || 'Google hesabına')}</strong> bağlı. Bu Google hesabıyla her cihazda giriş yapabilirsiniz.</p>`;
            openSheet({ title: 'Google hesabı', content });
            return;
        }
        content.innerHTML = `
            <p class="sayfam-text">Google hesabınızı bağlarsanız şifrenizi hatırlamadan da giriş yapabilirsiniz.</p>
            <div class="sayfam-google-button auth-gate-google"></div>
            <p class="sayfam-form-message" role="alert" hidden></p>`;
        const sheet = openSheet({ title: 'Google hesabını bağla', content });
        if (!sheet) return;
        const showMessage = message => formMessage(content, message);
        const mounted = window.RoTaKipAuthGate?.mountGoogleButton?.(
            content.querySelector('.sayfam-google-button'),
            async credential => {
                showMessage('');
                try {
                    await account().googleLogin(credential, 'link');
                    formMessage(content, 'Google hesabınız bağlandı.', 'success');
                    window.setTimeout(() => sheet.close(), 900);
                } catch (error) {
                    showMessage(error.message);
                }
            },
            showMessage
        );
        Promise.resolve(mounted).then(ok => {
            if (!ok) showMessage('Google ile bağlama şu anda kullanılamıyor.');
        });
    }

    function confirmLogout() {
        const content = document.createElement('div');
        content.className = 'sayfam-form';
        content.innerHTML = `
            <p class="sayfam-text">Bu cihazdan çıkış yapılsın mı? Kayıtlarınız hesabınızda kalır; tekrar giriş yapınca geri gelir.</p>
            <div class="sayfam-button-row">
                <button type="button" class="sayfam-action-button" data-cancel>Vazgeç</button>
                <button type="button" class="sayfam-submit" data-confirm>Çıkış yap</button>
            </div>`;
        const sheet = openSheet({ title: 'Çıkış yap', content });
        if (!sheet) return;
        content.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
        content.querySelector('[data-confirm]').addEventListener('click', async () => {
            setFormBusy(content, true);
            try {
                await account().logout();
            } catch (error) {
                console.warn('Çıkış yapılamadı:', error);
            }
            sheet.close();
        });
    }

    async function openDeleteAccount() {
        const user = account().current().account;
        if (!user) return;
        const content = document.createElement('form');
        content.className = 'sayfam-form';
        content.noValidate = true;
        content.innerHTML = '<p class="sayfam-text">Kontrol ediliyor…</p>';
        const sheet = openSheet({ title: 'Hesabımı sil', content });
        if (!sheet) return;

        let check;
        try {
            check = await account().deletionCheck();
        } catch (error) {
            content.innerHTML = `<p class="sayfam-form-message">${escapeHtml(error.message)}</p>`;
            return;
        }
        if (check.blockers?.length) {
            content.innerHTML = `
                <p class="sayfam-text">Şu grupların tek yöneticisisiniz. Hesabınızı silmeden önce bu gruplarda başka bir üyeyi yönetici yapın:</p>
                <ul class="sayfam-list">${check.blockers.map(group => `<li>${escapeHtml(group.groupName)}</li>`).join('')}</ul>
                <button type="button" class="sayfam-action-button" data-close-sheet>Tamam</button>`;
            content.querySelector('[data-close-sheet]').addEventListener('click', () => sheet.close());
            return;
        }
        const deletedGroups = check.groupsToDelete || [];
        content.innerHTML = `
            <p class="sayfam-text">Hesabınız; adınız, kullanıcı adınız, profil resminiz, tüm gruplardaki okuma ve alışkanlık kayıtlarınız kalıcı olarak silinir. Bu işlem geri alınamaz.</p>
            ${deletedGroups.length ? `<p class="sayfam-text">Tek üyesi olduğunuz şu gruplar da silinecek:</p>
            <ul class="sayfam-list">${deletedGroups.map(group => `<li>${escapeHtml(group.groupName)}</li>`).join('')}</ul>` : ''}
            <label class="sayfam-field">
                <span>${user.hasPassword ? 'Onaylamak için şifrenizi yazın' : `Onaylamak için kullanıcı adınızı yazın (${escapeHtml(user.username)})`}</span>
                <input type="${user.hasPassword ? 'password' : 'text'}" name="confirmation" autocomplete="${user.hasPassword ? 'current-password' : 'off'}" autocapitalize="none" maxlength="72">
            </label>
            <p class="sayfam-form-message" role="alert" hidden></p>
            <button type="submit" class="sayfam-submit is-danger">Hesabımı kalıcı olarak sil</button>`;
        content.addEventListener('submit', async event => {
            event.preventDefault();
            const value = content.elements.confirmation.value;
            if (!value) return;
            setFormBusy(content, true);
            try {
                await account().deleteAccount(user.hasPassword ? { password: value } : { confirmUsername: value });
                sheet.close();
            } catch (error) {
                formMessage(content, error.message);
                setFormBusy(content, false);
            }
        });
    }

    // ---------- Olaylar ----------
    function onPageClick(event) {
        const pendingButton = event.target.closest('[data-invitation-accept], [data-invitation-reject], [data-request-cancel]');
        if (pendingButton) {
            if (!pendingButton.disabled) handlePendingAction(pendingButton);
            return;
        }
        const link = event.target.closest('a[data-sayfam-route]');
        if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            navigate(link.getAttribute('href'));
            return;
        }
        if (event.target.closest('#sayfamSettingsButton')) {
            openSettings();
            return;
        }
        if (event.target.closest('[data-sayfam-streak]')) {
            openStreakPanel();
            return;
        }
        if (event.target.closest('[data-sayfam-edit-profile]')) {
            openProfileEditor();
            return;
        }
        if (event.target.closest('[data-sayfam-username]')) {
            openUsernameEditor();
            return;
        }
        if (event.target.closest('[data-sayfam-login]')) {
            window.RoTaKipAuthGate?.open();
            return;
        }
        if (event.target.closest('#sayfamInviteCodeButton')) {
            window.RoTaKipInviteCode?.open();
            return;
        }
        if (event.target.closest('#sayfamCreateGroupButton')) {
            window.RoTaKipSayfamCreateGroup?.open();
        }
    }

    function init() {
        if (!initialized) {
            initialized = true;
            page()?.addEventListener('click', onPageClick);
            window.RoTaKipSayfamChain?.bind();
            window.addEventListener('rotakip:account-changed', event => {
                if (event.detail?.switched) {
                    groupDetails = new Map();
                    pending = { invitations: [], requests: [] };
                    summary()?.reset();
                    loginStreak = EMPTY_LOGIN_STREAK;
                    loginStreakFailed = false;
                }
                // Çıkışta sayfa, giriş kapısı üstünü örtmeden boşalmaz.
                if (!event.detail?.account && window.RoTaKipAuthGate?.afterCover) window.RoTaKipAuthGate.afterCover(render);
                else render();
                if (event.detail?.account) Promise.all([loadGroupDetails(), loadPending(), summary()?.load(), recordLoginStreak()]).then(render);
                if (event.detail?.account && pendingJoinCode) {
                    const code = pendingJoinCode;
                    pendingJoinCode = null;
                    window.RoTaKipGroupMembership?.openLinkCode(code);
                }
            });
            window.addEventListener('rotakip:membership-changed', () => Promise.all([loadPending(), summary()?.load()]).then(render));
        }
        return refresh();
    }

    window.RoTaKipSayfamTab = {
        init,
        resume: refresh,
        destroy() {}
    };
})();

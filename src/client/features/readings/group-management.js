/* exported deleteUser, toggleDeleteButton, cancelSettings, changeUserAuthority, changeUserVisibility,
   acceptJoinRequest, rejectJoinRequest */
// Üyelerin adı ve profil resmi kendi hesaplarındır (Sayfam); yönetici burada yetki, aktiflik ve üyeliği yönetir.
// Üye davet etme ve davet linki: shared/group-membership.js.

// Global değişkenler
let renderUserListTimeout = null;
const VISIBILITY_RELOAD_DELAY_MS = 3000;
let visibilityReloadTimer = null;
let pendingVisibilityUpdates = 0;
let hasSavedVisibilityChange = false;

function deferVisibilityReload() {
    if (visibilityReloadTimer) {
        window.clearTimeout(visibilityReloadTimer);
        visibilityReloadTimer = null;
    }
    if (!hasSavedVisibilityChange || pendingVisibilityUpdates > 0) return;

    visibilityReloadTimer = window.setTimeout(() => {
        window.location.reload();
    }, VISIBILITY_RELOAD_DELAY_MS);
}

function getManagedUserContainer(userId) {
    return document.querySelector(
        `#userManagementLists .user-container[data-user-id="${userId}"]`
    );
}

// Mesaj kuyruğu sistemi
let messageQueue = [];
let isShowingMessage = false;

// Mesaj kuyruğunu işle
function processMessageQueue() {
    if (messageQueue.length === 0) {
        isShowingMessage = false;
        return;
    }

    isShowingMessage = true;
    const { message, type } = messageQueue.shift();

    // Mevcut bildirimleri kaldır
    const existingNotifications = document.querySelectorAll('.notification-toast, .success-message, .error-message');
    existingNotifications.forEach(notification => notification.remove());

    // Yeni bildirim oluştur
    const notification = document.createElement('div');
    notification.className = `notification-toast notification-${type}`;
    notification.innerHTML = `
        <div class="notification-content">
            <i class="fa-solid fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
            <span>${message}</span>
        </div>
    `;

    // Stil CSS'ten gelecek

    document.body.appendChild(notification);

    // 3 saniye sonra kaldır, sonra kuyruktaki sonraki mesajı göster
    setTimeout(() => {
        notification.classList.add('notification-hide');
        setTimeout(() => {
            if (document.body.contains(notification)) {
                notification.remove();
            }
            // Kuyruktaki sonraki mesajı göster (2 saniye bekle - daha uzun aralık)
            setTimeout(() => {
                processMessageQueue();
            }, 2000);
        }, 500);
    }, 3000);
}

async function deleteUser(id) {     //Kullanıcıyı silme fonksiyonu
    if (typeof window.logActionForAudit === 'function') {
        window.logActionForAudit('gruptan_kullanıcı_silme');
    }
    // Check if user is authenticated and has admin rights
    if (!LocalStorageManager.isAdmin()) {
        logUnauthorizedAccess('Kullanıcı silme');
        return;
    }

    // Find the user name for the confirmation message
    const userContainer = getManagedUserContainer(id);
    if (!userContainer) {
        console.error('User container not found for userId:', id);
        return;
    }
    const userElement = userContainer.querySelector('li');
    const userName = userElement ? userElement.querySelector('.profil-image-user-name').textContent : 'this user';

    // Toplam kullanıcı ve yönetici sayısını güncel sunucu verisinden kontrol et
    const userCounts = await getUserCounts();
    if (!userCounts) {
        showErrorMessage('Kullanıcı bilgileri alınamadı. Lütfen tekrar deneyin.');
        return;
    }
    // Kendi hesabını silme kontrolü
    const currentUserInfo = LocalStorageManager.getCurrentUserInfo();
    const isDeletingSelf = currentUserInfo && currentUserInfo.userId === id;

    // Son aktif yönetici, gruptaki kullanıcı sayısından bağımsız olarak kendi hesabını silemez.
    // Genel silme onayını göstermeden doğrudan açıklayıcı uyarıyı göster.
    if (isDeletingSelf && userCounts.activeAdmin <= 1) {
        showErrorMessage('Gruptaki son aktif yönetici sizsiniz. Grubunuzu grup ayarlarından silebilirsiniz.');
        return;
    }

    const confirmed = await askManagementConfirm(isDeletingSelf
        ? {
            title: 'Gruptan ayrıl',
            text: 'Bu gruptaki üyeliğiniz ve okuma, alışkanlık kayıtlarınız silinir; hesabınız ve diğer gruplarınız kalır. Bu işlem geri alınamaz.',
            confirmLabel: 'Gruptan ayrıl'
        }
        : {
            title: 'Üyeyi sil',
            text: `${userName} gruptan çıkarılsın mı? Bu gruptaki okuma ve alışkanlık kayıtları da silinir. Bu işlem geri alınamaz.`,
            confirmLabel: 'Üyeyi sil'
        });

    if (confirmed) {
        // Loading göstergesi
        const deleteBtn = document.querySelector(`li[data-user-id="${id}"] .delete-user-btn`);
        if (deleteBtn) {
            deleteBtn.textContent = 'Siliniyor...';
            deleteBtn.disabled = true;
        }

        try {
            const response = await fetch(`/api/delete-user/${window.groupid}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });

            const result = await response.json();
            if (!response.ok) {
                showErrorMessage(result.error || 'Kullanıcı silinemedi.');
                return;
            }

            // Eğer grup silindi ise ana sayfaya yönlendir
            if (result.groupDeleted) {
                showSuccessMessage('Kullanıcı ve grup silindi. Ana sayfaya yönlendiriliyorsunuz...');
                LocalStorageManager.logoutUser();
                setTimeout(() => {
                    window.location.href = '/sayfam';
                }, 1500);
                return;
            }

            // Eğer kendi hesabını sildiyse
            if (isDeletingSelf) {
                showSuccessMessage('Hesabınız silindi. Çıkış yapılıyor...');
                // LocalStorage'dan çıkış yap
                LocalStorageManager.logoutUser();
                // Sayfayı yenile
                setTimeout(() => {
                    window.location.reload();
                }, 1500);
                return;
            }

            // GlobalDataStore'u güncelle
            if (window.globalDataStore) {
                // Kullanıcıyı users array'inden kaldır
                window.globalDataStore.users = window.globalDataStore.users.filter(u => u._id !== id);
                // Kullanıcının tüm istatistiklerini kaldır
                window.globalDataStore.stats = window.globalDataStore.stats.filter(s => s.userId !== id);
                // Index'leri yeniden oluştur
                window.globalDataStore._rebuildIndexes();
                // En uzun serileri yeniden hesapla
                await window.globalDataStore._buildLongestStreaks();
            }

            if (LocalStorageManager.isAdmin()) {
                renderUserList();
            }
            loadTrackerTable();
            loadUserCards();
            loadReadingStats();
            renderLongestSeries();
            showSuccessMessage('Kullanıcı başarıyla silindi!');
            if (window.updateMonthlyCalendarUsers) window.updateMonthlyCalendarUsers();
        } catch (error) {
            console.error('Kullanıcı silme hatası:', error);
            showErrorMessage('Kullanıcı silinirken hata oluştu!');
        } finally {
            // Loading göstergesini kaldır
            if (deleteBtn) {
                deleteBtn.textContent = 'Sil';
                deleteBtn.disabled = false;
            }
        }
    }
}

function showSuccessMessage(message) {
    // Mesajı kuyruğa ekle
    messageQueue.push({ message, type: 'success' });

    // Eğer şu anda mesaj gösterilmiyorsa, kuyruktan mesaj göster
    if (!isShowingMessage) {
        processMessageQueue();
    }
}

function showErrorMessage(message) {
    // Mesajı kuyruğa ekle
    messageQueue.push({ message, type: 'error' });

    // Eğer şu anda mesaj gösterilmiyorsa, kuyruktan mesaj göster
    if (!isShowingMessage) {
        processMessageQueue();
    }
}

function toggleDeleteButton(userId) {     //Kullanıcı silme butonunu açma fonksiyonu
    // Check if user is authenticated and has admin rights
    if (!LocalStorageManager.isAdmin()) {
        logUnauthorizedAccess('Kullanıcı silme butonu açma');
        return;
    }

    const userContainer = getManagedUserContainer(userId);
    if (!userContainer) {
        console.error('User container bulunamadı, userId:', userId);
        return;
    }

    const userItem = userContainer.querySelector('li');
    if (!userItem) {
        console.error('Li element bulunamadı, userId:', userId);
        return;
    }

    const deleteButton = userItem.querySelector('.delete-button');
    const settingsButton = userItem.querySelector('.settings-button');
    const cancelButton = userItem.querySelector('.cancel-settings-button');
    const editButton = userItem.querySelector('.edit-name-button');

    if (deleteButton && deleteButton.style.display === 'none') {
        if (deleteButton) deleteButton.style.display = 'inline-block';
        if (settingsButton) settingsButton.style.display = 'none';
        if (editButton) editButton.style.display = 'none';
        if (cancelButton) cancelButton.style.display = 'inline-block';
    } else {
        if (settingsButton) settingsButton.style.display = 'inline-block';
        if (editButton) editButton.style.display = 'inline-block';
        if (deleteButton) deleteButton.style.display = 'none';
        if (cancelButton) cancelButton.style.display = 'none';
    }
}

function cancelSettings(userId) {     //Ayarlar iptal fonksiyonu
    // Check if user is authenticated and has admin rights
    if (!LocalStorageManager.isAdmin()) {
        logUnauthorizedAccess('Ayarlar iptal');
        return;
    }

    const userContainer = getManagedUserContainer(userId);
    if (!userContainer) {
        console.error('User container not found for userId:', userId);
        return;
    }
    const userItem = userContainer.querySelector('li');
    if (!userItem) {
        console.error('5-User item not found in container for userId:', userId);
        return;
    }
    const deleteButton = userItem.querySelector('.delete-button');
    const settingsButton = userItem.querySelector('.settings-button');
    const cancelButton = userItem.querySelector('.cancel-settings-button');
    const editButton = userItem.querySelector('.edit-name-button');

    // Reset to original state: hide delete and cancel buttons, show settings button and edit button
    deleteButton.style.display = 'none';
    cancelButton.style.display = 'none';
    settingsButton.style.display = 'inline-block';
    editButton.style.display = 'inline-block';
}

// Tarayıcının confirm() penceresi yerine sayfa içi onay penceresi (okumalar-tab.js); onaylanırsa true.
function askManagementConfirm(options) {
    if (typeof window.okumalarAskConfirm !== 'function') return Promise.resolve(false);
    return window.okumalarAskConfirm(options);
}

// Güncel aktif yönetici sayısını kontrol eden yardımcı fonksiyon
async function getUserCounts() {
    try {
        const response = await fetch(`/api/users/${window.groupid}`);
        if (!response.ok) return null;

        const data = await response.json();
        const users = Array.isArray(data.users) ? data.users : [];
        return {
            activeAdmin: users.filter(user =>
                user.authority === 'admin' && user.visibility !== 'pasif'
            ).length
        };
    } catch (error) {
        console.error('Kullanıcı sayıları alınırken hata:', error);
        return null;
    }
}

// Aktif yönetici sayısını kontrol eden yardımcı fonksiyon
async function getActiveAdminCount() {
    try {
        const response = await fetch(`/api/users/${window.groupid}`);
        if (!response.ok) return 0;

        const data = await response.json();
        return data.users.filter(user =>
            user.authority === 'admin' && user.visibility !== 'pasif'
        ).length;
    } catch (error) {
        console.error('Admin sayısı alınırken hata:', error);
        return 0;
    }
}

// Kullanıcı yetkisini değiştirme fonksiyonu
async function changeUserAuthority(userId, newAuthority) {
    // Check if user is authenticated and has admin rights
    if (!LocalStorageManager.isAdmin()) {
        logUnauthorizedAccess('Kullanıcı yetkisi değiştirme denemesi');
        return;
    }

    // Aktif yönetici sayısını kontrol et
    const currentActiveAdminCount = await getActiveAdminCount();
    const currentUserInfo = LocalStorageManager.getCurrentUserInfo();

    // Eğer son aktif yönetici kendisini üyeye çevirmeye çalışıyorsa engelle
    if (currentUserInfo && currentUserInfo.userId === userId &&
        currentUserInfo.userAuthority === 'admin' && newAuthority === 'member' &&
        currentActiveAdminCount <= 1) {
        showErrorMessage('Grupta en az bir aktif yönetici bulunmalıdır.');
        // Combobox'ı eski değerine geri döndür
        const authoritySelect = getManagedUserContainer(userId)?.querySelector('.authority-select');
        if (authoritySelect) {
            authoritySelect.value = 'admin';
        }
        return;
    }

    // Kendi yetkisini değiştirme kontrolü (admin sayısı kontrolünden sonra)
    if (currentUserInfo && currentUserInfo.userId === userId) {
        // Kendi yetkisini değiştirmek istiyor
        const currentAuthority = currentUserInfo.userAuthority;
        const newAuthorityText = newAuthority === 'admin' ? 'Yönetici' : 'Üye';
        const currentAuthorityText = currentAuthority === 'admin' ? 'Yönetici' : 'Üye';

        if (currentAuthority === newAuthority) {
            // Aynı yetkiye değiştirmeye çalışıyor, combobox'ı eski değerine döndür
            const authoritySelect = getManagedUserContainer(userId)?.querySelector('.authority-select');
            if (authoritySelect) {
                authoritySelect.value = currentAuthority;
            }
            return;
        }

        // Kendi yetkisini değiştirmek istediğini onayla
        const confirmed = await askManagementConfirm({
            title: 'Yetkinizi değiştirin',
            text: `Kendi yetkiniz "${currentAuthorityText}" yerine "${newAuthorityText}" olsun mu? Yönetim sekmesine artık erişemeyebilirsiniz.`,
            confirmLabel: 'Değiştir'
        });

        if (!confirmed) {
            // Onaylanmadı, combobox'ı eski değerine döndür
            const authoritySelect = getManagedUserContainer(userId)?.querySelector('.authority-select');
            if (authoritySelect) {
                authoritySelect.value = currentAuthority;
            }
            return;
        }
    }

    try {
        const response = await fetch(`/api/update-user-authority/${window.groupid}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                userId: userId,
                authority: newAuthority
            })
        });

        const result = await response.json();
        if (response.ok) {
            showSuccessMessage(`Kullanıcı yetkisi başarıyla ${newAuthority === 'admin' ? 'Yönetici' : 'Üye'} olarak güncellendi!`);

            // GlobalDataStore'u güncelle
            if (window.globalDataStore) {
                // Kullanıcının yetkisini güncelle
                const userIndex = window.globalDataStore.users.findIndex(u => u._id === userId);
                if (userIndex !== -1) {
                    window.globalDataStore.users[userIndex].authority = newAuthority;
                    // Index'leri yeniden oluştur
                    window.globalDataStore._rebuildIndexes();
                }
            }

            // Eğer kendi yetkisini değiştirdiyse
            if (currentUserInfo && currentUserInfo.userId === userId) {
                // Kendi yetkisi değişti, otomatik çıkış yap
                setTimeout(() => {
                    showSuccessMessage('Yetkiniz değiştirildi. Sayfa yenileniyor...');
                    // LocalStorage'dan çıkış yap
                    LocalStorageManager.logoutUser();
                    // Sayfayı yenile
                    window.location.reload();
                }, 1500);
                return;
            }

            if (newAuthority === 'admin' && currentUserInfo && currentUserInfo.userAuthority === 'admin') {
                if (typeof window.syncGroupManagementVisibility === 'function') {
                    window.syncGroupManagementVisibility();
                }
            }
        } else {
            throw new Error(result.error || 'Yetki güncellenemedi');
        }
    } catch (error) {
        console.error('Yetki güncelleme hatası:', error);
        showErrorMessage(error.message || 'Yetki güncellenirken hata oluştu!');

        // Hata durumunda combobox'ı eski değerine geri döndür
        const authoritySelect = getManagedUserContainer(userId)?.querySelector('.authority-select');
        if (authoritySelect) {
            // Eski değeri geri yükle (API'den alınan değer)
            fetch(`/api/users/${window.groupid}`)
                .then(res => res.json())
                .then(data => {
                    const user = data.users.find(u => u._id === userId);
                    if (user) {
                        authoritySelect.value = user.authority;
                    }
                });
        }
    }
}

// Görünürlük seçimi değişir değişmez kaydet; ad düzenleme butonlarına bağlı değildir.
async function changeUserVisibility(userId, newVisibility, selectElement) {
    if (!LocalStorageManager.isAdmin()) {
        logUnauthorizedAccess('Kullanıcı görünürlüğü değiştirme denemesi');
        return;
    }

    const select = selectElement || getManagedUserContainer(userId)?.querySelector('.visibility-select');
    const previousVisibility = select?.dataset.currentValue || (newVisibility === 'aktif' ? 'pasif' : 'aktif');
    if (!['aktif', 'pasif'].includes(newVisibility) || newVisibility === previousVisibility) return;

    // Yeni bir seçim yapıldığı anda mevcut yenileme sayacını durdur. Kayıt
    // tamamlanınca tüm bekleyen istekler bittiyse sayaç yeniden başlayacak.
    if (visibilityReloadTimer) {
        window.clearTimeout(visibilityReloadTimer);
        visibilityReloadTimer = null;
    }
    pendingVisibilityUpdates += 1;
    if (select) select.disabled = true;
    try {
        const response = await fetch(`/api/update-user-visibility/${window.groupid}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, visibility: newVisibility })
        });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.error || 'Kullanıcı görünürlüğü güncellenemedi');
        }

        if (select) {
            select.dataset.currentValue = newVisibility;
            select.value = newVisibility;
        }
        hasSavedVisibilityChange = true;
        showSuccessMessage(
            `Kullanıcı ${newVisibility === 'aktif' ? 'aktif' : 'pasif'} olarak kaydedildi.`
        );
    } catch (error) {
        console.error('Kullanıcı görünürlüğü güncelleme hatası:', error);
        if (select) {
            select.value = previousVisibility;
            select.dataset.currentValue = previousVisibility;
        }
        showErrorMessage(error.message || 'Kullanıcı görünürlüğü güncellenemedi!');
    } finally {
        pendingVisibilityUpdates = Math.max(0, pendingVisibilityUpdates - 1);
        if (select) select.disabled = false;
        // all-data yalnızca aktif kullanıcıları içerdiğinden son değişiklikten
        // sonra tablo, kart, istatistik ve sayaçları birlikte yenile.
        deferVisibilityReload();
    }
}

function getIstanbulDateParts(date = new Date()) {
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    return Object.fromEntries(
        formatter.formatToParts(date)
            .filter(part => part.type !== 'literal')
            .map(part => [part.type, Number(part.value)])
    );
}

function addUtcMonthsClamped(date, monthCount) {
    const targetMonthStart = new Date(Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth() + monthCount,
        1
    ));
    const targetMonthLastDay = new Date(Date.UTC(
        targetMonthStart.getUTCFullYear(),
        targetMonthStart.getUTCMonth() + 1,
        0
    )).getUTCDate();

    return new Date(Date.UTC(
        targetMonthStart.getUTCFullYear(),
        targetMonthStart.getUTCMonth(),
        Math.min(date.getUTCDate(), targetMonthLastDay)
    ));
}

function getLastLoginDisplay(lastLoginDate, now = new Date()) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(lastLoginDate || ''));
    if (!match) {
        return {
            text: 'Son giriş bilgisi yok',
            title: 'Son giriş bilgisi yok',
            isEmpty: true
        };
    }

    const [, yearText, monthText, dayText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const loginDate = new Date(Date.UTC(year, month - 1, day));
    const isValidDate = loginDate.getUTCFullYear() === year
        && loginDate.getUTCMonth() === month - 1
        && loginDate.getUTCDate() === day;

    if (!isValidDate) {
        return {
            text: 'Son giriş bilgisi yok',
            title: 'Son giriş tarihi geçersiz',
            isEmpty: true
        };
    }

    const todayParts = getIstanbulDateParts(now);
    const today = new Date(Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day));
    const dayMs = 24 * 60 * 60 * 1000;
    const differenceInDays = Math.floor((today - loginDate) / dayMs);
    const formattedDate = loginDate.toLocaleDateString('tr-TR', {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
    if (differenceInDays <= 0) {
        return {
            text: 'Bugün',
            title: formattedDate,
            isEmpty: false
        };
    }
    if (differenceInDays === 1) {
        return {
            text: 'Dün',
            title: formattedDate,
            isEmpty: false
        };
    }
    if (differenceInDays < 30) {
        return {
            text: `${differenceInDays} gün önce`,
            title: formattedDate,
            isEmpty: false
        };
    }

    let totalMonths = (today.getUTCFullYear() - loginDate.getUTCFullYear()) * 12
        + today.getUTCMonth() - loginDate.getUTCMonth();
    let monthAnchor = addUtcMonthsClamped(loginDate, totalMonths);
    if (monthAnchor > today) {
        totalMonths -= 1;
        monthAnchor = addUtcMonthsClamped(loginDate, totalMonths);
    }

    const remainingDays = Math.floor((today - monthAnchor) / dayMs);
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;
    const parts = [];
    if (years > 0) parts.push(`${years} yıl`);
    if (months > 0) parts.push(`${months} ay`);
    if (remainingDays > 0) parts.push(`${remainingDays} gün`);

    return {
        text: `${parts.join(' ')} önce`,
        title: formattedDate,
        isEmpty: false
    };
}

function renderUserList() {
    // Sadece admin yetkisi kontrolü
    if (!LocalStorageManager.isAdmin()) {
        return;
    }

    // Debounce: Eğer zaten bir render işlemi varsa iptal et
    if (renderUserListTimeout) {
        clearTimeout(renderUserListTimeout);
    }

    // 100ms sonra render işlemini başlat
    renderUserListTimeout = setTimeout(() => {
        performRenderUserList();
        // Katılma isteklerini de yükle
        loadJoinRequests();
    }, 100);
}

function performRenderUserList() {
    const userList = document.getElementById('userList');
    const passiveUserList = document.getElementById('passiveUserList');
    const passiveEmpty = document.getElementById('passiveUserListEmpty');
    if (!userList || !passiveUserList) {
        console.error('Aktif/pasif kullanıcı listesi bulunamadı');
        return;
    }

    const prevScrollTop = userList.scrollTop; // scroll pozisyonunu koru
    const prevPassiveScrollTop = passiveUserList.scrollTop;

    fetch(`/api/users/${window.groupid}`)
        .then(res => {
            if (!res.ok) throw new Error('Kullanıcı listesi alınamadı');
            return res.json();
        })
        .then(data => {
            const users = Array.isArray(data.users) ? data.users : [];

            userList.innerHTML = '';
            passiveUserList.innerHTML = '';

            users.forEach((user) => {
                const userProfileImage = window.safeImageSrc(user.profileImage);
                const safeUserName = window.escapeHtml(user.name);
                const lastLogin = getLastLoginDisplay(user.lastLoginDate);
                const lastLoginClass = lastLogin.isEmpty ? ' is-empty' : '';
                const liHTML = `<div class="kullanıcı-item"><img src="${window.escapeHtml(userProfileImage)}" alt="${safeUserName}" class="user-profile-image user-profile-image-loading ${window.photoFadeClass(userProfileImage)}" loading="lazy" decoding="async" onload="this.classList.remove('user-profile-image-loading')" onerror="this.classList.remove('user-profile-image-loading'); this.src='/images/default.png'"/><span class="profil-image-user-name">${safeUserName}</span><span class="user-username">@${window.escapeHtml(user.username || '')}</span></div><div class="user-actions"><button class="settings-button" onclick="toggleDeleteButton('${user._id}')"><i class="fa-solid fa-user-minus"></i> Sil</button><button class="delete-button" style="display:none;" onclick="deleteUser('${user._id}')"><i class="fa-solid fa-trash-can"></i></button><button class="cancel-settings-button" onclick="cancelSettings('${user._id}')" alt="İptal" title="Ayarları İptal Et" style="display:none;"><i class="fa-solid fa-times"></i></button></div>`;

                // Kullanıcı container'ı oluştur
                const userContainer = document.createElement('div');
                userContainer.className = 'user-container';
                userContainer.setAttribute('data-user-id', user._id);

                // Li elementini oluştur ve container'a ekle
                const li = document.createElement('li');
                li.setAttribute('data-user-id', user._id); // data-user-id attribute'u ekle

                // Giriş yapılan kullanıcı için özel class ekle
                const currentUserInfo = LocalStorageManager.getCurrentUserInfo();
                if (currentUserInfo && String(currentUserInfo.userId) === String(user._id)) {
                    li.classList.add('current-user');
                }

                li.innerHTML = liHTML;
                const userCardColumn = document.createElement('div');
                userCardColumn.className = 'managed-user-card-column';
                userCardColumn.appendChild(li);

                const lastLoginElement = document.createElement('div');
                lastLoginElement.className = `user-last-login${lastLoginClass}`;
                lastLoginElement.title = lastLogin.title;
                lastLoginElement.innerHTML = `<i class="fa-regular fa-clock" aria-hidden="true"></i><span>${window.escapeHtml(lastLogin.text)}</span>`;
                // Son giriş isim satırının altında durur; üst satır yalnız isim + işlem düğmelerini taşır.
                const metaRow = document.createElement('div');
                metaRow.className = 'user-meta-row';
                metaRow.appendChild(lastLoginElement);


                userCardColumn.appendChild(metaRow);
                userContainer.appendChild(userCardColumn);

                const selectGroup = document.createElement('div');
                selectGroup.className = 'user-selects';

                const authoritySelect = document.createElement('select');
                authoritySelect.className = 'authority-select';
                authoritySelect.id = `userAuthority-${user._id}`;
                authoritySelect.name = `userAuthority-${user._id}`;
                authoritySelect.setAttribute('onchange', `changeUserAuthority('${user._id}', this.value)`);
                authoritySelect.setAttribute('title', 'Kullanıcı Yetkisi');
                authoritySelect.setAttribute('aria-label', `${user.name} kullanıcı yetkisi`);
                authoritySelect.innerHTML = `
                    <option value="member" ${user.authority === 'member' ? 'selected' : ''}>Üye</option>
                    <option value="admin" ${user.authority === 'admin' ? 'selected' : ''}>Yönetici</option>
                `;
                selectGroup.appendChild(authoritySelect);

                const visibility = user.visibility === 'pasif' ? 'pasif' : 'aktif';
                const visibilitySelect = document.createElement('select');
                visibilitySelect.className = 'visibility-select';
                visibilitySelect.id = `userVisibility-${user._id}`;
                visibilitySelect.name = `userVisibility-${user._id}`;
                visibilitySelect.title = 'Kullanıcı Görünürlüğü';
                visibilitySelect.setAttribute('aria-label', `${user.name} kullanıcı görünürlüğü`);
                visibilitySelect.dataset.currentValue = visibility;
                visibilitySelect.innerHTML = `
                    <option value="aktif" ${visibility === 'aktif' ? 'selected' : ''}>Aktif</option>
                    <option value="pasif" ${visibility === 'pasif' ? 'selected' : ''}>Pasif</option>
                `;
                visibilitySelect.addEventListener('change', function () {
                    changeUserVisibility(String(user._id), this.value, this);
                });
                selectGroup.appendChild(visibilitySelect);
                userContainer.appendChild(selectGroup);

                (visibility === 'pasif' ? passiveUserList : userList).appendChild(userContainer);
            });

            userList.scrollTop = prevScrollTop; // scroll pozisyonunu geri yükle
            passiveUserList.scrollTop = prevPassiveScrollTop;
            const hasPassiveUsers = passiveUserList.children.length > 0;
            passiveUserList.hidden = !hasPassiveUsers;
            if (passiveEmpty) passiveEmpty.hidden = hasPassiveUsers;

        })
        .catch(error => {
            console.error('Kullanıcı listesi yüklenirken hata:', error);
        });
}

function updateGroupAmountTypeInfo(amountType) {
    const normalizedType = amountType === 'dakika' ? 'dakika' : 'sayfa';
    const icon = document.getElementById('groupAmountTypeIcon');
    const info = document.querySelector('#groupAmountTypeInfo span');
    if (icon) {
        icon.className = normalizedType === 'dakika'
            ? 'fa-solid fa-clock visibility-icon public'
            : 'fa-solid fa-file-lines visibility-icon public';
    }
    if (info) {
        info.textContent = `Okuma miktarları ${normalizedType} olarak gösterilir.`;
    }
}

let groupAmountTypeSaveQueue = Promise.resolve();

async function saveGroupAmountType(amountType, previousAmountType) {
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    const select = document.getElementById('groupAmountTypeSelect');
    const normalizedType = amountType === 'dakika' ? 'dakika' : 'sayfa';
    updateGroupAmountTypeInfo(normalizedType);

    try {
        const response = await fetch(`/api/update-group-amount-type/${window.groupid}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amountType: normalizedType })
        });
        const data = await response.json().catch(function () { return {}; });
        if (!response.ok) {
            throw new Error(data.error || 'Okuma birimi güncellenemedi');
        }

        if (typeof window.setCurrentAmountType === 'function') {
            window.setCurrentAmountType(data.group && data.group.amountType);
        } else {
            window.currentGroupData = {
                ...(window.currentGroupData || {}),
                amountType: normalizedType
            };
        }
        showSuccessMessage(`Okuma birimi ${normalizedType} olarak güncellendi.`);
    } catch (error) {
        console.error('Okuma birimi güncelleme hatası:', error);
        const fallbackType = previousAmountType === 'dakika' ? 'dakika' : 'sayfa';
        if (select) select.value = fallbackType;
        updateGroupAmountTypeInfo(fallbackType);
        showErrorMessage(error.message || 'Okuma birimi güncellenirken hata oluştu!');
    }
}

function normalizeReadingEditPolicyValue(value) {
    return value === 'today' || value === 'today_yesterday' ? value : 'all';
}

function updateReadingEditPolicyInfo(policy) {
    const normalizedPolicy = normalizeReadingEditPolicyValue(policy);
    const icon = document.getElementById('readingEditPolicyIcon');
    const info = document.querySelector('#readingEditPolicyInfo span');
    const config = {
        all: {
            icon: 'fa-solid fa-calendar-days visibility-icon public',
            text: 'Bugün ve geçmişteki tüm kayıtlar düzenlenebilir.'
        },
        today: {
            icon: 'fa-solid fa-calendar-day visibility-icon public',
            text: 'Üyeler yalnızca bugünün kayıtlarını düzenleyebilir.'
        },
        today_yesterday: {
            icon: 'fa-solid fa-calendar-week visibility-icon public',
            text: 'Üyeler yalnızca bugünün ve dünün kayıtlarını düzenleyebilir.'
        }
    }[normalizedPolicy];
    if (icon) icon.className = config.icon;
    if (info) info.textContent = config.text;
}

let readingEditPolicySaveQueue = Promise.resolve();

async function saveReadingEditPolicy(policy, previousPolicy) {
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    const select = document.getElementById('readingEditPolicySelect');
    const normalizedPolicy = normalizeReadingEditPolicyValue(policy);
    updateReadingEditPolicyInfo(normalizedPolicy);

    try {
        const response = await fetch(`/api/update-reading-edit-policy/${window.groupid}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ readingEditPolicy: normalizedPolicy })
        });
        const data = await response.json().catch(function () { return {}; });
        if (!response.ok) {
            throw new Error(data.error || 'Düzenleme aralığı güncellenemedi');
        }

        if (typeof window.setCurrentReadingEditPolicy === 'function') {
            window.setCurrentReadingEditPolicy(data.group && data.group.readingEditPolicy);
        } else {
            window.currentGroupData = {
                ...(window.currentGroupData || {}),
                readingEditPolicy: normalizedPolicy
            };
        }
        showSuccessMessage('Düzenleme aralığı güncellendi.');
    } catch (error) {
        console.error('Düzenleme aralığı güncelleme hatası:', error);
        const fallbackPolicy = normalizeReadingEditPolicyValue(previousPolicy);
        if (select) select.value = fallbackPolicy;
        updateReadingEditPolicyInfo(fallbackPolicy);
        showErrorMessage(error.message || 'Düzenleme aralığı güncellenirken hata oluştu!');
    }
}

// Grup bilgilerini yükle
async function loadGroupSettings() {
    if (!LocalStorageManager.isUserLoggedIn()) {
        return;
    }

    try {
        const response = await fetch(`/api/group/${window.groupid}`);
        if (response.ok) {
            const data = await response.json();
            const group = data.group;
            window.currentGroupVisibility = group.visibility || 'public';

            // Form alanlarını doldur
            document.getElementById('groupName').value = group.groupName || '';
            document.getElementById('groupDescription').value = group.description || '';
            document.getElementById('groupVisibility').value = group.visibility || 'public';
            const amountType = group.amountType === 'dakika' ? 'dakika' : 'sayfa';
            const readingEditPolicy = normalizeReadingEditPolicyValue(group.readingEditPolicy);
            window.currentGroupData = {
                ...(window.currentGroupData || {}),
                ...group,
                amountType,
                readingEditPolicy
            };
            const groupAmountTypeSelect = document.getElementById('groupAmountTypeSelect');
            if (groupAmountTypeSelect) {
                groupAmountTypeSelect.value = amountType;
            }
            updateGroupAmountTypeInfo(amountType);
            const readingEditPolicySelect = document.getElementById('readingEditPolicySelect');
            if (readingEditPolicySelect) {
                readingEditPolicySelect.value = readingEditPolicy;
            }
            updateReadingEditPolicyInfo(readingEditPolicy);
            const autoMarkUnreadSelect = document.getElementById('autoMarkUnreadSelect');
            if (autoMarkUnreadSelect) {
                autoMarkUnreadSelect.value = group.autoMarkUnread !== false ? 'true' : 'false';
            }
            const inactiveMemberActionSelect = document.getElementById('inactiveMemberActionSelect');
            const inactiveMemberAction = ['delete', 'passive'].includes(group.inactiveMemberAction)
                ? group.inactiveMemberAction
                : 'none';
            if (inactiveMemberActionSelect) {
                inactiveMemberActionSelect.value = inactiveMemberAction;
            }

            // Grup resmini ayarla
            const groupImage = document.getElementById('currentGroupImage');
            const removeBtn = document.querySelector('.group-image-remove-btn');

            if (group.groupImage) {
                groupImage.src = group.groupImage;
                removeBtn.style.display = 'flex';
            } else {
                groupImage.src = '/images/open-book.webp';
                removeBtn.style.display = 'none';
            }

            // Görünürlük ve otomatik okumadı ikonlarını güncelle
            updateVisibilityIcon(group.visibility || 'public');
            updateAutoMarkUnreadIcon(group.autoMarkUnread !== false);
            updateInactiveMemberActionIcon(inactiveMemberAction);
            captureSavedGroupSettings();
        }
    } catch (error) {
        console.error('Grup ayarları yüklenirken hata:', error);
    }
}

// Karakter sınırı kontrolü
function checkCharacterLimit(event) {
    const input = event.target;
    const currentLength = input.value.length;
    const maxLength = parseInt(input.getAttribute('maxlength'));

    if (currentLength >= maxLength) {
        // Fazla karakter durumunda uyarı göster
        if (input.id === 'groupName') {
            showErrorMessage('Grup adı en fazla 40 karakter olabilir!');
        } else if (input.id === 'groupDescription') {
            showErrorMessage('Grup açıklaması en fazla 200 karakter olabilir!');
        }

        // Fazla karakterleri kes
        input.value = input.value.substring(0, maxLength);
    }
}

// Görünürlük ikonunu güncelle
function updateVisibilityIcon(visibility) {
    const icon = document.getElementById('visibilityIcon');
    const info = document.getElementById('visibilityInfo');
    const infoSpan = info ? info.querySelector('span') : null;

    if (!icon) return;

    // Mevcut sınıfları temizle
    icon.classList.remove('public', 'private');
    if (info) info.classList.remove('public', 'private');

    // Yeni sınıfı ekle
    icon.classList.add(visibility);
    if (info) info.classList.add(visibility);

    // İkonu değiştir
    if (visibility === 'public') {
        icon.className = 'fa-solid fa-eye visibility-icon public';
        if (infoSpan) infoSpan.textContent = 'Herkes bu grubu görüntüleyebilir.';
    } else {
        icon.className = 'fa-solid fa-eye-slash visibility-icon private';
        if (infoSpan) infoSpan.textContent = 'Sadece üyeler grubu görüntüleyebilir.';
    }
}

// Otomatik okumadı ikonunu ve açıklamasını güncelle
function updateAutoMarkUnreadIcon(isAutoMark) {
    const icon = document.getElementById('autoMarkUnreadIcon');
    const info = document.getElementById('autoMarkUnreadInfo');
    const infoSpan = info ? info.querySelector('span') : null;

    if (!icon) return;

    const isActive = (isAutoMark === true || isAutoMark === 'true');

    icon.classList.remove('public', 'private');
    if (info) info.classList.remove('public', 'private');

    if (isActive) {
        icon.className = 'fa-solid fa-user-clock visibility-icon public';
        if (info) info.classList.add('public');
        if (infoSpan) infoSpan.textContent = 'Okumayanlar her sabah 06:00\'da işaretlenir.';
    } else {
        icon.className = 'fa-solid fa-user-slash visibility-icon private';
        if (info) info.classList.add('private');
        if (infoSpan) infoSpan.textContent = 'Okumayanları otomatik işaretleme kapalı.';
    }
}

function updateInactiveMemberActionIcon(action) {
    const icon = document.getElementById('inactiveMemberActionIcon');
    const info = document.getElementById('inactiveMemberActionInfo');
    const infoSpan = info ? info.querySelector('span') : null;

    if (!icon) return;

    icon.classList.remove('public', 'private');
    if (info) info.classList.remove('public', 'private');

    if (action === 'delete') {
        icon.className = 'fa-solid fa-user-xmark visibility-icon private';
        if (info) info.classList.add('private');
        if (infoSpan) infoSpan.textContent = 'Bu üyeler gruptan kalıcı olarak silinir.';
    } else if (action === 'passive') {
        icon.className = 'fa-solid fa-user-slash visibility-icon private';
        if (info) info.classList.add('private');
        if (infoSpan) infoSpan.textContent = 'Bu üyelerin görünürlüğü pasif olarak değiştirilir.';
    } else {
        icon.className = 'fa-solid fa-circle-pause visibility-icon public';
        if (info) info.classList.add('public');
        if (infoSpan) infoSpan.textContent = 'Okumayanlar için otomatik işlem kapalı.';
    }
}

let automationSettingsSaveTimer = null;
let automationSettingsSaveChain = Promise.resolve();

function getScheduledSettingSuccessMessage(changedSetting, settings) {
    if (changedSetting === 'autoMarkUnread') {
        return settings.autoMarkUnread
            ? 'Otomatik "✖" İşaretleme Aktif'
            : 'Otomatik "✖" İşaretleme Pasif';
    }

    if (settings.inactiveMemberAction === 'delete') {
        return 'Okumayan Üyeleri Otomatik Silme Aktif';
    }
    if (settings.inactiveMemberAction === 'passive') {
        return 'Okumayan Üyeleri Otomatik Pasife Alma Aktif';
    }
    return 'Okumayan Üyeler Otomasyonu Kapalı';
}

async function saveAutomationSettings(settings, successMessage) {
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    try {
        const response = await fetch(`/api/update-group-automation/${window.groupid}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(settings)
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || 'Ayarlar kaydedilemedi');
        }

        if (typeof window.logActionForAudit === 'function') {
            window.logActionForAudit('grup_ayarlarindan_zamanlanmis_ayarlari_degistirme');
        }
        showSuccessMessage(successMessage);
    } catch (error) {
        console.error('Zamanlanmış grup ayarları kaydetme hatası:', error);
        showErrorMessage('Ayar kaydedilemedi!');
    }
}

function scheduleAutomationSettingsSave(changedSetting) {
    clearTimeout(automationSettingsSaveTimer);
    automationSettingsSaveTimer = setTimeout(() => {
        const autoMarkUnreadSelect = document.getElementById('autoMarkUnreadSelect');
        const inactiveMemberActionSelect = document.getElementById('inactiveMemberActionSelect');
        if (!autoMarkUnreadSelect || !inactiveMemberActionSelect) return;

        const settings = {
            autoMarkUnread: autoMarkUnreadSelect.value === 'true',
            inactiveMemberAction: inactiveMemberActionSelect.value
        };
        const successMessage = getScheduledSettingSuccessMessage(changedSetting, settings);
        automationSettingsSaveChain = automationSettingsSaveChain.then(
            () => saveAutomationSettings(settings, successMessage),
            () => saveAutomationSettings(settings, successMessage)
        );
    }, 300);
}

// Hazır görseller modal'ını aç/kapat
async function toggleReadyImagesModal() {
    // Hazır görseller modal açma işlemini logla
    if (typeof logUnauthorizedAccess === 'function') {
        logUnauthorizedAccess('Hazır görseller modal açma');
    }

    const modal = document.getElementById('readyImagesModal');
    if (modal.classList.contains('show')) {
        modal.classList.remove('show');
        document.body.style.overflow = 'auto'; // Scroll'u geri aç
    } else {
        modal.classList.add('show');
        document.body.style.overflow = 'hidden'; // Scroll'u kapat
        if (modal.dataset.avatarsLoaded !== '1') {
            await loadAvatarOptions();
            modal.dataset.avatarsLoaded = '1';
        }
    }
}

// Hazır avatar seçeneklerini yükle
async function loadAvatarOptions() {
    try {
        window.avatarPicker?.showSkeleton(document.getElementById('avatarGrid'));
        const response = await fetch('/api/group-avatars');
        if (response.ok) {
            const avatars = await response.json();
            const avatarGrid = document.getElementById('avatarGrid');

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

                avatarItem.addEventListener('click', () => selectAvatar(avatar.path, avatarItem));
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
function selectAvatar(avatarPath, avatarElement) {
    // Önceki seçimi kaldır
    document.querySelectorAll('#avatarGrid .avatar-pick-item').forEach(item => {
        item.classList.remove('selected');
    });

    // Yeni seçimi işaretle
    avatarElement.classList.add('selected');

    // Grup resmini güncelle
    const currentGroupImage = document.getElementById('currentGroupImage');
    currentGroupImage.src = avatarPath;

    // Sil butonunu göster (hazır avatar seçildi, artık bir resim var)
    const removeBtn = document.querySelector('.group-image-remove-btn');
    removeBtn.style.display = 'flex';

    // Modal'ı kapat
    toggleReadyImagesModal();

    // Grup resmini güncelle (sunucuya gönder)
    updateGroupImageFromAvatar(avatarPath);
}

// Hazır avatar ile grup resmini güncelle
async function updateGroupImageFromAvatar(avatarPath) {
    try {
        const response = await fetch(`/api/update-group-image-from-avatar/${window.groupid}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                avatarPath: avatarPath
            })
        });

        if (response.ok) {
            const result = await response.json();

            // Kapak arka planını güncelle (hazır avatar kapakta kullanılmaz; renk teması görünür)
            window.setGroupHeroImage?.(result.imageUrl);

            showSuccessMessage('Grup resmi başarıyla güncellendi!');
        } else {
            console.error('Grup resmi güncellenemedi');
            showErrorMessage('Grup resmi güncellenirken hata oluştu!');
        }
    } catch (error) {
        console.error('Avatar güncelleme hatası:', error);
        showErrorMessage('Avatar güncellenirken hata oluştu!');
    }
}

let savedGroupSettings = null;

function readGroupSettingsThatRequireSave() {
    const groupNameInput = document.getElementById('groupName');
    const groupDescriptionInput = document.getElementById('groupDescription');
    const groupVisibilitySelect = document.getElementById('groupVisibility');
    if (!groupNameInput || !groupDescriptionInput || !groupVisibilitySelect) return null;

    return {
        groupName: groupNameInput.value.trim(),
        description: groupDescriptionInput.value.trim(),
        visibility: groupVisibilitySelect.value
    };
}

function setGroupSettingsDirty(isDirty) {
    const saveBtn = document.querySelector('.save-group-btn');
    if (!saveBtn) return;

    saveBtn.classList.toggle('has-unsaved-changes', isDirty);
    saveBtn.title = isDirty ? 'Kaydedilmemiş grup ayarları var' : '';
}

function captureSavedGroupSettings() {
    savedGroupSettings = readGroupSettingsThatRequireSave();
    setGroupSettingsDirty(false);
}

function updateGroupSettingsDirtyState() {
    const currentSettings = readGroupSettingsThatRequireSave();
    if (!currentSettings || !savedGroupSettings) return;

    const isDirty = Object.keys(savedGroupSettings).some(
        key => currentSettings[key] !== savedGroupSettings[key]
    );
    setGroupSettingsDirty(isDirty);
}

// Grup ayarlarını kaydet
async function saveGroupSettings() {
    if (typeof window.logActionForAudit === 'function') {
        window.logActionForAudit('grup_ayarlarindan_diger_ayarlari_degistirme');
    }
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    // Grup bilgilerini kaydetme işlemini logla
    if (typeof logUnauthorizedAccess === 'function') {
        logUnauthorizedAccess('Grup bilgilerini kaydetme');
    }

    const groupName = document.getElementById('groupName').value.trim();
    const groupDescription = document.getElementById('groupDescription').value.trim();
    const groupVisibility = document.getElementById('groupVisibility').value;
    const autoMarkUnreadSelect = document.getElementById('autoMarkUnreadSelect');
    const autoMarkUnread = autoMarkUnreadSelect ? (autoMarkUnreadSelect.value === 'true') : true;
    const inactiveMemberActionSelect = document.getElementById('inactiveMemberActionSelect');
    const inactiveMemberAction = inactiveMemberActionSelect
        ? inactiveMemberActionSelect.value
        : 'none';

    if (!groupName) {
        showErrorMessage('Grup adı boş olamaz!');
        return;
    }

    // Grup adı karakter sınırı kontrolü
    if (groupName.length > 40) {
        showErrorMessage('Grup adı en fazla 40 karakter olabilir!');
        return;
    }

    // Grup açıklaması karakter sınırı kontrolü
    if (groupDescription.length > 200) {
        showErrorMessage('Grup açıklaması en fazla 200 karakter olabilir!');
        return;
    }

    const saveBtn = document.querySelector('.save-group-btn');
    const originalText = saveBtn.textContent;
    saveBtn.textContent = 'Kaydediliyor...';
    saveBtn.disabled = true;

    try {
        const response = await fetch(`/api/update-group/${window.groupid}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                groupName,
                description: groupDescription,
                visibility: groupVisibility,
                autoMarkUnread,
                inactiveMemberAction
            })
        });

        if (response.ok) {
            window.currentGroupVisibility = groupVisibility;
            // updatePageTitle önbellekteki grup verisini çizdiği için yeni adı önce oraya yaz.
            window.currentGroupData = {
                ...(window.currentGroupData || {}),
                groupName,
                description: groupDescription,
                visibility: groupVisibility
            };
            savedGroupSettings = {
                groupName,
                description: groupDescription,
                visibility: groupVisibility
            };
            updateGroupSettingsDirtyState();
            showSuccessMessage('Grup ayarları başarıyla kaydedildi!');
            // Sayfa başlığını güncelle
            if (typeof updatePageTitle === 'function') {
                updatePageTitle();
            }
        } else {
            throw new Error('Grup ayarları kaydedilemedi');
        }
    } catch (error) {
        console.error('Grup ayarları kaydetme hatası:', error);
        showErrorMessage('Grup ayarları kaydedilirken hata oluştu!');
    } finally {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
    }
}

// Grup resmini değiştir
async function changeGroupImage() {
    if (typeof window.logActionForAudit === 'function') {
        window.logActionForAudit('grup_ayarlarindan_grup_resmi_guncelleme');
    }
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    const fileInput = document.getElementById('groupImage');
    const file = fileInput.files[0];

    if (!file) return;

    const formData = new FormData();
    formData.append('groupImage', file);

    const changeBtn = document.querySelector('.change-image-btn');
    const originalText = changeBtn.innerHTML;
    changeBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    changeBtn.disabled = true;

    try {
        const response = await fetch(`/api/update-group-image/${window.groupid}`, {
            method: 'POST',
            body: formData
        });

        if (response.ok) {
            const data = await response.json();
            const groupImage = document.getElementById('currentGroupImage');

            groupImage.src = data.imageUrl;
            document.querySelector('.group-image-remove-btn').style.display = 'flex';

            // Cihazdan yüklenen resim kapağın arka planı olur
            window.setGroupHeroImage?.(data.imageUrl);

            showSuccessMessage('Grup resmi başarıyla güncellendi!');
        } else {
            throw new Error('Grup resmi güncellenemedi');
        }
    } catch (error) {
        console.error('Grup resmi güncelleme hatası:', error);
        showErrorMessage('Grup resmi güncellenirken hata oluştu!');
    } finally {
        changeBtn.innerHTML = originalText;
        changeBtn.disabled = false;
        fileInput.value = ''; // Input'u temizle
    }
}

// Grup resmini kaldır
async function removeGroupImage() {
    if (typeof window.logActionForAudit === 'function') {
        window.logActionForAudit('grup_ayarlarindan_grup_resmi_guncelleme');
    }
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    const confirmed = await askManagementConfirm({
        title: 'Grup resmini kaldır',
        text: 'Grup resmi kaldırılsın mı? Yerine varsayılan kitap görseli gösterilir.',
        confirmLabel: 'Kaldır'
    });
    if (!confirmed) return;

    const removeBtn = document.querySelector('.group-image-remove-btn');
    const originalText = removeBtn.innerHTML;
    removeBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    removeBtn.disabled = true;

    try {
        const response = await fetch(`/api/remove-group-image/${window.groupid}`, {
            method: 'POST'
        });

        if (response.ok) {
            document.getElementById('currentGroupImage').src = '/images/open-book.webp';
            document.querySelector('.group-image-remove-btn').style.display = 'none';

            window.setGroupHeroImage?.(null);

            showSuccessMessage('Grup resmi başarıyla kaldırıldı!');
        } else {
            throw new Error('Grup resmi kaldırılamadı');
        }
    } catch (error) {
        console.error('Grup resmi kaldırma hatası:', error);
        showErrorMessage('Grup resmi kaldırılırken hata oluştu!');
    } finally {
        removeBtn.innerHTML = originalText;
        removeBtn.disabled = false;
    }
}

// Grubu paylaş
async function shareGroup() {
    try {
        // Grup adını al
        const groupName = document.getElementById('groupName').value || 'Grup';

        // URL formatını oluştur
        const groupUrl = `${window.location.origin}/grup/${encodeURIComponent(window.groupid)}/`;

        // Paylaşım metnini oluştur
        const shareText = `RoTaKip ${groupName}\n${groupUrl}`;

        // Her durumda panoya kopyala
        await navigator.clipboard.writeText(shareText);

        // Web Share API'yi de dene (eğer varsa)
        if (navigator.share) {
            try {
                await navigator.share({
                    title: `RoTaKip ${groupName}`,
                    text: shareText, // Tam metni paylaş
                });
                showSuccessMessage('Grup davet linki panoya kopyalandı!');
            } catch (shareError) {
                // Web Share API iptal edilirse sadece panoya kopyalama mesajı göster
                showSuccessMessage('Grup davet linki panoya kopyalandı!');
            }
        } else {
            // Web Share API yoksa sadece panoya kopyalama mesajı göster
            showSuccessMessage('Grup davet linki panoya kopyalandı!');
        }

    } catch (error) {
        console.error('Paylaşım hatası:', error);
        showErrorMessage('Link kopyalanamadı. Lütfen manuel olarak kopyalayın.');
    }
}

// Grubu sil
async function deleteGroup() {
    // Admin kontrolü
    if (!LocalStorageManager.isAdmin()) {
        showErrorMessage('Bu işlem için admin yetkisi gereklidir!');
        return;
    }

    if (!window.groupid) {
        showErrorMessage('Grup ID bulunamadı!');
        return;
    }

    const groupName = document.getElementById('groupName').value || 'Bu grup';
    // Tarayıcının confirm() penceresi yerine okumalar-tab.js'in sayfa içi onay penceresi.
    if (typeof window.openOkumalarConfirm !== 'function') return;
    window.openOkumalarConfirm({
        title: 'Grubu sil',
        text: `"${groupName}" grubu silinsin mi? Tüm üyelikler, okuma ve alışkanlık kayıtları kalıcı olarak silinir. Bu işlem geri alınamaz.`,
        confirmLabel: 'Grubu sil',
        onConfirm: performGroupDeletion
    });
}

// Onaydan sonra grubu siler; başarısızsa false döner (onay penceresi açık kalır).
async function performGroupDeletion() {
    const deleteBtn = document.querySelector('.danger-toggle-btn');
    if (!deleteBtn) {
        showErrorMessage('Sil butonu bulunamadı!');
        return false;
    }

    const originalText = deleteBtn.innerHTML;
    deleteBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Siliniyor...';
    deleteBtn.disabled = true;

    try {
        const userInfo = LocalStorageManager.getCurrentUserInfo();
        const actorUserName = userInfo?.userName || null;
        const deviceInfo = {
            userAgent: navigator.userAgent,
            screenWidth: window.screen.width,
            screenHeight: window.screen.height
        };

        const response = await fetch(`/api/delete-group/${window.groupid}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                userName: actorUserName || null,
                deviceInfo
            })
        });

        if (response.ok) {
            showSuccessMessage('Grup başarıyla silindi!');

            // Yeni sistem ile çıkış yap
            LocalStorageManager.logoutUser();

            setTimeout(() => {
                window.location.href = '/sayfam';
            }, 1500);
            return true;
        }
        let errorData;
        try {
            errorData = await response.json();
        } catch (_parseError) {
            errorData = { message: `HTTP ${response.status}: ${response.statusText}` };
        }
        throw new Error(errorData.message || errorData.error || 'Grup silinemedi');
    } catch (error) {
        console.error('Grup silme hatası:', error);
        showErrorMessage('Grup silinirken hata oluştu: ' + error.message);
        deleteBtn.innerHTML = originalText;
        deleteBtn.disabled = false;
        return false;
    }
}

window.syncGroupManagementVisibility = function syncGroupManagementVisibility() {
    const managementRoot = document.querySelector('.main-area');
    if (!managementRoot) return;

    const isAdmin = LocalStorageManager.isAdmin();
    // Düzen (flex / web'de bölüm ızgarasına karışan contents) CSS'ten gelir; satır içi yalnız gizlemek için.
    managementRoot.style.display = isAdmin ? '' : 'none';

    if (typeof window.syncReadingEditModeBarVisibility === 'function') {
        window.syncReadingEditModeBarVisibility();
    }
    if (!isAdmin) return;

    renderUserList();
    loadGroupSettings();
    window.renderOkumalarManage?.();
};

// Event listener'ları shell fragmenti sonradan eklendiğinde de bağla.
window.initializeGroupManagement = function initializeGroupManagement() {
    const managementRoot = document.querySelector('.main-area');
    if (!managementRoot) return;
    window.syncGroupManagementVisibility();
    if (managementRoot.dataset.managementBound === 'true') return;
    managementRoot.dataset.managementBound = 'true';
    // Grup ayarları butonları
    const saveGroupBtn = document.querySelector('.save-group-btn');
    const changeImageBtn = document.querySelector('.change-image-btn');
    const removeImageBtn = document.querySelector('.group-image-remove-btn');
    const deleteGroupBtn = document.querySelector('.danger-toggle-btn');
    const groupImageInput = document.getElementById('groupImage');

    if (saveGroupBtn) {
        saveGroupBtn.addEventListener('click', saveGroupSettings);
    }

    if (changeImageBtn) {
        changeImageBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            groupImageInput.click();
        });
    }

    if (groupImageInput) {
        groupImageInput.addEventListener('change', changeGroupImage);
    }

    if (removeImageBtn) {
        removeImageBtn.addEventListener('click', removeGroupImage);
    }

    const shareGroupBtn = document.querySelector('.share-group-btn');
    if (shareGroupBtn) {
        shareGroupBtn.addEventListener('click', shareGroup);
    }

    if (deleteGroupBtn) {
        deleteGroupBtn.addEventListener('click', function (e) {
            e.preventDefault();
            deleteGroup();
        });
    }

    // Görünürlük değiştiğinde ikonu güncelle
    const groupVisibilitySelect = document.getElementById('groupVisibility');
    if (groupVisibilitySelect) {
        groupVisibilitySelect.addEventListener('change', function () {
            updateVisibilityIcon(this.value);
            updateGroupSettingsDirtyState();
        });
    }

    // Otomatik okumadı seçimi değiştiğinde ikonu güncelle
    const autoMarkUnreadSelectEl = document.getElementById('autoMarkUnreadSelect');
    if (autoMarkUnreadSelectEl) {
        autoMarkUnreadSelectEl.addEventListener('change', function () {
            updateAutoMarkUnreadIcon(this.value);
            scheduleAutomationSettingsSave('autoMarkUnread');
        });
    }

    const inactiveMemberActionSelectEl = document.getElementById('inactiveMemberActionSelect');
    if (inactiveMemberActionSelectEl) {
        inactiveMemberActionSelectEl.addEventListener('change', function () {
            updateInactiveMemberActionIcon(this.value);
            scheduleAutomationSettingsSave('inactiveMemberAction');
        });
    }

    const groupAmountTypeSelectEl = document.getElementById('groupAmountTypeSelect');
    if (groupAmountTypeSelectEl) {
        groupAmountTypeSelectEl.addEventListener('change', function () {
            const nextAmountType = this.value;
            groupAmountTypeSaveQueue = groupAmountTypeSaveQueue.then(function () {
                const previousAmountType = typeof window.getCurrentAmountType === 'function'
                    ? window.getCurrentAmountType()
                    : 'sayfa';
                return saveGroupAmountType(nextAmountType, previousAmountType);
            });
        });
    }

    const readingEditPolicySelectEl = document.getElementById('readingEditPolicySelect');
    if (readingEditPolicySelectEl) {
        readingEditPolicySelectEl.addEventListener('change', function () {
            const nextPolicy = this.value;
            readingEditPolicySaveQueue = readingEditPolicySaveQueue.then(function () {
                const previousPolicy = typeof window.getCurrentReadingEditPolicy === 'function'
                    ? window.getCurrentReadingEditPolicy()
                    : 'all';
                return saveReadingEditPolicy(nextPolicy, previousPolicy);
            });
        });
    }

    // Karakter sınırı kontrolü event listener'ları
    const groupNameInput = document.getElementById('groupName');
    const groupDescriptionInput = document.getElementById('groupDescription');

    if (groupNameInput) {
        groupNameInput.addEventListener('input', function (event) {
            checkCharacterLimit(event);
            updateGroupSettingsDirtyState();
        });
    }

    if (groupDescriptionInput) {
        groupDescriptionInput.addEventListener('input', function (event) {
            checkCharacterLimit(event);
            updateGroupSettingsDirtyState();
        });
    }

    // Modal dışına tıklandığında kapat
    const readyImagesModal = document.getElementById('readyImagesModal');
    if (readyImagesModal) {
        readyImagesModal.addEventListener('click', function (e) {
            if (e.target === readyImagesModal) {
                toggleReadyImagesModal();
            }
        });
    }

    // ESC tuşu ile modal'ı kapat
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            const modal = document.getElementById('readyImagesModal');
            if (modal && modal.classList.contains('show')) {
                toggleReadyImagesModal();
            }
        }
    });

};

if (!document.body.classList.contains('app-shell-body')) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', window.initializeGroupManagement, { once: true });
    } else {
        window.initializeGroupManagement();
    }
}

// Katılma isteklerini yükle
async function loadJoinRequests() {
    try {
        const groupId = window.groupid;
        if (!groupId) return;

        const response = await fetch(`/api/join-requests/${groupId}`);
        if (!response.ok) {
            throw new Error('Katılma istekleri yüklenemedi');
        }

        const data = await response.json();
        displayJoinRequests(data.requests);

    } catch (error) {
        console.error('Katılma istekleri yükleme hatası:', error);
    }
}

// Katılma isteklerini görüntüle
function displayJoinRequests(requests) {
    const joinRequestsList = document.getElementById('joinRequestsList');

    if (!requests || requests.length === 0) {
        joinRequestsList.innerHTML = '<div class="no-join-requests"><i class="fa-solid fa-exclamation-circle"></i> Gruba katılma isteği bulunmamakta.</div>';
        return;
    }

    joinRequestsList.innerHTML = requests.map(request => {
        const requestDate = new Date(request.createdAt).toLocaleDateString('tr-TR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });

        return `
            <div class="join-request-item" data-request-id="${request._id}">
                <img src="${window.escapeHtml(window.safeImageSrc(request.profileImage))}"
                     alt="${window.escapeHtml(request.userName)}"
                     class="join-request-avatar ${window.photoFadeClass(window.safeImageSrc(request.profileImage))}"
                     decoding="async"
                     onerror="this.src='/images/default.png'">
                <div class="join-request-info">
                    <div class="join-request-name">${window.escapeHtml(request.name)}</div>
                    <div class="join-request-date">${requestDate}</div>
                </div>
                <div class="join-request-actions">
                    <button class="join-request-btn reject" onclick="rejectJoinRequest('${request._id}')">
                            <i class="fa-solid fa-times"></i>
                            Reddet
                        </button>
                    <button class="join-request-btn accept" onclick="acceptJoinRequest('${request._id}')">
                        <i class="fa-solid fa-check"></i>
                        Kabul Et
                    </button>
                    
                </div>
            </div>
        `;
    }).join('');
}

// Katılma isteğini kabul et
async function acceptJoinRequest(requestId) {
    // Katılma isteği kabul etme işlemini logla
    if (typeof logUnauthorizedAccess === 'function') {
        logUnauthorizedAccess('Katılma isteği kabul etme');
    }

    try {
        const response = await fetch(`/api/accept-join-request/${requestId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Katılma isteği kabul edilemedi');
        }

        const data = await response.json();

        // Başarı mesajı göster
        showSuccessMessage(data.message);

        // İsteği listeden kaldır
        const requestItem = document.querySelector(`[data-request-id="${requestId}"]`);
        if (requestItem) {
            requestItem.remove();
        }

        // GlobalDataStore'u güncelle ve render işlemlerini bekle
        if (window.globalDataStore && data.user) {
            // Yeni kullanıcıyı users array'ine ekle
            window.globalDataStore.users.push(data.user);
            // Index'leri yeniden oluştur
            window.globalDataStore._rebuildIndexes();
            // En uzun serileri yeniden hesapla
            await window.globalDataStore._buildLongestStreaks();

            // GlobalDataStore güncellendikten SONRA tüm alanları yenile
            renderUserList();
            loadTrackerTable();
            loadUserCards();
            loadReadingStats();
            renderLongestSeries();
            if (window.updateMonthlyCalendarUsers) window.updateMonthlyCalendarUsers();
        }

        // Eğer hiç istek kalmadıysa mesaj göster
        const remainingRequests = document.querySelectorAll('.join-request-item');
        if (remainingRequests.length === 0) {
            const joinRequestsList = document.getElementById('joinRequestsList');
            joinRequestsList.innerHTML = '<div class="no-join-requests"><i class="fa-solid fa-exclamation-circle"></i> Gruba katılma isteği bulunmamakta.</div>';
        }

    } catch (error) {
        console.error('Katılma isteği kabul etme hatası:', error);
        showNotification('Katılma isteği kabul edilirken hata oluştu', 'error');
    }
}

// Katılma isteğini reddet
async function rejectJoinRequest(requestId) {
    const confirmed = await askManagementConfirm({
        title: 'İsteği reddet',
        text: 'Bu katılma isteği reddedilsin mi?',
        confirmLabel: 'Reddet'
    });
    if (!confirmed) return;

    // Katılma isteği reddetme işlemini logla
    if (typeof logUnauthorizedAccess === 'function') {
        logUnauthorizedAccess('Katılma isteği reddetme');
    }

    try {
        const response = await fetch(`/api/reject-join-request/${requestId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Katılma isteği reddedilemedi');
        }

        const data = await response.json();

        // Başarı mesajı göster
        showSuccessMessage(data.message);

        // İsteği listeden kaldır
        const requestItem = document.querySelector(`[data-request-id="${requestId}"]`);
        if (requestItem) {
            requestItem.remove();
        }

        // Eğer hiç istek kalmadıysa mesaj göster
        const remainingRequests = document.querySelectorAll('.join-request-item');
        if (remainingRequests.length === 0) {
            const joinRequestsList = document.getElementById('joinRequestsList');
            joinRequestsList.innerHTML = '<div class="no-join-requests"><i class="fa-solid fa-exclamation-circle"></i> Gruba katılma isteği bulunmamakta.</div>';
        }

    } catch (error) {
        console.error('Katılma isteği reddetme hatası:', error);
        showErrorMessage('Katılma isteği reddedilirken hata oluştu');
    }
}

// Bildirim gösterme fonksiyonu (kuyruk sistemi ile)
function showNotification(message, type = 'info') {
    // Mesajı kuyruğa ekle
    messageQueue.push({ message, type });

    // Eğer şu anda mesaj gösterilmiyorsa, kuyruktan mesaj göster
    if (!isShowingMessage) {
        processMessageQueue();
    }
}

// ==================== Grup sayfası: hesap köprüsü ====================
// Kimlik kişisel hesaptadır: giriş shared/auth-gate.js'te; profil, ayarlar, çıkış ve hesabı silme
// Sayfam'dadır (features/sayfam/sayfam.js); gruba katılma paneli shared/group-membership.js'tedir.
// Bu dosya grup sayfasındaki giriş noktalarını bu akışlara bağlar: kapaktaki grup adı
// (#secretAdminLogin), misafir kartındaki "Gruba katıl" (openGroupJoin) ve Bugün'deki profil düğmesi
// (showAdminInfoPanel). shell-router.js grup arayüzü her kurulduğunda initializeAdminModal'ı çağırır.
(function () {
    function navigate(path) {
        if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(path);
        else window.location.href = path;
    }

    function currentGroup() {
        return window.currentGroupData && window.currentGroupData.groupId === window.groupid
            ? window.currentGroupData
            : { groupId: window.groupid };
    }

    function isGroupMember() {
        return typeof LocalStorageManager !== 'undefined' && LocalStorageManager.isUserLoggedIn();
    }

    // Girişsiz: giriş kapısı; girişli: durumuna göre katılma isteği / daveti kabul / linkle katılma paneli.
    window.openGroupJoin = function openGroupJoin() {
        if (!window.RoTaKipAccount?.isSignedIn?.()) {
            window.RoTaKipAuthGate?.open();
            return;
        }
        window.RoTaKipGroupMembership?.openJoin(currentGroup());
    };
    window.openGroupLogin = window.openGroupJoin;

    // Kişisel profil ve istatistikler Sayfam'dadır.
    window.showAdminInfoPanel = function showAdminInfoPanel() {
        navigate('/sayfam');
    };

    window.initializeAdminModal = function initializeAdminModal() {
        const title = document.getElementById('secretAdminLogin');
        if (!title || title.dataset.accountBound === 'true') return;
        title.dataset.accountBound = 'true';
        const open = () => (isGroupMember() ? window.showAdminInfoPanel() : window.openGroupJoin());
        title.addEventListener('click', open);
        title.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            open();
        });
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', window.initializeAdminModal, { once: true });
    } else {
        window.initializeAdminModal();
    }
})();

// ==================== Kişisel hesap (istemci katmanı) ====================
// Oturumdaki hesabı (/api/account/me) tutar ve hesap işlemlerini tek yerden yapar:
//   window.RoTaKipAccount.ready            → ilk kontrol bitince çözülen promise
//   window.RoTaKipAccount.current()        → { status, account, groups }
//       status: 'unknown' | 'signed-in' | 'signed-out' | 'offline' (internet yok; son bilinen hesap kullanılır)
//   window.RoTaKipAccount.refresh() / login / register / googleLogin / logout / updateProfile / …
// Hesap değişince (giriş, çıkış, başka hesaba geçiş, profil güncellemesi) `rotakip:account-changed`
// olayı { account, previousId } ile yayınlanır. Son bilinen hesabın yalnız görünen bilgileri
// localStorage `rotakip:account` anahtarında saklanır (Sayfam'ın anında çizilmesi ve internetsiz açılış için);
// çıkışta silinir.
(function () {
    if (window.RoTaKipAccount) return;

    const CACHE_KEY = 'rotakip:account';
    let state = { status: 'unknown', account: null, groups: [] };
    // app-shell.html'in erken başlattığı istek bu süreden eskiyse kullanılmaz (group-context.js ile aynı).
    const EARLY_REQUEST_MAX_AGE_MS = 30 * 1000;
    let refreshPromise = null;
    let authChangedTimer = null;

    function readCache() {
        try {
            const raw = window.localStorage.getItem(CACHE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            return parsed && parsed.account && parsed.account._id ? parsed : null;
        } catch (_error) {
            return null;
        }
    }

    function writeCache(account, groups) {
        try {
            if (account) window.localStorage.setItem(CACHE_KEY, JSON.stringify({ account, groups: groups || [] }));
            else window.localStorage.removeItem(CACHE_KEY);
        } catch (_error) {
            // Gizli mod / kota: önbellek olmadan da çalışır.
        }
    }

    function snapshot() {
        return { status: state.status, account: state.account, groups: state.groups.slice() };
    }

    function setState(status, account, groups) {
        const previousId = state.account ? state.account._id : null;
        const previousJson = JSON.stringify([state.status, state.account, state.groups]);
        state = { status, account: account || null, groups: Array.isArray(groups) ? groups : [] };
        if (status !== 'offline') writeCache(state.account, state.groups);
        if (JSON.stringify([state.status, state.account, state.groups]) === previousJson) return;
        const nextId = state.account ? state.account._id : null;
        window.dispatchEvent(new CustomEvent('rotakip:account-changed', {
            detail: { account: state.account, groups: state.groups, previousId, switched: previousId !== nextId }
        }));
    }

    // app-shell.html hesap isteğini bu paket inmeden başlatır; yanıt gövdesi tek kez okunabildiği için bir kez devralınır.
    function takeEarlyRequest() {
        const early = window.__rotakipEarlyAccountRequest;
        window.__rotakipEarlyAccountRequest = null;
        if (!early || Date.now() - early.startedAt > EARLY_REQUEST_MAX_AGE_MS) return null;
        return early.request;
    }

    async function request(method, url, body, startedRequest = null) {
        const options = { method, headers: { Accept: 'application/json' }, cache: 'no-store' };
        if (body instanceof FormData) {
            options.body = body;
        } else if (body !== undefined) {
            options.headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(body);
        }
        let response;
        try {
            response = await (startedRequest || fetch(url, options));
        } catch (error) {
            // status'suz hata = sunucuya ulaşılamadı (refresh bunu 'offline' sayar).
            throw new Error('İnternet bağlantısı yok. Bağlanınca tekrar deneyin.', { cause: error });
        }
        let data = {};
        try {
            data = await response.json();
        } catch (_error) {
            data = {};
        }
        if (!response.ok) {
            const error = new Error(data.error || data.message || 'İşlem tamamlanamadı');
            error.status = response.status;
            error.code = data.code || null;
            error.data = data;
            throw error;
        }
        return data;
    }

    function applyAccountResponse(data) {
        if (data && Object.prototype.hasOwnProperty.call(data, 'account')) {
            const groups = Array.isArray(data.groups) ? data.groups : state.groups;
            setState(data.account ? 'signed-in' : 'signed-out', data.account, data.account ? groups : []);
        }
        return data;
    }

    function refresh() {
        if (refreshPromise) return refreshPromise;
        refreshPromise = request('GET', '/api/account/me', undefined, takeEarlyRequest())
            .then(applyAccountResponse)
            .then(() => snapshot())
            .catch(error => {
                // İnternet yok ya da sunucuya ulaşılamadı: bu cihazda giriş yapılmış hesap (önbellek) varsa onunla
                // devam edilir; yoksa account null kalır ve giriş kapısı açılır (auth-gate.js isSignedOut).
                if (!error.status) {
                    const cached = readCache();
                    setState('offline', cached ? cached.account : null, cached ? cached.groups : []);
                } else {
                    console.warn('Hesap bilgisi alınamadı:', error);
                }
                return snapshot();
            })
            .finally(() => {
                refreshPromise = null;
            });
        return refreshPromise;
    }

    async function login(loginValue, password) {
        return applyAccountResponse(await request('POST', '/api/account/login', { login: loginValue, password }));
    }

    async function register({ name, username, password, consent }) {
        return applyAccountResponse(await request('POST', '/api/account/register', { name, username, password, consent }));
    }

    // Google kimliğiyle giriş; `intent: 'link'` girişli hesaba Google bağlar.
    async function googleLogin(credential, intent) {
        const data = await request('POST', '/api/account/google', { credential, intent: intent || undefined });
        await refresh();
        return data;
    }

    async function logout() {
        try {
            await request('POST', '/api/account/logout');
        } finally {
            setState('signed-out', null, []);
        }
    }

    async function updateProfile(fields) {
        return applyAccountResponse(await request('PUT', '/api/account/profile', fields));
    }

    async function changePassword(currentPassword, newPassword) {
        return request('PUT', '/api/account/password', { currentPassword, newPassword });
    }

    async function setAvatar(avatarPath) {
        await request('PUT', '/api/account/avatar', { avatarPath });
        return refresh();
    }

    async function uploadProfileImage(file) {
        const formData = new FormData();
        formData.append('profileImage', file);
        await request('POST', '/api/account/profile-image', formData);
        return refresh();
    }

    async function removeProfileImage() {
        await request('DELETE', '/api/account/profile-image');
        return refresh();
    }

    async function checkUsername(username) {
        return request('GET', `/api/account/username-available?u=${encodeURIComponent(username)}`);
    }

    async function deletionCheck() {
        return request('GET', '/api/account/deletion-check');
    }

    async function deleteAccount(confirmation) {
        const data = await request('DELETE', '/api/account', confirmation);
        setState('signed-out', null, []);
        return data;
    }

    // Grup sayfasındaki eski giriş/çıkış (group-bootstrap) bu olayı yayınlar; hesap yeniden okunur.
    window.addEventListener('rotakip:auth-changed', () => {
        window.clearTimeout(authChangedTimer);
        authChangedTimer = window.setTimeout(refresh, 150);
    });

    // İnternet geri gelince hesap yeniden okunur: oturum sunucuda açıksa giriş kapısı kendiliğinden kapanır.
    window.addEventListener('online', () => {
        if (state.status === 'offline') refresh();
    });

    const cached = readCache();
    if (cached) state = { status: 'unknown', account: cached.account, groups: cached.groups || [] };

    window.RoTaKipAccount = {
        ready: refresh(),
        current: snapshot,
        isSignedIn: () => Boolean(state.account) && state.status !== 'signed-out',
        refresh,
        login,
        register,
        googleLogin,
        logout,
        updateProfile,
        changePassword,
        setAvatar,
        uploadProfileImage,
        removeProfileImage,
        checkUsername,
        deletionCheck,
        deleteAccount
    };
})();

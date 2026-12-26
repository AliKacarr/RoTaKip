// ==================== Giriş kapısı ====================
// Site ve uygulama girişlidir: oturum yoksa her sekmenin üstünde tam ekran giriş/kayıt katmanı açılır
// (Google ile devam et, kullanıcı adı/e-posta + şifre, hesap oluştur). Kapatılamaz; Android'de geri tuşu
// uygulamayı arka plana alır (`data-back-minimizes`, native-app.js).
// Misafir modu (App Store 5.1.1(v)): kapının altındaki "Misafir olarak devam et" kapıyı kapatır ve
// `localStorage` `rotakip:guest` işaretini koyar; misafir hesapsız bölümleri (Tesbihat, Tefekkür, Videolar,
// Kitaplık) girişsiz gezer. Hesaba bağlı bölümler (Sayfam, Gruplar, grup sayfası) kapıyı yine açar; o zaman
// düğme "Vazgeç" olur (Android geri tuşu da aynı işi görür). Giriş yapılınca işaret silinir; çıkışta kapı yeniden açılır.
// Kayıt bırakan işlemler (makale/tefekkür kaydetme, video beğenme/kaydetme, abonelik, yorum…) misafirde
// `requireAccount('Makale kaydetmek')` ile kapıyı o işleme özel açıklama ve "Vazgeç" düğmesiyle açar.
// İstisna — paylaşılan tek içerik: `/kitaplik?makale=`, `/videolar?izle=`, `/videolar?bolum=shorts&v=`
// girişsiz açılır; altta "Devam etmek için giriş yap" çubuğu durur.
// İnternet yokken (hesap okunamadı) kimse kilitlenmez.
//   window.RoTaKipAuthGate.blocksNavigation(url) → shell-router her gezinmede sorar (true: gezinme durdu, kapı açıldı)
//   window.RoTaKipAuthGate.checkCurrentPage()    → ilk açılıştan sonra
//   window.RoTaKipAuthGate.open({ returnTo })
//   window.RoTaKipAuthGate.requireAccount(eylem) → girişliyse true; değilse kapı açılır, false
(function () {
    if (window.RoTaKipAuthGate) return;
    const accountApi = window.RoTaKipAccount;
    if (!accountApi) return;

    const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
    const PRIVACY_URL = '/politikalar/gizlilik-politikasi.html';
    const COOKIE_POLICY_URL = '/politikalar/cerez-politikasi.html';
    const GUEST_KEY = 'rotakip:guest';
    // Misafir hesaba bağlı bir sayfada kapıdan vazgeçerse buraya gider.
    const GUEST_HOME = '/tesbihat';
    const DEFAULT_LEAD = 'Günlük alışkanlıklarınızı takip edin. Tesbihat, Tefekkür, Videolar ve Kitaplık’a tek yerden erişin.';
    const ACCOUNT_LEAD = 'Sayfam, gruplar ve okuma takibi hesabınızla çalışır. Giriş yapın ya da ücretsiz hesap oluşturun.';

    let gate = null;
    let bar = null;
    let returnTo = null;
    // Kapı bir işlem için açıldı (requireAccount): açıklama işleme özeldir, "Vazgeç" yalnız kapatır.
    let actionLead = '';
    let googleConfigPromise = null;
    let gisScriptPromise = null;
    let usernameCheckTimer = null;
    let usernameCheckSequence = 0;
    // Kapıdan giriş sürerken hesap olayı kapıyı kendiliğinden kapatmasın (Google'da kullanıcı adı adımı gelecek).
    let signingIn = false;

    function isSharedContentUrl(url) {
        const path = url.pathname.replace(/\/+$/, '');
        const params = url.searchParams;
        if (path === '/kitaplik' && params.has('makale')) return true;
        if (path === '/videolar' && (params.has('izle') || (params.get('bolum') === 'shorts' && params.has('v')))) return true;
        return false;
    }

    // Hesap olmadan anlamı olmayan bölümler: Sayfam, grup dizini, grup sayfası (ve eski grup adresi).
    function isAccountUrl(url) {
        const path = url.pathname.replace(/\/+$/, '');
        return path === '/sayfam' || path === '/gruplar' || /^\/grup\//.test(`${path}/`) || path.startsWith('/groupid=');
    }

    function isGuest() {
        try {
            return window.localStorage.getItem(GUEST_KEY) === '1';
        } catch (_error) {
            return false;
        }
    }

    function hasAcceptedCookies() {
        try {
            return window.localStorage.getItem('cookieConsent') === 'accepted';
        } catch (_error) {
            return false;
        }
    }

    function setGuest(value) {
        try {
            if (value) window.localStorage.setItem(GUEST_KEY, '1');
            else window.localStorage.removeItem(GUEST_KEY);
        } catch (_error) { /* localStorage kapalıysa misafirlik bu oturumla sınırlı kalır */ }
    }

    // Girişsiz açılabilen adres: paylaşılan tek içerik ya da misafirin gezdiği hesapsız bölüm.
    function canBrowseSignedOut(url) {
        return isSharedContentUrl(url) || (isGuest() && !isAccountUrl(url));
    }

    // Bilinen bir hesap yoksa giriş yapılmamış sayılır: internetsiz açılışta ('offline') yalnız bu cihazda
    // daha önce giriş yapılmış hesap (önbellek) kapıyı geçirir; hiç giriş yapılmamışsa kapı açılır.
    function isSignedOut() {
        const current = accountApi.current();
        return current.status === 'signed-out' || !current.account;
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    // ---------- Google ----------
    function loadGoogleConfig() {
        if (!googleConfigPromise) {
            googleConfigPromise = fetch('/api/auth/google/config', { cache: 'no-store' })
                .then(response => (response.ok ? response.json() : null))
                .then(data => (data && data.success && data.clientId ? data.clientId : null))
                .catch(() => null);
        }
        return googleConfigPromise;
    }

    function loadGisScript() {
        if (window.google?.accounts?.id) return Promise.resolve();
        if (!gisScriptPromise) {
            gisScriptPromise = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = GIS_SCRIPT_URL;
                script.async = true;
                script.onload = () => resolve();
                script.onerror = () => {
                    gisScriptPromise = null;
                    reject(new Error('Google girişi yüklenemedi'));
                };
                document.head.appendChild(script);
            });
        }
        return gisScriptPromise;
    }

    async function finishGoogle(credential) {
        setBusy(true);
        showError('');
        try {
            const data = await accountApi.googleLogin(credential);
            notifyEntered();
            if (data.account?.usernamePending) {
                showUsernameStep(data.account.username);
                return;
            }
            onSignedIn();
        } catch (error) {
            showError(error.message || 'Google ile giriş yapılamadı');
        } finally {
            setBusy(false);
        }
    }

    // Google düğmesini kapsayıcıya kurar; kimlik gelince onCredential(idToken) çağrılır.
    // Google yapılandırılmamışsa ya da yüklenemezse false döner.
    async function setupGoogle(container, onCredential = finishGoogle, onError = message => showError(message, container)) {
        const clientId = await loadGoogleConfig();
        if (!clientId) {
            container.closest('.auth-gate-google-area')?.setAttribute('hidden', '');
            return false;
        }
        if (window.isNativeApp?.()) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'auth-gate-google-native';
            button.innerHTML = '<span class="auth-gate-google-logo" aria-hidden="true"></span><span>Google ile devam et</span>';
            button.addEventListener('click', async () => {
                onError('');
                try {
                    const idToken = await window.rotakipGoogleSignIn(clientId);
                    if (!idToken) {
                        onError('Google ile giriş için uygulamanın yeni sürümünü yükleyin.');
                        return;
                    }
                    await onCredential(idToken);
                } catch (error) {
                    // Kullanıcı hesap seçiciyi kapattıysa sessiz kalınır.
                    if (!/cancel|iptal/i.test(String(error?.message || error))) {
                        onError('Google ile giriş yapılamadı. Tekrar deneyin.');
                    }
                }
            });
            container.appendChild(button);
            return true;
        }
        try {
            await loadGisScript();
            window.google.accounts.id.initialize({
                client_id: clientId,
                callback: response => onCredential(response.credential),
                auto_select: false,
                cancel_on_tap_outside: true
            });
            const width = Math.max(220, Math.min(400, Math.round(container.getBoundingClientRect().width || 320)));
            window.google.accounts.id.renderButton(container, {
                theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'tr', width
            });
            return true;
        } catch (_error) {
            container.closest('.auth-gate-google-area')?.setAttribute('hidden', '');
            return false;
        }
    }

    // ---------- Kapı ----------
    function buildGate() {
        const element = document.createElement('div');
        element.className = 'auth-gate';
        element.setAttribute('role', 'dialog');
        element.setAttribute('aria-modal', 'true');
        element.setAttribute('aria-labelledby', 'authGateTitle');
        element.dataset.backMinimizes = 'true';
        element.dataset.blocksPageHints = 'true';
        element.hidden = true;
        element.innerHTML = `
            <div class="auth-gate-card">
                <div class="auth-gate-brand" aria-hidden="true">
                    <img src="/images/favicon-crescent.webp" alt="" width="64" height="64">
                </div>
                <section class="auth-gate-step" data-step="main">
                    <h2 id="authGateTitle" class="auth-gate-title">RoTaKip'e Hoş Geldiniz</h2>
                    <p class="auth-gate-lead" data-gate-lead>${DEFAULT_LEAD}</p>
                    <div class="auth-gate-google-area">
                        <div class="auth-gate-google"></div>
                        <div class="auth-gate-divider"><span>veya</span></div>
                    </div>
                    <div class="auth-gate-tabs" role="tablist">
                        <button type="button" class="auth-gate-tab is-active" role="tab" aria-selected="true" data-tab="login">Giriş yap</button>
                        <button type="button" class="auth-gate-tab" role="tab" aria-selected="false" data-tab="register">Hesap oluştur</button>
                    </div>
                    <form class="auth-gate-form" data-form="login" novalidate>
                        <label class="auth-gate-field">
                            <span>Kullanıcı adı veya e-posta</span>
                            <input type="text" name="login" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="80" required>
                        </label>
                        <label class="auth-gate-field">
                            <span>Şifre</span>
                            <span class="auth-gate-password">
                                <input type="password" name="password" autocomplete="current-password" maxlength="72" required>
                                <button type="button" class="auth-gate-reveal" aria-label="Şifreyi göster"><i class="fa-regular fa-eye" aria-hidden="true"></i></button>
                            </span>
                        </label>
                        <label class="auth-gate-consent auth-gate-cookies">
                            <input type="checkbox" data-gate-cookies>
                            <span>Analiz çerezlerinin kullanılmasına izin veriyorum. (İsteğe bağlı)</span>
                        </label>
                        <button type="submit" class="auth-gate-submit">Giriş yap</button>
                    </form>
                    <form class="auth-gate-form" data-form="register" novalidate hidden>
                        <label class="auth-gate-field">
                            <span>Adınız</span>
                            <input type="text" name="name" autocomplete="name" maxlength="40" required>
                        </label>
                        <label class="auth-gate-field">
                            <span>Kullanıcı adı</span>
                            <span class="auth-gate-password">
                                <input type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" required>
                                <i class="fa-solid fa-circle-check auth-gate-valid" aria-label="Kullanıcı adı uygun" role="img" hidden></i>
                            </span>
                            <small class="auth-gate-hint" data-username-status hidden></small>
                        </label>
                        <label class="auth-gate-field">
                            <span>Şifre</span>
                            <span class="auth-gate-password">
                                <input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="72" required>
                                <i class="fa-solid fa-circle-check auth-gate-valid auth-gate-valid-beside" aria-label="Şifre uygun" role="img" hidden></i>
                                <button type="button" class="auth-gate-reveal" aria-label="Şifreyi göster"><i class="fa-regular fa-eye" aria-hidden="true"></i></button>
                            </span>
                            <small class="auth-gate-hint" data-password-status hidden></small>
                        </label>
                        <label class="auth-gate-consent">
                            <input type="checkbox" name="consent">
                            <span><a href="${PRIVACY_URL}" target="_blank" rel="noopener">Gizlilik Politikası</a>'nı ve kişisel verilerimin işlenmesine ilişkin aydınlatma metnini okudum.</span>
                        </label>
                        <button type="submit" class="auth-gate-submit">Hesap oluştur</button>
                    </form>
                    <p class="auth-gate-legal">
                        <a href="${PRIVACY_URL}" target="_blank" rel="noopener">Gizlilik Politikası</a>
                        <span aria-hidden="true">·</span>
                        <a href="${COOKIE_POLICY_URL}" target="_blank" rel="noopener">Çerez Politikası</a>
                        <span aria-hidden="true">·</span>
                        <a href="/politikalar/hakkimizda.html" target="_blank" rel="noopener">Hakkımızda</a>
                    </p>
                </section>
                <section class="auth-gate-step" data-step="username" hidden>
                    <h2 class="auth-gate-title">Kullanıcı adını belirle</h2>
                    <p class="auth-gate-lead">Bu ad hesabınıza giriş yapmanızı ve başkalarının sizi davet için bulmasını sağlar. İstediğiniz zaman Sayfam'dan değiştirebilirsiniz.</p>
                    <form class="auth-gate-form" data-form="username" novalidate>
                        <label class="auth-gate-field">
                            <span>Kullanıcı adı</span>
                            <span class="auth-gate-password">
                                <input type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" required>
                                <i class="fa-solid fa-circle-check auth-gate-valid" aria-label="Kullanıcı adı uygun" role="img" hidden></i>
                            </span>
                            <small class="auth-gate-hint" data-username-status hidden></small>
                        </label>
                        <button type="submit" class="auth-gate-submit">Devam et</button>
                    </form>
                </section>
                <button type="button" class="auth-gate-dismiss">Misafir olarak devam et</button>
            </div>`;

        element.querySelectorAll('.auth-gate-tab').forEach(tab => {
            tab.addEventListener('click', () => selectTab(tab.dataset.tab));
        });
        element.querySelectorAll('.auth-gate-reveal').forEach(button => {
            button.addEventListener('click', () => {
                const input = button.parentElement.querySelector('input');
                const show = input.type === 'password';
                input.type = show ? 'text' : 'password';
                button.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster');
                button.innerHTML = `<i class="fa-regular ${show ? 'fa-eye-slash' : 'fa-eye'}" aria-hidden="true"></i>`;
            });
        });
        element.querySelector('[data-form="login"]').addEventListener('submit', onLoginSubmit);
        const registerForm = element.querySelector('[data-form="register"]');
        registerForm.addEventListener('submit', onRegisterSubmit);
        registerForm.elements.username.addEventListener('input', event => scheduleUsernameCheck(event.target));
        const usernameForm = element.querySelector('[data-form="username"]');
        registerForm.elements.password.addEventListener('input', event => {
            const status = event.target.closest('.auth-gate-field').querySelector('[data-password-status]');
            const tooShort = event.target.value.length > 0 && event.target.value.length < 8;
            status.hidden = !tooShort;
            status.textContent = tooShort ? 'Şifre en az 8 karakter olmalıdır.' : '';
            status.classList.toggle('is-error', tooShort);
            event.target.parentElement.querySelector('.auth-gate-valid').hidden = event.target.value.length < 8;
        });
        // Form sıfırlanınca (kayıt sonrası) tik ve uyarılar da temizlenir.
        element.querySelectorAll('form').forEach(form => form.addEventListener('reset', () => {
            form.querySelectorAll('.auth-gate-valid, [data-username-status], [data-password-status]').forEach(node => { node.hidden = true; });
        }));
        usernameForm.addEventListener('submit', onUsernameSubmit);
        usernameForm.elements.username.addEventListener('input', event => scheduleUsernameCheck(event.target));
        // Yazmaya başlayınca eski hata silinir.
        element.addEventListener('input', () => showError(''));
        element.querySelector('.auth-gate-dismiss').addEventListener('click', continueAsGuest);
        // Kapı Esc ile kapanmaz; yalnız düğme "Vazgeç"ken (misafir ya da işlem için açıldı) Esc / Android geri tuşu vazgeçer.
        element.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            if ((isGuest() || actionLead) && !signingIn && gate.querySelector('[data-step="username"]').hidden) continueAsGuest();
        });

        document.body.appendChild(element);
        return element;
    }

    function selectTab(name) {
        if (!gate) return;
        gate.querySelectorAll('.auth-gate-tab').forEach(tab => {
            const active = tab.dataset.tab === name;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', String(active));
        });
        gate.querySelector('[data-form="login"]').hidden = name !== 'login';
        gate.querySelector('[data-form="register"]').hidden = name !== 'register';
        // Çerez tiki iki formda ortaktır: görünen formun gönder düğmesinin hemen üstüne taşınır.
        gate.querySelector(`[data-form="${name}"] .auth-gate-submit`)?.before(gate.querySelector('.auth-gate-cookies'));
        showError('');
    }

    // Hata, ilgili girdinin hemen altında gösterilir (anchor: girdi, onay kutusu ya da Google düğmesi;
    // verilmezse görünen formun gönder düğmesinin üstünde). Mesaj boşsa eski hatalar silinir.
    function showError(message, anchor) {
        if (!gate) return;
        gate.querySelectorAll('[data-field-error]').forEach(node => node.remove());
        if (!message) return;
        const error = document.createElement('small');
        error.className = 'auth-gate-hint is-error';
        error.dataset.fieldError = '';
        error.setAttribute('role', 'alert');
        error.textContent = message;
        const host = anchor?.closest('.auth-gate-field, .auth-gate-consent, .auth-gate-google-area');
        if (host?.classList.contains('auth-gate-field')) {
            host.appendChild(error);
        } else if (host) {
            host.insertAdjacentElement('afterend', error);
        } else {
            gate.querySelector('.auth-gate-form:not([hidden]) .auth-gate-submit')?.insertAdjacentElement('beforebegin', error);
        }
    }

    // Sunucu hatasını mesajın konusuna göre ilgili girdiye bağlar.
    function errorAnchor(form, message, fallback) {
        const text = String(message || '').toLocaleLowerCase('tr');
        if (form.elements.username && /kullanıcı adı|e-posta/.test(text)) return form.elements.username;
        if (form.elements.password && /şifre/.test(text)) return form.elements.password;
        if (form.elements.consent && /onay|aydınlatma/.test(text)) return form.elements.consent;
        return fallback;
    }

    function setBusy(busy) {
        signingIn = busy;
        if (!gate) return;
        gate.classList.toggle('is-busy', busy);
        gate.querySelectorAll('.auth-gate-submit').forEach(button => { button.disabled = busy; });
    }

    function scheduleUsernameCheck(input) {
        const status = input.closest('.auth-gate-field').querySelector('[data-username-status]');
        const value = input.value.trim();
        window.clearTimeout(usernameCheckTimer);
        const sequence = ++usernameCheckSequence;
        // Yazarken önceki uyarı sonuç gelene kadar yerinde kalır; yalnız alan boşalınca gizlenir.
        const valid = input.closest('.auth-gate-field').querySelector('.auth-gate-valid');
        if (!value) {
            status.classList.remove('is-error');
            status.hidden = true;
            status.textContent = '';
            valid.hidden = true;
            return;
        }
        usernameCheckTimer = window.setTimeout(async () => {
            try {
                const result = await accountApi.checkUsername(value);
                if (sequence !== usernameCheckSequence) return;
                // Uygunsa yazı yerine alanın sağında tik görünür; değilse neden kırmızı yazılır.
                valid.hidden = !result.available;
                status.hidden = Boolean(result.available);
                status.textContent = result.available ? '' : result.error;
                status.classList.toggle('is-error', !result.available);
            } catch (_error) {
                // Kontrol edilemezse gönderimde sunucu yine denetler.
            }
        }, 350);
    }

    async function onLoginSubmit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const login = form.elements.login.value.trim();
        const password = form.elements.password.value;
        if (!login) {
            showError('Kullanıcı adı ya da e-posta boş olamaz.', form.elements.login);
            return;
        }
        if (!password) {
            showError('Şifre boş olamaz.', form.elements.password);
            return;
        }
        setBusy(true);
        showError('');
        try {
            await accountApi.login(login, password);
            form.reset();
            onSignedIn();
        } catch (error) {
            showError(error.message || 'Giriş yapılamadı', errorAnchor(form, error.message, form.elements.password));
        } finally {
            setBusy(false);
        }
    }

    async function onRegisterSubmit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const name = form.elements.name.value.trim();
        const username = form.elements.username.value.trim();
        const password = form.elements.password.value;
        if (!name) {
            showError('Ad boş olamaz.', form.elements.name);
            return;
        }
        if (!username) {
            showError('Kullanıcı adı boş olamaz.', form.elements.username);
            return;
        }
        if (!password) {
            showError('Şifre boş olamaz.', form.elements.password);
            return;
        }
        if (password.length < 8) {
            showError('Şifre en az 8 karakter olmalıdır.', form.elements.password);
            return;
        }
        if (!form.elements.consent.checked) {
            showError('Devam etmek için aydınlatma metninin onaylanması gerekir.', form.elements.consent);
            return;
        }
        setBusy(true);
        showError('');
        try {
            await accountApi.register({ name, username, password, consent: true });
            form.reset();
            onSignedIn();
        } catch (error) {
            showError(error.message || 'Hesap oluşturulamadı', errorAnchor(form, error.message, form.elements.consent));
        } finally {
            setBusy(false);
        }
    }

    function showUsernameStep(suggested) {
        if (!gate) return;
        gate.querySelector('[data-step="main"]').hidden = true;
        gate.querySelector('[data-step="username"]').hidden = false;
        gate.querySelector('.auth-gate-dismiss').hidden = true;
        const input = gate.querySelector('[data-form="username"]').elements.username;
        input.value = suggested || '';
        window.setTimeout(() => input.focus({ preventScroll: true }), 50);
    }

    async function onUsernameSubmit(event) {
        event.preventDefault();
        const usernameInput = event.currentTarget.elements.username;
        const username = usernameInput.value.trim();
        if (!username) {
            showError('Kullanıcı adı boş olamaz.', usernameInput);
            return;
        }
        setBusy(true);
        showError('');
        try {
            await accountApi.updateProfile({ username });
            onSignedIn();
        } catch (error) {
            showError(error.message || 'Kullanıcı adı kaydedilemedi', usernameInput);
        } finally {
            setBusy(false);
        }
    }

    function resetSteps() {
        if (!gate) return;
        gate.querySelector('[data-step="main"]').hidden = false;
        gate.querySelector('[data-step="username"]').hidden = true;
        gate.querySelector('.auth-gate-dismiss').hidden = false;
        // Tik her açılışta boş gelir; bu cihazda zaten kabul edilmişse yeniden sorulmaz.
        const cookies = gate.querySelector('[data-gate-cookies]');
        cookies.checked = false;
        cookies.closest('.auth-gate-cookies').hidden = hasAcceptedCookies();
        selectTab('login');
    }

    // "Misafir olarak devam et" / "Vazgeç": kapı kapanır; bekleyen adres hesapsız bir bölümse oraya gidilir,
    // açık sayfa hesaba bağlıysa misafir Tesbihat'a geçer.
    function continueAsGuest() {
        if (actionLead) {
            // İşlemden vazgeçildi: kişi bulunduğu sayfada kalır.
            close();
            return;
        }
        const target = returnTo;
        const current = new URL(window.location.href);
        // Zaten misafir olan burada "Vazgeç"e basmıştır; bu kapıdan geçmek sayılmaz.
        if (!isGuest()) notifyEntered();
        setGuest(true);
        close();
        if (target && !isAccountUrl(new URL(target, window.location.origin))) {
            window.navigateRoTaKip?.(target);
        } else if (isAccountUrl(current)) {
            window.navigateRoTaKip?.(GUEST_HOME);
        }
    }

    // Düğme yazısı ve açıklama, kapının neden açıldığına göre değişir.
    function updateGuestChoice() {
        if (!gate) return;
        const target = returnTo ? new URL(returnTo, window.location.origin) : new URL(window.location.href);
        const forAccount = isAccountUrl(target);
        const guest = isGuest();
        gate.querySelector('[data-gate-lead]').textContent = actionLead || (forAccount ? ACCOUNT_LEAD : DEFAULT_LEAD);
        gate.querySelector('.auth-gate-dismiss').textContent = actionLead || (guest && forAccount) ? 'Vazgeç' : 'Misafir olarak devam et';
        // Düğme "Vazgeç"se ya da misafir seçildiyse geri tuşu uygulamayı küçültmez, kapıdan vazgeçer (Esc).
        if (guest || actionLead) delete gate.dataset.backMinimizes;
        else gate.dataset.backMinimizes = 'true';
    }

    let googleStarted = false;
    let closing = false;
    let closeTimer = 0;
    // auth-gate.css'teki opacity geçişi (0.7s) bitince kapı gizlenir.
    const CLOSE_FADE_MS = 720;

    function open(options = {}) {
        if (!gate) gate = buildGate();
        returnTo = options.returnTo ? String(options.returnTo) : null;
        actionLead = options.action
            ? `${options.action} için giriş yapın ya da ücretsiz hesap oluşturun. Kayıtlarınız hesabınızda saklanır, her cihazda görünür.`
            : '';
        const wasClosing = closing;
        if (wasClosing) cancelClosing();
        if (!gate.hidden && wasClosing) {
            // Solarak kapanırken yeniden istendi: kapı geri açılır.
            document.body.classList.add('auth-gate-open');
            gate.classList.add('is-open');
        }
        if (gate.hidden) {
            resetSteps();
            showError('');
            gate.hidden = false;
            // Google düğmesi kapı görünürken kurulur: genişliği kartın gerçek genişliğinden hesaplanır.
            if (!googleStarted) {
                googleStarted = true;
                setupGoogle(gate.querySelector('.auth-gate-google'));
            }
            document.body.classList.add('auth-gate-open');
            window.requestAnimationFrame(() => gate.classList.add('is-open'));
        }
        updateGuestChoice();
        if (options.tab) selectTab(options.tab);
    }

    // Kapı anında yok olmaz: sekmelerin girişindeki gibi opaklıkla solar, alttaki sayfa böylece belirir.
    // Konum sorusu (location-prompt.js) bu süre bitince gelir (`rotakip:auth-gate-closed`).
    function cancelClosing() {
        window.clearTimeout(closeTimer);
        closing = false;
        if (gate) gate.style.pointerEvents = '';
    }

    function finishClosing() {
        cancelClosing();
        if (gate) gate.hidden = true;
        window.dispatchEvent(new CustomEvent('rotakip:auth-gate-closed'));
    }

    function close() {
        if (!gate || gate.hidden || closing) return;
        closing = true;
        gate.style.pointerEvents = 'none';
        gate.classList.remove('is-open');
        document.body.classList.remove('auth-gate-open');
        returnTo = null;
        actionLead = '';
        updateBar();
        closeTimer = window.setTimeout(finishClosing, CLOSE_FADE_MS);
    }

    function isClosing() {
        return closing;
    }

    function isOpen() {
        return Boolean(gate && !gate.hidden && !closing);
    }

    // Kapıdan geçildi (giriş, kayıt ya da misafir): isteğe bağlı çerez tiki işaretliyse cookies.js kabulü yazar.
    function notifyEntered() {
        const cookiesAccepted = Boolean(gate?.querySelector('[data-gate-cookies]').checked);
        window.dispatchEvent(new CustomEvent('rotakip:auth-gate-entered', { detail: { cookiesAccepted } }));
    }

    // Giriş yapıldı: kapı kapanır, bekleyen adrese gidilir; açık sayfa grup verisine bağlıysa yenilenir.
    function onSignedIn() {
        notifyEntered();
        const target = returnTo;
        returnTo = null;
        close();
        updateBar();
        const path = window.location.pathname;
        if (target) {
            window.navigateRoTaKip?.(target);
        } else if (/^\/(?:sayfam|gruplar|grup\/)/.test(path)) {
            const groupMatch = path.match(/^\/grup\/([^/]+)/);
            if (groupMatch) window.invalidateRoTaKipGroupCache?.(decodeURIComponent(groupMatch[1]));
            window.refreshRoTaKipRoute?.();
        }
    }

    // Kayıt bırakan işlem (kaydet, abone ol, beğen, yorum…): girişliyse true; değilse kapı işleme özel
    // açıklama ve "Vazgeç" düğmesiyle açılır, işlem yapılmaz (false). `action`: "Makale kaydetmek" gibi.
    function requireAccount(action) {
        if (!isSignedOut()) return true;
        open({ action: String(action || 'Bu işlem') });
        return false;
    }

    // ---------- Paylaşılan içerik çubuğu ----------
    function updateBar() {
        const show = isSignedOut() && !isOpen() && isSharedContentUrl(new URL(window.location.href));
        if (!show) {
            if (bar) bar.hidden = true;
            return;
        }
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'auth-gate-bar';
            bar.innerHTML = `
                <span class="auth-gate-bar-text">${escapeHtml('Kaydetmek ve daha fazlasını görmek için giriş yapın')}</span>
                <button type="button" class="auth-gate-bar-button">Giriş yap</button>`;
            bar.querySelector('button').addEventListener('click', () => open());
            document.body.appendChild(bar);
        }
        bar.hidden = false;
    }

    // ---------- Shell-router bağlantısı ----------
    async function blocksNavigation(url) {
        await accountApi.ready;
        if (!isSignedOut() || canBrowseSignedOut(url)) {
            updateBar();
            return false;
        }
        open({ returnTo: `${url.pathname}${url.search}${url.hash}` });
        return true;
    }

    async function checkCurrentPage() {
        await accountApi.ready;
        const url = new URL(window.location.href);
        if (isSignedOut() && !canBrowseSignedOut(url)) open();
        document.documentElement.classList.remove('auth-pending');
        updateBar();
    }

    // Çıkış (Sayfam, grup sayfası) ya da oturumun başka cihazda kapanması: kapı yeniden açılır.
    window.addEventListener('rotakip:account-changed', event => {
        document.documentElement.classList.remove('auth-pending');
        const signedOut = !event.detail?.account && isSignedOut();
        if (!signedOut) setGuest(false);
        if (signedOut && !canBrowseSignedOut(new URL(window.location.href))) {
            open();
        } else if (!signedOut && isOpen() && !signingIn && gate.querySelector('[data-step="username"]').hidden) {
            // Başka sekmede ya da grup sayfasındaki eski formla giriş yapıldı.
            onSignedIn();
        }
        updateBar();
    });

    window.RoTaKipAuthGate = {
        blocksNavigation,
        checkCurrentPage,
        open,
        close,
        requireAccount,
        isOpen,
        isClosing,
        isSharedContentUrl,
        isAccountUrl,
        isGuest,
        mountGoogleButton: setupGoogle
    };
})();

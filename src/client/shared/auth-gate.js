// ==================== Giriş kapısı ====================
// Site ve uygulama girişlidir: oturum yoksa her sekmenin üstünde tam ekran giriş/kayıt katmanı açılır
// (Google ile devam et, kullanıcı adı/e-posta + şifre, hesap oluştur). Kapatılamaz; Android'de geri tuşu
// uygulamayı arka plana alır (`data-back-minimizes`, native-app.js).
// Görünümler (`data-view`): karşılama (welcome) → giriş (login) / hesap oluşturma (register); Google ile ilk
// girişte kullanıcı adı adımı (username). Formlardan geri düğmesi, Esc ya da Android geri tuşu karşılamaya döner.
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
//   window.RoTaKipAuthGate.checkCurrentPage()    → ilk açılışta; kapı açılıyorsa geçişi bitince çözülür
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
    // Site varsayılan adresiyle (Tesbihat ana ekranı) açıldıysa girişten sonra bu sekme açılır.
    const SIGNED_IN_HOME = '/sayfam';
    const DEFAULT_LEAD = 'Manevi yolculuğunuzu takip edin';

    // Karşılamanın açıklaması DEFAULT_LEAD'dir; kapı bir işlem için açıldıysa işleme özeldir (actionLead).
    const VIEW_TEXTS = {
        welcome: { title: 'RoTaKip’e Hoş Geldiniz' },
        login: { title: 'Giriş Yap', lead: 'Kullanıcı adınız ya da e-postanızla giriş yapın' },
        register: { title: 'Hesap Oluştur', lead: 'Bilgilerinizi girin ve hemen başlayın' }
    };

    let gate = null;
    let currentView = 'welcome';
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
            showError(error.message || 'Google ile giriş yapılamadı', gate?.querySelector('.auth-gate-google'));
        } finally {
            setBusy(false);
        }
    }

    // Google'ın düğmesi sabit piksel genişlikte çizilir (en çok 400): kapsayıcının genişliği değişince
    // (ekran döndü, pencere daraldı) yeniden çizilir, yoksa taşar ya da dar kalır.
    function renderGoogleButton(container) {
        let drawnWidth = 0;
        let resizeTimer = 0;
        const draw = () => {
            const available = Math.round(container.getBoundingClientRect().width);
            // Kapsayıcı görünmüyorsa genişliği bilinmez; görününce gözlemci yeniden çağırır.
            if (!available && drawnWidth) return;
            const width = Math.max(200, Math.min(400, available || 320));
            if (width === drawnWidth) return;
            drawnWidth = width;
            container.replaceChildren();
            window.google.accounts.id.renderButton(container, {
                theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'center', locale: 'tr', width
            });
        };
        draw();
        if (typeof ResizeObserver !== 'function') return;
        new ResizeObserver(() => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(draw, 150);
        }).observe(container);
    }

    // Google düğmesini kapsayıcıya kurar; kimlik gelince onCredential(idToken) çağrılır.
    // Google yapılandırılmamışsa ya da yüklenemezse false döner.
    async function setupGoogle(container, onCredential = finishGoogle, onError = message => showError(message, container)) {
        // Uygulamadaki düğme daha yüksektir: yeri, ayar beklenmeden (ilk karede) ayrılır.
        container.classList.toggle('is-native', Boolean(window.isNativeApp?.()));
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
            renderGoogleButton(container);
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
                <button type="button" class="auth-gate-back" aria-label="Geri" hidden><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
                <div class="auth-gate-brand" aria-hidden="true">
                    <img src="/images/app-menu-logo.webp" alt="" width="84" height="84">
                </div>
                <section class="auth-gate-step" data-step="main">
                    <h2 id="authGateTitle" class="auth-gate-title" tabindex="-1">${VIEW_TEXTS.welcome.title}</h2>
                    <p class="auth-gate-lead" data-gate-lead>${DEFAULT_LEAD}</p>
                    <div class="auth-gate-google-area">
                        <div class="auth-gate-google"></div>
                        <div class="auth-gate-divider"><span>veya</span></div>
                    </div>
                    <div class="auth-gate-welcome">
                        <button type="button" class="auth-gate-submit" data-show-view="register">Hesap oluştur</button>
                        <button type="button" class="auth-gate-secondary" data-show-view="login">Zaten hesabım var</button>
                        <button type="button" class="auth-gate-dismiss">Misafir olarak devam et</button>
                    </div>
                    <form class="auth-gate-form" data-form="login" novalidate hidden>
                        <label class="auth-gate-field">
                            <span>Kullanıcı adı veya e-posta</span>
                            <span class="auth-gate-input">
                                <i class="fa-solid fa-user auth-gate-input-icon" aria-hidden="true"></i>
                                <input type="text" name="login" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="80" placeholder="ornek@eposta.com" required>
                            </span>
                        </label>
                        <label class="auth-gate-field">
                            <span>Şifre</span>
                            <span class="auth-gate-input">
                                <i class="fa-solid fa-lock auth-gate-input-icon" aria-hidden="true"></i>
                                <input type="password" name="password" autocomplete="current-password" maxlength="72" placeholder="Şifreniz" required>
                                <button type="button" class="auth-gate-reveal" aria-label="Şifreyi göster"><i class="fa-regular fa-eye" aria-hidden="true"></i></button>
                            </span>
                        </label>
                        <label class="auth-gate-consent auth-gate-cookies">
                            <input type="checkbox" data-gate-cookies>
                            <span>Analiz çerezlerinin kullanılmasına izin veriyorum. (İsteğe bağlı)</span>
                        </label>
                        <button type="submit" class="auth-gate-submit">Giriş yap</button>
                        <p class="auth-gate-switch">Hesabınız yok mu? <button type="button" data-show-view="register">Hesap oluştur</button></p>
                    </form>
                    <form class="auth-gate-form" data-form="register" novalidate hidden>
                        <label class="auth-gate-field">
                            <span>Ad</span>
                            <span class="auth-gate-input">
                                <i class="fa-solid fa-user auth-gate-input-icon" aria-hidden="true"></i>
                                <input type="text" name="name" autocomplete="name" maxlength="40" placeholder="Adınız" required>
                            </span>
                        </label>
                        <label class="auth-gate-field">
                            <span>Kullanıcı adı</span>
                            <span class="auth-gate-input">
                                <i class="fa-solid fa-at auth-gate-input-icon" aria-hidden="true"></i>
                                <input type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" placeholder="ornek.kullanici" required>
                                <i class="fa-solid fa-circle-check auth-gate-valid" aria-label="Kullanıcı adı uygun" role="img" hidden></i>
                            </span>
                            <small class="auth-gate-hint" data-username-status hidden></small>
                        </label>
                        <label class="auth-gate-field">
                            <span>Şifre</span>
                            <span class="auth-gate-input">
                                <i class="fa-solid fa-lock auth-gate-input-icon" aria-hidden="true"></i>
                                <input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="72" placeholder="En az 8 karakter" required>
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
                        <p class="auth-gate-switch">Zaten hesabınız var mı? <button type="button" data-show-view="login">Giriş yap</button></p>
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
                            <span class="auth-gate-input">
                                <i class="fa-solid fa-at auth-gate-input-icon" aria-hidden="true"></i>
                                <input type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" placeholder="ornek.kullanici" required>
                                <i class="fa-solid fa-circle-check auth-gate-valid" aria-label="Kullanıcı adı uygun" role="img" hidden></i>
                            </span>
                            <small class="auth-gate-hint" data-username-status hidden></small>
                        </label>
                        <button type="submit" class="auth-gate-submit">Devam et</button>
                    </form>
                </section>
            </div>`;

        element.querySelectorAll('[data-show-view]').forEach(button => {
            button.addEventListener('click', () => goToView(button.dataset.showView));
        });
        element.querySelector('.auth-gate-back').addEventListener('click', () => goToView('welcome'));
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
        // Formlarda Esc / Android geri tuşu karşılamaya döner. Karşılamada kapı Esc ile kapanmaz; yalnız düğme
        // "Vazgeç"ken (misafir ya da işlem için açıldı) vazgeçer.
        element.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            if (signingIn) return;
            if (isFormView()) goToView('welcome');
            else if (currentView === 'welcome' && (isGuest() || actionLead)) continueAsGuest();
        });

        document.body.appendChild(element);
        return element;
    }

    function isFormView() {
        return currentView === 'login' || currentView === 'register';
    }

    function showView(name) {
        if (!gate) return;
        currentView = name;
        gate.dataset.view = name;
        gate.querySelector('[data-step="main"]').hidden = name === 'username';
        gate.querySelector('[data-step="username"]').hidden = name !== 'username';
        gate.querySelector('.auth-gate-welcome').hidden = name !== 'welcome';
        gate.querySelector('[data-form="login"]').hidden = name !== 'login';
        gate.querySelector('[data-form="register"]').hidden = name !== 'register';
        gate.querySelector('.auth-gate-back').hidden = !isFormView();
        // Çerez tiki iki formda ortaktır: görünen formun gönder düğmesinin hemen üstüne taşınır. Karşılamada
        // sorulmaz; görünmeyen bir tik kabul sayılmasın diye oraya dönünce kaldırılır.
        if (isFormView()) gate.querySelector(`[data-form="${name}"] .auth-gate-submit`).before(gate.querySelector('.auth-gate-cookies'));
        else if (name === 'welcome') gate.querySelector('[data-gate-cookies]').checked = false;
        updateGuestChoice();
        showError('');
        gate.scrollTop = 0;
    }

    // Kişi görünümü değiştirdi: basılan düğme gizlendiğinden odak kapının içinde tutulur. Dokunmatikte klavye
    // kendiliğinden açılmasın diye alana değil başlığa odaklanılır.
    function goToView(name) {
        if (signingIn) return;
        showView(name);
        const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        const input = isFormView() && finePointer ? gate.querySelector(`[data-form="${name}"] input`) : null;
        (input || gate.querySelector('#authGateTitle')).focus({ preventScroll: true });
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
        // Giriş başarılıysa kapı solarken düğmeler eski hâline dönüp göz almasın; kapanınca açılırlar (finishClosing).
        if (!gate || (closing && !busy)) return;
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
            onSignedIn();
        } catch (error) {
            showError(error.message || 'Hesap oluşturulamadı', errorAnchor(form, error.message, form.elements.consent));
        } finally {
            setBusy(false);
        }
    }

    function showUsernameStep(suggested) {
        if (!gate) return;
        showView('username');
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
        // Tik her açılışta boş gelir (showView); bu cihazda zaten kabul edilmişse yeniden sorulmaz.
        gate.querySelector('.auth-gate-cookies').hidden = hasAcceptedCookies();
        showView('welcome');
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

    // Başlık, açıklama ve düğme yazısı görünüme ve kapının neden açıldığına göre değişir.
    function updateGuestChoice() {
        if (!gate) return;
        const target = returnTo ? new URL(returnTo, window.location.origin) : new URL(window.location.href);
        const forAccount = isAccountUrl(target);
        const guest = isGuest();
        const texts = VIEW_TEXTS[currentView] || VIEW_TEXTS.welcome;
        gate.querySelector('#authGateTitle').textContent = texts.title;
        gate.querySelector('[data-gate-lead]').textContent = texts.lead || actionLead || DEFAULT_LEAD;
        gate.querySelector('.auth-gate-dismiss').textContent = actionLead || (guest && forAccount) ? 'Vazgeç' : 'Misafir olarak devam et';
        // Formda geri tuşu karşılamaya döner; düğme "Vazgeç"se ya da misafir seçildiyse kapıdan vazgeçer (Esc).
        // Öteki durumlarda uygulamayı küçültür.
        if (isFormView() || (currentView === 'welcome' && (guest || actionLead))) delete gate.dataset.backMinimizes;
        else gate.dataset.backMinimizes = 'true';
    }

    let googleStarted = false;
    let closing = false;
    let closeTimer = 0;
    let coveredAt = 0;
    // auth-gate.css'teki geçişlerle aynı: kapanışta içerik (0.18s) sonra zemin (0.4s) solar, kapı gizlenir.
    const CLOSE_FADE_MS = 600;
    // Açılışta zemin 0.25s'de sayfayı tamamen örter; geciken kareler için pay bırakılır.
    const COVER_MS = 360;
    // İlk açılıştaki geçişin bitişi; shell-router arkadaki sekmeyi bundan sonra hazırlar.
    let launchTransition = Promise.resolve();
    const LAUNCH_STEP_TIMEOUT_MS = 1500;

    function settle(promises) {
        return Promise.race([
            Promise.allSettled(promises),
            new Promise(resolve => { window.setTimeout(resolve, LAUNCH_STEP_TIMEOUT_MS); })
        ]);
    }

    // İlk açılış: Ro Ta Kip yükleyicisi ekrandayken kapı hemen belirmez. Logonun belirmesi biter, kapı görünmeden
    // çizilir, kareler akıcılaşınca logo solar ve karşılama belirir; yoksa geçiş telefonda takılan karelere denk gelir.
    async function openOverLoader(loader) {
        gate.classList.add('is-launch');
        const logo = loader.querySelector('.route-loader');
        await settle([
            ...(logo?.getAnimations?.() || []).map(animation => animation.finished),
            gate.querySelector('.auth-gate-brand img').decode()
        ]);
        await window.waitForRoTaKipSteadyFrames?.();
        if (!isOpen()) return;
        loader.classList.add('is-yielding');
        gate.classList.add('is-open');
        const transitions = [gate, gate.querySelector('.auth-gate-card')].flatMap(element => element.getAnimations?.() || []);
        await settle(transitions.map(transition => transition.finished));
        gate.classList.remove('is-launch');
    }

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
            coveredAt = performance.now() + COVER_MS;
            // Kapı az önce display: none idi: opaklık 0 hali hesaplatılmadan sınıf eklenirse geçiş oynamaz, kapı birden belirir.
            void gate.offsetWidth;
            const loader = document.getElementById('initialTabLoader');
            if (loader) launchTransition = openOverLoader(loader);
            else gate.classList.add('is-open');
        }
        updateGuestChoice();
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
        if (gate) {
            gate.hidden = true;
            // Alanlar kapı görünürken boşalmaz; yazılanlar (şifre) kapandıktan sonra silinir.
            gate.querySelectorAll('form').forEach(form => form.reset());
            setBusy(signingIn);
        }
        window.dispatchEvent(new CustomEvent('rotakip:auth-gate-closed'));
    }

    function close() {
        if (!gate || gate.hidden || closing) return;
        closing = true;
        gate.style.pointerEvents = 'none';
        gate.classList.remove('is-open', 'is-launch');
        document.body.classList.remove('auth-gate-open');
        // Kapı, arkadaki sekme hazır olmadan geçildiyse Ro Ta Kip yeniden belirir.
        document.getElementById('initialTabLoader')?.classList.remove('is-yielding');
        returnTo = null;
        actionLead = '';
        updateBar();
        closeTimer = window.setTimeout(finishClosing, CLOSE_FADE_MS);
    }

    // Çıkışta alttaki sayfanın boşalması görünmesin: kapı açılıyorsa zemini örtünce, açık değilse hemen çalışır.
    function afterCover(callback) {
        const wait = isOpen() ? coveredAt - performance.now() : 0;
        if (wait > 0) window.setTimeout(callback, wait);
        else callback();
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

    // Giriş yapıldı: kapı kapanır, bekleyen adrese gidilir; yoksa varsayılan açılış sayfasından Sayfam'a geçilir.
    // Belirli bir içerik, araç ya da yarım kalan işlem (requireAccount) açıksa kişi yerinde kalır; grup verisine
    // bağlı sayfa yenilenir.
    function onSignedIn() {
        notifyEntered();
        const { pathname: path, search, hash } = window.location;
        const onDefaultPage = path.replace(/\/+$/, '') === GUEST_HOME && !search && !hash;
        const target = returnTo || (onDefaultPage && !actionLead ? SIGNED_IN_HOME : null);
        returnTo = null;
        close();
        updateBar();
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
        await launchTransition;
    }

    // Çıkış (Sayfam, grup sayfası) ya da oturumun başka cihazda kapanması: kapı yeniden açılır.
    window.addEventListener('rotakip:account-changed', event => {
        document.documentElement.classList.remove('auth-pending');
        const signedOut = !event.detail?.account && isSignedOut();
        if (!signedOut) setGuest(false);
        if (signedOut && !canBrowseSignedOut(new URL(window.location.href))) {
            open();
        } else if (!signedOut && isOpen() && !signingIn && currentView !== 'username') {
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
        afterCover,
        isSharedContentUrl,
        isAccountUrl,
        isGuest,
        mountGoogleButton: setupGoogle
    };
})();

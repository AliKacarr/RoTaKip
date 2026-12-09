// Davet koduyla katıl paneli: /gruplar'daki "Davet Koduyla Katıl" ve grup sayfasının misafir kartı açar.
// Davet kodu üyeye özeldir: yönetici Yönetim › "Davet kodu oluştur"dan üretir. Kod çözülünce grup
// sayfası ?quick-login&invite=<kod> ile açılır ve üye kendi adını, üye adını ve şifresini belirler.
(function () {
    if (window.RoTaKipInviteCode) return;

    let activeSheet = null;

    function open() {
        if (activeSheet || !window.RoTaKipBottomSheet) return;

        const form = document.createElement('form');
        form.className = 'join-code-form';
        form.noValidate = true;
        form.innerHTML = `
            <p class="join-code-intro">Grup yöneticinizin size özel verdiği <strong>8 karakterlik</strong> kodu yazın. Kodu girince grupta kendi adınızı ve şifrenizi belirlersiniz.</p>
            <label class="join-code-field">
                <span class="join-code-label">Davet kodu</span>
                <input type="text" class="join-code-input" name="code" placeholder="ABCD 2345" maxlength="9"
                    autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false"
                    enterkeyhint="go">
            </label>
            <p class="join-code-hint">Kod 7 gün geçerlidir ve tek kullanımlıktır.</p>
            <p class="join-code-error" role="alert" hidden></p>
            <button type="submit" class="join-code-submit" disabled>Gruba katıl</button>`;

        const input = form.querySelector('.join-code-input');
        const submit = form.querySelector('.join-code-submit');
        const errorText = form.querySelector('.join-code-error');
        const readCode = () => input.value
            .toLocaleUpperCase('en-US')
            .replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '')
            .slice(0, 8);
        const showError = message => {
            errorText.textContent = message;
            errorText.hidden = !message;
            input.classList.toggle('has-error', Boolean(message));
        };
        const resetSubmit = () => {
            submit.disabled = false;
            submit.textContent = 'Gruba katıl';
        };

        input.addEventListener('input', () => {
            const code = readCode();
            const formatted = code.length > 4 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
            if (input.value !== formatted) input.value = formatted;
            submit.disabled = code.length !== 8;
            showError('');
        });

        form.addEventListener('submit', async event => {
            event.preventDefault();
            const code = readCode();
            if (code.length !== 8 || submit.disabled) return;
            submit.disabled = true;
            submit.textContent = 'Kontrol ediliyor…';
            showError('');
            try {
                const response = await fetch('/api/invite-code/resolve', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code })
                });
                const data = await response.json().catch(() => ({}));
                if (!response.ok || !data.success) {
                    showError(response.status === 404
                        ? 'Bu kod geçersiz ya da süresi dolmuş. Yöneticinizden yeni bir kod isteyin.'
                        : (data.error || 'Kod kontrol edilemedi. Lütfen tekrar deneyin.'));
                    resetSubmit();
                    input.focus();
                    return;
                }
                submit.textContent = `${data.groupName || 'Grup'} açılıyor…`;
                // Davet karşılama formu grup sayfasının ilk yüklemesinde kurulduğu için tam sayfa açılır.
                window.location.assign(`/grup/${encodeURIComponent(data.groupId)}/?quick-login&invite=${encodeURIComponent(code)}`);
            } catch (error) {
                console.error('Davet kodu kontrol edilemedi:', error);
                showError('Bağlantı kurulamadı. İnternetinizi kontrol edip tekrar deneyin.');
                resetSubmit();
            }
        });

        activeSheet = window.RoTaKipBottomSheet.open({
            title: 'Grup daveti',
            className: 'join-code-sheet',
            content: form,
            onClose: () => { activeSheet = null; }
        });
        window.setTimeout(() => input.focus(), 260);
    }

    window.RoTaKipInviteCode = { open };
})();

// ==================== Gruba katılma ve davet panelleri ====================
// Kişisel hesap modelinde gruba katılmanın üç yolu (sunucu: modules/invitations, modules/join-requests):
//   - Kişi: katılma isteği gönderir ya da kendisine gelen daveti kabul eder  → openJoin(group)
//   - Kişi: yöneticinin paylaştığı grup linkinin kodunu/adresini girer         → openLinkCode(code?)
//   - Yönetici: var olan hesabı kullanıcı adıyla davet eder                    → openInviteMembers(groupId)
//   - Yönetici: süreli grup davet linki oluşturur, paylaşır, kapatır          → openGroupLink(groupId, groupName)
// Paneller ortak alttan açılan paneli (bottom-sheet.js) kullanır. window.RoTaKipInviteCode.open eski
// çağıranlar için openLinkCode'a gider. Okumalar, Gruplar ve Sayfam paketlerinde bulunur (kopya kendini atlar).
(function () {
    if (window.RoTaKipGroupMembership) return;

    const DEFAULT_IMAGE = '/images/default.png';
    const DEFAULT_GROUP_IMAGE = '/images/open-book.webp';
    const LINK_DURATIONS = [
        { days: 7, label: '7 gün' },
        { days: 1, label: '1 gün' },
        { days: 30, label: '30 gün' },
        { days: 0, label: 'Süresiz' }
    ];

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    async function request(method, url, body) {
        const options = { method, headers: { Accept: 'application/json' }, cache: 'no-store' };
        if (body !== undefined) {
            options.headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(body);
        }
        const response = await fetch(url, options);
        let data = {};
        try {
            data = await response.json();
        } catch (_error) {
            data = {};
        }
        if (!response.ok) {
            const error = new Error(data.error || 'İşlem tamamlanamadı');
            error.status = response.status;
            error.code = data.code || null;
            throw error;
        }
        return data;
    }

    function openSheet(options) {
        if (!window.RoTaKipBottomSheet) return null;
        return window.RoTaKipBottomSheet.open({ ...options, className: `gm-sheet ${options.className || ''}`.trim() });
    }

    function message(container, text, type = 'error') {
        const element = container.querySelector('.gm-message');
        if (!element) return;
        element.textContent = text || '';
        element.hidden = !text;
        element.classList.toggle('is-success', type === 'success');
    }

    function groupPath(groupId) {
        return `/grup/${encodeURIComponent(groupId)}/`;
    }

    // Katıldıktan sonra: hesap ve grup önbelleği yenilenir, grup sayfası açılır.
    function goToGroup(groupId) {
        window.RoTaKipAccount?.refresh?.();
        window.invalidateRoTaKipGroupCache?.(groupId);
        const path = groupPath(groupId);
        if (window.location.pathname === path) {
            window.refreshRoTaKipRoute?.();
        } else if (typeof window.navigateRoTaKip === 'function') {
            window.navigateRoTaKip(path);
        } else {
            window.location.assign(path);
        }
    }

    function groupHeaderHtml(group) {
        const count = Number(group.memberCount);
        return `
            <div class="gm-group">
                <img class="gm-group-image ${window.photoFadeClass(group.groupImage || DEFAULT_GROUP_IMAGE)}" src="${escapeHtml(group.groupImage || DEFAULT_GROUP_IMAGE)}" alt="" width="56" height="56" onerror="this.onerror=null;this.src='${DEFAULT_GROUP_IMAGE}'">
                <div class="gm-group-text">
                    <strong>${escapeHtml(group.groupName || 'Grup')}</strong>
                    <small>${Number.isFinite(count) && count > 0 ? `${count} üye · ` : ''}${group.visibility === 'private' ? 'Gizli grup' : 'Herkese açık grup'}</small>
                </div>
            </div>`;
    }

    function ensureSignedIn() {
        if (window.RoTaKipAccount?.isSignedIn?.()) return true;
        window.RoTaKipAuthGate?.open?.();
        return false;
    }

    // ---------- Katılma (kişi) ----------
    async function openJoin(group) {
        if (!group || !group.groupId || !ensureSignedIn()) return;
        const content = document.createElement('div');
        content.className = 'gm-body';
        content.innerHTML = `${groupHeaderHtml(group)}<p class="gm-text">Kontrol ediliyor…</p>`;
        const sheet = openSheet({ title: 'Gruba katıl', content });
        if (!sheet) return;

        let status;
        try {
            status = await request('GET', `/api/groups/${encodeURIComponent(group.groupId)}/my-membership`);
        } catch (error) {
            window.setHtmlKeepingImages(content, `${groupHeaderHtml(group)}<p class="gm-message">${escapeHtml(error.message)}</p>`);
            return;
        }

        const render = (text, actionsHtml) => {
            window.setHtmlKeepingImages(content, `${groupHeaderHtml(group)}<p class="gm-text">${text}</p><p class="gm-message" role="alert" hidden></p><div class="gm-actions">${actionsHtml}</div>`);
        };

        if (status.member?.active) {
            render('Bu grubun üyesisiniz.', '<button type="button" class="gm-button is-primary" data-go>Gruba git</button>');
        } else if (status.member) {
            render('Bu grupta pasif üyesiniz. Yeniden aktif olmak için grup yöneticinizle iletişime geçin.', '<button type="button" class="gm-button" data-close>Tamam</button>');
        } else if (status.invitation) {
            const inviter = status.invitation.invitedByName ? `<strong>${escapeHtml(status.invitation.invitedByName)}</strong> sizi bu gruba davet etti.` : 'Bu gruba davet edildiniz.';
            render(inviter, '<button type="button" class="gm-button" data-reject>Reddet</button><button type="button" class="gm-button is-primary" data-accept>Daveti kabul et</button>');
        } else if (status.request) {
            render('Katılma isteğiniz yöneticinin onayını bekliyor. Onaylanınca grup Sayfam\'da görünür.', '<button type="button" class="gm-button" data-cancel-request>İsteği geri çek</button><button type="button" class="gm-button is-primary" data-close>Tamam</button>');
        } else {
            render(
                group.visibility === 'private'
                    ? 'Bu grup gizli. Katılma isteği gönderin; yönetici onaylayınca gruba girebilirsiniz.'
                    : 'Katılma isteği gönderin; yönetici onaylayınca grubun üyesi olursunuz.',
                '<button type="button" class="gm-button is-primary" data-request>Katılma isteği gönder</button>'
            );
        }

        content.addEventListener('click', async event => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            const busy = value => content.querySelectorAll('button').forEach(item => { item.disabled = value; });
            try {
                if (button.matches('[data-close]')) {
                    sheet.close();
                } else if (button.matches('[data-go]')) {
                    sheet.close();
                    goToGroup(group.groupId);
                } else if (button.matches('[data-request]')) {
                    busy(true);
                    const result = await request('POST', `/api/groups/${encodeURIComponent(group.groupId)}/join-requests`);
                    if (result.joined) {
                        sheet.close();
                        goToGroup(group.groupId);
                        return;
                    }
                    render('İsteğiniz gönderildi. Yönetici onaylayınca grup Sayfam\'da görünür.', '<button type="button" class="gm-button is-primary" data-close>Tamam</button>');
                    window.dispatchEvent(new CustomEvent('rotakip:membership-changed', { detail: { groupId: group.groupId } }));
                } else if (button.matches('[data-cancel-request]')) {
                    busy(true);
                    await request('DELETE', `/api/groups/${encodeURIComponent(group.groupId)}/join-requests/mine`);
                    window.dispatchEvent(new CustomEvent('rotakip:membership-changed', { detail: { groupId: group.groupId } }));
                    sheet.close();
                } else if (button.matches('[data-accept]')) {
                    busy(true);
                    await request('POST', `/api/account/invitations/${encodeURIComponent(status.invitation._id)}/accept`);
                    sheet.close();
                    goToGroup(group.groupId);
                } else if (button.matches('[data-reject]')) {
                    busy(true);
                    await request('POST', `/api/account/invitations/${encodeURIComponent(status.invitation._id)}/reject`);
                    window.dispatchEvent(new CustomEvent('rotakip:membership-changed', { detail: { groupId: group.groupId } }));
                    sheet.close();
                }
            } catch (error) {
                busy(false);
                message(content, error.message);
            }
        });
    }

    // ---------- Grup linkiyle katılma (kişi) ----------
    function readCode(value) {
        const linkMatch = String(value || '').match(/\/katil\/([^/?#\s]+)/i);
        return (linkMatch ? linkMatch[1] : String(value || ''))
            .toLocaleUpperCase('en-US')
            .replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '')
            .slice(0, 8);
    }

    function openLinkCode(prefill) {
        const form = document.createElement('form');
        form.className = 'gm-body join-code-form';
        form.noValidate = true;
        form.innerHTML = `
            <p class="join-code-intro">Grup yöneticisinin paylaştığı davet linkini yapıştırın ya da linkin sonundaki <strong>8 karakterlik</strong> kodu yazın.</p>
            <label class="join-code-field">
                <span class="join-code-label">Davet linki ya da kodu</span>
                <input type="text" class="join-code-input" name="code" placeholder="ABCD 2345" maxlength="80"
                    autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go">
            </label>
            <div class="join-code-slot" data-state="idle" aria-live="polite">
                <div class="join-code-idle">Kodu girince grup burada görünür</div>
                <div class="join-code-skeleton" aria-hidden="true">
                    <span class="join-code-skeleton-image"></span>
                </div>
                <div class="gm-preview"></div>
                <p class="gm-message join-code-error" role="alert" hidden></p>
            </div>
            <button type="submit" class="join-code-submit" disabled>Gruba katıl</button>`;
        const sheet = openSheet({ title: 'Davet linkim var', className: 'join-code-sheet', content: form });
        if (!sheet) return;
        const input = form.elements.code;
        const submit = form.querySelector('.join-code-submit');
        const slot = form.querySelector('.join-code-slot');
        const preview = form.querySelector('.gm-preview');
        let previewSequence = 0;
        let previewGroup = null;

        // Grup alanı hep yer kaplar; durumlar (boş / yükleniyor / hazır / hata) aynı yerde yumuşakça değişir,
        // böylece panel kod yazılırken zıplamaz.
        async function loadPreview(code) {
            const sequence = ++previewSequence;
            previewGroup = null;
            submit.disabled = true;
            if (code.length !== 8) {
                slot.dataset.state = 'idle';
                return;
            }
            slot.dataset.state = 'loading';
            try {
                const data = await request('GET', `/api/group-link/${encodeURIComponent(code)}`);
                if (sequence !== previewSequence) return;
                previewGroup = data.group;
                preview.innerHTML = groupHeaderHtml(data.group);
                slot.dataset.state = 'ready';
                submit.disabled = false;
                // Zaten üyeyse katılmak yerine gruba gidilir.
                const isMember = (window.RoTaKipAccount?.current?.().groups || [])
                    .some(group => group.groupId === data.group.groupId && group.active);
                submit.dataset.member = isMember ? 'true' : '';
                submit.textContent = isMember ? 'Zaten üyesiniz · Gruba git' : 'Gruba katıl';
                message(form, '');
            } catch (error) {
                if (sequence !== previewSequence) return;
                slot.dataset.state = 'error';
                message(form, error.message);
            }
        }

        input.addEventListener('input', () => {
            const code = readCode(input.value);
            // Kod yazılıyorsa 4+4 biçimlenir; yapıştırılan link olduğu gibi kalır.
            if (!/\/katil\//i.test(input.value)) {
                const formatted = code.length > 4 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
                if (input.value !== formatted) input.value = formatted;
            }
            message(form, '');
            loadPreview(code);
        });

        form.addEventListener('submit', async event => {
            event.preventDefault();
            const code = readCode(input.value);
            if (!previewGroup || code.length !== 8 || submit.disabled) return;
            if (!ensureSignedIn()) return;
            if (submit.dataset.member === 'true') {
                sheet.close();
                goToGroup(previewGroup.groupId);
                return;
            }
            submit.disabled = true;
            submit.textContent = 'Katılınıyor…';
            try {
                const result = await request('POST', '/api/group-link/join', { code });
                sheet.close();
                goToGroup(result.groupId);
            } catch (error) {
                message(form, error.message);
                submit.disabled = false;
                submit.textContent = 'Gruba katıl';
            }
        });

        if (prefill) {
            input.value = String(prefill);
            input.dispatchEvent(new Event('input'));
        } else {
            window.setTimeout(() => input.focus({ preventScroll: true }), 80);
        }
    }

    // ---------- Üye davet et (yönetici) ----------
    const STATE_LABELS = {
        member: 'Üye',
        passive: 'Pasif üye',
        invited: 'Davet edildi',
        requested: 'İstek gönderdi'
    };

    function openInviteMembers(groupId) {
        if (!groupId) return;
        const content = document.createElement('div');
        content.className = 'gm-body';
        content.innerHTML = `
            <p class="gm-text">RoTaKip hesabı olan birini kullanıcı adıyla bulun ve davet edin. Davet, kişinin Sayfam'ında görünür; kabul edince gruba katılır.</p>
            <label class="gm-search">
                <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                <input type="search" name="q" placeholder="Kullanıcı adı (en az 3 harf)" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" enterkeyhint="search">
            </label>
            <p class="gm-message" role="alert" hidden></p>
            <div class="gm-list" data-results></div>
            <h3 class="gm-subtitle">Bekleyen davetler</h3>
            <div class="gm-list" data-pending><p class="gm-muted">Yükleniyor…</p></div>`;
        const sheet = openSheet({ title: 'Üye davet et', content });
        if (!sheet) return;
        const input = content.querySelector('input[name="q"]');
        const results = content.querySelector('[data-results]');
        const pending = content.querySelector('[data-pending]');
        let timer = null;
        let sequence = 0;
        const base = `/api/groups/${encodeURIComponent(groupId)}`;

        function personRow(person, actionHtml) {
            return `
                <div class="gm-person">
                    <img class="${window.photoFadeClass(person.profileImage || DEFAULT_IMAGE)}" src="${escapeHtml(person.profileImage || DEFAULT_IMAGE)}" alt="" width="40" height="40" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_IMAGE}'">
                    <span class="gm-person-text"><strong>${escapeHtml(person.name)}</strong><small>@${escapeHtml(person.username)}</small></span>
                    ${actionHtml}
                </div>`;
        }

        async function loadPending() {
            try {
                const data = await request('GET', `${base}/invitations`);
                window.setHtmlKeepingImages(pending, data.invitations.length
                    ? data.invitations.map(item => personRow(item, `<button type="button" class="gm-button is-small" data-revoke="${escapeHtml(item._id)}">Geri çek</button>`)).join('')
                    : '<p class="gm-muted">Bekleyen davet yok.</p>');
            } catch (error) {
                pending.innerHTML = `<p class="gm-muted">${escapeHtml(error.message)}</p>`;
            }
        }

        async function search() {
            const query = input.value.trim().replace(/^@/, '');
            const current = ++sequence;
            if (query.length < 3) {
                results.innerHTML = '';
                return;
            }
            try {
                const data = await request('GET', `/api/account/search?groupId=${encodeURIComponent(groupId)}&q=${encodeURIComponent(query)}`);
                if (current !== sequence) return;
                window.setHtmlKeepingImages(results, data.results.length
                    ? data.results.map(person => personRow(person, person.state
                        ? `<span class="gm-state">${STATE_LABELS[person.state] || ''}</span>`
                        : `<button type="button" class="gm-button is-small is-primary" data-invite="${escapeHtml(person._id)}">Davet et</button>`)).join('')
                    : '<p class="gm-muted">Bu kullanıcı adıyla bir hesap bulunamadı.</p>');
            } catch (error) {
                if (current === sequence) message(content, error.message);
            }
        }

        input.addEventListener('input', () => {
            window.clearTimeout(timer);
            message(content, '');
            timer = window.setTimeout(search, 300);
        });

        content.addEventListener('click', async event => {
            const inviteButton = event.target.closest('[data-invite]');
            const revokeButton = event.target.closest('[data-revoke]');
            if (!inviteButton && !revokeButton) return;
            const button = inviteButton || revokeButton;
            button.disabled = true;
            try {
                if (inviteButton) {
                    const result = await request('POST', `${base}/invitations`, { accountId: inviteButton.dataset.invite });
                    message(content, result.message || 'Davet edildi', 'success');
                    if (result.joined) window.dispatchEvent(new CustomEvent('rotakip:members-changed', { detail: { groupId } }));
                    await search();
                } else {
                    await request('DELETE', `${base}/invitations/${encodeURIComponent(revokeButton.dataset.revoke)}`);
                    await search();
                }
                await loadPending();
            } catch (error) {
                button.disabled = false;
                message(content, error.message);
            }
        });

        loadPending();
        window.setTimeout(() => input.focus({ preventScroll: true }), 80);
    }

    // ---------- Grup davet linki (yönetici) ----------
    function linkUrl(link) {
        return `${window.location.origin}${link.url}`;
    }

    function formatExpiry(link) {
        if (!link.expiresAt) return 'Süresiz';
        const date = new Date(link.expiresAt);
        return `${date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} ${date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} tarihine kadar geçerli`;
    }

    // Seçilen süreye göre linkin son geçerlilik anı (sunucu da oluşturma anından itibaren gün sayar).
    function durationExpiryText(days) {
        if (!(days > 0)) return 'Süresiz: siz kapatana ya da yenileyene kadar geçerli.';
        const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
        const day = date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
        const time = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        return `Son geçerlilik: ${day}, ${time}`;
    }

    function durationField(label) {
        const options = LINK_DURATIONS.map(item => `<option value="${item.days}">${item.label}</option>`).join('');
        return `<label class="gm-field"><span>${label}</span><select name="days">${options}</select>`
            + `<small class="gm-field-hint" data-expiry-hint>${escapeHtml(durationExpiryText(LINK_DURATIONS[0].days))}</small></label>`;
    }

    function shareText(groupName, link) {
        return `*${groupName || 'Okuma grubumuza'}* davetlisiniz! RoTaKip'te gruba katılmak için linke dokunun:\n${linkUrl(link)}\n\nUygulamada: Sayfam › Davet linkim var › ${link.code.slice(0, 4)} ${link.code.slice(4)}`;
    }

    function openGroupLink(groupId, groupName) {
        if (!groupId) return;
        const content = document.createElement('div');
        content.className = 'gm-body';
        content.innerHTML = '<p class="gm-text">Yükleniyor…</p>';
        const sheet = openSheet({ title: 'Davet linki', content });
        if (!sheet) return;
        const base = `/api/groups/${encodeURIComponent(groupId)}/link`;

        function render(link) {
            if (!link) {
                content.innerHTML = `
                    <p class="gm-text">Linki alan, giriş yapmış herkes onay beklemeden gruba katılır. Linki yalnız grubunuza katılmasını istediğiniz kişilerle paylaşın.</p>
                    ${durationField('Geçerlilik süresi')}
                    <p class="gm-message" role="alert" hidden></p>
                    <div class="gm-actions"><button type="button" class="gm-button is-primary" data-create>Link oluştur</button></div>`;
                return;
            }
            content.innerHTML = `
                <div class="gm-link-card">
                    <span class="gm-link-url">${escapeHtml(linkUrl(link))}</span>
                    <small>${escapeHtml(formatExpiry(link))} · ${link.uses || 0} kişi katıldı</small>
                </div>
                <div class="gm-actions">
                    <button type="button" class="gm-button" data-copy><i class="fa-regular fa-copy" aria-hidden="true"></i> Kopyala</button>
                    <button type="button" class="gm-button is-primary" data-share><i class="fa-solid fa-share" aria-hidden="true"></i> Paylaş</button>
                </div>
                <p class="gm-message" role="alert" hidden></p>
                <details class="gm-more">
                    <summary>Linki yenile ya da kapat</summary>
                    <p class="gm-muted">Yenilerseniz eski link çalışmaz.</p>
                    ${durationField('Yeni linkin süresi')}
                    <div class="gm-actions">
                        <button type="button" class="gm-button" data-create>Linki yenile</button>
                        <button type="button" class="gm-button is-danger" data-disable>Linki kapat</button>
                    </div>
                </details>`;
            content.dataset.link = JSON.stringify(link);
        }

        async function load() {
            try {
                const data = await request('GET', base);
                render(data.link && !data.link.expired ? data.link : null);
            } catch (error) {
                content.innerHTML = `<p class="gm-message">${escapeHtml(error.message)}</p>`;
            }
        }

        content.addEventListener('change', event => {
            const select = event.target.closest('select[name="days"]');
            const hint = select?.closest('.gm-field')?.querySelector('[data-expiry-hint]');
            if (hint) hint.textContent = durationExpiryText(Number(select.value));
        });

        content.addEventListener('click', async event => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            const link = content.dataset.link ? JSON.parse(content.dataset.link) : null;
            try {
                if (button.matches('[data-create]')) {
                    button.disabled = true;
                    const days = Number(content.querySelector('select[name="days"]').value);
                    const data = await request('POST', base, { days });
                    render(data.link);
                    message(content, 'Davet linki oluşturuldu.', 'success');
                } else if (button.matches('[data-disable]')) {
                    button.disabled = true;
                    await request('DELETE', base);
                    delete content.dataset.link;
                    render(null);
                    message(content, 'Link kapatıldı; artık kimse bu linkle katılamaz.', 'success');
                } else if (button.matches('[data-copy]') && link) {
                    await navigator.clipboard.writeText(linkUrl(link));
                    message(content, 'Link kopyalandı.', 'success');
                } else if (button.matches('[data-share]') && link) {
                    const text = shareText(groupName, link);
                    if (typeof navigator.share === 'function') {
                        await navigator.share({ title: groupName || 'RoTaKip', text });
                    } else {
                        await navigator.clipboard.writeText(text);
                        message(content, 'Davet metni kopyalandı.', 'success');
                    }
                }
            } catch (error) {
                button.disabled = false;
                if (error?.name !== 'AbortError') message(content, error.message || 'İşlem tamamlanamadı');
            }
        });

        load();
    }

    // ---------- Grup sayfasındaki "Gruba katıl" düğmesi ----------
    // Tek düğme üç durumda çalışır: "Gruba katıl" (dokununca katılma isteği gider; davetliyse doğrudan girilir),
    // "Onay bekliyor" (istek yönetici onayında), bir daha dokunulursa "vazgeçmek istiyor musunuz?" sorusu.
    // getGroup: { groupId, ... } döndürür. Düğme başına bir kez kurulur; durum hesaptan okunur.
    function setupJoinButton(button, getGroup) {
        if (!button || button.dataset.joinBound === 'true') return;
        button.dataset.joinBound = 'true';
        let pending = false;
        let busy = false;

        const paint = () => {
            button.classList.toggle('is-pending', pending);
            button.innerHTML = pending
                ? '<i class="fa-regular fa-clock" aria-hidden="true"></i> Onay bekliyor'
                : 'Gruba katıl';
            button.disabled = busy;
        };

        async function refresh() {
            // Hesap kontrolü bitmeden "giriş yok" sanılmasın: durum hazır olunca okunur.
            try {
                await window.RoTaKipAccount?.ready;
            } catch (_error) {
                // Hesap okunamadıysa aşağıdaki giriş denetimi düğmeyi varsayılan bırakır.
            }
            const group = getGroup();
            if (!group?.groupId || !window.RoTaKipAccount?.isSignedIn?.()) {
                pending = false;
                paint();
                return;
            }
            try {
                const status = await request('GET', `/api/groups/${encodeURIComponent(group.groupId)}/my-membership`);
                pending = Boolean(status.request) && !status.member;
            } catch (_error) {
                // Durum okunamazsa düğme varsayılan haliyle kalır; basınca sunucu yine denetler.
            }
            paint();
        }

        function confirmCancel(group) {
            const content = document.createElement('div');
            content.className = 'gm-body';
            content.innerHTML = `<p class="gm-text">Gruba katılmaktan vazgeçmek istiyor musunuz?</p>
                <p class="gm-message" role="alert" hidden></p>
                <div class="gm-actions">
                    <button type="button" class="gm-button" data-keep>Hayır</button>
                    <button type="button" class="gm-button is-danger" data-withdraw>Evet, vazgeç</button>
                </div>`;
            const sheet = openSheet({ title: 'Katılma isteği', content });
            if (!sheet) return;
            content.addEventListener('click', async event => {
                const choice = event.target.closest('button');
                if (!choice || choice.disabled) return;
                if (choice.matches('[data-keep]')) {
                    sheet.close();
                    return;
                }
                content.querySelectorAll('button').forEach(item => { item.disabled = true; });
                try {
                    await request('DELETE', `/api/groups/${encodeURIComponent(group.groupId)}/join-requests/mine`);
                    pending = false;
                    paint();
                    window.dispatchEvent(new CustomEvent('rotakip:membership-changed', { detail: { groupId: group.groupId } }));
                    sheet.close();
                } catch (error) {
                    content.querySelectorAll('button').forEach(item => { item.disabled = false; });
                    message(content, error.message);
                }
            });
        }

        button.addEventListener('click', async () => {
            if (busy) return;
            if (!ensureSignedIn()) return;
            const group = getGroup();
            if (!group?.groupId) return;
            if (pending) {
                confirmCancel(group);
                return;
            }
            busy = true;
            paint();
            try {
                const result = await request('POST', `/api/groups/${encodeURIComponent(group.groupId)}/join-requests`);
                if (result.joined) {
                    goToGroup(group.groupId);
                    return;
                }
                pending = true;
                window.dispatchEvent(new CustomEvent('rotakip:membership-changed', { detail: { groupId: group.groupId } }));
            } catch (error) {
                if (error.code === 'ALREADY_REQUESTED') {
                    // İstek zaten bekliyormuş (durum geç okundu): hata yerine "Onay bekliyor" gösterilir.
                    pending = true;
                    return;
                }
                // Hata kısa süre düğmenin üstünde yazılır, sonra düğme eski haline döner.
                busy = false;
                button.disabled = true;
                button.textContent = error.message || 'İstek gönderilemedi';
                window.setTimeout(paint, 2500);
                return;
            } finally {
                if (busy) {
                    busy = false;
                    paint();
                }
            }
        });

        window.addEventListener('rotakip:account-changed', refresh);
        window.addEventListener('rotakip:membership-changed', event => {
            if (event.detail?.groupId === getGroup()?.groupId) refresh();
        });
        refresh();
    }

    window.RoTaKipGroupMembership = {
        setupJoinButton,
        openJoin,
        openLinkCode,
        openInviteMembers,
        openGroupLink
    };
    // Eski çağıranlar (misafir kartı, grup dizini) için.
    window.RoTaKipInviteCode = { open: () => openLinkCode() };
})();

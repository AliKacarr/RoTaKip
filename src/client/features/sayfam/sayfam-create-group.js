// ==================== Sayfam › Grup kur ====================
// Sayfam'daki "Grup kur" düğmesi alttan açılan bir panel gösterir (grup resmi, ad, açıklama, görünürlük);
// kurulan grubun yöneticisi giriş yapmış hesaptır. POST /api/groups (group.routes.js) grubu kurar.
(function () {
    if (window.RoTaKipSayfamCreateGroup) return;

    const DEFAULT_GROUP_IMAGE = '/images/open-book.webp';
    let avatarListPromise = null;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    function loadGroupAvatars() {
        if (!avatarListPromise) {
            avatarListPromise = fetch('/api/group-avatars')
                .then(response => (response.ok ? response.json() : []))
                .then(list => (Array.isArray(list) ? list : []))
                .catch(() => {
                    avatarListPromise = null;
                    return [];
                });
        }
        return avatarListPromise;
    }

    function showMessage(form, message) {
        const element = form.querySelector('.sayfam-form-message');
        if (!element) return;
        element.textContent = message || '';
        element.hidden = !message;
    }

    function setBusy(form, busy) {
        form.querySelectorAll('button, input, select, textarea').forEach(element => { element.disabled = busy; });
        const submit = form.querySelector('.sayfam-submit');
        if (submit) submit.textContent = busy ? 'Kuruluyor…' : 'Grubu kur';
    }

    function navigate(path) {
        if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(path);
        else window.location.href = path;
    }

    function open() {
        const account = window.RoTaKipAccount;
        if (!account?.isSignedIn?.()) {
            window.RoTaKipAuthGate?.open();
            return;
        }
        if (!window.RoTaKipBottomSheet) return;

        const form = document.createElement('form');
        form.className = 'sayfam-form';
        form.noValidate = true;
        form.innerHTML = `
            <div class="sayfam-profile-image-editor">
                <span class="sayfam-group-image sayfam-group-preview" aria-hidden="true"></span>
                <div class="sayfam-profile-image-actions">
                    <label class="sayfam-action-button">
                        <i class="fa-solid fa-camera" aria-hidden="true"></i> Fotoğraf yükle
                        <input type="file" name="image" accept="image/*" hidden>
                    </label>
                    <button type="button" class="sayfam-action-button" data-remove-image hidden>Resmi kaldır</button>
                </div>
            </div>
            <label class="sayfam-field">
                <span>Grup adı</span>
                <input type="text" name="groupName" maxlength="40" placeholder="Grup adı giriniz" autocomplete="off">
            </label>
            <label class="sayfam-field">
                <span>Açıklama</span>
                <textarea name="description" maxlength="200" rows="3" placeholder="İsterseniz kısa bir açıklama yazın"></textarea>
            </label>
            <label class="sayfam-field">
                <span>Görünürlük</span>
                <select name="visibility">
                    <option value="public">Herkese açık</option>
                    <option value="private">Gizli grup</option>
                </select>
                <small class="sayfam-hint" data-visibility-hint></small>
            </label>
            <p class="sayfam-form-label">Hazır grup resimleri</p>
            <div class="sayfam-avatar-grid" aria-label="Hazır grup resimleri" aria-busy="true">${'<span class="sayfam-avatar-option is-group" aria-hidden="true"></span>'.repeat(12)}</div>
            <p class="sayfam-form-message" role="alert" hidden></p>
            <button type="submit" class="sayfam-submit">Grubu kur</button>`;
        const sheet = window.RoTaKipBottomSheet.open({ className: 'sayfam-sheet sayfam-create-group-sheet', title: 'Yeni grup kur', content: form });
        if (!sheet) return;

        const preview = form.querySelector('.sayfam-group-preview');
        const removeButton = form.querySelector('[data-remove-image]');
        const hint = form.querySelector('[data-visibility-hint]');
        // Resim taslaktır; grup kurulurken gönderilir: { type: 'avatar', path } | { type: 'file', file } | null
        let imageDraft = null;
        let previewUrl = null;

        const clearPreviewUrl = () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        };
        const renderPreview = () => {
            const src = (imageDraft?.type === 'avatar' ? imageDraft.path : previewUrl) || DEFAULT_GROUP_IMAGE;
            // Aynı <img> kullanılır ve yalnız resim değişince güncellenir; yoksa önizleme her çizimde yanıp söner.
            let image = preview.querySelector('img');
            if (!image) {
                image = document.createElement('img');
                image.alt = '';
                preview.append(image);
            }
            if (image.getAttribute('src') !== src) image.src = src;
            removeButton.hidden = !imageDraft;
            form.querySelectorAll('.sayfam-avatar-option').forEach(option => {
                option.classList.toggle('is-selected', imageDraft?.type === 'avatar' && option.dataset.avatar === imageDraft.path);
            });
        };
        const renderHint = () => {
            hint.textContent = form.elements.visibility.value === 'private'
                ? 'Yalnızca üyeler grubu görüntüleyebilir.'
                : 'Herkes bu grubu görüntüleyebilir.';
        };
        renderPreview();
        renderHint();

        loadGroupAvatars().then(list => {
            const grid = form.querySelector('.sayfam-avatar-grid');
            grid.removeAttribute('aria-busy');
            if (!list.length) {
                grid.innerHTML = '<span class="sayfam-avatar-loading">Hazır resim bulunamadı.</span>';
                return;
            }
            grid.innerHTML = list.map(item => `
                <button type="button" class="sayfam-avatar-option is-group" data-avatar="${escapeHtml(item.path)}" aria-label="Resmi seç">
                    <img class="sayfam-photo ${window.photoFadeClass(item.path)}" src="${escapeHtml(item.path)}" alt="" loading="lazy" width="56" height="56">
                </button>`).join('');
            renderPreview();
        });

        form.addEventListener('click', event => {
            const option = event.target.closest('[data-avatar]');
            if (option) {
                clearPreviewUrl();
                imageDraft = { type: 'avatar', path: option.dataset.avatar };
                renderPreview();
                showMessage(form, '');
                return;
            }
            if (event.target.closest('[data-remove-image]')) {
                clearPreviewUrl();
                imageDraft = null;
                renderPreview();
            }
        });
        form.elements.visibility.addEventListener('change', renderHint);
        form.elements.image.addEventListener('change', event => {
            const file = event.target.files?.[0];
            if (!file) return;
            clearPreviewUrl();
            previewUrl = URL.createObjectURL(file);
            imageDraft = { type: 'file', file };
            renderPreview();
            showMessage(form, '');
            event.target.value = '';
        });

        form.addEventListener('submit', async event => {
            event.preventDefault();
            const groupName = form.elements.groupName.value.trim();
            const description = form.elements.description.value.trim();
            if (!groupName) {
                showMessage(form, 'Grup ismi zorunludur.');
                return;
            }
            const formData = new FormData();
            formData.append('groupName', groupName);
            formData.append('description', description);
            formData.append('visibility', form.elements.visibility.value);
            if (imageDraft?.type === 'avatar') formData.append('selectedGroupAvatarPath', imageDraft.path);
            else if (imageDraft?.type === 'file') formData.append('groupImage', imageDraft.file);

            setBusy(form, true);
            showMessage(form, '');
            try {
                const response = await fetch('/api/groups', { method: 'POST', body: formData });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || !result.success) {
                    showMessage(form, result.error || 'Grup oluşturulamadı.');
                    setBusy(form, false);
                    return;
                }
                clearPreviewUrl();
                window.RoTaKipAccount?.refresh?.();
                window.invalidateRoTaKipGroupCache?.(result.group.groupId);
                sheet.close();
                navigate(`/grup/${encodeURIComponent(result.group.groupId)}/`);
            } catch (error) {
                console.error('Grup oluşturma hatası:', error);
                showMessage(form, 'Grup oluşturulurken bir hata oluştu. İnternet bağlantınızı kontrol edin.');
                setBusy(form, false);
            }
        });
        window.setTimeout(() => form.elements.groupName.focus({ preventScroll: true }), 80);
    }

    window.RoTaKipSayfamCreateGroup = { open };
})();

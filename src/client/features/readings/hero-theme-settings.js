/*
 * Okumalar › Yönetim › Grup bilgileri: kapak arka planı seçici (yalnız yönetici).
 * İki sekme: Renkler (group-bootstrap.js HERO_COLORS) ve Görseller (Yükle + yüklenen kapak + grup resmi,
 * ardından kategoriye göre Tefekkür paylaşımındaki hazır fotoğraflar). Telefonda seçenekler tek satırlık
 * yatay şerittir, geniş ekranda ızgara. Üstteki küçük önizleme kapağın nasıl görüneceğini gösterir.
 * Seçim hemen kaydedilir: POST /api/update-group-hero-theme/:groupId
 * Renkler sekmesindeki "Renk seç" kutusu ton/doygunluk/açıklık kaydırıcılarını açar ("renk:#rrggbb" kaydedilir).
 * Kapak resmi yükleme/kaldırma: POST /api/update-group-hero-image/:groupId (Dropbox), /api/remove-group-hero-image/:groupId
 * Kapağın kendisi group-bootstrap.js içindeki window.applyGroupHeroTheme ile boyanır.
 */
(function initializeHeroThemeSettings() {
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  const MAX_UPLOAD_SIDE = 1920;
  let saving = false;
  let uploading = false;
  let activeTab = null; // null: seçili arka planın sekmesi
  let activeCategory = null; // null: seçili fotoğrafın kategorisi ya da ilk kategori
  // Şu an çizili olanlar: sekme, kendi kutuları (Yükle / yüklenen kapak / grup resmi) ve fotoğraf kategorisi.
  let rendered = { tab: '', own: '', category: '' };
  // Renk Seç düzenleyicisi: açıkken kaydırıcılar kapağı canlı boyar; Uygula kaydeder, Vazgeç eski arka plana döner.
  let customOpen = false;
  let customBase = '';

  const hero = () => window.RoTaKipGroupHero;
  const group = () => window.currentGroupData || {};

  function escapeAttr(value) {
    return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function hasGroupPhoto() {
    return Boolean(window.isCustomGroupImage && window.isCustomGroupImage(group().groupImage));
  }

  function uploadedSrc() {
    return group().heroImage && window.safeImageSrc ? window.safeImageSrc(group().heroImage, '') : '';
  }

  function selected() {
    return hero().resolve(group().heroTheme);
  }

  function pictureCategory(key) {
    const picture = typeof key === 'string' && key.startsWith('resim:') ? key.slice(6) : '';
    const match = hero().PICTURE_GROUPS.find(item => item.pictures.includes(picture));
    return match ? match.key : null;
  }

  function currentTab(resolved) {
    if (activeTab) return activeTab;
    return resolved.gradient ? 'colors' : 'images';
  }

  function currentCategory(resolved) {
    return activeCategory || pictureCategory(resolved.key) || hero().PICTURE_GROUPS[0].key;
  }

  function option(key, label, inner, marker = '') {
    return `<button type="button" class="hero-theme-option" ${marker} data-theme="${escapeAttr(key)}" role="radio"
      aria-checked="false" aria-label="${escapeAttr(label)}" title="${escapeAttr(label)}">${inner}<i class="fa-solid fa-check hero-theme-check" aria-hidden="true"></i></button>`;
  }

  function imageInner(src, lazy = true) {
    return `<img class="hero-theme-swatch" src="${escapeAttr(src)}" alt="" ${lazy ? 'loading="lazy" ' : ''}decoding="async">`;
  }

  function colorOptions() {
    const custom = `<button type="button" class="hero-theme-option is-custom" data-hero-custom role="radio" aria-checked="false"
      aria-label="Renk seç" title="Kendi rengini seç"><span class="hero-theme-swatch"><i class="fa-solid fa-palette" aria-hidden="true"></i></span><i class="fa-solid fa-check hero-theme-check" aria-hidden="true"></i></button>`;
    return custom + hero().COLORS.map(color => option(
      color.key,
      color.label,
      `<span class="hero-theme-swatch" style="background: ${color.gradient}"></span>`
    )).join('');
  }

  function ownImageOptions() {
    const upload = `<button type="button" class="hero-theme-option is-upload" data-hero-own data-hero-upload ${uploading ? 'disabled' : ''}
      aria-label="Kapak resmi yükle" title="Cihazından kapak resmi yükle">
      <span class="hero-theme-swatch"><i class="fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-arrow-up-from-bracket'}" aria-hidden="true"></i><span>${uploading ? 'Yükleniyor' : 'Yükle'}</span></span>
    </button>`;
    const own = uploadedSrc()
      ? `<span class="hero-theme-own" data-hero-own>${option('yuklenen', 'Yüklediğin kapak', imageInner(uploadedSrc(), false))}
          <button type="button" class="hero-theme-remove" data-hero-remove aria-label="Yüklediğin kapağı kaldır" title="Kaldır"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>`
      : '';
    const photo = hasGroupPhoto()
      ? option('gorsel', 'Grup resmi', `${imageInner(window.safeImageSrc(group().groupImage, ''), false)}<span class="hero-theme-badge">Grup resmi</span>`, 'data-hero-own')
      : '';
    return upload + own + photo;
  }

  function pictureOptions(categoryKey) {
    const category = hero().PICTURE_GROUPS.find(item => item.key === categoryKey) || hero().PICTURE_GROUPS[0];
    return category.pictures.map((key, index) => option(`resim:${key}`, `${category.label} ${index + 1}`, imageInner(hero().pictureThumb(key)), 'data-hero-picture')).join('');
  }

  function categoryChips(categoryKey) {
    return hero().PICTURE_GROUPS.map(item => `
      <button type="button" class="hero-theme-cat${item.key === categoryKey ? ' is-active' : ''}" data-hero-cat="${item.key}" aria-pressed="${item.key === categoryKey}">${escapeAttr(item.label)}</button>`).join('');
  }

  function syncSelection(picker, resolved) {
    picker.querySelectorAll('.hero-theme-option[data-theme]').forEach(button => {
      const active = button.dataset.theme === resolved.key;
      button.classList.toggle('is-chosen', active);
      button.setAttribute('aria-checked', String(active));
      button.disabled = saving;
    });
    const customTile = picker.querySelector('[data-hero-custom]');
    if (customTile) {
      const chosen = Boolean(resolved.custom);
      const swatch = customTile.querySelector('.hero-theme-swatch');
      customTile.classList.toggle('is-chosen', chosen);
      customTile.classList.toggle('has-color', chosen);
      customTile.setAttribute('aria-checked', String(chosen));
      customTile.disabled = saving;
      if (swatch) swatch.style.background = chosen ? resolved.gradient : '';
    }
  }

  // ---- Renk Seç düzenleyicisi ----
  const customEditor = () => document.getElementById('heroThemeCustom');
  const customInputs = () => Object.fromEntries(Array.from(customEditor()?.querySelectorAll('[data-hero-hsl]') || []).map(input => [input.dataset.heroHsl, input]));

  function customHex() {
    const inputs = customInputs();
    return hero().hslToHex({ h: Number(inputs.h.value), s: Number(inputs.s.value), l: Number(inputs.l.value) });
  }

  function paintCustomTracks() {
    const inputs = customInputs();
    const h = Number(inputs.h.value);
    const s = Number(inputs.s.value);
    inputs.s.style.setProperty('--track', `linear-gradient(90deg, hsl(${h}, 0%, 40%), hsl(${h}, 100%, 40%))`);
    inputs.l.style.setProperty('--track', `linear-gradient(90deg, hsl(${h}, ${s}%, 6%), hsl(${h}, ${s}%, ${Math.round(hero().CUSTOM_MAX_LIGHTNESS / 2)}%), hsl(${h}, ${s}%, ${hero().CUSTOM_MAX_LIGHTNESS}%))`);
  }

  function openCustom() {
    const editor = customEditor();
    if (!editor) return;
    customOpen = true;
    customBase = group().heroTheme;
    const inputs = customInputs();
    const current = selected().custom;
    const hsl = current ? hero().hexToHsl(current) : { h: 230, s: 60, l: 40 };
    inputs.h.value = String(hsl.h);
    inputs.s.value = String(hsl.s);
    inputs.l.value = String(Math.min(hsl.l, hero().CUSTOM_MAX_LIGHTNESS));
    paintCustomTracks();
    editor.hidden = false;
    editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // Seçili özel renk yoksa ilk açılışta da kapak seçilen renkle boyanır.
    if (!current) previewCustom();
  }

  function closeCustom() {
    customOpen = false;
    const editor = customEditor();
    if (editor) editor.hidden = true;
  }

  function cancelCustom() {
    if (!customOpen) return;
    const base = customBase;
    closeCustom();
    applyLocally({ heroTheme: base });
    render();
  }

  function previewCustom() {
    paintCustomTracks();
    applyLocally({ heroTheme: `renk:${customHex()}` });
    render();
  }

  async function applyCustom() {
    if (saving || uploading) return;
    const theme = `renk:${customHex()}`;
    const previous = customBase;
    const previousImage = group().heroImage;
    closeCustom();
    if (theme === previous) {
      render();
      return;
    }
    saving = true;
    applyLocally({ heroTheme: theme, heroImage: null });
    render();
    try {
      await postJson(`/api/update-group-hero-theme/${encodeURIComponent(window.groupid)}`, { heroTheme: theme });
      window.invalidateRoTaKipGroupCache?.(window.groupid);
    } catch (error) {
      applyLocally({ heroTheme: previous, heroImage: previousImage });
      window.showNotification?.(error.message || 'Kapak arka planı kaydedilemedi', 'error');
    } finally {
      saving = false;
      render();
    }
  }

  // Önizlemedeki ad, kaydedilmemiş olsa da Grup adı alanına yazılanı izler.
  function syncPreviewName() {
    const name = document.querySelector('#heroThemePreview .hero-theme-preview-name');
    const typed = document.getElementById('groupName')?.value.trim();
    if (name) name.textContent = typed || group().groupName || 'Grup adı';
  }

  function renderPreview(resolved) {
    const preview = document.getElementById('heroThemePreview');
    if (!preview) return;
    const picture = resolved.key.startsWith('resim:') ? hero().pictureThumb(resolved.key.slice(6)) : '';
    const src = picture || resolved.src || '';
    preview.style.backgroundImage = src ? `url("${src.replace(/"/g, '%22')}")` : (resolved.gradient || '');
    preview.classList.toggle('has-photo', Boolean(src));
    syncPreviewName();
    const avatar = preview.querySelector('.hero-theme-preview-avatar');
    if (avatar) {
      const avatarSrc = !resolved.groupPhoto && group().groupImage ? window.safeImageSrc(group().groupImage, '') : '';
      avatar.hidden = !avatarSrc;
      if (avatarSrc && avatar.getAttribute('src') !== avatarSrc) avatar.src = avatarSrc;
    }
  }

  function render(options) {
    if (options && options.reset === true && customOpen) cancelCustom();
    const picker = document.getElementById('heroThemePicker');
    if (!picker || !hero()) return;
    const section = picker.closest('.hero-theme-section');
    const admin = typeof LocalStorageManager !== 'undefined' && LocalStorageManager.isAdmin();
    if (section) section.hidden = !admin;
    if (!admin) return;

    const resolved = selected();
    const tab = currentTab(resolved);
    const category = currentCategory(resolved);
    section.querySelectorAll('[data-hero-tab]').forEach(button => {
      const active = button.dataset.heroTab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    renderPreview(resolved);

    const cats = section.querySelector('.hero-theme-cats');
    const own = [uploadedSrc(), hasGroupPhoto() ? group().groupImage : '', uploading].join('|');
    // Yalnız değişen parça yeniden kurulur: sekme değişince hepsi, kategori değişince yalnız fotoğraflar,
    // yükleme/kaldırma olunca yalnız kendi kutuları. Kaydırma yeri korunur, seçili çerçeve yumuşakça geçer.
    if (tab !== rendered.tab || !picker.firstElementChild) {
      rendered = { tab, own, category };
      picker.className = `hero-theme-picker ${tab === 'colors' ? 'is-colors' : 'is-images'}`;
      picker.innerHTML = tab === 'colors' ? colorOptions() : ownImageOptions() + pictureOptions(category);
      if (cats) {
        cats.hidden = tab !== 'images';
        cats.innerHTML = tab === 'images' ? categoryChips(category) : '';
      }
      syncSelection(picker, resolved);
      picker.scrollLeft = 0;
      picker.querySelector('.is-chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      cats?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if (tab === 'images' && own !== rendered.own) {
      rendered.own = own;
      replaceTiles(picker, 'data-hero-own', ownImageOptions());
    }
    if (tab === 'images' && category !== rendered.category) {
      rendered.category = category;
      replaceTiles(picker, 'data-hero-picture', pictureOptions(category));
      cats?.querySelectorAll('[data-hero-cat]').forEach(chip => {
        const active = chip.dataset.heroCat === category;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(active));
      });
      picker.querySelector('[data-hero-picture]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    syncSelection(picker, resolved);
  }

  // Seçicideki işaretli kutuları (kendi kutuları ya da fotoğraflar) yerinde yenileriyle değiştirir.
  function replaceTiles(picker, marker, html) {
    const previous = Array.from(picker.children).filter(child => child.hasAttribute(marker));
    const template = document.createElement('template');
    template.innerHTML = html;
    const anchor = previous[0] || (marker === 'data-hero-own' ? picker.firstChild : null);
    picker.insertBefore(template.content, anchor);
    previous.forEach(child => child.remove());
  }

  function applyLocally(patch) {
    window.currentGroupData = { ...group(), ...patch };
    window.applyGroupHeroTheme?.(window.currentGroupData.heroTheme);
  }

  async function postJson(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body || {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'İşlem tamamlanamadı');
    return data;
  }

  async function select(theme) {
    if (saving || uploading || !theme || (theme === selected().key && !customOpen)) return;
    const previous = customOpen ? customBase : group().heroTheme;
    const previousImage = group().heroImage;
    closeCustom();
    saving = true;
    // Başka bir arka plan seçilince yüklenen kapak resmi sunucuda silinir; burada da bırakılır.
    applyLocally(theme === 'yuklenen' ? { heroTheme: theme } : { heroTheme: theme, heroImage: null });
    render();
    try {
      await postJson(`/api/update-group-hero-theme/${encodeURIComponent(window.groupid)}`, { heroTheme: theme });
      window.invalidateRoTaKipGroupCache?.(window.groupid);
    } catch (error) {
      applyLocally({ heroTheme: previous, heroImage: previousImage });
      window.showNotification?.(error.message || 'Kapak arka planı kaydedilemedi', 'error');
    } finally {
      saving = false;
      render();
    }
  }

  // Büyük fotoğraflar yüklemeden önce cihazda küçültülür (sunucu ayrıca WebP'ye çevirir).
  async function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || typeof createImageBitmap !== 'function') return file;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && file.size <= 1.5 * 1024 * 1024) {
        bitmap.close?.();
        return file;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
      return blob ? new File([blob], 'kapak.jpg', { type: 'image/jpeg' }) : file;
    } catch (_) {
      return file;
    }
  }

  async function upload(file) {
    if (!file || uploading) return;
    if (!/^image\//i.test(file.type)) {
      window.showNotification?.('Lütfen bir resim dosyası seç', 'error');
      return;
    }
    uploading = true;
    render();
    try {
      const image = await shrinkImage(file);
      if (image.size > MAX_UPLOAD_BYTES) throw new Error('Resim 5 MB\'tan büyük olamaz');
      const formData = new FormData();
      formData.append('heroImage', image, image.name || 'kapak.jpg');
      const response = await fetch(`/api/update-group-hero-image/${encodeURIComponent(window.groupid)}`, {
        method: 'POST',
        credentials: 'same-origin',
        body: formData
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Kapak resmi yüklenemedi');
      applyLocally({ heroImage: data.heroImage, heroTheme: data.heroTheme || 'yuklenen' });
      activeTab = 'images';
      window.invalidateRoTaKipGroupCache?.(window.groupid);
      window.showNotification?.('Kapak resmi yüklendi', 'success');
    } catch (error) {
      window.showNotification?.(error.message || 'Kapak resmi yüklenemedi', 'error');
    } finally {
      uploading = false;
      render();
    }
  }

  async function removeUploaded() {
    if (saving || uploading) return;
    if (!window.confirm('Yüklediğin kapak resmi kaldırılsın mı?')) return;
    saving = true;
    render();
    try {
      const data = await postJson(`/api/remove-group-hero-image/${encodeURIComponent(window.groupid)}`);
      applyLocally({ heroImage: null, heroTheme: data.heroTheme || group().heroTheme });
      window.invalidateRoTaKipGroupCache?.(window.groupid);
      window.showNotification?.('Kapak resmi kaldırıldı', 'success');
    } catch (error) {
      window.showNotification?.(error.message || 'Kapak resmi kaldırılamadı', 'error');
    } finally {
      saving = false;
      render();
    }
  }

  document.addEventListener('click', event => {
    const target = event.target;
    if (!target.closest || !target.closest('.hero-theme-section')) return;
    const tab = target.closest('[data-hero-tab]');
    if (tab) {
      if (tab.dataset.heroTab !== activeTab) cancelCustom();
      activeTab = tab.dataset.heroTab;
      render();
      return;
    }
    const category = target.closest('[data-hero-cat]');
    if (category) {
      activeCategory = category.dataset.heroCat;
      render();
      return;
    }
    if (target.closest('[data-hero-custom]')) {
      if (customOpen) cancelCustom();
      else openCustom();
      return;
    }
    if (target.closest('[data-hero-custom-apply]')) {
      void applyCustom();
      return;
    }
    if (target.closest('[data-hero-custom-cancel]')) {
      cancelCustom();
      return;
    }
    if (target.closest('[data-hero-remove]')) {
      void removeUploaded();
      return;
    }
    if (target.closest('[data-hero-upload]')) {
      document.getElementById('heroImageInput')?.click();
      return;
    }
    const choice = target.closest('.hero-theme-option[data-theme]');
    if (choice && choice.closest('#heroThemePicker')) void select(choice.dataset.theme);
  });

  document.addEventListener('input', event => {
    if (event.target.id === 'groupName') syncPreviewName();
    else if (customOpen && event.target.matches && event.target.matches('[data-hero-hsl]')) previewCustom();
  });

  document.addEventListener('change', event => {
    if (event.target.id !== 'heroImageInput') return;
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    void upload(file);
  });

  window.renderHeroThemePicker = render;
  window.addEventListener('rotakip:auth-changed', render);
})();

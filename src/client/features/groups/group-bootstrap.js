// ============================================================================
// YENİ YEREL DEPOLAMA SİSTEMİ
// ============================================================================

const externalScriptLoads = new Map();

window.loadExternalScriptOnce = function loadExternalScriptOnce(src, isReady) {
  if (typeof isReady === 'function' && isReady()) {
    return Promise.resolve();
  }
  if (externalScriptLoads.has(src)) {
    return externalScriptLoads.get(src);
  }

  const loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      externalScriptLoads.delete(src);
      reject(new Error(`Harici script yüklenemedi: ${src}`));
    };
    document.head.appendChild(script);
  });

  externalScriptLoads.set(src, loadPromise);
  return loadPromise;
};

window.ensureHtml2Canvas = async function ensureHtml2Canvas() {
  await window.loadExternalScriptOnce(
    'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
    () => typeof window.html2canvas !== 'undefined'
  );
  return window.html2canvas;
};

window.runWhenElementNearViewport = function runWhenElementNearViewport(selector, task, rootMargin = '800px') {
  const target = document.querySelector(selector);
  if (!target || typeof task !== 'function') return;

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    Promise.resolve()
      .then(task)
      .catch(error => console.error(`${selector} ertelenmiş yükleme hatası:`, error));
  };

  if (!('IntersectionObserver' in window)) {
    start();
    return;
  }

  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer.disconnect();
      start();
    }
  }, { rootMargin, threshold: 0.01 });

  observer.observe(target);
};

function waitForLayoutPaint() {
  return new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

// Giriş serisi artırıldığında bildirim göster
window.showStreakNotification = function showStreakNotification(name, streak) {
  console.log('Giriş serisi artırıldı4');
  // Önceki karşılama bildirimi hâlâ ekrandaysa üst üste ikinci bir tane eklenmez.
  document.querySelectorAll('.toast-streak').forEach(existing => existing.remove());
  const toast = document.createElement('div');
  toast.className = 'toast toast-streak';
  toast.innerHTML = `
    <div style="display: flex; align-items: center; gap: 9px;">
      <div style="width: 24px; height: 24px; flex: 0 0 auto;">
        <img src="/images/fire.webp" alt="Fire" style="width: 100%; height: 100%; object-fit: contain;">
      </div>
      <div>
        <div style="font-weight: bold; font-size: 15px; line-height: 1.25;">Hoş geldin ${window.escapeHtml(name)}!</div>
        <div style="font-size: 13px; line-height: 1.25;">Giriş serin ${window.escapeHtml(streak)} oldu.</div>
      </div>
    </div>
  `;
  
  // Animasyon CSS'i ekle
  const style = document.createElement('style');
  style.textContent = `
    @keyframes streakPulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.1); }
    }
  `;
  document.head.appendChild(style);
  document.body.appendChild(toast);
  
  
  // Bildirim azcık daha uzun (5 saniye) kalsın
  setTimeout(() => {
    toast.classList.add('toast-hide');
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
      if (style.parentNode) {
        style.parentNode.removeChild(style);
      }
    }, 300);
  }, 5000);
}

// Yetki bilgisi yalnızca sunucu oturumundan gelir; bu sınıf sadece sayfa içi UI durumunu tutar.
class LocalStorageManager {
  static getGroups() {
    const user = this.getCurrentUserInfo();
    return user ? { [user.groupId]: user.userId } : {};
  }

  static removeUserFromGroup(groupId) {
    if (this.currentUser?.groupId === groupId) this.currentUser = null;
  }

  static getCurrentUserId() {
    return this.currentUser?.userId || null;
  }

  static getCurrentUserInfo() {
    return this.currentUser;
  }

  static loginUser(groupId, userId, userAuthority, userName, groupName, name) {
    this.currentUser = { groupId, userId: String(userId), userAuthority, userName, groupName, name: name || '' };
    window.dispatchEvent(new Event('rotakip:auth-changed'));
  }

  static logoutUser() {
    const wasLoggedIn = Boolean(this.currentUser);
    this.currentUser = null;
    if (wasLoggedIn) window.dispatchEvent(new Event('rotakip:auth-changed'));
  }

  static clearCookies() {
    ['groups', 'groupid', 'userid', 'userAuthority', 'userName', 'groupName', 'name', 'firstDayOfWeek']
      .forEach(key => localStorage.removeItem(key));
  }

  // Kullanıcının giriş yapıp yapmadığını kontrol et
  static isUserLoggedIn() {
    const userInfo = this.getCurrentUserInfo();
    return userInfo !== null;
  }

  // Admin yetkisi kontrolü
  static isAdmin() {
    const userInfo = this.getCurrentUserInfo();
    return userInfo && userInfo.userAuthority === 'admin';
  }

  // Member yetkisi kontrolü
  static isMember() {
    const userInfo = this.getCurrentUserInfo();
    return userInfo && userInfo.userAuthority === 'member';
  }
}
LocalStorageManager.currentUser = null;

// URL'den grup ID'sini çıkarma fonksiyonu
window.getGroupIdFromUrl = function getGroupIdFromUrl() {
  const path = window.location.pathname;

  // Kanonik format: /grup/grup-kimligi/
  const canonicalMatch = path.match(/^\/grup\/([^/?]+)\/?$/i);
  if (canonicalMatch) {
    return decodeURIComponent(canonicalMatch[1]);
  }
  
  // Eski format: /groupid=grup-kimligi
  const groupIdMatch = path.match(/\/groupid=([^\/\?]+)/);
  if (groupIdMatch) {
    const decodedGroupId = decodeURIComponent(groupIdMatch[1]);
    return decodedGroupId;
  }
  
  // Eski format desteği (geriye uyumluluk için)
  const segments = path.split('/').filter(segment => segment !== '');
  if (segments.length > 0) {
    let groupId = segments[0];
    if (groupId.includes(':')) {
      groupId = groupId.split(':')[0];
    }
    groupId = decodeURIComponent(groupId);
    groupId = groupId.replace(/[^a-zA-Z0-9_-çğıöşüÇĞIİÖŞÜ]/g, '');
    return groupId;
  }

  return null;
};

// URL'den davet parametrelerini kontrol etme fonksiyonu
window.getInviteParams = function getInviteParams() {
  const urlParams = new URLSearchParams(window.location.search);
  const invite = urlParams.get('invite');
  const quickLogin = urlParams.get('quick-login');
  
  // URL'de quick-login parametresi var mı kontrol et
  const hasQuickLogin = quickLogin !== null;
  
  return {
    hasInvite: hasQuickLogin && invite,
    inviteToken: invite
  };
};

// Global grup ID değişkeni
window.groupid = getGroupIdFromUrl();
window.currentGroupData = null;
if (!Object.hasOwn(window, 'initialAllData')) window.initialAllData = null;

window.resetRoTaKipGroupBootstrap = function resetRoTaKipGroupBootstrap(groupId, options = {}) {
  window.groupid = groupId || getGroupIdFromUrl();
  window.currentGroupData = null;
  window.currentSessionUser = null;
  window.currentGroupVisibility = null;
  window.rotakipGroupContextReady = false;
  window.rotakipGroupBootstrapPromise = null;
  window.initialAllData = null;
  if (options.preserveSession !== true) LocalStorageManager.logoutUser();
};

window.applyResolvedGroupContext = function applyResolvedGroupContext(context) {
  if (!context || context.groupId !== window.groupid) return;

  const group = context.group || null;
  const user = context.user || null;
  window.currentGroupData = group;
  window.currentGroupVisibility = group?.visibility || 'public';
  window.currentSessionUser = user;

  if (user) {
    LocalStorageManager.loginUser(
      context.groupId,
      user._id,
      user.authority,
      user.username,
      group?.groupName || '',
      user.name
    );
  } else {
    LocalStorageManager.logoutUser();
  }

  window.syncGroupManagementVisibility?.();
};

window.normalizeAmountType = function normalizeAmountType(value) {
  return value === 'dakika' ? 'dakika' : 'sayfa';
};

window.getCurrentAmountType = function getCurrentAmountType() {
  return window.normalizeAmountType(window.currentGroupData && window.currentGroupData.amountType);
};

window.getCurrentAmountTypeLabel = function getCurrentAmountTypeLabel() {
  const amountType = window.getCurrentAmountType();
  return amountType.charAt(0).toUpperCase() + amountType.slice(1);
};

window.setCurrentAmountType = function setCurrentAmountType(value) {
  const amountType = window.normalizeAmountType(value);
  window.currentGroupData = { ...(window.currentGroupData || {}), amountType };
  window.dispatchEvent(new CustomEvent('rotakip:amount-type-changed', {
    detail: { amountType }
  }));
};

window.normalizeReadingEditPolicy = function normalizeReadingEditPolicy(value) {
  return value === 'today' || value === 'today_yesterday' ? value : 'all';
};

window.getCurrentReadingEditPolicy = function getCurrentReadingEditPolicy() {
  return window.normalizeReadingEditPolicy(
    window.currentGroupData && window.currentGroupData.readingEditPolicy
  );
};

window.setCurrentReadingEditPolicy = function setCurrentReadingEditPolicy(value) {
  const readingEditPolicy = window.normalizeReadingEditPolicy(value);
  window.currentGroupData = { ...(window.currentGroupData || {}), readingEditPolicy };
  window.dispatchEvent(new CustomEvent('rotakip:reading-edit-policy-changed', {
    detail: { readingEditPolicy }
  }));
};

async function initializeAuthSystem() {
  
  // Admin sayfaları için çerezleri silme
  const currentPath = window.location.pathname;
  if (currentPath === '/login-logs.html' || currentPath === '/access-logs.html') {
    return true;
  }
  
  // Eski sürümden kalan, güvenilir olmayan kimlik alanlarını temizle.
  LocalStorageManager.clearCookies();
  
  // 2. URL'deki grup ID'sini al
  const groupid = getGroupIdFromUrl();
  if (!groupid) {
    return false;
  }

  try {
    const resolvedContext = window.__rotakipResolvedGroupContext;
    let data;
    if (resolvedContext && resolvedContext.groupId === groupid) {
      window.currentGroupData = resolvedContext.group;
      if (!resolvedContext.user) return false;
      data = { group: resolvedContext.group, user: resolvedContext.user };
    } else {
      const response = await fetch(`/api/auth/me/${groupid}`);
      if (!response.ok) {
        return false;
      }
      data = await response.json();
    }

    const user = data.user;

    if (!data.group) {
      return false;
    }

    window.currentGroupData = data.group;
    window.currentSessionUser = user;
    
    // Giriş serisi güncelle (sayfa yüklendiğinde kontrol et)
    window.loginStreakUpdatePromise = fetch('/api/update-login-streak', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        userId: user._id,
        groupId: groupid
      })
    })
      .then(async streakResponse => {
        if (streakResponse.ok) {
          const streakData = await streakResponse.json();
          user.loginStreak = streakData.loginStreak;

          // Giriş serisi bilgisini UI'da güncelle
          const streakNumber = document.querySelector('.streak-number');
          if (streakNumber) {
            streakNumber.textContent = streakData.loginStreak;
          }

          // Giriş serisi artırıldıysa bildirim göster
          if (streakData.streakIncreased && user.name) {
            showStreakNotification(user.name, streakData.loginStreak);
          }
          return streakData;
        }
        return null;
      })
      .catch(streakError => console.error('Giriş serisi güncelleme hatası:', streakError));
    
    // Kullanıcı profil bilgilerini UI'da güncelle
    const profileUsername = document.getElementById('profileUsername');
    const profileMemberName = document.getElementById('profileMemberName');
    const profileImagePreview = document.getElementById('profileImagePreview');
    
    if (profileUsername && user.name) {
      profileUsername.textContent = user.name;
    }
    if (profileMemberName && user.username) {
      profileMemberName.textContent = user.username;
    }
    if (profileImagePreview && user.profileImage) {
      profileImagePreview.src = user.profileImage;
    }
    
    // 7. 5 çerezi yeniden oluştur
    LocalStorageManager.loginUser(
      groupid,
      user._id,
      user.authority,
      user.username,
      data.group.groupName,
      user.name
    );
    
  
    // UI güncellemelerini tetikle
    if (typeof window.syncGroupManagementVisibility === 'function') {
      window.syncGroupManagementVisibility();
    }
    
    return true;
    
  } catch (error) {
    console.error('❌ Yetki kontrolü hatası:', error);
    return false;
  }
}

// Grup doğrulama fonksiyonu
async function validateGroup() {
  try {
    let group = window.currentGroupData;

    if (!group) {
      const response = await fetch(`/api/group/${window.groupid}`);

      if (!response.ok) {
        if (response.status === 404) {
          window.location.href = '/gruplar';
          return false;
        }
        throw new Error('Grup doğrulama hatası');
      }

      const data = await response.json();
      group = data.group;
      window.currentGroupData = group;
    }
    window.currentGroupVisibility = group.visibility || 'public';

    // Davet parametrelerini kontrol et
    const inviteParams = getInviteParams();
    
    // Eğer davet linki ile gelinmişse hoşgeldiniz panelini aç
    if (inviteParams.hasInvite) {
      try {
        // Token doğrulama
        const encodedGroupId = encodeURIComponent(window.groupid);
        const response = await fetch(`/api/verify-invite/${encodedGroupId}?invite=${encodeURIComponent(inviteParams.inviteToken)}`);
        
        if (!response.ok) {
          // 404 veya başka hata - temiz grup linkine yönlendir
          const cleanUrl = `/grup/${encodeURIComponent(window.groupid)}/`;
          window.location.href = cleanUrl;
          return false;
        }
        
        const data = await response.json();

        if (data.success) {
          // Geçerli token - hoşgeldiniz panelini aç
          if (typeof window.showWelcomeInviteModal === 'function') {
            await window.showWelcomeInviteModal(group, data);
          }
          return 'invite'; // Davet akışında okuma verilerini henüz yükleme
        } else {
          // Geçersiz token - temiz grup linkine yönlendir
          const cleanUrl = `/grup/${encodeURIComponent(window.groupid)}/`;
          window.location.href = cleanUrl;
          return false;
        }
      } catch (error) {
        console.error('Token doğrulama hatası:', error);
        // Hata durumunda da temiz grup linkine yönlendir
        const cleanUrl = `/grup/${encodeURIComponent(window.groupid)}/`;
        window.location.href = cleanUrl;
        return false;
      }
    }
    
    // Grup visibility kontrolü (sadece normal linkler için)
    if (group.visibility === 'private') {
      // Kullanıcı giriş yapmış mı kontrol et
      if (!LocalStorageManager.isUserLoggedIn()) {
        // Giriş yapmamışsa login modal'ı aç
        const groupsAuthLoginModal = document.getElementById('groupsAuthLoginModal');
        if (groupsAuthLoginModal) {
          // Private grup erişimi için modal açıldığını işaretle
          window.isPrivateGroupAccessModal = true;
          
          showModal(groupsAuthLoginModal);
          
          // Modal içindeki bilgilendirme mesajını güncelle
          const loginTitle = document.querySelector('#groupsAuthLoginModal .groups-auth-login-modal-title h2');
          if (loginTitle) {
            loginTitle.textContent = 'Gizli Gruba Erişim';
          }
          
          const loginSubtitle = document.querySelector('#groupsAuthLoginModal .groups-auth-login-modal-subtitle');
          if (loginSubtitle) {
            loginSubtitle.textContent = 'Bu grup gizlidir. Erişim için giriş yapmanız gerekmektedir.';
          }
          
          // Bilgilendirme mesajını göster
          const infoMessage = document.getElementById('groupsAuthLoginInfoMessage');
          const infoText = document.getElementById('groupsAuthLoginInfoText');
          if (infoMessage && infoText) {
            infoText.textContent = 'Bu grubu görüntülemek için giriş yapmanız veya üye olmanız gerekmektedir.';
            infoMessage.style.display = 'flex';
          }
        }
        return false;
      }
    }
    
    return true;
  } catch (error) {
    console.error('Grup doğrulama hatası:', error);
    window.location.href = '/gruplar';
    return false;
  }
}

// Grup kapağının arka planı (UserGroup.heroTheme; sunucuda group-settings.js aynı anahtarları doğrular):
// - "gorsel": yöneticinin cihazından yüklediği grup resmi (hazır avatar ya da resim yoksa İndigo),
// - "yuklenen": yalnız kapak için yüklenen resim (UserGroup.heroImage),
// - renk anahtarı: aşağıdaki renk geçişleri,
// - "renk:#rrggbb": yöneticinin Renk Seç ile belirlediği özel renk,
// - "resim:<grup>-<n>": Tefekkür paylaşımındaki hazır fotoğraflar (quote-card.js PICTURE_GROUPS ile aynı liste).
const DEFAULT_GROUP_IMAGE = '/images/open-book.webp';
const HERO_COLORS = Object.freeze([
  ['indigo', 'İndigo', '#4e54c8', '#6a6fe0', '#8f94fb'],
  ['lavanta', 'Lavanta', '#6d4bc2', '#8b6fd6', '#b39ddb'],
  ['mor', 'Mor', '#4c1d95', '#7c3aed', '#a78bfa'],
  ['gece-mavisi', 'Gece mavisi', '#172554', '#1d4ed8', '#60a5fa'],
  ['okyanus', 'Okyanus', '#0369a1', '#0ea5e9', '#7dd3fc'],
  ['gok', 'Gök', '#2563eb', '#06b6d4', '#67e8f9'],
  ['turkuaz', 'Turkuaz', '#155e75', '#0891b2', '#22d3ee'],
  ['zumrut', 'Zümrüt', '#0f766e', '#14b8a6', '#5eead4'],
  ['orman', 'Orman', '#14532d', '#15803d', '#4ade80'],
  ['zeytin', 'Zeytin', '#3f4a1a', '#65772b', '#a3b35a'],
  ['kehribar', 'Kehribar', '#92400e', '#d97706', '#fbbf24'],
  ['gunbatimi', 'Gün batımı', '#ea580c', '#f472b6', '#fbbf24'],
  ['mercan', 'Mercan', '#be123c', '#f97316', '#fdba74'],
  ['gul', 'Gül', '#be185d', '#ec4899', '#f9a8d4'],
  ['bordo', 'Bordo', '#4c0519', '#9f1239', '#e11d48'],
  ['toprak', 'Toprak', '#5c2a0e', '#9a5b20', '#d6a35c'],
  ['kahve', 'Kahve', '#2b1b12', '#6b4226', '#a47148'],
  ['gece', 'Gece', '#0f172a', '#1e293b', '#475569'],
  ['grafit', 'Grafit', '#1f2937', '#4b5563', '#9ca3af'],
  ['siyah', 'Siyah', '#000000', '#141414', '#333333']
].map(([key, label, ...stops]) => Object.freeze({ key, label, gradient: `linear-gradient(135deg, ${stops[0]} 0%, ${stops[1]} 55%, ${stops[2]} 100%)` })));
const HERO_PICTURE_GROUPS = Object.freeze([
  ['gece', 'Uzay', 8], ['gokyuzu', 'Gökyüzü', 8], ['deniz', 'Deniz', 8], ['doga', 'Doğa', 8], ['daglar', 'Dağlar', 8],
  ['kis', 'Kış', 6], ['col', 'Çöl ve Kanyon', 8], ['sis', 'Sis ve Huzur', 6], ['cicek', 'Çiçekler', 6]
].map(([key, label, count]) => Object.freeze({
  key,
  label,
  pictures: Object.freeze(Array.from({ length: count }, (_unused, index) => `${key}-${index + 1}`))
})));
const HERO_PICTURE_KEYS = new Set(HERO_PICTURE_GROUPS.flatMap(group => group.pictures));

// Özel renk ("renk:#rrggbb"): kapak yazısı beyaz olduğundan açıklık en çok HERO_CUSTOM_MAX_LIGHTNESS olabilir.
const HERO_CUSTOM_PATTERN = /^renk:(#[0-9a-f]{6})$/;
const HERO_CUSTOM_MAX_LIGHTNESS = 56;

function heroHexToHsl(hex) {
  const value = Number.parseInt(String(hex).slice(1), 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: Math.round(h * 60), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function heroHslToHex({ h, s, l }) {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = n => {
    const k = (n + h / 30) % 12;
    const color = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(color * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

// Seçilen renkten sabit renklerdekine benzer üç duraklı geçiş: koyu → seçilen renk → açık.
function heroCustomGradient(hex) {
  const { h, s, l } = heroHexToHsl(hex);
  const light = Math.min(l, HERO_CUSTOM_MAX_LIGHTNESS);
  const stop = (hue, lightness) => `hsl(${(hue + 360) % 360}, ${s}%, ${Math.max(4, Math.min(86, lightness))}%)`;
  return `linear-gradient(135deg, ${stop(h - 6, light - 12)} 0%, ${stop(h, light)} 55%, ${stop(h + 8, light + 16)} 100%)`;
}

window.isCustomGroupImage = function isCustomGroupImage(src) {
  return Boolean(src) && !String(src).startsWith('/groupAvatars/') && src !== DEFAULT_GROUP_IMAGE;
};

// Seçili anahtarı ve kapağın nasıl boyanacağını çözer: { key, gradient } ya da { key, src, groupPhoto }.
function resolveGroupHero(theme, source) {
  const color = HERO_COLORS.find(item => item.key === theme);
  if (color) return { key: color.key, gradient: color.gradient };
  const custom = typeof theme === 'string' ? HERO_CUSTOM_PATTERN.exec(theme) : null;
  if (custom) return { key: theme, gradient: heroCustomGradient(custom[1]), custom: custom[1] };
  const picture = typeof theme === 'string' && theme.startsWith('resim:') ? theme.slice(6) : '';
  if (HERO_PICTURE_KEYS.has(picture)) return { key: theme, src: `/images/share-backgrounds/${picture}.webp` };
  const uploaded = theme === 'yuklenen' && source.heroImage ? window.safeImageSrc(source.heroImage, '') : '';
  if (uploaded) return { key: 'yuklenen', src: uploaded };
  if (window.isCustomGroupImage(source.groupImage)) {
    return { key: 'gorsel', src: window.safeImageSrc(source.groupImage, DEFAULT_GROUP_IMAGE), groupPhoto: true };
  }
  return { key: HERO_COLORS[0].key, gradient: HERO_COLORS[0].gradient };
}

window.RoTaKipGroupHero = Object.freeze({
  COLORS: HERO_COLORS,
  PICTURE_GROUPS: HERO_PICTURE_GROUPS,
  pictureThumb: key => `/images/share-backgrounds/${key}-thumb.webp`,
  CUSTOM_MAX_LIGHTNESS: HERO_CUSTOM_MAX_LIGHTNESS,
  hexToHsl: heroHexToHsl,
  hslToHex: heroHslToHex,
  customGradient: heroCustomGradient,
  resolve: (theme, group) => resolveGroupHero(theme, group || window.currentGroupData || {})
});

window.applyGroupHeroTheme = function applyGroupHeroTheme(theme, group) {
  const hero = document.getElementById('okumalarHero');
  if (!hero) return;
  const source = group || window.currentGroupData || {};
  const resolved = resolveGroupHero(theme, source);
  hero.dataset.heroTheme = resolved.key.split(':')[0];
  hero.dataset.heroPhoto = String(Boolean(resolved.src));
  hero.style.background = resolved.gradient || '';
  const cover = document.getElementById('okumalarHeroCover');
  if (cover) setHeroCoverImage(cover, resolved.src || '');
  // Arka plan grup resminin kendisi değilse grup resmi adın üstünde kare bir görsel olarak gösterilir.
  const avatar = document.getElementById('okumalarHeroAvatar');
  if (avatar) {
    const avatarSrc = !resolved.groupPhoto && source.groupImage ? window.safeImageSrc(source.groupImage, '') : '';
    setHeroAvatar(avatar, avatarSrc);
  }
};

// Kare grup resmi opaklık geçişiyle belirir/kaybolur: resim yüklenince açılır, şak diye çıkmaz.
function setHeroAvatar(avatar, src) {
  window.clearTimeout(avatar._hideTimer);
  if (!src) {
    avatar.classList.remove('is-visible');
    // Kaybolma geçişi bitince yerden de kalkar; bu arada yeniden istenirse (yukarıdaki clearTimeout) kalır.
    avatar._hideTimer = window.setTimeout(() => {
      avatar.hidden = true;
      avatar.removeAttribute('src');
    }, 300);
    return;
  }
  const show = () => window.requestAnimationFrame(() => {
    void avatar.offsetWidth; // gizliden yeni açıldıysa geçiş 0'dan başlasın
    avatar.classList.add('is-visible');
  });
  if (avatar.getAttribute('src') !== src) {
    avatar.classList.remove('is-visible');
    avatar.onload = show;
    avatar.src = src;
  } else if (avatar.complete && avatar.naturalWidth) {
    show();
  } else {
    avatar.onload = show;
  }
  avatar.hidden = false;
}

// Resim önce arka planda yüklenir; hazır olunca kapak yumuşakça (opacity geçişiyle) açılır, şak diye belirmez.
function setHeroCoverImage(cover, imgSrc) {
  if (!imgSrc) {
    cover.dataset.heroSrc = '';
    cover.classList.remove('has-image');
    cover.style.backgroundImage = '';
    return;
  }
  if (cover.dataset.heroSrc === imgSrc) return;
  cover.dataset.heroSrc = imgSrc;
  cover.classList.remove('has-image');
  const loader = new Image();
  const show = () => {
    if (cover.dataset.heroSrc !== imgSrc) return;
    cover.style.backgroundImage = `url("${imgSrc.replace(/"/g, '%22')}")`;
    window.requestAnimationFrame(() => {
      if (cover.dataset.heroSrc === imgSrc) cover.classList.add('has-image');
    });
  };
  loader.onload = () => (typeof loader.decode === 'function' ? loader.decode().catch(() => {}).then(show) : show());
  loader.onerror = () => {
    if (cover.dataset.heroSrc === imgSrc) cover.dataset.heroSrc = '';
  };
  loader.src = imgSrc;
}

// Yönetici grup resmini değiştirince/kaldırınca kapağı ve tema seçiciyi tazeler.
window.setGroupHeroImage = function setGroupHeroImage(url) {
  window.currentGroupData = { ...(window.currentGroupData || {}), groupImage: url || null };
  window.applyGroupHeroTheme(window.currentGroupData.heroTheme);
  window.renderHeroThemePicker?.();
};

// Title'ı grup adına göre güncelleme fonksiyonu
async function updatePageTitle() {
  const pageTitle = document.getElementById('page-title');
  const secretAdminLogin = document.getElementById('secretAdminLogin');
  
  if (!pageTitle && !secretAdminLogin) return;

  const groupId = getGroupIdFromUrl();
  if (!groupId) return;

  try {
    let group = window.currentGroupData;
    if (!group) {
      const response = await fetch(`/api/group/${groupId}`);
      if (!response.ok) return;
      const data = await response.json();
      group = data.group;
      window.currentGroupData = group;
    }

    if (group) {
      const groupName = group.groupName;
      
      if (secretAdminLogin) {
        const title = document.createElement('h1');
        title.className = 'okumalar-hero-name';
        title.textContent = groupName;
        secretAdminLogin.replaceChildren(title);
      }
      window.applyGroupHeroTheme(group.heroTheme, group);
      if (typeof window.updateOkumalarHeroMeta === 'function') window.updateOkumalarHeroMeta();
    }
  } catch (error) {
    console.error('Grup bilgisi alınamadı:', error);
  }
}

// URL'den _r parametresini temizleme fonksiyonu
function cleanUrlFromRefreshParam() {
  const url = new URL(window.location.href);
  if (url.searchParams.has('_r')) {
    url.searchParams.delete('_r');
    // URL'yi temizle ama sayfa yenileme yapma
    window.history.replaceState({}, '', url.toString());
  }
}

// Grup shell'i tarafından çağrılan ortak başlangıç işlemi. Sekmeye özgü
// çizimler haftalık/istatistik modüllerinin init fonksiyonlarında yapılır.
window.initializeGroupPage = async function initializeGroupPage() {
  if (window.rotakipGroupBootstrapPromise) return window.rotakipGroupBootstrapPromise;

  window.rotakipGroupBootstrapPromise = (async function bootstrapGroupPage() {
  try {
    
    // Sayfa oturumu (okumalar-core.js'teki 20 dakikalık süre) yoksa ya da dolmuşsa yeniden başlar.
    // Veriler bu açılışta zaten sunucudan taze alındığı için sayfayı yenilemeye gerek yoktur.
    const sessionStartTimeKey = 'pageSessionStartTime';
    const lastSession = parseInt(localStorage.getItem(sessionStartTimeKey), 10);
    const now = Date.now();
    const maxSessionDuration = 20 * 60 * 1000; // 20 dakika
    if (!lastSession || (now - lastSession) > maxSessionDuration) {
      localStorage.setItem(sessionStartTimeKey, now.toString());
    }
    
    // URL'den _r parametresini temizle
    cleanUrlFromRefreshParam();
    
    // Admin sayfaları için özel kontrol
    const currentPath = window.location.pathname;
    if (currentPath === '/login-logs.html' || currentPath === '/access-logs.html') {
      // Admin sayfaları için çerezleri silmeden devam et
      return;
    }
    
    // Grup ID'si yoksa ana sayfaya yönlendir
    if (window.groupid === null) {
      console.log('❌ Group ID is null, redirecting to home');
      window.location.href = '/gruplar';
      return;
    }

    // YENİ YETKİ KONTROLÜ SİSTEMİ
    await initializeAuthSystem();
    
    // Sayfa ziyaretini erken logla; sonraki yüklemelerde hata olsa bile kaydı kaçırmayalım.
    logPageVisit().catch(err => console.error('Sayfa ziyareti loglama hatası:', err));

    // Grup doğrulama
    const canContinue = await validateGroup();
    if (!canContinue) return;
    if (canContinue === 'invite') {
      return { ready: true, invite: true, groupId: window.groupid };
    }

    // Title'ı güncelle
    updatePageTitle();


    // Global veri deposu başlatma
    if (!window.GlobalDataStore) {
      class GlobalDataStore {
        constructor() {
          this.groupId = null;
          this.users = [];
          this.stats = [];
          this.userMap = new Map(); // userId -> user
          this.statMap = new Map(); // userId -> { date: status }
          this.statsByUser = new Map(); // userId -> okuma kayıtları
          this.statRecordIndex = new Map(); // userId + date -> this.stats index
          this.userReadingCounts = new Map(); // userId -> okudum count
          this.userUnreadCounts = new Map(); // userId -> okumadım count
          this.longestStreaks = []; // [{ userId, name, profileImage, streak, startDate, endDate }]
          this.longestStreaksReady = false;
          this.longestStreaksPromise = null;
        }

        async init(groupId) {
          let data = window.initialAllData;
          if (!data || !data.group || data.group.groupId !== groupId) {
            const res = await fetch(`/api/all-data/${groupId}`);
            data = await res.json();
          }
          window.initialAllData = null;
          this.replaceData(groupId, data);
        }

        replaceData(groupId, data) {
          this.groupId = groupId;
          this.users = Array.isArray(data.users) ? data.users : [];
          const sessionUser = window.currentSessionUser;
          const currentUser = sessionUser && this.users.find(user => String(user._id) === String(sessionUser._id));
          if (currentUser) Object.assign(currentUser, sessionUser);
          this.stats = Array.isArray(data.stats) ? data.stats : [];
          this._rebuildIndexes();
        }

        _rebuildIndexes() {
          this.userMap.clear();
          this.statMap.clear();
          this.statsByUser.clear();
          this.statRecordIndex.clear();
          this.userReadingCounts.clear();
          this.userUnreadCounts.clear();
          this.longestStreaksReady = false;
          this.longestStreaksPromise = null;

          for (const u of this.users) {
            const userId = String(u._id);
            this.userMap.set(userId, u);
            this.statMap.set(userId, {});
            this.statsByUser.set(userId, []);
            this.userReadingCounts.set(userId, 0);
            this.userUnreadCounts.set(userId, 0);
          }

          for (let statIndex = 0; statIndex < this.stats.length; statIndex++) {
            const s = this.stats[statIndex];
            const userId = String(s.userId);
            if (!this.statMap.has(userId)) {
              this.statMap.set(userId, {});
              this.statsByUser.set(userId, []);
            }
            this.statMap.get(userId)[s.date] = s.status;
            this.statsByUser.get(userId).push(s);
            this.statRecordIndex.set(this._statKey(userId, s.date), statIndex);
            if (s.status === 'okudum') {
              this.userReadingCounts.set(userId, (this.userReadingCounts.get(userId) || 0) + 1);
            } else if (s.status === 'okumadım') {
              this.userUnreadCounts.set(userId, (this.userUnreadCounts.get(userId) || 0) + 1);
            }
          }
        }

        getAllData() {
          return { users: this.users.slice(), stats: this.stats.slice() };
        }

        getUsers() { return this.users.slice(); }
        getStats() { return this.stats.slice(); }
        getUserMap() { return this.userMap; }
        getStatMap() { return this.statMap; }
        getUserById(userId) { return this.userMap.get(String(userId)) || null; }
        getStatsForUser(userId) { return this.statsByUser.get(String(userId)) || []; }
        getUserReadingCount(userId) { return this.userReadingCounts.get(String(userId)) || 0; }
        getUserReadingCounts() { return this.userReadingCounts; }

        _statKey(userId, date) {
          return `${String(userId)}\u0000${String(date)}`;
        }

        // Bir üyenin alanlarını (ör. readingGoal) yeniden indirmeden günceller.
        patchUser(userId, fields) {
          const idStr = String(userId);
          const mapped = this.userMap.get(idStr);
          if (mapped) Object.assign(mapped, fields);
          const listed = this.users.find(user => user && String(user._id) === idStr);
          if (listed && listed !== mapped) Object.assign(listed, fields);
        }

        patchUsersLastCongratulated(items) {
          if (!Array.isArray(items)) return;
          for (const it of items) {
            const uid = it.userId;
            const leagueName = it.leagueName;
            if (!uid || !leagueName) continue;
            const u = this.userMap.get(String(uid));
            if (u) u.lastCongratulatedLeague = leagueName;
            const idStr = String(uid);
            for (let i = 0; i < this.users.length; i++) {
              const x = this.users[i];
              if (x && (x._id === uid || String(x._id) === idStr)) {
                x.lastCongratulatedLeague = leagueName;
                break;
              }
            }
          }
        }

        _buildLongestStreakForUser(u) {
            const map = this.statMap.get(String(u._id)) || {};
            const okDates = Object.keys(map).filter(d => map[d] === 'okudum').sort();
            let maxStreak = 0, currentStreak = 0;
            let streakStart = null, streakEnd = null;
            let maxStart = null, maxEnd = null;

            for (let i = 0; i < okDates.length; i++) {
              const prev = i > 0 ? new Date(okDates[i - 1]) : null;
              const curr = new Date(okDates[i]);
              if (i === 0 || (prev && (curr - prev) === 86400000)) {
                currentStreak++;
                if (currentStreak === 1) streakStart = okDates[i];
                streakEnd = okDates[i];
              } else {
                if (currentStreak > maxStreak) {
                  maxStreak = currentStreak; maxStart = streakStart; maxEnd = streakEnd;
                }
                currentStreak = 1; streakStart = okDates[i]; streakEnd = okDates[i];
              }
            }
            if (currentStreak > maxStreak) {
              maxStreak = currentStreak; maxStart = streakStart; maxEnd = streakEnd;
            }
            return { userId: u._id, name: u.name, profileImage: u.profileImage, streak: maxStreak, startDate: maxStart, endDate: maxEnd };
        }

        async _buildLongestStreaks() {
          // Sunucudan almak yerine eldeki stats üzerinden hesapla
          const results = [];
          for (const u of this.users) {
            results.push(this._buildLongestStreakForUser(u));
          }
          results.sort((a, b) => b.streak - a.streak);
          this.longestStreaks = results;
          this.longestStreaksReady = true;
          return results;
        }

        ensureLongestStreaks() {
          if (this.longestStreaksReady) return Promise.resolve(this.longestStreaks);
          if (!this.longestStreaksPromise) {
            this.longestStreaksPromise = Promise.resolve()
              .then(() => this._buildLongestStreaks())
              .finally(() => { this.longestStreaksPromise = null; });
          }
          return this.longestStreaksPromise;
        }

        getLongestStreaks() { return this.longestStreaks.slice(); }

        // Özet istatistik: okudum/okumadım sayıları
        getReadingStatsSummary() {
          const summary = [];
          for (const u of this.users) {
            const userId = String(u._id);
            const okudum = this.userReadingCounts.get(userId) || 0;
            const okumadim = this.userUnreadCounts.get(userId) || 0;
            summary.push({ userId: u._id, name: u.name, profileImage: u.profileImage, okudum, okumadim });
          }
          return summary;
        }

        // UI güncellemelerinden çağrılacak: hem cache’i hem dizi’yi günceller
        // Manuel tıklamada amount yalnızca açıkça verilirse yazılır
        // choice verilirse (çetele formu; null dahil) satır tam olarak yazılır: seçilen yazı seçeneği saklanır
        // ve miktar gönderilmediyse önceki miktar korunmaz. Verilmezse eski davranış (yalnız durum değişir).
        applyLocalUpdate(userId, date, status, amount, choice) {
          const uid = String(userId);
          const statKey = this._statKey(uid, date);
          const indexedPosition = this.statRecordIndex.get(statKey);
          const idx = Number.isInteger(indexedPosition) ? indexedPosition : -1;
          const previous = idx >= 0 ? this.stats[idx] : null;
          const previousStatus = previous ? previous.status : '';
          const amountNum =
            amount !== undefined && amount !== null && amount !== ''
              ? Number(amount)
              : null;
          const hasAmount = Number.isFinite(amountNum);

          if (status) {
            const newObj = { userId, date, status };
            const explicit = choice !== undefined;
            if (explicit && choice) newObj.choice = String(choice);
            if (hasAmount) {
              newObj.amount = amountNum;
            } else if (!explicit && status === 'okudum' && idx >= 0) {
              const prevAmount = Number(this.stats[idx].amount);
              if (Number.isFinite(prevAmount)) newObj.amount = prevAmount;
            }
            if (idx >= 0) {
              this.stats[idx] = newObj;
            } else {
              this.statRecordIndex.set(statKey, this.stats.length);
              this.stats.push(newObj);
            }
          } else {
            if (idx >= 0) {
              const lastIndex = this.stats.length - 1;
              if (idx !== lastIndex) {
                const moved = this.stats[lastIndex];
                this.stats[idx] = moved;
                this.statRecordIndex.set(this._statKey(moved.userId, moved.date), idx);
              }
              this.stats.pop();
              this.statRecordIndex.delete(statKey);
            }
          }

          if (!this.statMap.has(uid)) this.statMap.set(uid, {});
          if (!this.statsByUser.has(uid)) this.statsByUser.set(uid, []);

          const userStatMap = this.statMap.get(uid);
          const userStats = this.statsByUser.get(uid);
          const userStatIndex = userStats.findIndex(s => s.date === date);
          if (status) {
            const stored = this.stats[this.statRecordIndex.get(statKey)];
            userStatMap[date] = status;
            if (userStatIndex >= 0) userStats[userStatIndex] = stored;
            else userStats.push(stored);
          } else {
            delete userStatMap[date];
            if (userStatIndex >= 0) userStats.splice(userStatIndex, 1);
          }

          if (previousStatus !== status) {
            if (previousStatus === 'okudum') {
              this.userReadingCounts.set(uid, Math.max(0, (this.userReadingCounts.get(uid) || 0) - 1));
            } else if (previousStatus === 'okumadım') {
              this.userUnreadCounts.set(uid, Math.max(0, (this.userUnreadCounts.get(uid) || 0) - 1));
            }
            if (status === 'okudum') {
              this.userReadingCounts.set(uid, (this.userReadingCounts.get(uid) || 0) + 1);
            } else if (status === 'okumadım') {
              this.userUnreadCounts.set(uid, (this.userUnreadCounts.get(uid) || 0) + 1);
            }
          }

          const user = this.userMap.get(uid);
          if (user) {
            const longest = this._buildLongestStreakForUser(user);
            const longestIndex = this.longestStreaks.findIndex(item => String(item.userId) === uid);
            if (longestIndex >= 0) this.longestStreaks[longestIndex] = longest;
            else this.longestStreaks.push(longest);
            this.longestStreaks.sort((a, b) => b.streak - a.streak);
          }
        }
      }
      window.GlobalDataStore = GlobalDataStore;
    }

    // GlobalDataStore instance kontrolü ve güncelleme
    // Eğer instance yoksa veya grup ID değiştiyse yeniden oluştur
    if (!window.globalDataStore || window.globalDataStore.groupId !== window.groupid) {
      window.globalDataStore = new window.GlobalDataStore();
    }
    // Her sayfa yüklendiğinde verilerin güncel olması için init et
    await window.globalDataStore.init(window.groupid);

    await waitForLayoutPaint();
    window.rotakipGroupContextReady = true;
    window.dispatchEvent(new CustomEvent('rotakip:group-context-ready', {
      detail: {
        groupId: window.groupid,
        group: window.currentGroupData,
        user: window.currentSessionUser || null
      }
    }));
    return { ready: true, groupId: window.groupid };

  } catch (error) {
    console.error('Sayfa yüklenirken hata oluştu:', error);
    window.rotakipGroupBootstrapPromise = null;
    throw error;
  }
  }());

  return window.rotakipGroupBootstrapPromise;
};

// Eski doğrudan HTML kullanımında geriye uyumluluk. Yeni shell başlangıcı
// fragmentleri yerleştirdikten sonra initializeGroupPage'i kendisi çağırır.
document.addEventListener('DOMContentLoaded', function () {
  if (!document.body.classList.contains('app-shell-body')) {
    window.initializeGroupPage();
  }
});

// Grup değişikliğinde title'ı güncelle
window.addEventListener('popstate', function() {
  updatePageTitle();
});

// Private grup erişimi için modal açıldığını belirten flag
window.isPrivateGroupAccessModal = false;



// ============================================================================
// YARDIMCI FONKSİYONLAR
// ============================================================================

// Yetkisiz erişim kontrolü
async function logUnauthorizedAccess(action) {
  if (localStorage.getItem('cookieConsent') !== 'accepted') {
    return;
  }

  const userName = LocalStorageManager.getCurrentUserInfo()?.userName;
  if (!userName) {
    return;
  }

  // Ad blocker veya güvenlik yazılımı kontrolü
  if (typeof fetch === 'undefined') {
    return;
  }

  try {
    const deviceInfo = {
      userAgent: navigator.userAgent,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height,
    };

    const response = await fetch('/api/log-unauthorized', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        action, 
        deviceInfo,
        groupId: getGroupIdFromUrl(),
        userName: userName
      })
    });
    
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
  } catch (error) {
    // Sadece gerçek hataları logla, ad blocker'ları sessizce geç
    if (error.name === 'TypeError' && error.message.includes('Failed to fetch')) {
    } else {
      console.error('Error logging unauthorized access:', error);
      // Recursive call'u kaldırdık çünkü sonsuz döngüye sebep olabilir
    }
  }
}

// Site activity log'u (çerez onayına bağlı değildir)
async function logSiteActivityEvent(action, options = {}) {
  if (!action || typeof fetch === 'undefined') {
    return;
  }

  const payload = {
    action,
    groupId: options.groupId || getGroupIdFromUrl() || null,
    userName: Object.prototype.hasOwnProperty.call(options, 'userName')
      ? options.userName
      : (LocalStorageManager.getCurrentUserInfo()?.userName || null),
    deviceInfo: {
      userAgent: navigator.userAgent,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height
    }
  };

  const endpoints = ['/api/visit-event', '/api/log-visit'];
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (response.ok) {
        return;
      }
    } catch (error) {
      if (!(error.name === 'TypeError' && error.message.includes('Failed to fetch'))) {
        console.error('Error logging site activity event:', error);
      }
    }
  }
}

window.logSiteActivityEvent = logSiteActivityEvent;

window.logActionForAudit = function logActionForAudit(action, options = {}) {
  if (typeof logUnauthorizedAccess === 'function') {
    logUnauthorizedAccess(action);
  }
  if (typeof logSiteActivityEvent === 'function') {
    logSiteActivityEvent(action, options);
  }
};

// Sayfa ziyaretleri kontrolü
async function logPageVisit() {
  const groupId = getGroupIdFromUrl();
  const userName = LocalStorageManager.getCurrentUserInfo()?.userName || null;


  if (!groupId) {
    console.log('[logPageVisit] atlandı: groupId bulunamadı');
    return;
  }

  // Ad blocker veya güvenlik yazılımı kontrolü
  if (typeof fetch === 'undefined') {
    console.log('[logPageVisit] atlandı: fetch tanımsız');
    return;
  }
  
  try {
    const deviceInfo = {
      userAgent: navigator.userAgent,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height,
    };

    const payload = JSON.stringify({
      action: 'grup_görüntüleme',
      deviceInfo,
      groupId: groupId,
      userName: userName || null
    });
    const endpoints = ['/api/visit-event', '/api/log-visit'];
    let logged = false;
    let lastError = null;

    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload
        });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        console.log('[logPageVisit] endpoint başarılı:', endpoint);
        logged = true;
        break;
      } catch (endpointError) {
        lastError = endpointError;
        console.warn('[logPageVisit] endpoint başarısız:', endpoint, endpointError?.message || endpointError);
      }
    }

    if (!logged) {
      throw lastError || new Error('Tüm log endpoint denemeleri başarısız oldu');
    }
    
  } catch (error) {
    // Sadece gerçek hataları logla, ad blocker'ları sessizce geç
    if (error.name === 'TypeError' && error.message.includes('Failed to fetch')) {
      console.warn('[logPageVisit] fetch başarısız (muhtemel adblocker/ağ):', error.message);
    } else {
      console.error('Error logging page visit:', error);
    }
  }
}

function attachScrollFadeInObserver(target) {
  if (!target) return;
  target.classList.add('scroll-fade-in');
  target.classList.add('visible');
}

window.observeScrollFadeIn = function observeScrollFadeInSelector(selector) {
  if (typeof selector === 'string') {
    document.querySelectorAll(selector).forEach(attachScrollFadeInObserver);
    return;
  }
  if (selector instanceof Element) {
    attachScrollFadeInObserver(selector);
  }
};

window.initScrollFadeInElements = function initScrollFadeInElements() {
  [
    '#articlesContainer',
    '.quote-section',
    '.quote-section-image',
    '.video-card:not(.loading-card)'
  ].forEach(window.observeScrollFadeIn);

};

document.addEventListener('DOMContentLoaded', window.initScrollFadeInElements);

document.addEventListener('DOMContentLoaded', function() {
  // Footer-bottom'a tıklanınca pageSessionStartTime bilgisini ve şu anki zamanı göster
  const footerBottom = document.querySelector('.footer-bottom');
  if (footerBottom) {
    footerBottom.addEventListener('click', function() {
      const sessionStartTimeKey = 'pageSessionStartTime';
      const sessionStartTime = parseInt(localStorage.getItem(sessionStartTimeKey) || '0');

      if (sessionStartTime > 0) {
        // Oturum başlangıç zamanı
        const date = new Date(sessionStartTime);
        const formattedDate = date.toLocaleDateString('tr-TR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
        });
        const formattedTime = date.toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });

        // Şu anki zaman
        const now = new Date();
        const currentDate = now.toLocaleDateString('tr-TR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
        });
        const currentTime = now.toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });

        const message = 
          `Oturum Başlangıç Zamanı:\n${formattedDate} ${formattedTime}\n\n` +
          `Şu Anki Zaman:\n${currentDate} ${currentTime}`;
        alert(message);
      } else {
        alert('Oturum başlangıç zamanı bulunamadı.');
      }
    });

    // Tıklanabilir olduğunu göstermek için cursor'u değiştir
    footerBottom.style.cursor = 'pointer';
  }
});

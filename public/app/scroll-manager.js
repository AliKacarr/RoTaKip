let bound = false;
let routeEnabled = false;
// Rota dışından (örn. Tefekkür > İlahi bölümü) istenen açma; rota değişince sıfırlanmaz.
let extraEnabled = false;
// Dışarıdan (örn. İlahi alt çalar çubuğu açıkken) kaydırma eşiğine bakmadan gösterme isteği.
let extraShow = false;
let button = null;

// `detail.enabled`: düğmeyi bu bölümde açar/kapatır; `detail.show`: eşiği beklemeden görünür kılar.
// Yalnız olayda bulunan alan güncellenir.
window.addEventListener('rotakip:scroll-to-top-visibility', event => {
  const detail = event.detail || {};
  if ('enabled' in detail) extraEnabled = Boolean(detail.enabled);
  if ('show' in detail) extraShow = Boolean(detail.show);
  updateButtonVisibility();
});

function updateButtonVisibility() {
  if (!button) return;
  // Uzun sayfalarda 700px'ten sonra; kısa sayfalarda ise dibe varınca da gösterilir (700px'e hiç ulaşılamayabilir).
  const root = document.documentElement;
  const atBottom = window.scrollY > 160 && window.innerHeight + window.scrollY >= root.scrollHeight - 80;
  const enabled = routeEnabled || extraEnabled;
  const shouldShow = enabled && (extraShow || window.scrollY > 700 || atBottom);
  const changed = button.classList.contains('show') !== shouldShow;
  button.hidden = !enabled;
  button.classList.toggle('show', shouldShow);
  button.classList.toggle('hidden', !shouldShow);
  // Mini oynatıcı görünen düğmenin üstünde durur (mini-edge-tab.css).
  if (changed) window.dispatchEvent(new Event('rotakip:mini-corner-change'));
}

export function initializeScrollManager() {
  if (bound) return;
  bound = true;
  button = document.getElementById('scrollToTopBtn');
  if (!button) return;
  let frame = null;
  const update = () => {
    frame = null;
    updateButtonVisibility();
  };
  window.addEventListener('scroll', () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(update);
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(update);
  }, { passive: true });
  button.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  update();
}

export function setScrollToTopEnabled(isEnabled) {
  routeEnabled = Boolean(isEnabled);
  updateButtonVisibility();
}

export function resetRouteScroll() {
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
}

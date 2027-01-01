/*
 * Alttan açılan panel (bottom sheet). Telefonda ekranın altına yapışır, geniş ekranda
 * ortalanmış pencere olur. Esc, arka plana dokunma, kapatma düğmesi ve aşağı sürükleme kapatır.
 *
 * Üstten açılan panellerde placement: 'top' sürükleme yönünü tersine çevirir.
 *   const sheet = window.RoTaKipBottomSheet.open({ title, subtitle, content, className, backdropClassName, onOpened, onClose });
 *   sheet.body   // içerik kapsayıcısı
 *   sheet.reveal(() => sheet.body.replaceChildren(list))   // büyük içeriği gizliyken yerleştirir, hazır olunca belirtir
 *   sheet.close()
 */
(function initializeBottomSheet() {
  if (window.RoTaKipBottomSheet) return;

  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  // Kapanış animasyonu (bottom-sheet.css --sheet-slide) bitince panel kaldırılır; pay, geç başlayan ilk kare içindir.
  const CLOSE_MS = 380;
  const openSheets = [];
  let sheetSequence = 0;

  function appendContent(target, content) {
    if (content == null) return;
    if (content instanceof Node) target.appendChild(content);
    else target.insertAdjacentHTML('beforeend', String(content));
  }

  function open(options = {}) {
    sheetSequence += 1;
    const titleId = `rkSheetTitle${sheetSequence}`;
    const previousFocus = document.activeElement;

    const backdrop = document.createElement('div');
    backdrop.className = `rk-sheet-backdrop ${options.backdropClassName || ''}`.trim();

    const sheet = document.createElement('div');
    sheet.className = `rk-sheet ${options.className || ''}`.trim();
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    if (options.title) sheet.setAttribute('aria-labelledby', titleId);
    else if (options.ariaLabel) sheet.setAttribute('aria-label', options.ariaLabel);

    const handle = document.createElement('div');
    handle.className = 'rk-sheet-handle';
    handle.setAttribute('aria-hidden', 'true');

    const header = document.createElement('div');
    header.className = 'rk-sheet-header';
    const headings = document.createElement('div');
    headings.className = 'rk-sheet-headings';
    if (options.title) {
      const title = document.createElement('h2');
      title.className = 'rk-sheet-title';
      title.id = titleId;
      title.textContent = options.title;
      headings.appendChild(title);
    }
    if (options.subtitle) {
      const subtitle = document.createElement('p');
      subtitle.className = 'rk-sheet-subtitle';
      subtitle.textContent = options.subtitle;
      headings.appendChild(subtitle);
    }
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'rk-sheet-close';
    closeButton.setAttribute('aria-label', 'Kapat');
    closeButton.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    header.append(headings, closeButton);

    const body = document.createElement('div');
    body.className = 'rk-sheet-body';
    appendContent(body, options.content);

    sheet.append(handle, header, body);
    backdrop.appendChild(sheet);
    document.body.appendChild(backdrop);
    document.body.classList.add('rk-sheet-open');

    let closed = false;
    let openingTimer = 0;
    let fillGeneration = 0;
    const api = {
      element: sheet,
      body,
      reveal,
      close
    };

    // Büyük içerik (kitap listesi…) yerleşirken tarayıcı bir an takılır. Belirme aynı anda başlarsa kare atlar
    // ve panel titrer gibi görünür: içerik önce gizliyken yerleşip çizilir, opaklık geçişi ondan sonra başlar.
    function reveal(update) {
      const generation = ++fillGeneration;
      sheet.classList.add('is-filling');
      try {
        update();
      } finally {
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          if (generation === fillGeneration) sheet.classList.remove('is-filling');
        }));
      }
    }

    function onKeyDown(event) {
      if (event.defaultPrevented || openSheets[openSheets.length - 1] !== api) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(sheet.querySelectorAll(FOCUSABLE)).filter(element => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    function close() {
      if (closed) return;
      closed = true;
      const index = openSheets.indexOf(api);
      if (index >= 0) openSheets.splice(index, 1);
      document.removeEventListener('keydown', onKeyDown);
      sheet.removeEventListener('transitionend', onOpenTransitionEnd);
      window.clearTimeout(openingTimer);
      if (resizeObserver) resizeObserver.disconnect();
      if (contentObserver) contentObserver.disconnect();
      backdrop.classList.remove('is-open');
      // Body sınıfı bütün sayfanın stilini yeniden hesaplatır; kapanış animasyonu bitince kaldırılır.
      window.setTimeout(() => {
        backdrop.remove();
        if (!openSheets.length) document.body.classList.remove('rk-sheet-open');
      }, CLOSE_MS);
      if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      if (typeof options.onClose === 'function') options.onClose();
    }

    // İçerik açıldıktan sonra (istek listesi, çetele verisi…) dolup panelin boyu değişirse üst kenar
    // bir kerede sıçramasın: eski yükseklikten yenisine yumuşakça geçilir.
    // Ekran yüksekliği değiştiyse (eski uygulama sürümünde klavye açıldı/kapandı) boy geçişi yapılmaz.
    // Güncel uygulamada klavye yalnızca panelin alt dolgusunu (bottom-sheet.css --keyboard-inset, CSS geçişi)
    // değiştirir; içerik kutusu küçülse de dış boy (offsetHeight) aynı kaldıkça buradaki boy geçişi çalışmaz.
    // Sonradan eklenen (ya da hidden'ı kalkan) öğeler paneli büyütüp küçültüyorsa bir kerede belirmez:
    // boy geçişi sürerken gizli kalır, panel yeni boyuna oturunca opaklıkla belirir. Boyu değiştirmeyen
    // yeniden çizimler (seçim, chip…) olduğu gibi kalır.
    let lastHeight = 0;
    let lastViewportHeight = window.innerHeight;
    let resizing = false;
    let resizeObserver = null;
    let contentObserver = null;
    // Son değişiklikte eklenen öğeler: boy geçişi aynı karede (ResizeObserver, çizimden önce) başlarsa gizlenir.
    const added = new Set();
    let addedGeneration = 0;
    const entering = new Set();

    function collectAdded(node) {
      if (node instanceof HTMLElement && !node.hidden) added.add(node);
    }

    function hideAdded() {
      added.forEach(element => {
        if (!element.isConnected || element.hidden) return;
        element.classList.remove('rk-sheet-revealing');
        element.classList.add('rk-sheet-entering');
        entering.add(element);
      });
      added.clear();
    }

    function revealEntering() {
      if (!entering.size) return;
      const items = Array.from(entering);
      entering.clear();
      items.forEach(element => {
        element.classList.add('rk-sheet-revealing');
        element.classList.remove('rk-sheet-entering');
      });
      window.setTimeout(() => {
        items.forEach(element => {
          if (!element.classList.contains('rk-sheet-entering')) element.classList.remove('rk-sheet-revealing');
        });
      }, 320);
    }

    if (typeof ResizeObserver === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      contentObserver = new MutationObserver(mutations => {
        // Açılışta gövde zaten bütünüyle opaklıkla belirir.
        if (closed || !sheet.classList.contains('is-ready')) return;
        mutations.forEach(mutation => {
          if (mutation.type === 'attributes') collectAdded(mutation.target);
          else mutation.addedNodes.forEach(collectAdded);
        });
        if (!added.size) return;
        // Boy değişmediyse ResizeObserver hiç gelmez; iki kare sonra liste unutulur.
        const generation = ++addedGeneration;
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          if (generation === addedGeneration) added.clear();
        }));
      });
      contentObserver.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      resizeObserver = new ResizeObserver(() => {
        if (closed || resizing || sheet.classList.contains('is-dragging')) return;
        const next = sheet.offsetHeight;
        const previous = lastHeight;
        lastHeight = next;
        const viewportChanged = window.innerHeight !== lastViewportHeight;
        lastViewportHeight = window.innerHeight;
        // Panel yükselirken (içerik henüz gizli) gelen boy değişimi yükselme geçişini kesmesin;
        // boy geçişi ancak panel yerine oturduktan sonra çalışır.
        if (!sheet.classList.contains('is-ready')) return;
        if (viewportChanged || !previous || Math.abs(next - previous) < 2) return;
        resizing = true;
        hideAdded();
        sheet.classList.add('is-resizing');
        sheet.style.transition = 'none';
        sheet.style.height = `${previous}px`;
        void sheet.offsetHeight;
        sheet.style.transition = 'height 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease, transform 0.25s ease';
        sheet.style.height = `${next}px`;
        const finish = () => {
          sheet.removeEventListener('transitionend', onEnd);
          window.clearTimeout(timer);
          sheet.style.transition = '';
          sheet.style.height = '';
          sheet.classList.remove('is-resizing');
          resizing = false;
          lastHeight = sheet.offsetHeight;
          revealEntering();
        };
        const onEnd = event => { if (event.target === sheet && event.propertyName === 'height') finish(); };
        const timer = window.setTimeout(finish, 400);
        sheet.addEventListener('transitionend', onEnd);
      });
      resizeObserver.observe(sheet);
    }

    // Dokunmatikte arkadaki sayfa kaymasın: panelde kaydırılabilir bir yere dokunulmadıysa hareket yutulur.
    // Kaydırılabilir yerlerde sınırı aşan hareket sayfaya geçmez (.rk-sheet-body overscroll-behavior).
    let lockTouch = false;
    backdrop.addEventListener('touchstart', event => {
      lockTouch = event.touches.length === 1 && !canScrollInside(event.target);
    }, { passive: true });
    backdrop.addEventListener('touchmove', event => {
      if (lockTouch && event.cancelable) event.preventDefault();
    }, { passive: false });

    function canScrollInside(target) {
      if (!(target instanceof Element) || target.closest('input[type="range"]')) return true;
      for (let node = target; node && node !== backdrop; node = node.parentElement) {
        const tall = node.scrollHeight > node.clientHeight;
        const wide = node.scrollWidth > node.clientWidth;
        if (!tall && !wide) continue;
        const { overflowX, overflowY } = window.getComputedStyle(node);
        if ((tall && /auto|scroll/.test(overflowY)) || (wide && /auto|scroll/.test(overflowX))) return true;
      }
      return false;
    }

    closeButton.addEventListener('click', close);
    backdrop.addEventListener('click', event => {
      if (event.target === backdrop) close();
    });
    document.addEventListener('keydown', onKeyDown);

    // İçerik kaydırılabiliyorsa önce metni kaydır. Panel geldiği kenara sürüklenerek kapanır.
    const fromTop = options.placement === 'top';
    const direction = fromTop ? -1 : 1;
    const sheetMode = window.matchMedia('(max-width: 768px)');
    const drag = { state: 'idle', startX: 0, startY: 0, offset: 0, lastY: 0, lastTime: 0, velocity: 0 };

    function isScrolledInside(target) {
      for (let node = target; node && node !== sheet; node = node.parentElement) {
        if (fromTop ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) {
          const overflowY = window.getComputedStyle(node).overflowY;
          if (overflowY === 'auto' || overflowY === 'scroll' || node.tagName === 'TEXTAREA') return true;
        }
      }
      return false;
    }

    function setDragOffset(offset) {
      drag.offset = offset;
      sheet.style.transform = `translateY(${direction * offset}px)`;
      const progress = Math.min(1, offset / Math.max(1, sheet.offsetHeight));
      backdrop.style.setProperty('--sheet-dimming', String(1 - progress));
    }

    function resetDragStyles() {
      sheet.classList.remove('is-dragging');
      sheet.style.transform = '';
      backdrop.style.removeProperty('--sheet-dimming');
    }

    sheet.addEventListener('touchstart', event => {
      drag.state = 'idle';
      if (closed || (!fromTop && !sheetMode.matches) || event.touches.length !== 1) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest('input[type="range"], [data-sheet-no-drag]')) return;
      if (isScrolledInside(target)) return;
      const touch = event.touches[0];
      drag.state = 'pending';
      drag.startX = touch.clientX;
      drag.startY = touch.clientY;
      drag.lastY = touch.clientY;
      drag.lastTime = event.timeStamp;
      drag.velocity = 0;
      drag.offset = 0;
    }, { passive: true });

    sheet.addEventListener('touchmove', event => {
      if (drag.state === 'idle') return;
      const touch = event.touches[0];
      const dx = touch.clientX - drag.startX;
      const dy = direction * (touch.clientY - drag.startY);
      if (drag.state === 'pending') {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        // Ters yöndeki ya da yatay hareketi kaydırmaya bırak.
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          drag.state = 'idle';
          return;
        }
        drag.state = 'dragging';
        sheet.classList.add('is-dragging');
        if (document.activeElement instanceof HTMLElement && sheet.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      }
      if (event.cancelable) event.preventDefault();
      const elapsed = event.timeStamp - drag.lastTime;
      if (elapsed > 0) drag.velocity = direction * (touch.clientY - drag.lastY) / elapsed;
      drag.lastY = touch.clientY;
      drag.lastTime = event.timeStamp;
      setDragOffset(Math.max(0, dy));
    }, { passive: false });

    const endDrag = () => {
      const wasDragging = drag.state === 'dragging';
      drag.state = 'idle';
      if (!wasDragging) return;
      const shouldClose = drag.offset > Math.min(120, sheet.offsetHeight * 0.3) || (drag.offset > 30 && drag.velocity > 0.5);
      // Satır içi stiller kalkınca CSS geçişi panelin bulunduğu yerden kapanışa ya da geri yerine akar.
      resetDragStyles();
      if (shouldClose) {
        backdrop.classList.add('is-flung');
        close();
      }
    };
    sheet.addEventListener('touchend', endDrag);
    sheet.addEventListener('touchcancel', endDrag);

    function finishOpening() {
      sheet.removeEventListener('transitionend', onOpenTransitionEnd);
      window.clearTimeout(openingTimer);
      sheet.classList.add('is-ready');
      if (typeof options.onOpened === 'function') reveal(() => options.onOpened(api));
    }

    function onOpenTransitionEnd(event) {
      if (event.target === sheet && event.propertyName === 'transform') finishOpening();
    }

    openSheets.push(api);
    // Başlangıç stili hesaplanmadan sınıf eklenirse geçiş atlanır (panel bir kerede belirir). Önce düzeni
    // zorla hesaplatıp, içerik çizimi bitince (çift kare) açılışı başlatıyoruz.
    void sheet.offsetHeight;
    window.requestAnimationFrame(() => {
      if (closed) return;
      window.requestAnimationFrame(() => {
        if (closed) return;
        backdrop.classList.add('is-open');
        const autofocus = sheet.querySelector('[data-autofocus]') || closeButton;
        autofocus.focus({ preventScroll: true });
        if (closed) return;
        // Panel tam boyuyla yükselir; içerik açılış bitince hazırlanır ve belirir.
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          finishOpening();
        } else {
          sheet.addEventListener('transitionend', onOpenTransitionEnd);
          openingTimer = window.setTimeout(finishOpening, 420);
        }
      });
    });
    return api;
  }

  function closeAll() {
    openSheets.slice().forEach(sheet => sheet.close());
  }

  window.RoTaKipBottomSheet = Object.freeze({ open, closeAll });
})();

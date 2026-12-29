/*
 * Okumalar › Ben bölümü.
 * - Giriş kartı: okuma alanı (ilk alan, varsayılan "Kitap okuma") ve altında grubun diğer alanları; hepsi
 *   aynı biçimde olumlu (5, 10, Okudum…) ve olumsuz (Okumadım…) seçenek hapları ve isteğe bağlı serbest sayı. Değişiklikler önce taslakta (form.drafts) tutulur; "Kaydet" hepsini
 *   tek seferde yazar, "Temizle" tüm alanları boşaltır, kaydedilmemiş değişiklik varken "Geri al" taslağı atar. Zorunlu alanlar (field.required) kayıtta denetlenir.
 *   Grup düzenleme aralığı izin veriyorsa önceki günler de seçilebilir.
 * - Özetim: bu ay, toplam, lig ilerlemesi ve son 30 günün çubuk grafiği.
 * Grubun bugünkü durumu Grup bölümündeki Sıralama › Bugün'dedir (user-cards.js); yönetici orada
 * üyenin özetinden window.openOkumalarMemberEntry ile onun gününü doldurur.
 * Veri: window.RoTaKipCetele (cetele-store.js) ve window.globalDataStore.
 */
(function initializeOkumalarToday() {
  const metrics = () => window.RoTaKipReadingMetrics;
  const cetele = () => window.RoTaKipCetele;
  const MILESTONES = [7, 14, 30, 50, 100, 150, 200, 365, 500, 1000];
  const WEEKDAY_NAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const WEEKDAY_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const STRIP_DAYS = 7;
  const WEEKS_BACK = 8; // ilk açılışta 8 hafta + bu hafta = 63 günden az: çetele deposunun yüklediği aralığın içinde
  const WEEKS_STEP = 8; // şerit en eski haftaya yaklaşınca bu kadar hafta daha geriye açılır (eski günler çetele deposuna eklenir)
  const MAX_WEEKS_BACK = 104;
  const CHART_DAYS = 30;
  const sheetForms = new Set();

  // ---- Yardımcılar ---------------------------------------------------------

  function esc(value) {
    return typeof window.escapeHtml === 'function'
      ? window.escapeHtml(String(value ?? ''))
      : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  }

  function currentUser() {
    return typeof LocalStorageManager !== 'undefined' ? LocalStorageManager.getCurrentUserInfo() : null;
  }

  function isAdmin() {
    const user = currentUser();
    return Boolean(user && user.userAuthority === 'admin');
  }

  function store() {
    const dataStore = window.globalDataStore;
    return dataStore && dataStore.groupId === window.groupid ? dataStore : null;
  }

  function recordsOf(userId) {
    return store() ? store().getStatsForUser(String(userId)) : [];
  }

  function withUnit(value, unit) {
    return `${formatNumber(value)}${unit ? ` ${esc(unit)}` : ''}`;
  }

  function dateTitle(key) {
    const date = metrics().parseKey(key);
    return `${date.getDate()} ${metrics().MONTH_NAMES[date.getMonth()]} ${WEEKDAY_NAMES[date.getDay()]}`;
  }

  function isEditable(date) {
    return typeof window.isReadingDateEditableForCurrentUser === 'function'
      ? window.isReadingDateEditableForCurrentUser(date)
      : date === metrics().todayKey();
  }

  function editableDays() {
    const today = metrics().todayKey();
    const days = [];
    for (let offset = STRIP_DAYS - 1; offset >= 0; offset--) {
      const date = metrics().addDays(today, -offset);
      if (isEditable(date)) days.push(date);
    }
    return days;
  }

  function canWrite(date) {
    if (typeof window.checkSessionTimeout === 'function' && window.checkSessionTimeout()) return false;
    if (date > metrics().todayKey()) {
      window.showReadingEditRestrictionInfo?.('future');
      return false;
    }
    if (!isEditable(date)) {
      window.showReadingEditRestrictionInfo?.('date_restricted');
      return false;
    }
    return true;
  }

  function isOnStep(value, step) {
    return Math.abs(value / step - Math.round(value / step)) < 1e-9;
  }

  // ---- Kutlama ---------------------------------------------------------------

  function snapshot(userId) {
    const records = recordsOf(userId).slice();
    return { total: metrics().totalReadDays(records), streak: metrics().currentStreak(records) };
  }

  function celebrate(form, before, date) {
    const me = currentUser();
    if (!me || String(me.userId) !== form.userId || !before) return;
    if (cetele().readingOf(form.userId, date)?.status !== 'okudum' || before.wasRead) return;
    const after = snapshot(form.userId);
    const previousLeague = metrics().leagueFor(before.total);
    const nextLeague = metrics().leagueFor(after.total);
    window.RoTaKipDailyTasks?.set('reading', true);
    if (previousLeague && nextLeague && nextLeague.name !== previousLeague.name) {
      // Lig atlama: eski lig rozeti yeni lige dönüşür, lig renkleriyle konfeti yağar (okumalar-celebration.js).
      const upcoming = metrics().leagueProgress(after.total);
      window.showOkumalarCelebration?.({
        kind: 'league',
        title: `${nextLeague.name} ligine yükseldiniz!`,
        message: `${formatNumber(after.total)} okuma gününe ulaştınız. Böyle devam!`,
        league: {
          from: { name: previousLeague.name, image: `/images/${previousLeague.img}` },
          to: { name: nextLeague.name, image: `/images/${nextLeague.img}`, colors: [nextLeague.color1, nextLeague.color2] },
          hint: upcoming?.next ? `Sıradaki lig ${upcoming.next.name}: ${formatNumber(upcoming.remaining)} gün kaldı` : 'En üst lige ulaştınız!'
        }
      });
    } else if (after.streak > before.streak && MILESTONES.includes(after.streak)) {
      window.showOkumalarCelebration?.({
        kind: 'streak',
        icon: '🔥',
        title: `${after.streak} günlük seri!`,
        message: 'Düzenli okumak en güzel alışkanlık. Zinciri kırmayın!'
      });
    } else if (date === metrics().todayKey()) {
      window.showOkumalarCelebration?.({
        kind: 'daily',
        icon: '✓',
        title: 'Bugünkü okumanızı tamamladınız',
        streak: after.streak,
        message: 'günlük okuma seriniz oldu!',
        autoClose: 4000
      });
    }
  }

  function beforeChange(form) {
    return { ...snapshot(form.userId), wasRead: cetele().readingOf(form.userId, form.date)?.status === 'okudum' };
  }

  // ---- Giriş formu -----------------------------------------------------------

  function formFor(root, userId) {
    let form = root._okEntryForm;
    if (!form || form.userId !== String(userId) || form.groupId !== window.groupid) {
      form = { root, userId: String(userId), groupId: window.groupid, date: null, openCustom: new Set(), drafts: new Map(), invalid: null, signature: '', weeksBack: WEEKS_BACK, extending: false, focusWeek: null, stripObserver: null };
      root._okEntryForm = form;
    }
    if (root.dataset.entryBound !== 'true') {
      root.dataset.entryBound = 'true';
      root.addEventListener('click', event => handleClick(root._okEntryForm, event));
      root.addEventListener('input', event => handleInput(root._okEntryForm, event));
      root.addEventListener('keydown', event => handleKeydown(root._okEntryForm, event));
    }
    return form;
  }

  // Giriş yapan kullanıcının adı: kendi giriş kartında karşılama satırı olarak görünür.
  function greetingName(form) {
    const me = currentUser();
    if (!me || String(me.userId) !== form.userId || form.root.classList.contains('ok-entry-sheet')) return '';
    const member = store() ? store().getUserById(String(me.userId)) : null;
    return String((member && member.name) || me.name || me.userName || '').trim();
  }

  // Profil başlığının sağında güncel seri (0 ise gösterilmez).
  function streakBadgeMarkup(form) {
    const streak = metrics().currentStreak(recordsOf(form.userId));
    return streak > 0 ? `<span class="ok-entry-streak-badge" title="Güncel seri"><i class="fa-solid fa-fire" aria-hidden="true"></i><span data-streak-count="${streak}">${formatNumber(streak)}</span><small> gün<span class="ok-entry-streak-word"> seri</span></small></span>` : '';
  }

  // Seri artınca sayının üstünde "+1" yükselip kaybolur.
  function showStreakGain(countElement, gain) {
    const plus = document.createElement('span');
    plus.className = 'ok-streak-plus';
    plus.setAttribute('aria-hidden', 'true');
    plus.textContent = `+${formatNumber(gain)}`;
    plus.addEventListener('animationend', () => plus.remove(), { once: true });
    countElement.appendChild(plus);
  }

  // Profil başlığı: halkalı avatar (daire.webp), ad + düzenle simgesi, seri ve "Lig · okuma günü" alt satırı.
  function profileDetails(form) {
    const me = currentUser();
    const member = store() && me ? store().getUserById(String(me.userId)) : null;
    const records = recordsOf(form.userId);
    const total = metrics().totalReadDays(records);
    const league = metrics().leagueFor(total);
    const parts = [`${formatNumber(total)} okuma günü`];
    const totalAmount = metrics().totalAmount(records);
    if (totalAmount > 0) parts.push(withUnit(totalAmount, cetele().readField()?.unit));
    const image = (member && member.profileImage) || (me && me.profileImage) || '';
    return {
      avatar: typeof window.safeImageSrc === 'function' ? window.safeImageSrc(image, '/images/default.png') : '/images/default.png',
      subtitle: league ? league.name : '',
      totals: parts.join(' · ')
    };
  }

  // ---- Günlük okuma hedefi ------------------------------------------------------

  const GOAL_PRESETS = { dakika: [10, 15, 20, 30, 45, 60], sayfa: [5, 10, 20, 30, 50, 100] };
  const MAX_READING_GOAL = 1440;

  const unitShort = unit => (unit === 'dakika' ? 'dk' : unit || '');

  function readingGoalOf(userId) {
    const goal = Number(store()?.getUserById(String(userId))?.readingGoal);
    return Number.isInteger(goal) && goal > 0 ? goal : null;
  }

  // Profil başlığının alt satırında, seri rozetinin solunda: hedef (bugün tuttuysa yeşil, onay simgeli)
  // ya da henüz hedef yoksa "Günlük hedef belirle". Dokununca hedef paneli açılır.
  function goalMarkup(form) {
    const goal = readingGoalOf(form.userId);
    if (!goal) {
      return '<button type="button" class="ok-entry-goal is-empty" data-action="goal"><i class="fa-solid fa-crosshairs" aria-hidden="true"></i>Günlük hedef belirle</button>';
    }
    const today = cetele().readingOf(form.userId, metrics().todayKey());
    const done = today?.status === 'okudum' && Number(today.amount) >= goal;
    const text = `${formatNumber(goal)} ${unitShort(cetele().readField()?.unit)}`.trim();
    return `<button type="button" class="ok-entry-goal${done ? ' is-done' : ''}" data-action="goal" aria-label="Günlük hedef: ${esc(text)}${done ? ', bugün tamamlandı' : ''}. Değiştir">`
      + `<i class="fa-solid ${done ? 'fa-circle-check' : 'fa-crosshairs'}" aria-hidden="true"></i>Hedef ${esc(text)}</button>`;
  }

  async function saveReadingGoal(userId, value) {
    const response = await fetch(`/api/reading-goal/${encodeURIComponent(window.groupid)}/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ readingGoal: value })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.message || data.error || 'Hedef kaydedilemedi');
    store()?.patchUser?.(userId, { readingGoal: data.readingGoal ?? null });
    renderToday();
  }

  function openGoalSheet(form) {
    if (!window.RoTaKipBottomSheet) return;
    const userId = form.userId;
    const current = readingGoalOf(userId);
    const read = cetele().readField() || {};
    const unit = read.unit || '';
    const presets = GOAL_PRESETS[unit] || GOAL_PRESETS.sayfa;
    const content = document.createElement('form');
    content.className = 'ok-goal';
    content.noValidate = true;
    content.innerHTML = `
      <p class="ok-goal-intro">Her gün <strong>${esc(read.label || 'okuma')}</strong> için kendinize bir hedef koyun. Günlük okumanızı tamamlayarak serinizi ve liginizi artırabilirsiniz.</p>
      <div class="ok-goal-chips" role="group" aria-label="Hazır hedefler">
        ${presets.map(value => `<button type="button" class="ok-goal-chip${value === current ? ' is-selected' : ''}" data-goal="${value}" aria-pressed="${value === current}">${formatNumber(value)} ${esc(unitShort(unit))}</button>`).join('')}
      </div>
      <label class="ok-goal-field">
        <span>Kendi hedefin</span>
        <span class="ok-goal-input">
          <input type="number" inputmode="numeric" min="1" max="${MAX_READING_GOAL}" step="1" value="${current ?? ''}" placeholder="Örn. 30">
          ${unit ? `<em>${esc(unit)}</em>` : ''}
        </span>
      </label>
      <div class="ok-goal-actions">
        ${current ? '<button type="button" class="ok-btn ok-btn-ghost" data-goal-remove><i class="fa-solid fa-xmark" aria-hidden="true"></i> Hedefi kaldır</button>' : ''}
        <button type="submit" class="ok-btn ok-btn-primary"><i class="fa-solid fa-check" aria-hidden="true"></i> Kaydet</button>
      </div>`;
    const input = content.querySelector('input');
    const syncChips = () => content.querySelectorAll('.ok-goal-chip').forEach(chip => {
      const selected = Number(chip.dataset.goal) === Number(input.value);
      chip.classList.toggle('is-selected', selected);
      chip.setAttribute('aria-pressed', String(selected));
    });
    const sheet = window.RoTaKipBottomSheet.open({
      title: 'Günlük hedef',
      subtitle: current ? `Şu an: ${formatNumber(current)} ${unitShort(unit)}`.trim() : 'Henüz hedef yok',
      className: 'ok-sheet',
      content
    });
    let busy = false;
    const submit = async value => {
      if (busy) return;
      busy = true;
      content.querySelectorAll('button').forEach(button => { button.disabled = true; });
      try {
        await saveReadingGoal(userId, value);
        window.showNotification?.(value === null ? 'Günlük hedef kaldırıldı' : 'Günlük hedef kaydedildi', 'success');
        sheet.close();
      } catch (error) {
        window.showNotification?.(error.message || 'Hedef kaydedilemedi', 'error');
        busy = false;
        content.querySelectorAll('button').forEach(button => { button.disabled = false; });
      }
    };
    content.addEventListener('click', event => {
      const chip = event.target.closest('.ok-goal-chip');
      if (chip) {
        input.value = chip.dataset.goal;
        syncChips();
        return;
      }
      if (event.target.closest('[data-goal-remove]')) submit(null);
    });
    input.addEventListener('input', syncChips);
    content.addEventListener('submit', event => {
      event.preventDefault();
      const value = Number(String(input.value).trim());
      if (!Number.isInteger(value) || value < 1 || value > MAX_READING_GOAL) {
        window.showNotification?.(`1 ile ${formatNumber(MAX_READING_GOAL)} arasında bir tam sayı girin`, 'error');
        input.focus();
        return;
      }
      submit(value);
    });
  }

  function profileHeaderMarkup(form, name) {
    const details = profileDetails(form);
    return `<div class="ok-entry-greeting">
        <button type="button" class="ok-entry-avatar" data-action="open-profile" aria-label="Profilimi aç"><img class="${window.photoFadeClass(details.avatar)}" src="${esc(details.avatar)}" alt="" width="64" height="64" decoding="async" onerror="this.src='/images/default.png'"></button>
        <div class="ok-entry-greeting-main">
          <div class="ok-entry-greeting-top">
            <p class="ok-entry-greeting-text"><strong>${esc(name)}</strong><button type="button" class="ok-entry-edit" data-action="open-profile" aria-label="Profili düzenle" title="Profili düzenle"><i class="fa-solid fa-pen" aria-hidden="true"></i></button></p>
          </div>
          <p class="ok-entry-greeting-sub" data-slot="profile-sub">${esc(details.subtitle)}</p>
        </div>
        <p class="ok-entry-greeting-totals" data-slot="profile-totals">${esc(details.totals)}</p>
        <div class="ok-entry-greeting-foot">
          <span class="ok-entry-goal-slot" data-slot="profile-goal">${goalMarkup(form)}</span>
          <span class="ok-entry-streak" data-slot="streak">${streakBadgeMarkup(form)}</span>
        </div>
      </div>`;
  }

  // Seçilebilir gün: gün şeridinde (son haftalar) bulunan ve gelecek olmayan günler. Düzenleme politikası
  // geçmişi kapatsa bile gün açılıp görüntülenir; yazma canWrite ile engellenir (form salt okunur görünür).
  function isSelectableDay(date, weeksBack = MAX_WEEKS_BACK) {
    return Boolean(date) && date <= metrics().todayKey() && weekPages(weeksBack).some(days => days.includes(date));
  }

  // Seçili gün düzenlenemiyorsa form yalnız görüntülenir.
  const isLocked = form => !isEditable(form.date);

  // Seçilmek istenen gün şeridin gösterdiği haftalardan eskiyse şerit o güne kadar genişletilir.
  function growWeeksFor(form, date) {
    if (!isSelectableDay(date)) return;
    while (form.weeksBack < MAX_WEEKS_BACK && !isSelectableDay(date, form.weeksBack)) form.weeksBack += WEEKS_STEP;
    const oldest = weekPages(form.weeksBack)[0]?.[0];
    if (oldest) cetele().loadOlder(oldest).catch(() => {});
  }

  function activeDate(form) {
    if (isSelectableDay(form.date, form.weeksBack)) return form.date;
    const days = editableDays();
    form.date = days.length ? days[days.length - 1] : metrics().todayKey();
    return form.date;
  }

  function dayState(userId, date) {
    const reading = cetele().readingOf(userId, date);
    if (reading?.status === 'okudum') return 'is-read';
    if (reading?.status === 'okumadım') return 'is-missed';
    return cetele().getEntry(userId, date) ? 'is-filled' : 'is-empty';
  }

  // ---- Taslak (kaydedilmemiş değişiklikler) ---------------------------------------

  const isBlank = value => value === undefined || value === null;

  // Kayıtlı değerlerin üzerine o günün taslağı uygulanır; taslakta null = alan temizlendi.
  function displayValues(form, date) {
    const values = { ...cetele().valuesFor(form.userId, date) };
    const draft = form.drafts.get(date);
    if (draft) {
      Object.entries(draft).forEach(([key, value]) => {
        if (value === null) delete values[key];
        else values[key] = value;
      });
    }
    return values;
  }

  function isDirty(form) {
    return Boolean(form.drafts.get(form.date));
  }

  // Taslağa yalnız kayıtlı değerden farklı değişiklikler yazılır.
  function setDraft(form, field, value) {
    const saved = cetele().valuesFor(form.userId, form.date)[field.key];
    const draft = { ...(form.drafts.get(form.date) || {}) };
    if (cetele().sameValue(value, saved) || (value === null && isBlank(saved))) delete draft[field.key];
    else draft[field.key] = value;
    if (Object.keys(draft).length) form.drafts.set(form.date, draft);
    else form.drafts.delete(form.date);
  }

  // Gün için en az bir değer varsa zorunlu alanların hepsi dolu olmalı (sunucuyla aynı kural).
  function missingRequired(values) {
    const fields = cetele().activeFields();
    if (!fields.some(field => !isBlank(values[field.key]))) return [];
    return fields.filter(field => field.required && isBlank(values[field.key]));
  }

  // Zincir şeridi: haftalık sayfalar, yatay kaydırılır (en yeni hafta sağda, açılışta seçili güne gelinir).
  // Okunan gün yeşil kutu + onay, bugün kalın, gelecek günler soluk; yalnız düzenlenebilen geçmiş günler
  // ve bugün seçilebilir.
  function weekOf(date) {
    const offset = (metrics().parseKey(date).getDay() + 6) % 7;
    const start = metrics().addDays(date, -offset);
    return Array.from({ length: 7 }, (_, index) => metrics().addDays(start, index));
  }

  // Geçmiş haftalar düzenleme politikasından bağımsız gösterilir (düzenlenemeyen günler salt okunur açılır).
  function weekPages(weeksBack = WEEKS_BACK) {
    const currentStart = weekOf(metrics().todayKey())[0];
    const pages = [];
    for (let back = weeksBack; back >= 0; back--) {
      const start = metrics().addDays(currentStart, -7 * back);
      pages.push(Array.from({ length: 7 }, (_, index) => metrics().addDays(start, index)));
    }
    return pages;
  }

  function isOwnForm(form) {
    const me = currentUser();
    return Boolean(me && String(me.userId) === form.userId && !form.root.classList.contains('ok-entry-sheet'));
  }

  // Görünen haftanın başlığı: "23 – 29 Kasım 2026" (ay ya da yıl değişiyorsa iki ucu da yazılır).
  function weekHeadText(days) {
    const first = metrics().parseKey(days[0]);
    const last = metrics().parseKey(days[6]);
    const months = metrics().MONTH_NAMES;
    const short = date => `${date.getDate()} ${months[date.getMonth()].slice(0, 3)}`;
    if (first.getFullYear() !== last.getFullYear()) return `${short(first)} ${first.getFullYear()} – ${short(last)} ${last.getFullYear()}`;
    if (first.getMonth() !== last.getMonth()) return `${short(first)} – ${short(last)} ${last.getFullYear()}`;
    return `${first.getDate()} – ${last.getDate()} ${months[last.getMonth()]} ${last.getFullYear()}`;
  }

  function weekHeadMarkup(days) {
    const current = days.includes(metrics().todayKey());
    return `${current ? '<small>Bu hafta</small>' : ''}<strong>${esc(weekHeadText(days))}</strong>`;
  }

  // Alt satır görünen haftayı anlatır: bu haftaysa "Bu hafta", değilse tarih aralığı.
  function weekSummaryText(form, days) {
    const count = days.filter(date => cetele().readingOf(form.userId, date)?.status === 'okudum').length;
    const own = isOwnForm(form);
    const label = days.includes(metrics().todayKey()) ? 'Bu hafta' : 'O hafta';
    if (!count) {
      if (!days.includes(metrics().todayKey())) return `${label} okuma yok`;
      return own ? 'Bu hafta henüz okumadınız' : 'Bu hafta henüz okumadı';
    }
    return own ? `${label} ${count}/7 gün okudunuz` : `${label} ${count}/7 gün okudu`;
  }

  // Şu an ekranda görünen hafta (kaydırıldıysa o); görünmüyorsa seçili günün haftası.
  function visibleWeek(form) {
    const strip = form.root.querySelector('.ok-days');
    if (strip && strip.clientWidth) {
      const page = strip.children[Math.round(strip.scrollLeft / strip.clientWidth)];
      if (page && page.dataset.start) return weekOf(page.dataset.start);
    }
    return weekOf(form.date);
  }

  // Başlık, alt satır ve ok düğmeleri görünen haftaya göre güncellenir.
  // Bakılan haftayı hatırlar. Sekmeden dönünce görünüm DOM'a yeniden eklenir ve tarayıcı şeridin kaydırmasını
  // sıfırlar (en eski hafta görünür, üstüne daha eski hafta yükleme de bu haftayı kalıcılaştırırdı); hafta
  // birden en eskiye atladıysa kaldığı haftaya geri dönülür.
  function trackViewedWeek(form, strip) {
    const pages = Array.from(strip.children);
    const index = Math.round(strip.scrollLeft / strip.clientWidth);
    const known = form.viewedWeek ? pages.findIndex(page => page.dataset.start === form.viewedWeek) : -1;
    if (index === 0 && known > 1) {
      strip.scrollTo({ left: pages[known].offsetLeft, behavior: 'instant' });
      return;
    }
    const start = pages[index]?.dataset.start;
    if (start) form.viewedWeek = start;
  }

  function syncWeekView(form) {
    const root = form.root;
    const stripElement = root.querySelector('.ok-days');
    if (stripElement && stripElement.clientWidth) trackViewedWeek(form, stripElement);
    const days = visibleWeek(form);
    const title = root.querySelector('[data-slot="week-title"]');
    if (title) title.innerHTML = weekHeadMarkup(days);
    const week = root.querySelector('[data-slot="week"]');
    if (week) week.textContent = weekSummaryText(form, days);
    const strip = root.querySelector('.ok-days');
    if (!strip || !strip.clientWidth) return;
    const prev = root.querySelector('[data-action="week-prev"]');
    const next = root.querySelector('[data-action="week-next"]');
    if (prev) prev.disabled = strip.scrollLeft <= 1;
    if (next) next.disabled = strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 1;
    // En eski haftaya yaklaşıldıysa daha eski haftalar eklenir.
    if (strip.scrollLeft < strip.clientWidth * 1.5) extendWeeks(form);
  }

  // Şeridi WEEKS_STEP hafta daha geriye açar; eski günlerin çetele verisi gelince şerit yeniden çizilir,
  // kullanıcının baktığı hafta yerinde kalır.
  function extendWeeks(form) {
    if (form.extending || form.weeksBack >= MAX_WEEKS_BACK) return;
    const next = Math.min(MAX_WEEKS_BACK, form.weeksBack + WEEKS_STEP);
    form.extending = true;
    const viewed = visibleWeek(form)[0];
    cetele().loadOlder(weekPages(next)[0][0]).catch(error => console.warn('Eski haftalar yüklenemedi:', error)).finally(() => {
      form.extending = false;
      form.weeksBack = next;
      form.focusWeek = viewed;
      renderForm(form, { force: true });
    });
  }

  // Açılışta (ve bölüm yeniden görünür olduğunda) seçili günün haftası, yani varsayılan olarak bu hafta gösterilir.
  function scrollToSelectedWeek(form) {
    const strip = form.root.querySelector('.ok-days');
    if (!strip) return;
    if (!strip.clientWidth) {
      // Bölüm gizliyken ölçü alınamaz; görünür olunca şerit gözlemcisi (watchStrip) yeniden dener.
      form.pendingWeekScroll = true;
      return;
    }
    let page = null;
    if (form.focusWeek) {
      page = strip.querySelector(`.ok-week[data-start="${form.focusWeek}"]`);
      form.focusWeek = null;
    }
    page = page || strip.querySelector('.ok-day.is-selected')?.closest('.ok-week') || strip.lastElementChild;
    if (page) {
      strip.scrollLeft = page.offsetLeft;
      form.viewedWeek = page.dataset.start;
    }
    form.pendingWeekScroll = false;
  }

  // Bölüm gizlenince tarayıcı şeridin kaydırmasını sıfırlar (en eski hafta görünür); yeniden görünür olunca
  // seçili haftaya dönülür. Genişlik başka nedenle değişirse bakılan hafta korunur.
  function watchStrip(form, strip) {
    form.stripObserver?.disconnect();
    form.stripObserver = null;
    if (!strip || typeof ResizeObserver !== 'function') return;
    let lastWidth = strip.clientWidth;
    form.stripObserver = new ResizeObserver(() => {
      const width = strip.clientWidth;
      if (width === lastWidth) return;
      if (width && !lastWidth) scrollToSelectedWeek(form);
      else if (width) strip.scrollLeft = Math.round(strip.scrollLeft / lastWidth) * width;
      lastWidth = width;
      syncWeekView(form);
    });
    form.stripObserver.observe(strip);
  }

  function dayStateMarkup(form) {
    const reading = cetele().readingOf(form.userId, form.date);
    if (reading?.status === 'okudum') return `<span class="is-read"><i class="fa-regular fa-circle-check" aria-hidden="true"></i> ${esc(reading.choice || 'Okudum')}</span>`;
    if (reading?.status === 'okumadım') return `<span class="is-missed"><i class="fa-regular fa-circle-xmark" aria-hidden="true"></i> ${esc(reading.choice || 'Okumadım')}</span>`;
    return '';
  }

  function daysMarkup(form) {
    const today = metrics().todayKey();
    return `
      <div class="ok-week-head">
        <button type="button" class="ok-week-nav" data-action="week-prev" aria-label="Önceki hafta"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
        <span class="ok-week-title" data-slot="week-title" aria-live="polite">${weekHeadMarkup(weekOf(form.date))}</span>
        <button type="button" class="ok-week-nav" data-action="week-next" aria-label="Sonraki hafta"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      </div>
      <div class="ok-days" role="group" aria-label="Gün seç">
        ${weekPages(form.weeksBack).map(days => `
          <div class="ok-week" data-start="${days[0]}">
            ${days.map(date => {
              const parsed = metrics().parseKey(date);
              const selected = date === form.date;
              const future = date > today;
              const selectable = !future;
              return `
                <button type="button" class="ok-day ${dayState(form.userId, date)}${selected ? ' is-selected' : ''}${date === today ? ' is-today' : ''}${future ? ' is-future' : ''}" data-date="${date}" aria-pressed="${selected}" aria-label="${esc(dateTitle(date))}"${selectable ? '' : ' disabled'}>
                  <span class="ok-day-name">${WEEKDAY_SHORT[parsed.getDay()]}</span>
                  <span class="ok-day-box">
                    <span class="ok-day-num">${parsed.getDate()}</span>
                    <i class="fa-solid fa-check ok-day-check" aria-hidden="true"></i>
                    <span class="ok-day-dot" aria-hidden="true"></span>
                  </span>
                </button>`;
            }).join('')}
          </div>`).join('')}
      </div>
      <div class="ok-week-foot">
        <span class="ok-week-text" data-slot="week">${esc(weekSummaryText(form, weekOf(form.date)))}</span>
        <span class="ok-week-state" data-slot="day-state" aria-live="polite">${dayStateMarkup(form)}</span>
      </div>`;
  }

  function isReadField(field) {
    return field.key === cetele().readField()?.key;
  }

  // Alışkanlığın hapları: önce olumlu, sonra olumsuz seçenekler (her alışkanlıkta aynı biçim).
  // Hapın değeri: olumlu sayı → sayı (miktar), yazı → { done, choice }, olumsuz sayı → { done: false, amount }.
  function choiceChips(field) {
    const chip = (option, done) => (typeof option === 'number'
      ? { done, label: formatNumber(option), value: done ? option : { done: false, amount: option } }
      : { done, label: String(option), value: { done, choice: String(option) } });
    return [
      ...(field.positiveOptions || []).map(option => chip(option, true)),
      ...(field.negativeOptions || []).map(option => chip(option, false))
    ];
  }

  // Değere karşılık gelen hapın sırası; yoksa -1. Seçenek adı saklanmamış eski değerler
  // (0 = yapmadım, miktarsız okudum) aynı yöndeki ilk yazı seçeneğine düşer.
  function selectedChipIndex(field, value) {
    if (value === undefined || value === null) return -1;
    const chips = choiceChips(field);
    const exact = chips.findIndex(chip => cetele().sameValue(chip.value, value));
    if (exact >= 0) return exact;
    const habit = cetele().habitOf(value);
    if (!habit || habit.choice || habit.amount !== null) return -1;
    return chips.findIndex(chip => chip.done === habit.done && typeof chip.value === 'object' && chip.value.choice);
  }

  // Seçeneklerde karşılığı olmayan değerin (serbest sayı, adı değişmiş eski seçenek) hap adı.
  function valueLabel(field, value) {
    const habit = cetele().habitOf(value);
    if (!habit) return '';
    if (habit.choice) return habit.choice;
    if (habit.amount !== null) return formatNumber(habit.amount);
    if (isReadField(field)) return habit.done ? 'Okudum' : 'Okumadım';
    return habit.done ? 'Yapıldı' : 'Yapılmadı';
  }

  function fieldValueText(field, value) {
    const habit = cetele().habitOf(value);
    if (!habit) return esc(field.unit);
    return habit.amount !== null && !habit.choice ? withUnit(habit.amount, field.unit) : esc(valueLabel(field, value));
  }

  function requiredMark(field) {
    return field.required ? '<span class="ct-required" title="Zorunlu alışkanlık" aria-hidden="true">*</span><span class="ct-sr-only"> (zorunlu)</span>' : '';
  }

  function numberFieldMarkup(form, field, value) {
    const hasValue = value !== undefined && value !== null;
    const locked = isLocked(form);
    const lock = locked ? ' disabled' : '';
    const selectedIndex = selectedChipIndex(field, value);
    const chips = choiceChips(field).map((chip, index) => `
      <button type="button" class="ct-chip${chip.done ? '' : ' ct-chip-negative'}${index === selectedIndex ? ' is-selected' : ''}" role="radio"
        aria-checked="${index === selectedIndex}" data-chip="${index}"${lock}>${esc(chip.label)}</button>`).join('');
    // Seçeneklerde karşılığı olmayan değer (serbest sayı ya da kaldırılmış seçenek) seçili hap olarak görünür.
    const extraLabel = hasValue && selectedIndex < 0 ? valueLabel(field, value) : '';
    const customChip = extraLabel
      ? `<button type="button" class="ct-chip is-selected${cetele().habitOf(value)?.done ? '' : ' ct-chip-negative'}" role="radio" aria-checked="true" data-chip="extra" data-label="${esc(extraLabel)}"${lock}>${esc(extraLabel)}</button>`
      : '';
    const customEditor = field.allowCustom && !locked
      ? (form.openCustom.has(field.key)
        ? `<span class="ct-custom">
            <input type="number" inputmode="decimal" min="0" max="${field.max}" step="${field.step}"
              aria-label="${esc(field.label)} için değer" data-custom-input placeholder="${esc(field.unit || 'değer')}">
            <button type="button" class="ct-chip ct-chip-ok" data-action="custom-ok">Tamam</button>
          </span>`
        : '<button type="button" class="ct-chip ct-chip-add" data-action="custom" aria-label="Başka değer gir"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>')
      : '';
    return `
      <div class="ct-field${form.invalid?.has(field.key) && !hasValue ? ' is-invalid' : ''}" data-key="${esc(field.key)}">
        <div class="ct-field-head">
          <span class="ct-field-label">${esc(field.label)}${requiredMark(field)}</span>
          <span class="ct-field-value">${fieldValueText(field, value)}</span>
        </div>
        <div class="ct-chips" role="radiogroup" aria-label="${esc(field.label)}"${field.required ? ' aria-required="true"' : ''}>${chips}${customChip}${customEditor}</div>
      </div>`;
  }

  // Günlük not en az iki satır görünür; daha uzun metinde yükseklik içeriğe göre otomatik artar.
  const textSizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => entries.forEach(entry => {
      const area = entry.target;
      if (area.dataset.autoWidth !== String(entry.contentRect.width)) autosizeText(area, { animate: false });
    }))
    : null;

  // Yükseklik içeriğe göre ölçülür ve efektle değişir; alan yeniden çizilince önceki yükseklikten başlar,
  // böylece Temizle / gün değişimi gibi anlarda form konumu zıplamaz.
  function autosizeText(area, { animate = true } = {}) {
    if (!area.isConnected) return;
    const previous = area.style.height ? area.offsetHeight : 0;
    area.style.transition = 'none';
    area.style.height = 'auto';
    if (!area.scrollHeight) { // Gizliyken ölçülemez; görünür olunca gözlemci yeniden boyutlar.
      area.style.transition = '';
      return;
    }
    const target = area.scrollHeight + (area.offsetHeight - area.clientHeight);
    area.dataset.autoWidth = String(area.getBoundingClientRect().width);
    if (previous && animate && previous !== target) {
      area.style.height = `${previous}px`;
      void area.offsetHeight; // Başlangıç yüksekliği işlensin; geçiş buradan başlar.
      area.style.transition = '';
      area.style.height = `${target}px`;
      return;
    }
    area.style.height = `${target}px`;
    void area.offsetHeight; // Geçiş kapalıyken uygulansın; yoksa yükseklik yine efektle değişir.
    area.style.transition = '';
  }

  function textHeights(root) {
    const heights = new Map();
    root.querySelectorAll('.ct-field-text[data-key] textarea').forEach(area => {
      if (area.style.height) heights.set(area.closest('.ct-field').dataset.key, area.style.height);
    });
    return heights;
  }

  function restoreTextHeights(root, heights) {
    root.querySelectorAll('.ct-field-text[data-key] textarea').forEach(area => {
      const height = heights.get(area.closest('.ct-field').dataset.key);
      if (height) area.style.height = height;
    });
  }

  function autosizeTexts(root) {
    root.querySelectorAll('textarea[data-text-input]').forEach(area => {
      autosizeText(area);
      textSizeObserver?.observe(area);
    });
  }

  function extraTextMarkup(form, field, value) {
    const id = `okText-${form.userId}-${field.key}`;
    return `
      <div class="ct-field ct-field-text${form.invalid?.has(field.key) && !value ? ' is-invalid' : ''}" data-key="${esc(field.key)}">
        <label class="ct-field-label" for="${esc(id)}">${esc(field.label)}${requiredMark(field)}</label>
        <textarea id="${esc(id)}" rows="2" maxlength="280" data-text-input${field.required ? ' aria-required="true"' : ''}${isLocked(form) ? ' readonly' : ''} placeholder="Kısa not">${esc(value || '')}</textarea>
      </div>`;
  }

  // Kayıt durumu Kaydet düğmesinin kendi yazısında gösterilir (uzun formda ayrı rozet görünmüyordu).
  function saveButtonState(form) {
    const status = cetele().saveStateFor(form.userId, form.date);
    if (isLocked(form)) return { key: 'locked', icon: 'fa-lock', label: 'Yalnız görüntüleme', disabled: true, action: 'save' };
    if (status === 'saving' || status === 'pending') return { key: 'saving', icon: 'fa-spinner fa-spin', label: 'Kaydediliyor…', disabled: true, action: 'save' };
    if (isDirty(form)) return { key: 'dirty', icon: 'fa-check', label: 'Kaydet', disabled: false, action: 'save' };
    if (status === 'error') return { key: 'error', icon: 'fa-rotate-right', label: 'Kaydedilemedi · Tekrar dene', disabled: false, action: 'retry' };
    if (status === 'saved') return { key: 'saved', icon: 'fa-check', label: 'Kaydedildi', disabled: true, action: 'save' };
    return { key: 'idle', icon: 'fa-check', label: 'Kaydet', disabled: true, action: 'save' };
  }

  // Sol düğme: kaydedilmemiş değişiklik varsa "Geri al" (taslağı atar), yoksa "Temizle" (günü boşaltır).
  function secondaryButtonState(form, values) {
    const saving = ['saving', 'pending'].includes(cetele().saveStateFor(form.userId, form.date));
    if (isDirty(form)) return { action: 'discard', icon: 'fa-rotate-left', label: 'Geri al', disabled: saving || isLocked(form) };
    return { action: 'clear', icon: 'fa-eraser', label: 'Temizle', disabled: saving || isLocked(form) || !Object.keys(values).length };
  }

  function secondaryButtonMarkup(state) {
    return `<i class="fa-solid ${state.icon}" aria-hidden="true"></i> ${state.label}`;
  }

  function saveButtonMarkup(state) {
    return `<i class="fa-solid ${state.icon}" aria-hidden="true"></i> ${state.label}`;
  }

  function markSwitching(form) {
    form.root.querySelectorAll('.ok-extras, .ok-week-foot').forEach(element => {
      element.classList.add('is-switching');
      element.addEventListener('animationend', () => element.classList.remove('is-switching'), { once: true });
    });
  }

  function renderForm(form, options = {}) {
    const fields = cetele().activeFields();
    const date = activeDate(form);
    // Profil başlığı + gün şeridi ("sabit" kısım) ile alışkanlık alanları ayrı imzalanır: yalnız alanlar
    // değiştiyse (Kaydet, Temizle, özel değer…) ad, resim ve hafta şeridi yeniden kurulmaz.
    const staticSignature = [
      window.groupid, form.userId, greetingName(form), greetingName(form) ? profileDetails(form).avatar : '', metrics().todayKey(), editableDays().join(','), weekPages(form.weeksBack).map(days => days[0]).join(',')
    ].join('|');
    // Gün ve kilit durumu yalnız alışkanlık alanlarını etkiler; profil başlığı ile gün şeridi yeniden kurulmaz.
    const signature = [
      staticSignature,
      date,
      isLocked(form) ? 1 : 0,
      fields.map(field => `${field.key}:${field.label}:${field.unit}:${JSON.stringify(field.positiveOptions || [])}:${JSON.stringify(field.negativeOptions || [])}:${field.allowCustom ? 1 : 0}:${field.max}:${field.required ? 1 : 0}`).join(';'),
      [...form.openCustom].join(','),
      cetele().loaded
    ].join('|');
    if (!options.force && form.signature === signature) {
      syncForm(form);
      if (form.signature === signature) return;
    }
    const values = displayValues(form, date);
    const fieldsMarkup = fields.map(field => (field.type === 'metin'
      ? extraTextMarkup(form, field, values[field.key])
      : numberFieldMarkup(form, field, values[field.key]))).join('');
    // Okuma dışındaki alışkanlıkların kayıtları gelene kadar alanları soluk durur, gelince yerinde netleşir.
    const waiting = fields.length > 1 && !cetele().loaded;
    const extrasArea = form.root.querySelector('.ok-extras');
    if (extrasArea && form.staticSignature === staticSignature) {
      const heights = textHeights(extrasArea);
      extrasArea.classList.toggle('is-revealing', !waiting && extrasArea.classList.contains('is-waiting'));
      extrasArea.classList.toggle('is-waiting', waiting);
      extrasArea.setAttribute('aria-busy', String(waiting));
      extrasArea.innerHTML = fieldsMarkup;
      restoreTextHeights(extrasArea, heights);
      form.signature = signature;
      if (form.renderedDate && form.renderedDate !== date) {
        // Gün değişti: başlık ve şerit yerinde kalır, yalnız seçili gün işareti ile alanlar güncellenir.
        form.root.querySelectorAll('.ok-day[data-date]').forEach(day => {
          const selected = day.dataset.date === date;
          day.classList.toggle('is-selected', selected);
          day.setAttribute('aria-pressed', String(selected));
        });
        markSwitching(form);
        scrollToSelectedWeek(form);
      }
      form.renderedDate = date;
      syncForm(form);
      autosizeTexts(extrasArea);
      return;
    }
    const name = greetingName(form);
    // Düğme ilk çizimde gerçek durumuyla gelir; gün değişince "Kaydet"ten "Kaydedildi"ye geçiş görünmesin.
    const saveState = saveButtonState(form);
    const secondaryState = secondaryButtonState(form, values);
    window.setHtmlKeepingImages(form.root, `
      ${name ? profileHeaderMarkup(form, name) : ''}
      ${daysMarkup(form)}
      <div class="ok-extras${waiting ? ' is-waiting' : ''}" aria-busy="${waiting}">${fieldsMarkup}</div>
      <div class="ok-entry-actions">
        <button type="button" class="ok-btn ok-btn-ghost ok-secondary-btn" data-action="${secondaryState.action}"${secondaryState.disabled ? ' disabled' : ''}>${secondaryButtonMarkup(secondaryState)}</button>
        <button type="button" class="ok-btn ok-btn-primary ok-save-btn" data-action="${saveState.action}" data-state="${saveState.key}" aria-live="polite"${saveState.disabled ? ' disabled' : ''}>${saveButtonMarkup(saveState)}</button>
      </div>`);
    form.signature = signature;
    form.staticSignature = staticSignature;
    // Gün değiştiğinde form baştan kurulur; içerik hafifçe belirerek gelir (ilk çizimde animasyon yok).
    if (form.renderedDate && form.renderedDate !== date) {
      markSwitching(form);
    }
    form.renderedDate = date;
    const strip = form.root.querySelector('.ok-days');
    if (strip) {
      let frame = 0;
      strip.addEventListener('scroll', () => {
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(() => syncWeekView(form));
      }, { passive: true });
    }
    watchStrip(form, strip);
    scrollToSelectedWeek(form);
    syncForm(form);
    autosizeTexts(form.root);
  }

  // Aynı gün içindeki değişikliklerde yalnız değerler güncellenir (yazarken odak kaybolmasın).
  function syncForm(form) {
    const root = form.root;
    if (form.pendingWeekScroll) scrollToSelectedWeek(form);
    const values = displayValues(form, form.date);
    const reading = cetele().readingOf(form.userId, form.date);
    const area = root.querySelector('.ok-extras');
    if (area) {
      // Yeşil/kırmızı zemin yalnız kaydedilmiş okuma durumunu gösterir; taslak anında renklendirmez.
      area.classList.toggle('is-read', reading?.status === 'okudum');
      area.classList.toggle('is-missed', reading?.status === 'okumadım');
    }
    const streakSlot = root.querySelector('[data-slot="streak"]');
    if (streakSlot) {
      // Rozet varsa yalnız sayı değişir (artınca "+1" yükselip kaybolur); yoksa (ya da seri bittiyse) rozet eklenir/kaldırılır.
      const streak = metrics().currentStreak(recordsOf(form.userId));
      const countElement = streakSlot.querySelector('[data-streak-count]');
      if (streak > 0 && countElement) {
        const previous = Number(countElement.dataset.streakCount);
        if (previous !== streak) {
          countElement.dataset.streakCount = String(streak);
          countElement.textContent = formatNumber(streak);
          if (streak > previous) showStreakGain(countElement, streak - previous);
        }
      } else if (streak > 0 !== Boolean(countElement)) {
        streakSlot.innerHTML = streakBadgeMarkup(form);
      }
    }
    const subSlot = root.querySelector('[data-slot="profile-sub"]');
    const totalsSlot = root.querySelector('[data-slot="profile-totals"]');
    if (subSlot || totalsSlot) {
      const details = profileDetails(form);
      if (subSlot && subSlot.textContent !== details.subtitle) subSlot.textContent = details.subtitle;
      if (totalsSlot && totalsSlot.textContent !== details.totals) totalsSlot.textContent = details.totals;
    }
    const goalSlot = root.querySelector('[data-slot="profile-goal"]');
    if (goalSlot) {
      const goalHtml = goalMarkup(form);
      if (goalSlot.dataset.state !== goalHtml) {
        goalSlot.dataset.state = goalHtml;
        goalSlot.innerHTML = goalHtml;
      }
    }
    const saveButton = root.querySelector('.ok-save-btn');
    if (saveButton) {
      const saveState = saveButtonState(form);
      // Aynı durumda yeniden yazılmaz; "Kaydedildi" animasyonu her çağrıda yeniden oynamasın.
      if (saveButton.dataset.state !== saveState.key) {
        saveButton.dataset.state = saveState.key;
        saveButton.dataset.action = saveState.action;
        saveButton.innerHTML = saveButtonMarkup(saveState);
      }
      saveButton.disabled = saveState.disabled;
    }
    const secondaryButton = root.querySelector('.ok-secondary-btn');
    if (secondaryButton) {
      const secondaryState = secondaryButtonState(form, values);
      if (secondaryButton.dataset.action !== secondaryState.action) {
        secondaryButton.dataset.action = secondaryState.action;
        secondaryButton.innerHTML = secondaryButtonMarkup(secondaryState);
      }
      secondaryButton.disabled = secondaryState.disabled;
    }
    root.querySelectorAll('.ok-day[data-date]').forEach(day => {
      day.classList.remove('is-read', 'is-missed', 'is-filled', 'is-empty');
      day.classList.add(dayState(form.userId, day.dataset.date));
    });
    root.querySelectorAll('.ct-field').forEach(fieldElement => {
      const field = cetele().activeFields().find(item => item.key === fieldElement.dataset.key);
      if (!field) return;
      fieldElement.classList.toggle('is-invalid', Boolean(form.invalid?.has(field.key)) && isBlank(values[field.key]));
      if (field.type !== 'sayi') return;
      const fieldValue = values[field.key];
      const hasValue = fieldValue !== undefined && fieldValue !== null;
      const index = selectedChipIndex(field, fieldValue);
      const extra = fieldElement.querySelector('.ct-chip[data-chip="extra"]');
      const extraLabel = hasValue && index < 0 ? valueLabel(field, fieldValue) : '';
      // Seçeneklerde olmayan değer geldiyse (ya da gittiyse) alan yeniden çizilir.
      if ((extra ? extra.dataset.label : '') !== extraLabel) {
        form.signature = '';
        return;
      }
      fieldElement.querySelectorAll('.ct-chip[data-chip]').forEach(chip => {
        const selected = chip.dataset.chip === 'extra' || Number(chip.dataset.chip) === index;
        chip.classList.toggle('is-selected', selected);
        chip.setAttribute('aria-checked', String(selected));
      });
      const label = fieldElement.querySelector('.ct-field-value');
      if (label) label.innerHTML = fieldValueText(field, fieldValue);
    });
    syncWeekView(form);
    const dayStatus = root.querySelector('[data-slot="day-state"]');
    if (dayStatus) {
      const dayHtml = dayStateMarkup(form);
      if (dayStatus.dataset.state !== dayHtml) {
        dayStatus.dataset.state = dayHtml;
        dayStatus.innerHTML = dayHtml;
      }
    }
  }

  function setNumberField(form, field, value) {
    if (!canWrite(form.date)) return;
    setDraft(form, field, value);
    renderForm(form);
  }

  // Taslaktaki tüm değişiklikleri tek seferde yazar; okuma alanı ilk kez dolarsa kutlama tetiklenir.
  function saveForm(form) {
    const date = form.date;
    const draft = form.drafts.get(date);
    if (!draft || !canWrite(date)) return;
    if (!cetele().loaded) {
      window.showNotification?.('Günlük alışkanlıklar yükleniyor, birazdan tekrar deneyin', 'error');
      return;
    }
    const missing = missingRequired(displayValues(form, date));
    if (missing.length) {
      form.invalid = new Set(missing.map(field => field.key));
      renderForm(form, { force: true });
      window.showNotification?.(`Zorunlu alışkanlıkları doldurun: ${missing.map(field => field.label).join(', ')}`, 'error');
      form.root.querySelector('.ct-field.is-invalid')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const before = beforeChange(form);
    const readKey = cetele().readField().key;
    const changes = { ...draft };
    form.drafts.delete(date);
    form.invalid = null;
    form.openCustom.clear();
    void cetele().setValues(form.userId, date, changes);
    if (cetele().habitOf(changes[readKey])?.done) celebrate(form, before, date);
    renderForm(form, { force: true });
  }

  function clearForm(form) {
    if (!canWrite(form.date)) return;
    cetele().activeFields().forEach(field => setDraft(form, field, null));
    form.invalid = null;
    form.openCustom.clear();
    renderForm(form, { force: true });
  }

  // Kaydedilmemiş değişiklikleri atar; gün son kaydedilmiş haline döner.
  function discardDraft(form) {
    form.drafts.delete(form.date);
    form.invalid = null;
    form.openCustom.clear();
    renderForm(form, { force: true });
  }

  function handleClick(form, event) {
    if (!form) return;
    const target = event.target.closest('button');
    if (!target || !form.root.contains(target)) return;
    if (target.dataset.date) {
      form.date = target.dataset.date;
      form.openCustom.clear();
      renderForm(form, { force: true });
      return;
    }
    const action = target.dataset.action;
    if (action === 'open-profile') {
      window.showAdminInfoPanel?.();
      return;
    }
    if (action === 'goal') {
      openGoalSheet(form);
      return;
    }
    if (action === 'week-prev' || action === 'week-next') {
      const strip = form.root.querySelector('.ok-days');
      if (strip) strip.scrollBy({ left: (action === 'week-next' ? 1 : -1) * strip.clientWidth, behavior: 'smooth' });
      return;
    }
    if (action === 'retry') {
      cetele().retry(form.userId, form.date);
      return;
    }
    if (action === 'save') {
      saveForm(form);
      return;
    }
    if (action === 'clear') {
      clearForm(form);
      return;
    }
    if (action === 'discard') {
      discardDraft(form);
      return;
    }
    const fieldElement = target.closest('.ct-field');
    const field = fieldElement && cetele().activeFields().find(item => item.key === fieldElement.dataset.key);
    if (!field) return;
    if (target.dataset.chip !== undefined) {
      // Seçili hapa yeniden dokunmak alanı boşaltır.
      if (target.dataset.chip === 'extra') {
        setNumberField(form, field, null);
        return;
      }
      const index = Number(target.dataset.chip);
      const chip = choiceChips(field)[index];
      if (!chip) return;
      const current = displayValues(form, form.date)[field.key];
      setNumberField(form, field, selectedChipIndex(field, current) === index ? null : chip.value);
    } else if (action === 'custom') {
      form.openCustom.add(field.key);
      renderForm(form, { force: true });
      form.root.querySelector(`.ct-field[data-key="${CSS.escape(field.key)}"] [data-custom-input]`)?.focus();
    } else if (action === 'custom-ok') {
      commitCustom(form, field, fieldElement.querySelector('[data-custom-input]'));
    }
  }

  function commitCustom(form, field, input) {
    const raw = String(input?.value || '').replace(',', '.').trim();
    form.openCustom.delete(field.key);
    if (raw !== '') {
      const value = Number(raw);
      if (!Number.isFinite(value) || value <= 0 || value > field.max || !isOnStep(value, field.step)) {
        window.showNotification?.(`${field.label} için 0'dan büyük, en çok ${formatNumber(field.max)} olan geçerli bir değer girin`, 'error');
        form.openCustom.add(field.key);
        return;
      }
      setNumberField(form, field, value);
    }
    renderForm(form, { force: true });
  }

  function handleInput(form, event) {
    if (!form) return;
    const target = event.target;
    if (target.matches('[data-text-input]')) {
      const fieldElement = target.closest('.ct-field');
      const field = fieldElement && cetele().activeFields().find(item => item.key === fieldElement.dataset.key);
      if (!field || !canWrite(form.date)) return;
      setDraft(form, field, target.value.trim() ? target.value.trim() : null);
      // Yazarken yükseklik anında büyür; efektli büyürken yeni satır kısa süre görünmez kalıp yazıyı kaydırıyordu.
      autosizeText(target, { animate: false });
      syncForm(form);
    }
  }

  function handleKeydown(form, event) {
    if (!form) return;
    const target = event.target;
    if (!target.matches('[data-custom-input]')) return;
    const fieldElement = target.closest('.ct-field');
    const field = fieldElement && cetele().activeFields().find(item => item.key === fieldElement.dataset.key);
    if (!field) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      commitCustom(form, field, target);
    } else if (event.key === 'Escape') {
      form.openCustom.delete(field.key);
      renderForm(form, { force: true });
    }
  }

  // Yönetici bir üyenin gününü alttan açılan panelde doldurur.
  function openMemberEntry(userId, date) {
    const member = store()?.getUserById(userId);
    if (!member || !window.RoTaKipBottomSheet) return;
    const content = document.createElement('div');
    content.className = 'ok-entry ok-entry-sheet';
    const form = formFor(content, userId);
    if (date) {
      form.date = date;
      growWeeksFor(form, date);
    }
    const sheet = window.RoTaKipBottomSheet.open({
      title: member.name,
      subtitle: 'Günlük kayıt',
      className: 'ok-sheet',
      content,
      onClose: () => sheetForms.delete(form)
    });
    sheetForms.add(form);
    renderForm(form, { force: true });
    if (!cetele().loaded) cetele().load().catch(() => {});
    return sheet;
  }

  window.openOkumalarMemberEntry = function openOkumalarMemberEntry(userId, date) {
    if (isAdmin()) openMemberEntry(userId, date);
  };

  // İstatistik takviminden bir güne dokunulduğunda.
  window.openOkumalarDaySheet = function openOkumalarDaySheet(date, options = {}) {
    const me = currentUser();
    if (!me) return;
    const userId = options.userId != null ? String(options.userId) : String(me.userId);
    if (userId !== String(me.userId)) {
      if (!isAdmin()) return;
      if (!isSelectableDay(date)) {
        window.showNotification?.('Bu günün kaydı buradan açılamıyor', 'info');
        return;
      }
      openMemberEntry(userId, date);
      return;
    }
    const root = document.getElementById('okumalarEntry');
    if (!root) return;
    window.RoTaKipOkumalarSections?.open('ben');
    const form = formFor(root, userId);
    if (!isSelectableDay(date)) {
      window.showNotification?.('Bu günün kaydı buradan açılamıyor', 'info');
      return;
    }
    growWeeksFor(form, date);
    form.date = date;
    form.openCustom.clear();
    renderForm(form, { force: true });
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ---- Özetim --------------------------------------------------------------------

  function chartMarkup(userId, unit) {
    const today = metrics().todayKey();
    const days = [];
    for (let offset = CHART_DAYS - 1; offset >= 0; offset--) days.push(metrics().addDays(today, -offset));
    const readings = days.map(date => cetele().readingOf(userId, date));
    const amounts = readings.map(reading => (reading?.status === 'okudum' ? reading.amount : null));
    const max = Math.max(1, ...amounts.filter(Number.isFinite));
    const total = amounts.reduce((sum, amount) => sum + (Number.isFinite(amount) ? amount : 0), 0);
    const readDays = readings.filter(reading => reading?.status === 'okudum').length;
    const width = 300;
    const height = 84;
    const gap = 2;
    const barWidth = (width - gap * (CHART_DAYS - 1)) / CHART_DAYS;
    const labelBars = [];
    const bars = readings.map((reading, index) => {
      const x = (index * (barWidth + gap)).toFixed(2);
      if (reading?.status === 'okudum') {
        const amount = amounts[index];
        const barHeight = Number.isFinite(amount) ? Math.max(4, (amount / max) * (height - 6)) : height * 0.3;
        if (Number.isFinite(amount)) labelBars.push({ value: amount, x: (index * (barWidth + gap) + barWidth / 2) / width * 100, top: barHeight / height * 100 });
        const kind = Number.isFinite(amount) ? 'is-read' : 'is-read-plain';
        return `<rect class="ok-spark-bar ${kind}" x="${x}" y="${(height - barHeight).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${barHeight.toFixed(2)}" rx="2"><title>${esc(dateTitle(days[index]))}: ${Number.isFinite(amount) ? withUnit(amount, unit) : 'okudu'}</title></rect>`;
      }
      if (reading?.status === 'okumadım') {
        return `<rect class="ok-spark-bar is-missed" x="${x}" y="${height - 4}" width="${barWidth.toFixed(2)}" height="4" rx="2"><title>${esc(dateTitle(days[index]))}: okumadı</title></rect>`;
      }
      return `<rect class="ok-spark-bar is-empty" x="${x}" y="${height - 2}" width="${barWidth.toFixed(2)}" height="2" rx="1"></rect>`;
    }).join('');
    const first = metrics().parseKey(days[0]);
    return `
      <figure class="ok-spark">
        <figcaption class="ok-spark-head">
          <span>Son 30 gün</span>
          <strong>${total > 0 ? withUnit(total, unit) : `${readDays} gün`}</strong>
        </figcaption>
        <div class="rk-spark-plot">
          <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Son 30 günde ${readDays} gün okundu${total > 0 ? `, toplam ${formatNumber(total)} ${esc(unit)}` : ''}">${bars}</svg>
          ${window.RoTaKipSparkLabels.markup(labelBars, unit)}
        </div>
        <div class="ok-spark-axis" aria-hidden="true"><span>${first.getDate()} ${metrics().MONTH_NAMES[first.getMonth()]}</span><span>Bugün</span></div>
      </figure>`;
  }

  // Lig resmi: fotoğraflar gibi tamamen inince yumuşakça açılır.
  function leagueImageMarkup(league, size) {
    const src = `/images/${league.img}`;
    return `<img class="ok-fade-icon ${window.photoFadeClass(src)}" src="${esc(src)}" alt="" width="${size}" height="${size}">`;
  }

  function renderMine(card, user) {
    const records = recordsOf(user.userId);
    const read = cetele().readField();
    const total = metrics().totalReadDays(records);
    const month = metrics().monthSummary(records);
    // Üç kutu: Bugün · Bu ay · Günlük ort. (hepsi okuma alanının biriminde).
    const today = metrics().todayKey();
    const elapsed = Number(today.slice(8, 10));
    const todayAmount = records
      .filter(record => record && record.date === today && record.status === 'okudum')
      .reduce((sum, record) => sum + (Number(record.amount) || 0), 0);
    const statValue = amount => `${formatNumber(amount)}${read.unit ? `<small> ${esc(read.unit)}</small>` : ''}`;
    const progress = metrics().leagueProgress(total);
    const caption = progress && progress.next
      ? `${esc(progress.next.name)} ligine <strong>${progress.remaining}</strong> gün kaldı`
      : 'En üst ligdesiniz, maşallah!';
    window.setHtmlKeepingImages(card, `
      <div class="ok-card-head">
        <h3 class="ok-card-title">İstatistiklerim</h3>
      </div>
      ${progress ? `
        <button type="button" class="ok-league-row" data-action="ladder" aria-label="Ligleri göster">
          ${leagueImageMarkup(progress.current, 44)}
          <span class="ok-league-row-text">
            <span class="ok-league-row-name">${esc(progress.current.name)} ligi</span>
            <span class="ok-bar ok-bar-thin" aria-hidden="true"><span class="ok-bar-fill" style="width: ${progress.percent.toFixed(1)}%; background: ${esc(progress.current.bg)};"></span></span>
            <small>${caption}</small>
            ${progress.next ? `<span class="ok-league-row-count" aria-label="${total} / ${progress.next.min} gün">${total}/${progress.next.min}</span>` : ''}
          </span>
          <i class="fa-solid fa-chevron-right ok-league-row-chevron" aria-hidden="true"></i>
        </button>` : ''}
      <div class="ok-stats">
        <div class="ok-stat"><span class="ok-stat-label">Bugün</span><strong class="ok-stat-value">${statValue(todayAmount)}</strong></div>
        <div class="ok-stat"><span class="ok-stat-label">Bu ay</span><strong class="ok-stat-value">${statValue(month.amount)}</strong></div>
        <div class="ok-stat"><span class="ok-stat-label">Günlük ort.</span><strong class="ok-stat-value">${statValue(month.amount / elapsed)}</strong></div>
      </div>
      ${chartMarkup(user.userId, read.unit)}
      ${dailyExtrasMarkup()}`);
    card.querySelector('[data-action="ladder"]')?.addEventListener('click', () => openLadderSheet(total));
    card.querySelector('[data-daily="zikir"]')?.addEventListener('click', openDailyZikir);
    card.querySelector('[data-daily="gift"]')?.addEventListener('click', () => window.openDailyGift?.());
  }

  // Günün zikri ve Günün esması (Esmaül Hüsna): Özetim'in altında iki küçük düğme.
  function dailyExtrasMarkup() {
    const tasks = window.RoTaKipDailyTasks ? window.RoTaKipDailyTasks.get() : {};
    const button = (key, icon, label, done) => `
      <button type="button" class="ok-daily${done ? ' is-done' : ''}" data-daily="${key}">
        <i class="${done ? 'fa-solid fa-check' : icon}" aria-hidden="true"></i><span>${label}</span>
      </button>`;
    return `
      <div class="ok-daily-row">
        ${button('zikir', 'fa-solid fa-bullseye', 'Günün zikri', tasks.zikir)}
        ${typeof window.openDailyGift === 'function' ? button('gift', 'fa-solid fa-star-and-crescent', 'Günün esması', tasks.gift) : ''}
      </div>`;
  }

  // Zikirmatik günün zikri seçili açılır (tesbihat-zikirmatik.js). Geçmiş kaydındaki işaretle geri oku gruba döner.
  function openDailyZikir() {
    window.RoTaKipDailyTasks?.set('zikir', true);
    window.navigateRoTaKip?.('/tesbihat?arac=zikirmatik&zikir=gunun', { historyState: { rotakipTesbihat: true } });
  }

  // total === null: giriş yapmamış ziyaretçi; hiçbir kademe "şu an" ya da geçilmiş sayılmaz.
  function openLadderSheet(total) {
    if (!window.RoTaKipBottomSheet) return;
    const leagues = Array.isArray(window.ROTAKIP_LEAGUES) ? window.ROTAKIP_LEAGUES : [];
    const current = total === null ? null : metrics().leagueFor(total);
    const read = cetele().readField();
    const content = document.createElement('div');
    content.className = 'ok-ladder';
    content.innerHTML = `
      <p class="ok-ladder-intro"><strong>${esc(read.label)}</strong> alışkanlığını tamamladıkça toplam okuma gününüz artar ve daha üst liglere yükselebilirsiniz.</p>
      <ol class="ok-ladder-list">
        ${leagues.map((league, index) => {
          const isCurrent = current && league.name === current.name;
          const isPassed = total !== null && total >= league.max && !isCurrent;
          const isLast = index === leagues.length - 1;
          const range = isLast ? `${league.min}+ gün` : `${league.min}–${league.max - 1} gün`;
          return `
            <li class="ok-ladder-item${isCurrent ? ' is-current' : ''}${isPassed ? ' is-passed' : ''}">
              <span class="ok-ladder-step" aria-hidden="true">${isPassed ? '<i class="fa-solid fa-check"></i>' : index + 1}</span>
              ${leagueImageMarkup(league, 40)}
              <span class="ok-ladder-name">${esc(league.name)}</span>
              <span class="ok-ladder-range">${isCurrent ? '<em>Şu an</em> · ' : ''}${range}</span>
            </li>`;
        }).join('')}
      </ol>`;
    window.RoTaKipBottomSheet.open({
      title: 'Ligler',
      subtitle: current ? `${current.name} · ${formatNumber(total)} okuma günü` : 'Ligler',
      className: 'ok-sheet',
      content
    });
  }
  window.openOkumalarLadderSheet = () => {
    const user = currentUser();
    openLadderSheet(user ? metrics().totalReadDays(recordsOf(user.userId)) : null);
  };

  // ---- Ana çizim -----------------------------------------------------------------

  function renderToday() {
    const section = document.getElementById('okumalarBolumBen');
    if (!section || !metrics() || !store() || !cetele()) return;
    const user = currentUser();
    const entry = document.getElementById('okumalarEntry');
    const mine = document.getElementById('okumalarMine');
    if (entry) entry.hidden = !user;
    if (mine) mine.hidden = !user;
    if (user) {
      if (!cetele().loaded) cetele().load().catch(() => {});
      if (entry) renderForm(formFor(entry, user.userId));
      if (mine) renderMine(mine, user);
    }
    sheetForms.forEach(form => renderForm(form));
  }

  window.renderOkumalarToday = renderToday;
  window.addEventListener('rotakip:cetele-changed', () => renderToday());
  window.addEventListener('rotakip:amount-type-changed', () => renderToday());
  window.addEventListener('rotakip:reading-edit-policy-changed', () => renderToday());
  window.addEventListener('rotakip:daily-tasks-changed', () => renderToday());
})();

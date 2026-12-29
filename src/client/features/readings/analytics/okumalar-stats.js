/*
 * Okumalar istatistikleri (grafikler yalın SVG/CSS'tir; veriler window.globalDataStore'dan
 * istemcide hesaplanır, okuma verisi okuma alanından (ilk alan) gelir).
 *  - Bugün (#okumalarMyStats): giriş yapan kişinin grafikleri — alışkanlık çizelgesi (satırlar
 *    alışkanlıklar), özet kutuları, son 7 gün, alışkanlık takvimi (alışkanlık seçilir), haftalık okuma,
 *    haftanın günleri, diğer alışkanlıklar, son bir yıl, rozetler.
 *  - Grup › Sıralama ve Grup mesajlarının altı (#okumalarStats): grup grafikleri — özet kutuları,
 *    alışkanlık çizelgesi (satırlar üyeler, alışkanlık seçilir), alışkanlık takvimi (üye + alışkanlık
 *    seçilir; Bugün'deki takvimle aynı bileşen), haftalık katılım, haftanın günleri.
 *    (Kişi sıralamaları Sıralama'dadır.)
 *  - Sıralamadaki üye panelinden "İstatistikler": aynı kişi grafikleri bir alt panelde açılır.
 *
 * Eski giriş noktaları (loadReadingStats, loadMonthlyCalendar, renderLongestSeries,
 * refreshMonthlyCalendarForUser, updateMonthlyCalendarUsers) korunur; hepsi tek bir
 * çizimi zamanlar. Bölüm gizliyken çizim ertelenir ve bölüm açıldığında yapılır.
 */
(function initializeOkumalarStats() {
  const metrics = () => window.RoTaKipReadingMetrics;
  const WEEKDAY_NAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const SHORT_MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const HEATMAP_MIN_WEEKS = 12;
  const HEAT_CHUNK_DAYS = 360; // /api/cetele aralık sınırı 400 gün; daha uzun aralıklar parçalanır
  const TREND_WEEKS = 12;

  // Çetele deposu diğer alışkanlıkların son 63 gününü tutar (cetele-store.js RANGE_DAYS); daha eski aylar ayrıca istenir.
  const CETELE_STORE_DAYS = 63;

  const state = {
    dirty: true,
    frame: null,
    bound: false
  };

  // ---- Yardımcılar ---------------------------------------------------------

  function esc(value) {
    return typeof window.escapeHtml === 'function'
      ? window.escapeHtml(String(value ?? ''))
      : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  }

  function amountUnit() {
    return typeof window.getCurrentAmountType === 'function' ? window.getCurrentAmountType() : 'sayfa';
  }

  function currentUser() {
    return typeof LocalStorageManager !== 'undefined' ? LocalStorageManager.getCurrentUserInfo() : null;
  }

  function store() {
    return window.globalDataStore || null;
  }

  function users() {
    const dataStore = store();
    return dataStore ? dataStore.getUsers() : [];
  }

  function recordsOf(userId) {
    const dataStore = store();
    return dataStore && typeof dataStore.getStatsForUser === 'function'
      ? dataStore.getStatsForUser(String(userId))
      : [];
  }

  function statusMapOf(userId) {
    const dataStore = store();
    const map = dataStore && typeof dataStore.getStatMap === 'function' ? dataStore.getStatMap() : null;
    return (map && map.get(String(userId))) || {};
  }

  function amountOf(record) {
    const value = Number(record && record.amount);
    return record && record.status === 'okudum' && record.amount != null && record.amount !== '' && Number.isFinite(value)
      ? value
      : null;
  }

  function shortDate(key) {
    const date = metrics().parseKey(key);
    return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}`;
  }

  // "30 Kasım" gibi, ay adı kısaltılmadan.
  function dayLabel(key) {
    const date = metrics().parseKey(key);
    return `${date.getDate()} ${metrics().MONTH_NAMES[date.getMonth()]}`;
  }

  function sectionVisible(id) {
    const section = document.getElementById(id);
    return Boolean(section && !section.hidden);
  }

  function datesBetween(from, to) {
    const list = [];
    for (let cursor = from; cursor <= to; cursor = metrics().addDays(cursor, 1)) list.push(cursor);
    return list;
  }

  function canEditCalendar(userId) {
    const me = currentUser();
    if (!me) return false;
    return String(userId) === String(me.userId) || me.userAuthority === 'admin';
  }

  // ---- Kişisel -------------------------------------------------------------

  // Takvim, çizelge ve yıllık görünümün renk açıklaması: yapıldı / yapılmadı / boş (üç renk).
  // Grupta yalnız kitap okuma alışkanlığı varsa "okundu/okunmadı", birden fazla alışkanlık varsa "yapıldı/yapılmadı" yazar.
  function stateLegend(onlyReading, group = false) {
    const verb = onlyReading ? 'okudu' : 'yaptı';
    const done = group ? `Yarısı+ ${verb}` : (onlyReading ? 'Okundu' : 'Yapıldı');
    const missed = group ? `Yarıdan azı ${verb}` : (onlyReading ? 'Okunmadı' : 'Yapılmadı');
    return `<span class="ok-legend" aria-hidden="true"><i class="is-done"></i>${done}<i class="${group ? 'is-partial' : 'is-missed'}"></i>${missed}<i class="is-empty"></i>Boş</span>`;
  }

  // Yıllık güç: seçilen alışkanlığın en eski kaydından bugüne tüm haftalar tek şeritte gösterilir (en az
  // HEATMAP_MIN_WEEKS hafta); en yeni hafta sağda, eskiye doğru yatay kaydırılır. Okuma alışkanlığı tüm okuma
  // geçmişinden, diğerleri son 63 gün için çetele deposundan, daha eski günler için /api/cetele'den (400 günlük
  // parçalar) alınır; ilk kayıt günü /summary özetinden bulunur. view = { groupId, fieldKey }.
  const heatRanges = new Map(); // `${groupId}|${from}|${to}` -> { status: 'loading' | 'ready' | 'error', entries: Map, waiters: [] }

  // Ay sınırı: hücrelerin (15px + 4px boşluk) arasından geçen basamaklı çizgi. Ayın 1'i haftanın ortasındaysa
  // üstte sütunun sağından iner, 1'inin üstünden sola döner ve sütunun solundan alta uzanır.
  const HEAT_STEP = 19;
  const HEAT_HEIGHT = 7 * HEAT_STEP - 4;

  function heatMonthLine(week, day) {
    const left = week * HEAT_STEP - 2;
    if (day === 0) return week ? `M${left} 0V${HEAT_HEIGHT}` : '';
    return `M${left + HEAT_STEP} 0V${day * HEAT_STEP - 2}H${left}V${HEAT_HEIGHT}`;
  }

  function newHeatView() {
    return { groupId: null, fieldKey: null, fitWeeks: 0 };
  }

  const heatViews = { own: newHeatView(), group: newHeatView() };

  // Grup günü: üyelerin en az yarısı yaptıysa "yapıldı", kayıt var ama yarıdan azsa "yapılmadı", kayıt yoksa boş.
  const GROUP_DONE_SHARE = 0.5;

  function remoteHeatRange(from, to) {
    const groupId = window.groupid;
    const cacheKey = `${groupId}|${from}|${to}`;
    const cached = heatRanges.get(cacheKey);
    if (cached) return cached;
    const item = { status: 'loading', entries: new Map(), waiters: [] };
    heatRanges.set(cacheKey, item);
    const chunks = [];
    for (let chunkFrom = from; chunkFrom <= to;) {
      const chunkEnd = metrics().addDays(chunkFrom, HEAT_CHUNK_DAYS - 1);
      const end = chunkEnd < to ? chunkEnd : to;
      chunks.push([chunkFrom, end]);
      chunkFrom = metrics().addDays(end, 1);
    }
    Promise.all(chunks.map(([chunkFrom, chunkTo]) => fetch(`/api/cetele/${encodeURIComponent(groupId)}?from=${chunkFrom}&to=${chunkTo}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin'
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Alışkanlık kayıtları alınamadı');
      (data.entries || []).forEach(entry => item.entries.set(`${String(entry.userId)}|${entry.date}`, entry.values || {}));
    }))).then(() => {
      item.status = 'ready';
    }).catch(error => {
      console.warn('Yıllık güç yüklenemedi:', error);
      item.status = 'error';
    }).finally(() => {
      item.waiters.splice(0).forEach(callback => callback());
    });
    return item;
  }

  // config = { view, user } (kişi) ya da { view, group: true, wide? } (tüm üyeler).
  function heatmapCard(config) {
    const cetele = window.RoTaKipCetele;
    const view = config.view;
    if (view.groupId !== window.groupid) Object.assign(view, newHeatView(), { groupId: window.groupid });
    const members = config.group ? users() : [config.user].filter(Boolean);
    if (!members.length) return '';
    const fields = cetele ? cetele.activeFields() : [];
    const field = fields.find(item => item.key === view.fieldKey) || fields[0] || null;
    view.fieldKey = field ? field.key : null;
    const isRead = !field || field.key === cetele.readField().key;

    const today = metrics().todayKey();
    const storeStart = metrics().addDays(today, -(CETELE_STORE_DAYS - 1));
    const byMember = new Map(members.map(member => [String(member._id), new Map(recordsOf(member._id).map(record => [record.date, record]))]));
    const needed = Math.max(1, Math.ceil(members.length * GROUP_DONE_SHARE));
    // Grafiğin başı: alışkanlığın en eski kaydı (tüm zamanlar). İlk kayıttan önceki günler gün sayısına katılmaz.
    const summary = !isRead && cetele ? weekSummaryState() : null;
    const summaryLoading = Boolean(summary && summary.status === 'loading');
    const summaryReady = Boolean(summary && summary.status === 'ready' && cetele.loaded);
    let earliest = null;
    const take = date => {
      if (date && (!earliest || date < earliest)) earliest = date;
    };
    if (isRead) {
      byMember.forEach(records => {
        records.forEach(record => {
          if (record.status === 'okudum' || record.status === 'okumadım') take(record.date);
        });
      });
    } else if (summaryReady) {
      members.forEach(member => {
        const base = summary.stats.get(`${String(member._id)}|${field.key}`);
        if (base) take(base.first);
        cetele.entriesForUser(member._id).forEach(entry => {
          if (cetele.habitOf(entry.values?.[field.key])) take(entry.date);
        });
      });
    }
    const lastWeekStart = metrics().weekStartKey(today);
    // Kart genişliği boş kalmasın diye (bindHeatmap ölçer) en az o kadar hafta çizilir; en eski kaydın ayı da
    // başlığıyla görünsün diye şerit o ayın 1'ini içeren haftadan başlar (öncesi boş günlerdir).
    const minWeeks = Math.max(HEATMAP_MIN_WEEKS, view.fitWeeks || 0);
    const minStart = metrics().addDays(lastWeekStart, -7 * (minWeeks - 1));
    const firstWeek = earliest ? metrics().weekStartKey(`${earliest.slice(0, 8)}01`) : minStart;
    const start = firstWeek < minStart ? firstWeek : minStart;
    const weeks = Math.round((metrics().parseKey(lastWeekStart) - metrics().parseKey(start)) / (7 * 86400000)) + 1;

    const remote = summaryReady && start < storeStart ? remoteHeatRange(start, today) : null;
    const remoteLoading = Boolean(remote && remote.status === 'loading');
    const failed = Boolean((remote && remote.status === 'error') || (summary && summary.status === 'error'));
    const loading = !isRead && (!cetele || !cetele.loaded || summaryLoading || remoteLoading);
    const valueAt = (member, date) => {
      if (isRead) return byMember.get(String(member._id)).get(date);
      if (remote && date < storeStart) return remote.entries.get(`${String(member._id)}|${date}`)?.[field.key];
      return cetele.getEntry(member._id, date)?.values?.[field.key];
    };
    // { done: yapan üye, seen: kaydı olan üye } — kişide 1 üyeden ibarettir.
    const dayOf = date => {
      let done = 0;
      let seen = 0;
      members.forEach(member => {
        const info = habitDayOf(valueAt(member, date), isRead);
        if (!info) return;
        seen += 1;
        if (info.done) done += 1;
      });
      return { done, seen };
    };

    const columns = [];
    const months = [];
    const monthLines = [];
    let doneDays = 0;
    let totalDays = 0;
    let lastMonth = null;
    for (let week = 0; week < weeks; week++) {
      const weekStart = metrics().addDays(start, week * 7);
      // Henüz başlamamış ayın adı ve çizgisi görünmez.
      const firstDay = datesBetween(weekStart, metrics().addDays(weekStart, 6)).findIndex(date => date.endsWith('-01') && date <= today);
      const firstOfMonth = firstDay >= 0 ? metrics().addDays(weekStart, firstDay) : null;
      if (firstOfMonth) monthLines.push(heatMonthLine(week, firstDay));
      const monthIndex = metrics().parseKey(firstOfMonth || weekStart).getMonth();
      if (week === 0 && !firstOfMonth) lastMonth = monthIndex;
      if (firstOfMonth && monthIndex !== lastMonth) {
        // Ad, çizginin üst ucundan başlar: ay hafta ortasında başlıyorsa çizgi sütunun sağındadır.
        const labelColumn = Math.min(week + (firstDay ? 2 : 1), weeks);
        months.push(`<span style="grid-column: ${labelColumn};">${SHORT_MONTHS[monthIndex]}</span>`);
        lastMonth = monthIndex;
      }
      const cells = [];
      for (let day = 0; day < 7; day++) {
        const date = metrics().addDays(weekStart, day);
        if (date > today) {
          cells.push('<i class="is-future"></i>');
          continue;
        }
        const status = loading || failed ? { done: 0, seen: 0 } : dayOf(date);
        if (earliest && date >= earliest) totalDays += 1;
        let className = '';
        if (status.done >= needed) {
          className = 'is-done';
          doneDays += 1;
        } else if (status.seen) {
          // Grupta yarıdan azının yaptığı gün "yapılmadı" değildir; kırmızı yerine açık vurgu tonu.
          className = config.group ? 'is-partial' : 'is-missed';
        }
        const title = config.group && status.seen ? `${shortDate(date)}: ${status.done}/${members.length} üye` : shortDate(date);
        cells.push(`<i class="${className}" title="${esc(title)}"></i>`);
      }
      columns.push(`<span class="ok-heat-week">${cells.join('')}</span>`);
    }

    let foot = `<span><strong>${doneDays}/${totalDays}</strong> gün</span>`;
    if (loading || !failed) foot = foot.replace('<span>', `<span ${revealAttrs('yillik-ozet', loading)}>`);
    if (failed) foot = '<span>Kayıtlar yüklenemedi. <button type="button" class="ok-habit-retry" data-heat-retry>Tekrar dene</button></span>';
    return `
      <article class="ok-card ok-stats-card ok-heatmap${config.wide ? ' ok-stats-wide' : ''}${loading ? ' is-loading' : ''}"${remoteLoading ? ` data-heat-range="${start}|${today}"` : ''}${summaryLoading ? ' data-heat-summary' : ''}>
        <div class="ok-card-head">
          <h3 class="ok-card-title">Yıllık güç</h3>
        </div>
        <div class="ok-heat-controls">
          ${fields.length ? `
          <select class="ok-habit-select" data-heat-field aria-label="Alışkanlık seç">
            ${fields.map(item => `<option value="${esc(item.key)}"${item.key === field.key ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>` : '<span class="ok-heat-spacer"></span>'}
        </div>
        <div class="ok-heat-scroll" data-heat-scroll>
          <div class="ok-heat">
            <div class="ok-heat-months" style="--heat-weeks: ${weeks};" aria-hidden="true">${months.join('')}</div>
            <div class="ok-heat-grid" style="--heat-weeks: ${weeks};" role="img" aria-label="${totalDays} günün ${doneDays} günü ${isRead ? 'okundu' : 'yapıldı'}" aria-busy="${loading ? 'true' : 'false'}">${columns.join('')}<svg class="ok-heat-lines" aria-hidden="true"><path d="${monthLines.join('')}"/></svg></div>
          </div>
        </div>
        <div class="ok-cal-foot ok-heat-foot">
          ${foot}
          ${stateLegend(fields.length < 2, config.group)}
        </div>
      </article>`;
  }

  // Alışkanlık seçimi yalnız grafik ile alt satırdaki sayıyı değiştirir; seçim kutusu ve renk açıklaması yerinde kalır.
  // en yeni hafta her zaman görünür kalacak biçimde sağa kaydırılır. Kart gizliyken çizildiyse (iskelet bekleyen bölüm,
  // henüz açılmamış alt panel) ölçü 0'dır ve kaydırma işlemez; görünür olunca, ekrana çizilmeden önce yapılır.
  function bindHeatmap(card, config) {
    if (!card) return;
    const view = config.view;
    // Hafta sütunu 15px + 4px boşluk; kartın görünen genişliğini dolduracak hafta sayısı. Sayı değiştiyse kart
    // yeniden çizilip bağlanır (true döner).
    const fitToWidth = () => {
      const scroller = card.querySelector('[data-heat-scroll]');
      const fit = scroller ? Math.floor((scroller.clientWidth + 4) / 19) : 0;
      if (fit <= 0 || fit === view.fitWeeks) return false;
      view.fitWeeks = fit;
      const holder = document.createElement('template');
      holder.innerHTML = heatmapCard(config).trim();
      const next = holder.content.firstElementChild;
      if (!next) return false;
      card.replaceWith(next);
      bindHeatmap(next, config);
      return true;
    };
    let shownObserver = null;
    const scrollToLatest = () => {
      const scroller = card.querySelector('[data-heat-scroll]');
      if (!scroller) return;
      if (scroller.clientWidth) {
        scroller.scrollLeft = scroller.scrollWidth;
        return;
      }
      if (shownObserver || typeof ResizeObserver !== 'function') return;
      shownObserver = new ResizeObserver(() => {
        if (!card.clientWidth) return;
        shownObserver.disconnect();
        shownObserver = null;
        if (!fitToWidth()) scrollToLatest();
      });
      shownObserver.observe(card);
    };
    if (fitToWidth()) return;
    scrollToLatest();
    // Kayıtlar yüklenirken bekleyen aralık/özet bitince grafik tazelenir.
    const watch = () => {
      if (card.hasAttribute('data-heat-summary') && weekSummary && weekSummary.status === 'loading') {
        weekSummary.waiters.push(() => { if (card.isConnected) redraw(); });
      }
      const range = card.dataset.heatRange;
      if (range) {
        const [from, to] = range.split('|');
        const item = heatRanges.get(`${window.groupid}|${from}|${to}`);
        if (item && item.status === 'loading') item.waiters.push(() => { if (card.isConnected) redraw(); });
      }
    };
    const redraw = () => {
      const holder = document.createElement('template');
      holder.innerHTML = heatmapCard(config).trim();
      const next = holder.content.firstElementChild;
      if (!next) return;
      card.className = next.className;
      ['data-heat-range', 'data-heat-summary'].forEach(name => {
        if (next.hasAttribute(name)) card.setAttribute(name, next.getAttribute(name));
        else card.removeAttribute(name);
      });
      // Hafta sayısı aynıysa hücreler yerinde güncellenir (renk geçişi CSS transition ile yumuşar); değilse şerit yenilenir.
      const oldCells = card.querySelectorAll('.ok-heat-grid i');
      const newCells = next.querySelectorAll('.ok-heat-grid i');
      if (oldCells.length && oldCells.length === newCells.length) {
        newCells.forEach((cell, index) => {
          const current = oldCells[index];
          if (current.className !== cell.className) current.className = cell.className;
          if (current.title !== cell.title) current.title = cell.title;
        });
        const grid = card.querySelector('.ok-heat-grid');
        const nextGrid = next.querySelector('.ok-heat-grid');
        ['aria-label', 'aria-busy'].forEach(name => grid.setAttribute(name, nextGrid.getAttribute(name)));
        ['.ok-heat-months', '.ok-heat-lines'].forEach(part => card.querySelector(part).replaceWith(next.querySelector(part)));
      } else {
        card.querySelector('[data-heat-scroll]').replaceWith(next.querySelector('[data-heat-scroll]'));
      }
      window.drawWithReveal(card, () => {
        card.querySelector('.ok-heat-foot > span:not(.ok-legend)').replaceWith(next.querySelector('.ok-heat-foot > span:not(.ok-legend)'));
      });
      scrollToLatest();
      watch();
    };
    card.querySelector('[data-heat-field]')?.addEventListener('change', event => {
      view.fieldKey = event.target.value;
      redraw();
    });
    card.addEventListener('click', event => {
      if (!event.target.closest('[data-heat-retry]')) return;
      [...heatRanges.keys()].forEach(key => { if (key.startsWith(`${window.groupid}|`)) heatRanges.delete(key); });
      redraw();
    });
    watch();
  }

  // Grup rozetleri kişisel rozetlerden ayrıdır: grubun ortak başarılarını ölçer.
  // Gün başına { done: okuyan üye, seen: kaydı olan üye }; "grup günü" üyelerin en az yarısı okuyunca sayılır.
  function groupDayStats(list) {
    const days = new Map();
    list.forEach(member => {
      recordsOf(member._id).forEach(record => {
        if (!record.date || (record.status !== 'okudum' && record.status !== 'okumadım')) return;
        const day = days.get(record.date) || { done: 0, seen: 0 };
        day.seen += 1;
        if (record.status === 'okudum') day.done += 1;
        days.set(record.date, day);
      });
    });
    return days;
  }

  // { icon, title, hint, value, target, text }: value/target ilerlemeyi, text sayıyı gösterir.
  function groupBadges() {
    const list = users();
    const total = list.length;
    const days = groupDayStats(list);
    const needed = Math.max(1, Math.ceil(total * GROUP_DONE_SHARE));
    const dates = [...days.keys()].sort();
    const today = metrics().todayKey();
    const thisMonth = metrics().monthKey(today);

    // Koşulu sağlayan en uzun ardışık gün sayısı.
    const longestRun = test => {
      let best = 0;
      let run = 0;
      let previous = null;
      dates.forEach(date => {
        if (!test(days.get(date))) {
          run = 0;
          previous = null;
          return;
        }
        run = previous && metrics().addDays(previous, 1) === date ? run + 1 : 1;
        previous = date;
        if (run > best) best = run;
      });
      return best;
    };

    const maxDone = dates.reduce((best, date) => Math.max(best, days.get(date).done), 0);
    const readDays = dates.reduce((sum, date) => sum + days.get(date).done, 0);

    // Her günü grup günü olan en iyi (tamamlanmış) ay; en iyi oran ilerleme olarak gösterilir.
    let bestMonthRatio = 0;
    const monthDays = new Map();
    dates.forEach(date => {
      if (days.get(date).done >= needed) monthDays.set(date.slice(0, 7), (monthDays.get(date.slice(0, 7)) || 0) + 1);
    });
    monthDays.forEach((count, month) => {
      const [year, number] = month.split('-').map(Number);
      const ratio = count / new Date(year, number, 0).getDate();
      if (month < thisMonth) bestMonthRatio = Math.max(bestMonthRatio, ratio);
    });

    const readersThisMonth = list.filter(member => recordsOf(member._id).some(record => record.status === 'okudum' && String(record.date).startsWith(thisMonth))).length;
    const multi = total >= 2;
    const ratio = (value, target) => (target > 0 ? Math.min(1, value / target) : 0);
    const watch = longestRun(day => day.done >= 1);
    const chain = longestRun(day => day.done >= needed);

    return [
      { icon: '🤝', title: 'Tam Kadro', hint: 'Bir günde tüm üyeler okudu', progress: multi ? ratio(maxDone, total) : 0, text: multi ? `en çok ${maxDone}/${total} üye` : 'en az 2 üye gerekir' },
      { icon: '🕯️', title: 'Kesintisiz Nöbet', hint: '14 gün her gün en az bir kişi okudu', progress: ratio(watch, 14), text: `${Math.min(watch, 14)}/14 gün` },
      { icon: '🔗', title: 'Kopmayan Zincir', hint: 'Üyelerin yarısı 7 gün üst üste okudu', progress: ratio(chain, 7), text: `${Math.min(chain, 7)}/7 gün` },
      { icon: '🌕', title: 'Tam Ay', hint: 'Bir ayın her günü üyelerin yarısı okudu', progress: bestMonthRatio, text: `en iyi ay %${Math.round(bestMonthRatio * 100)}` },
      { icon: '🎯', title: 'Tam Katılım', hint: 'Bu ay her üye en az bir gün okudu', progress: multi ? ratio(readersThisMonth, total) : 0, text: multi ? `${readersThisMonth}/${total} üye` : 'en az 2 üye gerekir' },
      { icon: '🐪', title: 'Kervan', hint: 'Grup 10 üyeye ulaştı', progress: ratio(total, 10), text: `${Math.min(total, 10)}/10 üye` },
      { icon: '📚', title: 'Ortak Hazine', hint: 'Üyelerin toplam 1.000 okuma günü', progress: ratio(readDays, 1000), text: `${formatNumber(Math.min(readDays, 1000))}/1.000 gün` },
      { icon: '🏛️', title: 'Büyük Külliye', hint: 'Üyelerin toplam 10.000 okuma günü', progress: ratio(readDays, 10000), text: `${formatNumber(Math.min(readDays, 10000))}/10.000 gün` }
    ].map(badge => ({ ...badge, earned: badge.progress >= 1 }));
  }

  function groupBadgesCard() {
    const badges = groupBadges();
    const earned = badges.filter(badge => badge.earned).length;
    return `
      <article class="ok-card ok-stats-card ok-stats-wide ok-group-badges-card">
        <div class="ok-card-head">
          <h3 class="ok-card-title">Grup rozetleri</h3>
          <span class="ok-card-aside">${earned}/${badges.length}</span>
        </div>
        <ul class="ok-group-badges">
          ${badges.map(badge => `
            <li class="ok-group-badge${badge.earned ? ' is-earned' : ''}">
              <span class="ok-group-badge-icon" aria-hidden="true">${badge.icon}</span>
              <span class="ok-group-badge-body">
                <strong>${esc(badge.title)}</strong>
                <small>${esc(badge.hint)}</small>
                <span class="ok-bar ok-bar-thin" aria-hidden="true"><span class="ok-bar-fill" style="width: ${(badge.progress * 100).toFixed(1)}%;"></span></span>
                <em>${badge.earned ? 'Kazanıldı ✓' : esc(badge.text)}</em>
              </span>
            </li>`).join('')}
        </ul>
      </article>`;
  }

  // config = { user } (kişi) ya da { group: true } (grup rozetleri ayrı kartta).
  function badgesCard(config) {
    if (config.group) return groupBadgesCard();
    const badges = metrics().badgesFor(recordsOf(config.user._id), amountUnit());
    const earned = badges.filter(badge => badge.earned).length;
    return `
      <article class="ok-card ok-stats-card ok-stats-wide">
        <div class="ok-card-head">
          <h3 class="ok-card-title">Rozetler</h3>
          <span class="ok-card-aside">${earned}/${badges.length}</span>
        </div>
        <ul class="ok-badges">
          ${badges.map(badge => `
            <li class="ok-badge${badge.earned ? ' is-earned' : ''}">
              <span class="ok-badge-icon" aria-hidden="true">${badge.icon}</span>
              <span class="ok-badge-title">${esc(badge.title)}</span>
            </li>`).join('')}
        </ul>
      </article>`;
  }

  // ---- Telefonda geçişli kartlar --------------------------------------------
  // Telefonda aynı konuyu anlatan kartlar alt alta dizilmez: çizelge/takvim ve üç güç grafiği birer kartta
  // toplanır, üstteki düğmelerle biri seçilir. Hepsi çizilidir, seçilmeyenler CSS ile gizlenir; kartlar kendi
  // başlarına yeniden çizilebildiği için seçim kartlarda değil, saran kartta (data-shown) durur.

  const SWITCH_STORAGE_KEY = 'rotakip:grafik-gorunumu';
  const CHART_SWITCHES = {
    kayit: { label: 'Alışkanlık kayıtları görünümü', names: { cizelge: 'Çizelge', takvim: 'Takvim' } },
    guc: { label: 'Güç grafiği', names: { gunluk: 'Günlük', haftalik: 'Haftalık', yillik: 'Yıllık' } }
  };

  // Son seçilenler bu cihazda hatırlanır; seçim yoksa her kartın ilk görünümü açılır.
  function readSwitchChoices() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SWITCH_STORAGE_KEY) || '{}') || {};
      return { ben: { ...saved.ben }, grup: { ...saved.grup } };
    } catch (_error) {
      return { ben: {}, grup: {} };
    }
  }

  const switchChoices = readSwitchChoices();

  function saveSwitchChoices() {
    try {
      window.localStorage.setItem(SWITCH_STORAGE_KEY, JSON.stringify(switchChoices));
    } catch (_error) {
      // Depolama kapalıysa seçim yalnız bu sayfa yüklemesinde geçerlidir.
    }
  }

  // panes: { görünüm: { markup, card, config, draw, bind } }; card kartın seçicisi, draw/bind onu yeniden çizmek içindir.
  function chartSwitchMarkup(name, choices, panes) {
    const { label, names } = CHART_SWITCHES[name];
    const keys = Object.keys(names).filter(key => panes[key].markup);
    if (keys.length < 2) return keys.map(key => panes[key].markup).join('');
    const shown = keys.includes(choices[name]) ? choices[name] : keys[0];
    return `
      <section class="ok-card ok-stats-wide ok-chart-switch" data-chart-switch="${name}" data-shown="${shown}">
        <div class="ct-segment" role="group" aria-label="${label}">
          ${keys.map(key => `<button type="button" class="ct-segment-btn${key === shown ? ' is-active' : ''}" data-chart-show="${key}" aria-pressed="${key === shown}">${names[key]}</button>`).join('')}
        </div>
        ${keys.map(key => panes[key].markup).join('')}
      </section>`;
  }

  function bindChartSwitch(container, name, choices, panes) {
    const root = container.querySelector(`[data-chart-switch="${name}"]`);
    if (!root) return;
    const buttons = [...root.querySelectorAll('[data-chart-show]')];
    const show = key => {
      if (key === root.dataset.shown) return;
      const from = panes[root.dataset.shown].config.view;
      const { card, config, draw, bind } = panes[key];
      root.dataset.shown = key;
      buttons.forEach(button => {
        const active = button.dataset.chartShow === key;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      choices[name] = key;
      saveSwitchChoices();
      // Seçili alışkanlık yeni görünüme taşınır. Alışkanlık seçilmeyen kartta (kişinin çizelgesi) fieldKey boştur.
      if (!from.fieldKey || !config.view.fieldKey || from.fieldKey === config.view.fieldKey) return;
      config.view.fieldKey = from.fieldKey;
      const holder = document.createElement('template');
      holder.innerHTML = draw(config).trim();
      const next = holder.content.firstElementChild;
      if (!next) return;
      swapCard(root.querySelector(card), next);
      bind(next, config);
    };
    buttons.forEach(button => button.addEventListener('click', () => show(button.dataset.chartShow)));
  }

  function recordPanes(week, weekConfig, habit, habitConfig) {
    return {
      cizelge: { markup: week, card: '.ok-tracker-grid', config: weekConfig, draw: weekGridCard, bind: bindWeekGrid },
      takvim: { markup: habit, card: '.ok-habit-calendar', config: habitConfig, draw: habitCalendarCard, bind: bindHabitCalendar }
    };
  }

  function powerPanes(weekdays, weekdayConfig, trend, trendConfig, heatmap, heatConfig) {
    return {
      gunluk: { markup: weekdays, card: '.ok-power-weekday', config: weekdayConfig, draw: weekdayCard, bind: bindPowerCard },
      haftalik: { markup: trend, card: '.ok-power-trend', config: trendConfig, draw: trendCard, bind: bindPowerCard },
      yillik: { markup: heatmap, card: '.ok-heatmap', config: heatConfig, draw: heatmapCard, bind: bindHeatmap }
    };
  }

  // Bir üyenin tüm kişi grafikleri; ctx = { habit, rerender, beforeEdit } her çizim alanına (Bugün / alt panel) özeldir.
  function renderPersonal(container, user, ctx) {
    const list = [user];
    const habitConfig = { view: ctx.habit, pickUser: false, user, share: true, beforeEdit: ctx.beforeEdit };
    const weekConfig = { view: ctx.week, group: false, user, beforeEdit: ctx.beforeEdit };
    const week = weekGridCard(weekConfig);
    const habit = habitCalendarCard(habitConfig);
    const trendConfig = { view: ctx.trend, members: () => list, personal: true, draw: trendCard };
    const weekdayConfig = { view: ctx.weekday, members: () => list, personal: true, draw: weekdayCard };
    const trend = trendCard(trendConfig);
    const weekdays = weekdayCard(weekdayConfig);
    const heatConfig = { view: ctx.heat, user };
    const heatmap = heatmapCard(heatConfig);
    const badges = badgesCard({ user });
    const records = recordPanes(week, weekConfig, habit, habitConfig);
    const powers = powerPanes(weekdays, weekdayConfig, trend, trendConfig, heatmap, heatConfig);

    // Web'de Bugün sayfası iki sütundur: kartlar günlük kaydın (ctx.split) ve Özetim'in altına paylaştırılır.
    // Telefonda aynı konudaki kartlar geçişli tek kartta toplanır; web'deki alt panelde tek akışta çizilir.
    if (ctx.split) {
      ctx.split.replaceChildren();
      ctx.split.insertAdjacentHTML('beforeend', [week, habit].join(''));
      container.innerHTML = [weekdays, trend, heatmap, badges].join('');
    } else if (mobileQuery.matches) {
      container.innerHTML = `
        ${chartSwitchMarkup('kayit', ctx.choices, records)}
        ${chartSwitchMarkup('guc', ctx.choices, powers)}
        ${badges}`;
      bindChartSwitch(container, 'kayit', ctx.choices, records);
      bindChartSwitch(container, 'guc', ctx.choices, powers);
    } else {
      container.innerHTML = `
        ${week}
        ${habit}
        <div class="ok-stats-wide ok-stats-flow">
          ${weekdays}
          ${trend}
          ${heatmap}
        </div>
        ${badges}`;
    }

    bindWeekGrid((ctx.split || container).querySelector('.ok-tracker-grid'), weekConfig);
    bindHabitCalendar((ctx.split || container).querySelector('.ok-habit-calendar'), habitConfig);
    bindPowerCard(container.querySelector('.ok-power-trend'), trendConfig);
    bindPowerCard(container.querySelector('.ok-power-weekday'), weekdayConfig);
    bindHeatmap(container.querySelector('.ok-heatmap'), heatConfig);
  }

  // ---- Grup ----------------------------------------------------------------

  function participationRate(list, dates) {
    if (!list.length || !dates.length) return 0;
    let read = 0;
    list.forEach(user => {
      const map = statusMapOf(user._id);
      dates.forEach(date => { if (map[date] === 'okudum') read += 1; });
    });
    return read / (list.length * dates.length);
  }

  function groupTiles(list) {
    const today = metrics().todayKey();
    const monthDates = datesBetween(`${metrics().monthKey(today)}-01`, today);
    const readToday = list.filter(user => statusMapOf(user._id)[today] === 'okudum').length;
    const me = currentUser();
    let groupDays = 0;
    let groupAmount = 0;
    let myDays = 0;
    let myAmount = 0;
    list.forEach(user => {
      const month = metrics().monthSummary(recordsOf(user._id));
      groupDays += month.days;
      groupAmount += month.amount;
      if (me && String(me.userId) === String(user._id)) {
        myDays = month.days;
        myAmount = month.amount;
      }
    });
    const useAmount = groupAmount > 0;
    const share = useAmount ? (groupAmount ? myAmount / groupAmount : 0) : (groupDays ? myDays / groupDays : 0);
    const isMember = me && list.some(user => String(user._id) === String(me.userId));
    return `
      <div class="ok-stats ok-stats-4">
        <div class="ok-stat"><span class="ok-stat-label">Bugün okuyan</span><strong class="ok-stat-value">${readToday}<small>/${list.length}</small></strong></div>
        <div class="ok-stat"><span class="ok-stat-label">Bu ay toplam</span><strong class="ok-stat-value">${useAmount ? `${formatNumber(groupAmount)}<small> ${esc(amountUnit())}</small>` : `${groupDays}<small> gün</small>`}</strong></div>
        <div class="ok-stat"><span class="ok-stat-label">Bu ay katılım</span><strong class="ok-stat-value">%${Math.round(participationRate(list, monthDates) * 100)}</strong></div>
        ${isMember ? `<div class="ok-stat"><span class="ok-stat-label">Katkın</span><strong class="ok-stat-value">%${Math.round(share * 100)}</strong></div>` : ''}
      </div>`;
  }

  // ---- Alışkanlık takvimi --------------------------------------------------
  // Seçilen üyenin seçilen alışkanlığı aylık takvimde görünür; Bugün'de (ve üye panelinde) üye sabittir,
  // Grup'ta üye de seçilir. Okuma alışkanlığı tüm okuma geçmişinden, diğerleri son 63 gün için çetele
  // deposundan, daha eski günler için /api/cetele'den ay ay alınır. Kendi günü ve (yönetici) herkesin günü
  // dokununca günlük kayıt paneliyle açılır. config = { view, pickUser, user?, share?, beforeEdit? }.

  function newHabitView() {
    return { groupId: null, userId: null, fieldKey: null, month: null };
  }

  const habitViews = { own: newHabitView(), group: newHabitView() };
  const habitMonths = new Map(); // `${groupId}|${YYYY-MM}` -> { status: 'loading' | 'ready' | 'error', entries: Map, waiters: [] }

  function resetHabitViews() {
    habitViews.own = newHabitView();
    habitViews.group = newHabitView();
    heatViews.own = newHeatView();
    heatViews.group = newHeatView();
    heatRanges.clear();
    habitMonths.clear();
    weekViews.own = newWeekView();
    weekViews.group = newWeekView();
    Object.keys(powerViews).forEach(key => { powerViews[key] = newPowerView(); });
    weekLoad = null;
    weekSummary = null;
  }

  function monthEndKey(monthKey) {
    const [year, month] = monthKey.split('-').map(Number);
    return `${monthKey}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
  }

  function shiftMonth(monthKey, step) {
    const base = metrics().parseKey(`${monthKey}-01`);
    base.setMonth(base.getMonth() + step);
    return metrics().monthKey(metrics().dateKey(base));
  }

  function remoteHabitMonth(monthKey) {
    const groupId = window.groupid;
    const cacheKey = `${groupId}|${monthKey}`;
    const cached = habitMonths.get(cacheKey);
    if (cached) return cached;
    const item = { status: 'loading', entries: new Map(), waiters: [] };
    habitMonths.set(cacheKey, item);
    fetch(`/api/cetele/${encodeURIComponent(groupId)}?from=${monthKey}-01&to=${monthEndKey(monthKey)}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin'
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Alışkanlık kayıtları alınamadı');
      (data.entries || []).forEach(entry => item.entries.set(`${String(entry.userId)}|${entry.date}`, entry.values || {}));
      item.status = 'ready';
    }).catch(error => {
      console.warn('Alışkanlık takvimi yüklenemedi:', error);
      item.status = 'error';
    }).finally(() => {
      item.waiters.splice(0).forEach(callback => callback());
    });
    return item;
  }

  function onHabitMonthSettled(monthKey, callback) {
    const item = habitMonths.get(`${window.groupid}|${monthKey}`);
    if (item && item.status === 'loading') item.waiters.push(callback);
  }

  // Gösterilen aydan önceki iki ayın kayıtları önceden istenir; o aylara geçilince takvim beklemeden dolu açılır.
  function prefetchHabitMonths(view, minMonth) {
    if (view.fieldKey === window.RoTaKipCetele.readField().key) return;
    const storeStart = metrics().addDays(metrics().todayKey(), -(CETELE_STORE_DAYS - 1));
    const shown = view.month || metrics().monthKey();
    [-1, -2].map(step => shiftMonth(shown, step))
      .filter(month => month >= minMonth && `${month}-01` < storeStart)
      .forEach(remoteHabitMonth);
  }

  // Yatay parmak hareketi: sola sürükleme callback(1), sağa sürükleme callback(-1).
  function onHorizontalSwipe(element, callback) {
    let touch = null;
    element?.addEventListener('touchstart', event => {
      touch = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    }, { passive: true });
    element?.addEventListener('touchend', event => {
      if (!touch) return;
      const point = event.changedTouches[0];
      const dx = point.clientX - touch.x;
      const dy = point.clientY - touch.y;
      touch = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      callback(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  // En eski okuma kaydının ayı; en az son 12 ay gezilebilir.
  function earliestHabitMonth(list) {
    let earliest = null;
    list.forEach(user => {
      recordsOf(user._id).forEach(record => {
        if (record.date && (!earliest || record.date < earliest)) earliest = record.date;
      });
    });
    const fallback = shiftMonth(metrics().monthKey(), -11);
    const month = earliest ? metrics().monthKey(earliest) : fallback;
    return month < fallback ? month : fallback;
  }

  // { done, missed, amount, text, choice } ya da boş gün için null. choice: seçilen yazı seçeneği.
  function habitDayOf(value, isRead) {
    if (isRead) {
      if (!value || !value.status) return null;
      const choice = typeof value.choice === 'string' && value.choice ? value.choice : null;
      if (value.status === 'okumadım') return { missed: true, choice };
      return value.status === 'okudum' ? { done: true, amount: amountOf(value), choice } : null;
    }
    const habit = window.RoTaKipCetele?.habitOf(value);
    if (!habit) return null;
    if (habit.text) return { done: true, text: habit.text };
    if (!habit.done) return { missed: true, choice: habit.choice };
    return { done: true, amount: habit.amount, choice: habit.choice };
  }

  function habitCalendarCard(config) {
    const cetele = window.RoTaKipCetele;
    const view = config.view;
    if (view.groupId !== window.groupid) Object.assign(view, newHabitView(), { groupId: window.groupid });
    const fields = cetele ? cetele.activeFields() : [];
    const people = config.pickUser
      ? [...users()].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr'))
      : [config.user];
    if (!cetele || !fields.length || !people.length || !people[0]) return '';
    const me = currentUser();
    const user = config.pickUser
      ? people.find(item => String(item._id) === String(view.userId))
        || (me && people.find(item => String(item._id) === String(me.userId)))
        || people[0]
      : config.user;
    const field = fields.find(item => item.key === view.fieldKey) || fields[0];
    view.userId = String(user._id);
    view.fieldKey = field.key;

    const isRead = field.key === cetele.readField().key;
    const today = metrics().todayKey();
    const currentMonth = metrics().monthKey(today);
    const minMonth = earliestHabitMonth(config.pickUser ? users() : [user]);
    if (view.month && (view.month >= currentMonth || view.month < minMonth)) view.month = null;
    const monthKey = view.month || currentMonth;
    const [year, month] = monthKey.split('-').map(Number);
    const first = `${monthKey}-01`;
    const daysInMonth = new Date(year, month, 0).getDate();
    const offset = (metrics().parseKey(first).getDay() + 6) % 7;

    // Son 63 günün değerleri çetele deposundadır (düzenlemeler orada hemen görünür); daha eski günler ay ay istenir.
    const storeStart = metrics().addDays(today, -(CETELE_STORE_DAYS - 1));
    const remote = !isRead && first < storeStart ? remoteHabitMonth(monthKey) : null;
    const remoteLoading = Boolean(remote && remote.status === 'loading');
    const failed = Boolean(remote && remote.status === 'error');
    const loading = !isRead && (!cetele.loaded || remoteLoading);
    let valueAt;
    if (isRead) {
      const byDate = new Map(recordsOf(user._id).map(record => [record.date, record]));
      valueAt = date => byDate.get(date);
    } else {
      valueAt = date => (remote && date < storeStart
        ? remote.entries.get(`${String(user._id)}|${date}`)?.[field.key]
        : cetele.getEntry(user._id, date)?.values?.[field.key]);
    }

    const unit = isRead ? amountUnit() : (field.unit || '');
    const doneWord = isRead ? 'okudu' : 'yapıldı';
    const missedWord = isRead ? 'okumadı' : 'yapılmadı';
    const days = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${monthKey}-${String(day).padStart(2, '0')}`;
      days.push({ day, date, info: loading || failed ? null : habitDayOf(valueAt(date), isRead) });
    }
    const total = days.reduce((sum, item) => sum + (item.info && item.info.amount ? item.info.amount : 0), 0);
    const editable = canEditCalendar(user._id);

    const cells = [];
    for (let index = 0; index < offset; index++) cells.push('<span class="ok-cal-cell is-pad" aria-hidden="true"></span>');
    days.forEach(({ day, date, info }) => {
      const classes = ['ok-cal-cell'];
      const amount = info && info.done ? info.amount ?? null : null;
      const future = date > today;
      if (info && info.done) classes.push('is-read');
      if (info && info.missed) classes.push('is-missed');
      if (date === today) classes.push('is-today');
      if (future) classes.push('is-future');
      let detail = 'boş';
      if (info && info.missed) detail = info.choice ? info.choice.toLocaleLowerCase('tr') : missedWord;
      else if (info && info.done) {
        detail = doneWord;
        if (amount !== null) detail += `, ${formatNumber(amount)}${unit ? ` ${unit}` : ''}`;
        else if (info.choice) detail += `: ${info.choice}`;
        else if (info.text) detail += `: ${info.text.length > 60 ? `${info.text.slice(0, 60)}…` : info.text}`;
      }
      let mark = '';
      if (amount !== null) mark = formatNumber(amount);
      else if (info && info.done) mark = '✓';
      else if (info && info.missed) mark = '✕';
      // Gün numarası renkli kutunun üstünde, miktar içindedir; iki sayı birbirine karışmaz.
      const inner = `<span class="ok-cal-day">${day}</span><span class="ok-cal-mark${mark.length > 4 ? ' is-long' : ''}">${mark}</span>`;
      const label = `${day} ${metrics().MONTH_NAMES[month - 1]}: ${detail}`;
      cells.push(editable && !future
        ? `<button type="button" class="${classes.join(' ')}" data-date="${date}" aria-label="${esc(label)}">${inner}</button>`
        : `<span class="${classes.join(' ')}" title="${esc(label)}">${inner}</span>`);
    });

    // Toplam yokken de boş kutu kalır; renk açıklaması aydan aya yer değiştirmez.
    let foot = `<span>${total > 0 ? `<strong>${formatNumber(total)}</strong>${unit ? ` ${esc(unit)}` : ''}` : ''}</span>`;
    if (loading) foot = `<span ${revealAttrs('takvim-ozet', true)}>…</span>`;
    else foot = foot.replace('<span>', `<span ${revealAttrs('takvim-ozet', false)}>`);
    if (failed) foot = '<span>Kayıtlar yüklenemedi. <button type="button" class="ok-habit-retry" data-habit-retry>Tekrar dene</button></span>';

    return `
      <article class="ok-card ok-stats-card ok-stats-wide ok-habit-calendar${loading ? ' is-loading' : ''}"${remoteLoading ? ` data-habit-loading-month="${monthKey}"` : ''}>
        <div class="ok-card-head">
          <h3 class="ok-card-title">Alışkanlık takvimi</h3>
          ${config.share ? '<button type="button" class="ok-icon-btn ok-habit-share" data-habit-share aria-label="Takvimi paylaş"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i></button>' : ''}
        </div>
        <div class="ok-habit-pickers">
          ${config.pickUser ? `
          <select class="ok-habit-select" data-habit-pick="user" aria-label="Üye seç">
            ${people.map(item => `<option value="${esc(item._id)}"${String(item._id) === String(user._id) ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}
          </select>` : ''}
          <select class="ok-habit-select" data-habit-pick="field" aria-label="Alışkanlık seç">
            ${fields.map(item => `<option value="${esc(item.key)}"${item.key === field.key ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>
        </div>
        <div class="ok-habit-body">
          <p class="ok-habit-caption" hidden>${esc(`${user.name} · ${field.label}`)}</p>
          <div class="ok-card-head ok-calendar-head ok-habit-month">
            <button type="button" class="ok-icon-btn" data-habit-step="-1" aria-label="Önceki ay"${monthKey <= minMonth ? ' disabled' : ''}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
            <h4 class="ok-card-title ok-habit-month-label">${esc(metrics().monthLabel(first))}</h4>
            <button type="button" class="ok-icon-btn" data-habit-step="1" aria-label="Sonraki ay"${monthKey === currentMonth ? ' disabled' : ''}><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
          </div>
          <div class="ok-cal-grid ok-cal-weekdays" aria-hidden="true">${metrics().DAY_LABELS.map(label => `<span>${label}</span>`).join('')}</div>
          <div ${revealAttrs('takvim-gunler', loading, 'ok-cal-grid ok-cal-days', 0.45)} aria-busy="${loading ? 'true' : 'false'}">${cells.join('')}</div>
          <div class="ok-cal-foot">
            ${foot}
            ${stateLegend(fields.length < 2)}
          </div>
        </div>
      </article>`;
  }

  // Hafta sayısı farklı aya geçilince takvim boyu sıçramaz, yumuşakça değişir.
  function animateCalendarHeight(grid, from) {
    if (!grid || !from || typeof grid.animate !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = grid.getBoundingClientRect().height;
    if (!to || Math.abs(to - from) < 1) return;
    grid.animate([
      { height: `${from}px`, overflow: 'hidden' },
      { height: `${to}px`, overflow: 'hidden' }
    ], { duration: 220, easing: 'ease-out' });
  }

  // Takvim kartının olaylarını bağlar; seçim ve ay değişince yalnız kart yeniden çizilir.
  function bindHabitCalendar(card, config) {
    if (!card) return;
    const view = config.view;
    const redraw = (options = {}) => {
      const holder = document.createElement('template');
      holder.innerHTML = habitCalendarCard(config).trim();
      const next = holder.content.firstElementChild;
      if (!next) return;
      const previousHeight = card.querySelector('.ok-cal-days')?.getBoundingClientRect().height;
      swapCard(card, next);
      animateCalendarHeight(next.querySelector('.ok-cal-days'), previousHeight);
      bindHabitCalendar(next, config);
      if (options.focus) next.querySelector(options.focus)?.focus({ preventScroll: true });
    };
    const prefetch = () => prefetchHabitMonths(view, earliestHabitMonth(config.pickUser ? users() : [config.user]));
    // direction 1: sonraki ay, -1: önceki ay.
    const step = (direction, focus) => {
      const button = card.querySelector(`[data-habit-step="${direction}"]`);
      if (!button || button.disabled) return;
      const next = shiftMonth(view.month || metrics().monthKey(), direction);
      view.month = next >= metrics().monthKey() ? null : next;
      // Önceden istenirken alınamayan ay yeniden denenir.
      const cacheKey = `${window.groupid}|${next}`;
      if (habitMonths.get(cacheKey)?.status === 'error') habitMonths.delete(cacheKey);
      redraw({ focus: focus ? `[data-habit-step="${direction}"]:not(:disabled)` : null });
      prefetch();
    };

    card.querySelectorAll('[data-habit-pick]').forEach(select => {
      select.addEventListener('change', () => {
        if (select.dataset.habitPick === 'user') view.userId = select.value;
        else view.fieldKey = select.value;
        redraw({ focus: `[data-habit-pick="${select.dataset.habitPick}"]` });
        prefetch();
      });
    });
    card.querySelectorAll('[data-habit-step]').forEach(button => {
      button.addEventListener('click', () => step(Number(button.dataset.habitStep), true));
    });
    onHorizontalSwipe(card.querySelector('.ok-habit-body'), direction => step(direction, false));
    card.querySelectorAll('.ok-cal-cell[data-date]').forEach(cell => {
      cell.addEventListener('click', () => {
        const date = cell.dataset.date;
        const isMine = String(view.userId) === String(currentUser()?.userId);
        if (isMine && typeof window.isReadingDateEditableForCurrentUser === 'function'
          && !window.isReadingDateEditableForCurrentUser(date)) {
          window.showReadingEditRestrictionInfo?.('date_restricted');
          return;
        }
        if (typeof config.beforeEdit === 'function') config.beforeEdit();
        window.openOkumalarDaySheet?.(date, { userId: view.userId });
      });
    });
    card.querySelector('[data-habit-retry]')?.addEventListener('click', () => {
      habitMonths.delete(`${window.groupid}|${view.month}`);
      redraw();
    });
    card.querySelector('[data-habit-share]')?.addEventListener('click', () => shareHabitCalendar(card));
    const loadingMonth = card.dataset.habitLoadingMonth;
    if (loadingMonth) onHabitMonthSettled(loadingMonth, () => { if (card.isConnected) redraw(); });
  }

  // Paylaşılan resimde seçiciler yoktur; üye · alışkanlık satırı ve ay başlığı görünür.
  function shareHabitCalendar(card) {
    const body = card.querySelector('.ok-habit-body');
    if (!body || typeof window.shareContainerAsImage !== 'function') return;
    const caption = card.querySelector('.ok-habit-caption')?.textContent || '';
    const monthText = card.querySelector('.ok-habit-month-label')?.textContent || '';
    const title = [caption, monthText].filter(Boolean).join(' · ');
    void window.shareContainerAsImage({
      container: body,
      modalId: 'monthShareModal',
      titleText: title,
      fileNamePrefix: 'aylik-takvim',
      shareTitle: 'Aylık takvim',
      shareText: `${title} takvimi`,
      onRestore: () => {},
      prepareImages: null,
      prepareClone: clonedDocument => {
        clonedDocument.querySelectorAll('.ok-habit-body .ok-icon-btn').forEach(button => { button.style.display = 'none'; });
        clonedDocument.querySelectorAll('.ok-habit-caption').forEach(element => element.removeAttribute('hidden'));
      }
    });
  }

  // ---- Alışkanlık çizelgesi ------------------------------------------------
  // Satırlar Bugün'de (ve üye panelinde) kişinin alışkanlıkları, Grup'ta üyelerdir (alışkanlık seçilir).
  // Sütunlar en yeni gün solda olacak biçimde son günlerdir (geniş ekranda 7, telefonda 5); oklar ve yatay
  // kaydırma önceki/sonraki günlere geçer. Hücre: yapıldıysa ✓ ya da miktar, yapılmadıysa ✕, bugün boşsa
  // boş halka. Satır başındaki halka görünen günlerdeki tamamlanma oranıdır. Düzenlenebilen hücreye
  // (kendi günü, yöneticiye herkesin günü) dokununca o günün kaydı açılır.
  // config = { view, group, user?, beforeEdit? }.

  const WEEK_MAX_DAYS_BACK = 728; // en çok ~2 yıl geriye gidilir
  const WEEK_MIN_DAYS_BACK = 27; // hiç kayıt yoksa da 4 hafta gezilebilir
  const WEEK_PREFETCH_DAYS = 28; // eski günler istenirken bu kadar gün fazlası birlikte alınır
  const narrowQuery = window.matchMedia('(max-width: 480px)');
  const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
  // Her satır (alışkanlık / üye) sırayla bir renk alır; hepsi beyaz yazıyla okunacak koyulukta.
  // Kırmızı "yapılmadı" işaretine ayrıldığı için listede yoktur.
  const TRACKER_COLORS = ['#2b8a3e', '#4e54c8', '#d9480f', '#c2255c', '#0c8a7b', '#1971c2', '#9c36b5', '#0b7285'];

  function newWeekView() {
    return { groupId: null, fieldKey: null, end: null };
  }

  const weekViews = { own: newWeekView(), group: newWeekView() };
  let weekLoad = null; // { groupId, status: 'loading' | 'error', waiters: [] } — 63 günden eski çetele kayıtları

  function weekDayCount() {
    return narrowQuery.matches ? 5 : 7;
  }

  // Diğer alışkanlıkların `start` gününden itibaren değerleri hazır mı; değilse eksik aralık çetele deposuna
  // eklenir (loadOlder bitince 'rotakip:cetele-changed' ile yeniden çizilir).
  function weekEntriesState(start) {
    const cetele = window.RoTaKipCetele;
    if (!cetele || !cetele.loaded) return 'loading';
    const loadedFrom = cetele.loadedFrom;
    if (!loadedFrom || start >= loadedFrom) return 'ready';
    const groupId = window.groupid;
    if (weekLoad && weekLoad.groupId === groupId) return weekLoad.status;
    const current = { groupId, status: 'loading', waiters: [] };
    weekLoad = current;
    cetele.loadOlder(metrics().addDays(start, -WEEK_PREFETCH_DAYS)).then(() => {
      if (weekLoad === current) weekLoad = null;
    }).catch(error => {
      console.warn('Eski alışkanlık kayıtları yüklenemedi:', error);
      current.status = 'error';
    }).finally(() => {
      current.waiters.splice(0).forEach(callback => callback());
    });
    return 'loading';
  }

  // ---- Tüm zaman başarı oranı -------------------------------------------------
  // Satır oranı = yapılan gün / o kişinin o alışkanlıktaki ilk kaydından bugüne geçen gün (bugün henüz
  // girilmediyse bugün sayılmaz). Okuma alanı tüm okuma geçmişinden sayılır. Diğer alanlarda çetele
  // deposunun başlangıcından (bugün − 62) önceki günler /api/cetele/:groupId/summary özetinden,
  // sonraki günler depodan sayılır; böylece yeni kaydedilen değerler de hemen yansır.
  let weekSummary = null; // { groupId, before, status, stats: Map(`${userId}|${key}` -> { first, done }), waiters }

  function weekSummaryState() {
    const groupId = window.groupid;
    const before = metrics().addDays(metrics().todayKey(), -(CETELE_STORE_DAYS - 1));
    if (weekSummary && weekSummary.groupId === groupId && weekSummary.before === before) return weekSummary;
    const current = { groupId, before, status: 'loading', stats: new Map(), waiters: [] };
    weekSummary = current;
    fetch(`/api/cetele/${encodeURIComponent(groupId)}/summary?before=${before}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin'
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Başarı oranı alınamadı');
      (data.stats || []).forEach(item => current.stats.set(`${String(item.userId)}|${item.key}`, item));
      current.status = 'ready';
    }).catch(error => {
      console.warn('Alışkanlık özeti yüklenemedi:', error);
      current.status = 'error';
    }).finally(() => {
      current.waiters.splice(0).forEach(callback => callback());
    });
    return current;
  }

  function daysSpan(from, to) {
    return Math.round((metrics().parseKey(to) - metrics().parseKey(from)) / 86400000) + 1;
  }

  // { done, counted } ya da veri henüz hazır değilse null. cache: tek çizimde kişi başına kayıt listeleri.
  function allTimeStats(userId, field, isRead, cache) {
    const today = metrics().todayKey();
    let first = null;
    let done = 0;
    let todayFilled = false;
    const visit = (date, isDone) => {
      if (!first || date < first) first = date;
      if (isDone) done += 1;
      if (date === today) todayFilled = true;
    };
    if (isRead) {
      recordsOf(userId).forEach(record => {
        if (record.date && record.date <= today && (record.status === 'okudum' || record.status === 'okumadım')) {
          visit(record.date, record.status === 'okudum');
        }
      });
    } else {
      const cetele = window.RoTaKipCetele;
      const summary = cache.summary;
      if (!summary || summary.status !== 'ready' || !cetele || !cetele.loaded) return null;
      const base = summary.stats.get(`${userId}|${field.key}`);
      if (base && base.first) {
        first = base.first;
        done = Number(base.done) || 0;
      }
      if (!cache.entries.has(userId)) cache.entries.set(userId, cetele.entriesForUser(userId));
      cache.entries.get(userId).forEach(entry => {
        if (entry.date < summary.before || entry.date > today) return;
        const habit = cetele.habitOf(entry.values?.[field.key]);
        if (habit) visit(entry.date, habit.done);
      });
    }
    if (!first) return { done: 0, counted: 0 };
    return { done, counted: daysSpan(first, today) - (todayFilled ? 0 : 1) };
  }

  // 1.250 gibi uzun miktarlar hücreye sığsın diye kısaltılır.
  function compactAmount(amount) {
    if (Math.abs(amount) >= 10000) return `${Math.round(amount / 1000)}B`;
    if (Math.abs(amount) >= 1000) return `${formatNumber(Math.round(amount / 100) / 10)}B`;
    return formatNumber(amount);
  }

  function weekRangeText(days, today) {
    const end = days[0];
    const start = days[days.length - 1];
    if (end === today) return `Son ${days.length} gün`;
    const first = metrics().parseKey(start);
    const last = metrics().parseKey(end);
    const thisYear = metrics().parseKey(today).getFullYear();
    const lastYear = last.getFullYear() !== thisYear ? ` ${last.getFullYear()}` : '';
    if (first.getFullYear() !== last.getFullYear()) {
      return `${first.getDate()} ${SHORT_MONTHS[first.getMonth()]} ${first.getFullYear()} – ${last.getDate()} ${SHORT_MONTHS[last.getMonth()]}${lastYear}`;
    }
    if (first.getMonth() === last.getMonth()) return `${first.getDate()}–${last.getDate()} ${SHORT_MONTHS[last.getMonth()]}${lastYear}`;
    return `${first.getDate()} ${SHORT_MONTHS[first.getMonth()]} – ${last.getDate()} ${SHORT_MONTHS[last.getMonth()]}${lastYear}`;
  }

  // Halkanın ortasında tüm zaman yüzdesi yazar (yükleniyorsa "…", kayıt yoksa "–").
  // Kaydı beklenen değerin öznitelikleri: beklerken `from` saydamlığında durur (0: gizli), gelince yumuşakça açılır.
  function revealAttrs(name, pending, className = '', from = 0) {
    return `class="${[className, pending ? 'is-pending' : ''].filter(Boolean).join(' ')}" data-reveal="${esc(name)}" data-reveal-from="${from}"`;
  }

  // Kartı yenisiyle değiştirir; bekleyen değerleri gelmişse yumuşakça açar.
  function swapCard(card, next) {
    if (card.parentElement) window.drawWithReveal(card.parentElement, () => card.replaceWith(next));
  }

  function weekRingMarkup(stats, name) {
    const ratio = stats && stats.counted ? Math.min(1, stats.done / stats.counted) : 0;
    let text = '…';
    if (stats) text = stats.counted ? String(Math.round(ratio * 100)) : '–';
    const radius = 11;
    const length = 2 * Math.PI * radius;
    return `<svg class="ok-tracker-ring" viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="${radius}" class="ok-tracker-ring-track"></circle>
        <g ${revealAttrs(name, !stats)}>
        <circle cx="14" cy="14" r="${radius}" class="ok-tracker-ring-fill" stroke-dasharray="${(length * ratio).toFixed(2)} ${length.toFixed(2)}" transform="rotate(-90 14 14)"></circle>
        <text x="14" y="14" text-anchor="middle" dominant-baseline="central" class="ok-tracker-ring-text">${text}</text>
        </g>
      </svg>`;
  }

  // Grup'ta üyeler alfabetik; giriş yapan üye en üstte.
  function weekMembers() {
    const myId = String(currentUser()?.userId || '');
    return [...users()].sort((a, b) => {
      if (String(a._id) === myId) return -1;
      if (String(b._id) === myId) return 1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'tr');
    });
  }

  // Gezilebilen en eski gün: kişilerin en eski okuma kaydı (en az 4 hafta, en çok ~2 yıl geriye).
  function weekMinDate(people, today) {
    let earliest = null;
    people.forEach(person => {
      recordsOf(person._id).forEach(record => {
        if (record.date && (!earliest || record.date < earliest)) earliest = record.date;
      });
    });
    const fallback = metrics().addDays(today, -WEEK_MIN_DAYS_BACK);
    const floor = metrics().addDays(today, -WEEK_MAX_DAYS_BACK);
    const min = earliest && earliest < fallback ? earliest : fallback;
    return min < floor ? floor : min;
  }

  function weekCellMarkup(cell) {
    const { info, date, today, pending, editable, unit, isRead, rowLabel, userId } = cell;
    const classes = ['ok-tracker-cell'];
    if (date === today) classes.push('is-today');
    let mark = '';
    let detail;
    if (pending) {
      classes.push('is-loading');
      detail = 'yükleniyor';
    } else if (info && info.done) {
      classes.push('is-done');
      detail = isRead ? 'okudu' : 'yapıldı';
      if (info.amount !== null && info.amount !== undefined) {
        const text = compactAmount(info.amount);
        classes.push('has-amount');
        if (text.length > 3) classes.push('is-long');
        mark = `<span class="ok-tracker-amount">${esc(text)}</span>`;
        detail += `, ${formatNumber(info.amount)}${unit ? ` ${unit}` : ''}`;
      } else {
        mark = ICON_CHECK;
        if (info.choice) detail += `: ${info.choice}`;
        else if (info.text) detail += `: ${info.text.length > 60 ? `${info.text.slice(0, 60)}…` : info.text}`;
      }
    } else if (info && info.missed) {
      classes.push('is-missed');
      mark = ICON_CROSS;
      detail = info.choice ? info.choice.toLocaleLowerCase('tr') : (isRead ? 'okumadı' : 'yapılmadı');
    } else if (date === today) {
      classes.push('is-pending');
      detail = 'henüz girilmedi';
    } else {
      classes.push('is-empty');
      detail = 'girilmedi';
    }
    const parsed = metrics().parseKey(date);
    const label = `${rowLabel}, ${parsed.getDate()} ${metrics().MONTH_NAMES[parsed.getMonth()]} ${WEEKDAY_NAMES[parsed.getDay()]}: ${detail}`;
    const inner = `<span class="ok-tracker-mark">${mark}</span>`;
    return editable && !pending
      ? `<button type="button" class="${classes.join(' ')}" data-date="${date}" data-user="${esc(userId)}" aria-label="${esc(label)}" title="${esc(label)}">${inner}</button>`
      : `<span class="${classes.join(' ')}" role="img" aria-label="${esc(label)}" title="${esc(label)}">${inner}</span>`;
  }

  function weekGridCard(config) {
    const cetele = window.RoTaKipCetele;
    const view = config.view;
    if (view.groupId !== window.groupid) Object.assign(view, newWeekView(), { groupId: window.groupid });
    const fields = cetele ? cetele.activeFields() : [];
    const people = config.group ? weekMembers() : [config.user];
    if (!cetele || !fields.length || !people.length || !people[0]) return '';
    const readKey = cetele.readField().key;
    const field = config.group ? (fields.find(item => item.key === view.fieldKey) || fields[0]) : null;
    if (field) view.fieldKey = field.key;

    // Görünen aralık: `end` (yoksa bugün) ve ondan geriye `count` gün; en eski güne dayanınca sabitlenir.
    const today = metrics().todayKey();
    const count = weekDayCount();
    const minDate = weekMinDate(people, today);
    let end = view.end && view.end < today ? view.end : today;
    const minEnd = metrics().addDays(minDate, count - 1);
    if (end < minEnd) end = minEnd < today ? minEnd : today;
    view.end = end === today ? null : end;
    const days = Array.from({ length: count }, (_, index) => metrics().addDays(end, -index));
    const start = days[days.length - 1];

    const needsEntries = config.group ? field.key !== readKey : fields.some(item => item.key !== readKey);
    const entriesState = needsEntries ? weekEntriesState(start) : 'ready';
    const rows = config.group
      ? people.map(person => ({ user: person, field, label: person.name || '' }))
      : fields.map(item => ({ user: config.user, field: item, label: item.label || '' }));
    const me = currentUser();
    const needsSummary = rows.some(row => row.field.key !== readKey);
    const statsCache = { summary: needsSummary ? weekSummaryState() : null, entries: new Map() };

    // Başlıktaki oran satırların tüm zaman toplamıdır; bir satır hazır değilse "…" görünür.
    let totalDone = 0;
    let totalCounted = 0;
    let statsPending = false;
    const rowsMarkup = rows.map((row, index) => {
      const userId = String(row.user._id);
      const color = TRACKER_COLORS[index % TRACKER_COLORS.length];
      const isRead = row.field.key === readKey;
      const pending = !isRead && entriesState !== 'ready';
      const readMap = isRead ? new Map(recordsOf(userId).map(record => [record.date, record])) : null;
      const unit = isRead ? amountUnit() : (row.field.unit || '');
      const editable = canEditCalendar(userId);
      const cells = days.map(date => {
        const info = pending ? null : habitDayOf(isRead ? readMap.get(date) : cetele.getEntry(userId, date)?.values?.[row.field.key], isRead);
        return weekCellMarkup({ info, date, today, pending, editable, unit, isRead, rowLabel: row.label, userId });
      }).join('');
      const stats = allTimeStats(userId, row.field, isRead, statsCache);
      if (stats) {
        totalDone += stats.done;
        totalCounted += stats.counted;
      } else {
        statsPending = true;
      }
      const isMe = config.group && me && String(me.userId) === userId;
      const name = `${weekRingMarkup(stats, `cizelge-${userId}-${row.field.key}`)}<span class="ok-tracker-name">${esc(row.label)}</span>`;
      const title = esc(stats && stats.counted
        ? `${row.label}: tüm zamanlarda ${stats.done}/${stats.counted} gün (%${Math.round((stats.done / stats.counted) * 100)})`
        : row.label);
      const head = config.group
        ? `<button type="button" class="ok-tracker-label" data-week-member="${esc(userId)}" title="${title}">${name}</button>`
        : `<span class="ok-tracker-label" title="${title}">${name}</span>`;
      return `<div class="ok-tracker-row${isMe ? ' is-me' : ''}" style="--ok-tracker-color: ${color};">${head}${cells}</div>`;
    }).join('');

    const headCells = days.map(date => {
      const parsed = metrics().parseKey(date);
      const name = date === today ? 'Bugün' : metrics().DAY_LABELS[(parsed.getDay() + 6) % 7];
      return `<span class="ok-tracker-day${date === today ? ' is-today' : ''}"><small>${name}</small><strong>${parsed.getDate()}</strong></span>`;
    }).join('');

    const loading = entriesState === 'loading';
    const summaryLoading = Boolean(statsCache.summary && statsCache.summary.status === 'loading');
    const failed = entriesState === 'error' || Boolean(statsCache.summary && statsCache.summary.status === 'error');
    // Başarı oranı (tüm zamanlar) sütun başlıklarının solundadır; alt satır yalnız yükleme/hata/boş durumunu anlatır.
    const hasRatio = !statsPending && totalCounted > 0;
    let ratioText = '–';
    if (statsPending) ratioText = '…';
    else if (hasRatio) ratioText = `%${Math.round((totalDone / totalCounted) * 100)}`;
    let ratioLabel = 'Başarı oranı';
    if (config.group) ratioLabel = 'Grup başarısı';
    else if (me && String(me.userId) === String(config.user._id)) ratioLabel = 'Başarı oranınız';
    let foot = '';
    if (failed) foot = '<span>Kayıtlar yüklenemedi. <button type="button" class="ok-habit-retry" data-week-retry>Tekrar dene</button></span>';
    else if (!statsPending && !totalCounted) foot = '<span>Henüz kayıt yok</span>';
    const subject = config.group ? field.label : (config.user.name || '');
    const tableLabel = `${subject} alışkanlık çizelgesi${hasRatio ? `, ${ratioLabel.toLocaleLowerCase('tr')} ${ratioText}` : ''}`;

    const navMarkup = `
          <div class="ok-tracker-nav">
            <button type="button" class="ok-icon-btn" data-week-step="-1" aria-label="Sonraki günler" title="Sonraki günler"${end >= today ? ' disabled' : ''}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
            <span class="ok-tracker-range" aria-live="polite">${esc(weekRangeText(days, today))}</span>
            <button type="button" class="ok-icon-btn" data-week-step="1" aria-label="Önceki günler" title="Önceki günler"${start <= minDate ? ' disabled' : ''}><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
          </div>`;
    // Başarı oranı Bugün ve Grup'ta aynı düzendedir: etiket gün gezinmesinin soluna, yüzde hemen altına (gün
    // başlıkları satırının soluna) bölünür. Grup'ta alışkanlık seçici bunların da üstünde, tam genişliktedir
    // (uzun ad üç nokta ile kısalır).
    const ratioLabelMarkup = `<span class="ok-tracker-corner is-label"><small>${ratioLabel}</small></span>`;
    const ratioValueMarkup = `<span class="ok-tracker-corner is-value"><strong ${revealAttrs('cizelge-oran', statsPending)}>${ratioText}</strong></span>`;
    const pickerMarkup = config.group ? `
          <select class="ok-habit-select ok-tracker-field" data-week-field aria-label="Alışkanlık seç">
            ${fields.map(item => `<option value="${esc(item.key)}"${item.key === field.key ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>` : '';

    return `
      <article class="ok-card ok-stats-card ok-stats-wide ok-tracker-grid${loading ? ' is-loading' : ''}"${loading || summaryLoading ? ' data-week-loading' : ''}>
        <div class="ok-card-head ok-tracker-head">
          <h3 class="ok-card-title">Alışkanlık çizelgesi</h3>
        </div>
        ${config.group ? `<div class="ok-habit-pickers">${pickerMarkup}</div>` : ''}
        <div class="ok-tracker-controls is-summary">${ratioLabelMarkup}${navMarkup}</div>
        <div class="ok-tracker-table" role="group" aria-label="${esc(tableLabel)}" style="--ok-tracker-days: ${count};">
          <div class="ok-tracker-row ok-tracker-headrow" aria-hidden="true">
            ${ratioValueMarkup}
            ${headCells}
          </div>
          <div ${revealAttrs('cizelge-gunler', loading, 'ok-tracker-body', 0.45)} aria-busy="${loading}">${rowsMarkup}</div>
        </div>
        <div class="ok-cal-foot ok-tracker-foot">
          ${foot}
          <span class="ok-tracker-legend" aria-hidden="true" style="--ok-tracker-color: ${TRACKER_COLORS[0]};">
            <span class="ok-tracker-cell is-done${rowsMarkup.includes('has-amount') ? ' has-amount' : ''}"><span class="ok-tracker-mark">${ICON_CHECK}</span></span>${fields.length < 2 ? 'okundu' : 'yapıldı'}
            <span class="ok-tracker-cell is-missed"><span class="ok-tracker-mark">${ICON_CROSS}</span></span>${fields.length < 2 ? 'okunmadı' : 'yapılmadı'}
            <span class="ok-tracker-cell is-empty"><span class="ok-tracker-mark"></span></span>boş
          </span>
        </div>
      </article>`;
  }

  // Kartın olaylarını bağlar; gün kaydırma ve alışkanlık seçimi yalnız kartı yeniden çizer.
  function bindWeekGrid(card, config) {
    if (!card) return;
    const view = config.view;
    const redraw = (options = {}) => {
      const holder = document.createElement('template');
      holder.innerHTML = weekGridCard(config).trim();
      const next = holder.content.firstElementChild;
      if (!next) return;
      swapCard(card, next);
      bindWeekGrid(next, config);
      if (options.focus) next.querySelector(options.focus)?.focus();
    };
    // direction 1: daha eski günler (sağa doğru), -1: daha yeni günler.
    const step = (direction, focus) => {
      const button = card.querySelector(`[data-week-step="${direction}"]`);
      if (!button || button.disabled) return;
      const today = metrics().todayKey();
      const next = metrics().addDays(view.end || today, -direction * weekDayCount());
      view.end = next >= today ? null : next;
      redraw({ focus: focus ? `[data-week-step="${direction}"]:not(:disabled)` : null });
    };

    card.querySelectorAll('[data-week-step]').forEach(button => {
      button.addEventListener('click', () => step(Number(button.dataset.weekStep), true));
    });
    card.querySelector('[data-week-field]')?.addEventListener('change', event => {
      view.fieldKey = event.target.value;
      redraw({ focus: '[data-week-field]' });
    });
    card.querySelectorAll('[data-week-member]').forEach(button => {
      button.addEventListener('click', () => window.openOkumalarStatsFor?.(button.dataset.weekMember));
    });
    card.querySelectorAll('.ok-tracker-cell[data-date]').forEach(cell => {
      cell.addEventListener('click', () => {
        const { date, user: userId } = cell.dataset;
        const isMine = String(userId) === String(currentUser()?.userId);
        if (isMine && typeof window.isReadingDateEditableForCurrentUser === 'function'
          && !window.isReadingDateEditableForCurrentUser(date)) {
          window.showReadingEditRestrictionInfo?.('date_restricted');
          return;
        }
        if (typeof config.beforeEdit === 'function') config.beforeEdit();
        window.openOkumalarDaySheet?.(date, { userId });
      });
    });
    card.querySelector('[data-week-retry]')?.addEventListener('click', () => {
      if (weekLoad && weekLoad.status === 'error') weekLoad = null;
      if (weekSummary && weekSummary.status === 'error') weekSummary = null;
      redraw();
    });

    // Yatay kaydırma: sola sürükleme daha eski, sağa sürükleme daha yeni günleri getirir.
    onHorizontalSwipe(card.querySelector('.ok-tracker-table'), direction => step(direction, false));

    // Eski günler ya da tüm zaman özeti gelince kart (hâlâ sayfadaysa) yeniden çizilir.
    if (card.hasAttribute('data-week-loading')) {
      const refresh = () => { if (card.isConnected) redraw(); };
      if (weekLoad && weekLoad.status === 'loading') weekLoad.waiters.push(refresh);
      if (weekSummary && weekSummary.status === 'loading') weekSummary.waiters.push(refresh);
    }
  }

  // Haftalık / Günlük güç: seçilen alışkanlığın son 12 haftadaki katılım yüzdesi. Okuma alışkanlığı okuma
  // kayıtlarından, diğerleri çetele deposundan (63 günden eski günler /api/cetele'den) hesaplanır.
  // config = { view, members(), personal, draw }; view = { groupId, fieldKey } kartın kendi alışkanlık seçimidir.
  function newPowerView() {
    return { groupId: null, fieldKey: null };
  }

  const powerViews = {
    ownTrend: newPowerView(),
    ownWeekday: newPowerView(),
    groupTrend: newPowerView(),
    groupWeekday: newPowerView()
  };

  // Haftalık ve Günlük güç aynı aralığı ister (tek istek); ikisinin de en eski gününü kapsar.
  function powerRangeStart(today) {
    return metrics().addDays(metrics().weekStartKey(today), -7 * TREND_WEEKS);
  }

  function powerSource(config, from) {
    const cetele = window.RoTaKipCetele;
    const view = config.view;
    if (view.groupId !== window.groupid) Object.assign(view, newPowerView(), { groupId: window.groupid });
    const members = config.members();
    const fields = cetele ? cetele.activeFields() : [];
    const field = fields.find(item => item.key === view.fieldKey) || fields[0] || null;
    view.fieldKey = field ? field.key : null;
    const isRead = !field || field.key === cetele.readField().key;
    const today = metrics().todayKey();
    const storeStart = metrics().addDays(today, -(CETELE_STORE_DAYS - 1));
    const remote = !isRead && from < storeStart ? remoteHeatRange(from, today) : null;
    const failed = Boolean(remote && remote.status === 'error');
    const loading = !isRead && (!cetele || !cetele.loaded || Boolean(remote && remote.status === 'loading'));
    // { done, seen }: seen, o gün için kayıt girilmiş mi.
    const dayOf = (member, date) => {
      if (isRead) {
        const status = statusMapOf(member._id)[date];
        return { done: status === 'okudum', seen: status === 'okudum' || status === 'okumadım' };
      }
      const value = remote && date < storeStart
        ? remote.entries.get(`${String(member._id)}|${date}`)?.[field.key]
        : cetele.getEntry(member._id, date)?.values?.[field.key];
      const info = habitDayOf(value, false);
      return { done: Boolean(info && info.done), seen: Boolean(info) };
    };
    // { done, counted }: yapılan ve sayılan gün (grupta üyelerin toplamı). Bugün henüz işaretlenmediyse sayılmaz
    // (çizelgedeki başarı oranıyla aynı kural).
    const tally = dates => {
      let done = 0;
      let counted = 0;
      if (loading || failed) return { done, counted };
      members.forEach(member => dates.forEach(date => {
        const day = dayOf(member, date);
        if (date === today && !day.seen) return;
        counted += 1;
        if (day.done) done += 1;
      }));
      return { done, counted };
    };
    // Sayılacak gün yoksa null döner.
    const rate = dates => {
      if (loading || failed || !members.length || !dates.length) return 0;
      const { done, counted } = tally(dates);
      return counted ? done / counted : null;
    };
    return { fields, field, isRead, loading, failed, rate, tally, range: remote ? `${from}|${today}` : '' };
  }

  function powerHeadMarkup(title, source, period = '') {
    const picker = source.fields.length ? `
        <div class="ok-habit-pickers">
          <select class="ok-habit-select" data-power-field aria-label="Alışkanlık seç">
            ${source.fields.map(item => `<option value="${esc(item.key)}"${item.key === source.field.key ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>
        </div>` : '';
    return `
        <div class="ok-card-head">
          <h3 class="ok-card-title">${title}</h3>
          ${period ? `<span class="ok-power-period">${period}</span>` : ''}
        </div>${picker}`;
  }

  // Hata durumunda karşılaştırma satırının yerine geçen ileti; sorun yoksa boş döner (yüklenirken satır gizlidir).
  function powerStateMessage(source) {
    if (source.failed) return 'Kayıtlar yüklenemedi. <button type="button" class="ok-habit-retry" data-power-retry>Tekrar dene</button>';
    return '';
  }

  // Alışkanlık seçimi yalnız kartı yeniden çizer; uzak kayıtlar gelince de kart kendini tazeler.
  function bindPowerCard(card, config) {
    if (!card) return;
    const redraw = focus => {
      const holder = document.createElement('template');
      holder.innerHTML = config.draw(config).trim();
      const next = holder.content.firstElementChild;
      if (!next) return;
      swapCard(card, next);
      bindPowerCard(next, config);
      if (focus) next.querySelector(focus)?.focus();
    };
    card.querySelector('[data-power-field]')?.addEventListener('change', event => {
      config.view.fieldKey = event.target.value;
      redraw('[data-power-field]');
    });
    card.querySelector('[data-power-retry]')?.addEventListener('click', () => {
      [...heatRanges.keys()].forEach(key => { if (key.startsWith(`${window.groupid}|`)) heatRanges.delete(key); });
      redraw();
    });
    const range = card.dataset.powerRange;
    if (range) {
      const [from, to] = range.split('|');
      const item = heatRanges.get(`${window.groupid}|${from}|${to}`);
      if (item && item.status === 'loading') item.waiters.push(() => { if (card.isConnected) redraw(); });
    }
  }

  // Haftanın gün aralığı: "7–13 Ara", ay değişiyorsa "26 Eki–1 Kas".
  function weekSpanText(start) {
    const first = metrics().parseKey(start);
    const end = metrics().addDays(start, 6);
    return first.getMonth() === metrics().parseKey(end).getMonth()
      ? `${first.getDate()}–${shortDate(end)}`
      : `${shortDate(start)}–${shortDate(end)}`;
  }

  // 12 haftalık katılım yüzdesi; her nokta bir haftadır. İçinde bulunulan hafta yalnız geçen günlerle hesaplanır,
  // bitmediği için kesik çizgiyle bağlanır; henüz sayılacak günü yoksa noktası çizilmez.
  function trendCard(config) {
    const today = metrics().todayKey();
    const thisWeek = metrics().weekStartKey(today);
    const source = powerSource(config, powerRangeStart(today));
    const points = [];
    for (let index = TREND_WEEKS - 1; index >= 0; index--) {
      const start = metrics().addDays(thisWeek, -7 * index);
      const end = metrics().addDays(start, 6);
      const dates = datesBetween(start, end < today ? end : today);
      const rate = source.rate(dates);
      if (rate !== null) points.push({ start, value: Math.round(rate * 100), current: index === 0 });
    }
    const width = 320;
    const height = 150;
    const left = 30;
    const right = 10;
    const top = 14;
    const bottom = 26;
    const x = index => left + (index * (width - left - right)) / (TREND_WEEKS - 1);
    const y = value => top + ((100 - value) * (height - top - bottom)) / 100;
    const spots = points.map((point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`);
    const area = `${x(0).toFixed(1)},${y(0)} ${spots.join(' ')} ${x(points.length - 1).toFixed(1)},${y(0)}`;
    const current = points.find(point => point.current);
    const closed = points.filter(point => !point.current);
    const previous = closed[closed.length - 1];
    const grid = [0, 50, 100].map(value => `
      <line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" class="ok-line-grid"></line>
      <text x="${left - 6}" y="${y(value) + 4}" text-anchor="end" class="ok-line-axis">%${value}</text>`).join('');
    // Alt eksende yalnız ay adları yazar, aylar ince dikey çizgiyle ayrılır. Hafta, perşembesinin ayına aittir
    // (günlerinin çoğu o aydadır); henüz başlamamış ay görünmez.
    const months = [];
    for (let index = 0; index < TREND_WEEKS; index++) {
      const middle = metrics().addDays(thisWeek, 3 - 7 * (TREND_WEEKS - 1 - index));
      const month = metrics().parseKey(middle < today ? middle : today).getMonth();
      const group = months[months.length - 1];
      if (group && group.month === month) group.to = index;
      else months.push({ month, from: index, to: index });
    }
    const monthLines = months.slice(1).map(({ from }) => {
      const at = ((x(from - 1) + x(from)) / 2).toFixed(1);
      return `<line x1="${at}" x2="${at}" y1="${top}" y2="${height - 4}" class="ok-line-month"></line>`;
    }).join('');
    // Tek haftalık dar aralığa kısa ad sığar.
    const labels = months.map(({ month, from, to }) => `<text x="${((x(from) + x(to)) / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle" class="ok-line-axis">${from === to ? SHORT_MONTHS[month] : metrics().MONTH_NAMES[month]}</text>`).join('');
    const dots = points.map((point, index) => `<circle cx="${x(index).toFixed(1)}" cy="${y(point.value).toFixed(1)}" r="${point.current ? 4.5 : 3}" class="ok-line-dot${point.current ? ' is-last' : ''}"><title>${point.current ? 'Bu hafta' : esc(weekSpanText(point.start))}: %${point.value}</title></circle>`).join('');
    // Bu haftanın yüzdesi noktasının yanında yazar: çizgi yukarıdan iniyorsa altında, değilse üstünde (tabana yakınken hep üstünde).
    const below = current && current.value < previous.value && current.value >= 20;
    const currentLabel = current
      ? `<text x="${width}" y="${(y(current.value) + (below ? 17 : -9)).toFixed(1)}" text-anchor="end" class="ok-line-value">%${current.value}</text>`
      : '';
    const message = powerStateMessage(source);
    let compare = `Bu hafta henüz kayıt yok, geçen hafta <strong>%${previous.value}</strong>`;
    if (current) {
      const delta = current.value - previous.value;
      const tone = delta > 0 ? ' class="is-up"' : ' class="is-down"';
      compare = `Bu hafta şimdilik <strong${delta ? tone : ''}>%${current.value}</strong>, geçen hafta <strong>%${previous.value}</strong>`;
    }
    return `
      <article class="ok-card ok-stats-card ok-power-trend${source.loading ? ' is-loading' : ''}"${source.range ? ` data-power-range="${source.range}"` : ''}>
        ${powerHeadMarkup('Haftalık güç', source)}
        <p ${revealAttrs('haftalik-ozet', source.loading, 'ok-stats-compare')}>${message || compare}</p>
        <svg ${revealAttrs('haftalik-grafik', source.loading, 'ok-line')} aria-busy="${source.loading}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Son ${TREND_WEEKS} haftanın ${esc(source.field ? source.field.label : 'katılım')} yüzdesi">
          ${grid}
          <polygon points="${area}" class="ok-line-area"></polygon>
          ${monthLines}
          <polyline points="${spots.slice(0, closed.length).join(' ')}" class="ok-line-path"></polyline>
          ${current ? `<polyline points="${spots.slice(-2).join(' ')}" class="ok-line-path is-current"></polyline>` : ''}
          ${dots}
          ${currentLabel}
          ${labels}
        </svg>
      </article>`;
  }

  function weekdayCard(config) {
    const today = metrics().todayKey();
    const source = powerSource(config, powerRangeStart(today));
    const memberCount = config.members().length;
    // Haftanın her günü eşit sayıda (12) sayılır: aralık bugün herkes işaretlediyse bugün, yoksa dün biter.
    const end = source.tally([today]).counted === memberCount ? today : metrics().addDays(today, -1);
    const from = metrics().addDays(end, -(7 * TREND_WEEKS - 1));
    const buckets = metrics().DAY_LABELS.map(() => []);
    datesBetween(from, end).forEach(date => {
      buckets[(metrics().parseKey(date).getDay() + 6) % 7].push(date);
    });
    const tallies = buckets.map(source.tally);
    const values = tallies.map(({ done, counted }) => (counted ? Math.round((done / counted) * 100) : 0));
    // Kişide yapılan gün sayısı, grupta o gün ortalama kaç üyenin yaptığı yazar (üye günlerinin toplamı yanıltır).
    // Üye sayısı ekrandaki yuvarlanmış yüzdeden bulunur: aynı yüzdede hep aynı sayı yazar.
    const averageMembers = index => Math.round((values[index] / 100) * memberCount);
    const countText = index => (config.personal ? `${tallies[index].done} <small>gün</small>` : `${averageMembers(index)} <small>üye</small>`);
    const countTitle = index => (config.personal
      ? `${tallies[index].done}/${tallies[index].counted} gün`
      : `ortalama ${averageMembers(index)}/${memberCount} üye`);
    const peak = Math.max(...values);
    const low = Math.min(...values);
    const dayName = index => WEEKDAY_NAMES[(index + 1) % 7];
    const namesAt = target => values.flatMap((value, index) => (value === target ? [dayName(index)] : []));
    const bestNames = namesAt(peak);
    const weakNames = namesAt(low);
    // Eşitlikte tek bir günü "en çok/en az" göstermek yanıltır: eşit günler birlikte vurgulanır,
    // üçten fazla günün eşit olduğu uç cümlede anılmaz.
    const listNames = names => `<strong>${names.join(' ve ')}</strong>`;
    const verb = source.isRead ? 'okunuyor' : 'yapılıyor';
    let compare;
    if (peak === low) compare = 'Tüm günlerde katılım <strong>eşit</strong>';
    else if (bestNames.length > 2) compare = `En az ${listNames(weakNames)} ${verb}`;
    else if (weakNames.length > 2) compare = `En çok ${listNames(bestNames)} ${verb}`;
    else compare = `En çok ${listNames(bestNames)}, en az ${listNames(weakNames)} ${verb}`;
    const highlightPeak = peak > 0 && peak !== low;
    return `
      <article class="ok-card ok-stats-card ok-power-weekday${source.loading ? ' is-loading' : ''}"${source.range ? ` data-power-range="${source.range}"` : ''}>
        ${powerHeadMarkup('Günlük güç', source, `Son ${TREND_WEEKS} hafta`)}
        <p ${revealAttrs('gunluk-ozet', source.loading, 'ok-stats-compare')}>${powerStateMessage(source) || compare}</p>
        <div ${revealAttrs('gunluk-grafik', source.loading, 'ct-chart ok-chart')} aria-busy="${source.loading}" role="img" aria-label="Haftanın günlerine göre katılım">
          ${values.map((value, index) => `
            <div class="ct-bar${highlightPeak && value === peak ? ' is-today' : ''}${value < 20 ? ' is-low' : ''}" title="${dayName(index)}: %${value}, ${countTitle(index)}">
              <span class="ct-bar-fill" style="height: ${value ? Math.max(4, value).toFixed(1) : 0}%;"><span class="ok-bar-value">%${value}</span><span class="ct-bar-count">${countText(index)}</span></span>
              <span class="ct-bar-label">${metrics().DAY_LABELS[index]}</span>
            </div>`).join('')}
        </div>
      </article>`;
  }

  // Son 30 gün: başlıkta grubun toplam okuması, çubuklar o gün okuyan üye sayısı kadar yükselir. En yüksek
  // çubuk grafiği doldurur (Ben'deki gibi); tüm üyelere oranlansaydı az okunan grupta üstte boşluk kalırdı.
  function groupSparkMarkup(list) {
    const days = 30;
    const today = metrics().todayKey();
    const dates = datesBetween(metrics().addDays(today, -(days - 1)), today);
    const maps = list.map(user => statusMapOf(user._id));
    const total = list.reduce((sum, user) => sum + recordsOf(user._id).reduce((acc, record) => (
      record && String(record.date) >= dates[0] && String(record.date) <= today ? acc + (amountOf(record) || 0) : acc
    ), 0), 0);
    const width = 300;
    const height = 84;
    const gap = 2;
    const barWidth = (width - gap * (days - 1)) / days;
    const labelBars = [];
    const readerCounts = dates.map(date => maps.filter(map => map[date] === 'okudum').length);
    const maxReaders = Math.max(1, ...readerCounts);
    const bars = dates.map((date, index) => {
      const readers = readerCounts[index];
      const x = (index * (barWidth + gap)).toFixed(2);
      const title = `${esc(dayLabel(date))}: ${readers}/${list.length} üye`;
      if (!readers) return `<rect class="ok-spark-bar is-empty" x="${x}" y="${height - 2}" width="${barWidth.toFixed(2)}" height="2" rx="1"><title>${title}</title></rect>`;
      const barHeight = Math.max(4, (readers / maxReaders) * (height - 6));
      labelBars.push({ value: readers, x: (index * (barWidth + gap) + barWidth / 2) / width * 100, top: barHeight / height * 100 });
      return `<rect class="ok-spark-bar is-read" x="${x}" y="${(height - barHeight).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${barHeight.toFixed(2)}" rx="2"><title>${title}</title></rect>`;
    }).join('');
    const tasks = dailyTasks();
    const button = (action, icon, label) => `
      <button type="button" class="ok-daily${tasks[action] ? ' is-done' : ''}" data-group-action="${action}" data-icon="${icon}">
        <i class="${tasks[action] ? DONE_ICON : icon}" aria-hidden="true"></i><span>${label}</span>
      </button>`;
    return `
      <figure class="ok-spark">
        <figcaption class="ok-spark-head">
          <span>Son 30 gün</span>
          <strong>${total > 0 ? `${formatNumber(total)} ${esc(amountUnit())}` : ''}</strong>
        </figcaption>
        <div class="rk-spark-plot">
          <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Son 30 günde her gün okuma alışkanlığını yapan üye sayısı">${bars}</svg>
          ${window.RoTaKipSparkLabels.markup(labelBars, 'üye')}
        </div>
        <div class="ok-spark-axis" aria-hidden="true"><span>${esc(dayLabel(dates[0]))}</span><span>Bugün</span></div>
      </figure>
      <div class="ok-daily-row">
        ${button('video', 'fa-solid fa-circle-play', 'Günün videosu')}
        ${button('article', 'fa-solid fa-feather', 'Günün makalesi')}
      </div>`;
  }

  // Bugün açılan içeriğin düğmesi yeşil tik alır (daily-gift.js; Ben'deki düğmelerle aynı).
  const DONE_ICON = 'fa-solid fa-check';

  function dailyTasks() {
    return window.RoTaKipDailyTasks?.get() || {};
  }

  window.addEventListener('rotakip:daily-tasks-changed', () => {
    const tasks = dailyTasks();
    document.querySelectorAll('[data-group-action]').forEach(button => {
      const done = tasks[button.dataset.groupAction] === true;
      button.classList.toggle('is-done', done);
      button.querySelector('i').className = done ? DONE_ICON : button.dataset.icon;
    });
  });

  // Günün videosu: Videolar akışındaki ilk video (videos-tab.js publishDailyVideo); akış henüz açılmadıysa Videolar.
  function openDailyVideo() {
    window.RoTaKipDailyTasks?.set('video', true);
    const target = window.currentVideoData && window.currentVideoData.url;
    let path = '/videolar';
    try {
      if (target) {
        const url = new URL(target, window.location.origin);
        if (url.origin === window.location.origin) path = `${url.pathname}${url.search}`;
      }
    } catch (_error) { /* geçersiz adres: Videolar ana sayfası */ }
    window.navigateRoTaKip?.(path);
  }

  // Günün makalesi: gün boyunca herkeste aynıdır (sunucu seçer, articles.js DAILY_ARTICLE_KEY); ana ekran kısayolu da onu açar.
  function openDailyArticle() {
    window.RoTaKipDailyTasks?.set('article', true);
    const path = '/kitaplik?makale=gunun-makalesi';
    if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(path);
    else window.location.assign(path);
  }

  const GROUP_ACTIONS = { video: openDailyVideo, article: openDailyArticle };

  function renderGroup(panel) {
    const list = users();
    if (!list.length) {
      panel.innerHTML = '<p class="ok-empty">Henüz üye yok.</p>';
      return;
    }
    const week = weekGridCard(groupWeekConfig);
    const habit = habitCalendarCard(groupHabitConfig);
    const weekdays = weekdayCard(groupWeekdayConfig);
    const trend = trendCard(groupTrendConfig);
    const heatmap = heatmapCard(groupHeatConfig);
    const records = recordPanes(week, groupWeekConfig, habit, groupHabitConfig);
    const powers = powerPanes(weekdays, groupWeekdayConfig, trend, groupTrendConfig, heatmap, groupHeatConfig);
    const charts = mobileQuery.matches
      ? [chartSwitchMarkup('kayit', switchChoices.grup, records), chartSwitchMarkup('guc', switchChoices.grup, powers)]
      : [week, habit, weekdays, trend, heatmap];
    const markup = `
      <article class="ok-card ok-stats-card ok-stats-wide">
        <div class="ok-card-head">
          <h3 class="ok-card-title">Grup istatistikleri</h3>
          <span class="ok-card-aside">${list.length} üye</span>
        </div>
        ${groupTiles(list)}
        ${groupSparkMarkup(list)}
      </article>
      ${charts.join('')}
      ${badgesCard(groupBadgeConfig)}`;
    window.drawWithReveal(panel, () => { panel.innerHTML = markup; });
    panel.querySelectorAll('[data-group-action]').forEach(button => {
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        try {
          await GROUP_ACTIONS[button.dataset.groupAction]?.();
        } finally {
          button.disabled = false;
        }
      });
    });
    bindWeekGrid(panel.querySelector('.ok-tracker-grid'), groupWeekConfig);
    bindHabitCalendar(panel.querySelector('.ok-habit-calendar'), groupHabitConfig);
    bindPowerCard(panel.querySelector('.ok-power-weekday'), groupWeekdayConfig);
    bindPowerCard(panel.querySelector('.ok-power-trend'), groupTrendConfig);
    bindHeatmap(panel.querySelector('.ok-heatmap'), groupHeatConfig);
    bindChartSwitch(panel, 'kayit', switchChoices.grup, records);
    bindChartSwitch(panel, 'guc', switchChoices.grup, powers);
  }

  // ---- Çizim döngüsü -------------------------------------------------------

  function renderGroupView() {
    const root = document.getElementById('okumalarStats');
    const panel = document.getElementById('okumalarStatsGroup');
    if (!root || !panel) return;
    root.hidden = false;
    renderGroup(panel);
  }

  // Telefonda Bugün tek sütundur; web'de ikinci grafik grubu günlük kayıt kartının altındaki alana çizilir.
  const mobileQuery = window.matchMedia('(max-width: 768px)');
  const ownContext = {
    get habit() { return habitViews.own; },
    get week() { return weekViews.own; },
    get heat() { return heatViews.own; },
    get trend() { return powerViews.ownTrend; },
    get weekday() { return powerViews.ownWeekday; },
    choices: switchChoices.ben,
    get split() { return mobileQuery.matches ? null : document.getElementById('okumalarStatsPersonalMain'); },
    rerender: () => render()
  };
  mobileQuery.addEventListener('change', () => scheduleRender());
  // Çizelgenin gün sayısı (7 / telefonda 5) ekran genişliğine bağlıdır.
  narrowQuery.addEventListener('change', () => scheduleRender());

  // Grup › Alışkanlık takvimi: üye de seçilir.
  const groupHabitConfig = {
    get view() { return habitViews.group; },
    pickUser: true
  };

  // Grup › Yıllık güç ve Rozetler: kişi değil, tüm üyelerin birlikte gücü.
  const groupHeatConfig = {
    get view() { return heatViews.group; },
    group: true,
    wide: true
  };

  const groupBadgeConfig = { group: true };

  // Grup › Haftalık güç ve Günlük güç: tüm üyeler, alışkanlık seçilir.
  const groupTrendConfig = {
    get view() { return powerViews.groupTrend; },
    members: () => users(),
    draw: trendCard
  };
  const groupWeekdayConfig = {
    get view() { return powerViews.groupWeekday; },
    members: () => users(),
    draw: weekdayCard
  };

  // Grup › Alışkanlık çizelgesi: satırlar üyeler, alışkanlık seçilir.
  const groupWeekConfig = {
    get view() { return weekViews.group; },
    group: true
  };

  // Bugün: yalnız giriş yapan üyenin kendi grafikleri.
  function renderOwnView() {
    const root = document.getElementById('okumalarMyStats');
    const panel = document.getElementById('okumalarStatsPersonal');
    if (!root || !panel) return;
    const me = currentUser();
    const user = me ? users().find(item => String(item._id) === String(me.userId)) : null;
    root.hidden = !user;
    document.getElementById('okumalarStatsPersonalMain')?.replaceChildren();
    if (!user) {
      panel.replaceChildren();
      return;
    }
    renderPersonal(panel, user, ownContext);
  }

  function render() {
    if (!store()) return;
    // Misafir grup istatistiklerini görmez; giriş yapınca çizilir.
    const groupVisible = sectionVisible('okumalarBolumGrup') && Boolean(currentUser());
    const ownVisible = sectionVisible('okumalarBolumBen');
    if (!groupVisible && !ownVisible) {
      state.dirty = true;
      return;
    }
    state.dirty = false;
    if (groupVisible) renderGroupView();
    if (ownVisible) renderOwnView();
  }

  function scheduleRender() {
    if (state.frame !== null) return Promise.resolve();
    return new Promise(resolve => {
      state.frame = window.requestAnimationFrame(() => {
        state.frame = null;
        try {
          render();
        } catch (error) {
          console.error('İstatistikler çizilemedi:', error);
        }
        // Bölüm iskeletle bekliyorsa çizim bitince açılır (okumalar-tab.js).
        window.dispatchEvent(new CustomEvent('rotakip:okumalar-part-ready', { detail: { part: 'render' } }));
        resolve();
      });
    });
  }

  // Sıralamadaki üye panelinden bir üyenin kişi grafikleri: kendisiyse Bugün'deki grafiklere iner,
  // başkasıysa aynı grafikler bir alt panelde açılır.
  window.openOkumalarStatsFor = function openOkumalarStatsFor(userId) {
    const me = currentUser();
    if (me && String(me.userId) === String(userId)) {
      window.RoTaKipOkumalarSections?.open('ben');
      window.requestAnimationFrame(() => {
        document.getElementById('okumalarMyStats')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    const user = users().find(item => String(item._id) === String(userId));
    if (!user || !window.RoTaKipBottomSheet) return;
    const content = document.createElement('div');
    content.className = 'ok-stats-panel is-single';
    let sheet = null;
    const ctx = {
      habit: newHabitView(),
      week: newWeekView(),
      heat: newHeatView(),
      trend: newPowerView(),
      weekday: newPowerView(),
      choices: {},
      rerender: () => renderPersonal(content, user, ctx),
      beforeEdit: () => { if (sheet) sheet.close(); }
    };
    renderPersonal(content, user, ctx);
    sheet = window.RoTaKipBottomSheet.open({
      title: user.name,
      subtitle: 'İstatistikler',
      className: 'ok-sheet ok-stats-sheet',
      content
    });
  };

  window.renderOkumalarStats = function renderOkumalarStats() {
    return scheduleRender();
  };
  window.loadReadingStats = scheduleRender;
  window.loadMonthlyCalendar = scheduleRender;
  window.renderLongestSeries = scheduleRender;
  window.updateMonthlyCalendar = scheduleRender;
  window.updateMonthlyCalendarUsers = scheduleRender;
  window.refreshMonthlyCalendarForUser = scheduleRender;
  window.destroyReadingStatsChart = function destroyReadingStatsChart() {
    if (state.frame !== null) window.cancelAnimationFrame(state.frame);
    state.frame = null;
    state.dirty = true;
  };
  window.addEventListener('rotakip:amount-type-changed', scheduleRender);
  window.addEventListener('rotakip:cetele-changed', scheduleRender);
  window.addEventListener('rotakip:auth-changed', () => {
    resetHabitViews();
    scheduleRender();
  });
})();

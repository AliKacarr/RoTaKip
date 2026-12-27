/*
 * Okumalar › Grup bölümünün başındaki Sıralama (okuma alanına göre).
 * "Bugün" (bugün kim ne kadar okudu, okumayanlar altta), "Bu ay" (her ay sıfırlanır: okunan gün, eşitlikte miktar),
 * "Geçmiş aylar" (ay seçilir, aynı ölçüt), ve "Toplam" anahtarları. İlk üçte madalya, giriş yapan üyenin satırı vurgulanır.
 * Bu ay / Geçmiş aylar / Toplam'da alışkanlık seçicisi sıralamayı seçilen alışkanlığın dönem toplamına göre yapar
 * (okuma ve sayı alışkanlıkları miktar toplamına, yazı alışkanlıkları yapılan gün sayısına göre; eşitlikte gün sayısı).
 * Satıra dokununca üyenin özeti alttan açılır; yönetici oradan üyenin gününü doldurabilir.
 * Eski giriş noktası window.loadUserCards korunur.
 */
(function initializeOkumalarRanking() {
  const metrics = () => window.RoTaKipReadingMetrics;
  const MODES = [
    ['today', 'Bugün'],
    ['month', 'Bu ay'],
    ['past', 'Geçmiş aylar'],
    ['total', 'Toplam']
  ];
  const MEDALS = { 1: 'birincilik.webp', 2: 'ikincilik.webp', 3: 'üçüncülük.webp' };
  let frame = null;
  let dirty = true;
  // Son çizimin misafir durumu (hiç çizilmediyse null).
  let renderedGuest = null;
  let bound = false;
  // Kullanıcı ölçüt/ay değiştirdiğinde bir sonraki çizim animasyonla gelir (veri tazelemelerinde animasyon yok).
  let animateNext = false;

  function esc(value) {
    return typeof window.escapeHtml === 'function'
      ? window.escapeHtml(String(value ?? ''))
      : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  }

  function avatarSrc(user) {
    return typeof window.safeImageSrc === 'function'
      ? window.safeImageSrc(user && user.profileImage, '/images/default.png')
      : '/images/default.png';
  }

  function amountUnit() {
    return typeof window.getCurrentAmountType === 'function' ? window.getCurrentAmountType() : 'sayfa';
  }

  function currentUser() {
    return typeof LocalStorageManager !== 'undefined' ? LocalStorageManager.getCurrentUserInfo() : null;
  }

  // Giriş yapmamış ziyaretçi yalnız "Bu ayın sıralaması" kartını görür (en çok okuyandan başlayarak).
  function isGuest() {
    return !currentUser();
  }

  const GUEST_LIMIT = 10;

  function guestAmount(value) {
    const amount = Math.round(Number(value) || 0);
    return amountUnit() === 'dakika' ? `${amount} dk` : `${amount} ${amountUnit()}`;
  }

  // Günlük ortalama: dakikada "2 saat 13 dk." biçimi, sayfada "12 sayfa".
  function guestAverage(value) {
    const amount = Math.round(Number(value) || 0);
    if (amountUnit() !== 'dakika') return `${amount} ${amountUnit()}`;
    if (amount < 60) return `${amount} dk.`;
    const hours = Math.floor(amount / 60);
    const rest = amount % 60;
    return rest ? `${hours} saat ${rest} dk.` : `${hours} saat`;
  }

  // Madalya ve lig simgesi: fotoğraflar gibi inince yumuşakça açılır.
  function iconMarkup(file, alt, size) {
    const src = `/images/${file}`;
    return `<img class="ok-fade-icon ${window.photoFadeClass(src)}" src="${esc(src)}" alt="${alt}" width="${size}" height="${size}">`;
  }

  function guestRowMarkup(row, index) {
    // Bu ay hiç okumayan üyeler madalya almaz ve eşit sıra paylaşmaz; numaralandırma kesintisiz sürer.
    const idle = !(row.month.amount > 0);
    const position = !idle && MEDALS[row.position]
      ? iconMarkup(MEDALS[row.position], `${row.position}.`, 26)
      : idle ? index + 1 : row.position;
    const league = row.league;
    const small = league ? esc(league.name) : '';
    const avatar = avatarSrc(row.user);
    const average = row.month.amount / Math.max(1, new Date().getDate());
    return `
      <li class="ok-rank-row ok-ranking-row">
        <span class="ok-rank-pos">${position}</span>
        <span class="ok-rank-ring"><img class="ok-rank-avatar ${window.photoFadeClass(avatar)}" src="${esc(avatar)}" alt="" width="36" height="36" loading="lazy" decoding="async" onerror="this.src='/images/default.png'"></span>
        <span class="ok-rank-name"><span class="ok-rank-label">${esc(row.user.name)}</span>
          <small>${small}</small>
        </span>
        <span class="ok-rank-score"><strong class="ok-rank-value">${esc(guestAmount(row.month.amount))}</strong><span class="ok-rank-sub">${index === 0 ? 'Günlük ' : ''}${esc(guestAverage(average))}</span></span>
      </li>`;
  }

  function guestListMarkup(rows) {
    // Bu ay okumayan üyeler de (0 ile) listelenir; okuyanlar önde.
    return rows.slice(0, GUEST_LIMIT).map(guestRowMarkup).join('');
  }

  // Misafir: sıralamanın üstünde bu ayın özeti (okuyan sayısı, toplam, günlük ortalama) ve katıl/giriş düğmeleri.
  function renderGuestCta(guest, rows) {
    const card = document.getElementById('okumalarGuestCta');
    if (!card) return;
    card.hidden = !guest;
    if (!guest) return;
    const readers = rows.filter(row => row.month.amount > 0);
    const total = readers.reduce((sum, row) => sum + (Number(row.month.amount) || 0), 0);
    document.getElementById('okumalarGuestReaders').textContent = String(readers.length);
    document.getElementById('okumalarGuestTotal').textContent = String(Math.round(total));
    document.getElementById('okumalarGuestAverage').textContent = guestAverage(total / Math.max(1, new Date().getDate()));
    // Düğme bir kez kurulur: katılma isteği gönderir, bekleyen istek varsa "Onay bekliyor" gösterir.
    window.RoTaKipGroupMembership?.setupJoinButton(document.getElementById('okumalarGuestJoin'), () => ({
      ...(window.currentGroupData || {}),
      groupId: window.currentGroupData?.groupId || window.groupid
    }));
  }

  // Misafir kartının altındaki "Yöneticiler" kartı. Grubu ilk açan (en eski) yönetici "Sahip" sayılır.
  function renderGuestAdmins(root, guest) {
    let card = document.getElementById('okumalarGuestAdmins');
    const admins = guest
      ? window.globalDataStore.getUsers().filter(user => user.authority === 'admin')
        .sort((a, b) => String(a._id).localeCompare(String(b._id)))
      : [];
    if (!admins.length) {
      card?.remove();
      return;
    }
    if (!card) {
      card = document.createElement('article');
      card.className = 'ok-card ok-guest-admins';
      card.id = 'okumalarGuestAdmins';
      root.appendChild(card);
    }
    window.setHtmlKeepingImages(card, `
      <h3 class="ok-guest-admins-title">Yöneticiler <span>· ${admins.length}</span></h3>
      <ul class="ok-guest-admin-list">${admins.map((user, index) => {
        const avatar = avatarSrc(user);
        return `<li class="ok-guest-admin">
          <span class="ok-guest-admin-ring"><img class="${window.photoFadeClass(avatar)}" src="${esc(avatar)}" alt="" width="36" height="36" loading="lazy" decoding="async" onerror="this.src='/images/default.png'"></span>
          <span class="ok-guest-admin-text"><strong>${esc(user.name)}</strong>${index === 0 ? '<em class="is-owner">Sahip</em>' : '<em>Yönetici</em>'}</span>
        </li>`;
      }).join('')}</ul>`);
  }

  const DEFAULT_MODE = 'today'; // Sıralama her grup açılışında "Bugün" ile başlar; seçim saklanmaz.

  let mode = null;
  let modeGroup = null;
  let pastMonth = null; // "YYYY-MM"; Geçmiş aylar görünümünde seçili ay
  // Bu ay / Geçmiş aylar / Toplam: sıralama seçilen alışkanlığın dönem toplamına göre (null: okuma alışkanlığı).
  let metric = null;

  function usesMetric() {
    return mode === 'month' || mode === 'past' || mode === 'total';
  }

  function ceteleFields() {
    const cetele = window.RoTaKipCetele;
    return cetele && typeof cetele.activeFields === 'function' ? cetele.activeFields() : [];
  }

  // Seçili alışkanlık; geçersizse (arşivlendi vb.) okuma alışkanlığı.
  function selectedField() {
    const fields = ceteleFields();
    return fields.find(field => field.key === metric) || fields[0] || null;
  }

  function isReadSelected() {
    const field = selectedField();
    const read = window.RoTaKipCetele?.readField?.();
    return !field || !read || field.key === read.key;
  }

  // Sayı alışkanlıkları ve okuma miktara (dakika/sayfa), yazı alışkanlıkları yapılan gün sayısına göre sıralanır.
  function ranksByAmount() {
    return isReadSelected() || selectedField().type === 'sayi';
  }

  function selectedUnit() {
    return isReadSelected() ? amountUnit() : (selectedField().unit || '');
  }

  // Alışkanlığın seçili dönemdeki { days, amount } toplamı. Çetele deposu son 63 günü tutar; daha eski
  // günler için ay başına loadOlder, toplamda /api/cetele/:groupId/summary özeti kullanılır.
  const olderRequests = new Map(); // `${groupId}|${from}` -> 'loading' | 'done'
  let totalSummary = null; // { groupId, before, status, stats: Map(`${userId}|${key}` -> { done, amount }) }

  function totalSummaryState() {
    const groupId = window.groupid;
    const before = metrics().addDays(metrics().todayKey(), -62);
    if (totalSummary && totalSummary.groupId === groupId && totalSummary.before === before) return totalSummary;
    const current = { groupId, before, status: 'loading', stats: new Map() };
    totalSummary = current;
    fetch(`/api/cetele/${encodeURIComponent(groupId)}/summary?before=${before}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin'
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Alışkanlık özeti alınamadı');
      (data.stats || []).forEach(item => current.stats.set(`${String(item.userId)}|${item.key}`, item));
      current.status = 'ready';
    }).catch(error => {
      console.warn('Alışkanlık özeti yüklenemedi:', error);
      current.status = 'error';
    }).finally(() => scheduleRender());
    return current;
  }

  function ensureOlderEntries(monthKey) {
    const cetele = window.RoTaKipCetele;
    const from = `${monthKey}-01`;
    const key = `${window.groupid}|${from}`;
    if (!cetele?.loadedFrom || from >= cetele.loadedFrom || olderRequests.has(key)) return;
    olderRequests.set(key, 'loading');
    cetele.loadOlder(from)
      .catch(error => console.warn('Eski alışkanlık kayıtları yüklenemedi:', error))
      .finally(() => {
        olderRequests.set(key, 'done');
        scheduleRender();
      });
  }

  // Seçili dönemin eski kayıtları henüz gelmedi: eldeki kısmi toplamla sıralama yapılmaz.
  function scoresPending() {
    if (!usesMetric() || isReadSelected() || !window.RoTaKipCetele?.loaded) return false;
    if (mode === 'total') return totalSummaryState().status === 'loading';
    const month = mode === 'past' ? pastMonth : metrics().monthKey();
    return olderRequests.get(`${window.groupid}|${month}-01`) === 'loading';
  }

  function habitScore(userId, field) {
    const cetele = window.RoTaKipCetele;
    const score = { days: 0, amount: 0 };
    if (!cetele || !cetele.loaded) return score;
    const month = mode === 'month' ? metrics().monthKey() : mode === 'past' ? pastMonth : null;
    if (mode !== 'total' && !month) return score;
    const summary = mode === 'total' ? totalSummaryState() : null;
    if (month) ensureOlderEntries(month);
    cetele.entriesForUser(userId).forEach(entry => {
      if (month && entry.date.slice(0, 7) !== month) return;
      if (summary && entry.date < summary.before) return;
      const habit = cetele.habitOf(entry.values?.[field.key]);
      if (!habit || !habit.done) return;
      score.days += 1;
      score.amount += habit.amount || 0;
    });
    const base = summary && summary.stats.get(`${String(userId)}|${field.key}`);
    if (base) {
      score.days += Number(base.done) || 0;
      score.amount += Number(base.amount) || 0;
    }
    return score;
  }

  // Seçili moddaki gün ve miktar.
  function scoreOf(row) {
    if (row.habit) return row.habit;
    if (mode === 'month') return row.month;
    if (mode === 'past') return row.past;
    return { days: row.total, amount: row.amount };
  }

  function sectionVisible() {
    const section = document.getElementById('okumalarBolumGrup');
    return Boolean(section && !section.hidden);
  }

  function shortDate(key) {
    if (!key) return '–';
    const date = metrics().parseKey(key);
    return `${date.getDate()} ${metrics().MONTH_NAMES[date.getMonth()].slice(0, 3)}`;
  }

  function longDate(key) {
    if (!key) return '–';
    const date = metrics().parseKey(key);
    return `${date.getDate()} ${metrics().MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
  }

  function relativeDay(key) {
    if (!key) return '';
    const today = metrics().todayKey();
    if (key === today) return 'bugün';
    if (key === metrics().addDays(today, -1)) return 'dün';
    const diff = Math.round((metrics().parseKey(today) - metrics().parseKey(key)) / 86400000);
    return `${diff} gün önce`;
  }

  function isAdmin() {
    const user = currentUser();
    return Boolean(user && user.userAuthority === 'admin');
  }

  // Bugünün durumu: okudum (miktar) / çetelenin diğer alanları doldu / okumadım / boş.
  function todayState(user, records) {
    const today = metrics().todayKey();
    const record = records.find(item => item.date === today);
    const read = Boolean(record && record.status === 'okudum');
    const missed = Boolean(record && record.status === 'okumadım');
    const cetele = window.RoTaKipCetele;
    const filled = Boolean(cetele && cetele.loaded && cetele.getEntry(user._id, today));
    const amount = read && record.amount != null && Number.isFinite(Number(record.amount)) ? Number(record.amount) : null;
    return { read, missed, filled, amount, rank: read ? 0 : filled ? 1 : missed ? 2 : 3 };
  }

  // Okuma dışı bir alışkanlık seçiliyken Bugün: yaptı (miktar) / yapmadı / boş. todayState ile aynı biçim.
  function habitTodayState(user, field) {
    const cetele = window.RoTaKipCetele;
    const habit = cetele && cetele.loaded ? cetele.habitOf(cetele.getEntry(user._id, metrics().todayKey())?.values?.[field.key]) : null;
    const read = Boolean(habit && habit.done);
    const missed = Boolean(habit && !habit.done);
    return { read, missed, filled: false, amount: read ? habit.amount : null, rank: read ? 0 : missed ? 2 : 3 };
  }

  function summarize(user) {
    const records = window.globalDataStore ? window.globalDataStore.getStatsForUser(String(user._id)) : [];
    const total = metrics().totalReadDays(records);
    const missed = records.filter(record => record.status === 'okumadım').length;
    const month = metrics().monthSummary(records);
    const best = metrics().longestStreak(records);
    const lastRead = records.reduce((latest, record) => (record.status === 'okudum' && record.date > latest ? record.date : latest), '');
    const field = usesMetric() && !isReadSelected() ? selectedField() : null;
    return {
      user,
      records,
      habit: field ? habitScore(String(user._id), field) : null,
      today: mode === 'today' && !isReadSelected() ? habitTodayState(user, selectedField()) : todayState(user, records),
      past: pastMonth ? metrics().monthSummary(records, `${pastMonth}-01`) : { days: 0, amount: 0 },
      total,
      missed,
      rate: total + missed > 0 ? Math.round((total / (total + missed)) * 100) : 0,
      month,
      amount: metrics().totalAmount(records),
      streak: metrics().currentStreak(records),
      best,
      lastRead,
      league: metrics().leagueFor(total)
    };
  }

  const collator = new Intl.Collator('tr-TR', { sensitivity: 'base' });

  function compare(a, b) {
    if (mode === 'guest') {
      return b.month.amount - a.month.amount || b.month.days - a.month.days || b.total - a.total;
    }
    if (mode === 'today') {
      return a.today.rank - b.today.rank || (b.today.amount || 0) - (a.today.amount || 0);
    }
    const x = scoreOf(a);
    const y = scoreOf(b);
    const tail = mode === 'total' || !isReadSelected() ? 0 : b.total - a.total;
    return ranksByAmount()
      ? y.amount - x.amount || y.days - x.days || tail
      : y.days - x.days || y.amount - x.amount || tail;
  }

  // Eşit skorlar aynı sırayı paylaşır (1, 2, 2, 4).
  function rank(rows) {
    const sorted = rows.slice().sort((a, b) => compare(a, b) || collator.compare(a.user.name || '', b.user.name || ''));
    let position = 0;
    return sorted.map((row, index) => {
      if (index === 0 || compare(sorted[index - 1], row) !== 0) position = index + 1;
      // Bugün: okumayanlar eşit sayılmaz, numaralandırma kesintisiz devam eder.
      if (mode === 'today' && !row.today.read) return { ...row, position: index + 1 };
      return { ...row, position };
    });
  }

  function valueMarkup(row) {
    const unit = amountUnit();
    if (mode === 'today') {
      const state = row.today;
      if (!isReadSelected()) {
        const habitUnit = selectedUnit();
        const unitMarkup = habitUnit ? `<small> ${esc(habitUnit)}</small>` : '';
        const habitText = state.read
          ? (state.amount !== null ? `${formatNumber(state.amount)}${unitMarkup}` : 'Yaptı')
          : state.missed ? 'Yapmadı' : selectedField().type === 'sayi' ? `0${unitMarkup}` : '–';
        return `<strong class="ok-rank-value">${habitText}</strong>`;
      }
      const text = state.read
        ? (state.amount !== null ? `${formatNumber(state.amount)}<small> ${esc(unit)}</small>` : 'Okudu')
        : state.filled ? 'Doldurdu' : state.missed ? 'Okumadı' : `0<small> ${esc(unit)}</small>`;
      return `<strong class="ok-rank-value">${text}</strong>`;
    }
    const score = scoreOf(row);
    if (ranksByAmount()) {
      const habitUnit = selectedUnit();
      return `<strong class="ok-rank-value">${formatNumber(score.amount)}${habitUnit ? `<small> ${esc(habitUnit)}</small>` : ''}</strong>${score.days > 0 ? `<span class="ok-rank-sub">${score.days} gün</span>` : ''}`;
    }
    return `<strong class="ok-rank-value">${score.days}<small> gün</small></strong>`;
  }

  function rowMarkup(row, isMe) {
    const league = row.league;
    const idle = mode === 'today' && !row.today.read;
    const position = !idle && MEDALS[row.position]
      ? iconMarkup(MEDALS[row.position], `${row.position}.`, 26)
      : row.position;
    const small = league ? `${iconMarkup(league.img, '', 14)} ${esc(league.name)}` : '';
    const avatar = avatarSrc(row.user);
    const stateClass = idle ? ` is-idle${row.today.missed ? ' is-missed' : ''}` : '';
    return `
      <li class="ok-rank-row ok-ranking-row${isMe ? ' is-me' : ''}${stateClass}">
        <button type="button" class="ok-ranking-hit" data-user-id="${esc(row.user._id)}" aria-label="${esc(row.user.name)} özetini aç"></button>
        <span class="ok-rank-pos">${position}</span>
        <span class="ok-rank-ring"><img class="ok-rank-avatar ${window.photoFadeClass(avatar)}" src="${esc(avatar)}" alt="" width="36" height="36" loading="lazy" decoding="async" onerror="this.src='/images/default.png'"></span>
        <span class="ok-rank-name"><span class="ok-rank-label">${esc(row.user.name)}${isMe ? ' <em>(siz)</em>' : ''}</span>
          <small>${small}</small>
        </span>
        <span class="ok-rank-score">${valueMarkup(row)}</span>
      </li>`;
  }

  // Üyenin günlük okuma hedefi (salt okunur); hedef yoksa satır çıkmaz. Bugün tutulduysa belirtilir.
  function goalFactMarkup(user, unit) {
    const userId = user._id;
    const goal = Number(user.readingGoal);
    if (!Number.isInteger(goal) || goal < 1) return '';
    const today = window.RoTaKipCetele?.readingOf?.(userId, metrics().todayKey());
    const done = today?.status === 'okudum' && Number(today.amount) >= goal;
    const short = unit === 'dakika' ? 'dk' : unit;
    return `<div class="is-wide"><dt>Günlük hedef</dt><dd>${formatNumber(goal)}<small> ${esc(short)}${done ? ' · bugün tamamlandı' : ''}</small></dd></div>`;
  }

  function openMemberSheet(row) {
    if (!window.RoTaKipBottomSheet) return;
    const unit = amountUnit();
    const progress = metrics().leagueProgress(row.total);
    const content = document.createElement('div');
    content.className = 'ok-member-sheet';
    content.innerHTML = `
      ${progress ? `
        <div class="ok-league-row ok-member-league">
          <img src="/images/${esc(progress.current.img)}" alt="" width="44" height="44">
          <span class="ok-league-row-text">
            <span class="ok-league-row-name">${esc(progress.current.name)} ligi</span>
            <span class="ok-bar ok-bar-thin" aria-hidden="true"><span class="ok-bar-fill" style="width: ${progress.percent.toFixed(1)}%; background: ${esc(progress.current.bg)};"></span></span>
            <small>${progress.next ? `${esc(progress.next.name)} ligine <strong>${progress.remaining}</strong> gün kaldı` : 'En üst lig'}</small>
            ${progress.next ? `<span class="ok-league-row-count" aria-label="${row.total} / ${progress.next.min} gün">${row.total}/${progress.next.min}</span>` : ''}
          </span>
        </div>` : ''}
      <dl class="ok-member-facts">
        <div><dt>Okunan gün</dt><dd>${row.total}<small> / ${row.total + row.missed}</small></dd></div>
        <div><dt>Okuma oranı</dt><dd>%${row.rate}</dd></div>
        <div><dt>Bu ay</dt><dd>${row.month.days}<small> gün${row.month.amount > 0 ? ` · ${formatNumber(row.month.amount)} ${esc(unit)}` : ''}</small></dd></div>
        <div><dt>Toplam ${esc(unit)}</dt><dd>${formatNumber(row.amount)}</dd></div>
        <div><dt>Seri</dt><dd>${row.streak}<small> gün</small></dd></div>
        <div><dt>En uzun seri</dt><dd>${row.best.streak}<small> gün${row.best.streak ? ` · ${esc(shortDate(row.best.startDate))} – ${esc(shortDate(row.best.endDate))}` : ''}</small></dd></div>
        ${goalFactMarkup(row.user, unit)}
        <div class="is-wide"><dt>Son okuma</dt><dd>${row.lastRead ? `${esc(longDate(row.lastRead))} <small>(${esc(relativeDay(row.lastRead))})</small>` : '–'}</dd></div>
      </dl>
      <div class="ok-member-actions">
        <button type="button" class="ok-btn ok-btn-soft" data-action="stats"><i class="fa-solid fa-chart-simple" aria-hidden="true"></i> İstatistikler</button>
        ${isAdmin() && window.openOkumalarMemberEntry ? '<button type="button" class="ok-btn ok-btn-soft" data-action="entry"><i class="fa-solid fa-pen" aria-hidden="true"></i> Günlük kayıt</button>' : ''}
        <button type="button" class="ok-btn ok-btn-ghost" data-action="share"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i> Paylaş</button>
      </div>`;
    const sheet = window.RoTaKipBottomSheet.open({
      title: row.user.name,
      subtitle: `${row.position}. sıra · ${MODES.find(([key]) => key === mode)[1]}${usesMetric() && selectedField() ? ` · ${selectedField().label}` : ''}`,
      className: 'ok-sheet',
      content
    });
    content.querySelector('[data-action="stats"]').addEventListener('click', () => {
      sheet.close();
      window.openOkumalarStatsFor?.(row.user._id);
    });
    content.querySelector('[data-action="entry"]')?.addEventListener('click', () => {
      sheet.close();
      window.openOkumalarMemberEntry(row.user._id);
    });
    content.querySelector('[data-action="share"]').addEventListener('click', () => shareSummary(row));
  }

  function shareSummary(row) {
    const unit = amountUnit();
    const lines = [`*${row.user.name} · okuma özeti*`, ''];
    if (row.amount > 0) lines.push(`*Toplam:* ${formatNumber(row.amount)} ${unit}`);
    if (row.month.amount > 0) lines.push(`*${metrics().MONTH_NAMES[new Date().getMonth()]} ayı:* ${formatNumber(row.month.amount)} ${unit}`);
    lines.push(
      `*Okunan gün:* ${row.total}`,
      `*Okunmayan gün:* ${row.missed}`,
      `*Başarı oranı:* %${row.rate}`,
      '',
      `*Mevcut seri:* ${row.streak} gün`,
      `*En uzun seri:* ${row.best.streak} gün${row.best.streak ? ` (${shortDate(row.best.startDate)} – ${shortDate(row.best.endDate)})` : ''}`,
      `*Son okuma:* ${row.lastRead ? `${longDate(row.lastRead)} (${relativeDay(row.lastRead)})` : '–'}`
    );
    const text = lines.join('\n');
    if (navigator.share) {
      navigator.share({ title: 'Okuma özeti', text }).catch(() => {});
      return;
    }
    navigator.clipboard?.writeText(text)
      .then(() => window.showNotification?.('Özet kopyalandı', 'success'))
      .catch(() => window.showNotification?.('Özet kopyalanamadı', 'error'));
  }

  function bind(root) {
    if (bound) return;
    bound = true;
    root.addEventListener('change', event => {
      const metricSelect = event.target.closest('#okumalarRankingMetric');
      if (metricSelect) {
        metric = metricSelect.value || null;
        animateNext = true;
        render();
        return;
      }
      const select = event.target.closest('#okumalarRankingMonth');
      if (!select) return;
      pastMonth = select.value;
      animateNext = true;
      render();
    });
    root.addEventListener('click', event => {
      const modeButton = event.target.closest('[data-rank-mode]');
      if (modeButton) {
        if (modeButton.dataset.rankMode === mode) return;
        mode = modeButton.dataset.rankMode;
        animateNext = true;
        render();
        return;
      }
      if (event.target.closest('[data-action="ladder"]')) {
        window.openOkumalarLadderSheet?.();
        return;
      }
      const hit = event.target.closest('.ok-ranking-hit');
      if (hit) {
        const row = (root._rows || []).find(item => String(item.user._id) === hit.dataset.userId);
        if (row) openMemberSheet(row);
      }
    });
  }

  function render() {
    const root = document.getElementById('okumalarRanking');
    if (!root || !window.globalDataStore || !metrics()) return;
    const guest = isGuest();
    // Gizli bölümde çizim ertelenir; ama giriş/çıkışla misafir durumu değiştiyse sıralama hemen yenilenir, yoksa bölüm
    // açılırken (istatistikler hazır, sıralama bayat) eski misafir kartları bir an görünür.
    if (!sectionVisible() && (renderedGuest === null || renderedGuest === guest)) {
      dirty = true;
      return;
    }
    dirty = false;
    renderedGuest = guest;
    if (guest) {
      mode = 'guest';
    } else if (!mode || mode === 'guest' || modeGroup !== window.groupid) {
      mode = DEFAULT_MODE;
      modeGroup = window.groupid;
      pastMonth = null;
      metric = null;
    }
    root.classList.toggle('is-guest', guest);
    document.getElementById('okumalarBolumGrup')?.classList.toggle('is-guest', guest);
    bind(root);
    root.hidden = false;
    root.querySelectorAll('[data-rank-mode]').forEach(button => {
      const active = button.dataset.rankMode === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    const me = currentUser();
    const users = window.globalDataStore.getUsers();
    const months = mode === 'past' ? pastMonths(users) : [];
    if (mode === 'past' && !months.includes(pastMonth)) pastMonth = months[0] || null;
    const rows = rank(users.map(summarize));
    root._rows = rows;
    renderMonthPicker(months);
    renderMetricSwitch();
    const list = document.getElementById('okumalarRankingList');
    // Eksik toplamlar gösterilmez: önceki liste soluk bekler, kayıtlar gelince yeni sıralama animasyonla açılır.
    const waiting = !guest && scoresPending() && list.children.length > 0;
    list.classList.toggle('is-waiting', waiting);
    list.setAttribute('aria-busy', String(waiting));
    if (waiting) return;
    const caption = document.getElementById('okumalarRankingCaption');
    if (caption) {
      caption.innerHTML = captionMarkup(rows);
      caption.hidden = !caption.innerHTML;
    }
    const empty = !rows.length ? 'Henüz üye yok.' : mode === 'past' && !pastMonth ? 'Geçmiş aylara ait okuma kaydı yok.' : '';
    const markup = empty
      ? `<li class="ok-empty">${empty}</li>`
      : guest
        ? guestListMarkup(rows)
        : rows.map(row => rowMarkup(row, me && String(me.userId) === String(row.user._id))).join('');
    // Aynı içerik yeniden gelirse (çetele/oturum olayları art arda çizim tetikler) liste yeniden kurulmaz;
    // resimlerin "yüklendi" sınıfı içerik farkı sayılmaz. İçerik değişince de aynı profil resimleri ve madalyalar
    // yerinde kalır; yoksa her seferinde yeniden yüklenip parlıyordu.
    const signature = markup.replaceAll('rk-fade is-loaded', 'rk-fade');
    if (list._markup !== signature) {
      window.setHtmlKeepingImages(list, markup);
      list._markup = signature;
    }
    renderGuestCta(guest, rows);
    renderGuestAdmins(root, guest);
    if (animateNext) {
      animateNext = false;
      animateRanking(list);
    }
  }

  function animateRanking(list) {
    const card = list.closest('.ok-ranking-card');
    if (!card) return;
    Array.from(list.children).forEach((item, index) => item.style.setProperty('--i', String(Math.min(index, 10))));
    card.classList.remove('is-switching');
    void card.offsetWidth;
    card.classList.add('is-switching');
    window.setTimeout(() => card.classList.remove('is-switching'), 900);
  }

  // Okuma kaydı olan geçmiş aylar (bu ay hariç), yeniden eskiye.
  function pastMonths(users) {
    const current = metrics().monthKey();
    const months = new Set();
    users.forEach(user => {
      window.globalDataStore.getStatsForUser(String(user._id)).forEach(record => {
        const month = String(record.date || '').slice(0, 7);
        if (record.status === 'okudum' && month && month < current) months.add(month);
      });
    });
    return Array.from(months).sort().reverse();
  }

  function renderMonthPicker(months) {
    const select = document.getElementById('okumalarRankingMonth');
    if (!select) return;
    select.hidden = !(mode === 'past' && months.length);
    if (select.hidden) return;
    select.innerHTML = months.map(month => `<option value="${month}"${month === pastMonth ? ' selected' : ''}>${esc(metrics().monthLabel(`${month}-01`))}</option>`).join('');
  }

  // Alışkanlık seçicisi yalnız Bu ay, Geçmiş aylar ve Toplam modlarında (ve birden çok alışkanlık varsa), panelin sağında görünür.
  function renderMetricSwitch() {
    const select = document.getElementById('okumalarRankingMetric');
    if (!select) return;
    const fields = ceteleFields();
    select.hidden = mode === 'guest' || fields.length < 2;
    if (select.hidden) return;
    select.innerHTML = fields.map(field => `<option value="${esc(field.key)}">${esc(field.label)}</option>`).join('');
    select.value = selectedField().key;
  }

  // Geçmiş aylarda başlık yok (solda ay seçici durur).
  function captionMarkup(rows) {
    if (mode === 'guest') return `<strong>Bu ayın sıralaması</strong><span class="ok-ranking-unit">${esc(amountUnit())}</span>`;
    if (mode === 'today') {
      const readers = rows.filter(row => row.today.read);
      return `Bugün · <strong>${readers.length}</strong>/${rows.length} ${isReadSelected() ? 'okudu' : 'yaptı'}`;
    }
    if (mode === 'month') return esc(metrics().monthLabel());
    if (mode === 'past') return pastMonth ? '' : 'Geçmiş aylar';
    return 'Tüm zamanlar';
  }

  function scheduleRender() {
    if (frame !== null) return Promise.resolve();
    return new Promise(resolve => {
      frame = window.requestAnimationFrame(() => {
        frame = null;
        try {
          render();
        } catch (error) {
          console.error('Sıralama çizilemedi:', error);
        }
        // Bölüm iskeletle bekliyorsa çizim bitince açılır (okumalar-tab.js).
        window.dispatchEvent(new CustomEvent('rotakip:okumalar-part-ready', { detail: { part: 'render' } }));
        resolve();
      });
    });
  }

  window.renderOkumalarRanking = function renderOkumalarRanking() {
    if (dirty || sectionVisible()) return scheduleRender();
    return Promise.resolve();
  };
  window.loadUserCards = scheduleRender;
  window.addEventListener('rotakip:amount-type-changed', scheduleRender);
  window.addEventListener('rotakip:auth-changed', scheduleRender);
  window.addEventListener('rotakip:cetele-changed', scheduleRender);
})();

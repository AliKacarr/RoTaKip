/**
 * "Yenile" düğmesinin durum geçişleri (boşta → yükleniyor → yenilendi/hata → boşta).
 * Durum `data-refresh-state` özniteliğinde tutulur; görünüm CSS'tedir.
 */
const LABELS = Object.freeze({
    idle: 'Yenile',
    loading: 'Yenile',
    success: 'Yenilendi!',
    error: 'Hata!'
});
const MIN_LOADING_MS = 900;
const SPIN_TURN_TIMEOUT_MS = 1200;
const RESET_DELAY_MS = 2000;

function delay(ms) {
    return new Promise(resolve => window.setTimeout(resolve, ms));
}

function createRefreshButton(button) {
    const label = button.querySelector('.refresh-text');
    const icon = button.querySelector('.refresh-icon');
    let resetTimer = null;
    let startedAt = 0;

    function setState(state) {
        window.clearTimeout(resetTimer);
        if (state === 'idle') button.removeAttribute('data-refresh-state');
        else button.dataset.refreshState = state;
        label.textContent = LABELS[state];
    }

    function isBusy() {
        return button.dataset.refreshState === 'loading';
    }

    // Dönen ikon yarıda kesilip başa sıçramasın diye mevcut tur bitene kadar beklenir.
    function finishSpinTurn() {
        if (!icon || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
        return new Promise(resolve => {
            let timeout = null;
            const done = () => {
                window.clearTimeout(timeout);
                icon.removeEventListener('animationiteration', done);
                resolve();
            };
            icon.addEventListener('animationiteration', done);
            timeout = window.setTimeout(done, SPIN_TURN_TIMEOUT_MS);
        });
    }

    // Sonucu gösterir, kısa süre sonra düğmeyi eski haline döndürür.
    function show(state) {
        setState(state);
        resetTimer = window.setTimeout(() => setState('idle'), RESET_DELAY_MS);
    }

    return {
        isBusy,
        /** Yenilemeyi başlatır; zaten sürüyorsa false döner. */
        start() {
            if (isBusy()) return false;
            startedAt = Date.now();
            setState('loading');
            return true;
        },
        /**
         * Yenileme bitince çağrılır: en az bir süre yüklenir, dönen ikon turunu tamamlar,
         * `beforeShow` çalışır ve sonuç (Yenilendi!/Hata!) gösterilir.
         */
        async finish(isSuccess, beforeShow) {
            await delay(Math.max(0, MIN_LOADING_MS - (Date.now() - startedAt)));
            await finishSpinTurn();
            if (typeof beforeShow === 'function') beforeShow();
            show(isSuccess ? 'success' : 'error');
        },
        /** Yenileme dışındaki (ilk yükleme gibi) hatalarda sonucu hemen gösterir. */
        showError() {
            if (!isBusy()) show('error');
        }
    };
}

    function turkishDateLabelFromTrYmd(ymd) {
      const parts = String(ymd).split('-');
      if (parts.length !== 3) return String(ymd);
      const y = parseInt(parts[0], 10);
      const mo = parseInt(parts[1], 10);
      const d = parseInt(parts[2], 10);
      if ([y, mo, d].some(function (n) { return Number.isNaN(n); })) return String(ymd);
      return d + ' ' + getMonthName(mo - 1) + ' ' + y;
    }
    document.addEventListener('DOMContentLoaded', async function () {
      const activeGroupId = window.SITE_ACTIVITY_ADMIN_GROUP_ID;
      try {
        if (!activeGroupId) throw new Error('Yönetim grup kimliği tanımlı değil');
        const response = await fetch('/api/auth/me/' + encodeURIComponent(activeGroupId));
        const data = response.ok ? await response.json() : null;
        if (!data || !data.user || data.user.authority !== 'admin') {
          window.location.replace('/');
          return;
        }
        document.getElementById('logsSection').style.display = 'block';
        window.history.replaceState(null, '', '/admin.html');
      } catch (error) {
        console.error('Yönetici oturumu doğrulanamadı:', error);
        window.location.replace('/');
        return;
      }
      function escapeHtml(text) {
        if (text == null) return '';
        const div = document.createElement('div');
        div.textContent = String(text);
        return div.innerHTML;
      }

      const adminLogsScreen = document.getElementById('adminLogsScreen');
      const adminGroupsScreen = document.getElementById('adminGroupsScreen');
      const groupsToggleBtn = document.getElementById('openGroupsPickerBtn');
      let groupsPickerOpen = false;

      function setGroupsToggleLabel() {
        groupsToggleBtn.textContent = groupsPickerOpen ? 'Kayıtlara dön' : 'Gruba git';
      }

      function groupPageUrl(groupId) {
        return '/grup/' + encodeURIComponent(String(groupId || '').trim()) + '/';
      }

      async function openGroupsPicker() {
        groupsPickerOpen = true;
        setGroupsToggleLabel();
        adminLogsScreen.style.display = 'none';
        adminGroupsScreen.style.display = 'block';
        const listEl = document.getElementById('groupsPickerList');
        const loadingEl = document.getElementById('groupsPickerLoading');
        const emptyEl = document.getElementById('groupsPickerEmpty');
        const errEl = document.getElementById('groupsPickerError');
        listEl.style.display = 'none';
        listEl.innerHTML = '';
        emptyEl.style.display = 'none';
        errEl.style.display = 'none';
        errEl.textContent = '';
        loadingEl.style.display = 'block';

        try {
          const res = await fetch('/api/site-activity-groups');
          if (!res.ok) {
            throw new Error('HTTP ' + res.status);
          }
          const data = await res.json();
          const groups = Array.isArray(data.groups) ? data.groups : [];
          loadingEl.style.display = 'none';
          if (!groups.length) {
            emptyEl.style.display = 'block';
            return;
          }
          groups.forEach(function (g) {
            const gid = g.groupId != null ? String(g.groupId).trim() : '';
            if (!gid) {
              return;
            }
            const li = document.createElement('li');
            li.className = 'admin-groups-list-item';
            li.tabIndex = 0;
            const nameRaw = (g.groupName != null && String(g.groupName).trim()) ? String(g.groupName).trim() : gid;
            const visLabel = (g.visibility === 'private') ? 'Gizli' : 'Herkese açık';
            li.innerHTML =
              '<span class="admin-groups-list-name">' + escapeHtml(nameRaw) + '</span>' +
              '<span class="admin-groups-list-meta">' +
              '<span class="admin-groups-list-id">' + escapeHtml(gid) + '</span>' +
              '<span class="admin-groups-list-vis">' + escapeHtml(visLabel) + '</span>' +
              '</span>';
            function go() {
              window.location.href = groupPageUrl(gid);
            }
            li.addEventListener('click', go);
            li.addEventListener('keydown', function (ev) {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                go();
              }
            });
            listEl.appendChild(li);
          });
          listEl.style.display = 'block';
        } catch (e) {
          loadingEl.style.display = 'none';
          errEl.style.display = 'block';
          errEl.textContent = 'Gruplar yüklenirken hata oluştu. Lütfen tekrar deneyin.';
        }
      }

      function closeGroupsPicker() {
        adminGroupsScreen.style.display = 'none';
        adminLogsScreen.style.display = 'block';
        groupsPickerOpen = false;
        setGroupsToggleLabel();
      }

      groupsToggleBtn.addEventListener('click', function () {
        if (groupsPickerOpen) {
          closeGroupsPicker();
        } else {
          openGroupsPicker();
        }
      });

      /** Tesbihat kaydı → okunur cümle, örn. "Tesbihat: Sabah namazı tesbihatı açıldı". Eski kayıtlarda görünüm sekme eyleminin içindedir. */
      function formatTesbihatEylem(log) {
        const vakitLabels = { sabah: 'Sabah', ogle: 'Öğle', ikindi: 'İkindi', aksam: 'Akşam', yatsi: 'Yatsı' };
        const turLabels = { kisa: 'Türkçe kısa tesbihatı', uzun: 'Türkçe uzun tesbihatı', 'arapca-kisa': 'Arapça kısa tesbihatı', 'arapca-uzun': 'Arapça uzun tesbihatı' };
        const view = log.view != null ? String(log.view).trim() : '';
        const vakit = vakitLabels[log.vakit] ? vakitLabels[log.vakit] + ' namazı' : '';
        const tur = turLabels[log.tur] || '';

        switch (view) {
          case 'location':
            return 'Tesbihat: Konum seçimi açıldı';
          case 'settings':
            return 'Tesbihat: Ayarlar açıldı';
          case 'health':
            return 'Tesbihat: Sorun Giderme açıldı';
          case 'types':
            return 'Tesbihat: ' + (vakit || 'Namaz') + ' tesbihat türleri açıldı';
          case 'reader':
            return 'Tesbihat: ' + (vakit || 'Namaz') + ' ' + (tur || 'tesbihatı') + ' açıldı';
          case 'namaz':
            return 'Tesbihat: 5te5 Namaz açıldı';
          case 'zikirmatik':
            return 'Tesbihat: Zikirmatik açıldı';
          case 'kible':
            return 'Tesbihat: Kıble açıldı';
          case 'imsakiye':
            return 'Tesbihat: İmsakiye açıldı';
          case 'camiler':
            return 'Tesbihat: Camiler açıldı';
          case 'dini-gunler':
            return 'Tesbihat: Dini Günler açıldı';
          case 'kazalar':
            return 'Tesbihat: Kazalar açıldı';
          case 'asri-serifler':
            return 'Tesbihat: Aşr-ı Şerifler açıldı';
          default:
            return 'Tesbihat sekmesi açıldı';
        }
      }

      /** Tefekkür bölüm kaydı → okunur cümle, örn. "Tefekkür: Risale-i Nur (resim) açıldı" */
      function formatTefekkurBolumEylem(log) {
        const sectionLabels = {
          'kainat-kitabi': 'Kâinat Kitabı',
          ayet: 'Ayet',
          hadis: 'Hadis',
          dua: 'Dua',
          risale: 'Risale-i Nur',
          esma: 'Esmaül Hüsna',
          zikirmatik: 'Zikirmatik',
          ilahi: 'İlahiler',
          'kuran-radyo': 'Diyanet Kur\'an Radyo',
          'risalet-radyo': 'Diyanet Risalet Radyo',
          'asr-i-saadet': 'Asr-ı Saadet',
          podcast: 'Ateizm Fikrine Cevaplar',
          '40lar': '40\'lar',
          kuran: 'Kur\'an-ı Kerim',
          'esma-izle': 'Esmaül Hüsna (izle)',
          siyer: 'Siyer',
          'dort-halife': 'Dört Halife',
          'riyazus-salihin': 'Riyazüs Salihin',
          'kirmizi-asa': 'Kırmızı Asa',
          'iman-sartlari': 'İmanın Şartları',
          belgesel: 'Yaratılış Mucizeleri',
          'mekke-medine': 'Mekke ve Medine',
          'nur-penceresi': 'Nur Penceresi',
          'risale-dinle': 'Risale-i Nur (dinle)',
          'anlik-tefekkur': 'Anlık tefekkür',
          kaydedilenler: 'Kaydedilenler',
          kible: 'Kıble',
          imsakiye: 'İmsakiye',
          camiler: 'Camiler'
        };
        const modeLabels = {
          metin: 'metin',
          resim: 'resim',
          sure: 'sureler',
          cuz: 'cüzler',
          sozler: 'Sözler',
          mektubat: 'Mektubat',
          lemalar: 'Lem\'alar',
          sualar: 'Şualar',
          'tarihce-i-hayat': 'Tarihçe-i Hayat',
          'mesnevi-i-nuriye': 'Mesnevî-i Nuriye',
          'isaratul-icaz': 'İşaratü\'l-İ\'caz',
          'asa-yi-musa': 'Asâ-yı Mûsa',
          'sikke-i-tasdik-i-gaybi': 'Sikke-i Tasdik-i Gaybî',
          'barla-lahikasi': 'Barla Lâhikası',
          'kastamonu-lahikasi': 'Kastamonu Lâhikası',
          'emirdag-lahikasi-1': 'Emirdağ Lâhikası 1',
          'emirdag-lahikasi-2': 'Emirdağ Lâhikası 2',
          muhakemat: 'Muhakemat',
          'iman-ve-kufur-muvazeneleri': 'İman ve Küfür Muvazeneleri',
          'alemdeki-mucizeler': 'Âlemdeki Mucizeler',
          uzay: 'Uzayın Bilinmeyenleri',
          'evren-ve-dunya': 'Evren ve Dünya',
          'insandaki-mucizeler': 'İnsandaki Mucizeler',
          'hayvanlardaki-mucizeler': 'Hayvanlardaki Mucizeler',
          'yok-olmadan-kesfet': 'Yok Olmadan Keşfet',
          leylekler: 'Leylekler',
          afrika: 'Afrika\'nın Canlıları',
          'yaban-hayvanlari': 'Anadolu\'nun Yaban Hayvanları',
          bukalemun: 'Bukalemun',
          sincaplar: 'Sincaplar',
          'karda-hayat': 'Karda Hayat',
          'suyun-izinde': 'Suyun İzinde',
          'kucuk-akbaba': 'Küçük Akbaba',
          'bitkilerdeki-mucizeler': 'Bitkilerdeki Mucizeler',
          'ari-orkideleri': 'Arı Orkideleri',
          deniz: 'Denizin Derinlikleri',
          'turlerin-izinde': 'Türlerin İzinde',
          antarktika: 'Antarktika',
          allah: 'Allah\'a İman',
          melekler: 'Meleklere İman',
          kitaplar: 'Kitaplara İman',
          peygamberler: 'Peygamberlere İman',
          ahiret: 'Ahirete İman',
          kader: 'Kadere İman',
          '40-hadis': '40 Hadis',
          '40-hadise': '40 Hadise',
          '40-oncu': '40 Öncü',
          canli: 'canlı yayın',
          bolumler: 'bölümler',
          siyer: 'Peygamberimiz (a.s.m.)',
          'dort-halife': 'Dört Halife',
          dersler: 'pencere dersleri',
          mekke: 'Mekke',
          medine: 'Medine'
        };
        const label = sectionLabels[log.section] || 'Bir bölüm';
        const mode = modeLabels[log.mode] ? ' (' + modeLabels[log.mode] + ')' : '';
        return 'Tefekkür: ' + label + mode + ' açıldı';
      }

      /** Kitaplık'taki makale kategorisi açılışının okunur kaydı. */
      function formatMakaleKategoriEylem(log) {
        const categoryLabels = {
          dusun: 'Düşün',
          anla: 'Anla',
          'think-it': 'Düşün',
          'use-it': 'Anla',
          kader: 'Kader',
          'allahin-varliginin-delilleri': 'Allah\'ın Varlığının Delilleri',
          'sen-kimsin': 'Sen Kimsin',
          'islamda-adalet': 'İslam\'da Adalet',
          hadisler: 'Hadisler',
          'ahiretin-varliginin-delilleri': 'Ahiretin Varlığının Delilleri',
          'kainat-rehberi': 'Kâinat Rehberi',
          'gayeli-ve-planli-yaratilis': 'Gayeli ve Planlı Yaratılış',
          'temel-sorgulama': 'Temel Sorgulama',
          evrim: 'Evrim',
          'ozgurluk-dini': 'Özgürlük Dini'
        };
        if (log.section === 'kaydedilenler') return 'Kitaplık: Kaydedilen makaleler açıldı';
        return 'Kitaplık: ' + (categoryLabels[log.section] || 'Bir') + ' kategorisi açıldı';
      }

      /** Video bölüm kaydı → okunur cümle, örn. "Videolar: Shorts açıldı" */
      function formatVideoBolumEylem(log) {
        const sectionLabels = {
          videolar: 'Video akışı',
          izle: 'Video izleme sayfası',
          shorts: 'Shorts',
          hesabim: 'Hesabım',
          arama: 'Arama'
        };
        return 'Videolar: ' + (sectionLabels[log.section] || 'Bir bölüm') + ' açıldı';
      }

      /** SiteActivityLog: action + groupId → Türkçe eylem metni */
      function formatSiteActivityEylem(log) {
        const gidRaw = log.groupId != null ? String(log.groupId).trim() : '';
        const gid = gidRaw || null;
        const action = (log.action && String(log.action).trim()) || '';

        switch (action) {
          case 'grup_görüntüleme':
            return escapeHtml(gid || '—') + ' grubunun sayfası açıldı';
          case 'ana_sayfa_görüntüleme':
            return 'Gruplar sayfası açıldı';
          case 'sayfam_görüntüleme':
            return 'Sayfam sekmesi açıldı';
          case 'grup_oluşturma':
            return escapeHtml(gid || '—') + ' grubu oluşturuldu';
          case 'grup_silme':
            return escapeHtml(gid || '—') + ' grubu silindi';
          case 'tesbihat_görüntüleme':
          case 'tesbihat_bölüm_görüntüleme':
            return escapeHtml(formatTesbihatEylem(log));
          case 'videolar_görüntüleme':
            return 'Videolar sekmesi açıldı';
          case 'videolar_bölüm_görüntüleme':
            return escapeHtml(formatVideoBolumEylem(log));
          case 'tefekkur_görüntüleme':
            return 'Tefekkür sekmesi açıldı';
          case 'tefekkur_bölüm_görüntüleme':
            return escapeHtml(formatTefekkurBolumEylem(log));
          case 'makaleler_görüntüleme':
            return 'Kitaplık sekmesi açıldı';
          case 'makaleler_kategori_görüntüleme':
            return escapeHtml(formatMakaleKategoriEylem(log));
          case 'kitaplik_kitap_açma':
            return escapeHtml('Kitaplık: ' + (log.bookTitle || log.section || 'Kitap') + ' açıldı');
          case 'kitaplik_makale_açma':
            return escapeHtml('Kitaplık: “' + (log.articleTitle || log.section || 'Bir') + '” makalesi açıldı');
          default:
            return escapeHtml(action || 'bilinmeyen eylem') +
              (gid ? '<br><span style="color:#5f5f5f;font-size:0.92em;">Grup: ' + escapeHtml(gid) + '</span>' : '');
        }
      }

      function safeDeviceInfo(log) {
        return log.deviceInfo && typeof log.deviceInfo === 'object' ? log.deviceInfo : {};
      }

      /** Bütün kayıtlarda kullanıcı adı / IP süzgeci */
      let actorFilter = null;
      /** Açık tarih tablosunun günü (YYYY-MM-DD); bütün kayıtlar görünürken null */
      let openDate = null;
      let lastLoadId = 0;

      // Aynı kişi + cihaz + ekran hep aynı renkte görünür; renkler satırlar geldikçe sırayla dağıtılır.
      const ACTOR_COLORS = [
        '#e6194B', '#3cb44b', '#4363d8', '#f58231', '#911eb4',
        '#42d4f4', '#f032e6', '#bfef45', '#fabed4', '#469990',
        '#dcbeff', '#9A6324', '#800000', '#aaffc3', '#808000',
        '#ffd8b1', '#000075', '#a9a9a9', '#000000', '#ffe119'
      ];
      const actorColors = new Map();
      function actorColor(key) {
        if (!actorColors.has(key)) actorColors.set(key, ACTOR_COLORS[actorColors.size % ACTOR_COLORS.length]);
        return actorColors.get(key);
      }

      const refreshAdminLogsButton = document.getElementById('refreshAdminLogsButton');
      const refresh = createRefreshButton(refreshAdminLogsButton);

      function currentFilters() {
        return { action: document.getElementById('siteActivityActionFilter').value, actor: actorFilter || '' };
      }

      async function fetchJson(path, params) {
        const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
        const response = await fetch(path + '?' + query);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      }

      function formatDateTimeCell(date) {
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        return `<span style="font-weight: bold; color: #11171c;">${date.getDate()} ${getMonthName(date.getMonth())}</span><br><span>${date.getFullYear()} ${hours}:${minutes}</span>`;
      }

      function formatTimeCell(date) {
        return [date.getHours(), date.getMinutes(), date.getSeconds()].map(part => String(part).padStart(2, '0')).join(':');
      }

      function createLogRow(log, formatCell) {
        const row = document.createElement('tr');
        const actor = log.ipAddress || 'Bilinmiyor';
        const di = safeDeviceInfo(log);
        const deviceInfo = formatDeviceInfo(di);
        const screenSize = `${di.screenWidth != null ? di.screenWidth : '?'}x${di.screenHeight != null ? di.screenHeight : '?'}`;
        row.innerHTML = `
          <td>${formatCell(new Date(log.timestamp))}</td>
          <td class="log-actor" style="color: ${actorColor(`${actor}-${deviceInfo}-${screenSize}`)}; font-weight: bold; cursor: pointer;">${escapeHtml(actor)}</td>
          <td>${formatSiteActivityEylem(log)}</td>
          <td>${escapeHtml(deviceInfo)}</td>
          <td>${escapeHtml(screenSize)}</td>
        `;
        row.querySelector('.log-actor').addEventListener('click', function () { window.filterByIp(actor); });
        return row;
      }

      /** Sunucudan sayfa sayfa dolan kayıt tablosu; süzgeçler değişince `load` ilk sayfadan başlar. */
      function createLogTable({ bodyId, infoId, prevId, nextId, formatCell }) {
        const body = document.getElementById(bodyId);
        const info = document.getElementById(infoId);
        const prevButton = document.getElementById(prevId);
        const nextButton = document.getElementById(nextId);
        let filters = {};
        let page = 1;
        let lastPage = 1;
        let until = '';
        let requestId = 0;

        function updateButtons(isLoading) {
          prevButton.disabled = isLoading || page <= 1;
          nextButton.disabled = isLoading || page >= lastPage;
        }

        async function showPage(targetPage) {
          const id = ++requestId;
          updateButtons(true);
          try {
            const data = await fetchJson('/api/site-activity-logs', { ...filters, page: targetPage, until });
            // Bu sırada süzgeç ya da sayfa değiştiyse eski yanıt çizilmez.
            if (id !== requestId) return data.total;
            page = data.page;
            until = data.until;
            lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
            body.replaceChildren(...data.logs.map(log => createLogRow(log, formatCell)));
            const start = (page - 1) * data.pageSize;
            info.textContent = data.total
              ? `${start + 1}-${start + data.logs.length} / ${data.total} kayıt gösteriliyor`
              : 'Kayıt bulunmamaktadır.';
            return data.total;
          } finally {
            if (id === requestId) updateButtons(false);
          }
        }

        async function turnPage(step) {
          try {
            await showPage(page + step);
          } catch (error) {
            console.error('Kayıt sayfası yüklenemedi:', error);
            info.textContent = 'Kayıtlar yüklenemedi. Lütfen tekrar deneyin.';
          }
        }
        prevButton.addEventListener('click', () => turnPage(-1));
        nextButton.addEventListener('click', () => turnPage(1));

        return {
          /** İlk sayfayı yükler ve toplam kayıt sayısını döner. */
          load(newFilters) {
            filters = newFilters;
            until = '';
            return showPage(1);
          }
        };
      }

      const allLogsTable = createLogTable({
        bodyId: 'logsTableBody', infoId: 'paginationInfo', prevId: 'prevPageBtn', nextId: 'nextPageBtn', formatCell: formatDateTimeCell
      });
      const dateTable = createLogTable({
        bodyId: 'dateGroupTableBody', infoId: 'dateGroupPaginationInfo', prevId: 'prevDatePageBtn', nextId: 'nextDatePageBtn', formatCell: formatTimeCell
      });

      function markActiveDateCard() {
        document.querySelectorAll('.date-summary-item').forEach(card => {
          card.classList.toggle('date-summary-item-active', card.dataset.trDate === openDate);
        });
      }

      function clearActorFilter() {
        actorFilter = null;
        document.getElementById('filterContainer').innerHTML = '';
      }

      // Açık tarih tablosunu kapatıp bütün kayıtların tablosunu gösterir.
      function showAllLogsView() {
        openDate = null;
        document.getElementById('dateGroupContainer').style.display = 'none';
        document.getElementById('dateGroupPaginationContainer').style.display = 'none';
        document.querySelector('.logs-table').style.display = '';
        document.getElementById('paginationContainer').style.display = '';
        markActiveDateCard();
      }

      refreshAdminLogsButton.addEventListener('click', function () {
        if (!refresh.start()) return;
        clearActorFilter();
        const date = openDate;
        Promise.all([loadLogs(), window.AdminOverview.load(), date ? showDateGroup(date) : true]).then(results => {
          refresh.finish(results.every(Boolean));
        });
      });

      document.getElementById('backToAllLogs').addEventListener('click', () => {
        clearActorFilter();
        showAllLogsView();
        loadLogs();
      });

      function emptyLogsText({ action, actor }) {
        if (actor) return 'Bu kullanıcı adı / IP için kayıt bulunmamaktadır.';
        if (action) return 'Seçilen eylem için kayıt bulunmamaktadır.';
        return '• Henüz kayıt bulunmamaktadır.';
      }

      // Bütün kayıtların ilk sayfasını ve tarih kartlarını seçili süzgeçlerle yükler.
      async function loadLogs() {
        const loadId = ++lastLoadId;
        const noLogs = document.getElementById('noLogs');
        const filters = currentFilters();
        try {
          const [total, { days }] = await Promise.all([
            allLogsTable.load(filters),
            fetchJson('/api/site-activity-logs/days', filters)
          ]);
          window.LogSkeleton.clear();
          if (loadId !== lastLoadId) return true;

          const table = document.querySelector('.logs-table');
          table.classList.add('fade-in');
          setTimeout(() => table.classList.remove('fade-in'), 500);

          noLogs.textContent = emptyLogsText(filters);
          noLogs.style.display = total ? 'none' : 'block';
          document.getElementById('dateSummaryContainer').style.display = total ? 'block' : 'none';
          document.getElementById('paginationContainer').style.display = total && !openDate ? '' : 'none';
          document.getElementById('dateSummaryList').replaceChildren(...days.map(createDateCard));
          markActiveDateCard();
          return true;
        } catch (error) {
          console.error('Error loading logs:', error);
          window.LogSkeleton.clear();
          if (loadId !== lastLoadId) return false;
          noLogs.textContent = 'Kayıtlar yüklenirken bir hata oluştu.';
          noLogs.style.display = 'block';
          document.getElementById('dateSummaryContainer').style.display = 'none';
          document.getElementById('paginationContainer').style.display = 'none';

          // Yenileme sürüyorsa sonucu yenileme akışı gösterir.
          refresh.showError();
          return false;
        }
      }

      async function deleteDay(trDate) {
        const { action } = currentFilters();
        const scopeHint = action ? ' (seçili eylem filtresine uyan kayıtlar)' : ' (tüm eylemler)';
        if (!confirm('"' + turkishDateLabelFromTrYmd(trDate) + '" tarihine ait kayıtlar silinsin mi?' + scopeHint)) return;
        try {
          const res = await fetch('/api/site-activity-logs/day', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(action ? { trDate, action } : { trDate })
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            alert(data.error || 'Kayıtlar silinemedi.');
            return;
          }
          clearActorFilter();
          showAllLogsView();
          await loadLogs();
        } catch (err) {
          console.error(err);
          alert('Kayıtlar silinirken bir hata oluştu.');
        }
      }

      function createDateCard({ trDate, count, actors }) {
        const dateCard = document.createElement('div');
        dateCard.className = 'date-summary-item';
        dateCard.dataset.trDate = trDate;
        dateCard.innerHTML = `
          <div class="date-summary-item-header">
            <h4>${turkishDateLabelFromTrYmd(trDate)}</h4>
            <button type="button" class="date-summary-delete-btn" title="Bu günün kayıtlarını sil" aria-label="Bu günün kayıtlarını sil">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
            </button>
          </div>
          <p>Kullanıcı adı / IP: <span style="color: black; font-weight: 500;">${actors}</span> farklı</p>
          <p>Toplam İşlem: <span class="date-summary-count">${count}</span></p>
        `;
        dateCard.querySelector('.date-summary-delete-btn').addEventListener('click', function (e) {
          e.stopPropagation();
          deleteDay(trDate);
        });
        dateCard.addEventListener('click', () => {
          // Ana tablodan gelen süzgeç sürer; yalnız önceki tarihe ait süzgeç temizlenir
          if (!actorFilter) document.getElementById('filterContainer').innerHTML = '';
          showDateGroup(trDate);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        return dateCard;
      }

      /** Bir günün kayıtlarını seçili süzgeçlerle gösterir; yüklenemezse false döner. */
      async function showDateGroup(trDate, actor = actorFilter || '') {
        openDate = trDate;
        document.querySelector('.logs-table').style.display = 'none';
        document.getElementById('paginationContainer').style.display = 'none';
        document.getElementById('dateGroupContainer').style.display = 'block';
        document.getElementById('dateGroupPaginationContainer').style.display = 'flex';
        document.getElementById('selectedDateTitle').textContent = `${turkishDateLabelFromTrYmd(trDate)} Kayıtları`;
        markActiveDateCard();
        try {
          await dateTable.load({ ...currentFilters(), actor, trDate });
          return true;
        } catch (error) {
          console.error('Günün kayıtları yüklenemedi:', error);
          document.getElementById('dateGroupTableBody').innerHTML = '<tr><td colspan="5">Kayıtlar yüklenirken bir hata oluştu.</td></tr>';
          return false;
        }
      }

      // Helper function to format device info
      function formatDeviceInfo(deviceInfo) {
        if (!deviceInfo) return 'Bilinmiyor';

        const userAgent = deviceInfo.userAgent || '';

        // Check for Windows devices
        const windowsVersion = userAgent.match(/Windows NT [0-9.]+/);
        const windowsArch = userAgent.match(/Win64|Win32/);

        // Check for Android devices
        const androidVersion = userAgent.match(/Android [0-9.]+/);

        if (windowsVersion && windowsArch) {
          return `${windowsVersion[0]} - ${windowsArch[0]}`;
        } else if (windowsVersion) {
          return windowsVersion[0];
        } else if (androidVersion) {
          // For Android devices, show "Linux - Android X"
          return `Linux - ${androidVersion[0]}`;
        } else if (userAgent.includes('iPhone') || userAgent.includes('iPad')) {
          // For iOS devices
          const iosDevice = userAgent.match(/iPhone|iPad/)[0];
          const iosVersion = userAgent.match(/OS ([0-9_]+)/);
          return iosVersion ? `${iosDevice} - iOS ${iosVersion[1].replace('_', '.')}` : iosDevice;
        } else if (userAgent.includes('Mac OS')) {
          // For Mac devices
          const macVersion = userAgent.match(/Mac OS X ([0-9_]+)/);
          return macVersion ? `Mac OS X ${macVersion[1].replace(/_/g, '.')}` : 'Mac OS';
        } else {
          // Default fallback to platform or unknown
          return deviceInfo.platform || 'Bilinmiyor';
        }
      }

      const siteActivityActionFilterEl = document.getElementById('siteActivityActionFilter');
      if (siteActivityActionFilterEl) {
        siteActivityActionFilterEl.addEventListener('change', function () {
          clearActorFilter();
          showAllLogsView();
          loadLogs();
        });
      }

      window.filterByIp = function (ipAddress) {
        const filterContainer = document.getElementById('filterContainer');
        if (!filterContainer) {
          return;
        }

        const normalized = String(ipAddress == null ? '' : ipAddress).trim();

        function mountClearBanner() {
          filterContainer.innerHTML = '';
          const ipFilterNotification = document.createElement('div');
          ipFilterNotification.id = 'ipFilterNotification';
          ipFilterNotification.innerHTML =
            '<span class="filter-text"></span><button id="clearIpFilter" type="button">×</button>';
          ipFilterNotification.querySelector('.filter-text').textContent =
            normalized + ' için kayıtlar gösteriliyor';
          filterContainer.appendChild(ipFilterNotification);
          document.getElementById('clearIpFilter').addEventListener('click', function (e) {
            e.stopPropagation();
            const date = openDate;
            clearActorFilter();
            // Tarih kartlarının sayıları da süzgeçsiz haline döner
            loadLogs();
            if (date) showDateGroup(date);
          });
        }

        mountClearBanner();
        if (openDate) {
          // Açık günün tablosu süzülür; bütün kayıtlar ve tarih kartları olduğu gibi kalır.
          showDateGroup(openDate, normalized);
          return;
        }
        actorFilter = normalized;
        loadLogs();
      };

      window.AdminOverview.load();
      loadLogs();
    });

    // Helper functions
    function getMonthName(monthIndex) {
      const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
        'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
      return months[monthIndex];
    }

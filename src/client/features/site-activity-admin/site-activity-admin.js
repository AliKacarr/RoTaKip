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

    function getTurkeyYmdFromTimestamp(ts) {
      return new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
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

      let siteActivityRawLogs = null;
      /** Ana tabloda kullanıcı adı / IP filtresi (tam liste üzerinde) */
      let actorFilter = null;
      /** Açık tarih tablosunu verilen kullanıcı adı / IP'ye göre baştan gösterir */
      let showDateLogs = null;

      // Görünen listenin tamamını süzer (yalnız ekrandaki sayfayı değil); actor boşsa bütün kayıtlar kalır.
      function filterLogsByActor(logs, actor) {
        if (!actor) return logs;
        return logs.filter(log => (log.ipAddress || 'Bilinmiyor') === actor);
      }

      const refreshAdminLogsButton = document.getElementById('refreshAdminLogsButton');
      const refresh = createRefreshButton(refreshAdminLogsButton);

      function getActionFilteredLogs() {
        if (!siteActivityRawLogs || !siteActivityRawLogs.length) return [];
        const sel = document.getElementById('siteActivityActionFilter');
        const v = sel && sel.value ? String(sel.value) : '';
        if (!v) return siteActivityRawLogs.slice();
        return siteActivityRawLogs.filter(function (l) {
          return ((l.action && String(l.action).trim()) || '') === v;
        });
      }

      // Add refresh button functionality
      refreshAdminLogsButton.addEventListener('click', function () {
        if (!refresh.start()) return;

        // Clear any active filters
        actorFilter = null;
        const filterContainer = document.getElementById('filterContainer');
        if (filterContainer) {
          filterContainer.innerHTML = '';
        }

        // Store the current view state and selected date if any
        const isDateGroupVisible = document.getElementById('dateGroupContainer').style.display === 'block';
        const selectedDateTitle = document.getElementById('selectedDateTitle').textContent;
        const selectedDate = selectedDateTitle.replace(' Kayıtları', '');

        loadLogs().then(isSuccess => {
          refresh.finish(isSuccess, () => {
            // If we were viewing a date group, restore that view
            if (!isSuccess || !isDateGroupVisible || !selectedDate) return;
            const dateCards = document.querySelectorAll('.date-summary-item');
            for (const card of dateCards) {
              if (card.querySelector('h4').textContent === selectedDate) {
                // Simulate a click on the date card to show that date's logs
                card.click();
                break;
              }
            }
          });
        });
      });

      // Add back button functionality
      document.getElementById('backToAllLogs').addEventListener('click', () => {
        document.getElementById('dateGroupContainer').style.display = 'none';
        document.getElementById('dateGroupPaginationContainer').style.display = 'none';
        document.querySelector('.logs-table').style.display = 'table';
        document.getElementById('paginationContainer').style.display = 'flex';
        document.getElementById('dateSummaryContainer').style.display = 'block';

        // Clear any IP filters
        actorFilter = null;
        const filterContainer = document.getElementById('filterContainer');
        if (filterContainer) {
          filterContainer.innerHTML = '';
        }

        // Remove active highlight from all date cards
        const allDateCards = document.querySelectorAll('.date-summary-item');
        allDateCards.forEach(card => {
          card.classList.remove('date-summary-item-active');
        });

        // --- FIX: Always reload all logs when returning to all logs view ---
        loadLogs();
      });

      // Function to load logs
      async function loadLogs(refetch = true) {
        try {
          // Store the current view state
          const isDateGroupVisible = document.getElementById('dateGroupContainer').style.display === 'block';

          const tableBody = document.getElementById('logsTableBody');
          const noLogs = document.getElementById('noLogs');
          const defaultNoLogsText = '• Henüz kayıt bulunmamaktadır.';

          if (refetch) {
            const response = await fetch('/api/site-activity-logs');
            const data = await response.json();
            window.LogSkeleton.clear();
            const rawLogs = Array.isArray(data) ? data : (data.logs || []);
            rawLogs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            siteActivityRawLogs = rawLogs;
          } else if (!siteActivityRawLogs || !siteActivityRawLogs.length) {
            return true;
          }

          const logsAfterAction = getActionFilteredLogs();
          const logs = filterLogsByActor(logsAfterAction, actorFilter);

          // Clear existing logs
          tableBody.innerHTML = '';

          // Add fade-in class to table
          document.querySelector('.logs-table').classList.add('fade-in');

          // Remove fade-in class after animation completes
          setTimeout(() => {
            document.querySelector('.logs-table').classList.remove('fade-in');
          }, 500);

          if (!siteActivityRawLogs || siteActivityRawLogs.length === 0) {
            noLogs.textContent = defaultNoLogsText;
            noLogs.style.display = 'block';
            document.getElementById('dateSummaryContainer').style.display = 'none';
            document.getElementById('paginationContainer').style.display = 'none';

            return true;
          }

          if (!logsAfterAction.length) {
            noLogs.textContent = 'Seçilen eylem için kayıt bulunmamaktadır.';
            noLogs.style.display = 'block';
            document.getElementById('dateSummaryContainer').style.display = 'none';
            document.getElementById('paginationContainer').style.display = 'none';

            return true;
          }

          if (!logs.length) {
            noLogs.textContent = 'Bu kullanıcı adı / IP için kayıt bulunmamaktadır.';
            noLogs.style.display = 'block';
            document.getElementById('dateSummaryContainer').style.display = 'none';
            document.getElementById('paginationContainer').style.display = 'none';

            return true;
          }

          noLogs.textContent = defaultNoLogsText;
          noLogs.style.display = 'none';
          document.getElementById('dateSummaryContainer').style.display = 'block';

          if (!isDateGroupVisible) {
            document.getElementById('paginationContainer').style.display = 'flex';
          }

          // Create a map of IP+device+screen combinations to colors
          window.ipColors = {};

          // Create unique combinations of IP, device info, and screen size
          const uniqueCombinations = [];
          logs.forEach(log => {
            const di = safeDeviceInfo(log);
            const deviceInfo = formatDeviceInfo(di);
            const screenSize = `${di.screenWidth != null ? di.screenWidth : '?'}x${di.screenHeight != null ? di.screenHeight : '?'}`;
            const ipDeviceScreen = `${log.ipAddress || 'Bilinmiyor'}-${deviceInfo}-${screenSize}`;
            if (!uniqueCombinations.includes(ipDeviceScreen)) {
              uniqueCombinations.push(ipDeviceScreen);
            }
          });

          // Generate colors for each unique combination
          const colors = [
            '#e6194B', '#3cb44b', '#4363d8', '#f58231', '#911eb4',
            '#42d4f4', '#f032e6', '#bfef45', '#fabed4', '#469990',
            '#dcbeff', '#9A6324', '#800000', '#aaffc3', '#808000',
            '#ffd8b1', '#000075', '#a9a9a9', '#000000', '#ffe119'
          ];

          uniqueCombinations.forEach((combo, index) => {
            window.ipColors[combo] = colors[index % colors.length];
          });

          // Group logs by İstanbul calendar day (YYYY-MM-DD)
          const logsByDate = {};
          logs.forEach(log => {
            const trYmd = getTurkeyYmdFromTimestamp(log.timestamp);
            if (!logsByDate[trYmd]) {
              logsByDate[trYmd] = [];
            }
            logsByDate[trYmd].push(log);
          });

          // Create date summary cards
          const dateSummaryList = document.getElementById('dateSummaryList');
          dateSummaryList.innerHTML = '';

          // Sort dates (newest first)
          const sortedDates = Object.keys(logsByDate).sort((a, b) => b.localeCompare(a));

          sortedDates.forEach(trYmd => {
            const dateKey = turkishDateLabelFromTrYmd(trYmd);
            const dateCount = logsByDate[trYmd].length;
            const uniqueActors = new Set(logsByDate[trYmd].map(log => log.ipAddress)).size;

            const dateCard = document.createElement('div');
            dateCard.className = 'date-summary-item';
            dateCard.dataset.trDate = trYmd;
            dateCard.innerHTML = `
              <div class="date-summary-item-header">
                <h4>${dateKey}</h4>
                <button type="button" class="date-summary-delete-btn" title="Bu günün kayıtlarını sil" aria-label="Bu günün kayıtlarını sil">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                </button>
              </div>
              <p>Kullanıcı adı / IP: <span style="color: black; font-weight: 500;">${uniqueActors}</span> farklı</p>
              <p>Toplam İşlem: <span class="date-summary-count">${dateCount}</span></p>
            `;

            const delBtn = dateCard.querySelector('.date-summary-delete-btn');
            if (delBtn) {
              delBtn.addEventListener('click', async function (e) {
                e.stopPropagation();
                const actionEl = document.getElementById('siteActivityActionFilter');
                const actionVal = actionEl && actionEl.value ? String(actionEl.value).trim() : '';
                const scopeHint = actionVal
                  ? ' (seçili eylem filtresine uyan kayıtlar)'
                  : ' (tüm eylemler)';
                if (!confirm('"' + dateKey + '" tarihine ait kayıtlar silinsin mi?' + scopeHint)) return;
                try {
                  const body = { trDate: trYmd, groupId: activeGroupId };
                  if (actionVal) body.action = actionVal;
                  const res = await fetch('/api/site-activity-logs/day', {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                  });
                  const data = await res.json().catch(function () { return {}; });
                  if (!res.ok) {
                    alert(data.error || 'Kayıtlar silinemedi.');
                    return;
                  }
                  document.getElementById('dateGroupContainer').style.display = 'none';
                  document.getElementById('dateGroupPaginationContainer').style.display = 'none';
                  const mainTables = document.querySelectorAll('.logs-table');
                  if (mainTables[0]) mainTables[0].style.display = 'table';
                  document.getElementById('paginationContainer').style.display = 'flex';
                  actorFilter = null;
                  const fc = document.getElementById('filterContainer');
                  if (fc) fc.innerHTML = '';
                  await loadLogs();
                } catch (err) {
                  console.error(err);
                  alert('Kayıtlar silinirken bir hata oluştu.');
                }
              });
            }

            dateCard.addEventListener('click', () => {
              // Süzgeç açıkken kart süzülmüş açılır; süzgeç kapatılınca günün tamamı gösterilebilsin diye tam liste verilir.
              const dayLogs = getActionFilteredLogs().filter(log => getTurkeyYmdFromTimestamp(log.timestamp) === trYmd);
              showDateGroup(dateKey, dayLogs, actorFilter);
              // Sayfanın en üstüne yavaşça kaydır
              window.scrollTo({
                top: 0,
                behavior: 'smooth'
              });
            });

            dateSummaryList.appendChild(dateCard);
          });

          // Initialize pagination
          const itemsPerPage = 10;
          let currentPage = 1;
          const totalPages = Math.ceil(logs.length / itemsPerPage);

          // Function to display logs for current page
          function displayLogsForPage(page) {
            tableBody.innerHTML = '';
            const startIndex = (page - 1) * itemsPerPage;
            const endIndex = Math.min(startIndex + itemsPerPage, logs.length);

            for (let i = startIndex; i < endIndex; i++) {
              const log = logs[i];
              const row = document.createElement('tr');


              // Format date
              const date = new Date(log.timestamp);
              const day = date.getDate();
              const month = getMonthName(date.getMonth());
              const year = date.getFullYear();
              const hours = String(date.getHours()).padStart(2, '0');
              const minutes = String(date.getMinutes()).padStart(2, '0');

              // Format date with styled day and month
              const formattedDate = `<span style="font-weight: bold; color: #11171c;">${day} ${month}</span><br><span>${year} ${hours}:${minutes}</span>`;

              const actor = log.ipAddress || 'Bilinmiyor';
              const di = safeDeviceInfo(log);
              const deviceInfo = formatDeviceInfo(di);
              const screenSize = `${di.screenWidth != null ? di.screenWidth : '?'}x${di.screenHeight != null ? di.screenHeight : '?'}`;
              const ipDeviceScreen = `${actor}-${deviceInfo}-${screenSize}`;
              const ipColor = window.ipColors[ipDeviceScreen];

              row.innerHTML = `
                <td>${formattedDate}</td>
                <td class="log-actor" style="color: ${ipColor}; font-weight: bold; cursor: pointer;">${escapeHtml(actor)}</td>
                <td>${formatSiteActivityEylem(log)}</td>
                <td>${escapeHtml(deviceInfo)}</td>
                <td>${escapeHtml(screenSize)}</td>
              `;
              row.querySelector('.log-actor').addEventListener('click', function () { window.filterByIp(actor); });

              tableBody.appendChild(row);
            }

            // Update pagination info
            document.getElementById('paginationInfo').textContent =
              `${startIndex + 1}-${endIndex} / ${logs.length} kayıt gösteriliyor`;

            // Update button states
            document.getElementById('prevPageBtn').disabled = page === 1;
            document.getElementById('nextPageBtn').disabled = page === totalPages;
          }

          // Display first page
          displayLogsForPage(currentPage);

          // Set up pagination button handlers
          document.getElementById('prevPageBtn').onclick = () => {
            if (currentPage > 1) {
              currentPage--;
              displayLogsForPage(currentPage);
            }
          };

          document.getElementById('nextPageBtn').onclick = () => {
            if (currentPage < totalPages) {
              currentPage++;
              displayLogsForPage(currentPage);
            }
          };

          return true;

        } catch (error) {
          console.error('Error loading logs:', error);
          window.LogSkeleton.clear();
          document.getElementById('noLogs').textContent = 'Kayıtlar yüklenirken bir hata oluştu.';
          document.getElementById('noLogs').style.display = 'block';
          document.getElementById('dateSummaryContainer').style.display = 'none';
          document.getElementById('paginationContainer').style.display = 'none';

          // Yenileme sürüyorsa sonucu yenileme akışı gösterir.
          refresh.showError();
          return false;
        }
      }

      // Function to show logs for a specific date
      function showDateGroup(dateKey, dateGroup, actor) {
        // Ana tablodan gelen süzgeç sürer; yalnız önceki tarihe ait süzgeç temizlenir
        const filterContainer = document.getElementById('filterContainer');
        if (!actor && filterContainer) {
          filterContainer.innerHTML = '';
        }

        // Hide the main logs table but keep the date summary visible
        const mainTable = document.querySelectorAll('.logs-table')[0]; // Get the first table
        mainTable.style.display = 'none';

        document.getElementById('dateGroupContainer').style.display = 'block';
        document.getElementById('selectedDateTitle').textContent = `${dateKey} Kayıtları`;

        // Show pagination for date view with different ID
        document.getElementById('paginationContainer').style.display = 'none';
        document.getElementById('dateGroupPaginationContainer').style.display = 'flex';

        // Highlight the selected date card
        const allDateCards = document.querySelectorAll('.date-summary-item');
        allDateCards.forEach(card => {
          // Remove active class from all cards
          card.classList.remove('date-summary-item-active');

          // Add active class to the selected card
          if (card.querySelector('h4').textContent === dateKey) {
            card.classList.add('date-summary-item-active');
          }
        });

        const dateGroupTableBody = document.getElementById('dateGroupTableBody');
        dateGroupTableBody.innerHTML = '';

        // Sort by time (newest first)
        dateGroup.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

        // Initialize pagination for date group
        const itemsPerPage = 10;
        let visibleLogs = dateGroup;
        let currentPage = 1;
        let totalPages = 1;

        // Function to display logs for current page
        function displayLogsForPage(page) {
          dateGroupTableBody.innerHTML = '';
          const startIndex = (page - 1) * itemsPerPage;
          const endIndex = Math.min(startIndex + itemsPerPage, visibleLogs.length);

          for (let i = startIndex; i < endIndex; i++) {
            const log = visibleLogs[i];
            const row = document.createElement('tr');

            const date = new Date(log.timestamp);
            const hours = String(date.getHours()).padStart(2, '0');
            const minutes = String(date.getMinutes()).padStart(2, '0');
            const seconds = String(date.getSeconds()).padStart(2, '0');

            const actor = log.ipAddress || 'Bilinmiyor';
            const di = safeDeviceInfo(log);
            const deviceInfo = formatDeviceInfo(di);
            const screenSize = `${di.screenWidth != null ? di.screenWidth : '?'}x${di.screenHeight != null ? di.screenHeight : '?'}`;
            const ipDeviceScreen = `${actor}-${deviceInfo}-${screenSize}`;
            const ipColor = window.ipColors[ipDeviceScreen];

            row.innerHTML = `
              <td>${hours}:${minutes}:${seconds}</td>
              <td class="log-actor" style="color: ${ipColor}; font-weight: bold; cursor: pointer;">${escapeHtml(actor)}</td>
              <td>${formatSiteActivityEylem(log)}</td>
              <td>${escapeHtml(deviceInfo)}</td>
              <td>${escapeHtml(screenSize)}</td>
            `;
            row.querySelector('.log-actor').addEventListener('click', function () { window.filterByIp(actor); });

            dateGroupTableBody.appendChild(row);
          }

          // Update pagination info
          document.getElementById('dateGroupPaginationInfo').textContent =
            `${startIndex + 1}-${endIndex} / ${visibleLogs.length} kayıt gösteriliyor`;

          // Update button states
          const prevBtn = document.getElementById('prevDatePageBtn');
          const nextBtn = document.getElementById('nextDatePageBtn');

          if (page === 1) {
            prevBtn.disabled = true;
            prevBtn.style.opacity = '0.5';
            prevBtn.style.cursor = 'not-allowed';
          } else {
            prevBtn.disabled = false;
            prevBtn.style.opacity = '1';
            prevBtn.style.cursor = 'pointer';
          }

          if (page === totalPages) {
            nextBtn.disabled = true;
            nextBtn.style.opacity = '0.5';
            nextBtn.style.cursor = 'not-allowed';
          } else {
            nextBtn.disabled = false;
            nextBtn.style.opacity = '1';
            nextBtn.style.cursor = 'pointer';
          }
        }

        showDateLogs = actor => {
          visibleLogs = filterLogsByActor(dateGroup, actor);
          totalPages = Math.max(1, Math.ceil(visibleLogs.length / itemsPerPage));
          currentPage = 1;
          displayLogsForPage(currentPage);
        };

        // Display first page
        try {
          showDateLogs(actor);
        } catch (error) {
          console.error('Error displaying logs:', error);
          dateGroupTableBody.innerHTML = '<tr><td colspan="5">Kayıtlar gösterilirken bir hata oluştu.</td></tr>';
        }

        // Set up pagination button handlers for date group
        document.getElementById('prevDatePageBtn').onclick = () => {
          if (currentPage > 1) {
            currentPage--;
            displayLogsForPage(currentPage);
          }
        };

        document.getElementById('nextDatePageBtn').onclick = () => {
          if (currentPage < totalPages) {
            currentPage++;
            displayLogsForPage(currentPage);
          }
        };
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
          actorFilter = null;
          document.getElementById('dateGroupContainer').style.display = 'none';
          document.getElementById('dateGroupPaginationContainer').style.display = 'none';
          const mainTables = document.querySelectorAll('.logs-table');
          if (mainTables[0]) mainTables[0].style.display = 'table';
          document.getElementById('paginationContainer').style.display = 'flex';
          document.getElementById('dateSummaryContainer').style.display = 'block';
          document.querySelectorAll('.date-summary-item').forEach(function (c) {
            c.classList.remove('date-summary-item-active');
          });
          const fc = document.getElementById('filterContainer');
          if (fc) fc.innerHTML = '';
          loadLogs(false);
        });
      }

      window.filterByIp = function (ipAddress) {
        const filterContainer = document.getElementById('filterContainer');
        if (!filterContainer) {
          return;
        }

        const isDateGroupVisible = document.getElementById('dateGroupContainer').style.display === 'block';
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
            filterContainer.innerHTML = '';
            actorFilter = null;
            // Tarih kartlarının sayıları da süzgeçsiz haline döner
            loadLogs(false);
            if (document.getElementById('dateGroupContainer').style.display === 'block') {
              const selectedDate = document.getElementById('selectedDateTitle').textContent.replace(' Kayıtları', '');
              const dateCards = document.querySelectorAll('.date-summary-item');
              for (const card of dateCards) {
                if (card.querySelector('h4').textContent === selectedDate) {
                  card.click();
                  break;
                }
              }
            }
          });
        }

        if (isDateGroupVisible) {
          mountClearBanner();
          showDateLogs(normalized);
          return;
        }

        actorFilter = normalized;
        document.getElementById('dateGroupContainer').style.display = 'none';
        document.getElementById('dateGroupPaginationContainer').style.display = 'none';
        const mainTables = document.querySelectorAll('.logs-table');
        if (mainTables[0]) mainTables[0].style.display = 'table';
        document.getElementById('paginationContainer').style.display = 'flex';
        mountClearBanner();
        loadLogs(false);
      };

      loadLogs();
    });

    // Helper functions
    function getMonthName(monthIndex) {
      const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
        'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
      return months[monthIndex];
    }

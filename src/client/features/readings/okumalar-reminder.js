/*
 * Okumalar › Alışkanlık hatırlatması (yalnız Android uygulaması).
 * - Kapak çubuğunda megafonun solundaki zil (#okumalarReminderButton) giriş yapmış üyelere görünür; bu grubun
 *   hatırlatması açıksa dolu, kapalıysa çizgilidir. Dokununca saat ve metnin seçildiği panel açılır.
 * - Hatırlatmayı sunucu değil telefon kurar (mobile/…/HabitReminders.java, köprü native-app.js
 *   RoTaKipHabitReminders): internet kapalıyken de gelir. Köprüsü olmayan eski sürümlerde ve sitede zil gizlidir.
 * - Açık/kapalı bilgisi bu telefona aittir. Saat ve metin PREFS_KEY kaydındadır, hesaba eşitlenir
 *   (shared/account-sync.js): { <groupId>: { time: '21:00', text, at } }.
 */
(function initializeOkumalarReminder() {
  const PREFS_KEY = 'rotakip:habit-reminders';
  const DEFAULT_TIME = '21:00';
  const DEFAULT_TEXT = 'Bugünkü alışkanlıklarınızı henüz kaydetmediniz.';
  const MAX_LENGTH = 120;
  const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
  const PERMISSION_MESSAGE = 'Bildirim izni verilmedi. Telefonun Ayarlar › Uygulamalar › RoTaKip › Bildirimler bölümünden izin verebilirsiniz.';

  // Telefonun son cevabı: { groups: { <groupId>: { time, text } }, exact, canNotify }.
  let status = null;
  // Açık panel: { api, content, groupId, saving }.
  let sheet = null;

  function bridge() {
    return window.RoTaKipHabitReminders || null;
  }

  function groupId() {
    return window.groupid || '';
  }

  function isMember() {
    return typeof LocalStorageManager !== 'undefined' && Boolean(LocalStorageManager.getCurrentUserInfo());
  }

  function notify(message, type) {
    window.showNotification?.(message, type);
  }

  function readPrefs() {
    try {
      const prefs = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null');
      return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? prefs : {};
    } catch (_error) {
      return {};
    }
  }

  function writePref(id, time, text) {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), [id]: { time, text, at: Date.now() } }));
    } catch (_error) {
      // Depolama kapalı: saat ve metin yalnız telefondaki hatırlatmada kalır.
    }
  }

  function activeReminder(id = groupId()) {
    const groups = status?.groups;
    return groups && Object.hasOwn(groups, id) ? groups[id] : null;
  }

  // Panelin ilk değerleri: açık hatırlatma, yoksa hesapta kayıtlı son seçim, o da yoksa varsayılan.
  function initialValues(id) {
    const prefs = readPrefs();
    const saved = activeReminder(id) || (Object.hasOwn(prefs, id) ? prefs[id] : null);
    return {
      enabled: Boolean(activeReminder(id)),
      time: TIME_PATTERN.test(saved?.time || '') ? saved.time : DEFAULT_TIME,
      text: typeof saved?.text === 'string' && saved.text.trim() ? saved.text : DEFAULT_TEXT
    };
  }

  // ---- Kapak simgesi -----------------------------------------------------------

  function renderButton() {
    const button = document.getElementById('okumalarReminderButton');
    if (!button) return;
    button.hidden = !(bridge() && status && groupId() && isMember());
    const reminder = activeReminder();
    const label = reminder ? `Alışkanlık hatırlatması (${reminder.time})` : 'Alışkanlık hatırlatması';
    button.title = label;
    button.setAttribute('aria-label', label);
    const icon = button.querySelector('i');
    icon?.classList.toggle('fa-solid', Boolean(reminder));
    icon?.classList.toggle('fa-regular', !reminder);
  }

  async function load() {
    if (bridge()) status = await bridge().status() || status;
    renderButton();
    renderExact();
  }

  // ---- Panel -------------------------------------------------------------------

  function sheetHtml() {
    return `
      <form class="ok-reminder-form" novalidate>
        <label class="ok-reminder-row">
          <span class="ok-reminder-row-text"><strong>Hatırlatma al</strong><small>Alışkanlıklarınızı kaydetmeyi unutmamanız için nazik bir bildirim gelir.</small></span>
          <input type="checkbox" role="switch" name="enabled" class="ok-reminder-switch">
        </label>
        <fieldset class="ok-reminder-fields">
          <label class="ok-reminder-row">
            <span class="ok-reminder-row-text"><strong>Saat</strong></span>
            <input type="time" name="time" class="ok-reminder-time" required>
          </label>
          <label class="ok-reminder-text">
            <span class="ok-reminder-text-head"><strong>Bildirim metni</strong><span class="ok-reminder-counter"></span></span>
            <textarea name="text" rows="2" maxlength="${MAX_LENGTH}"></textarea>
          </label>
          <div class="ok-reminder-preview" aria-hidden="true">
            <span class="ok-reminder-preview-icon"><i class="fa-solid fa-bell"></i></span>
            <span class="ok-reminder-preview-body"><strong></strong><span></span></span>
          </div>
        </fieldset>
        <div class="ok-reminder-exact" hidden>
          <span>Telefonunuzun izni olmadığı için bildirim birkaç dakika gecikebilir.</span>
          <button type="button" data-reminder-exact>İzin ver</button>
        </div>
        <button type="submit" class="ok-reminder-submit">Kaydet</button>
        <button type="button" class="ok-reminder-help" data-reminder-help>Bildirim gelmiyor mu?</button>
      </form>`;
  }

  function renderForm() {
    if (!sheet) return;
    const form = sheet.content.querySelector('form');
    const text = form.elements.text.value;
    form.querySelector('.ok-reminder-fields').disabled = !form.elements.enabled.checked;
    form.querySelector('.ok-reminder-counter').textContent = `${text.length}/${MAX_LENGTH}`;
    form.querySelector('.ok-reminder-preview-body strong').textContent = sheet.groupName || 'Alışkanlık hatırlatması';
    form.querySelector('.ok-reminder-preview-body span').textContent = text.trim() || DEFAULT_TEXT;
    renderExact();
  }

  function renderExact() {
    if (!sheet) return;
    const enabled = sheet.content.querySelector('form').elements.enabled.checked;
    sheet.content.querySelector('.ok-reminder-exact').hidden = !enabled || status?.exact !== false;
  }

  async function submit(event) {
    event.preventDefault();
    const current = sheet;
    if (!current || current.saving) return;
    const { elements } = event.currentTarget;
    const enabled = elements.enabled.checked;
    const time = elements.time.value.slice(0, 5);
    // Satır sonları bildirimde boşluğa çevrilir.
    const text = elements.text.value.replace(/\s+/g, ' ').trim() || DEFAULT_TEXT;
    if (enabled && !TIME_PATTERN.test(time)) {
      notify('Lütfen hatırlatma saatini seçin', 'error');
      elements.time.focus();
      return;
    }
    if (!enabled && !activeReminder(current.groupId)) {
      current.api.close();
      return;
    }
    const button = current.content.querySelector('.ok-reminder-submit');
    current.saving = true;
    button.disabled = true;
    const result = await bridge().set({
      groupId: current.groupId, groupName: current.groupName, enabled, time, text
    });
    current.saving = false;
    button.disabled = false;
    if (result) status = result;
    renderButton();
    if (!result) {
      notify('Hatırlatma kaydedilemedi. Lütfen tekrar deneyin.', 'error');
      return;
    }
    if (result.reason === 'permission') {
      notify(PERMISSION_MESSAGE, 'error');
      return;
    }
    if (enabled) writePref(current.groupId, time, text);
    notify(enabled ? `Hatırlatma her gün ${time} için kuruldu` : 'Hatırlatma kapatıldı', 'success');
    current.api.close();
  }

  function openSheet() {
    if (!bridge() || !window.RoTaKipBottomSheet || !groupId() || !isMember()) return;
    if (sheet) sheet.api.close();
    const content = document.createElement('div');
    content.className = 'ok-reminder-sheet';
    content.innerHTML = sheetHtml();
    const api = window.RoTaKipBottomSheet.open({
      title: 'Alışkanlık hatırlatması',
      className: 'ok-sheet',
      content,
      onClose: () => {
        if (sheet && sheet.api === api) sheet = null;
      }
    });
    sheet = { api, content, groupId: groupId(), groupName: window.currentGroupData?.groupName || '', saving: false };
    const form = content.querySelector('form');
    const values = initialValues(sheet.groupId);
    form.elements.enabled.checked = values.enabled;
    form.elements.time.value = values.time;
    form.elements.text.value = values.text;
    form.addEventListener('submit', submit);
    form.addEventListener('input', renderForm);
    content.querySelector('[data-reminder-exact]').addEventListener('click', () => {
      window.RoTaKipPrayerWidget?.openExactAlarmSettings();
    });
    content.querySelector('[data-reminder-help]').addEventListener('click', () => {
      api.close();
      window.navigateRoTaKip?.('/tesbihat?bildirimler=sorun-giderme');
    });
    renderForm();
  }

  // Kapak yeniden kurulabildiği için olay belgeden dinlenir.
  document.addEventListener('click', event => {
    if (event.target.closest?.('#okumalarReminderButton')) openSheet();
  });
  window.addEventListener('rotakip:group-context-ready', () => void load());
  window.addEventListener('rotakip:auth-changed', () => {
    if (sheet) sheet.api.close();
    void load();
  });
  // Saat ya da metin başka cihazda değiştiyse (native-app.js telefona uygular) ve izin ekranından dönünce.
  window.addEventListener('rotakip:habit-reminders-changed', () => void load());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && document.getElementById('okumalarReminderButton')) void load();
  });

  window.RoTaKipReminder = Object.freeze({ load, open: openSheet });
})();

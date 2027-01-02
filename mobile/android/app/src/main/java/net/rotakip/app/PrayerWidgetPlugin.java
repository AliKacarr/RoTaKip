package net.rotakip.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

// Namaz vakti ana ekran aracının site köprüsü (native-app.js → window.RoTaKipPrayerWidget):
// - save: Tesbihat sayfası vakitleri yükleyince seçili konum ve 31 günlük vakitler buraya verilir; araç bu
//   kayıttan çizilir, konum sitede değişince araç da değişir.
// - status / pin: Tesbihat › Ana ekran araçları ve Kitaplık › Kitap kısayolları; pin, başlatıcının
//   "Ana ekrana ekle" penceresini açar (Android 8+, başlatıcı destekliyorsa).
// - statusBar / setStatusBar: "Bildirim çubuğu" ayarı (PrayerStatusBar); açarken Android 13+'da bildirim izni istenir.
// - alerts / setAlert / previewSound: vakit uyarıları (PrayerAlerts); açarken de bildirim izni istenir.
// - pickSound / removeSound: cihazdan uyarı sesi ekleme (dosya seçici) ve eklenen sesi silme.
// - exactAlarm / openExactAlarmSettings: uyarıların tam vaktinde gelmesi için kesin alarm izni (Android 12+).
// - health / openHealthSetting: Bildirim ayarları › Sorun giderme (NotificationHealth): pil, ses, kanallar…
// - habitAccount / habitRefresh: "Alışkanlıklarım" aracı (HabitWidget*). Hesap değişince (çıkış dahil) aracın
//   anahtarları silinir; uygulamada çetele kaydedilince araç tazelenir. pin({ size: 'aliskanlik', groupId?, groupName? })
//   aracı sabitler (grup verilmezse ayar ekranında seçilir).
// - zikirmatik / saveZikirmatik: Zikirmatik aracıyla uygulamadaki Zikirmatik'in ortak sayacı (ZikirmatikWidgetData).
//   Site her değişiklikte kaydın tamamını yazar, ekran açılınca okur (tesbihat-zikirmatik.js).
// Bunlar Tesbihat › Bildirim ayarları sayfasından (tesbihat-settings.js), Zikirmatik'ten ve grup sayfasından çağrılır.
@CapacitorPlugin(
    name = "PrayerWidget",
    permissions = { @Permission(strings = { "android.permission.POST_NOTIFICATIONS" }, alias = PrayerWidgetPlugin.NOTIFICATIONS) }
)
public class PrayerWidgetPlugin extends Plugin {

    static final String NOTIFICATIONS = "notifications";

    @PluginMethod
    public void save(PluginCall call) {
        JSObject location = call.getObject("location");
        JSArray times = call.getArray("times");
        if (!PrayerWidgetData.save(getContext(), location, times)) {
            call.reject("Geçersiz namaz vakti verisi");
            return;
        }
        PrayerWidgetRenderer.updateAll(getContext(), false);
        JSObject result = new JSObject();
        result.put("widgets", PrayerWidgetRenderer.hasWidgets(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void status(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        JSObject result = new JSObject();
        result.put("canPin", canPin(manager));
        result.put("square", manager.getAppWidgetIds(new ComponentName(getContext(), PrayerWidgetProvider.class)).length);
        result.put("wide", manager.getAppWidgetIds(new ComponentName(getContext(), PrayerWidgetWideProvider.class)).length);
        // Alanın varlığı sitede "Sayaç ekle" düğmesini açar (eski derlemelerde gizli kalır).
        result.put("mini", manager.getAppWidgetIds(new ComponentName(getContext(), PrayerWidgetMiniProvider.class)).length);
        // Alanın varlığı sitede "Tesbihat kısayolu" düğmesini açar (bu alanı bilmeyen eski derlemelerde gizli kalır).
        // Değeri ana ekrana eklenmiş kısayol sayısıdır (TesbihatShortcut, BookShortcut).
        result.put("shortcut", TesbihatShortcut.pinnedCount(getContext()));
        // Kısayol kartında Kitaplık'tan kitap seçilebilir (BookShortcut).
        result.put("bookShortcut", true);
        // Xiaomi/POCO ana ekranı siteden gelen ikonun kenar payını kesmez; site kapağı ona göre büyük çizer
        // (shared/book-shortcut.js). Bu alan yoksa site telefonun markasına bakar.
        result.put("fullShortcutIcon", WidgetCellAlignment.isXiaomiLauncher(getContext()));
        // Alanın varlığı sitede Tefekkür araçları düğmelerini açar (Bir Ayet / Hadis / Vecize / Karışık).
        result.put("tefekkur", TefekkurWidgetRenderer.count(getContext()));
        // Alanın varlığı sitede "Alışkanlıklarım" aracı düğmelerini açar.
        result.put("habit", HabitWidgetRenderer.widgetIds(getContext()).length);
        // Alanın varlığı sitede Zikirmatik aracı düğmelerini açar.
        result.put("zikirmatik", ZikirmatikWidgetRenderer.widgetIds(getContext()).length);
        // Alanın varlığı sitede 1x1 Zikirmatik düğmesini açar (eski derlemeler yalnız 2x2 ekleyebilir).
        result.put("zikirmatikMini", ZikirmatikWidgetRenderer.widgetIds(getContext(), ZikirmatikWidgetMiniProvider.class).length);
        call.resolve(result);
    }

    // size: "kare" (2x2) | "serit" (4x1) | "sayac" (1x1 vakit sayacı) | "tesbihat" (Tesbihat kısayolu; araç değil) |
    // "kitap" (Kitaplık'taki kitabın kısayolu: slug, title, icon = base64 PNG) |
    // "ayet" | "hadis" | "vecize" | "karisik" (4x2 Tefekkür araçları; sabitlenince tema ekranı açılır) |
    // "zikirmatik" (2x2 Zikirmatik aracı) | "zikirmatik-mini" (1x1) | "aliskanlik" (Alışkanlıklarım).
    // requested=false ise başlatıcı sabitlemeyi desteklemiyordur.
    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        boolean requested = false;
        if ("tesbihat".equals(call.getString("size"))) {
            // Araç değil gerçek kısayol (TesbihatShortcut): uygulama ikonu gibi durur, klasöre konabilir.
            requested = TesbihatShortcut.requestPin(getContext());
        } else if ("kitap".equals(call.getString("size"))) {
            requested = BookShortcut.requestPin(getContext(), call.getString("slug"), call.getString("title"), call.getString("icon"));
        } else if ("aliskanlik".equals(call.getString("size")) && canPin(manager)) {
            // Sabitlenince HabitWidgetProvider grubu yazar ve grup + tema ekranını açar.
            Intent pinned = new Intent(getContext(), HabitWidgetProvider.class)
                .setAction(HabitWidgetProvider.ACTION_PINNED)
                .putExtra(HabitWidgetRenderer.EXTRA_GROUP, call.getString("groupId", ""))
                .putExtra(HabitWidgetProvider.EXTRA_GROUP_NAME, call.getString("groupName", ""));
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent callback = PendingIntent.getBroadcast(getContext(), 2, pinned, flags);
            requested = manager.requestPinAppWidget(new ComponentName(getContext(), HabitWidgetProvider.class), null, callback);
        } else if (canPin(manager)) {
            String size = call.getString("size");
            Class<?> tefekkur = TefekkurWidgetRenderer.providerFor(size);
            Class<?> provider = tefekkur != null ? tefekkur
                : "zikirmatik".equals(size) ? ZikirmatikWidgetProvider.class
                : "zikirmatik-mini".equals(size) ? ZikirmatikWidgetMiniProvider.class
                : "serit".equals(size) ? PrayerWidgetWideProvider.class
                : "sayac".equals(size) ? PrayerWidgetMiniProvider.class : PrayerWidgetProvider.class;
            // Sabitleme onaylanınca sistem bu yayını aracın kimliğiyle (EXTRA_APPWIDGET_ID) gönderir; alıcı tema
            // ekranını açar. Kimliğin eklenebilmesi için PendingIntent değiştirilebilir olmalıdır (hedefi açıkça
            // belirtildiği için başkası yönlendiremez).
            Intent pinned = new Intent(getContext(), PrayerWidgetProvider.class).setAction(PrayerWidgetProvider.ACTION_PINNED);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent callback = PendingIntent.getBroadcast(getContext(), 1, pinned, flags);
            requested = manager.requestPinAppWidget(new ComponentName(getContext(), provider), null, callback);
        }
        JSObject result = new JSObject();
        result.put("requested", requested);
        call.resolve(result);
    }

    // { accountId | null }: uygulamadaki hesap. Değiştiyse önceki hesabın araç anahtarları silinir.
    @PluginMethod
    public void habitAccount(PluginCall call) {
        if (HabitWidgetData.setAccount(getContext(), call.getString("accountId"))) {
            HabitWidgetRenderer.refreshInBackground(getContext(), null, null);
        }
        // Uygulama her açılışta hesabı bildirir: telefonun sildiği hatırlatma alarmı da burada yeniden kurulur.
        HabitReminders.schedule(getContext());
        call.resolve();
    }

    // { groupId? }: uygulamada çetele kaydedildi; o grubu gösteren araç ve hatırlatma sunucudan tazelenir.
    @PluginMethod
    public void habitRefresh(PluginCall call) {
        if (!HabitWidgetRenderer.groups(getContext()).isEmpty()) {
            String groupId = call.getString("groupId");
            HabitWidgetRenderer.refreshInBackground(getContext(), null, groupId == null || groupId.isEmpty() ? null : groupId);
        }
        call.resolve();
    }

    // → { groups: { <groupId>: { time, text } } (açık olanlar), exact, canNotify, reason? }.
    @PluginMethod
    public void habitReminders(PluginCall call) {
        call.resolve(remindersResult(null));
    }

    // { groupId, groupName?, enabled, time: "21:00", text } → habitReminders biçimi. Açarken izin yoksa istenir;
    // verilmezse kaydedilmez ve reason: "permission" döner.
    @PluginMethod
    public void setHabitReminder(PluginCall call) {
        String groupId = call.getString("groupId");
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        if (!HabitReminders.isValidGroup(groupId) || (enabled && !HabitReminders.isValidTime(call.getString("time")))) {
            call.reject("Geçersiz hatırlatma");
            return;
        }
        if (!enabled) {
            HabitReminders.remove(getContext(), groupId);
            call.resolve(remindersResult(null));
            return;
        }
        if (needsNotificationPermission()) {
            requestPermissionForAlias(NOTIFICATIONS, call, "notificationPermissionResult");
            return;
        }
        applyHabitReminder(call);
    }

    private void applyHabitReminder(PluginCall call) {
        if (!PrayerStatusBar.canNotify(getContext())) {
            call.resolve(remindersResult("permission"));
            return;
        }
        String groupId = call.getString("groupId");
        HabitReminders.set(getContext(), groupId, call.getString("groupName"), call.getString("time"), call.getString("text"));
        // Oturum elimizdeyken grubun anahtarı alınır ve günün durumu çekilir: hatırlatma anında internet olmayabilir.
        HabitWidgetRenderer.refreshInBackground(getContext(), null, groupId);
        call.resolve(remindersResult(null));
    }

    // { groups: { <groupId>: { time, text } } }: saat ve metin hesaba eşitlenir (account-sync.js). Başka cihazda
    // değiştirilenler yalnız bu telefonda zaten açık olan hatırlatmalara uygulanır.
    @PluginMethod
    public void syncHabitReminders(PluginCall call) {
        JSObject groups = call.getObject("groups", new JSObject());
        org.json.JSONObject current = HabitReminders.list(getContext());
        for (String groupId : HabitReminders.groups(getContext())) {
            org.json.JSONObject next = groups.optJSONObject(groupId);
            org.json.JSONObject previous = current.optJSONObject(groupId);
            if (next == null || previous == null || !HabitReminders.isValidTime(next.optString("time"))) continue;
            if (next.optString("time").equals(previous.optString("time"))
                && next.optString("text").trim().equals(previous.optString("text"))) continue;
            HabitReminders.set(getContext(), groupId, null, next.optString("time"), next.optString("text"));
        }
        call.resolve();
    }

    private JSObject remindersResult(String reason) {
        JSObject result = new JSObject();
        result.put("groups", HabitReminders.list(getContext()));
        result.put("exact", PrayerWidgetRenderer.canScheduleExact(getContext()));
        result.put("canNotify", PrayerStatusBar.canNotify(getContext()));
        if (reason != null) result.put("reason", reason);
        return result;
    }

    // → { state: JSON metni | null (hiç yazılmamış), fromApp }. state null ise site kendi kaydını yazar;
    // fromApp false ise kayıt yalnız araçta sayılarak oluşmuştur, site kendi sayacıyla toplar.
    @PluginMethod
    public void zikirmatik(PluginCall call) {
        JSObject result = new JSObject();
        String state = ZikirmatikWidgetData.rawState(getContext());
        result.put("state", state == null ? JSObject.NULL : state);
        result.put("fromApp", ZikirmatikWidgetData.fromApp(getContext()));
        call.resolve(result);
    }

    // { state: JSON metni (sitedeki localStorage kaydı) }: ortak sayaç yazılır, araçlar yeniden çizilir.
    @PluginMethod
    public void saveZikirmatik(PluginCall call) {
        String state = call.getString("state");
        if (!ZikirmatikWidgetData.saveRaw(getContext(), state)) {
            call.reject("Geçersiz zikirmatik verisi");
            return;
        }
        ZikirmatikWidgetRenderer.updateAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void statusBar(PluginCall call) {
        call.resolve(statusBarResult(null));
    }

    // { enabled, theme? }. Açarken izin yoksa istenir; verilmezse { enabled: false, reason: "permission" }.
    @PluginMethod
    public void setStatusBar(PluginCall call) {
        String theme = call.getString("theme");
        if (theme != null) PrayerStatusBar.setTheme(getContext(), theme);
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enabled", PrayerStatusBar.isEnabled(getContext())));
        if (!enable) {
            PrayerStatusBar.setEnabled(getContext(), false);
            PrayerWidgetRenderer.updateAll(getContext(), false);
            call.resolve(statusBarResult(null));
            return;
        }
        if (needsNotificationPermission()) {
            requestPermissionForAlias(NOTIFICATIONS, call, "notificationPermissionResult");
            return;
        }
        enableStatusBar(call);
    }

    private boolean needsNotificationPermission() {
        return Build.VERSION.SDK_INT >= 33 && getPermissionState(NOTIFICATIONS) != PermissionState.GRANTED;
    }

    // setStatusBar, setAlert ve setHabitReminder açarken izin istendiyse buraya döner.
    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        boolean granted = getPermissionState(NOTIFICATIONS) == PermissionState.GRANTED;
        if ("setAlert".equals(call.getMethodName())) {
            if (granted) applyAlert(call);
            else call.resolve(alertsResult("permission"));
            return;
        }
        if ("setHabitReminder".equals(call.getMethodName())) {
            if (granted) applyHabitReminder(call);
            else call.resolve(remindersResult("permission"));
            return;
        }
        if (granted) enableStatusBar(call);
        else call.resolve(statusBarResult("permission"));
    }

    private void enableStatusBar(PluginCall call) {
        // Uygulamanın bildirimleri ayarlardan kapatılmışsa (Android 12 ve öncesi dahil) açılamaz.
        if (!PrayerStatusBar.canNotify(getContext())) {
            call.resolve(statusBarResult("permission"));
            return;
        }
        PrayerStatusBar.setEnabled(getContext(), true);
        // Elde vakit yoksa arka planda indirilir; bildirim hemen çizilir.
        PrayerWidgetRenderer.refreshInBackground(getContext(), null);
        call.resolve(statusBarResult(null));
    }

    private JSObject statusBarResult(String reason) {
        JSObject result = new JSObject();
        result.put("enabled", PrayerStatusBar.isEnabled(getContext()));
        result.put("theme", PrayerStatusBar.theme(getContext()));
        if (reason != null) result.put("reason", reason);
        return result;
    }

    @PluginMethod
    public void alerts(PluginCall call) {
        call.resolve(alertsResult(null));
    }

    // { kind: "once" | "vakit", vakit: "imsak"…"yatsi", enabled?, minutes?, sound? }
    @PluginMethod
    public void setAlert(PluginCall call) {
        String kind = call.getString("kind");
        int index = vakitIndex(call.getString("vakit"));
        if (!PrayerAlerts.isKind(kind) || index < 0) {
            call.reject("Geçersiz uyarı");
            return;
        }
        if (Boolean.TRUE.equals(call.getBoolean("enabled")) && needsNotificationPermission()) {
            requestPermissionForAlias(NOTIFICATIONS, call, "notificationPermissionResult");
            return;
        }
        applyAlert(call);
    }

    private void applyAlert(PluginCall call) {
        String kind = call.getString("kind");
        int index = vakitIndex(call.getString("vakit"));
        Boolean enabled = call.getBoolean("enabled");
        if (Boolean.TRUE.equals(enabled) && !PrayerStatusBar.canNotify(getContext())) {
            call.resolve(alertsResult("permission"));
            return;
        }
        Integer minutes = call.getInt("minutes");
        PrayerAlerts.update(getContext(), kind, index, enabled, minutes == null ? -1 : minutes, call.getString("sound"));
        // Elde vakit yoksa indirilir; uyarılar her durumda yeniden kurulur.
        PrayerWidgetRenderer.refreshInBackground(getContext(), null);
        call.resolve(alertsResult(null));
    }

    @PluginMethod
    public void previewSound(PluginCall call) {
        PrayerAlerts.preview(getContext(), call.getString("sound"));
        call.resolve();
    }

    // Dosya seçiciyle cihazdan ses ekler. Sonuç alerts() biçimindedir; eklendiyse "added" yeni sesin anahtarı,
    // vazgeçildiyse "cancelled": true, olmadıysa "reason": "limit" | "too-large" | "invalid".
    @PluginMethod
    public void pickSound(PluginCall call) {
        if (PrayerAlerts.customSounds(getContext()).size() >= PrayerAlerts.MAX_CUSTOM_SOUNDS) {
            call.resolve(alertsResult("limit"));
            return;
        }
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
            .setType("audio/*")
            .addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(call, Intent.createChooser(intent, "Uyarı sesi seçin"), "pickSoundResult");
        } catch (Exception error) {
            call.resolve(alertsResult("invalid"));
        }
    }

    @ActivityCallback
    private void pickSoundResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            JSObject cancelled = alertsResult(null);
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        Context context = getContext().getApplicationContext();
        // Kopyalama birkaç MB sürebilir: ana iş parçacığı bekletilmez.
        new Thread(() -> {
            String reason = null;
            String added = null;
            try {
                added = importSound(context, uri);
            } catch (TooLargeException error) {
                reason = "too-large";
            } catch (Exception error) {
                reason = "invalid";
            }
            JSObject response = alertsResult(reason);
            if (added != null) response.put("added", added);
            call.resolve(response);
        }, "rotakip-alert-sound").start();
    }

    private static final long MAX_SOUND_BYTES = 15L * 1024 * 1024;

    private static final class TooLargeException extends Exception {}

    // Seçilen dosyayı files/alert-sounds'a kopyalar, çalınabildiğini denetler ve listeye ekler.
    private static String importSound(Context context, Uri uri) throws Exception {
        String name = displayName(context, uri);
        String extension = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0 && name.length() - dot <= 6) {
            extension = name.substring(dot).toLowerCase(java.util.Locale.ROOT).replaceAll("[^a-z0-9.]", "");
            name = name.substring(0, dot);
        }
        String label = name.trim().isEmpty() ? "Özel ses" : name.trim();
        if (label.length() > 40) label = label.substring(0, 40).trim();
        File dir = PrayerAlerts.customDir(context);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("klasör");
        String fileName = PrayerAlerts.CUSTOM_PREFIX + System.currentTimeMillis() + extension;
        File target = new File(dir, fileName);
        long total = 0;
        try (InputStream in = context.getContentResolver().openInputStream(uri);
             OutputStream out = new FileOutputStream(target)) {
            if (in == null) throw new IllegalStateException("okunamadı");
            byte[] buffer = new byte[16 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > MAX_SOUND_BYTES) throw new TooLargeException();
                out.write(buffer, 0, read);
            }
        } catch (Exception error) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            throw error;
        }
        if (total == 0 || !isPlayableAudio(target)) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            throw new IllegalStateException("ses değil");
        }
        return PrayerAlerts.addCustomSound(context, label, fileName);
    }

    private static String displayName(Context context, Uri uri) {
        try (Cursor cursor = context.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
        } catch (Exception error) {
            // Ad alınamazsa varsayılan ad kullanılır.
        }
        String last = uri.getLastPathSegment();
        return last == null ? "" : last;
    }

    private static boolean isPlayableAudio(File file) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(file.getAbsolutePath());
            String audio = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO);
            String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            return "yes".equals(audio) || (duration != null && Long.parseLong(duration) > 0);
        } catch (Exception error) {
            return false;
        } finally {
            try {
                retriever.release();
            } catch (Exception error) {
                // Zaten bırakılmış.
            }
        }
    }

    // { sound }: cihazdan eklenen sesi siler. Onu kullanan uyarılar telefonun bildirim sesine döner.
    @PluginMethod
    public void removeSound(PluginCall call) {
        boolean removed = PrayerAlerts.removeCustomSound(getContext(), call.getString("sound"));
        if (removed) PrayerWidgetRenderer.refreshInBackground(getContext(), null);
        call.resolve(alertsResult(null));
    }

    @PluginMethod
    public void exactAlarm(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", PrayerWidgetRenderer.canScheduleExact(getContext()));
        call.resolve(result);
    }

    // Android 12+: "Alarm ve hatırlatıcılar" izin ekranı. Kullanıcı dönünce sayfa exactAlarm ile yeniden sorar.
    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Uri uri = Uri.parse("package:" + getContext().getPackageName());
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, uri));
            } catch (Exception error) {
                getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri));
            }
        }
        call.resolve();
    }

    // Sorun giderme sayfası (tesbihat-health.js): NotificationHealth.check. Okurken sıradaki vakit uyarısı da
    // yeniden kurulur (alarm bir sebeple silinmişse sayfayı açmak onu geri getirir).
    @PluginMethod
    public void health(PluginCall call) {
        PrayerAlerts.schedule(getContext());
        HabitReminders.schedule(getContext());
        try {
            call.resolve(JSObject.fromJSONObject(NotificationHealth.check(getContext())));
        } catch (Exception error) {
            call.resolve(new JSObject());
        }
    }

    // { target: notifications | channel | exact | battery | autostart | sound | dnd, channel? } → { opened }.
    @PluginMethod
    public void openHealthSetting(PluginCall call) {
        Activity activity = getActivity();
        String target = call.getString("target");
        String channel = call.getString("channel");
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            result.put("opened", NotificationHealth.open(activity, target, channel));
            call.resolve(result);
        });
    }

    private static int vakitIndex(String vakit) {
        for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
            if (PrayerWidgetData.KEYS[i].equals(vakit)) return i;
        }
        return -1;
    }

    private JSObject alertsResult(String reason) {
        JSObject result;
        try {
            result = JSObject.fromJSONObject(PrayerAlerts.settings(getContext()));
        } catch (Exception error) {
            result = new JSObject();
        }
        result.put("exact", PrayerWidgetRenderer.canScheduleExact(getContext()));
        result.put("canNotify", PrayerStatusBar.canNotify(getContext()));
        if (reason != null) result.put("reason", reason);
        return result;
    }

    private static boolean canPin(AppWidgetManager manager) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.isRequestPinAppWidgetSupported();
    }
}

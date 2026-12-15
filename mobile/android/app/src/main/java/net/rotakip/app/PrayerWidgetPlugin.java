package net.rotakip.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

// Namaz vakti ana ekran aracının site köprüsü (native-app.js → window.RoTaKipPrayerWidget):
// - save: Tesbihat sayfası vakitleri yükleyince seçili konum ve 31 günlük vakitler buraya verilir; araç bu
//   kayıttan çizilir, konum sitede değişince araç da değişir.
// - status / pin: Tesbihat › Bildirimler panelindeki "Ana ekran aracı" bölümü; pin, başlatıcının
//   "Ana ekrana ekle" penceresini açar (Android 8+, başlatıcı destekliyorsa).
// - statusBar / setStatusBar: "Bildirim çubuğu" ayarı (PrayerStatusBar); açarken Android 13+'da bildirim izni istenir.
// - alerts / setAlert / previewSound: vakit uyarıları (PrayerAlerts); açarken de bildirim izni istenir.
// - exactAlarm / openExactAlarmSettings: uyarıların tam vaktinde gelmesi için kesin alarm izni (Android 12+).
// Bunlar Tesbihat › Bildirim ayarları sayfasından (tesbihat-settings.js) çağrılır.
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
        call.resolve(result);
    }

    // size: "kare" (2x2) | "serit" (4x1). requested=false ise başlatıcı sabitlemeyi desteklemiyordur.
    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        boolean requested = false;
        if (canPin(manager)) {
            Class<?> provider = "serit".equals(call.getString("size")) ? PrayerWidgetWideProvider.class : PrayerWidgetProvider.class;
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

    // setStatusBar ve setAlert açarken izin istendiyse buraya döner.
    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        boolean granted = getPermissionState(NOTIFICATIONS) == PermissionState.GRANTED;
        if ("setAlert".equals(call.getMethodName())) {
            if (granted) applyAlert(call);
            else call.resolve(alertsResult("permission"));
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

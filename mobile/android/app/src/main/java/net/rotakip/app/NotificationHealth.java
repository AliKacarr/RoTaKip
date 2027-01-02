package net.rotakip.app;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.usage.UsageStatsManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

// Tesbihat › Bildirim ayarları › Sorun giderme (tesbihat-health.js): bildirimlerin gelmesini engelleyebilecek
// telefon ayarlarını okur ve her birinin ayar ekranını açar. Yalnız okur; hiçbir ayarı kendisi değiştirmez.
// - Pil: "Kısıtlanmış" arka plan (Android 9+) ve kısıtlı bekleme grubu (Android 11+) alarmları durdurur;
//   pil iyileştirmesi açıksa bazı markalar (Xiaomi, Oppo, Huawei…) uygulamayı kapatıp alarmlarını siler.
//   Play kuralları nedeniyle REQUEST_IGNORE_BATTERY_OPTIMIZATIONS istenmez: uygulamanın pil ekranı, pil
//   iyileştirmesi listesi ya da uygulama bilgisi açılır (openBattery).
// - Otomatik başlatma: bazı markaların ayrı ekranı vardır; durumu okunamaz, yalnız ekran açılır.
// - Ses: zil modu, bildirim ses seviyesi ve Rahatsız Etmeyin.
// - Kanallar: kullanıcı Android ayarlarından tek bir uyarı sesinin, günlük hatırlatmaların ya da bildirim
//   çubuğunun kanalını kapatmış (ya da sessize almış) olabilir.
final class NotificationHealth {

    // native-notifications.js CHANNEL_ID (Capacitor LocalNotifications kanalı).
    private static final String DAILY_CHANNEL_ID = "gunluk-hatirlatmalar";
    // UsageStatsManager.STANDBY_BUCKET_RESTRICTED (Android 11+).
    private static final int STANDBY_BUCKET_RESTRICTED = 45;

    // Markaya özel "Otomatik başlatma" ekranları; ilk açılabilen kullanılır.
    private static final String[][] AUTOSTART_SCREENS = {
        { "xiaomi|redmi|poco", "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity" },
        { "huawei|honor", "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity" },
        { "huawei|honor", "com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity" },
        { "oppo|realme|oneplus", "com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity" },
        { "oppo|realme|oneplus", "com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity" },
        { "oppo|realme|oneplus", "com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity" },
        { "vivo|iqoo", "com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity" },
        { "vivo|iqoo", "com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity" }
    };

    private NotificationHealth() {}

    private static String brand() {
        return (Build.MANUFACTURER == null ? "" : Build.MANUFACTURER).toLowerCase(Locale.ROOT).trim();
    }

    private static boolean brandMatches(String pattern) {
        String brand = brand();
        for (String name : pattern.split("\\|")) {
            if (brand.contains(name)) return true;
        }
        return false;
    }

    static boolean hasAutostartScreen() {
        for (String[] screen : AUTOSTART_SCREENS) {
            if (brandMatches(screen[0])) return true;
        }
        return false;
    }

    static JSONObject check(Context context) {
        Context app = context.getApplicationContext();
        JSONObject result = new JSONObject();
        try {
            result.put("notifications", NotificationManagerCompat.from(app).areNotificationsEnabled());
            result.put("exact", PrayerWidgetRenderer.canScheduleExact(app));

            PowerManager power = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
            boolean optimized = power != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && !power.isIgnoringBatteryOptimizations(app.getPackageName());
            result.put("batteryOptimized", optimized);
            result.put("backgroundRestricted", isBackgroundRestricted(app));
            result.put("autostart", hasAutostartScreen());
            result.put("manufacturer", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER);

            AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) {
                int mode = audio.getRingerMode();
                result.put("ringerMode", mode == AudioManager.RINGER_MODE_SILENT ? "silent"
                    : mode == AudioManager.RINGER_MODE_VIBRATE ? "vibrate" : "normal");
                result.put("volume", audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION));
                result.put("volumeMax", audio.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION));
            }
            NotificationManager manager = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            result.put("dnd", manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && manager.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL);

            boolean alertSound = false;
            for (PrayerAlerts.Sound sound : PrayerAlerts.enabledSounds(app)) {
                if (PrayerAlerts.makesSound(sound)) alertSound = true;
            }
            result.put("alertsEnabled", PrayerAlerts.anyEnabled(app));
            result.put("alertSound", alertSound);
            result.put("habitReminders", HabitReminders.any(app));
            result.put("statusBar", PrayerStatusBar.isEnabled(app));
            result.put("channels", channels(app, manager));

            JSONObject next = PrayerAlerts.nextAlert(app);
            if (next != null) result.put("nextAlert", next);
            result.put("timesDays", PrayerWidgetData.daysLeft(app, System.currentTimeMillis()));
            result.put("location", PrayerWidgetData.locationName(app));
        } catch (Exception error) {
            // JSONObject.put yalnız geçersiz sayıda hata verir.
        }
        return result;
    }

    private static boolean isBackgroundRestricted(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            ActivityManager activity = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            if (activity != null && activity.isBackgroundRestricted()) return true;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            UsageStatsManager usage = (UsageStatsManager) context.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usage != null && usage.getAppStandbyBucket() >= STANDBY_BUCKET_RESTRICTED) return true;
        }
        return false;
    }

    // Kullanılan kanallar: { id, name, kind: alert | daily | habit | statusbar, blocked, silent }. Henüz hiç bildirim
    // gösterilmediği için açılmamış kanal listede olmaz (kapatılmış olamaz).
    private static JSONArray channels(Context context, NotificationManager manager) throws Exception {
        JSONArray list = new JSONArray();
        if (manager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return list;
        boolean groupBlocked = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            NotificationChannelGroup group = manager.getNotificationChannelGroup(PrayerAlerts.channelGroupId());
            groupBlocked = group != null && group.isBlocked();
        }
        for (PrayerAlerts.Sound sound : PrayerAlerts.enabledSounds(context)) {
            NotificationChannel channel = manager.getNotificationChannel(PrayerAlerts.channelId(sound));
            if (channel == null) continue;
            list.put(channel(channel, "alert", groupBlocked, PrayerAlerts.makesSound(sound)));
        }
        NotificationChannel daily = manager.getNotificationChannel(DAILY_CHANNEL_ID);
        if (daily != null) list.put(channel(daily, "daily", false, true));
        if (HabitReminders.any(context)) {
            NotificationChannel habit = manager.getNotificationChannel(HabitReminders.CHANNEL_ID);
            if (habit != null) list.put(channel(habit, "habit", false, true));
        }
        if (PrayerStatusBar.isEnabled(context)) {
            NotificationChannel bar = manager.getNotificationChannel(PrayerStatusBar.CHANNEL_ID);
            if (bar != null) list.put(channel(bar, "statusbar", false, false));
        }
        return list;
    }

    private static JSONObject channel(NotificationChannel channel, String kind, boolean groupBlocked, boolean needsSound)
        throws Exception {
        int importance = channel.getImportance();
        boolean blocked = groupBlocked || importance == NotificationManager.IMPORTANCE_NONE;
        return new JSONObject()
            .put("id", channel.getId())
            .put("name", String.valueOf(channel.getName()))
            .put("kind", kind)
            .put("blocked", blocked)
            // Önemi DEFAULT'un altına indirilen kanal sessiz gelir (ses çalmaz).
            .put("silent", !blocked && needsSound && importance < NotificationManager.IMPORTANCE_DEFAULT);
    }

    // target: notifications | channel | exact | battery | autostart | sound | dnd. Açılabildiyse true.
    static boolean open(Activity activity, String target, String channelId) {
        if (activity == null || target == null) return false;
        String pkg = activity.getPackageName();
        Uri packageUri = Uri.parse("package:" + pkg);
        switch (target) {
            case "notifications":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && start(activity, new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, pkg))) return true;
                return start(activity, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri));
            case "channel":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && channelId != null
                    && start(activity, new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                        .putExtra(Settings.EXTRA_CHANNEL_ID, channelId))) return true;
                return open(activity, "notifications", null);
            case "exact":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && start(activity, new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, packageUri))) return true;
                return start(activity, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri));
            case "autostart":
                for (String[] screen : AUTOSTART_SCREENS) {
                    if (!brandMatches(screen[0])) continue;
                    Intent intent = new Intent().setComponent(new ComponentName(screen[1], screen[2]));
                    if (start(activity, intent)) return true;
                }
                return start(activity, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri));
            case "sound":
                return start(activity, new Intent(Settings.ACTION_SOUND_SETTINGS));
            case "dnd":
                return start(activity, new Intent("android.settings.ZEN_MODE_SETTINGS"))
                    || start(activity, new Intent(Settings.ACTION_SOUND_SETTINGS));
            case "battery":
            default:
                return openBattery(activity, packageUri);
        }
    }

    // Pil ayarı, kullanıcıya en az adım bırakan ekrandan başlayarak:
    // 1) Android 12+: uygulamanın kendi pil ekranı ("Kısıtlanmamış / Optimize edilmiş / Kısıtlanmış" tek dokunuş;
    //    arka plan kısıtı da burada kalkar). Eylem belgelenmemiştir; olmayan telefonda sıradakine geçilir.
    // 2) Arka plan kısıtı yoksa pil iyileştirmesi listesi (ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS izin
    //    gerektirmez; Play'in kısıtladığı REQUEST_IGNORE_BATTERY_OPTIMIZATIONS kullanılmaz).
    // 3) Uygulama bilgisi › Pil (her markada var).
    // Xiaomi/Redmi/Poco'da asıl ayar uygulama bilgisindeki "Pil tasarrufu"dur: doğrudan o açılır.
    private static boolean openBattery(Activity activity, Uri packageUri) {
        Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri);
        if (brandMatches("xiaomi|redmi|poco")) return start(activity, details);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && start(activity, new Intent("android.settings.VIEW_ADVANCED_POWER_USAGE_DETAIL", packageUri))) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !isBackgroundRestricted(activity)
            && start(activity, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))) return true;
        return start(activity, details);
    }

    private static boolean start(Activity activity, Intent intent) {
        try {
            activity.startActivity(intent);
            return true;
        } catch (Exception error) {
            // Ekran bu telefonda yok ya da dışa kapalı.
            return false;
        }
    }
}

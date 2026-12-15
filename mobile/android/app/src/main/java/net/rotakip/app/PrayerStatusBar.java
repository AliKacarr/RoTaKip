package net.rotakip.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

// Bildirim çubuğunda namaz vakitleri: sürekli duran, sessiz bir bildirim. Kapalı hali Android'in standart bildirimi:
// başlık satırında "Elazığ • Öğle:12:23 • 1:37:22" (geri sayımı sistem sayar), altında "1 saat 37 dk kaldı.";
// bu yazı her dakika yenilenir (uyandırmayan dakika alarmı). Açılınca şehir, hicri tarih, "Öğlene 1:37:49" ve
// altı vakit. Veri ve vakit geçişi alarmı ana ekran aracıyla ortaktır
// (PrayerWidgetData, PrayerWidgetRenderer.updateAll). Açma/kapama ve tema Tesbihat › Bildirimler panelindedir
// (PrayerWidgetPlugin.setStatusBar).
final class PrayerStatusBar {

    static final String[] THEMES = { "seffaf", "beyaz", "siyah" };

    private static final String PREFS = "rotakip_prayer_status_bar";
    private static final String CHANNEL_ID = "prayer_times_bar";
    private static final int NOTIFICATION_ID = 7300;
    // "… dk kaldı." yazısını dakikada bir yeniler; PrayerWidgetReceiver karşılar.
    static final String ACTION_MINUTE = "net.rotakip.app.PRAYER_STATUS_BAR_MINUTE";
    private static final String[] HIJRI_MONTHS = {
        "Muharrem", "Safer", "Rebiülevvel", "Rebiülahir", "Cemaziyelevvel", "Cemaziyelahir",
        "Recep", "Şaban", "Ramazan", "Şevval", "Zilkade", "Zilhicce"
    };
    // Açık haldeki geri sayımın önündeki "Öğlene 2:15:20" yazısı.
    private static final String[] TO_LABELS = { "İmsaka", "Güneşe", "Öğlene", "İkindiye", "Akşama", "Yatsıya" };
    private static final int[] LABEL_IDS = {
        R.id.notif_label_0, R.id.notif_label_1, R.id.notif_label_2,
        R.id.notif_label_3, R.id.notif_label_4, R.id.notif_label_5
    };
    private static final int[] TIME_IDS = {
        R.id.notif_time_0, R.id.notif_time_1, R.id.notif_time_2,
        R.id.notif_time_3, R.id.notif_time_4, R.id.notif_time_5
    };

    private PrayerStatusBar() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context context) {
        return prefs(context).getBoolean("enabled", false);
    }

    static String theme(Context context) {
        String theme = prefs(context).getString("theme", "seffaf");
        for (String key : THEMES) {
            if (key.equals(theme)) return theme;
        }
        return "seffaf";
    }

    static void setEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean("enabled", enabled).apply();
    }

    static void setTheme(Context context, String theme) {
        for (String key : THEMES) {
            if (key.equals(theme)) {
                prefs(context).edit().putString("theme", theme).apply();
                return;
            }
        }
    }

    static boolean canNotify(Context context) {
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    // Açıksa bildirimi yeniden çizer, kapalıysa kaldırır. true: bildirim gösteriliyor (alarm gerekir).
    static boolean update(Context context, PrayerWidgetData.Snapshot snapshot, boolean loading) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!isEnabled(context) || !manager.areNotificationsEnabled()) {
            if (!isEnabled(context)) manager.cancel(NOTIFICATION_ID);
            cancelMinuteTick(context);
            return false;
        }
        ensureChannel(context);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_rotakip)
            .setColor(0xFF16805A)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(PrayerWidgetRenderer.openAppIntent(context));

        if (!snapshot.hasData) {
            builder.setContentTitle("Namaz vakitleri")
                .setContentText(loading ? "Vakitler yükleniyor…" : "Vakitler alınamadı. Uygulamayı açmak için dokunun.");
            cancelMinuteTick(context);
        } else {
            // Kapalı hal standart şablondur (özel görünüm verilmez); açık hal özel görünümdür.
            builder.setContentTitle(snapshot.locationName)
                .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
                .setCustomBigContentView(big(context, snapshot, theme(context)));
            if (snapshot.nextIndex >= 0) {
                long remaining = Math.max(0L, snapshot.nextAtMillis - System.currentTimeMillis());
                builder.setSubText(PrayerWidgetData.LABELS[snapshot.nextIndex] + ":" + nextTime(snapshot))
                    .setContentText(remainingText(remaining))
                    .setWhen(snapshot.nextAtMillis)
                    .setShowWhen(true)
                    .setUsesChronometer(true)
                    .setChronometerCountDown(true);
                scheduleMinuteTick(context, remaining);
            } else {
                cancelMinuteTick(context);
            }
        }
        try {
            manager.notify(NOTIFICATION_ID, builder.build());
        } catch (SecurityException error) {
            return false;
        }
        return true;
    }

    // Dakika alarmından: yalnız bildirim çubuğu yeniden çizilir.
    static void refresh(Context context) {
        update(context, PrayerWidgetData.snapshot(context, System.currentTimeMillis()), false);
    }

    // "1 saat 37 dk kaldı." (dakikalar aşağı yuvarlanır; başlıktaki 1:37:22 ile aynı).
    static String remainingText(long remaining) {
        long minutes = remaining / 60_000L;
        long hours = minutes / 60;
        long rest = minutes % 60;
        if (hours > 0) return rest > 0 ? hours + " saat " + rest + " dk kaldı." : hours + " saat kaldı.";
        if (rest > 0) return rest + " dk kaldı.";
        return "1 dakikadan az kaldı.";
    }

    private static PendingIntent minuteIntent(Context context) {
        Intent intent = new Intent(context, PrayerWidgetReceiver.class).setAction(ACTION_MINUTE);
        return PendingIntent.getBroadcast(context, 3, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Kalan dakika değiştiği an için uyandırmayan (RTC) alarm: ekran kapalıyken çalışmaz, açılınca hemen gelir.
    private static void scheduleMinuteTick(Context context, long remaining) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        long untilChange = remaining % 60_000L;
        long at = System.currentTimeMillis() + (untilChange == 0 ? 60_000L : untilChange) + 300L;
        PendingIntent intent = minuteIntent(context);
        try {
            if (PrayerWidgetRenderer.canScheduleExact(context)) {
                alarms.setExact(AlarmManager.RTC, at, intent);
                return;
            }
        } catch (SecurityException error) {
            // İzin geri alındı: kesin olmayan alarma düşülür.
        }
        alarms.set(AlarmManager.RTC, at, intent);
    }

    private static void cancelMinuteTick(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(minuteIntent(context));
    }

    private static String nextTime(PrayerWidgetData.Snapshot snapshot) {
        // Yatsıdan sonra sıradaki vakit yarının imsakıdır; saati bugünün satırında değil, nextAtMillis'tedir.
        java.util.Calendar at = java.util.Calendar.getInstance(PrayerWidgetData.ZONE);
        at.setTimeInMillis(snapshot.nextAtMillis);
        return String.format(java.util.Locale.US, "%02d:%02d", at.get(java.util.Calendar.HOUR_OF_DAY), at.get(java.util.Calendar.MINUTE));
    }

    private static RemoteViews big(Context context, PrayerWidgetData.Snapshot snapshot, String theme) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.notification_prayer_big);
        Colors colors = Colors.of(theme);
        applyBox(views, colors);
        views.setTextViewText(R.id.notif_city, snapshot.locationName);
        views.setTextViewText(R.id.notif_hijri, hijriDate());
        colorText(views, R.id.notif_city, colors.text);
        colorText(views, R.id.notif_hijri, colors.muted);
        if (snapshot.nextIndex >= 0) {
            views.setTextViewText(R.id.notif_next_label, TO_LABELS[snapshot.nextIndex]);
            colorText(views, R.id.notif_next_label, colors.text);
        } else {
            views.setViewVisibility(R.id.notif_next_label, View.GONE);
        }
        if (colors.divider != 0) views.setInt(R.id.notif_divider, "setBackgroundColor", colors.divider);
        for (int i = 0; i < LABEL_IDS.length; i++) {
            boolean active = i == snapshot.currentIndex;
            views.setTextViewText(LABEL_IDS[i], PrayerWidgetData.LABELS[i]);
            views.setTextViewText(TIME_IDS[i], snapshot.times[i]);
            if (active) {
                views.setTextColor(LABEL_IDS[i], colors.accent);
                views.setTextColor(TIME_IDS[i], colors.accent);
            } else {
                colorText(views, LABEL_IDS[i], colors.text);
                colorText(views, TIME_IDS[i], colors.text);
            }
        }
        setCountdown(views, snapshot, colors);
        return views;
    }

    private static void setCountdown(RemoteViews views, PrayerWidgetData.Snapshot snapshot, Colors colors) {
        if (snapshot.nextIndex < 0) {
            views.setViewVisibility(R.id.notif_countdown, View.GONE);
            return;
        }
        long remaining = Math.max(0L, snapshot.nextAtMillis - System.currentTimeMillis());
        views.setChronometer(R.id.notif_countdown, SystemClock.elapsedRealtime() + remaining, null, true);
        views.setChronometerCountDown(R.id.notif_countdown, true);
        // "Öğlene 1:37:49" başlık renginde ve kalın; renkli olan yalnız şu anki vakittir.
        colorText(views, R.id.notif_countdown, colors.text);
    }

    // Şeffaf temada kutu ve yazı rengi verilmez: bildirim sistemin açık/koyu renklerini kullanır.
    private static void applyBox(RemoteViews views, Colors colors) {
        if (colors.background != 0) views.setInt(R.id.notif_root, "setBackgroundResource", colors.background);
    }

    private static void colorText(RemoteViews views, int id, int color) {
        if (color != 0) views.setTextColor(id, color);
    }

    // Sitedeki gibi Ümmü'l-Kurâ takvimi (tesbihat-home.js formatHijriDate).
    private static String hijriDate() {
        try {
            android.icu.util.IslamicCalendar calendar = new android.icu.util.IslamicCalendar(
                android.icu.util.TimeZone.getTimeZone("Europe/Istanbul"));
            calendar.setCalculationType(android.icu.util.IslamicCalendar.CalculationType.ISLAMIC_UMALQURA);
            calendar.setTimeInMillis(System.currentTimeMillis());
            int month = calendar.get(android.icu.util.Calendar.MONTH);
            if (month < 0 || month >= HIJRI_MONTHS.length) return "";
            return calendar.get(android.icu.util.Calendar.DAY_OF_MONTH) + " " + HIJRI_MONTHS[month];
        } catch (Exception error) {
            return "";
        }
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Bildirim çubuğunda namaz vakitleri",
            NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Sıradaki vakit ve kalan süre bildirim çubuğunda sürekli görünür.");
        channel.setShowBadge(false);
        channel.enableVibration(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    private static final class Colors {
        final int background; // 0: sistem
        final int text;
        final int muted;
        final int accent;
        final int divider;

        private Colors(int background, int text, int muted, int accent, int divider) {
            this.background = background;
            this.text = text;
            this.muted = muted;
            this.accent = accent;
            this.divider = divider;
        }

        static Colors of(String theme) {
            switch (theme) {
                case "beyaz":
                    return new Colors(R.drawable.notification_prayer_box_white, 0xFF1F2937, 0xFF6B7280, 0xFF2B67C4, 0x1F000000);
                case "siyah":
                    return new Colors(R.drawable.notification_prayer_box_black, 0xFFFFFFFF, 0xB3FFFFFF, 0xFFFFA63D, 0x33FFFFFF);
                case "seffaf":
                default:
                    return new Colors(0, 0, 0, 0xFFE8590C, 0);
            }
        }
    }
}

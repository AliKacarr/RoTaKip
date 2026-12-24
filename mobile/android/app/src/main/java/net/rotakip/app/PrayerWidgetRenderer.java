package net.rotakip.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

// Namaz vakti aracını (kare 2x2: PrayerWidgetProvider, şerit 4x1: PrayerWidgetWideProvider, sayaç 1x1:
// PrayerWidgetMiniProvider) çizer ve bir sonraki
// değişim anı için alarm kurar. Geri sayım düz yazıdır ("01 : 37", bir saatten azsa "03 dakika"); kalan dakika
// değiştikçe uyandırmayan dakika alarmıyla (ACTION_MINUTE) araç ve bildirim çubuğu yeniden çizilir. Sıfıra gelince
// aynı alarm sıradaki vakti çizer, sayaç eksiye düşmez. Vakit geçişi/gece yarısı alarmı (ACTION_TICK) ayrıca
// vakitleri tazeler ve uyarıları yeniden kurar. Yazı boyutu aracın o anki boyutundan hesaplanır, böylece
// küçültülen araçta satırlar kesilmez; yer kalmazsa önce şehir adı (şeritte üst satır) çıkarılır.
final class PrayerWidgetRenderer {

    static final String ACTION_TICK = "net.rotakip.app.PRAYER_WIDGET_TICK";
    static final String ACTION_OPEN_TESBIHAT = "net.rotakip.app.OPEN_TESBIHAT";
    // Kalan dakika değişince araç ve bildirim çubuğu yeniden çizilir; PrayerWidgetReceiver karşılar.
    static final String ACTION_MINUTE = "net.rotakip.app.PRAYER_STATUS_BAR_MINUTE";
    // Kopan alarm zincirini yeniden kuran bekçi (scheduleWatchdog).
    static final String ACTION_WATCHDOG = "net.rotakip.app.PRAYER_WIDGET_WATCHDOG";
    private static final long WATCHDOG_DELAY_MS = 30_000L;

    private static final int[] LABEL_IDS = {
        R.id.widget_label_0, R.id.widget_label_1, R.id.widget_label_2,
        R.id.widget_label_3, R.id.widget_label_4, R.id.widget_label_5
    };
    private static final int[] TIME_IDS = {
        R.id.widget_time_0, R.id.widget_time_1, R.id.widget_time_2,
        R.id.widget_time_3, R.id.widget_time_4, R.id.widget_time_5
    };
    private static final float LINE_HEIGHT = 1.32f;

    // Aracın boyut türü (sağlayıcı sınıfından): düzeni ve yazı boyutu hesabını seçer.
    static final int KIND_SQUARE = 0;
    static final int KIND_WIDE = 1;
    static final int KIND_MINI = 2;

    private PrayerWidgetRenderer() {}

    static ComponentName[] providers(Context context) {
        return new ComponentName[] {
            new ComponentName(context, PrayerWidgetProvider.class),
            new ComponentName(context, PrayerWidgetWideProvider.class),
            new ComponentName(context, PrayerWidgetMiniProvider.class)
        };
    }

    static int kind(ComponentName provider) {
        String name = provider.getClassName();
        if (PrayerWidgetWideProvider.class.getName().equals(name)) return KIND_WIDE;
        if (PrayerWidgetMiniProvider.class.getName().equals(name)) return KIND_MINI;
        return KIND_SQUARE;
    }

    static int kind(Context context, int appWidgetId) {
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(appWidgetId);
        return info == null ? KIND_SQUARE : kind(info.provider);
    }

    // Yayın alıcısından (onUpdate, alarm, açılış…) çağrılır: önce eldekiyle çizer, vakitler bitmek üzereyse
    // arka planda sunucudan tazeleyip yeniden çizer.
    static void refreshInBackground(Context context, BroadcastReceiver.PendingResult pending) {
        Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                long now = System.currentTimeMillis();
                boolean fetch = (hasWidgets(app) || PrayerStatusBar.isEnabled(app) || PrayerAlerts.anyEnabled(app))
                    && PrayerWidgetData.needsFetch(app, now);
                updateAll(app, fetch);
                if (fetch) {
                    PrayerWidgetData.fetch(app);
                    updateAll(app, false);
                }
                PrayerAlertMessages.refreshIfNeeded(app);
            } finally {
                if (pending != null) pending.finish();
            }
        }, "PrayerWidgetRefresh").start();
    }

    static boolean hasWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (ComponentName provider : providers(context)) {
            if (manager.getAppWidgetIds(provider).length > 0) return true;
        }
        return false;
    }

    // `loading`: veri yoksa "yükleniyor" yazar (tazeleme sürüyor), yoksa "alınamadı".
    static void updateAll(Context context, boolean loading) {
        redraw(context, loading);
        // Vakit uyarıları ayrı alarmla kurulur; vakitler, saat ya da ayarlar değişince yeniden hesaplanır.
        PrayerAlerts.schedule(context);
    }

    // Dakika alarmından: araçlar ve bildirim çubuğu güncel kalan süreyle yeniden çizilir (vakit sıfırı geçtiyse
    // sıradaki vakit seçilir).
    static void redrawMinute(Context context) {
        redraw(context, false);
    }

    private static void redraw(Context context, boolean loading) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        PrayerWidgetData.Snapshot snapshot = PrayerWidgetData.snapshot(context, System.currentTimeMillis());
        boolean any = false;
        for (ComponentName provider : providers(context)) {
            int kind = kind(provider);
            for (int id : manager.getAppWidgetIds(provider)) {
                any = true;
                float[] size = widgetSizeDp(context, manager.getAppWidgetOptions(id), kind);
                RemoteViews views = build(context, kind, size[0], size[1], snapshot,
                    PrayerWidgetTheme.load(context, id), loading);
                manager.updateAppWidget(id, views);
            }
        }
        // Bildirim çubuğu da aynı veriyle ve aynı alarmla yenilenir.
        if (PrayerStatusBar.update(context, snapshot, loading)) any = true;
        if (any) {
            scheduleNext(context, snapshot);
            if (snapshot.hasData && snapshot.nextIndex >= 0) {
                scheduleMinuteTick(context, Math.max(0L, snapshot.nextAtMillis - System.currentTimeMillis()));
            } else {
                cancelMinuteTick(context);
                cancelWatchdog(context);
            }
        } else {
            cancelAlarm(context);
            cancelMinuteTick(context);
            cancelWatchdog(context);
        }
    }

    // Dikey ekranda genişlik en küçük, yükseklik en büyük değerdir; yatayda tersi (AppWidgetManager belgeleri).
    static float[] widgetSizeDp(Context context, Bundle options, int kind) {
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int width = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (width <= 0) width = kind == KIND_WIDE ? 300 : kind == KIND_MINI ? 74 : 150;
        if (height <= 0) height = kind == KIND_WIDE ? 80 : kind == KIND_MINI ? 74 : 170;
        return new float[] { width, height };
    }

    static RemoteViews build(Context context, int kind, float widthDp, float heightDp,
                             PrayerWidgetData.Snapshot snapshot, PrayerWidgetTheme theme, boolean loading) {
        if (kind == KIND_MINI) return buildMini(context, widthDp, heightDp, snapshot, theme, loading);
        boolean wide = kind == KIND_WIDE;
        RemoteViews views = new RemoteViews(context.getPackageName(),
            wide ? R.layout.widget_prayer_wide : R.layout.widget_prayer);

        views.setInt(R.id.widget_bg, "setColorFilter", theme.background);
        views.setInt(R.id.widget_bg, "setImageAlpha", Math.round(theme.opacity * 255 / 100f));
        views.setOnClickPendingIntent(R.id.widget_root, openAppIntent(context));

        if (!snapshot.hasData) {
            views.setViewVisibility(R.id.widget_content, View.GONE);
            views.setViewVisibility(R.id.widget_message, View.VISIBLE);
            views.setTextColor(R.id.widget_message, theme.text);
            views.setTextViewText(R.id.widget_message, loading
                ? "Namaz vakitleri yükleniyor…"
                : "Namaz vakitleri alınamadı. Uygulamayı açmak için dokunun.");
            return views;
        }
        views.setViewVisibility(R.id.widget_content, View.VISIBLE);
        views.setViewVisibility(R.id.widget_message, View.GONE);

        float size;
        boolean header;
        if (wide) {
            // Üst satır (şehir + geri sayım) ve altında altı sütun; alçak şeritte geri sayım yedinci sütun olur.
            float tall = Math.min((widthDp - 24) / (6 * 3.9f), (heightDp - 14) / (3 * LINE_HEIGHT));
            header = tall >= 10.5f;
            size = header ? tall : Math.min((widthDp - 24) / (7 * 3.9f), (heightDp - 14) / (2 * LINE_HEIGHT));
            size = clamp(size, 8f, 18f);
        } else {
            // Şehir + altı satır + geri sayım = 8 satır; sığmazsa şehir adı çıkarılır.
            float byWidth = (widthDp - 24) / 8.2f;
            size = Math.min(byWidth, (heightDp - 20) / (8 * LINE_HEIGHT));
            header = size >= 11.5f;
            if (!header) size = Math.min(byWidth, (heightDp - 20) / (7 * LINE_HEIGHT));
            size = clamp(size, 8f, 20f);
        }

        views.setViewVisibility(wide ? R.id.widget_header : R.id.widget_city, header ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.widget_city, snapshot.locationName);
        views.setTextColor(R.id.widget_city, theme.text);
        views.setTextViewTextSize(R.id.widget_city, TypedValue.COMPLEX_UNIT_DIP, size);

        for (int i = 0; i < LABEL_IDS.length; i++) {
            boolean active = i == snapshot.currentIndex;
            int color = active ? theme.accent : theme.text;
            views.setTextViewText(LABEL_IDS[i], styled(PrayerWidgetData.LABELS[i], active));
            views.setTextViewText(TIME_IDS[i], styled(snapshot.times[i], active));
            views.setTextColor(LABEL_IDS[i], wide && !active ? theme.muted : color);
            views.setTextColor(TIME_IDS[i], color);
            views.setTextViewTextSize(LABEL_IDS[i], TypedValue.COMPLEX_UNIT_DIP, wide ? size * 0.92f : size);
            views.setTextViewTextSize(TIME_IDS[i], TypedValue.COMPLEX_UNIT_DIP, size);
        }

        // Şeritte üst satır yoksa geri sayım sağdaki dar sütuna geçer ("03 dakika" orada iki satır olur).
        boolean side = wide && !header;
        if (wide) views.setViewVisibility(R.id.widget_side_box, side ? View.VISIBLE : View.GONE);
        setCountdown(views, side ? R.id.widget_side_countdown : R.id.widget_countdown, snapshot, theme,
            side ? size * 0.92f : size, side);
        return views;
    }

    // Sayaç (1x1, yana 2x1'e kadar genişletilebilir): sıradaki vaktin adı ("Akşama") ve altında kalan süre
    // ("01:03"). 1x1 hücre uygulama adı için uzundur: zemin hücre genişliğinde, üste yaslı bir kare olur (uygulama
    // ikonlarıyla aynı hizada) ve yazılar o kareye ortalanır. Yana genişletilince bütün alan kullanılır.
    private static final float MINI_TEXT_SCALE = 0.88f;

    private static RemoteViews buildMini(Context context, float widthDp, float heightDp,
                                         PrayerWidgetData.Snapshot snapshot, PrayerWidgetTheme theme, boolean loading) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_prayer_mini);
        boolean square = heightDp > widthDp * 1.05f;
        int background = square ? R.id.widget_bg_square : R.id.widget_bg;
        views.setViewVisibility(R.id.widget_bg, square ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_bg_square, square ? View.VISIBLE : View.GONE);
        views.setInt(background, "setColorFilter", theme.background);
        views.setInt(background, "setImageAlpha", Math.round(theme.opacity * 255 / 100f));
        views.setOnClickPendingIntent(R.id.widget_root, openAppIntent(context));
        float boxHeight = square ? widthDp : heightDp;
        // Yazılar karenin içinde kalsın diye altta karenin dışındaki boşluk kadar iç boşluk bırakılır (yanlar 5dp).
        float density = context.getResources().getDisplayMetrics().density;
        int edge = Math.round(5 * density);
        int bottomGap = edge + (square ? Math.round((heightDp - widthDp) * density) : 0);
        views.setViewPadding(R.id.widget_content, edge, edge, edge, bottomGap);
        views.setViewPadding(R.id.widget_message, edge, edge, edge, bottomGap);

        // Süre adın 1.3 katı; ikisi alt alta kareye sığar. Genişlikte "01:03" (~2.7 birim) ve vaktin adı
        // (harf başına ~0.56 birim) sığmalı; ad kısa olan vakitlerde ("İmsaka") yazı biraz daha büyük olur.
        // Sığan en büyük boyut kareyi kenarına kadar doldurduğu için %12 küçültülür (MINI_TEXT_SCALE).
        String label = snapshot.hasData && snapshot.nextIndex >= 0 ? PrayerWidgetData.TO_LABELS[snapshot.nextIndex] : "İkindiye";
        float inner = widthDp - 12;
        float size = Math.min(inner / (label.length() * 0.56f), inner / (2.7f * 1.3f));
        size = clamp(Math.min(size, (boxHeight - 12) / (2.3f * 1.25f)) * MINI_TEXT_SCALE, 8f, 24f);
        if (!snapshot.hasData || snapshot.nextIndex < 0) {
            views.setViewVisibility(R.id.widget_content, View.GONE);
            views.setViewVisibility(R.id.widget_message, View.VISIBLE);
            views.setTextColor(R.id.widget_message, theme.text);
            views.setTextViewTextSize(R.id.widget_message, TypedValue.COMPLEX_UNIT_DIP, Math.max(8f, size * 0.85f));
            views.setTextViewText(R.id.widget_message, loading || snapshot.hasData ? "Yükleniyor…" : "Vakitler alınamadı");
            return views;
        }
        views.setViewVisibility(R.id.widget_content, View.VISIBLE);
        views.setViewVisibility(R.id.widget_message, View.GONE);
        long remaining = Math.max(0L, snapshot.nextAtMillis - System.currentTimeMillis());
        views.setTextViewText(R.id.widget_mini_label, PrayerWidgetData.TO_LABELS[snapshot.nextIndex]);
        views.setTextColor(R.id.widget_mini_label, theme.text);
        views.setTextViewTextSize(R.id.widget_mini_label, TypedValue.COMPLEX_UNIT_DIP, size);
        views.setTextViewText(R.id.widget_mini_countdown, miniCountdownText(remaining));
        views.setTextColor(R.id.widget_mini_countdown, theme.accent);
        views.setTextViewTextSize(R.id.widget_mini_countdown, TypedValue.COMPLEX_UNIT_DIP, size * 1.3f);
        views.setContentDescription(R.id.widget_root, PrayerWidgetData.TO_LABELS[snapshot.nextIndex] + " "
            + countdownText(remaining, false) + " kaldı");
        return views;
    }

    // Sayaçta her zaman saat:dakika ("01:03", "00:45"; dakikalar aşağı yuvarlanır); son dakikada "<1 dk".
    static String miniCountdownText(long remaining) {
        long minutes = remaining / 60_000L;
        if (minutes < 1) return "<1 dk";
        return String.format(java.util.Locale.US, "%02d:%02d", minutes / 60, minutes % 60);
    }

    private static void setCountdown(RemoteViews views, int countdownId, PrayerWidgetData.Snapshot snapshot,
                                     PrayerWidgetTheme theme, float size, boolean narrow) {
        boolean visible = snapshot.nextIndex >= 0;
        views.setViewVisibility(countdownId, visible ? View.VISIBLE : View.INVISIBLE);
        if (!visible) return;
        long remaining = Math.max(0L, snapshot.nextAtMillis - System.currentTimeMillis());
        views.setTextViewText(countdownId, countdownText(remaining, narrow));
        views.setTextColor(countdownId, theme.accent);
        views.setTextViewTextSize(countdownId, TypedValue.COMPLEX_UNIT_DIP, size);
    }

    // Bir saat ve fazlası "01 : 37", azı "03 dakika", son dakika "1 dakikadan az" (dakikalar aşağı yuvarlanır,
    // bildirim çubuğundaki "1 saat 37 dk kaldı." ile aynı). `narrow`: dar sütunda "dakika" alt satıra iner.
    static String countdownText(long remaining, boolean narrow) {
        long minutes = remaining / 60_000L;
        String gap = narrow ? "\n" : " ";
        if (minutes >= 60) {
            return String.format(java.util.Locale.US, "%02d : %02d", minutes / 60, minutes % 60);
        }
        if (minutes >= 1) return String.format(java.util.Locale.US, "%02d", minutes) + gap + "dakika";
        return "1 dakikadan" + gap + "az";
    }

    private static CharSequence styled(String text, boolean bold) {
        if (!bold) return text;
        SpannableString span = new SpannableString(text);
        span.setSpan(new StyleSpan(Typeface.BOLD), 0, text.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return span;
    }

    private static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    static PendingIntent openAppIntent(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(ACTION_OPEN_TESBIHAT)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent minuteIntent(Context context) {
        Intent intent = new Intent(context, PrayerWidgetReceiver.class).setAction(ACTION_MINUTE);
        return PendingIntent.getBroadcast(context, 3, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Kalan dakikanın değiştiği an için uyandırmayan (RTC) alarm: ekran kapalıyken çalışmaz, açılınca hemen gelir.
    // AllowWhileIdle şarttır: pil tasarrufu açıkken setExact/set alarmları ekran açık olsa da süresiz ertelenir ve az
    // kullanılan uygulamada saatte 10 (ya da 2) alarmla sınırlanır; kalan süre donar, bildirimdeki sayaç eksiye düşer.
    // Kota (saatte 72) vakit uyarılarıyla (PrayerAlerts) ortaktır; dakikada bir alarm onlara yer bırakır.
    private static void scheduleMinuteTick(Context context, long remaining) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        long now = System.currentTimeMillis();
        scheduleWatchdog(context, alarms, now + minuteDelay(remaining, false));
        PendingIntent intent = minuteIntent(context);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            // Android 11 ve öncesinde AllowWhileIdle alarmları arasında 9 dk beklenir: dakika alarmı vakit uyarısını
            // geciktirmesin diye burada kullanılmaz.
            alarms.setExact(AlarmManager.RTC, now + minuteDelay(remaining, false), intent);
            return;
        }
        try {
            if (canScheduleExact(context)) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC, now + minuteDelay(remaining, false), intent);
                return;
            }
        } catch (SecurityException error) {
            // İzin geri alındı: kesin olmayan alarma düşülür.
        }
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        boolean limited = power != null && power.isPowerSaveMode();
        alarms.setAndAllowWhileIdle(AlarmManager.RTC, now + minuteDelay(remaining, limited), intent);
    }

    // Bir sonraki çizime kalan süre: kalan dakikanın değiştiği an. `limited`: kesin alarm izni yokken pil tasarrufunda
    // saatte yalnız 7 alarm hakkı vardır; hak vakit geçişine de kalsın diye 10 dakikada bir çizilir (vakti aşmadan).
    static long minuteDelay(long remaining, boolean limited) {
        long untilChange = remaining % 60_000L;
        if (untilChange == 0) untilChange = 60_000L;
        if (limited) untilChange = Math.max(untilChange, Math.min(remaining, untilChange + 9 * 60_000L));
        return untilChange + 300L;
    }

    private static PendingIntent watchdogIntent(Context context) {
        Intent intent = new Intent(context, PrayerWidgetReceiver.class).setAction(ACTION_WATCHDOG);
        return PendingIntent.getBroadcast(context, 4, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Dakika ve vakit alarmları tek seferliktir, sıradakini uygulama kurar. Uygulama bellekten atılmışken Xiaomi gibi
    // markalar ("Otomatik başlatma" kapalıysa) alarmla açılmasını engelleyebilir: alarm harcanır, zincir kopar, araç ve
    // bildirim uygulama açılana kadar donar. Tekrarlayan alarmı ise sistem kendisi yeniler: engellenen denemeden sonra
    // dakikada bir yeniden dener. Engeli aşmaz (otomatik başlatma kapalı kaldıkça denemeler de reddedilebilir); engel
    // kalkınca uygulama açılmadan toparlanmayı sağlar. Her başarılı çizim onu ileri iter; zincir sağlamken (ekran açıkken) hiç çalışmaz.
    private static void scheduleWatchdog(Context context, AlarmManager alarms, long nextDrawAt) {
        alarms.setRepeating(AlarmManager.RTC, nextDrawAt + WATCHDOG_DELAY_MS, 60_000L, watchdogIntent(context));
    }

    private static void cancelWatchdog(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(watchdogIntent(context));
    }

    private static void cancelMinuteTick(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(minuteIntent(context));
    }

    private static PendingIntent tickIntent(Context context) {
        Intent intent = new Intent(context, PrayerWidgetReceiver.class).setAction(ACTION_TICK);
        return PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Uyandırmayan (RTC) alarm: ekran kapalıyken cihaz uyandırılmaz, ekran açılınca gecikmiş alarm hemen gelir.
    // Pil tasarrufunda da gelsin diye AllowWhileIdle (bkz. scheduleMinuteTick). Kesin saat izni yoksa (Android 12+,
    // ayar ekranından istenebilir) alarm gecikebilir; vakit sıfırı geçince dakika alarmı da sıradaki vakti çizer.
    private static void scheduleNext(Context context, PrayerWidgetData.Snapshot snapshot) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        long now = System.currentTimeMillis();
        long at = snapshot.hasData ? snapshot.refreshAtMillis + 1000L : now + 30 * 60 * 1000L;
        if (at <= now) at = now + 60 * 1000L;
        PendingIntent intent = tickIntent(context);
        try {
            if (canScheduleExact(context)) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC, at, intent);
                return;
            }
        } catch (SecurityException error) {
            // İzin geri alındı: kesin olmayan alarma düşülür.
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC, at, intent);
    }

    static boolean canScheduleExact(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        return alarms != null && alarms.canScheduleExactAlarms();
    }

    private static void cancelAlarm(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(tickIntent(context));
    }
}

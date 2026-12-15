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
import android.os.SystemClock;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

// Namaz vakti aracını (kare 2x2: PrayerWidgetProvider, şerit 4x1: PrayerWidgetWideProvider) çizer ve bir sonraki
// değişim anı için alarm kurar. Geri sayım Chronometer'dır: saniyeleri başlatıcı kendisi sayar, araç yalnız
// vakit geçişlerinde ve gece yarısı yeniden çizilir. Yazı boyutu aracın o anki boyutundan hesaplanır, böylece
// küçültülen araçta satırlar kesilmez; yer kalmazsa önce şehir adı (şeritte üst satır) çıkarılır.
final class PrayerWidgetRenderer {

    static final String ACTION_TICK = "net.rotakip.app.PRAYER_WIDGET_TICK";
    static final String ACTION_OPEN_TESBIHAT = "net.rotakip.app.OPEN_TESBIHAT";

    private static final int[] LABEL_IDS = {
        R.id.widget_label_0, R.id.widget_label_1, R.id.widget_label_2,
        R.id.widget_label_3, R.id.widget_label_4, R.id.widget_label_5
    };
    private static final int[] TIME_IDS = {
        R.id.widget_time_0, R.id.widget_time_1, R.id.widget_time_2,
        R.id.widget_time_3, R.id.widget_time_4, R.id.widget_time_5
    };
    private static final float LINE_HEIGHT = 1.32f;

    private PrayerWidgetRenderer() {}

    static ComponentName[] providers(Context context) {
        return new ComponentName[] {
            new ComponentName(context, PrayerWidgetProvider.class),
            new ComponentName(context, PrayerWidgetWideProvider.class)
        };
    }

    static boolean isWide(Context context, int appWidgetId) {
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(appWidgetId);
        return info != null && PrayerWidgetWideProvider.class.getName().equals(info.provider.getClassName());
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
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        PrayerWidgetData.Snapshot snapshot = PrayerWidgetData.snapshot(context, System.currentTimeMillis());
        boolean any = false;
        for (ComponentName provider : providers(context)) {
            boolean wide = PrayerWidgetWideProvider.class.getName().equals(provider.getClassName());
            for (int id : manager.getAppWidgetIds(provider)) {
                any = true;
                float[] size = widgetSizeDp(context, manager.getAppWidgetOptions(id), wide);
                RemoteViews views = build(context, wide, size[0], size[1], snapshot,
                    PrayerWidgetTheme.load(context, id), loading);
                manager.updateAppWidget(id, views);
            }
        }
        // Bildirim çubuğu da aynı veriyle ve aynı alarmla yenilenir.
        if (PrayerStatusBar.update(context, snapshot, loading)) any = true;
        if (any) scheduleNext(context, snapshot);
        else cancelAlarm(context);
        // Vakit uyarıları ayrı alarmla kurulur; vakitler, saat ya da ayarlar değişince yeniden hesaplanır.
        PrayerAlerts.schedule(context);
    }

    // Dikey ekranda genişlik en küçük, yükseklik en büyük değerdir; yatayda tersi (AppWidgetManager belgeleri).
    static float[] widgetSizeDp(Context context, Bundle options, boolean wide) {
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int width = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (width <= 0) width = wide ? 300 : 150;
        if (height <= 0) height = wide ? 80 : 170;
        return new float[] { width, height };
    }

    static RemoteViews build(Context context, boolean wide, float widthDp, float heightDp,
                             PrayerWidgetData.Snapshot snapshot, PrayerWidgetTheme theme, boolean loading) {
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
            views.setChronometer(R.id.widget_countdown, SystemClock.elapsedRealtime(), null, false);
            if (wide) views.setChronometer(R.id.widget_side_countdown, SystemClock.elapsedRealtime(), null, false);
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

        // Şeritte üst satır yoksa geri sayım sağdaki sütuna geçer; görünmeyen sayaç durdurulur.
        int chronometerId = R.id.widget_countdown;
        if (wide) {
            views.setViewVisibility(R.id.widget_side_box, header ? View.GONE : View.VISIBLE);
            if (!header) {
                views.setChronometer(R.id.widget_countdown, SystemClock.elapsedRealtime(), null, false);
                chronometerId = R.id.widget_side_countdown;
            } else {
                views.setChronometer(R.id.widget_side_countdown, SystemClock.elapsedRealtime(), null, false);
            }
        }
        setCountdown(views, chronometerId, snapshot, theme, wide && !header ? size * 0.92f : size);
        return views;
    }

    private static void setCountdown(RemoteViews views, int chronometerId,
                                     PrayerWidgetData.Snapshot snapshot, PrayerWidgetTheme theme, float size) {
        boolean visible = snapshot.nextIndex >= 0;
        views.setViewVisibility(chronometerId, visible ? View.VISIBLE : View.INVISIBLE);
        if (!visible) {
            views.setChronometer(chronometerId, SystemClock.elapsedRealtime(), null, false);
            return;
        }
        long remaining = Math.max(0L, snapshot.nextAtMillis - System.currentTimeMillis());
        views.setTextColor(chronometerId, theme.accent);
        views.setTextViewTextSize(chronometerId, TypedValue.COMPLEX_UNIT_DIP, size);
        views.setChronometer(chronometerId, SystemClock.elapsedRealtime() + remaining, null, true);
        views.setChronometerCountDown(chronometerId, true);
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

    private static PendingIntent tickIntent(Context context) {
        Intent intent = new Intent(context, PrayerWidgetReceiver.class).setAction(ACTION_TICK);
        return PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Uyandırmayan (RTC) alarm: ekran kapalıyken cihaz uyandırılmaz, ekran açılınca gecikmiş alarm hemen gelir.
    // Kesin saat izni yoksa (Android 12+, ayar ekranından istenebilir) alarm en çok 10 dk gecikebilir.
    private static void scheduleNext(Context context, PrayerWidgetData.Snapshot snapshot) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        long now = System.currentTimeMillis();
        long at = snapshot.hasData ? snapshot.refreshAtMillis + 1000L : now + 30 * 60 * 1000L;
        if (at <= now) at = now + 60 * 1000L;
        PendingIntent intent = tickIntent(context);
        try {
            if (canScheduleExact(context)) {
                alarms.setExact(AlarmManager.RTC, at, intent);
            } else {
                alarms.setWindow(AlarmManager.RTC, at, 10 * 60 * 1000L, intent);
            }
        } catch (SecurityException error) {
            alarms.setWindow(AlarmManager.RTC, at, 10 * 60 * 1000L, intent);
        }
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

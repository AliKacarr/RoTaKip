package net.rotakip.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

// "Tefekkür" ana ekran araçlarını (4x2: Bir Ayet, Bir Hadis, Bir Vecize, Karışık) çizer ve bir sonraki saat başı
// için uyandırmayan alarm kurar (TefekkurWidgetReceiver). Üstte başlık ("Bir Vecize"), ortada metin, altta kaynak
// ("— Mektubat, …") ve Paylaş düğmesi. Metnin yazı boyutu Android 8+'da yerleşimdeki otomatik boyutlandırmayla
// alana sığdırılır, daha eskide burada tahmin edilir. Araca dokununca uygulama ilgili Tefekkür bölümünde açılır.
// Tema (Koyu, Açık, Yeşil, Şeffaf + opaklık) namaz vakti araçlarıyla ortaktır (PrayerWidgetTheme).
final class TefekkurWidgetRenderer {

    static final String ACTION_HOUR = "net.rotakip.app.TEFEKKUR_WIDGET_HOUR";

    // Araç türleri; "karisik" ayet → hadis → vecize sırasıyla döner. Sırası PROVIDERS ile aynıdır.
    static final String[] WIDGET_TYPES = { "ayet", "hadis", "vecize", "karisik" };
    private static final Class<?>[] PROVIDERS = {
        TefekkurAyetWidgetProvider.class, TefekkurHadisWidgetProvider.class,
        TefekkurVecizeWidgetProvider.class, TefekkurMixedWidgetProvider.class
    };
    static final String MIXED = "karisik";

    private TefekkurWidgetRenderer() {}

    static Class<?> providerFor(String widgetType) {
        for (int i = 0; i < WIDGET_TYPES.length; i++) {
            if (WIDGET_TYPES[i].equals(widgetType)) return PROVIDERS[i];
        }
        return null;
    }

    // Aracın türü ("ayet" … "karisik"); tefekkür aracı değilse null (tema ekranı namaz aracına göre çizer).
    static String typeOf(Context context, int appWidgetId) {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(appWidgetId);
        return info == null ? null : typeOf(info.provider);
    }

    private static String typeOf(ComponentName provider) {
        for (int i = 0; i < PROVIDERS.length; i++) {
            if (PROVIDERS[i].getName().equals(provider.getClassName())) return WIDGET_TYPES[i];
        }
        return null;
    }

    static int count(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int total = 0;
        for (Class<?> provider : PROVIDERS) total += manager.getAppWidgetIds(new ComponentName(context, provider)).length;
        return total;
    }

    // Aracın türünün ihtiyaç duyduğu metin türleri (Karışık hepsini ister).
    static String[] textTypes(String widgetType) {
        return MIXED.equals(widgetType) ? TefekkurWidgetData.TYPES : new String[] { widgetType };
    }

    // Yayın alıcısından (onUpdate, saat başı alarmı…) çağrılır: liste bitmek üzereyse önce indirir, sonra çizer.
    // Hiç metin yoksa önce "Yükleniyor…" çizilir.
    static void refreshInBackground(Context context, BroadcastReceiver.PendingResult pending) {
        Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                refresh(app);
            } finally {
                if (pending != null) pending.finish();
            }
        }, "TefekkurWidgetRefresh").start();
    }

    // Ağ isteği yapar: ana iş parçacığında çağrılmaz.
    static void refresh(Context context) {
        long now = System.currentTimeMillis();
        boolean[] needed = neededTypes(context);
        boolean drawn = false;
        for (int i = 0; i < needed.length; i++) {
            String type = TefekkurWidgetData.TYPES[i];
            if (!needed[i] || !TefekkurWidgetData.needsFetch(context, type, now)) continue;
            if (!drawn && !TefekkurWidgetData.hasTexts(context, type)) {
                updateAll(context);
                drawn = true;
            }
            TefekkurWidgetData.fetch(context, type);
        }
        updateAll(context);
    }

    private static boolean[] neededTypes(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        boolean[] needed = new boolean[TefekkurWidgetData.TYPES.length];
        for (int i = 0; i < PROVIDERS.length; i++) {
            if (manager.getAppWidgetIds(new ComponentName(context, PROVIDERS[i])).length == 0) continue;
            for (String type : textTypes(WIDGET_TYPES[i])) needed[TefekkurWidgetData.typeIndex(type)] = true;
        }
        return needed;
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        long now = System.currentTimeMillis();
        boolean any = false;
        for (int i = 0; i < PROVIDERS.length; i++) {
            for (int id : manager.getAppWidgetIds(new ComponentName(context, PROVIDERS[i]))) {
                any = true;
                float[] size = widgetSizeDp(context, manager.getAppWidgetOptions(id));
                manager.updateAppWidget(id, build(context, WIDGET_TYPES[i], id, size[0], size[1],
                    PrayerWidgetTheme.load(context, id), now));
            }
        }
        if (any) scheduleNextHour(context, now);
        else cancelAlarm(context);
    }

    // Dikey ekranda genişlik en küçük, yükseklik en büyük değerdir; yatayda tersi (AppWidgetManager belgeleri).
    private static float[] widgetSizeDp(Context context, Bundle options) {
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int width = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new float[] { width > 0 ? width : 300, height > 0 ? height : 150 };
    }

    static RemoteViews build(Context context, String widgetType, int appWidgetId, float widthDp, float heightDp,
                             PrayerWidgetTheme theme, long now) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_tefekkur);
        views.setInt(R.id.widget_bg, "setColorFilter", theme.background);
        views.setInt(R.id.widget_bg, "setImageAlpha", Math.round(theme.opacity * 255 / 100f));

        boolean mixed = MIXED.equals(widgetType);
        int typeIndex = mixed ? TefekkurWidgetData.mixedTypeIndex(now) : TefekkurWidgetData.typeIndex(widgetType);
        if (typeIndex < 0) typeIndex = 0;
        TefekkurWidgetData.Item item = TefekkurWidgetData.current(context, typeIndex, now, mixed);
        views.setOnClickPendingIntent(R.id.widget_root, openIntent(context, appWidgetId, typeIndex, item));

        if (item == null) {
            views.setViewVisibility(R.id.widget_content, View.GONE);
            views.setViewVisibility(R.id.widget_message, View.VISIBLE);
            views.setTextColor(R.id.widget_message, theme.text);
            views.setTextViewText(R.id.widget_message, "Yükleniyor…");
            return views;
        }
        views.setViewVisibility(R.id.widget_content, View.VISIBLE);
        views.setViewVisibility(R.id.widget_message, View.GONE);

        // Alçak araçta önce başlık, daha da alçakta kaynak + Paylaş satırı çıkarılır.
        boolean header = heightDp >= 120;
        boolean footer = heightDp >= 92;
        views.setViewVisibility(R.id.tefekkur_title, header ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.tefekkur_footer, footer ? View.VISIBLE : View.GONE);

        views.setTextViewText(R.id.tefekkur_title, TefekkurWidgetData.HEADINGS[typeIndex]);
        views.setTextColor(R.id.tefekkur_title, theme.text);
        views.setTextViewText(R.id.tefekkur_text, item.text);
        views.setTextColor(R.id.tefekkur_text, theme.text);
        views.setTextViewText(R.id.tefekkur_source, item.source.isEmpty() ? "" : "— " + item.source);
        views.setTextColor(R.id.tefekkur_source, theme.muted);

        boolean light = "acik".equals(theme.key);
        views.setInt(R.id.tefekkur_share, "setBackgroundResource",
            light ? R.drawable.widget_tefekkur_pill_light : R.drawable.widget_tefekkur_pill_dark);
        views.setTextColor(R.id.tefekkur_share, theme.text);
        views.setOnClickPendingIntent(R.id.tefekkur_share, shareIntent(context, appWidgetId, item));

        // Android 8 öncesinde otomatik boyutlandırma yok: boyut alandan tahmin edilir.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            float bodyWidth = widthDp - 36;
            float bodyHeight = heightDp - 28 - (header ? 26 : 0) - (footer ? 38 : 0);
            views.setTextViewTextSize(R.id.tefekkur_text, TypedValue.COMPLEX_UNIT_DIP,
                estimateTextSize(item.text, bodyWidth, bodyHeight));
        }
        views.setContentDescription(R.id.widget_root, TefekkurWidgetData.HEADINGS[typeIndex] + ": " + item.text
            + (item.source.isEmpty() ? "" : " (" + item.source + ")"));
        return views;
    }

    private static float estimateTextSize(String text, float widthDp, float heightDp) {
        for (float size = 16f; size > 10f; size -= 1f) {
            float perLine = Math.max(1f, widthDp / (size * 0.52f));
            int lines = (int) Math.ceil(text.length() * 1.1f / perLine);
            if (lines * size * 1.38f <= heightDp) return size;
        }
        return 10f;
    }

    // Uygulama ilgili Tefekkür bölümünde, araçta görünen metnin kartıyla açılır (&kart=<id>, tefekkur-tab.js
    // readRoute); kimlik yoksa (eski liste) bölüm kaldığı yerden açılır.
    private static PendingIntent openIntent(Context context, int appWidgetId, int typeIndex, TefekkurWidgetData.Item item) {
        String url = PrayerWidgetData.BASE_URL + "/tefekkur?bolum=" + TefekkurWidgetData.SECTIONS[typeIndex];
        if (item != null && item.id.matches("[0-9a-fA-F]{24}")) url += "&kart=" + item.id;
        Uri uri = Uri.parse(url);
        Intent intent = new Intent(Intent.ACTION_VIEW, uri, context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 20000 + appWidgetId, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Paylaş: metin + kaynakla sistemin paylaşım penceresi.
    private static PendingIntent shareIntent(Context context, int appWidgetId, TefekkurWidgetData.Item item) {
        StringBuilder text = new StringBuilder(item.text);
        if (!item.source.isEmpty()) text.append("\n— ").append(item.source);
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, text.toString());
        Intent chooser = Intent.createChooser(send, "Paylaş").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 30000 + appWidgetId, chooser,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent hourIntent(Context context) {
        Intent intent = new Intent(context, TefekkurWidgetReceiver.class).setAction(ACTION_HOUR);
        return PendingIntent.getBroadcast(context, 4, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Uyandırmayan (RTC) alarm: ekran kapalıyken cihaz uyandırılmaz, ekran açılınca gecikmiş alarm hemen gelir.
    // Saat başından birkaç dakika sapması önemsiz olduğu için kesin alarm gerekmez.
    private static void scheduleNextHour(Context context, long now) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        alarms.setWindow(AlarmManager.RTC, TefekkurWidgetData.nextHourAt(now) + 1000L, 2 * 60 * 1000L, hourIntent(context));
    }

    private static void cancelAlarm(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(hourIntent(context));
    }
}

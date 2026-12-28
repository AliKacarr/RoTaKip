package net.rotakip.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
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
import java.util.Arrays;

// Zikirmatik ana ekran aracını çizer (ilk yerleşim 2x2: ZikirmatikWidgetProvider ya da 1x1:
// ZikirmatikWidgetMiniProvider; ikisi de 1x1'e kadar küçülür, iki yönde büyür). Sayaç uygulamadaki
// Zikirmatik ile ortaktır (ZikirmatikWidgetData). Düzen aracın boyutuna göre seçilir:
// - dikey (widget_zikirmatik): üstte ‹ zikir adı ›, 200 dp ve üstünde Arapça yazı, ortada halka + sayı, altta
//   "Tur 2 · Toplam 83" ve Sıfırla (2x2'de Arapça yazı yoktur: yer halkaya kalır);
// - şerit (widget_zikirmatik_row, alçak ve geniş): solda halka, ortada ad + tur/toplam, sağda Sıfırla;
// - yalnız halka (1x1'de widget_zikirmatik_square; diğer dar araçlarda dikey düzenin başlık ve alt satırı gizli).
// Halka bit eşlem değil: halka şeklinin seviyesi (setImageLevel) ilerlemeyi gösterir, her dokunuşta yalnız birkaç
// sayı gider. Adın dışında aracın her yerine dokunmak bir sayar (ZikirmatikWidgetReceiver); ada dokunmak uygulamada
// Zikirmatik'i açar. Tema (Koyu, Açık, Yeşil, Mavi + opaklık) diğer araçlarla ortaktır (PrayerWidgetTheme).
final class ZikirmatikWidgetRenderer {

    static final String ACTION_TAP = "net.rotakip.app.ZIKIRMATIK_TAP";
    static final String ACTION_PREV = "net.rotakip.app.ZIKIRMATIK_PREV";
    static final String ACTION_NEXT = "net.rotakip.app.ZIKIRMATIK_NEXT";
    static final String ACTION_RESET = "net.rotakip.app.ZIKIRMATIK_RESET";

    private static final int MODE_VERTICAL = 0;
    private static final int MODE_ROW = 1;
    private static final int MODE_RING = 2;

    // 1x1 aracın yaklaşık boyutu: ayar ekranındaki önizleme ve başlatıcının henüz boyut bildirmediği ilk çizim.
    static final float MINI_SIZE_DP = 84;

    // Halkanın en kısa yayı: sayılmışsa ilerleme hiç görünmez olmasın (sitedeki %0,5 gibi).
    private static final int MIN_LEVEL = 60;

    private ZikirmatikWidgetRenderer() {}

    // Ana ekrandaki bütün Zikirmatik araçları (2x2 ve 1x1 olarak eklenenler).
    static int[] widgetIds(Context context) {
        int[] regular = widgetIds(context, ZikirmatikWidgetProvider.class);
        int[] mini = widgetIds(context, ZikirmatikWidgetMiniProvider.class);
        int[] all = Arrays.copyOf(regular, regular.length + mini.length);
        System.arraycopy(mini, 0, all, regular.length, mini.length);
        return all;
    }

    static int[] widgetIds(Context context, Class<? extends ZikirmatikWidgetProvider> provider) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, provider));
    }

    static boolean isZikirmatikWidget(Context context, int appWidgetId) {
        return isProvider(context, appWidgetId, ZikirmatikWidgetProvider.class) || isMini(context, appWidgetId);
    }

    // 1x1 olarak eklenmiş araç mı (sonradan büyütülmüş olabilir).
    static boolean isMini(Context context, int appWidgetId) {
        return isProvider(context, appWidgetId, ZikirmatikWidgetMiniProvider.class);
    }

    private static boolean isProvider(Context context, int appWidgetId, Class<?> provider) {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(appWidgetId);
        return info != null && provider.getName().equals(info.provider.getClassName());
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = widgetIds(context);
        if (ids.length == 0) return;
        ZikirmatikWidgetData.State state = ZikirmatikWidgetData.load(context);
        long now = System.currentTimeMillis();
        for (int id : ids) {
            float[] size = widgetSizeDp(context, manager.getAppWidgetOptions(id), isMini(context, id) ? MINI_SIZE_DP : 170);
            manager.updateAppWidget(id, build(context, id, size[0], size[1], PrayerWidgetTheme.load(context, id), state, now));
        }
    }

    // Dikey ekranda genişlik en küçük, yükseklik en büyük değerdir; yatayda tersi (AppWidgetManager belgeleri).
    // Başlatıcı boyutu henüz bildirmediyse ilk yerleşimin boyutu (fallbackDp) kullanılır.
    private static float[] widgetSizeDp(Context context, Bundle options, float fallbackDp) {
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int width = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new float[] { width > 0 ? width : fallbackDp, height > 0 ? height : fallbackDp };
    }

    static RemoteViews build(Context context, int appWidgetId, float widthDp, float heightDp, PrayerWidgetTheme theme) {
        return build(context, appWidgetId, widthDp, heightDp, theme, ZikirmatikWidgetData.load(context), System.currentTimeMillis());
    }

    private static RemoteViews build(Context context, int appWidgetId, float widthDp, float heightDp,
                                     PrayerWidgetTheme theme, ZikirmatikWidgetData.State state, long now) {
        int mode = heightDp < 120 ? (widthDp >= 170 ? MODE_ROW : MODE_RING) : widthDp < 100 ? MODE_RING : MODE_VERTICAL;
        // 1x1 hücre, uygulama adı için uzundur: zemin vakit sayacındaki gibi üste yaslı bir kare olur, uygulama
        // ikonlarıyla hizalanır (WidgetCellAlignment; halkayı kareye düzen kendisi ortalar). Daha uzun araçta (1x2) zemin bütün alanı kaplar.
        boolean square = mode == MODE_RING && heightDp > widthDp * 1.05f && heightDp <= widthDp * 1.8f;
        RemoteViews views = new RemoteViews(context.getPackageName(), mode == MODE_ROW ? R.layout.widget_zikirmatik_row
            : square ? R.layout.widget_zikirmatik_square : R.layout.widget_zikirmatik);
        if (square) {
            views.setViewPadding(R.id.widget_root, 0, WidgetCellAlignment.squareTopPx(context, widthDp, heightDp), 0, 0);
        } else if (mode != MODE_ROW) {
            // Boyut değişince aynı görünüm yeniden kullanılabilir: iç boşluk her çizimde verilir (dikey düzendeki
            // değerler widget_zikirmatik.xml ile aynı; halkanın kendi 2 dp üst boşluğu vardır).
            float density = context.getResources().getDisplayMetrics().density;
            boolean ringOnly = mode == MODE_RING;
            int side = Math.round((ringOnly ? 5 : 6) * density);
            int top = Math.round((ringOnly ? 3 : 8) * density);
            int bottom = Math.round((ringOnly ? 5 : 10) * density);
            views.setViewPadding(R.id.widget_content, side, top, side, bottom);
        }
        views.setInt(R.id.widget_bg, "setColorFilter", theme.background);
        views.setInt(R.id.widget_bg, "setImageAlpha", Math.round(theme.opacity * 255 / 100f));

        ZikirmatikWidgetData.Counter counter = state.counter();
        boolean hasTarget = counter.target > 0;
        boolean resetAsked = now < ZikirmatikWidgetData.resetConfirmUntil(context);
        boolean lapShown = now < ZikirmatikWidgetData.lapMessageUntil(context) && counter.laps > 0;

        // Dikey düzende sayı ve hedef halkanın iç karesine kendiliğinden sığar (Android 8+, widget_zikirmatik.xml
        // autoSize). Şerit düzeninde ve Android 8 öncesinde yazı boyutu halkanın tahmini çapından (dp) hesaplanır.
        boolean arabic = false;
        boolean arrows = false;
        float ring;
        if (mode == MODE_ROW) {
            ring = heightDp - 16;
        } else if (mode == MODE_RING) {
            ring = Math.min(widthDp, heightDp) - 12;
        } else {
            arabic = heightDp >= 200;
            arrows = widthDp >= 130;
            ring = Math.min(widthDp - 20, heightDp - 18 - 28 - 26 - (arabic ? 34 : 0));
        }
        ring = Math.max(ring, 36);
        boolean autoFit = mode != MODE_ROW && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O;

        // Halka: iz (yazı rengi, çizimdeki %20 saydamlıkla) + ilerleme (temanın vurgu rengi). Yerleşimdeki örnek yay
        // yalnız araç seçicideki önizleme içindir; burada seviyesiyle çizilen halka konur.
        views.setImageViewResource(R.id.zikir_ring_progress, R.drawable.widget_zikirmatik_ring_progress);
        views.setInt(R.id.zikir_ring_track, "setColorFilter", theme.text);
        views.setInt(R.id.zikir_ring_progress, "setColorFilter", theme.accent);
        float ratio = hasTarget ? counter.count / (float) counter.target : (counter.count % 100) / 100f;
        int level = Math.round(ratio * 10000);
        if (counter.count > 0) level = Math.max(level, MIN_LEVEL);
        views.setInt(R.id.zikir_ring_progress, "setImageLevel", level);

        String count = String.valueOf(counter.count);
        views.setTextViewText(R.id.zikir_count, count);
        views.setTextColor(R.id.zikir_count, theme.text);
        if (!autoFit) {
            views.setTextViewTextSize(R.id.zikir_count, TypedValue.COMPLEX_UNIT_DIP, ring * countFactor(count.length()));
        }
        boolean targetShown = hasTarget && (autoFit || ring >= 54);
        views.setViewVisibility(R.id.zikir_target, targetShown ? View.VISIBLE : View.GONE);
        if (targetShown) {
            views.setTextViewText(R.id.zikir_target, "/ " + counter.target);
            views.setTextColor(R.id.zikir_target, theme.muted);
            if (!autoFit) {
                views.setTextViewTextSize(R.id.zikir_target, TypedValue.COMPLEX_UNIT_DIP, clamp(ring * 0.12f, 9, 14));
            }
        }

        PendingIntent tap = action(context, ACTION_TAP);
        views.setOnClickPendingIntent(R.id.widget_root, tap);
        views.setOnClickPendingIntent(R.id.zikir_tap, tap);
        views.setContentDescription(R.id.zikir_tap, state.label() + ": " + counter.count
            + (hasTarget ? " / " + counter.target : "") + ", " + counter.laps + " tur. Saymak için dokunun.");

        if (square) return views;
        if (mode == MODE_RING) {
            views.setViewVisibility(R.id.zikir_header, View.GONE);
            views.setViewVisibility(R.id.zikir_arabic, View.GONE);
            views.setViewVisibility(R.id.zikir_footer, View.GONE);
            return views;
        }

        views.setTextViewText(R.id.zikir_name, state.label());
        views.setTextColor(R.id.zikir_name, theme.text);
        if (mode == MODE_VERTICAL) {
            views.setViewVisibility(R.id.zikir_header, View.VISIBLE);
            // Ada dokunmak uygulamada Zikirmatik'i açar (hedef, zikir yazısı ve "Tümünü sil" orada).
            views.setOnClickPendingIntent(R.id.zikir_name, openIntent(context, appWidgetId));
            views.setViewVisibility(R.id.zikir_prev, arrows ? View.VISIBLE : View.GONE);
            views.setViewVisibility(R.id.zikir_next, arrows ? View.VISIBLE : View.GONE);
            if (arrows) {
                views.setInt(R.id.zikir_prev, "setColorFilter", theme.muted);
                views.setInt(R.id.zikir_next, "setColorFilter", theme.muted);
                views.setOnClickPendingIntent(R.id.zikir_prev, action(context, ACTION_PREV));
                views.setOnClickPendingIntent(R.id.zikir_next, action(context, ACTION_NEXT));
            }
            String text = state.text();
            boolean textShown = arabic && !text.isEmpty();
            views.setViewVisibility(R.id.zikir_arabic, textShown ? View.VISIBLE : View.GONE);
            if (textShown) {
                views.setTextViewText(R.id.zikir_arabic, text);
                views.setTextColor(R.id.zikir_arabic, theme.text);
            }
            views.setViewVisibility(R.id.zikir_footer, View.VISIBLE);
        } else {
            views.setOnClickPendingIntent(R.id.zikir_info, tap);
        }

        // Tur tamamlanınca alt satır birkaç saniye "N. tur tamamlandı" yazar (vurgu renginde).
        views.setTextViewText(R.id.zikir_stats, lapShown
            ? counter.laps + ". tur tamamlandı"
            : "Tur " + counter.laps + " · Toplam " + counter.total);
        views.setTextColor(R.id.zikir_stats, lapShown ? theme.accent : theme.muted);

        // Sıfırla: ilk dokunuşta "Sıfırla?" sorar, ikincisi sıfırlar (ZikirmatikWidgetReceiver).
        views.setViewVisibility(R.id.zikir_reset_icon, resetAsked ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.zikir_reset_confirm, resetAsked ? View.VISIBLE : View.GONE);
        views.setInt(R.id.zikir_reset_icon, "setColorFilter", theme.muted);
        views.setTextColor(R.id.zikir_reset_confirm, theme.accent);
        views.setInt(R.id.zikir_reset_confirm, "setBackgroundResource",
            "acik".equals(theme.key) ? R.drawable.widget_tefekkur_pill_light : R.drawable.widget_tefekkur_pill_dark);
        views.setOnClickPendingIntent(R.id.zikir_reset, action(context, ACTION_RESET));
        views.setContentDescription(R.id.zikir_reset, resetAsked ? "Sıfırlamak için yeniden dokunun" : "Sayacı sıfırla");
        return views;
    }

    // Sayının yazı boyutu halkanın çapına oranla; basamak arttıkça küçülür (iç çap ≈ %80).
    private static float countFactor(int digits) {
        if (digits <= 2) return 0.34f;
        if (digits == 3) return 0.28f;
        if (digits == 4) return 0.22f;
        return 0.18f;
    }

    private static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    // Dokunuşlar ön plan yayını olarak gönderilir: kuyrukta beklemez, sayaç hemen güncellenir.
    private static PendingIntent action(Context context, String action) {
        Intent intent = new Intent(context, ZikirmatikWidgetReceiver.class)
            .setAction(action)
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent openIntent(Context context, int appWidgetId) {
        Uri uri = Uri.parse(PrayerWidgetData.BASE_URL + "/tesbihat?arac=zikirmatik");
        Intent intent = new Intent(Intent.ACTION_VIEW, uri, context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 50000 + appWidgetId, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}

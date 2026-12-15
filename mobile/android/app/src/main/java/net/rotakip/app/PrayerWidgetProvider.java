package net.rotakip.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

// Namaz vakti aracı, kare (2x2) boyut. Çizim ve zamanlama PrayerWidgetRenderer'dadır.
public class PrayerWidgetProvider extends AppWidgetProvider {

    // Bildirimler panelinden sabitlenen araç ana ekrana eklendi (PrayerWidgetPlugin.pin). Bu alıcı dışa kapalı
    // olduğu için yayını yalnız uygulamanın kendi PendingIntent'i gönderebilir.
    static final String ACTION_PINNED = "net.rotakip.app.PRAYER_WIDGET_PINNED";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_PINNED.equals(intent.getAction())) {
            openThemeScreen(context, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID));
            return;
        }
        super.onReceive(context, intent);
    }

    // Başlatıcılar sabitlenen araçta ayar ekranını kendiliğinden açmaz; tema ekranını uygulama açar. Uygulama o anda
    // ekranda olduğu için (sabitleme penceresi onun üstünde açılır) etkinlik başlatılabilir.
    private static void openThemeScreen(Context context, int appWidgetId) {
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return;
        Intent intent = new Intent(context, PrayerWidgetConfigActivity.class)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
            .putExtra(PrayerWidgetConfigActivity.EXTRA_PINNED, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
        } catch (Exception error) {
            // Açılamazsa araç varsayılan temayla kalır; Android 12+'da araca uzun basıp ayarlanabilir.
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        PrayerWidgetRenderer.refreshInBackground(context, goAsync());
    }

    // Araç büyütülüp küçültülünce yazı boyutu yeniden hesaplanır.
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int appWidgetId, Bundle options) {
        PrayerWidgetRenderer.updateAll(context, false);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        for (int id : appWidgetIds) PrayerWidgetTheme.delete(context, id);
    }

    // Son araç da kaldırılınca alarm iptal edilir (updateAll araç bulamayınca iptal eder).
    @Override
    public void onDisabled(Context context) {
        PrayerWidgetRenderer.updateAll(context, false);
    }
}

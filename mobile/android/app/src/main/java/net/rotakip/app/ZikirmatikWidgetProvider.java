package net.rotakip.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

// Zikirmatik ana ekran aracı (ilk yerleşim 2x2; 1x1 olanı ZikirmatikWidgetMiniProvider). Sayaç uygulamadaki Zikirmatik ile ortaktır (ZikirmatikWidgetData);
// çizim ZikirmatikWidgetRenderer'da, dokunuşlar ZikirmatikWidgetReceiver'da, tema ekranı namaz vakti araçlarıyla
// ortak (PrayerWidgetConfigActivity), sabitleme PrayerWidgetPlugin.pin({ size: 'zikirmatik' }) ile. Ağ kullanmaz,
// alarm kurmaz.
public class ZikirmatikWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        ZikirmatikWidgetRenderer.updateAll(context.getApplicationContext());
    }

    // Araç büyütülüp küçültülünce düzen (dikey / şerit / yalnız halka) ve yazı boyutları yeniden seçilir.
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int appWidgetId, Bundle options) {
        ZikirmatikWidgetRenderer.updateAll(context.getApplicationContext());
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        for (int id : appWidgetIds) PrayerWidgetTheme.delete(context, id);
    }
}

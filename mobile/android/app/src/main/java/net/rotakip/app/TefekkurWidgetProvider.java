package net.rotakip.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

// "Tefekkür" ana ekran araçlarının (4x2) ortak davranışı; türü alt sınıf belirler (TefekkurWidgetRenderer.typeOf):
// Bir Ayet, Bir Hadis, Bir Vecize (Risale-i Nur) ve Karışık. Çizim ve saat başı alarmı TefekkurWidgetRenderer'da,
// tema ekranı namaz vakti araçlarıyla ortak (PrayerWidgetConfigActivity), sabitleme PrayerWidgetPlugin.pin'de.
public abstract class TefekkurWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        TefekkurWidgetRenderer.refreshInBackground(context, goAsync());
    }

    // Araç büyütülüp küçültülünce başlık/kaynak satırının sığıp sığmadığı yeniden hesaplanır.
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int appWidgetId, Bundle options) {
        TefekkurWidgetRenderer.updateAll(context);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        for (int id : appWidgetIds) PrayerWidgetTheme.delete(context, id);
    }

    // Son araç da kaldırılınca saat başı alarmı iptal edilir (updateAll araç bulamayınca iptal eder).
    @Override
    public void onDisabled(Context context) {
        TefekkurWidgetRenderer.updateAll(context);
    }
}

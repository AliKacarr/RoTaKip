package net.rotakip.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

// "Alışkanlıklarım" ana ekran aracı (ilk yerleşim 4x2, iki yönde boyutlandırılabilir). Bir okuma grubunun
// bugünkü alışkanlıkları araçtan işaretlenir. Çizim HabitWidgetRenderer'da, veri ve sunucu HabitWidgetData'da,
// grup + tema seçimi PrayerWidgetConfigActivity'de, sabitleme PrayerWidgetPlugin.pin({ size: 'aliskanlik' })'te.
public class HabitWidgetProvider extends AppWidgetProvider {

    // Uygulamadan sabitlenen araç ana ekrana eklendi; grup sitede seçiliyse (grup sayfası) yayınla gelir.
    // Dışa kapalı alıcı: yayını yalnız uygulamanın kendi PendingIntent'i gönderebilir.
    static final String ACTION_PINNED = "net.rotakip.app.HABIT_WIDGET_PINNED";
    static final String EXTRA_GROUP_NAME = "rotakip_group_name";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_PINNED.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return;
            String groupId = intent.getStringExtra(HabitWidgetRenderer.EXTRA_GROUP);
            if (groupId != null && !groupId.isEmpty()) {
                HabitWidgetData.setGroup(context, id, groupId, intent.getStringExtra(EXTRA_GROUP_NAME));
            }
            HabitWidgetRenderer.refreshInBackground(context, goAsync(), groupId);
            // Başlatıcılar sabitlenen araçta ayar ekranını kendiliğinden açmaz; tema (ve grup) ekranını uygulama açar.
            // Uygulama o anda ekranda olduğu için (sabitleme penceresi onun üstünde açılır) etkinlik başlatılabilir.
            try {
                context.startActivity(HabitWidgetRenderer.configScreen(context, id));
            } catch (Exception error) {
                // Açılamazsa araç varsayılan temayla kalır; Android 12+'da araca uzun basıp ayarlanabilir.
            }
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        HabitWidgetRenderer.forgetDrawn();
        HabitWidgetRenderer.refreshInBackground(context, goAsync(), null);
    }

    // Araç büyütülüp küçültülünce haplar satırlara, alışkanlıklar sayfalara yeniden bölünür.
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int appWidgetId, Bundle options) {
        HabitWidgetRenderer.updateAll(context);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        int[] remaining = HabitWidgetRenderer.widgetIds(context);
        for (int id : appWidgetIds) {
            PrayerWidgetTheme.delete(context, id);
            HabitWidgetData.forgetWidget(context, id, remaining);
        }
    }

    // Son araç da kaldırılınca alarmlar iptal edilir (updateAll araç bulamayınca iptal eder).
    @Override
    public void onDisabled(Context context) {
        HabitWidgetRenderer.updateAll(context);
    }
}

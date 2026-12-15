package net.rotakip.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

// ESKİ 1x1 "Tesbihat" aracı: yerini gerçek kısayol aldı (TesbihatShortcut; araç hücrede uygulama ikonlarından
// farklı hizada duruyor ve klasöre konamıyordu). Önceden eklenmiş araçlar bozulmasın diye kayıtlıdır; araç listesinden
// gizlidir (hide_from_picker, Android 13 öncesinde TesbihatShortcut.retireLegacyWidget bileşeni kapatır).
// Kitap ikonu + "Tesbihat" yazısı. Dokununca uygulama
// https://rotakip.net/tesbihat?vakit=simdi adresiyle açılır (MainActivity.appLinkUrl: soğuk açılışta o adres
// yüklenir, uygulama açıksa window.navigateRoTaKip ile geçilir); site o anki vaktin tesbihatını açar
// (tesbihat-tab.js `CURRENT_VAKIT`). Vakit hesabı sitede olduğu için aracın kendisi hiç güncellenmez.
public class TesbihatShortcutProvider extends AppWidgetProvider {

    static final String CURRENT_TESBIHAT_URL = TesbihatShortcut.URL;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_tesbihat_shortcut);
        views.setOnClickPendingIntent(R.id.tesbihat_shortcut_root, openIntent(context));
        for (int id : appWidgetIds) manager.updateAppWidget(id, views);
    }

    private static PendingIntent openIntent(Context context) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(CURRENT_TESBIHAT_URL), context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}

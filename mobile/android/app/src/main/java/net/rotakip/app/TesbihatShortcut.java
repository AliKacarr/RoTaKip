package net.rotakip.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;

// Ana ekrandaki "Tesbihat" kısayolu: dokununca uygulama https://rotakip.net/tesbihat?vakit=simdi ile açılır
// (MainActivity.appLinkUrl), site o anki vaktin tesbihatını açar (tesbihat-tab.js CURRENT_VAKIT).
// Araç (widget) değil, gerçek kısayoldur: başlatıcı onu uygulama ikonları gibi çizer (aynı hiza ve boy) ve
// klasörlere konabilir. İki yoldan eklenir: Tesbihat › Ana ekran araçları › "Tesbihat kısayolu" (PrayerWidgetPlugin.pin →
// requestPin) ve başlatıcının araç listesi (TesbihatShortcutActivity, CREATE_SHORTCUT).
// Önceki sürümlerdeki 1x1 araç (TesbihatShortcutProvider) eklenmiş olanlarda çalışmaya devam eder, listeden kalkar.
final class TesbihatShortcut {

    static final String ID = "tesbihat";
    static final String URL = "https://rotakip.net/tesbihat?vakit=simdi";

    private TesbihatShortcut() {}

    static ShortcutInfoCompat info(Context context) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(URL), context, MainActivity.class);
        return new ShortcutInfoCompat.Builder(context, ID)
            .setShortLabel(context.getString(R.string.tesbihat_shortcut_label))
            .setLongLabel(context.getString(R.string.tesbihat_shortcut_label))
            .setIcon(IconCompat.createWithResource(context, R.mipmap.ic_shortcut_tesbihat))
            .setIntent(intent)
            .build();
    }

    static boolean canPin(Context context) {
        return ShortcutManagerCompat.isRequestPinShortcutSupported(context);
    }

    // Başlatıcının "Ana ekrana ekle" penceresini açar; eklenince TesbihatShortcutPinnedReceiver onay toast'ı gösterir.
    static boolean requestPin(Context context) {
        return requestPin(context, info(context));
    }

    // Kitap kısayolları da (BookShortcut) buradan eklenir.
    static boolean requestPin(Context context, ShortcutInfoCompat shortcut) {
        if (!canPin(context)) return false;
        Intent pinned = new Intent(context, TesbihatShortcutPinnedReceiver.class)
            .putExtra(TesbihatShortcutPinnedReceiver.EXTRA_LABEL, shortcut.getShortLabel().toString());
        PendingIntent callback = PendingIntent.getBroadcast(context, 2, pinned,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            return ShortcutManagerCompat.requestPinShortcut(context, shortcut, callback.getIntentSender());
        } catch (Exception error) {
            return false;
        }
    }

    static int pinnedCount(Context context) {
        try {
            return ShortcutManagerCompat.getShortcuts(context, ShortcutManagerCompat.FLAG_MATCH_PINNED).size();
        } catch (Exception error) {
            return 0;
        }
    }

    // Eski 1x1 araç hiç eklenmemişse bileşeni kapatılır: araç listesinde iki "Tesbihat" görünmez (Android 13+'da
    // hide_from_picker zaten gizler; bu, eski sürümler içindir). Eklenmiş araç varsa bozulmasın diye dokunulmaz.
    static void retireLegacyWidget(Context context) {
        ComponentName provider = new ComponentName(context, TesbihatShortcutProvider.class);
        PackageManager packages = context.getPackageManager();
        try {
            if (packages.getComponentEnabledSetting(provider) == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) return;
            if (AppWidgetManager.getInstance(context).getAppWidgetIds(provider).length > 0) return;
            packages.setComponentEnabledSetting(provider, PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP);
        } catch (Exception error) {
            // Kapatılamazsa araç listede kalır; kısayol yine çalışır.
        }
    }
}

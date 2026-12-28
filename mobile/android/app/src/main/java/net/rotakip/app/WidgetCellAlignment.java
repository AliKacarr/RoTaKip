package net.rotakip.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;

// Tek hücrelik araçların kare zeminini uygulama ikonlarıyla aynı hizaya getirir. Kare çoğu ana ekran uygulamasında
// hücrenin üstüne yaslanınca ikonla hizalıdır (ör. Pixel); Xiaomi'ninki ikonları biraz daha aşağıya çizer, orada
// kare de o kadar aşağı kaydırılır.
final class WidgetCellAlignment {

    // Xiaomi / Redmi (com.miui.home) ve POCO (com.mi.android.globallauncher) ana ekranları.
    private static final String[] LOW_ICON_LAUNCHERS = { "com.miui.home", "com.mi.android.globallauncher" };
    // Ekran görüntüsünden ölçüldü: ikonun ortası, üste yaslı karenin ortasından 17 piksel (2,75 yoğunlukta) aşağıda.
    private static final float LOW_ICON_OFFSET_DP = 6;

    private WidgetCellAlignment() {}

    // Karenin üstünde bırakılacak boşluk (piksel); kare hücrenin altından taşmasın diye boş yerin yarısını geçmez.
    static int squareTopPx(Context context, float widthDp, float heightDp) {
        if (!isLowIconLauncher(context)) return 0;
        float offset = Math.min(LOW_ICON_OFFSET_DP, Math.max(0, heightDp - widthDp) / 2);
        return Math.round(offset * context.getResources().getDisplayMetrics().density);
    }

    // Varsayılan ana ekran uygulaması (Android 11+ için AndroidManifest.xml'deki <queries> gerekir).
    private static boolean isLowIconLauncher(Context context) {
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        ResolveInfo info = context.getPackageManager().resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
        if (info == null || info.activityInfo == null) return false;
        for (String launcher : LOW_ICON_LAUNCHERS) {
            if (launcher.equals(info.activityInfo.packageName)) return true;
        }
        return false;
    }
}

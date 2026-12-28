package net.rotakip.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.graphics.drawable.IconCompat;

// Kitaplık'taki bir kitabın ana ekran kısayolu: https://rotakip.net/kitaplik?kitap=<slug> açar, site kitabı kalınan
// yerden gösterir. Kitabın adı ve ikonu siteden gelir (tesbihat-shortcut.js); her kitap ayrı bir kısayoldur.
final class BookShortcut {

    private static final String URL = "https://rotakip.net/kitaplik?kitap=";
    private static final int MAX_TITLE = 80;
    private static final int MAX_ICON_CHARS = 1_000_000;
    private static final int MAX_ICON_PX = 512;

    private BookShortcut() {}

    // iconBase64: uyarlanabilir ikonun tamamı (108dp'lik kare PNG; şeklini başlatıcı keser). Veri geçersizse false.
    static boolean requestPin(Context context, String slug, String title, String iconBase64) {
        if (slug == null || !slug.matches("[a-z0-9-]{1,80}")) return false;
        String label = title == null ? "" : title.trim();
        if (label.isEmpty() || label.length() > MAX_TITLE) return false;
        Bitmap icon = decodeIcon(iconBase64);
        if (icon == null) return false;
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(URL + slug), context, MainActivity.class);
        return TesbihatShortcut.requestPin(context, new ShortcutInfoCompat.Builder(context, "kitap-" + slug)
            .setShortLabel(label)
            .setLongLabel(label)
            .setIcon(IconCompat.createWithAdaptiveBitmap(icon))
            .setIntent(intent)
            .build());
    }

    private static Bitmap decodeIcon(String base64) {
        if (base64 == null || base64.isEmpty() || base64.length() > MAX_ICON_CHARS) return null;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outWidth > MAX_ICON_PX || bounds.outHeight != bounds.outWidth) return null;
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}

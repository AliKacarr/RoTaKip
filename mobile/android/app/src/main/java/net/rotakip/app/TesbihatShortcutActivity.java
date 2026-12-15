package net.rotakip.app;

import android.app.Activity;
import android.os.Bundle;
import androidx.core.content.pm.ShortcutManagerCompat;

// Başlatıcının araç listesindeki "Tesbihat" kısayolu (CREATE_SHORTCUT): seçilince ekran göstermeden kısayolu
// başlatıcıya verir (TesbihatShortcut.info); başlatıcı onu ana ekrana uygulama ikonu gibi koyar.
public class TesbihatShortcutActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_OK, ShortcutManagerCompat.createShortcutResultIntent(this, TesbihatShortcut.info(this)));
        finish();
    }
}

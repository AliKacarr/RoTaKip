package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;

// Tesbihat ya da kitap kısayolu ana ekrana eklenince başlatıcı bu yayını gönderir (TesbihatShortcut.requestPin); kullanıcı ana
// ekranda olduğu için onay sitedeki değil, yerel toast'tır. Dışa kapalıdır: yalnız uygulamanın PendingIntent'i gönderir.
public class TesbihatShortcutPinnedReceiver extends BroadcastReceiver {

    static final String EXTRA_LABEL = "label";

    @Override
    public void onReceive(Context context, Intent intent) {
        String label = intent.getStringExtra(EXTRA_LABEL);
        Toast.makeText(context.getApplicationContext(), (label == null ? "Tesbihat" : label) + " kısayolu ana ekrana eklendi",
            Toast.LENGTH_SHORT).show();
    }
}

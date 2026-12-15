package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;

// Tesbihat kısayolu ana ekrana eklenince başlatıcı bu yayını gönderir (TesbihatShortcut.requestPin); kullanıcı ana
// ekranda olduğu için onay sitedeki değil, yerel toast'tır. Dışa kapalıdır: yalnız uygulamanın PendingIntent'i gönderir.
public class TesbihatShortcutPinnedReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        Toast.makeText(context.getApplicationContext(), "Tesbihat kısayolu ana ekrana eklendi", Toast.LENGTH_SHORT).show();
    }
}

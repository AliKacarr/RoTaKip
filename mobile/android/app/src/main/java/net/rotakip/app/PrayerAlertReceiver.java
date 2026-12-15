package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Vakit uyarısı alarmı (PrayerAlerts.ACTION_ALERT). Dışa kapalıdır: yalnız uygulamanın kendi alarmı tetikler.
public class PrayerAlertReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !PrayerAlerts.ACTION_ALERT.equals(intent.getAction())) return;
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                PrayerAlerts.fire(context.getApplicationContext(), intent);
            } finally {
                pending.finish();
            }
        }, "PrayerAlert").start();
    }
}

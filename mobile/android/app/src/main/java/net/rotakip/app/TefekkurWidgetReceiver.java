package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// "Tefekkür" araçlarının saat başı alarmı (TefekkurWidgetRenderer.ACTION_HOUR): sıradaki metin çizilir, liste
// bitmek üzereyse önce yenisi indirilir. Dışa kapalıdır; alarmı yalnız uygulamanın kendisi kurar.
public class TefekkurWidgetReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !TefekkurWidgetRenderer.ACTION_HOUR.equals(intent.getAction())) return;
        TefekkurWidgetRenderer.refreshInBackground(context, goAsync());
    }
}

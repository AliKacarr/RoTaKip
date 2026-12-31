package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

// Zikirmatik aracının dokunuşları (ZikirmatikWidgetRenderer): say, önceki/sonraki zikir, iki adımlı sıfırlama.
// Araç ses çalmaz ve titremez. Dışa kapalıdır; yayınları yalnız aracın kendi PendingIntent'leri gönderir.
// "Sıfırla?" sorusu ve "N. tur tamamlandı" yazısı birkaç saniye sonra kendiliğinden kalkar: süre sonunda araç ana
// iş parçacığında yeniden çizilir. Alıcı goAsync ile açık TUTULMAZ: manifest alıcılarına yayınlar sırayla gelir, açık
// tutulan alıcı o süre boyunca sonraki dokunuşları (ör. "Sıfırla?"ya ikinci dokunuşu) bekletirdi. Süreç arada
// kapanırsa yazı bir sonraki dokunuşa kadar kalır; kararlar zaman damgasıyla verildiği için yanlış iş yapılmaz.
public class ZikirmatikWidgetReceiver extends BroadcastReceiver {

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        Context app = context.getApplicationContext();
        long now = System.currentTimeMillis();
        if (ZikirmatikWidgetRenderer.ACTION_TAP.equals(action)) {
            // Sayarken açık kalan "Sıfırla?" sorusu kapanır.
            ZikirmatikWidgetData.setResetConfirmUntil(app, 0);
            int lap = ZikirmatikWidgetData.increment(app);
            if (lap > 0) ZikirmatikWidgetData.setLapMessageUntil(app, now + ZikirmatikWidgetData.LAP_MESSAGE_MS);
            ZikirmatikWidgetRenderer.updateAll(app);
            if (lap > 0) redrawLater(app, ZikirmatikWidgetData.LAP_MESSAGE_MS);
        } else if (ZikirmatikWidgetRenderer.ACTION_PREV.equals(action) || ZikirmatikWidgetRenderer.ACTION_NEXT.equals(action)) {
            ZikirmatikWidgetData.setResetConfirmUntil(app, 0);
            ZikirmatikWidgetData.setLapMessageUntil(app, 0);
            ZikirmatikWidgetData.shiftPreset(app, ZikirmatikWidgetRenderer.ACTION_NEXT.equals(action) ? 1 : -1);
            ZikirmatikWidgetRenderer.updateAll(app);
        } else if (ZikirmatikWidgetRenderer.ACTION_RESET.equals(action)) {
            if (now < ZikirmatikWidgetData.resetConfirmUntil(app)) {
                ZikirmatikWidgetData.setResetConfirmUntil(app, 0);
                ZikirmatikWidgetData.setLapMessageUntil(app, 0);
                ZikirmatikWidgetData.resetCount(app);
                ZikirmatikWidgetRenderer.updateAll(app);
            } else {
                ZikirmatikWidgetData.setResetConfirmUntil(app, now + ZikirmatikWidgetData.RESET_CONFIRM_MS);
                ZikirmatikWidgetRenderer.updateAll(app);
                redrawLater(app, ZikirmatikWidgetData.RESET_CONFIRM_MS);
            }
        }
    }

    // Süresi dolan "Sıfırla?" / "tur tamamlandı" yazısını kaldırmak için araç biraz sonra yeniden çizilir.
    private static void redrawLater(Context app, long delayMs) {
        MAIN.postDelayed(() -> ZikirmatikWidgetRenderer.updateAll(app), delayMs + 100);
    }
}

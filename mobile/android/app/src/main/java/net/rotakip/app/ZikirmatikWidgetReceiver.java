package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

// Zikirmatik aracının dokunuşları (ZikirmatikWidgetRenderer): say, önceki/sonraki zikir, iki adımlı sıfırlama.
// Dışa kapalıdır; yayınları yalnız aracın kendi PendingIntent'leri gönderir.
// "Sıfırla?" sorusu ve "N. tur tamamlandı" yazısı birkaç saniye sonra kendiliğinden kalkar: süre sonunda araç ana
// iş parçacığında yeniden çizilir. Alıcı goAsync ile açık TUTULMAZ: manifest alıcılarına yayınlar sırayla gelir, açık
// tutulan alıcı o süre boyunca sonraki dokunuşları (ör. "Sıfırla?"ya ikinci dokunuşu) bekletirdi. Süreç arada
// kapanırsa yazı bir sonraki dokunuşa kadar kalır; kararlar zaman damgasıyla verildiği için yanlış iş yapılmaz.
public class ZikirmatikWidgetReceiver extends BroadcastReceiver {

    private static final long[] LAP_PATTERN = { 0, 60, 80, 60 };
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
            vibrate(app, lap > 0);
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
                if (ZikirmatikWidgetData.resetCount(app)) vibrate(app, false);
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

    // Arka plandaki uygulamaların dokunma titreşimi Android 9+'da yok sayılır; bildirim titreşimi olarak gönderilir.
    // Bu yüzden telefon sessizdeyse ya da bildirim titreşimi kapalıysa araç titremez. Uygulamadaki Zikirmatik'in
    // titreşim düğmesi kapalıysa da titremez (ZikirmatikWidgetData.vibration).
    @SuppressWarnings("deprecation")
    private static void vibrate(Context context, boolean lap) {
        if (!ZikirmatikWidgetData.vibration(context)) return;
        Vibrator vibrator;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = context.getSystemService(VibratorManager.class);
            vibrator = manager == null ? null : manager.getDefaultVibrator();
        } else {
            vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (vibrator == null || !vibrator.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = lap
                    ? VibrationEffect.createWaveform(LAP_PATTERN, -1)
                    : Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK)
                        : VibrationEffect.createOneShot(18, VibrationEffect.DEFAULT_AMPLITUDE);
                if (Build.VERSION.SDK_INT >= 33) {
                    vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_NOTIFICATION));
                } else {
                    vibrator.vibrate(effect, notificationAudio());
                }
            } else {
                vibrator.vibrate(lap ? LAP_PATTERN : new long[] { 0, 18 }, -1, notificationAudio());
            }
        } catch (Exception error) {
            // Titreşim olmazsa sayım yine yapılmıştır.
        }
    }

    private static AudioAttributes notificationAudio() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }
}

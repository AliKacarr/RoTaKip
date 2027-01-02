package net.rotakip.app;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Vakit geçişi alarmı (PrayerWidgetRenderer.ACTION_TICK) ve aracın yeniden kurulması gereken sistem olayları:
// açılış (alarmlar ve bildirim çubuğundaki Chronometer'ın dayandığı elapsedRealtime sıfırlanır), saat/saat dilimi değişimi,
// uygulama güncellemesi, kesin alarm izninin değişmesi.
public class PrayerWidgetReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        // Kalan dakika değişti: aracın sayacı ve bildirim çubuğundaki "… dk kaldı." yazısı yeniden çizilir
        // (alarm uygulamanın kendisinden). Sıfır geçtiyse sıradaki vakit çizilir.
        if (PrayerWidgetRenderer.ACTION_MINUTE.equals(action)) {
            PrayerWidgetRenderer.redrawMinute(context.getApplicationContext());
            return;
        }
        // Bekçi: alarm zinciri kopmuş. Vakit geçişi gibi işlenir; araç, bildirim ve vakit uyarıları yeniden kurulur.
        boolean ownAlarm = PrayerWidgetRenderer.ACTION_TICK.equals(action)
            || PrayerWidgetRenderer.ACTION_WATCHDOG.equals(action);
        if (!ownAlarm
            && !Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !Intent.ACTION_TIME_CHANGED.equals(action)
            && !Intent.ACTION_TIMEZONE_CHANGED.equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            && !AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            return;
        }
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            PrayerAlerts.removeObsoleteSoundChannels(context);
        }
        // Sistem olaylarında Tefekkür ve alışkanlık araçları da yeniden çizilir ve saat başı alarmı yeniden kurulur (ağsız, hızlı).
        if (!ownAlarm) {
            TefekkurWidgetRenderer.updateAll(context.getApplicationContext());
            // Alışkanlık aracı: gün değişmiş olabilir (saat ayarı) ve gece yarısı alarmı açılışta silinir.
            HabitWidgetRenderer.updateAll(context.getApplicationContext());
        }
        // Alışkanlık hatırlatması alarmı da açılışta silinir ve saat/izin değişince yeniden hesaplanmalıdır.
        HabitReminders.schedule(context.getApplicationContext());
        PrayerWidgetRenderer.refreshInBackground(context, goAsync());
    }
}

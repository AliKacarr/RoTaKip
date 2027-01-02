package net.rotakip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Alışkanlık hatırlatması alarmı (HabitReminders.ACTION_REMIND). Dışa kapalıdır: yalnız uygulamanın kendi alarmı tetikler.
public class HabitReminderReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !HabitReminders.ACTION_REMIND.equals(intent.getAction())) return;
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                HabitReminders.fire(context.getApplicationContext());
            } finally {
                pending.finish();
            }
        }, "HabitReminder").start();
    }
}

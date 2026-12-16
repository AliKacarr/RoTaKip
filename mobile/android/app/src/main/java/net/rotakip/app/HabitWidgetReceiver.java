package net.rotakip.app;

import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONObject;
import org.json.JSONTokener;

// "Alışkanlıklarım" aracının dokunuşları ve alarmları (HabitWidgetRenderer): hap seçimi / temizleme, sayfa
// okları, gece yarısı (yeni gün) ve bağlantı yokken bekleyen kaydın yeniden denenmesi. Dışa kapalıdır.
public class HabitWidgetReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (HabitWidgetRenderer.ACTION_CHIP.equals(action)) {
            String groupId = intent.getStringExtra(HabitWidgetRenderer.EXTRA_GROUP);
            String key = intent.getStringExtra(HabitWidgetRenderer.EXTRA_KEY);
            if (groupId == null || groupId.isEmpty() || key == null) return;
            HabitWidgetData.setDraft(context, groupId, key, parse(intent.getStringExtra(HabitWidgetRenderer.EXTRA_VALUE)));
            HabitWidgetRenderer.refreshInBackground(context, goAsync(), groupId);
        } else if (HabitWidgetRenderer.ACTION_PAGE.equals(action)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return;
            HabitWidgetData.setPage(context, id, HabitWidgetData.page(context, id) + intent.getIntExtra(HabitWidgetRenderer.EXTRA_DELTA, 0));
            HabitWidgetRenderer.updateAll(context);
        } else if (HabitWidgetRenderer.ACTION_DAY.equals(action)) {
            HabitWidgetData.clearMessages(context);
            HabitWidgetRenderer.refreshInBackground(context, goAsync(), null);
        } else if (HabitWidgetRenderer.ACTION_RETRY.equals(action)) {
            HabitWidgetRenderer.refreshInBackground(context, goAsync(), null);
        }
    }

    // Hapın değeri JSON'dur (10, {"done":true,"choice":"Okudum"}…); boşsa seçim temizlenir.
    private static Object parse(String raw) {
        if (raw == null || raw.isEmpty()) return null;
        try {
            Object value = new JSONTokener(raw).nextValue();
            return value == JSONObject.NULL ? null : value;
        } catch (Exception error) {
            return null;
        }
    }
}

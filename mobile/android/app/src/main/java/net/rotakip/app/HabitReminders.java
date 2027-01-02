package net.rotakip.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import org.json.JSONObject;

// Alışkanlık hatırlatması: grup sayfasının kapağındaki zil (okumalar-reminder.js). Kişi her grup için ayrı saat ve
// metin seçer; o gün (İstanbul) hiç kayıt yapmadıysa seçtiği saatte bildirim gelir.
// - Sunucu göndermez, telefon kendi alarmını kurar: internet kapalıyken de zamanında gelir. Alarm çalınca internet
//   varsa günün kaydı sunucudan sorulur (başka cihazdan kaydedilmiş olabilir), yoksa telefondaki son duruma bakılır.
//   Günün durumunu ve anahtarı "Alışkanlıklarım" aracıyla ortak HabitWidgetData tutar.
// - Bütün gruplar için tek alarm vardır: en yakın hatırlatmaya kurulur, çalınca sıradakine geçer.
// - Telefon o saatte kapalıysa açılınca aynı gün içinde gelir; gün bitince o günün hatırlatması düşer.
final class HabitReminders {

    static final String ACTION_REMIND = "net.rotakip.app.HABIT_REMINDER";
    static final String CHANNEL_ID = "aliskanlik-hatirlatmalari";
    static final int MAX_TEXT_LENGTH = 120;

    private static final String PREFS = "rotakip_habit_reminders";
    private static final String KEY_ITEMS = "items";
    private static final String DEFAULT_TEXT = "Bugünkü alışkanlıklarınızı henüz kaydetmediniz.";
    private static final int NOTIFICATION_ID = 7500;
    private static final int REQUEST_CODE = 7;
    // Alarm yayını kısa sürmelidir: sunucu bu sürede cevap vermezse telefondaki son durum kullanılır.
    private static final long CHECK_TIMEOUT_MS = 8000L;
    private static final Object LOCK = new Object();

    private HabitReminders() {}

    // ---- Kayıt: { <groupId>: { name, time: "21:00", text, handled: "YYYY-MM-DD" } } -------------------------
    // handled: hatırlatması sonuçlanmış (gösterilmiş ya da gerek kalmamış) son gün.

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONObject items(Context context) {
        try {
            return new JSONObject(prefs(context).getString(KEY_ITEMS, "{}"));
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private static void saveItems(Context context, JSONObject items) {
        // commit: alarm yayını bitince süreç kapanabilir; kayıt diske yazılmadan bitmemelidir.
        prefs(context).edit().putString(KEY_ITEMS, items.toString()).commit();
    }

    // Sunucudaki isSafeGroupId deseni (src/server/shared/group-id.js): grup kimliğinde Türkçe harf olabilir.
    static boolean isValidGroup(String groupId) {
        return groupId != null && groupId.matches("[a-zA-Z0-9_\\-çğıöşüÇĞIİÖŞÜ]+");
    }

    static boolean isValidTime(String time) {
        return time != null && time.matches("([01]\\d|2[0-3]):[0-5]\\d");
    }

    static boolean has(Context context, String groupId) {
        return items(context).has(groupId);
    }

    static boolean any(Context context) {
        return items(context).length() > 0;
    }

    static Set<String> groups(Context context) {
        Set<String> groups = new HashSet<>();
        Iterator<String> keys = items(context).keys();
        while (keys.hasNext()) groups.add(keys.next());
        return groups;
    }

    // Site için: { <groupId>: { time, text } }.
    static JSONObject list(Context context) {
        JSONObject items = items(context);
        JSONObject result = new JSONObject();
        Iterator<String> keys = items.keys();
        while (keys.hasNext()) {
            String groupId = keys.next();
            JSONObject item = items.optJSONObject(groupId);
            if (item == null) continue;
            try {
                result.put(groupId, new JSONObject().put("time", item.optString("time")).put("text", item.optString("text")));
            } catch (Exception error) {
                // JSONObject.put yalnız geçersiz sayıda hata verir.
            }
        }
        return result;
    }

    // Açar ya da günceller. Saat değişince o günün sonucu unutulur; seçilen saat bugün geçmişse ilki yarın gelir.
    static void set(Context context, String groupId, String name, String time, String text) {
        synchronized (LOCK) {
            JSONObject items = items(context);
            JSONObject previous = items.optJSONObject(groupId);
            long now = System.currentTimeMillis();
            String today = HabitWidgetData.todayKey(now);
            String handled = previous != null && time.equals(previous.optString("time")) ? previous.optString("handled")
                : PrayerWidgetData.timeAt(today, time) <= now ? today : "";
            String clean = text == null ? "" : text.trim();
            if (clean.length() > MAX_TEXT_LENGTH) clean = clean.substring(0, MAX_TEXT_LENGTH);
            String label = name != null && !name.isEmpty() ? name : previous == null ? "" : previous.optString("name");
            try {
                items.put(groupId, new JSONObject()
                    .put("name", label)
                    .put("time", time)
                    .put("text", clean)
                    .put("handled", handled));
            } catch (Exception error) {
                return;
            }
            saveItems(context, items);
        }
        schedule(context);
    }

    // Kapatır; grubu ana ekran aracı da göstermiyorsa anahtarı silinir.
    static void remove(Context context, String groupId) {
        synchronized (LOCK) {
            JSONObject items = items(context);
            if (items.remove(groupId) == null) return;
            saveItems(context, items);
        }
        cancelNotification(context, groupId);
        schedule(context);
        HabitWidgetData.releaseGroup(context, groupId);
    }

    // Çıkış ya da hesap değişimi: önceki hesabın hatırlatmaları kalmaz.
    static void clear(Context context) {
        Set<String> groups;
        synchronized (LOCK) {
            groups = groups(context);
            if (groups.isEmpty()) return;
            saveItems(context, new JSONObject());
        }
        for (String groupId : groups) cancelNotification(context, groupId);
        schedule(context);
    }

    // ---- Alarm ------------------------------------------------------------------------------------------

    // Sıradaki hatırlatma anı. Saati geçmiş ama bugün sonuçlanmamış hatırlatma (telefon kapalıydı) hemen gelir.
    private static long nextAt(JSONObject item, long now) {
        String today = HabitWidgetData.todayKey(now);
        String time = item.optString("time");
        if (!today.equals(item.optString("handled"))) {
            return Math.max(PrayerWidgetData.timeAt(today, time), now + 1000L);
        }
        return PrayerWidgetData.timeAt(HabitWidgetData.todayKey(HabitWidgetData.nextMidnight(now)), time);
    }

    static void schedule(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        JSONObject items = items(context);
        long now = System.currentTimeMillis();
        long next = Long.MAX_VALUE;
        Iterator<String> keys = items.keys();
        while (keys.hasNext()) {
            JSONObject item = items.optJSONObject(keys.next());
            if (item != null && isValidTime(item.optString("time"))) next = Math.min(next, nextAt(item, now));
        }
        Intent intent = new Intent(context, HabitReminderReceiver.class).setAction(ACTION_REMIND);
        PendingIntent alarm = PendingIntent.getBroadcast(context, REQUEST_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (next == Long.MAX_VALUE) {
            alarms.cancel(alarm);
            return;
        }
        try {
            if (PrayerWidgetRenderer.canScheduleExact(context)) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
                return;
            }
        } catch (SecurityException error) {
            // İzin tam bu sırada geri alındı: aşağıdaki kesin olmayan alarma düşülür.
        }
        // Kesin alarm izni yoksa (Android 14+ varsayılanı) en çok 10 dk gecikebilir.
        alarms.setWindow(AlarmManager.RTC_WAKEUP, next, 10 * 60 * 1000L, alarm);
    }

    // HabitReminderReceiver (arka plan iş parçacığı).
    static void fire(Context context) {
        long now = System.currentTimeMillis();
        String today = HabitWidgetData.todayKey(now);
        List<String> due = new ArrayList<>();
        synchronized (LOCK) {
            JSONObject items = items(context);
            Iterator<String> keys = items.keys();
            while (keys.hasNext()) {
                String groupId = keys.next();
                JSONObject item = items.optJSONObject(groupId);
                if (item == null || !isValidTime(item.optString("time")) || today.equals(item.optString("handled"))
                    || PrayerWidgetData.timeAt(today, item.optString("time")) > now) continue;
                due.add(groupId);
            }
            for (String groupId : due) {
                try {
                    items.optJSONObject(groupId).put("handled", today);
                } catch (Exception error) {
                    // JSONObject.put yalnız geçersiz sayıda hata verir.
                }
            }
            if (!due.isEmpty()) saveItems(context, items);
        }
        // Sıradaki alarm ağ beklenmeden kurulur: süreç bu sırada kapatılsa da zincir kopmaz.
        schedule(context);
        if (due.isEmpty()) return;

        List<String> unknown = new ArrayList<>();
        for (String groupId : due) {
            if (!isRecorded(context, groupId, today)) unknown.add(groupId);
        }
        if (unknown.isEmpty()) return;
        Thread check = new Thread(() -> {
            for (String groupId : unknown) HabitWidgetData.sync(context, groupId);
        }, "HabitReminderCheck");
        check.start();
        try {
            check.join(CHECK_TIMEOUT_MS);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
        for (String groupId : unknown) {
            if (HabitWidgetData.ERROR_MEMBER.equals(HabitWidgetData.error(context, groupId))) {
                // Kişi gruptan ayrılmış ya da grup silinmiş.
                remove(context, groupId);
            } else if (!isRecorded(context, groupId, today)) {
                show(context, groupId);
            }
        }
        HabitWidgetRenderer.updateAll(context);
    }

    // Bugün en az bir alışkanlık kaydedilmiş mi ("Okumadım" da kayıttır)? Araçta seçilip internet olmadığı için
    // bekleyen tam seçim de kayıt sayılır; zorunlu alışkanlığı eksik (kaydedilemeyen) seçim sayılmaz.
    private static boolean isRecorded(Context context, String groupId, String today) {
        JSONObject state = HabitWidgetData.state(context, groupId);
        if (HabitWidgetData.effectiveValues(state, new JSONObject(), today).length() > 0) return true;
        JSONObject values = HabitWidgetData.effectiveValues(state, HabitWidgetData.drafts(context, groupId, today), today);
        return values.length() > 0 && HabitWidgetData.missingRequired(state, values).isEmpty();
    }

    // ---- Bildirim ---------------------------------------------------------------------------------------

    private static void show(Context context, String groupId) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        JSONObject item = items(context).optJSONObject(groupId);
        if (item == null || !manager.areNotificationsEnabled()) return;
        ensureChannel(context);
        String current = HabitWidgetData.groupName(context, groupId);
        String title = !current.isEmpty() ? current : item.optString("name", "");
        String text = item.optString("text");
        if (text.isEmpty()) text = DEFAULT_TEXT;
        long now = System.currentTimeMillis();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_rotakip)
            .setColor(0xFF16805A)
            .setContentTitle(title.isEmpty() ? "Alışkanlık hatırlatması" : title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            // Gün bitince "bugün kaydetmediniz" yazısı geçersizdir.
            .setTimeoutAfter(HabitWidgetData.nextMidnight(now) - now)
            .setContentIntent(openIntent(context, groupId));
        try {
            manager.notify(groupId, NOTIFICATION_ID, builder.build());
        } catch (SecurityException error) {
            // Bildirim izni yok.
        }
    }

    // Kişi kaydını yapınca (uygulamadan ya da araçtan) ekranda kalan hatırlatma kalkar.
    static void dismissIfRecorded(Context context, String groupId) {
        if (has(context, groupId) && isRecorded(context, groupId, HabitWidgetData.todayKey(System.currentTimeMillis()))) {
            cancelNotification(context, groupId);
        }
    }

    private static void cancelNotification(Context context, String groupId) {
        NotificationManagerCompat.from(context).cancel(groupId, NOTIFICATION_ID);
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Alışkanlık hatırlatmaları",
            NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Alışkanlıklarınızı kaydetmeyi unutursanız gelen bildirim");
        manager.createNotificationChannel(channel);
    }

    // Dokununca grubun Ben bölümü açılır (App Links adresi; MainActivity). Adres gruba özel olduğu için
    // PendingIntent'ler birbirinin üzerine yazılmaz.
    private static PendingIntent openIntent(Context context, String groupId) {
        Uri uri = Uri.parse(PrayerWidgetData.BASE_URL + "/grup/" + Uri.encode(groupId) + "/?bolum=ben");
        Intent intent = new Intent(Intent.ACTION_VIEW, uri, context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 200, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}

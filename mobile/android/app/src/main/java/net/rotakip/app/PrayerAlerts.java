package net.rotakip.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONArray;
import org.json.JSONObject;

// Vakit uyarıları: her vakit için "vakitten önce" (kaç dakika önce, hangi ses) ve "vakit girince" uyarısı.
// Ayarlar Tesbihat › Bildirim ayarları sayfasından (PrayerWidgetPlugin.setAlert) gelir ve cihazda saklanır.
// Saklanan 31 günlük vakitlerden (PrayerWidgetData) sıradaki tek uyarı bulunur ve uyandıran bir alarmla kurulur;
// alarm çalınca (PrayerAlertReceiver) bildirim gösterilir ve bir sonraki kurulur. Açılış, saat değişimi ve vakitlerin
// tazelenmesinde PrayerWidgetRenderer.updateAll üzerinden yeniden hesaplanır.
// Sesler bildirim kanalına bağlıdır (Android 8+ kanal sesi sonradan değişmez): her ses için ayrı kanal vardır.
final class PrayerAlerts {

    static final String KIND_BEFORE = "once";
    static final String KIND_AT = "vakit";
    static final String[] KINDS = { KIND_BEFORE, KIND_AT };
    static final int MIN_MINUTES = 1;
    static final int MAX_MINUTES = 120;
    static final int DEFAULT_MINUTES = 30;

    static final class Sound {
        final String key;
        final String label;
        final int raw; // 0: telefonun sesi ya da titreşim

        Sound(String key, String label, int raw) {
            this.key = key;
            this.label = label;
            this.raw = raw;
        }
    }

    // Yeni bir ses eklenince mobile/scripts/generate-alert-sounds.py ile res/raw'a da eklenmelidir.
    static final Sound[] SOUNDS = {
        new Sound("telefon", "Telefonun bildirim sesi", 0),
        new Sound("ding_dong", "Ding dong", R.raw.uyari_ding_dong),
        new Sound("zil", "Çan", R.raw.uyari_zil),
        new Sound("tatli_zil", "Tatlı zil", R.raw.uyari_tatli_zil),
        new Sound("masa_saati", "Masa saati", R.raw.uyari_masa_saati),
        new Sound("titresim", "Yalnız titreşim", 0)
    };

    // Bildirim başlıkları: "Öğle vaktine 30 dakika kaldı", "Öğle vakti girdi".
    private static final String[] BEFORE_TITLES = {
        "İmsak vaktine", "Güneşin doğmasına", "Öğle vaktine", "İkindi vaktine", "Akşam vaktine", "Yatsı vaktine"
    };
    private static final String[] AT_TITLES = {
        "İmsak vakti girdi", "Güneş doğdu", "Öğle vakti girdi", "İkindi vakti girdi", "Akşam vakti girdi", "Yatsı vakti girdi"
    };

    static final String ACTION_ALERT = "net.rotakip.app.PRAYER_ALERT";
    private static final String PREFS = "rotakip_prayer_alerts";
    private static final String CHANNEL_GROUP = "vakit_uyarilari";
    private static final int NOTIFICATION_BASE_ID = 7400;
    // Alarm geç gelirse (cihaz kapalıydı, saat değişti) bundan eski uyarı gösterilmez.
    private static final long STALE_AFTER_MS = 15 * 60 * 1000L;

    private static MediaPlayer previewPlayer;

    private PrayerAlerts() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context context, String kind, int index) {
        return prefs(context).getBoolean("enabled_" + kind + "_" + index, false);
    }

    static int minutes(Context context, int index) {
        return clampMinutes(prefs(context).getInt("minutes_" + index, DEFAULT_MINUTES));
    }

    static String sound(Context context, String kind, int index) {
        String key = prefs(context).getString("sound_" + kind + "_" + index, KIND_AT.equals(kind) ? "zil" : "ding_dong");
        return findSound(key) != null ? key : "telefon";
    }

    static boolean anyEnabled(Context context) {
        for (String kind : KINDS) {
            for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
                if (isEnabled(context, kind, i)) return true;
            }
        }
        return false;
    }

    static int clampMinutes(int value) {
        return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, value));
    }

    static Sound findSound(String key) {
        for (Sound sound : SOUNDS) {
            if (sound.key.equals(key)) return sound;
        }
        return null;
    }

    static boolean isKind(String kind) {
        return KIND_BEFORE.equals(kind) || KIND_AT.equals(kind);
    }

    // Değişmeyen alanlar null/negatif verilir.
    static void update(Context context, String kind, int index, Boolean enabled, int minutes, String sound) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (enabled != null) editor.putBoolean("enabled_" + kind + "_" + index, enabled);
        if (minutes > 0 && KIND_BEFORE.equals(kind)) editor.putInt("minutes_" + index, clampMinutes(minutes));
        if (sound != null && findSound(sound) != null) editor.putString("sound_" + kind + "_" + index, sound);
        editor.apply();
    }

    // Ayar sayfası için: { once: [...], vakit: [...] } her biri { enabled, minutes?, sound }.
    static JSONObject settings(Context context) {
        JSONObject result = new JSONObject();
        try {
            for (String kind : KINDS) {
                JSONArray list = new JSONArray();
                for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
                    JSONObject item = new JSONObject();
                    item.put("vakit", PrayerWidgetData.KEYS[i]);
                    item.put("enabled", isEnabled(context, kind, i));
                    item.put("sound", sound(context, kind, i));
                    if (KIND_BEFORE.equals(kind)) item.put("minutes", minutes(context, i));
                    list.put(item);
                }
                result.put(kind, list);
            }
            JSONArray sounds = new JSONArray();
            for (Sound sound : SOUNDS) {
                sounds.put(new JSONObject().put("key", sound.key).put("label", sound.label));
            }
            result.put("sounds", sounds);
        } catch (Exception error) {
            // JSONObject.put yalnız geçersiz sayıda hata verir.
        }
        return result;
    }

    // Sıradaki uyarıyı kurar; açık uyarı yoksa alarmı iptal eder.
    static void schedule(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Next next = anyEnabled(context) ? findNext(context, System.currentTimeMillis()) : null;
        if (next == null) {
            alarms.cancel(alarmIntent(context, null));
            return;
        }
        PendingIntent intent = alarmIntent(context, next);
        try {
            if (PrayerWidgetRenderer.canScheduleExact(context)) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.at, intent);
                return;
            }
        } catch (SecurityException error) {
            // İzin tam bu sırada geri alındı: aşağıdaki kesin olmayan alarma düşülür.
        }
        // Kesin alarm izni yoksa (Android 14+ varsayılanı) en çok 10 dk gecikebilir; ayar sayfası izni ister.
        alarms.setWindow(AlarmManager.RTC_WAKEUP, next.at, 10 * 60 * 1000L, intent);
    }

    private static final class Next {
        String kind;
        int index;
        long at;      // uyarı anı
        long vakitAt; // vaktin girdiği an
    }

    private static Next findNext(Context context, long now) {
        JSONArray times = PrayerWidgetData.times(context);
        Next best = null;
        for (int row = 0; row < times.length(); row++) {
            JSONObject day = times.optJSONObject(row);
            if (day == null) continue;
            String date = day.optString("tarih");
            for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
                long vakitAt;
                try {
                    vakitAt = PrayerWidgetData.timeAt(date, day.optString(PrayerWidgetData.KEYS[i]));
                } catch (Exception error) {
                    continue;
                }
                for (String kind : KINDS) {
                    if (!isEnabled(context, kind, i)) continue;
                    long at = KIND_BEFORE.equals(kind) ? vakitAt - minutes(context, i) * 60_000L : vakitAt;
                    if (at <= now + 1000L || (best != null && at >= best.at)) continue;
                    best = new Next();
                    best.kind = kind;
                    best.index = i;
                    best.at = at;
                    best.vakitAt = vakitAt;
                }
            }
            // Satırlar tarih sırasındadır: bu günde bulunduysa sonraki günler daha geçtir.
            if (best != null && best.at < PrayerWidgetData.timeAt(date, "23:59")) break;
        }
        return best;
    }

    private static PendingIntent alarmIntent(Context context, Next next) {
        Intent intent = new Intent(context, PrayerAlertReceiver.class).setAction(ACTION_ALERT);
        if (next != null) {
            intent.putExtra("kind", next.kind)
                .putExtra("index", next.index)
                .putExtra("at", next.at)
                .putExtra("vakitAt", next.vakitAt);
        }
        return PendingIntent.getBroadcast(context, 2, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // PrayerAlertReceiver: uyarıyı gösterir (hâlâ açıksa ve geç kalmadıysa), sonra sıradakini kurar.
    static void fire(Context context, Intent intent) {
        String kind = intent.getStringExtra("kind");
        int index = intent.getIntExtra("index", -1);
        long at = intent.getLongExtra("at", 0L);
        long vakitAt = intent.getLongExtra("vakitAt", 0L);
        long now = System.currentTimeMillis();
        if (isKind(kind) && index >= 0 && index < PrayerWidgetData.KEYS.length
            && isEnabled(context, kind, index) && Math.abs(now - at) <= STALE_AFTER_MS) {
            show(context, kind, index, vakitAt);
        }
        schedule(context);
    }

    private static void show(Context context, String kind, int index, long vakitAt) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        Sound sound = findSound(sound(context, kind, index));
        String channelId = ensureChannel(context, sound);
        String time = formatTime(vakitAt);
        String title = KIND_BEFORE.equals(kind)
            ? BEFORE_TITLES[index] + " " + minutes(context, index) + " dakika kaldı"
            : AT_TITLES[index];
        String place = PrayerWidgetData.locationName(context);
        String text = (place.isEmpty() ? "" : place + " · ") + PrayerWidgetData.LABELS[index] + " " + time;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_rotakip)
            .setColor(0xFF16805A)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .setWhen(vakitAt)
            .setShowWhen(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(PrayerWidgetRenderer.openAppIntent(context));
        // Android 8 öncesinde kanal yoktur: ses ve titreşim bildirimin kendisine verilir.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            if ("titresim".equals(sound.key)) builder.setVibrate(new long[] { 0, 400, 200, 400 });
            else builder.setSound(soundUri(context, sound));
        }
        try {
            manager.notify(NOTIFICATION_BASE_ID + (KIND_AT.equals(kind) ? 10 : 0) + index, builder.build());
        } catch (SecurityException error) {
            // Bildirim izni yok.
        }
    }

    private static String formatTime(long millis) {
        java.util.Calendar at = java.util.Calendar.getInstance(PrayerWidgetData.ZONE);
        at.setTimeInMillis(millis);
        return String.format(java.util.Locale.US, "%02d:%02d",
            at.get(java.util.Calendar.HOUR_OF_DAY), at.get(java.util.Calendar.MINUTE));
    }

    private static Uri soundUri(Context context, Sound sound) {
        if (sound.raw == 0) return RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + sound.raw);
    }

    private static String ensureChannel(Context context, Sound sound) {
        String id = "vakit_uyari_" + sound.key;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return id;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(id) != null) return id;
        manager.createNotificationChannelGroup(new NotificationChannelGroup(CHANNEL_GROUP, "Vakit uyarıları"));
        NotificationChannel channel = new NotificationChannel(id, "Vakit uyarısı: " + sound.label,
            NotificationManager.IMPORTANCE_HIGH);
        channel.setGroup(CHANNEL_GROUP);
        channel.setDescription("Vakitten önce ve vakit girince gelen uyarılar (" + sound.label + ")");
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        if ("titresim".equals(sound.key)) {
            channel.setSound(null, null);
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[] { 0, 400, 200, 400 });
        } else {
            channel.setSound(soundUri(context, sound), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        }
        manager.createNotificationChannel(channel);
        return id;
    }

    // Ayar sayfasındaki ses listesinde dokunulan sesi bir kez çalar.
    static void preview(Context context, String key) {
        Sound sound = findSound(key);
        if (sound == null) return;
        Context app = context.getApplicationContext();
        stopPreview();
        if ("titresim".equals(sound.key)) {
            Vibrator vibrator = (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(new long[] { 0, 400, 200, 400 }, -1));
            } else {
                vibrator.vibrate(new long[] { 0, 400, 200, 400 }, -1);
            }
            return;
        }
        try {
            MediaPlayer player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            player.setDataSource(app, soundUri(app, sound));
            player.setOnCompletionListener(done -> stopPreview());
            player.prepare();
            player.start();
            previewPlayer = player;
        } catch (Exception error) {
            stopPreview();
        }
    }

    private static synchronized void stopPreview() {
        if (previewPlayer == null) return;
        try {
            previewPlayer.release();
        } catch (Exception error) {
            // Zaten bırakılmış.
        }
        previewPlayer = null;
    }
}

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
import androidx.core.content.FileProvider;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

// Vakit uyarıları: her vakit için "vakitten önce" (kaç dakika önce, hangi ses) ve "vakit girince" uyarısı.
// Ayarlar Tesbihat › Bildirim ayarları sayfasından (PrayerWidgetPlugin.setAlert) gelir ve cihazda saklanır.
// Saklanan 31 günlük vakitlerden (PrayerWidgetData) sıradaki tek uyarı bulunur ve uyandıran bir alarmla kurulur;
// alarm çalınca (PrayerAlertReceiver) bildirim gösterilir ve bir sonraki kurulur. Açılış, saat değişimi ve vakitlerin
// tazelenmesinde PrayerWidgetRenderer.updateAll üzerinden yeniden hesaplanır.
// Sesler bildirim kanalına bağlıdır (Android 8+ kanal sesi sonradan değişmez): her ses için ayrı kanal vardır.
// Kullanıcı cihazından ses de ekleyebilir (PrayerWidgetPlugin.pickSound): dosya uygulamanın kendi klasörüne
// (files/alert-sounds) kopyalanır ve FileProvider adresiyle kanala verilir; silinince kanalı ve dosyası da silinir.
final class PrayerAlerts {

    static final String KIND_BEFORE = "once";
    static final String KIND_AT = "vakit";
    static final String[] KINDS = { KIND_BEFORE, KIND_AT };
    static final int MIN_MINUTES = 1;
    static final int MAX_MINUTES = 120;
    static final int DEFAULT_MINUTES = 30;

    static final String SILENT = "sessiz";
    static final String VIBRATE = "titresim";
    static final String PHONE_SOUND = "telefon";
    static final String CUSTOM_PREFIX = "ozel_";
    static final int MAX_CUSTOM_SOUNDS = 10;
    static final String CUSTOM_DIR = "alert-sounds";

    static final class Sound {
        final String key;
        final String label;
        final int raw;     // 0: telefonun sesi, sessiz, titreşim ya da cihazdan eklenen ses
        final String file; // cihazdan eklenen sesin files/alert-sounds içindeki adı, yoksa null
        final String group; // ayar sayfasındaki ses listesinde başlık ("Zil ve çan", "Doğa"…); temel seçeneklerde null

        Sound(String key, String label, int raw) {
            this(key, label, raw, null, null);
        }

        Sound(String key, String label, int raw, String file) {
            this(key, label, raw, file, GROUP_CUSTOM);
        }

        Sound(String key, String label, int raw, String file, String group) {
            this.key = key;
            this.label = label;
            this.raw = raw;
            this.file = file;
            this.group = group;
        }

        boolean isCustom() {
            return file != null;
        }
    }

    static final String GROUP_CUSTOM = "Cihazdan eklenenler";
    private static final String GROUP_BELL = "Zil ve çan";
    private static final String GROUP_INSTRUMENT = "Enstrüman";
    private static final String GROUP_NATURE = "Doğa";
    private static final String GROUP_ALARM = "Alarm ve bildirim";

    // Yeni bir ses eklenince res/raw'a da eklenmelidir: sentezlenenler mobile/scripts/generate-alert-sounds.py,
    // internetten alınan CC0 kayıtlar (kaynakları orada) mobile/scripts/import-alert-sounds.py ile üretilir.
    // Anahtarlar kalıcıdır (kanal kimliği ve kayıtlı tercih); sıra ve gruplar ayar sayfasındaki listeyi belirler.
    static final Sound[] SOUNDS = {
        new Sound(SILENT, "Sessiz", 0),
        new Sound(PHONE_SOUND, "Telefonun bildirim sesi", 0),
        new Sound(VIBRATE, "Yalnız titreşim", 0),
        bundled(GROUP_BELL, "ding_dong", "Ding dong", R.raw.uyari_ding_dong),
        bundled(GROUP_BELL, "zil", "Çan", R.raw.uyari_zil),
        bundled(GROUP_BELL, "tatli_zil", "Tatlı zil", R.raw.uyari_tatli_zil),
        bundled(GROUP_BELL, "kucuk_can", "Küçük çan", R.raw.uyari_kucuk_can),
        bundled(GROUP_BELL, "el_zili", "El zili", R.raw.uyari_el_zili),
        bundled(GROUP_BELL, "resepsiyon_zili", "Resepsiyon zili", R.raw.uyari_resepsiyon_zili),
        bundled(GROUP_BELL, "kapi_zili", "Kapı zili", R.raw.uyari_kapi_zili),
        bundled(GROUP_BELL, "yankili_zil", "Yankılı zil", R.raw.uyari_yankili_zil),
        bundled(GROUP_BELL, "ruzgar_cani", "Rüzgâr çanı", R.raw.uyari_ruzgar_cani),
        bundled(GROUP_BELL, "cubuk_canlar", "Çubuk çanlar", R.raw.uyari_cubuk_canlar),
        bundled(GROUP_INSTRUMENT, "ney", "Ney", R.raw.uyari_ney),
        bundled(GROUP_INSTRUMENT, "ney_2", "Ney 2", R.raw.uyari_ney_2),
        bundled(GROUP_INSTRUMENT, "ud_ney", "Ud ve ney", R.raw.uyari_ud_ney),
        bundled(GROUP_INSTRUMENT, "davul", "Davul", R.raw.uyari_davul),
        bundled(GROUP_INSTRUMENT, "asma_davul", "Asma davul", R.raw.uyari_asma_davul),
        bundled(GROUP_INSTRUMENT, "arp", "Arp", R.raw.uyari_arp),
        bundled(GROUP_INSTRUMENT, "muzik_kutusu", "Müzik kutusu", R.raw.uyari_muzik_kutusu),
        bundled(GROUP_INSTRUMENT, "tibet_kasesi", "Tibet kâsesi", R.raw.uyari_tibet_kasesi),
        bundled(GROUP_NATURE, "kus_sesi", "Kuş sesi", R.raw.uyari_kus_sesi),
        bundled(GROUP_NATURE, "kus_sesi_2", "Kuş sesi 2", R.raw.uyari_kus_sesi_2),
        bundled(GROUP_NATURE, "bulbul", "Bülbül", R.raw.uyari_bulbul),
        bundled(GROUP_NATURE, "horoz", "Horoz", R.raw.uyari_horoz),
        bundled(GROUP_ALARM, "masa_saati", "Masa saati", R.raw.uyari_masa_saati),
        bundled(GROUP_ALARM, "calar_saat", "Çalar saat", R.raw.uyari_calar_saat),
        bundled(GROUP_ALARM, "calar_saat_2", "Çalar saat 2", R.raw.uyari_calar_saat_2),
        bundled(GROUP_ALARM, "mesaj", "Mesaj sesi", R.raw.uyari_mesaj)
    };

    private static Sound bundled(String group, String key, String label, int raw) {
        return new Sound(key, label, raw, null, group);
    }

    // Sıra PrayerWidgetData.KEYS ile aynıdır. İmsak ve güneş için ezan saati belirtilmez.
    private static final String[] BEFORE_TITLES = {
        "İmsak vaktine", "Güneşin doğmasına", "Öğle vaktine", "İkindi vaktine", "Akşam vaktine", "Yatsı vaktine"
    };
    private static final String[] AT_TITLES = {
        "İmsak Vakti", "Güneşin Doğuşu", "Öğle Ezanı Vakti", "İkindi Ezanı Vakti", "Akşam Ezanı Vakti", "Yatsı Ezanı Vakti"
    };

    static final String ACTION_ALERT = "net.rotakip.app.PRAYER_ALERT";
    private static final String PREFS = "rotakip_prayer_alerts";
    private static final String CHANNEL_GROUP = "vakit_uyarilari";
    private static final String CHANNEL_PREFIX = "vakit_uyari_";
    private static final int NOTIFICATION_BASE_ID = 7400;
    // Alarm geç gelirse (cihaz kapalıydı, saat değişti) bundan eski uyarı gösterilmez.
    private static final long STALE_AFTER_MS = 15 * 60 * 1000L;
    // Vakitler bittiğinde (sıradaki uyarı bulunamadı) yeniden deneme aralığı.
    private static final long RETRY_WHEN_EMPTY_MS = 3 * 60 * 60 * 1000L;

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
        return resolveSoundKey(context, prefs(context).getString("sound_" + kind + "_" + index, null));
    }

    static String resolveSoundKey(Context context, String savedKey) {
        // Seçim yapılmamışsa veya kayıtlı ses kaldırılmışsa telefonun bildirim sesi kullanılır.
        return findSound(context, savedKey) != null ? savedKey : PHONE_SOUND;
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

    static Sound findSound(Context context, String key) {
        if (key == null) return null;
        for (Sound sound : SOUNDS) {
            if (sound.key.equals(key)) return sound;
        }
        if (!key.startsWith(CUSTOM_PREFIX)) return null;
        for (Sound sound : customSounds(context)) {
            if (sound.key.equals(key)) return sound;
        }
        return null;
    }

    // Cihazdan eklenen sesler, eklenme sırasıyla: prefs "custom_sounds" = [{ key, label, file }].
    static List<Sound> customSounds(Context context) {
        List<Sound> list = new ArrayList<>();
        try {
            JSONArray stored = new JSONArray(prefs(context).getString("custom_sounds", "[]"));
            for (int i = 0; i < stored.length(); i++) {
                JSONObject item = stored.optJSONObject(i);
                if (item == null) continue;
                String key = item.optString("key");
                String file = item.optString("file");
                if (!key.startsWith(CUSTOM_PREFIX) || file.isEmpty()) continue;
                list.add(new Sound(key, item.optString("label", "Özel ses"), 0, file));
            }
        } catch (Exception error) {
            // Bozuk kayıt: özel ses yok sayılır.
        }
        return list;
    }

    private static void saveCustomSounds(Context context, List<Sound> list) {
        JSONArray stored = new JSONArray();
        try {
            for (Sound sound : list) {
                stored.put(new JSONObject().put("key", sound.key).put("label", sound.label).put("file", sound.file));
            }
        } catch (Exception error) {
            return;
        }
        prefs(context).edit().putString("custom_sounds", stored.toString()).apply();
    }

    static File customDir(Context context) {
        return new File(context.getApplicationContext().getFilesDir(), CUSTOM_DIR);
    }

    // Kopyalanmış dosyayı listeye ekler; yeni sesin anahtarını döner.
    static String addCustomSound(Context context, String label, String fileName) {
        List<Sound> list = customSounds(context);
        String key = fileName.contains(".") ? fileName.substring(0, fileName.lastIndexOf('.')) : fileName;
        list.add(new Sound(key, label, 0, fileName));
        saveCustomSounds(context, list);
        return key;
    }

    // Cihazdan eklenen sesi siler. Onu kullanan uyarılar telefonun bildirim sesine döner.
    static boolean removeCustomSound(Context context, String key) {
        List<Sound> list = customSounds(context);
        Sound removed = null;
        for (Sound sound : list) {
            if (sound.key.equals(key)) removed = sound;
        }
        if (removed == null) return false;
        list.remove(removed);
        saveCustomSounds(context, list);
        SharedPreferences.Editor editor = prefs(context).edit();
        for (String kind : KINDS) {
            for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
                if (key.equals(prefs(context).getString("sound_" + kind + "_" + i, null))) {
                    editor.putString("sound_" + kind + "_" + i, PHONE_SOUND);
                }
            }
        }
        editor.apply();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.deleteNotificationChannel(channelId(removed));
        }
        //noinspection ResultOfMethodCallIgnored
        new File(customDir(context), removed.file).delete();
        return true;
    }

    static boolean isKind(String kind) {
        return KIND_BEFORE.equals(kind) || KIND_AT.equals(kind);
    }

    // Değişmeyen alanlar null/negatif verilir.
    static void update(Context context, String kind, int index, Boolean enabled, int minutes, String sound) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (enabled != null) editor.putBoolean("enabled_" + kind + "_" + index, enabled);
        if (minutes > 0 && KIND_BEFORE.equals(kind)) editor.putInt("minutes_" + index, clampMinutes(minutes));
        if (sound != null && findSound(context, sound) != null) editor.putString("sound_" + kind + "_" + index, sound);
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
                JSONObject item = new JSONObject().put("key", sound.key).put("label", sound.label);
                if (sound.group != null) item.put("group", sound.group);
                sounds.put(item);
            }
            for (Sound sound : customSounds(context)) {
                sounds.put(new JSONObject().put("key", sound.key).put("label", sound.label).put("custom", true)
                    .put("group", sound.group));
            }
            result.put("sounds", sounds);
            result.put("removedSoundFallback", PHONE_SOUND);
            result.put("maxCustomSounds", MAX_CUSTOM_SOUNDS);
        } catch (Exception error) {
            // JSONObject.put yalnız geçersiz sayıda hata verir.
        }
        return result;
    }

    // Sıradaki uyarıyı kurar; açık uyarı yoksa alarmı iptal eder.
    static void schedule(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        boolean enabled = anyEnabled(context);
        Next next = enabled ? findNext(context, System.currentTimeMillis()) : null;
        if (next == null) {
            if (enabled) {
                // Açık uyarı var ama kayıtlı vakitler bitti (ör. sunucuya yeni yıl henüz eklenmedi): uyandırmayan
                // bir alarm birkaç saatte bir fire() ile vakitleri yeniden ister; gelince uyarılar kendiliğinden kurulur.
                alarms.set(AlarmManager.RTC, System.currentTimeMillis() + RETRY_WHEN_EMPTY_MS, alarmIntent(context, null));
            } else {
                alarms.cancel(alarmIntent(context, null));
            }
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

    // PrayerAlertReceiver (arka plan iş parçacığı): uyarıyı gösterir (hâlâ açıksa ve geç kalmadıysa), sonra
    // sıradakini kurar. Kayıtlı vakitler azaldıysa önce sunucudan tazelenir (PrayerWidgetData.needsFetch: 10 günden
    // az kaldıysa, saatte en fazla bir kez): ana ekran aracı ya da bildirim çubuğu olmayan, yalnız uyarı kullanan
    // telefonlar da uygulama açılmadan yeni vakitleri (ör. yeni yıl) alır. Uzantısız alarm (vakitler bittiğinde
    // RETRY_WHEN_EMPTY_MS sonra kurulan yeniden deneme) uyarı göstermez, yalnız tazeler.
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
        if (anyEnabled(context) && PrayerWidgetData.needsFetch(context, now) && PrayerWidgetData.fetch(context)) {
            // Araçlar ve bildirim çubuğu da yeni vakitlerle çizilir; uyarı orada yeniden kurulur.
            PrayerWidgetRenderer.updateAll(context, false);
        } else {
            schedule(context);
        }
        // Yalnız uyarı kullanan cihazlarda da liste yenilenir. Ağ isteği bildirimi veya sonraki alarmı bekletmez.
        PrayerAlertMessages.refreshIfNeeded(context);
    }

    private static void show(Context context, String kind, int index, long vakitAt) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        Sound sound = findSound(context, sound(context, kind, index));
        String channelId = ensureChannel(context, sound);
        String title = notificationTitle(index, vakitAt, KIND_BEFORE.equals(kind) ? minutes(context, index) : 0);
        String text = PrayerAlertMessages.next(context);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_rotakip)
            .setColor(0xFF16805A)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setWhen(vakitAt)
            .setShowWhen(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(KIND_AT.equals(kind)
                ? tesbihatIntent(context, index)
                : PrayerWidgetRenderer.openAppIntent(context));
        // Android 8 öncesinde kanal yoktur: ses ve titreşim bildirimin kendisine verilir.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            if (VIBRATE.equals(sound.key)) builder.setVibrate(new long[] { 0, 400, 200, 400 });
            else if (!SILENT.equals(sound.key)) builder.setSound(soundUri(context, sound));
        }
        try {
            manager.notify(NOTIFICATION_BASE_ID + (KIND_AT.equals(kind) ? 10 : 0) + index, builder.build());
        } catch (SecurityException error) {
            // Bildirim izni yok.
        }
    }

    // Vakit girince gelen bildirime dokunulunca o vaktin tesbihatı açılır (MainActivity bu ACTION_VIEW
    // adresini hem soğuk açılışta hem açık uygulamada işler). İmsak ve Güneş'te sabah tesbihatı açılır
    // (Güneş'in kendi tesbihatı yoktur; site de aynısını yapar). Adres her vakitte farklı olduğu için
    // PendingIntent'ler birbirinin üzerine yazılmaz.
    private static PendingIntent tesbihatIntent(Context context, int index) {
        String key = PrayerWidgetData.KEYS[index];
        String vakit = "imsak".equals(key) || "gunes".equals(key) ? "sabah" : key;
        Intent intent = new Intent(Intent.ACTION_VIEW,
            Uri.parse("https://rotakip.net/tesbihat?vakit=" + vakit), context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 100 + index, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String beforeTitle(int index, int minutesBefore) {
        return BEFORE_TITLES[index] + " " + minutesBefore + " dakika kaldı";
    }

    static String notificationTitle(int index, long vakitAt, int minutesBefore) {
        if (minutesBefore > 0) return beforeTitle(index, minutesBefore) + ".";
        java.util.Calendar at = java.util.Calendar.getInstance(PrayerWidgetData.ZONE);
        at.setTimeInMillis(vakitAt);
        return String.format(java.util.Locale.US, "%02d:%02d %s",
            at.get(java.util.Calendar.HOUR_OF_DAY), at.get(java.util.Calendar.MINUTE), AT_TITLES[index]);
    }

    private static Uri soundUri(Context context, Sound sound) {
        if (sound.isCustom()) {
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider",
                new File(customDir(context), sound.file));
            // Android 9+ bildirim servisi kanal sesine okuma iznini kendisi verir; 8.x'te sesi çalan
            // Sistem Arayüzü'ne elle verilir.
            for (String target : new String[] { "com.android.systemui", "android" }) {
                try {
                    context.grantUriPermission(target, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception error) {
                    // Paket yok ya da izin verilemedi.
                }
            }
            return uri;
        }
        if (sound.raw == 0) return RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + sound.raw);
    }

    static boolean makesSound(Sound sound) {
        return sound != null && !SILENT.equals(sound.key) && !VIBRATE.equals(sound.key);
    }

    // Sorun giderme (NotificationHealth): açık uyarıların kullandığı sesler (her ses bir kez).
    static List<Sound> enabledSounds(Context context) {
        List<Sound> list = new ArrayList<>();
        List<String> keys = new ArrayList<>();
        for (String kind : KINDS) {
            for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
                if (!isEnabled(context, kind, i)) continue;
                Sound sound = findSound(context, sound(context, kind, i));
                if (sound == null || keys.contains(sound.key)) continue;
                keys.add(sound.key);
                list.add(sound);
            }
        }
        return list;
    }

    // Sorun giderme: sıradaki uyarı { kind, vakit, title, at } ya da (açık uyarı/vakit yoksa) null.
    static JSONObject nextAlert(Context context) {
        if (!anyEnabled(context)) return null;
        Next next = findNext(context, System.currentTimeMillis());
        if (next == null) return null;
        try {
            // Sorun giderme ekranı uyarının tarih ve saatini ayrıca gösterir.
            String title = KIND_BEFORE.equals(next.kind)
                ? beforeTitle(next.index, minutes(context, next.index))
                : AT_TITLES[next.index];
            return new JSONObject().put("kind", next.kind).put("vakit", PrayerWidgetData.KEYS[next.index])
                .put("title", title).put("at", next.at);
        } catch (Exception error) {
            return null;
        }
    }

    static String channelGroupId() {
        return CHANNEL_GROUP;
    }

    static String channelId(Sound sound) {
        return CHANNEL_PREFIX + sound.key;
    }

    // Güncellemeden sonra kaldırılan hazır sesler Android'in kanal listesinde de görünmesin.
    static void removeObsoleteSoundChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        for (NotificationChannel channel : manager.getNotificationChannels()) {
            String id = channel.getId();
            if (!CHANNEL_GROUP.equals(channel.getGroup()) || !id.startsWith(CHANNEL_PREFIX)) continue;
            String key = id.substring(CHANNEL_PREFIX.length());
            if (!key.startsWith(CUSTOM_PREFIX) && findSound(context, key) == null) {
                manager.deleteNotificationChannel(id);
            }
        }
    }

    private static String ensureChannel(Context context, Sound sound) {
        String id = channelId(sound);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return id;
        // Kanal varsa da 8.x için okuma izni yenilenir (izin yeniden başlatmada düşer).
        if (sound.isCustom()) soundUri(context, sound);
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(id) != null) return id;
        manager.createNotificationChannelGroup(new NotificationChannelGroup(CHANNEL_GROUP, "Vakit uyarıları"));
        NotificationChannel channel = new NotificationChannel(id, "Vakit uyarısı: " + sound.label,
            NotificationManager.IMPORTANCE_HIGH);
        channel.setGroup(CHANNEL_GROUP);
        channel.setDescription("Vakitten önce ve vakit girince gelen uyarılar (" + sound.label + ")");
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        if (VIBRATE.equals(sound.key)) {
            channel.setSound(null, null);
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[] { 0, 400, 200, 400 });
        } else if (SILENT.equals(sound.key)) {
            channel.setSound(null, null);
            channel.enableVibration(false);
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
        Context app = context.getApplicationContext();
        Sound sound = findSound(app, key);
        stopPreview();
        if (sound == null || SILENT.equals(sound.key)) return;
        if (VIBRATE.equals(sound.key)) {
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
            if (sound.isCustom()) player.setDataSource(new File(customDir(app), sound.file).getAbsolutePath());
            else player.setDataSource(app, soundUri(app, sound));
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

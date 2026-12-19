package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

// Namaz vakti ana ekran aracının verisi: seçili konumun 31 günlük vakitleri SharedPreferences'ta tutulur.
// Veriyi çoğunlukla site verir (Tesbihat sayfası vakitleri yükleyince PrayerWidgetPlugin.save); uygulama uzun
// süre açılmazsa araç aynı adresten (/api/prayer-times) kendisi tazeler. Saatler sitedeki gibi İstanbul
// saatine göre hesaplanır (prayer-schedule.js computeSchedule ile aynı kurallar).
final class PrayerWidgetData {

    static final String BASE_URL = "https://rotakip.net";
    static final int DEFAULT_LOCATION_ID = 9541; // İstanbul merkez (prayer-schedule.js)
    static final String[] KEYS = { "imsak", "gunes", "ogle", "ikindi", "aksam", "yatsi" };
    static final String[] LABELS = { "İmsak", "Güneş", "Öğle", "İkindi", "Akşam", "Yatsı" };
    // Sıradaki vakte kalan sürenin önündeki ad: "Akşama 01:03" (sayaç aracı), "Öğlene 1:37:49" (bildirim çubuğu).
    static final String[] TO_LABELS = { "İmsaka", "Güneşe", "Öğlene", "İkindiye", "Akşama", "Yatsıya" };

    private static final String PREFS = "rotakip_prayer_widget";
    private static final String KEY_LOCATION_ID = "locationId";
    private static final String KEY_IL = "il";
    private static final String KEY_ILCE = "ilce";
    private static final String KEY_TIMES = "times";
    private static final String KEY_LAST_ATTEMPT = "lastFetchAttemptAt";
    // Elde bu kadar günden az vakit kalınca sunucudan tazelenir (sunucu en fazla 31 gün verir).
    private static final int REFRESH_WHEN_DAYS_LEFT = 10;
    private static final long RETRY_AFTER_MS = 60 * 60 * 1000L;
    private static final long RETRY_EMPTY_AFTER_MS = 5 * 60 * 1000L;
    private static final Pattern DATE = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Pattern TIME = Pattern.compile("^\\d{2}:\\d{2}$");

    static final TimeZone ZONE = TimeZone.getTimeZone("Europe/Istanbul");

    private PrayerWidgetData() {}

    // Aracın bir anda gösterdiği durum.
    static final class Snapshot {
        boolean hasData;          // bugünün satırı var mı
        String locationName = "";
        String[] times = new String[KEYS.length];
        int currentIndex = KEYS.length - 1; // İmsaktan önceki saatler önceki günün yatsısına aittir.
        int nextIndex = -1;       // -1: sıradaki vakit bilinmiyor (yarının satırı yok)
        long nextAtMillis;        // sıradaki vaktin başladığı an
        long refreshAtMillis;     // aracın yeniden çizileceği an (sıradaki vakit ya da gece yarısı)
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static int locationId(Context context) {
        return prefs(context).getInt(KEY_LOCATION_ID, DEFAULT_LOCATION_ID);
    }

    // Sitenin /api/prayer-times cevabındaki biçim: location { locationId, il, ilce }, times [{ tarih, imsak, … }].
    // Geçersiz satırlar atlanır; geçerli satır yoksa hiçbir şey yazılmaz.
    static boolean save(Context context, JSONObject location, JSONArray times) {
        if (location == null || times == null) return false;
        int locationId = location.optInt("locationId", 0);
        if (locationId <= 0) return false;

        JSONArray clean = new JSONArray();
        for (int i = 0; i < times.length(); i++) {
            JSONObject row = times.optJSONObject(i);
            if (row == null || !DATE.matcher(row.optString("tarih")).matches()) continue;
            JSONObject copy = new JSONObject();
            boolean valid = true;
            try {
                copy.put("tarih", row.optString("tarih"));
                for (String key : KEYS) {
                    String value = row.optString(key);
                    if (!TIME.matcher(value).matches()) {
                        valid = false;
                        break;
                    }
                    copy.put(key, value);
                }
            } catch (Exception error) {
                valid = false;
            }
            if (valid) clean.put(copy);
        }
        if (clean.length() == 0) return false;

        prefs(context).edit()
            .putInt(KEY_LOCATION_ID, locationId)
            .putString(KEY_IL, location.optString("il"))
            .putString(KEY_ILCE, location.optString("ilce"))
            .putString(KEY_TIMES, clean.toString())
            .apply();
        return true;
    }

    static String locationName(Context context) {
        SharedPreferences store = prefs(context);
        String il = store.getString(KEY_IL, "");
        String ilce = store.getString(KEY_ILCE, "");
        // Dar alanda yalnız ilçe yazılır; merkez ilçede il adı.
        if (ilce == null || ilce.isEmpty() || ilce.equals(il)) return il == null ? "" : il;
        return ilce;
    }

    private static Calendar calendarAt(long millis) {
        Calendar calendar = Calendar.getInstance(ZONE);
        calendar.setTimeInMillis(millis);
        return calendar;
    }

    private static String dateKey(Calendar calendar) {
        return String.format(Locale.US, "%04d-%02d-%02d",
            calendar.get(Calendar.YEAR), calendar.get(Calendar.MONTH) + 1, calendar.get(Calendar.DAY_OF_MONTH));
    }

    private static long startOfDay(Calendar day) {
        Calendar start = (Calendar) day.clone();
        start.set(Calendar.HOUR_OF_DAY, 0);
        start.set(Calendar.MINUTE, 0);
        start.set(Calendar.SECOND, 0);
        start.set(Calendar.MILLISECOND, 0);
        return start.getTimeInMillis();
    }

    private static long timeOnDay(Calendar day, String value) {
        Calendar at = (Calendar) day.clone();
        at.set(Calendar.HOUR_OF_DAY, Integer.parseInt(value.substring(0, 2)));
        at.set(Calendar.MINUTE, Integer.parseInt(value.substring(3, 5)));
        at.set(Calendar.SECOND, 0);
        at.set(Calendar.MILLISECOND, 0);
        return at.getTimeInMillis();
    }

    // Vakit uyarıları (PrayerAlerts) saklanan 31 günün tamamını tarar.
    static JSONArray times(Context context) {
        return storedTimes(context);
    }

    // "YYYY-MM-DD" + "HH:MM" → İstanbul saatine göre an (ms).
    static long timeAt(String dateKey, String time) {
        Calendar at = Calendar.getInstance(ZONE);
        at.clear();
        at.set(Integer.parseInt(dateKey.substring(0, 4)), Integer.parseInt(dateKey.substring(5, 7)) - 1,
            Integer.parseInt(dateKey.substring(8, 10)), Integer.parseInt(time.substring(0, 2)),
            Integer.parseInt(time.substring(3, 5)), 0);
        return at.getTimeInMillis();
    }

    private static JSONArray storedTimes(Context context) {
        String raw = prefs(context).getString(KEY_TIMES, null);
        if (raw == null) return new JSONArray();
        try {
            return new JSONArray(raw);
        } catch (Exception error) {
            return new JSONArray();
        }
    }

    private static int indexOfDate(JSONArray times, String key) {
        for (int i = 0; i < times.length(); i++) {
            JSONObject row = times.optJSONObject(i);
            if (row != null && key.equals(row.optString("tarih"))) return i;
        }
        return -1;
    }

    static Snapshot snapshot(Context context, long now) {
        Snapshot snapshot = new Snapshot();
        snapshot.locationName = locationName(context);
        Calendar today = calendarAt(now);
        Calendar tomorrow = (Calendar) today.clone();
        tomorrow.add(Calendar.DAY_OF_MONTH, 1);
        long midnight = startOfDay(tomorrow);
        snapshot.refreshAtMillis = midnight;

        JSONArray times = storedTimes(context);
        int todayIndex = indexOfDate(times, dateKey(today));
        if (todayIndex < 0) return snapshot;
        JSONObject todayRow = times.optJSONObject(todayIndex);

        long[] starts = new long[KEYS.length];
        int current = -1;
        for (int i = 0; i < KEYS.length; i++) {
            snapshot.times[i] = todayRow.optString(KEYS[i]);
            starts[i] = timeOnDay(today, snapshot.times[i]);
            if (now >= starts[i]) current = i;
        }
        snapshot.hasData = true;
        snapshot.currentIndex = current >= 0 ? current : KEYS.length - 1;

        if (current + 1 < KEYS.length) {
            snapshot.nextIndex = current + 1;
            snapshot.nextAtMillis = starts[current + 1];
        } else {
            JSONObject tomorrowRow = times.optJSONObject(todayIndex + 1);
            if (tomorrowRow != null && dateKey(tomorrow).equals(tomorrowRow.optString("tarih"))) {
                snapshot.nextIndex = 0;
                snapshot.nextAtMillis = timeOnDay(tomorrow, tomorrowRow.optString(KEYS[0]));
            }
        }
        if (snapshot.nextIndex >= 0) snapshot.refreshAtMillis = Math.min(midnight, snapshot.nextAtMillis);
        return snapshot;
    }

    // Sorun giderme: bugün dahil cihazda kayıtlı kaç günün vakti var (bugün yoksa 0).
    static int daysLeft(Context context, long now) {
        JSONArray times = storedTimes(context);
        int todayIndex = indexOfDate(times, dateKey(calendarAt(now)));
        return todayIndex < 0 ? 0 : times.length() - todayIndex;
    }

    // Eldeki vakitler bitmek üzereyse (ya da hiç yoksa) ve yakın zamanda denenmediyse true.
    static boolean needsFetch(Context context, long now) {
        JSONArray times = storedTimes(context);
        long lastAttempt = prefs(context).getLong(KEY_LAST_ATTEMPT, 0L);
        if (times.length() == 0) return now - lastAttempt >= RETRY_EMPTY_AFTER_MS;
        if (now - lastAttempt < RETRY_AFTER_MS) return false;

        int todayIndex = indexOfDate(times, dateKey(calendarAt(now)));
        return todayIndex < 0 || times.length() - todayIndex < REFRESH_WHEN_DAYS_LEFT;
    }

    // Ağ isteğidir: ana iş parçacığında çağrılmaz.
    static boolean fetch(Context context) {
        prefs(context).edit().putLong(KEY_LAST_ATTEMPT, System.currentTimeMillis()).apply();
        JSONObject body = fetchJson("/api/prayer-times?locationId=" + locationId(context) + "&days=31", 10000);
        return body != null && body.optBoolean("success")
            && save(context, body.optJSONObject("location"), body.optJSONArray("times"));
    }

    // Vakitler ve uyarı metinleri aynı sunucudan arka planda alınır.
    static JSONObject fetchJson(String path, int timeoutMs) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(BASE_URL + path);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(timeoutMs);
            connection.setRequestProperty("Accept", "application/json");
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return null;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
                return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
        } catch (Exception error) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}

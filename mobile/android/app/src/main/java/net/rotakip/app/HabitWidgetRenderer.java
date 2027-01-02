package net.rotakip.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

// "Alışkanlıklarım" ana ekran aracını çizer (HabitWidgetProvider). Üstte grup adı + gün (sorun varken günün
// yerinde "Eksik: Kur'an" / "Bağlantı bekleniyor" gibi uyarı), ortada grubun açık alışkanlıkları ve seçenek hapları
// (sitedeki Ben formunun ok-extras alanı gibi; gönderilmekte olan değer soluk ve "…" ile), birden çok sayfa varsa
// altta sayfa okları. Haplar aracın genişliğine göre satırlara, alışkanlıklar yüksekliğine göre sayfalara bölünür:
// araç büyütülünce bir bakışta daha çok alışkanlık görünür. Durum değişince yerleşim kaymaz.
//
// Hapa dokunmak seçer, seçili hapa dokunmak temizler (HabitWidgetReceiver). "+" (serbest sayı) ve not
// alışkanlıkları küçük bir giriş penceresi açar (HabitWidgetInputActivity). Gün değişince (İstanbul gece yarısı)
// uyandırmayan bir alarmla araç boş çizilir ve yeni günün durumu çekilir.
final class HabitWidgetRenderer {

    static final String ACTION_CHIP = "net.rotakip.app.HABIT_WIDGET_CHIP";
    static final String ACTION_PAGE = "net.rotakip.app.HABIT_WIDGET_PAGE";
    static final String ACTION_DAY = "net.rotakip.app.HABIT_WIDGET_DAY";
    static final String ACTION_RETRY = "net.rotakip.app.HABIT_WIDGET_RETRY";
    static final String EXTRA_GROUP = "rotakip_group";
    static final String EXTRA_KEY = "rotakip_key";
    static final String EXTRA_VALUE = "rotakip_value";
    static final String EXTRA_DELTA = "rotakip_delta";

    // Ölçüler yerleşimlerle aynıdır (widget_habit*.xml, values/habit_widget.xml).
    private static final float PADDING_X_DP = 26f;
    private static final float PADDING_Y_DP = 17f;
    private static final float HEADER_DP = 22f;
    private static final float FOOTER_DP = 26f;
    private static final float FIELD_HEAD_DP = 25f;
    private static final float LINE_DP = 38f;
    private static final float CHIP_TEXT_SP = 15f;
    private static final float CHIP_PADDING_DP = 26f;
    private static final float CHIP_GAP_DP = 8f;
    private static final float CHIP_SLACK_DP = 4f;
    // Görünür aralıkları eşitleyen sabit paylar: alışkanlık satırının üstünde 5dp, hap satırının altında 3dp boşluk
    // zaten vardır. Başlık altına 3dp eklenince başlık altı = alışkanlık arası = 8dp + esneyen pay; ok satırı
    // varken en alta 5dp eklenir (yoksa aracın 6dp alt dolgusu bunu karşılar).
    private static final float GAP_TOP_DP = 3f;
    private static final float GAP_BOTTOM_FOOTER_DP = 5f;
    private static final long RETRY_AFTER_MS = 15 * 60 * 1000L;

    private HabitWidgetRenderer() {}

    static int[] widgetIds(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, HabitWidgetProvider.class));
    }

    static boolean isHabitWidget(Context context, int appWidgetId) {
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(appWidgetId);
        return info != null && HabitWidgetProvider.class.getName().equals(info.provider.getClassName());
    }

    // Önce eldekiyle çizer, sonra (yalnız `onlyGroup` ya da groups() içindekilerin hepsi için) taslağı gönderip
    // bugünün durumunu çeker ve yeniden çizer.
    static void refreshInBackground(Context context, BroadcastReceiver.PendingResult pending, String onlyGroup) {
        Context app = context.getApplicationContext();
        updateAll(app);
        new Thread(() -> {
            try {
                for (String groupId : groups(app)) {
                    if (onlyGroup != null && !onlyGroup.equals(groupId)) continue;
                    HabitWidgetData.sync(app, groupId);
                    HabitReminders.dismissIfRecorded(app, groupId);
                    updateAll(app);
                }
            } finally {
                updateAll(app);
                if (pending != null) pending.finish();
            }
        }, "HabitWidgetRefresh").start();
    }

    // Günün durumu telefonda tutulan gruplar: araçların gösterdikleri ve hatırlatması açık olanlar.
    static Set<String> groups(Context context) {
        Set<String> groups = new HashSet<>(HabitReminders.groups(context));
        for (int id : widgetIds(context)) {
            String groupId = HabitWidgetData.groupOf(context, id);
            if (groupId != null) groups.add(groupId);
        }
        return groups;
    }

    // Araçların son çiziminin girdileri (drawKey). Bir seçim birkaç kez çizim ister (dokununca, kayıt bitince, iş
    // sonunda); içerik değişmediyse araca hiçbir şey gönderilmez, yoksa ekranda boşuna titrerdi. Süreç kapanınca
    // boşalır (ilk çizim her zaman yapılır). Kilit, eski içerikli bir çizimin yenisinin üstüne yazılmasını da önler.
    private static final Map<Integer, String> DRAWN = new HashMap<>();

    // Sistem aracı yeniden çizmemizi istedi (onUpdate): sonraki çizim içerik aynı olsa da gönderilir.
    static void forgetDrawn() {
        synchronized (DRAWN) {
            DRAWN.clear();
        }
    }

    static void updateAll(Context context) {
        synchronized (DRAWN) {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            long now = System.currentTimeMillis();
            int[] ids = widgetIds(context);
            boolean retry = false;
            for (int id : ids) {
                float[] size = widgetSizeDp(context, manager.getAppWidgetOptions(id));
                String groupId = HabitWidgetData.groupOf(context, id);
                PrayerWidgetTheme theme = PrayerWidgetTheme.load(context, id);
                String key = drawKey(context, id, groupId, size, theme, now);
                if (!key.equals(DRAWN.get(id))) {
                    manager.updateAppWidget(id, build(context, id, groupId, size[0], size[1], theme, now));
                    DRAWN.put(id, key);
                }
                if (groupId != null && needsRetry(context, groupId, now)) retry = true;
            }
            scheduleAlarms(context, ids.length > 0, retry, now);
        }
    }

    // build'in sonucunu belirleyen her şey; build yeni bir girdi okursa buraya da eklenmelidir.
    private static String drawKey(Context context, int appWidgetId, String groupId, float[] size, PrayerWidgetTheme theme, long now) {
        Configuration configuration = context.getResources().getConfiguration();
        return groupId + "|" + size[0] + "x" + size[1] + "|" + configuration.densityDpi + "|" + configuration.fontScale
            + "|" + theme.key + "|" + theme.opacity + "|" + HabitWidgetData.page(context, appWidgetId)
            + "|" + HabitWidgetData.todayKey(now) + "|" + (groupId == null ? "" : HabitWidgetData.contentKey(context, groupId));
    }

    // Gönderilmeyi bekleyen tam bir taslak var ve son deneme bağlantı yüzünden olmadı.
    private static boolean needsRetry(Context context, String groupId, long now) {
        String today = HabitWidgetData.todayKey(now);
        JSONObject drafts = HabitWidgetData.drafts(context, groupId, today);
        if (drafts.length() == 0 || !HabitWidgetData.ERROR_NETWORK.equals(HabitWidgetData.error(context, groupId))) return false;
        JSONObject state = HabitWidgetData.state(context, groupId);
        return HabitWidgetData.missingRequired(state, HabitWidgetData.effectiveValues(state, drafts, today)).isEmpty();
    }

    // Dikey ekranda genişlik en küçük, yükseklik en büyük değerdir; yatayda tersi (AppWidgetManager belgeleri).
    private static float[] widgetSizeDp(Context context, Bundle options) {
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int width = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(landscape
            ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new float[] { width > 0 ? width : 300, height > 0 ? height : 150 };
    }

    // ---- Çizim ------------------------------------------------------------------------------------------

    private static final int KIND_OPTION = 0;
    private static final int KIND_EXTRA = 1;  // seçeneklerde karşılığı olmayan seçili değer (serbest sayı)
    private static final int KIND_ADD = 2;    // "+": serbest sayı girişi
    private static final int KIND_TEXT = 3;   // not alışkanlığı

    private static final class Chip {
        final String label;
        final int kind;
        final boolean done;
        final boolean selected;
        final String value;  // KIND_OPTION: seçilince yazılacak değer (JSON)
        float width;

        Chip(String label, int kind, boolean done, boolean selected, String value) {
            this.label = label;
            this.kind = kind;
            this.done = done;
            this.selected = selected;
            this.value = value;
        }
    }

    private static final class FieldView {
        JSONObject field;
        Object value;
        List<Chip> chips = new ArrayList<>();
        List<List<Chip>> lines = new ArrayList<>();

        float height() {
            return FIELD_HEAD_DP + Math.max(1, lines.size()) * LINE_DP;
        }
    }

    static RemoteViews build(Context context, int appWidgetId, String groupId, float widthDp, float heightDp,
                             PrayerWidgetTheme theme, long now) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_habit);
        views.setInt(R.id.widget_bg, "setColorFilter", theme.background);
        views.setInt(R.id.widget_bg, "setImageAlpha", Math.round(theme.opacity * 255 / 100f));

        if (groupId == null) {
            return message(views, theme, "Grup seçmek için dokunun", configIntent(context, appWidgetId));
        }
        String error = HabitWidgetData.error(context, groupId);
        if (HabitWidgetData.ERROR_MEMBER.equals(error)) {
            return message(views, theme, "Bu grubun üyesi değilsiniz.\nBaşka bir grup seçmek için dokunun.", configIntent(context, appWidgetId));
        }
        if (HabitWidgetData.ERROR_AUTH.equals(error)) {
            return message(views, theme, "Alışkanlıklarını buradan işaretlemek için uygulamada giriş yapın.",
                openIntent(context, appWidgetId, groupId));
        }
        JSONObject state = HabitWidgetData.state(context, groupId);
        JSONArray fields = state == null ? null : state.optJSONArray("fields");
        if (fields == null) {
            boolean offline = HabitWidgetData.ERROR_NETWORK.equals(error);
            return message(views, theme, offline ? "Bağlantı yok. Yeniden denemek için dokunun." : "Yükleniyor…",
                offline ? broadcast(context, ACTION_RETRY, "retry/" + appWidgetId, null) : null);
        }

        String today = HabitWidgetData.todayKey(now);
        JSONObject drafts = HabitWidgetData.drafts(context, groupId, today);
        String status = statusText(context, groupId, state, drafts,
            HabitWidgetData.effectiveValues(state, drafts, today));
        return draw(context, views, appWidgetId, groupId, HabitWidgetData.groupName(context, groupId), state, drafts,
            status, widthDp, heightDp, theme, today);
    }

    // Ayar ekranının önizlemesi: grubun durumu henüz yoksa örnek iki alışkanlıkla çizilir.
    static RemoteViews buildPreview(Context context, int appWidgetId, String groupId, String groupName, float widthDp,
                                    float heightDp, PrayerWidgetTheme theme, long now) {
        JSONObject state = groupId == null ? null : HabitWidgetData.state(context, groupId);
        if (state != null && state.optJSONArray("fields") != null) {
            return build(context, appWidgetId, groupId, widthDp, heightDp, theme, now);
        }
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_habit);
        views.setInt(R.id.widget_bg, "setColorFilter", theme.background);
        views.setInt(R.id.widget_bg, "setImageAlpha", Math.round(theme.opacity * 255 / 100f));
        String today = HabitWidgetData.todayKey(now);
        String title = groupName == null || groupName.isEmpty() ? "Okuma grubum" : groupName;
        return draw(context, views, appWidgetId, "", title, sampleState(today), new JSONObject(), "", widthDp, heightDp,
            theme, today);
    }

    private static JSONObject sampleState(String today) {
        try {
            return new JSONObject("{\"date\":\"" + today + "\",\"fields\":["
                + "{\"key\":\"kitap\",\"label\":\"Kitap okuma\",\"type\":\"sayi\",\"unit\":\"sayfa\",\"isRead\":true,"
                + "\"allowCustom\":true,\"value\":10,\"chips\":[{\"label\":\"5\",\"done\":true,\"value\":5},"
                + "{\"label\":\"10\",\"done\":true,\"value\":10},{\"label\":\"20\",\"done\":true,\"value\":20},"
                + "{\"label\":\"Okumadım\",\"done\":false,\"value\":{\"done\":false,\"choice\":\"Okumadım\"}}]},"
                + "{\"key\":\"kuran\",\"label\":\"Kur'an\",\"type\":\"sayi\",\"unit\":\"sayfa\",\"allowCustom\":true,"
                + "\"value\":null,\"chips\":[{\"label\":\"1\",\"done\":true,\"value\":1},"
                + "{\"label\":\"2\",\"done\":true,\"value\":2},"
                + "{\"label\":\"Okudum\",\"done\":true,\"value\":{\"done\":true,\"choice\":\"Okudum\"}}]}]}");
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private static RemoteViews draw(Context context, RemoteViews views, int appWidgetId, String groupId, String title,
                                    JSONObject state, JSONObject drafts, String status, float widthDp, float heightDp,
                                    PrayerWidgetTheme theme, String today) {
        JSONArray fields = state.optJSONArray("fields");
        if (fields == null) fields = new JSONArray();
        JSONObject values = HabitWidgetData.effectiveValues(state, drafts, today);
        boolean light = "acik".equals(theme.key);

        views.setViewVisibility(R.id.habit_content, View.VISIBLE);
        views.setViewVisibility(R.id.widget_message, View.GONE);
        views.setTextViewText(R.id.habit_title, title);
        views.setTextColor(R.id.habit_title, theme.text);
        // Sağ üstte tarih; bir sorun varken ("Eksik: …", bağlantı yok, sunucunun reddi) onun yerine uyarı. Başlık
        // satırının yüksekliği sabit olduğundan uyarı görünüp kaybolunca alışkanlıklar kaymaz. Uyarı en fazla
        // satırın %60'ını alır; grup adı kalan yerde kısalır.
        float contentWidth = Math.max(120f, widthDp - PADDING_X_DP);
        boolean warning = !status.isEmpty();
        views.setTextViewText(R.id.habit_day, warning ? status : HabitWidgetData.dayLabel(today));
        views.setTextColor(R.id.habit_day, warning ? missedColor(theme, light) : theme.muted);
        views.setInt(R.id.habit_day, "setMaxWidth",
            Math.round(contentWidth * 0.6f * context.getResources().getDisplayMetrics().density));
        if (!groupId.isEmpty()) views.setOnClickPendingIntent(R.id.habit_header, openIntent(context, appWidgetId, groupId));

        // Alışkanlıklar, hapları ve satırları.
        Paint paint = chipPaint(context);
        List<FieldView> fieldViews = new ArrayList<>();
        for (int i = 0; i < fields.length(); i++) {
            JSONObject field = fields.optJSONObject(i);
            if (field == null) continue;
            FieldView view = new FieldView();
            view.field = field;
            view.value = values.opt(field.optString("key"));
            view.chips = chipsFor(field, view.value);
            layoutLines(view, contentWidth, paint);
            fieldViews.add(view);
        }

        float bodyHeight = heightDp - PADDING_Y_DP - HEADER_DP;
        List<List<FieldView>> pages = paginate(fieldViews, bodyHeight);
        boolean footer = pages.size() > 1;
        if (footer) pages = paginate(fieldViews, bodyHeight - FOOTER_DP);
        int page = Math.max(0, Math.min(HabitWidgetData.page(context, appWidgetId), pages.size() - 1));

        // Arta kalan yer başlık altına, alışkanlık aralarına ve en alta eşit bölünür. Aralığı en dolu sayfa
        // belirler: o sayfa esneyen boşluklarla aracın gerçek boyuna göre dağılır (bildirilen boy birkaç dp yanlış
        // olsa da haplar kesilmez); diğer sayfalar aynı aralığı sabit kullanır, kalan yer en altta durur. Böylece
        // sayfa değişince alışkanlıklar aynı hizadan başlar.
        float available = bodyHeight - (footer ? FOOTER_DP : 0);
        float bottomBase = footer ? GAP_BOTTOM_FOOTER_DP : 0;
        int tightest = 0;
        float gap = Float.MAX_VALUE;
        for (int i = 0; i < pages.size(); i++) {
            float pageGap = pageGap(pages.get(i), available, bottomBase);
            if (pageGap < gap) {
                gap = pageGap;
                tightest = i;
            }
        }
        gap = Math.max(0, gap);
        boolean flex = page == tightest;

        views.removeAllViews(R.id.habit_body);
        List<FieldView> shown = pages.get(page);
        int child = 0;
        addGap(context, views, child++, flex, GAP_TOP_DP + (flex ? 0 : gap));
        for (int i = 0; i < shown.size(); i++) {
            if (i > 0) addGap(context, views, child++, flex, flex ? 0 : gap);
            FieldView fieldView = shown.get(i);
            boolean pending = drafts.has(fieldView.field.optString("key"));
            addChild(views, R.id.habit_body, fieldRow(context, appWidgetId, groupId, fieldView, pending, theme, light,
                contentWidth), child++);
        }
        addGap(context, views, child, true, flex ? bottomBase : 0);

        // Alt satır yalnız sayfa okları içindir; durum yazısı burada gösterilmez (açılıp kapanınca yerleşim kayardı).
        views.setViewVisibility(R.id.habit_footer, footer ? View.VISIBLE : View.GONE);
        if (footer) {
            views.setTextViewText(R.id.habit_page, (page + 1) + "/" + pages.size());
            views.setTextColor(R.id.habit_page, theme.muted);
            pager(context, views, R.id.habit_prev, appWidgetId, -1, page > 0, theme);
            pager(context, views, R.id.habit_next, appWidgetId, 1, page < pages.size() - 1, theme);
        }
        return views;
    }

    private static RemoteViews message(RemoteViews views, PrayerWidgetTheme theme, String text, PendingIntent click) {
        views.setViewVisibility(R.id.habit_content, View.GONE);
        views.setViewVisibility(R.id.widget_message, View.VISIBLE);
        views.setTextColor(R.id.widget_message, theme.text);
        views.setTextViewText(R.id.widget_message, text);
        if (click != null) views.setOnClickPendingIntent(R.id.widget_root, click);
        return views;
    }

    private static void pager(Context context, RemoteViews views, int id, int appWidgetId, int delta, boolean enabled,
                              PrayerWidgetTheme theme) {
        views.setViewVisibility(id, enabled ? View.VISIBLE : View.INVISIBLE);
        views.setInt(id, "setColorFilter", theme.text);
        if (!enabled) return;
        Intent intent = new Intent(context, HabitWidgetReceiver.class)
            .setAction(ACTION_PAGE)
            .setData(Uri.parse("rotakip-habit://page/" + appWidgetId + "/" + delta))
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
            .putExtra(EXTRA_DELTA, delta);
        views.setOnClickPendingIntent(id, PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    // Başlıkta tarihin yerine geçen uyarı; sorun yoksa boş. Süren kayıt burada değil, alışkanlığın sağındaki soluk
    // "… " değerle görünür (fieldRow).
    private static String statusText(Context context, String groupId, JSONObject state, JSONObject drafts, JSONObject values) {
        if (drafts.length() > 0) {
            List<String> missing = HabitWidgetData.missingRequired(state, values);
            if (!missing.isEmpty()) return "Eksik: " + String.join(", ", missing);
            if (HabitWidgetData.ERROR_NETWORK.equals(HabitWidgetData.error(context, groupId))) {
                return "Bağlantı bekleniyor";
            }
            return "";
        }
        return HabitWidgetData.message(context, groupId);
    }

    // Yapılmadı / uyarı rengi (değer yazısı ve başlıktaki uyarı).
    private static int missedColor(PrayerWidgetTheme theme, boolean light) {
        return light ? 0xFFDC2626 : 0xFFFCA5A5;
    }

    // Sitedeki Ben formunun hapları (okumalar-today.js numberFieldMarkup): seçenekler, karşılığı olmayan seçili
    // değer ve serbest giriş "+". Not alışkanlığında tek hap: yazılan not ya da "Not yaz".
    private static List<Chip> chipsFor(JSONObject field, Object value) {
        List<Chip> chips = new ArrayList<>();
        boolean hasValue = value != null && value != JSONObject.NULL;
        if ("metin".equals(field.optString("type"))) {
            String text = hasValue ? String.valueOf(value) : "";
            chips.add(new Chip(text.isEmpty() ? "Not yaz" : text, KIND_TEXT, true, !text.isEmpty(), null));
            return chips;
        }
        JSONArray options = field.optJSONArray("chips");
        int selected = selectedIndex(options, value);
        if (options != null) {
            for (int i = 0; i < options.length(); i++) {
                JSONObject option = options.optJSONObject(i);
                if (option == null) continue;
                chips.add(new Chip(option.optString("label"), KIND_OPTION, option.optBoolean("done"), i == selected,
                    String.valueOf(option.opt("value"))));
            }
        }
        if (hasValue && selected < 0) {
            chips.add(new Chip(HabitWidgetData.valueLabel(field, value), KIND_EXTRA, HabitWidgetData.isDone(value), true, null));
        }
        if (field.optBoolean("allowCustom")) chips.add(new Chip("+", KIND_ADD, true, false, null));
        return chips;
    }

    // Değere karşılık gelen hapın sırası (okumalar-today.js selectedChipIndex); yoksa -1. Seçenek adı
    // saklanmamış eski değerler (0 = yapmadım, miktarsız okudum) aynı yöndeki ilk yazı seçeneğine düşer.
    private static int selectedIndex(JSONArray options, Object value) {
        if (options == null || value == null || value == JSONObject.NULL) return -1;
        for (int i = 0; i < options.length(); i++) {
            JSONObject option = options.optJSONObject(i);
            if (option != null && HabitWidgetData.sameValue(option.opt("value"), value)) return i;
        }
        boolean legacy;
        boolean done;
        if (value instanceof Number) {
            legacy = ((Number) value).doubleValue() == 0;
            done = false;
        } else if (value instanceof JSONObject) {
            JSONObject habit = (JSONObject) value;
            legacy = habit.optString("choice").isEmpty() && (!habit.has("amount") || habit.isNull("amount"));
            done = habit.optBoolean("done");
        } else {
            return -1;
        }
        if (!legacy) return -1;
        for (int i = 0; i < options.length(); i++) {
            JSONObject option = options.optJSONObject(i);
            Object optionValue = option == null ? null : option.opt("value");
            if (option != null && option.optBoolean("done") == done && optionValue instanceof JSONObject
                && !((JSONObject) optionValue).optString("choice").isEmpty()) return i;
        }
        return -1;
    }

    private static Paint chipPaint(Context context) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        // dp cinsinden ölçmek için yoğunluk hesaba katılmaz; yalnız yazı ölçeği (erişilebilirlik) uygulanır.
        paint.setTextSize(CHIP_TEXT_SP * context.getResources().getConfiguration().fontScale);
        return paint;
    }

    private static void layoutLines(FieldView view, float contentWidth, Paint paint) {
        List<Chip> line = new ArrayList<>();
        float x = 0;
        for (Chip chip : view.chips) {
            chip.width = Math.min(contentWidth, paint.measureText(chip.label) + CHIP_PADDING_DP);
            // Satırın son hapının sağ boşluğu (marginEnd) da yer kaplar; sığmayan hap LinearLayout'ta ezilip
            // yazısı kaybolacağı için piksel yuvarlamasına da pay bırakılır.
            if (!line.isEmpty() && x + chip.width + CHIP_GAP_DP + CHIP_SLACK_DP > contentWidth) {
                view.lines.add(line);
                line = new ArrayList<>();
                x = 0;
            }
            line.add(chip);
            x += chip.width + CHIP_GAP_DP;
        }
        if (!line.isEmpty()) view.lines.add(line);
    }

    // Alışkanlıklar sırayla sayfalara dizilir; tek başına sığmayan alışkanlık kendi sayfasında (kırpılarak) durur.
    private static List<List<FieldView>> paginate(List<FieldView> fields, float available) {
        List<List<FieldView>> pages = new ArrayList<>();
        List<FieldView> page = new ArrayList<>();
        float used = 0;
        for (FieldView field : fields) {
            float height = field.height();
            if (!page.isEmpty() && used + height > available) {
                pages.add(page);
                page = new ArrayList<>();
                used = 0;
            }
            page.add(field);
            used += height;
        }
        if (!page.isEmpty() || pages.isEmpty()) pages.add(page);
        return pages;
    }

    // Sayfanın eşit aralığı: arta kalan yerin (sabit paylar düşülerek) boşluk sayısına bölümü; sığmıyorsa eksidir.
    private static float pageGap(List<FieldView> page, float available, float bottomBase) {
        float used = GAP_TOP_DP + bottomBase;
        for (FieldView field : page) used += field.height();
        return (available - used) / (page.size() + 1);
    }

    // Gövdeye bir boşluk ekler: esneyen (layout_weight, arta kalan yerden pay alır) ya da yalnız verilen yükseklikte.
    private static void addGap(Context context, RemoteViews views, int index, boolean flex, float heightDp) {
        RemoteViews gap = new RemoteViews(context.getPackageName(),
            flex ? R.layout.widget_habit_gap_flex : R.layout.widget_habit_gap);
        int px = Math.round(heightDp * context.getResources().getDisplayMetrics().density);
        gap.setViewPadding(R.id.habit_gap, 0, px, 0, 0);
        addChild(views, R.id.habit_body, gap, index);
    }

    // Satır, hap ya da boşluk ekler. Android 12+'da sırası (index) kalıcı kimliğidir: yeniden çizimde aynı sıradaki
    // görünüm silinip baştan oluşturulmaz, yerinde güncellenir; "10 dakika …" yeşile dönerken yalnız o yazı değişir,
    // araç titremez. Bu yüzden eklenen görünümlerin her özelliği her çizimde verilmeli (eskisinden kalmasın), içine
    // görünüm eklenen kaplar da önce removeAllViews ile boşaltılmalıdır.
    private static void addChild(RemoteViews parent, int containerId, RemoteViews child, int index) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) parent.addStableView(containerId, child, index);
        else parent.addView(containerId, child);
    }

    // pending: alışkanlığın seçimi henüz sunucuya ulaşmadı (taslakta). Sağdaki değer o sürece soluk renkte ve
    // sonunda "…" ile durur ("10 bab …"); kayıt bitince normal rengine (yeşil/kırmızı) döner.
    private static RemoteViews fieldRow(Context context, int appWidgetId, String groupId, FieldView view, boolean pending,
                                        PrayerWidgetTheme theme, boolean light, float contentWidth) {
        JSONObject field = view.field;
        String key = field.optString("key");
        String label = field.optString("label");
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_habit_field);
        row.setTextViewText(R.id.habit_field_label, field.optBoolean("required") ? label + " *" : label);
        row.setTextColor(R.id.habit_field_label, theme.text);

        boolean hasValue = view.value != null && view.value != JSONObject.NULL;
        boolean text = "metin".equals(field.optString("type"));
        boolean done = hasValue && HabitWidgetData.isDone(view.value);
        int doneColor = light ? 0xFF15803D : theme.colored() ? 0xFFFFFFFF : 0xFF4ADE80;
        int missedColor = missedColor(theme, light);
        String shownValue;
        if (hasValue && !text) {
            shownValue = valueText(field, view.value);
            row.setTextColor(R.id.habit_field_value, pending ? theme.muted : done ? doneColor : missedColor);
        } else {
            // Henüz seçim yokken birim ("sayfa", "dakika") soluk renkle durur: hapların neyi saydığı belli olur.
            shownValue = text ? "" : field.optString("unit");
            row.setTextColor(R.id.habit_field_value, theme.muted);
        }
        if (pending) shownValue = shownValue.isEmpty() ? "…" : shownValue + " …";
        row.setTextViewText(R.id.habit_field_value, shownValue);

        int chipIndex = 0;
        int lineIndex = 0;
        row.removeAllViews(R.id.habit_field_lines);
        for (List<Chip> line : view.lines) {
            RemoteViews lineViews = new RemoteViews(context.getPackageName(), R.layout.widget_habit_line);
            lineViews.removeAllViews(R.id.habit_line);
            for (Chip chip : line) {
                addChild(lineViews, R.id.habit_line, chipView(context, appWidgetId, groupId, field, chip, chipIndex,
                    view.value, theme, light, contentWidth), chipIndex);
                chipIndex++;
            }
            addChild(row, R.id.habit_field_lines, lineViews, lineIndex++);
        }
        return row;
    }

    // Sağdaki değer: "20 sayfa", "Okudum", "Kılmadım"… (okumalar-today.js fieldValueText).
    private static String valueText(JSONObject field, Object value) {
        String unit = field.optString("unit");
        boolean amountOnly = value instanceof Number
            || (value instanceof JSONObject && ((JSONObject) value).optString("choice").isEmpty()
                && ((JSONObject) value).has("amount") && !((JSONObject) value).isNull("amount"));
        String label = HabitWidgetData.valueLabel(field, value);
        return amountOnly && !unit.isEmpty() ? label + " " + unit : label;
    }

    private static RemoteViews chipView(Context context, int appWidgetId, String groupId, JSONObject field, Chip chip,
                                        int index, Object currentValue, PrayerWidgetTheme theme, boolean light,
                                        float contentWidth) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_habit_chip);
        CharSequence label = chip.label;
        if (chip.selected) {
            SpannableString bold = new SpannableString(chip.label);
            bold.setSpan(new StyleSpan(Typeface.BOLD), 0, bold.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            label = bold;
        }
        views.setTextViewText(R.id.habit_chip, label);
        views.setInt(R.id.habit_chip, "setMaxWidth", px(context, contentWidth));

        int background;
        int color;
        if (chip.selected && chip.done) {
            boolean alt = theme.colored();
            background = alt ? R.drawable.widget_habit_chip_done_alt : R.drawable.widget_habit_chip_done;
            color = alt ? theme.background : 0xFFFFFFFF;
        } else if (chip.selected) {
            background = R.drawable.widget_habit_chip_missed;
            color = 0xFFFFFFFF;
        } else {
            background = light ? R.drawable.widget_habit_chip_light : R.drawable.widget_habit_chip_dark;
            color = chip.kind == KIND_ADD || chip.kind == KIND_TEXT ? theme.muted : theme.text;
        }
        views.setInt(R.id.habit_chip, "setBackgroundResource", background);
        views.setTextColor(R.id.habit_chip, color);

        String fieldLabel = field.optString("label");
        String key = field.optString("key");
        String path = appWidgetId + "/" + Uri.encode(key) + "/" + index;
        PendingIntent click;
        String description;
        if (chip.kind == KIND_ADD || chip.kind == KIND_TEXT) {
            click = inputIntent(context, groupId, field, currentValue, path);
            description = chip.kind == KIND_ADD ? fieldLabel + ": başka değer gir" : fieldLabel + ": " + chip.label;
        } else {
            // Seçili hapa dokunmak temizler.
            click = broadcast(context, ACTION_CHIP, "chip/" + path, intent -> intent
                .putExtra(EXTRA_GROUP, groupId)
                .putExtra(EXTRA_KEY, key)
                .putExtra(EXTRA_VALUE, chip.selected ? null : chip.value));
            description = fieldLabel + ": " + chip.label + (chip.selected ? ", seçili" : "");
        }
        views.setOnClickPendingIntent(R.id.habit_chip, click);
        views.setContentDescription(R.id.habit_chip, description);
        return views;
    }

    private interface IntentExtras {
        Intent apply(Intent intent);
    }

    private static PendingIntent broadcast(Context context, String action, String path, IntentExtras extras) {
        Intent intent = new Intent(context, HabitWidgetReceiver.class)
            .setAction(action)
            .setData(Uri.parse("rotakip-habit://" + path));
        if (extras != null) intent = extras.apply(intent);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent inputIntent(Context context, String groupId, JSONObject field, Object currentValue, String path) {
        String current = "";
        if (currentValue instanceof String) current = (String) currentValue;
        else if (currentValue instanceof Number) current = HabitWidgetData.formatNumber(((Number) currentValue).doubleValue());
        Intent intent = new Intent(context, HabitWidgetInputActivity.class)
            .setData(Uri.parse("rotakip-habit://input/" + path))
            .putExtra(EXTRA_GROUP, groupId)
            .putExtra(EXTRA_KEY, field.optString("key"))
            .putExtra(HabitWidgetInputActivity.EXTRA_LABEL, field.optString("label"))
            .putExtra(HabitWidgetInputActivity.EXTRA_TYPE, field.optString("type"))
            .putExtra(HabitWidgetInputActivity.EXTRA_UNIT, field.optString("unit"))
            .putExtra(HabitWidgetInputActivity.EXTRA_STEP, field.optDouble("step", 1))
            .putExtra(HabitWidgetInputActivity.EXTRA_MAX, field.optDouble("max", 9999))
            .putExtra(HabitWidgetInputActivity.EXTRA_CURRENT, current)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Uygulama grubun Ben bölümünde açılır (App Links adresi; MainActivity.appLinkUrl).
    private static PendingIntent openIntent(Context context, int appWidgetId, String groupId) {
        Uri uri = Uri.parse(PrayerWidgetData.BASE_URL + "/grup/" + Uri.encode(groupId) + "/?bolum=ben");
        Intent intent = new Intent(Intent.ACTION_VIEW, uri, context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 40000 + appWidgetId, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Grup + tema ekranı (araç zaten ana ekranda: düğme "Kaydet" der).
    static Intent configScreen(Context context, int appWidgetId) {
        return new Intent(context, PrayerWidgetConfigActivity.class)
            .setData(Uri.parse("rotakip-habit://config/" + appWidgetId))
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
            .putExtra(PrayerWidgetConfigActivity.EXTRA_PINNED, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    private static PendingIntent configIntent(Context context, int appWidgetId) {
        return PendingIntent.getActivity(context, 0, configScreen(context, appWidgetId),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int px(Context context, float dp) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp, context.getResources().getDisplayMetrics()));
    }

    // ---- Alarmlar ---------------------------------------------------------------------------------------

    private static PendingIntent alarmIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, HabitWidgetReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Gece yarısı: uyandırmayan (RTC) alarm; ekran kapalıyken bekler, açılınca hemen gelir ve araç boş çizilir.
    // Bekleyen taslak bağlantı yüzünden gidemediyse 15 dk sonra yeniden denenir.
    private static void scheduleAlarms(Context context, boolean any, boolean retry, long now) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        PendingIntent day = alarmIntent(context, ACTION_DAY, 5);
        PendingIntent again = alarmIntent(context, ACTION_RETRY, 6);
        if (!any) {
            alarms.cancel(day);
            alarms.cancel(again);
            return;
        }
        alarms.setWindow(AlarmManager.RTC, HabitWidgetData.nextMidnight(now) + 3000L, 60 * 1000L, day);
        if (retry) alarms.set(AlarmManager.RTC, now + RETRY_AFTER_MS, again);
        else alarms.cancel(again);
    }
}

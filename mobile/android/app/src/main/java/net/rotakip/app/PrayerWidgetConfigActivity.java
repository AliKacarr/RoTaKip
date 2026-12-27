package net.rotakip.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RemoteViews;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.List;

// Araç eklenirken (ve Android 12+'da araca uzun basıp "Ayarlar" ile) açılan tema ekranı: duvar kâğıdının
// üstünde canlı önizleme, hazır temalar (Koyu, Açık, Yeşil, Şeffaf) ve arka plan opaklığı.
// Konum burada seçilmez: araç, uygulamada Tesbihat sayfasında seçili konumu gösterir.
// Alışkanlık aracında (HabitWidgetProvider) ayrıca grup seçilir: liste uygulamanın oturumuyla sunucudan gelir.
// Zikirmatik araçlarında (ZikirmatikWidgetProvider, 1x1 ZikirmatikWidgetMiniProvider) yalnız tema seçilir; sayaç uygulamadaki Zikirmatik ile ortaktır.
public class PrayerWidgetConfigActivity extends Activity {

    // Bildirimler panelinden sabitlenip ana ekrana zaten eklenmiş araç (PrayerWidgetReceiver.ACTION_PINNED).
    static final String EXTRA_PINNED = "rotakip_pinned";

    private static final int[] CHIP_IDS = {
        R.id.config_theme_koyu, R.id.config_theme_acik, R.id.config_theme_yesil, R.id.config_theme_seffaf
    };
    private static final int CHIP_SELECTED = 0xFF2B67C4;
    private static final int CHIP_BORDER = 0xFFD1D5DB;
    private static final int TEXT_DARK = 0xFF1F2937;

    private int appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private int kind;
    // Tefekkür aracıysa türü ("ayet" … "karisik"); konum ve kesin alarm satırları gizlenir, önizleme ona göre çizilir.
    private String tefekkurType;
    // Alışkanlık aracıysa seçili grup (yoksa null: Ekle düğmesi pasif).
    private boolean habit;
    // Zikirmatik aracıysa konum, kesin alarm ve indirme yoktur; önizleme ortak sayaçla çizilir.
    private boolean zikirmatik;
    private String habitGroupId;
    private String habitGroupName = "";
    private String themeKey = "koyu";
    private int opacity = PrayerWidgetTheme.defaultOpacity("koyu");

    private FrameLayout preview;
    private View opacityRow;
    private SeekBar opacitySeek;
    private TextView opacityValue;
    private View exactRow;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Kullanıcı geri tuşuyla çıkarsa araç eklenmez.
        setResult(RESULT_CANCELED);

        Bundle extras = getIntent() == null ? null : getIntent().getExtras();
        if (extras != null) {
            appWidgetId = extras.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        kind = PrayerWidgetRenderer.kind(this, appWidgetId);
        tefekkurType = TefekkurWidgetRenderer.typeOf(this, appWidgetId);
        habit = HabitWidgetRenderer.isHabitWidget(this, appWidgetId);
        zikirmatik = ZikirmatikWidgetRenderer.isZikirmatikWidget(this, appWidgetId);
        if (habit) {
            habitGroupId = HabitWidgetData.groupOf(this, appWidgetId);
            if (habitGroupId != null) habitGroupName = HabitWidgetData.groupName(this, habitGroupId);
        }
        PrayerWidgetTheme saved = PrayerWidgetTheme.load(this, appWidgetId);
        themeKey = saved.key;
        opacity = PrayerWidgetTheme.hasOpacity(themeKey) ? saved.opacity : PrayerWidgetTheme.defaultOpacity("koyu");

        setContentView(R.layout.activity_prayer_widget_config);
        applySystemBarInsets(findViewById(R.id.config_root), findViewById(R.id.config_sheet));

        preview = findViewById(R.id.config_preview);
        opacityRow = findViewById(R.id.config_opacity_row);
        opacitySeek = findViewById(R.id.config_opacity);
        opacityValue = findViewById(R.id.config_opacity_value);
        exactRow = findViewById(R.id.config_exact_row);

        renderLocation();

        for (int i = 0; i < CHIP_IDS.length; i++) {
            TextView chip = findViewById(CHIP_IDS[i]);
            String key = PrayerWidgetTheme.KEYS[i];
            chip.setText(PrayerWidgetTheme.LABELS[i]);
            chip.setOnClickListener(view -> selectTheme(key));
        }

        opacitySeek.setMax(100);
        opacitySeek.setProgress(opacity);
        opacitySeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                opacity = progress;
                opacityValue.setText("%" + progress);
                renderPreview();
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {}

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {}
        });

        TextView save = findViewById(R.id.config_save);
        // Android 12+'da var olan araç da bu ekranla yeniden ayarlanır.
        boolean existing = getIntent().getBooleanExtra(EXTRA_PINNED, false)
            || AppWidgetManager.getInstance(this).getAppWidgetOptions(appWidgetId).containsKey("rotakip_configured");
        save.setText(existing ? "Kaydet" : "Ekle");
        save.setBackground(rounded(CHIP_SELECTED, 0, 24));
        save.setOnClickListener(view -> confirm());
        findViewById(R.id.config_cancel).setOnClickListener(view -> finish());
        findViewById(R.id.config_exact_button).setOnClickListener(view -> openExactAlarmSettings());
        findViewById(R.id.config_exact_button).setBackground(rounded(0x142B67C4, 0, 18));

        selectTheme(themeKey);
        updateSaveButton();
        if (habit) loadGroups();
        else if (!zikirmatik) fetchIfEmpty();
    }

    private void renderLocation() {
        if (habit) {
            ((TextView) findViewById(R.id.config_title)).setText("Alışkanlıklarım");
            ((TextView) findViewById(R.id.config_location)).setText(
                "Seçtiğiniz grubun bugünkü alışkanlıklarını buradan tek dokunuşla işaretleyin. "
                + "Hepsini görmek için aracı yeniden boyutlandırın.");
            findViewById(R.id.config_group_row).setVisibility(View.VISIBLE);
            return;
        }
        if (zikirmatik) {
            ((TextView) findViewById(R.id.config_title)).setText("Zikirmatik");
            ((TextView) findViewById(R.id.config_location)).setText(
                (ZikirmatikWidgetRenderer.isMini(this, appWidgetId)
                    ? "Her dokunuş bir sayar. Zikri uygulamadan ya da aracı büyütünce çıkan oklarla değiştirebilirsiniz. "
                    : "Ortasına her dokunuş bir sayar; oklarla zikri değiştirin. ")
                + "Sayaç uygulamadaki Zikirmatik ile ortaktır, titreşimi oradan açıp kapatabilirsiniz.");
            return;
        }
        if (tefekkurType != null) {
            ((TextView) findViewById(R.id.config_title)).setText("Tefekkür aracı");
            String description;
            switch (tefekkurType) {
                case "ayet": description = "Her saat başı yeni bir ayet gösterir."; break;
                case "hadis": description = "Her saat başı yeni bir hadis gösterir."; break;
                case "vecize": description = "Her saat başı yeni bir Risale-i Nur vecizesi gösterir."; break;
                default: description = "Her saat başı sırayla bir ayet, bir hadis ve bir vecize gösterir.";
            }
            ((TextView) findViewById(R.id.config_location)).setText(description);
            return;
        }
        String location = PrayerWidgetData.locationName(this);
        TextView locationText = findViewById(R.id.config_location);
        locationText.setText((location.isEmpty() ? "Konum: İstanbul" : "Konum: " + location)
            + " · Değiştirmek için uygulamada Tesbihat sayfasından konum seçin.");
    }

    // Uygulama hiç açılmadıysa elde vakit yoktur: önizleme gerçek vakitlerle dolsun diye hemen indirilir.
    private void fetchIfEmpty() {
        if (tefekkurType != null) {
            boolean missing = false;
            for (String type : TefekkurWidgetRenderer.textTypes(tefekkurType)) {
                if (!TefekkurWidgetData.hasTexts(this, type)) missing = true;
            }
            if (!missing) return;
            new Thread(() -> {
                boolean fetched = false;
                for (String type : TefekkurWidgetRenderer.textTypes(tefekkurType)) {
                    if (!TefekkurWidgetData.hasTexts(getApplicationContext(), type)
                        && TefekkurWidgetData.fetch(getApplicationContext(), type)) fetched = true;
                }
                if (!fetched) return;
                runOnUiThread(() -> {
                    if (!isFinishing()) renderPreview();
                });
            }, "TefekkurWidgetConfigFetch").start();
            return;
        }
        if (PrayerWidgetData.snapshot(this, System.currentTimeMillis()).hasData) return;
        new Thread(() -> {
            if (!PrayerWidgetData.fetch(getApplicationContext())) return;
            runOnUiThread(() -> {
                if (isFinishing()) return;
                renderLocation();
                renderPreview();
            });
        }, "PrayerWidgetConfigFetch").start();
    }

    // Hesabın grupları uygulamanın oturumuyla çekilir (HabitWidgetData.listGroups).
    private void loadGroups() {
        TextView hint = findViewById(R.id.config_group_hint);
        hint.setText("Gruplar yükleniyor…");
        new Thread(() -> {
            List<String[]> groups;
            boolean offline = false;
            try {
                groups = HabitWidgetData.listGroups();
            } catch (Exception error) {
                groups = null;
                offline = true;
            }
            List<String[]> result = groups;
            boolean failed = offline;
            runOnUiThread(() -> {
                if (!isFinishing()) renderGroups(result, failed);
            });
        }, "HabitWidgetConfigGroups").start();
    }

    private void renderGroups(List<String[]> groups, boolean offline) {
        TextView hint = findViewById(R.id.config_group_hint);
        LinearLayout list = findViewById(R.id.config_groups);
        list.removeAllViews();
        if (offline || groups == null || groups.isEmpty()) {
            hint.setVisibility(View.VISIBLE);
            if (offline) {
                hint.setText(habitGroupId == null
                    ? "Bağlantı yok; gruplar yüklenemedi. İnternete bağlanıp yeniden deneyin."
                    : "Bağlantı yok; grup listesi yüklenemedi. Seçili grup: " + habitGroupName);
            } else {
                hint.setText(groups == null
                    ? "Aracı kullanmak için önce uygulamada hesabınızla giriş yapın."
                    : "Henüz bir okuma grubuna üye değilsiniz.");
                habitGroupId = null;
            }
            updateSaveButton();
            renderPreview();
            return;
        }
        hint.setVisibility(View.GONE);
        boolean found = false;
        for (String[] group : groups) {
            if (group[0].equals(habitGroupId)) {
                found = true;
                habitGroupName = group[1];
            }
        }
        // Artık üye olunmayan grup seçili kalmaz; tek grup varsa kendiliğinden seçilir.
        if (!found) {
            habitGroupId = groups.size() == 1 ? groups.get(0)[0] : null;
            habitGroupName = groups.size() == 1 ? groups.get(0)[1] : "";
        }
        for (String[] group : groups) {
            TextView row = new TextView(this);
            row.setText(group[1]);
            row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            row.setSingleLine(true);
            row.setEllipsize(android.text.TextUtils.TruncateAt.END);
            row.setPadding(dp(14), dp(11), dp(14), dp(11));
            row.setTag(group[0]);
            row.setOnClickListener(view -> {
                habitGroupId = group[0];
                habitGroupName = group[1];
                styleGroupRows();
                updateSaveButton();
                renderPreview();
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            params.bottomMargin = dp(6);
            list.addView(row, params);
        }
        if (groups.size() > 4) {
            View scroll = findViewById(R.id.config_groups_scroll);
            scroll.getLayoutParams().height = dp(4 * 50);
            scroll.requestLayout();
        }
        styleGroupRows();
        updateSaveButton();
        renderPreview();
    }

    private void styleGroupRows() {
        LinearLayout list = findViewById(R.id.config_groups);
        for (int i = 0; i < list.getChildCount(); i++) {
            TextView row = (TextView) list.getChildAt(i);
            boolean selected = row.getTag().equals(habitGroupId);
            row.setBackground(rounded(selected ? 0x142B67C4 : 0xFFFFFFFF, selected ? CHIP_SELECTED : CHIP_BORDER, 14));
            row.setTextColor(selected ? CHIP_SELECTED : TEXT_DARK);
            row.setTypeface(null, selected ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL);
        }
    }

    private void updateSaveButton() {
        TextView save = findViewById(R.id.config_save);
        boolean enabled = !habit || habitGroupId != null;
        save.setEnabled(enabled);
        save.setAlpha(enabled ? 1f : 0.45f);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // İzin ekranından dönünce uyarı kalkar.
        // Tefekkür araçları saat başında birkaç dakika sapabilir, kesin alarm istemez.
        exactRow.setVisibility(tefekkurType != null || habit || zikirmatik || PrayerWidgetRenderer.canScheduleExact(this)
            ? View.GONE : View.VISIBLE);
    }

    private void selectTheme(String key) {
        themeKey = key;
        for (int i = 0; i < CHIP_IDS.length; i++) {
            TextView chip = findViewById(CHIP_IDS[i]);
            boolean selected = PrayerWidgetTheme.KEYS[i].equals(key);
            chip.setBackground(rounded(selected ? CHIP_SELECTED : 0xFFFFFFFF, selected ? 0 : CHIP_BORDER, 20));
            chip.setTextColor(selected ? 0xFFFFFFFF : TEXT_DARK);
        }
        boolean adjustable = PrayerWidgetTheme.hasOpacity(key);
        opacityRow.setVisibility(adjustable ? View.VISIBLE : View.GONE);
        if (adjustable) {
            opacitySeek.setProgress(opacity);
            opacityValue.setText("%" + opacity);
        }
        renderPreview();
    }

    private void renderPreview() {
        if (preview == null) return;
        if (habit) {
            float width = 320;
            float height = 170;
            RemoteViews views = HabitWidgetRenderer.buildPreview(this, appWidgetId, habitGroupId, habitGroupName, width, height,
                PrayerWidgetTheme.of(themeKey, opacity), System.currentTimeMillis());
            preview.removeAllViews();
            preview.addView(views.apply(this, preview), new FrameLayout.LayoutParams(dp(width), dp(height), android.view.Gravity.CENTER));
            return;
        }
        if (zikirmatik) {
            float size = ZikirmatikWidgetRenderer.isMini(this, appWidgetId) ? ZikirmatikWidgetRenderer.MINI_SIZE_DP : 170;
            RemoteViews views = ZikirmatikWidgetRenderer.build(this, appWidgetId, size, size, PrayerWidgetTheme.of(themeKey, opacity));
            preview.removeAllViews();
            preview.addView(views.apply(this, preview), new FrameLayout.LayoutParams(dp(size), dp(size), android.view.Gravity.CENTER));
            return;
        }
        if (tefekkurType != null) {
            float width = 320;
            float height = 160;
            RemoteViews views = TefekkurWidgetRenderer.build(this, tefekkurType, appWidgetId, width, height,
                PrayerWidgetTheme.of(themeKey, opacity), System.currentTimeMillis());
            preview.removeAllViews();
            preview.addView(views.apply(this, preview), new FrameLayout.LayoutParams(dp(width), dp(height), android.view.Gravity.CENTER));
            return;
        }
        float width = kind == PrayerWidgetRenderer.KIND_WIDE ? 320 : kind == PrayerWidgetRenderer.KIND_MINI ? 84 : 160;
        float height = kind == PrayerWidgetRenderer.KIND_WIDE ? 84 : kind == PrayerWidgetRenderer.KIND_MINI ? 84 : 176;
        RemoteViews views = PrayerWidgetRenderer.build(this, kind, width, height,
            PrayerWidgetData.snapshot(this, System.currentTimeMillis()),
            PrayerWidgetTheme.of(themeKey, opacity), true);
        preview.removeAllViews();
        View view = views.apply(this, preview);
        preview.addView(view, new FrameLayout.LayoutParams(dp(width), dp(height), android.view.Gravity.CENTER));
    }

    private void confirm() {
        if (habit && habitGroupId == null) {
            Toast.makeText(this, "Bir grup seçin", Toast.LENGTH_SHORT).show();
            return;
        }
        PrayerWidgetTheme.save(this, appWidgetId, themeKey, PrayerWidgetTheme.hasOpacity(themeKey) ? opacity : 0);
        AppWidgetManager manager = AppWidgetManager.getInstance(this);
        Bundle options = manager.getAppWidgetOptions(appWidgetId);
        // İlk kez ayarlanan araç yeni eklenmiştir; ayarlı bir araç yeniden düzenleniyordur. Araç ana ekrana
        // eklenince kullanıcı ana ekrana döner (sitedeki toast görünmez), bu yüzden onay yerel toast'la verilir.
        boolean added = !options.containsKey("rotakip_configured");
        Toast.makeText(getApplicationContext(), added ? "Araç ana ekrana eklendi" : "Araç ayarları kaydedildi", Toast.LENGTH_SHORT).show();
        options.putBoolean("rotakip_configured", true);
        manager.updateAppWidgetOptions(appWidgetId, options);
        if (habit) {
            HabitWidgetData.setGroup(this, appWidgetId, habitGroupId, habitGroupName);
            // Anahtar yoksa uygulamanın oturumuyla alınır, sonra bugünün alışkanlıkları çekilir.
            HabitWidgetRenderer.refreshInBackground(this, null, habitGroupId);
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId));
            finish();
            return;
        }
        if (zikirmatik) {
            ZikirmatikWidgetRenderer.updateAll(this);
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId));
            finish();
            return;
        }
        if (tefekkurType != null) {
            TefekkurWidgetRenderer.updateAll(this);
            // Metin yoksa (ya da liste bitmek üzereyse) arka planda indirilir.
            sendBroadcast(new Intent(this, TefekkurWidgetReceiver.class).setAction(TefekkurWidgetRenderer.ACTION_HOUR));
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId));
            finish();
            return;
        }
        PrayerWidgetRenderer.updateAll(this, false);
        // Elde vakit yoksa (uygulama hiç açılmadıysa) arka planda indirilir.
        sendBroadcast(new Intent(this, PrayerWidgetReceiver.class).setAction(PrayerWidgetRenderer.ACTION_TICK));
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId));
        finish();
    }

    private void openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        try {
            startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                Uri.parse("package:" + getPackageName())));
        } catch (Exception error) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getPackageName())));
        }
    }

    // Android 15+ (targetSdk 35+) pencereyi kenardan kenara çizer: beyaz panel gezinme çubuğunun arkasına kadar
    // uzanır, düğmeleri ise çubuğun üstünde kalır.
    private void applySystemBarInsets(View root, View sheet) {
        int sheetBottom = sheet.getPaddingBottom();
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, 0);
            sheet.setPadding(sheet.getPaddingLeft(), sheet.getPaddingTop(), sheet.getPaddingRight(), sheetBottom + bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(root);
    }

    private GradientDrawable rounded(int fill, int stroke, int radiusDp) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(fill);
        drawable.setCornerRadius(dp(radiusDp));
        if (stroke != 0) drawable.setStroke(dp(1), stroke);
        return drawable;
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}

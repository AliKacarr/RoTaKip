package net.rotakip.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.util.TypedValue;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

// "Alışkanlıklarım" aracında "+" (serbest sayı) ya da not alışkanlığına dokununca açılan küçük pencere.
// Uygulamanın tamamı açılmaz: saydam etkinliğin üstünde yalnız bir giriş kutusu görünür. Girilen değer taslağa
// yazılır ve araçtaki seçimler gibi gönderilir (HabitWidgetData.setDraft → HabitWidgetRenderer.refreshInBackground).
public class HabitWidgetInputActivity extends Activity {

    static final String EXTRA_LABEL = "rotakip_label";
    static final String EXTRA_TYPE = "rotakip_type";
    static final String EXTRA_UNIT = "rotakip_unit";
    static final String EXTRA_STEP = "rotakip_step";
    static final String EXTRA_MAX = "rotakip_max";
    static final String EXTRA_CURRENT = "rotakip_current";
    private static final int MAX_TEXT_LENGTH = 280;

    private String groupId;
    private String key;
    private boolean text;
    private double step;
    private double max;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        groupId = getIntent().getStringExtra(HabitWidgetRenderer.EXTRA_GROUP);
        key = getIntent().getStringExtra(HabitWidgetRenderer.EXTRA_KEY);
        if (groupId == null || groupId.isEmpty() || key == null) {
            finish();
            return;
        }
        text = "metin".equals(getIntent().getStringExtra(EXTRA_TYPE));
        step = getIntent().getDoubleExtra(EXTRA_STEP, 1);
        max = getIntent().getDoubleExtra(EXTRA_MAX, 9999);
        String label = getIntent().getStringExtra(EXTRA_LABEL);
        String unit = getIntent().getStringExtra(EXTRA_UNIT);
        String current = getIntent().getStringExtra(EXTRA_CURRENT);

        EditText input = new EditText(this);
        if (text) {
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
            input.setMinLines(2);
            input.setMaxLines(6);
            input.setFilters(new InputFilter[] { new InputFilter.LengthFilter(MAX_TEXT_LENGTH) });
            input.setHint("Bugün için notun");
        } else {
            input.setInputType(InputType.TYPE_CLASS_NUMBER | (step < 1 ? InputType.TYPE_NUMBER_FLAG_DECIMAL : 0));
            input.setHint(unit == null || unit.isEmpty() ? "Değer" : unit);
        }
        if (current != null && !current.isEmpty()) {
            input.setText(current);
            input.setSelection(input.getText().length());
        }
        FrameLayout box = new FrameLayout(this);
        int padding = dp(22);
        box.setPadding(padding, dp(8), padding, 0);
        box.addView(input);

        AlertDialog.Builder builder = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
            .setTitle(label == null || label.isEmpty() ? "Alışkanlık" : label)
            .setView(box)
            .setPositiveButton("Kaydet", null)
            .setNegativeButton("Vazgeç", (dialog, which) -> dialog.dismiss());
        if (current != null && !current.isEmpty()) {
            builder.setNeutralButton("Temizle", (dialog, which) -> {
                save(null);
                dialog.dismiss();
            });
        }
        AlertDialog dialog = builder.create();
        dialog.setOnDismissListener(ignored -> finish());
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            if (submit(input.getText().toString())) dialog.dismiss();
        }));
        if (dialog.getWindow() != null) {
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        }
        input.requestFocus();
        dialog.show();
    }

    // Geçersiz sayıda pencere açık kalır.
    private boolean submit(String raw) {
        String value = raw.trim();
        if (text) {
            save(value.isEmpty() ? null : value);
            return true;
        }
        if (value.isEmpty()) {
            save(null);
            return true;
        }
        double number;
        try {
            number = Double.parseDouble(value.replace(',', '.'));
        } catch (NumberFormatException error) {
            number = Double.NaN;
        }
        double ratio = number / step;
        if (Double.isNaN(number) || number <= 0 || number > max || Math.abs(ratio - Math.round(ratio)) > 1e-9) {
            String limit = HabitWidgetData.formatNumber(max);
            Toast.makeText(this, step < 1
                ? "0'dan büyük, en çok " + limit + " olan bir değer girin (" + HabitWidgetData.formatNumber(step) + " adımla)"
                : "1 ile " + limit + " arasında bir sayı girin", Toast.LENGTH_SHORT).show();
            return false;
        }
        save(number == Math.rint(number) ? (Object) (long) number : (Object) number);
        return true;
    }

    private void save(Object value) {
        HabitWidgetData.setDraft(this, groupId, key, value);
        HabitWidgetRenderer.refreshInBackground(this, null, groupId);
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}

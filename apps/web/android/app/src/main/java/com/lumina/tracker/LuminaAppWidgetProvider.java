package com.lumina.tracker;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import java.util.List;

public class LuminaAppWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        LuminaWidgetHelper.recomputeTotalsFromDb(context);
        SharedPreferences prefs = context.getSharedPreferences(LuminaWidgetHelper.PREFS_NAME, Context.MODE_PRIVATE);
        boolean masked = LuminaWidgetHelper.isPrivacyMasked(context);

        String balance = masked ? "₹••••" : prefs.getString(LuminaWidgetHelper.KEY_BALANCE, "₹0.00");
        String inflow = masked ? "₹•••" : prefs.getString(LuminaWidgetHelper.KEY_INFLOW, "₹0");
        String outflow = masked ? "₹•••" : prefs.getString(LuminaWidgetHelper.KEY_OUTFLOW, "₹0");
        List<WidgetTemplate> templates = LuminaWidgetHelper.getTemplates(context);

        int[] btnIds = new int[]{R.id.btn_template_1, R.id.btn_template_2, R.id.btn_template_3};
        int[] labelIds = new int[]{R.id.btn_template_1_label, R.id.btn_template_2_label, R.id.btn_template_3_label};
        int[] amountIds = new int[]{R.id.btn_template_1_amount, R.id.btn_template_2_amount, R.id.btn_template_3_amount};

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.lumina_widget);

            views.setTextViewText(R.id.widget_balance, balance);
            views.setTextViewText(R.id.widget_inflow, inflow);
            views.setTextViewText(R.id.widget_outflow, outflow);
            views.setTextViewText(R.id.widget_privacy_toggle, masked ? "🙈" : "👁");

            // Header tap: open dashboard
            Intent baseIntent = new Intent(context, MainActivity.class);
            baseIntent.putExtra("route", "/dashboard");
            baseIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent basePendingIntent = PendingIntent.getActivity(
                context, 0, baseIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_header_tap, basePendingIntent);

            // Privacy eye toggle (no WebView launch)
            Intent privacyIntent = new Intent(context, LuminaWidgetActionReceiver.class);
            privacyIntent.setAction(LuminaWidgetActionReceiver.ACTION_TOGGLE_PRIVACY);
            PendingIntent privacyPendingIntent = PendingIntent.getBroadcast(
                context, 1099, privacyIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_privacy_toggle, privacyPendingIntent);

            // 3 customizable 1-tap silent quick-log buttons (no WebView launch!)
            for (int i = 0; i < 3; i++) {
                WidgetTemplate tpl = templates.get(i);
                views.setTextViewText(labelIds[i], tpl.displayLabel());
                views.setTextViewText(amountIds[i], tpl.formattedAmount());

                Intent logIntent = new Intent(context, LuminaWidgetActionReceiver.class);
                logIntent.setAction(LuminaWidgetActionReceiver.ACTION_QUICK_LOG);
                logIntent.putExtra(LuminaWidgetActionReceiver.EXTRA_TEMPLATE_INDEX, i);
                PendingIntent logPendingIntent = PendingIntent.getBroadcast(
                    context, 1001 + i, logIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                views.setOnClickPendingIntent(btnIds[i], logPendingIntent);
            }

            // Voice-to-Expense button (launches voice capture inside Add flow)
            Intent voiceIntent = new Intent(context, MainActivity.class);
            voiceIntent.putExtra("route", "/dashboard/add?voice=true");
            voiceIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent voicePendingIntent = PendingIntent.getActivity(
                context, 1004, voiceIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.btn_voice_log, voicePendingIntent);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }
}

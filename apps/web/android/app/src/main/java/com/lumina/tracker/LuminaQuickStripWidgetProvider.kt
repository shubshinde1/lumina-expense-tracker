package com.lumina.tracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

class LuminaQuickStripWidgetProvider : AppWidgetProvider {

    constructor() : super()

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val templates = LuminaWidgetHelper.getTemplates(context)
        val tpl1 = templates.getOrNull(0)
        val tpl2 = templates.getOrNull(1)

        for (appWidgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.lumina_quick_strip_widget)

            views.setOnClickPendingIntent(
                R.id.strip_btn_expense,
                activityIntent(context, 2001, "/dashboard/add?type=expense")
            )
            views.setOnClickPendingIntent(
                R.id.strip_btn_income,
                activityIntent(context, 2002, "/dashboard/add?type=income")
            )
            views.setOnClickPendingIntent(
                R.id.strip_btn_voice,
                activityIntent(context, 2003, "/dashboard/add?voice=true")
            )

            if (tpl1 != null) {
                views.setTextViewText(R.id.strip_tpl1_label, tpl1.emoji.ifEmpty { tpl1.label.take(4) })
                views.setTextViewText(R.id.strip_tpl1_amount, tpl1.formattedAmount())
                views.setOnClickPendingIntent(R.id.strip_btn_tpl1, quickLogIntent(context, 2011, 0))
            }
            if (tpl2 != null) {
                views.setTextViewText(R.id.strip_tpl2_label, tpl2.emoji.ifEmpty { tpl2.label.take(4) })
                views.setTextViewText(R.id.strip_tpl2_amount, tpl2.formattedAmount())
                views.setOnClickPendingIntent(R.id.strip_btn_tpl2, quickLogIntent(context, 2012, 1))
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }

    private fun activityIntent(context: Context, requestCode: Int, route: String): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            putExtra("route", route)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun quickLogIntent(context: Context, requestCode: Int, index: Int): PendingIntent {
        val intent = Intent(context, LuminaWidgetActionReceiver::class.java).apply {
            action = LuminaWidgetActionReceiver.ACTION_QUICK_LOG
            putExtra(LuminaWidgetActionReceiver.EXTRA_TEMPLATE_INDEX, index)
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }
}

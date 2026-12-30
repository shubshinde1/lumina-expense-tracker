package com.lumina.tracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.util.Log
import android.view.View
import android.widget.RemoteViews

class LuminaRecentWidgetProvider : AppWidgetProvider() {

    private data class RecentTx(val id: String, val title: String, val type: String, val amount: Double)

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val masked = LuminaWidgetHelper.isPrivacyMasked(context)
        val rows = loadRecentTransactions(context)

        val rowIds = intArrayOf(R.id.recent_row_0, R.id.recent_row_1, R.id.recent_row_2, R.id.recent_row_3)
        val titleIds = intArrayOf(R.id.recent_title_0, R.id.recent_title_1, R.id.recent_title_2, R.id.recent_title_3)
        val amountIds = intArrayOf(R.id.recent_amount_0, R.id.recent_amount_1, R.id.recent_amount_2, R.id.recent_amount_3)

        for (appWidgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.lumina_recent_widget)
            views.setTextViewText(R.id.recent_privacy_toggle, if (masked) "🙈" else "👁")

            val privacyIntent = Intent(context, LuminaWidgetActionReceiver::class.java).apply {
                action = LuminaWidgetActionReceiver.ACTION_TOGGLE_PRIVACY
            }
            views.setOnClickPendingIntent(
                R.id.recent_privacy_toggle,
                PendingIntent.getBroadcast(
                    context,
                    3099,
                    privacyIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )

            val voiceIntent = Intent(context, MainActivity::class.java).apply {
                putExtra("route", "/dashboard/add?voice=true")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            views.setOnClickPendingIntent(
                R.id.recent_btn_voice,
                PendingIntent.getActivity(
                    context,
                    3098,
                    voiceIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )

            if (rows.isEmpty()) {
                views.setViewVisibility(R.id.recent_empty, View.VISIBLE)
                rowIds.forEach { views.setViewVisibility(it, View.GONE) }
            } else {
                views.setViewVisibility(R.id.recent_empty, View.GONE)
                for (i in rowIds.indices) {
                    val tx = rows.getOrNull(i)
                    if (tx == null) {
                        views.setViewVisibility(rowIds[i], View.GONE)
                        continue
                    }
                    views.setViewVisibility(rowIds[i], View.VISIBLE)
                    views.setTextViewText(titleIds[i], tx.title)
                    val prefix = if (tx.type == "income") "+" else "-"
                    val amtText = if (masked) "${prefix}₹•••" else "$prefix${LuminaWidgetHelper.formatInr(tx.amount)}"
                    views.setTextViewText(amountIds[i], amtText)
                    views.setTextColor(
                        amountIds[i],
                        Color.parseColor(if (tx.type == "income") "#6bfe9c" else "#ff716c")
                    )

                    val editIntent = Intent(context, MainActivity::class.java).apply {
                        putExtra("route", "/dashboard/edit?id=${tx.id}")
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    }
                    views.setOnClickPendingIntent(
                        rowIds[i],
                        PendingIntent.getActivity(
                            context,
                            3001 + i,
                            editIntent,
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                        )
                    )
                }
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }

    private fun loadRecentTransactions(context: Context): List<RecentTx> {
        val result = mutableListOf<RecentTx>()
        try {
            val helper = LuminaDatabaseHelper.getInstance(context)
            val passcode = SecurePrefs.getDatabasePasscode(context)
            val db = helper.getReadableDatabase(passcode)
            val cursor = db.rawQuery(
                "SELECT id, description, type, amount FROM transactions WHERE deleted = 0 ORDER BY date DESC LIMIT 4",
                null
            )
            while (cursor.moveToNext()) {
                val id = cursor.getString(0) ?: continue
                val rawDesc = cursor.getString(1) ?: "Transaction"
                val title = if (rawDesc.startsWith("enc:v1:") || rawDesc.isBlank()) "Transaction" else rawDesc
                val type = cursor.getString(2) ?: "expense"
                val amount = cursor.getDouble(3)
                result.add(RecentTx(id, title, type, amount))
            }
            cursor.close()
        } catch (e: Exception) {
            Log.w("LuminaRecentWidget", "Unable to read recent transactions from SQLite", e)
        }
        return result
    }
}

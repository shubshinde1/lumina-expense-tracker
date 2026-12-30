package com.lumina.tracker

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale

data class WidgetTemplate(
    val emoji: String,
    val label: String,
    val amount: Double,
    val categoryKeyword: String,
    val paymentMode: String
) {
    fun displayLabel(): String {
        return if (emoji.isNotEmpty()) "$emoji $label" else label
    }

    fun formattedAmount(): String {
        val rounded = if (amount == amount.toLong().toDouble()) {
            amount.toLong().toString()
        } else {
            String.format(Locale.US, "%.2f", amount)
        }
        return "₹$rounded"
    }
}

object LuminaWidgetHelper {
    const val PREFS_NAME = "LuminaPrefs"
    const val KEY_PRIVACY_MASK = "widget_privacy_mask"
    const val KEY_TEMPLATES = "widget_templates_json"
    const val KEY_BALANCE = "widget_balance"
    const val KEY_INFLOW = "widget_inflow"
    const val KEY_OUTFLOW = "widget_outflow"

    private val defaultTemplates = listOf(
        WidgetTemplate("☕", "Coffee", 50.0, "Food", "UPI"),
        WidgetTemplate("🚇", "Metro", 30.0, "Transport", "UPI"),
        WidgetTemplate("🛒", "Grocery", 500.0, "Groceries", "UPI")
    )

    @JvmStatic
    fun isPrivacyMasked(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getBoolean(KEY_PRIVACY_MASK, false)
    }

    @JvmStatic
    fun setPrivacyMasked(context: Context, masked: Boolean) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putBoolean(KEY_PRIVACY_MASK, masked).apply()
    }

    @JvmStatic
    fun getTemplates(context: Context): List<WidgetTemplate> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_TEMPLATES, null) ?: return defaultTemplates
        return try {
            val arr = JSONArray(raw)
            val parsed = mutableListOf<WidgetTemplate>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val amount = obj.optDouble("amount", 0.0)
                if (amount <= 0.0) continue
                parsed.add(
                    WidgetTemplate(
                        emoji = obj.optString("emoji", "").trim(),
                        label = obj.optString("label", "Quick").trim().ifEmpty { "Quick" },
                        amount = amount,
                        categoryKeyword = obj.optString("categoryKeyword", obj.optString("label", "Other")).trim(),
                        paymentMode = obj.optString("paymentMode", "UPI").trim().ifEmpty { "UPI" }
                    )
                )
            }
            if (parsed.size >= 3) parsed.take(3)
            else parsed + defaultTemplates.drop(parsed.size)
        } catch (e: Exception) {
            Log.w("LuminaWidgetHelper", "Invalid templates JSON; using defaults", e)
            defaultTemplates
        }
    }

    @JvmStatic
    fun saveTemplatesJson(context: Context, json: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_TEMPLATES, json).apply()
    }

    @JvmStatic
    fun formatInr(amount: Double, decimals: Boolean = false): String {
        val nf = NumberFormat.getNumberInstance(Locale("en", "IN"))
        if (decimals) {
            nf.minimumFractionDigits = 2
            nf.maximumFractionDigits = 2
        } else {
            nf.maximumFractionDigits = 0
        }
        return "₹${nf.format(amount)}"
    }

    /**
     * Recomputes balance/inflow/outflow straight from SQLCipher so background SMS inserts
     * and 1-tap widget logs keep all widgets instantly accurate without opening WebView.
     */
    @JvmStatic
    fun recomputeTotalsFromDb(context: Context) {
        try {
            val helper = LuminaDatabaseHelper.getInstance(context)
            val passcode = SecurePrefs.getDatabasePasscode(context)
            val db = helper.getReadableDatabase(passcode)
            var income = 0.0
            var expense = 0.0
            val cursor = db.rawQuery(
                "SELECT type, COALESCE(SUM(amount), 0) FROM transactions WHERE deleted = 0 GROUP BY type",
                null
            )
            while (cursor.moveToNext()) {
                val type = cursor.getString(0) ?: ""
                val sum = cursor.getDouble(1)
                if (type == "income") income += sum else expense += sum
            }
            cursor.close()

            val balance = income - expense
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString(KEY_BALANCE, formatInr(balance, decimals = true))
                .putString(KEY_INFLOW, formatInr(income, decimals = false))
                .putString(KEY_OUTFLOW, formatInr(expense, decimals = false))
                .apply()
        } catch (e: Exception) {
            Log.w("LuminaWidgetHelper", "Unable to recompute widget totals from SQLite", e)
        }
    }

    @JvmStatic
    fun refreshAllWidgets(context: Context) {
        val mgr = AppWidgetManager.getInstance(context)
        val providers = listOf(
            LuminaAppWidgetProvider::class.java,
            LuminaQuickStripWidgetProvider::class.java,
            LuminaRecentWidgetProvider::class.java
        )
        for (provider in providers) {
            val ids = mgr.getAppWidgetIds(ComponentName(context, provider))
            if (ids != null && ids.isNotEmpty()) {
                val intent = Intent(context, provider).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }
    }
}

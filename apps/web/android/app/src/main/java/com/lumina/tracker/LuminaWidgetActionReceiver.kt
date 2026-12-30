package com.lumina.tracker

import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.util.Log
import android.widget.Toast
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import net.sqlcipher.database.SQLiteDatabase
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

class LuminaWidgetActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_QUICK_LOG = "com.lumina.tracker.ACTION_WIDGET_QUICK_LOG"
        const val ACTION_TOGGLE_PRIVACY = "com.lumina.tracker.ACTION_WIDGET_TOGGLE_PRIVACY"
        const val EXTRA_TEMPLATE_INDEX = "template_index"
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_TOGGLE_PRIVACY -> {
                val nextMasked = !LuminaWidgetHelper.isPrivacyMasked(context)
                LuminaWidgetHelper.setPrivacyMasked(context, nextMasked)
                LuminaWidgetHelper.refreshAllWidgets(context)
            }

            ACTION_QUICK_LOG -> {
                val idx = intent.getIntExtra(EXTRA_TEMPLATE_INDEX, 0).coerceIn(0, 2)
                val templates = LuminaWidgetHelper.getTemplates(context)
                val tpl = templates.getOrNull(idx) ?: return
                performSilentQuickLog(context, tpl)
            }
        }
    }

    private fun performSilentQuickLog(context: Context, tpl: WidgetTemplate) {
        try {
            val helper = LuminaDatabaseHelper.getInstance(context)
            val passcode = SecurePrefs.getDatabasePasscode(context)
            val db = helper.getWritableDatabase(passcode)

            val catId = resolveCategoryId(db, tpl.categoryKeyword)
            if (catId.isEmpty()) {
                // No local categories synced yet — fall back to opening the pre-filled form
                val fallbackIntent = Intent(context, MainActivity::class.java).apply {
                    putExtra("route", "/dashboard/add?template=${android.net.Uri.encode(tpl.label)}&amount=${tpl.amount}")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                context.startActivity(fallbackIntent)
                return
            }

            val tempId = UUID.randomUUID().toString()
            val mutationId = UUID.randomUUID().toString()
            val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            sdf.timeZone = TimeZone.getTimeZone("UTC")
            val isoDate = sdf.format(Date())

            val txValues = ContentValues().apply {
                put("id", tempId)
                put("server_id", null as String?)
                put("client_mutation_id", mutationId)
                put("type", "expense")
                put("amount", tpl.amount)
                put("date", isoDate)
                put("description", tpl.label)
                put("category", catId)
                put("subcategory", null as String?)
                put("paymentMode", tpl.paymentMode)
                put("subPaymentMode", null as String?)
                put("location", null as String?)
                put("sync_status", "pending")
                put("depends_on_temp_id", null as String?)
                put("updated_at", System.currentTimeMillis())
                put("deleted", 0)
            }
            db.insertWithOnConflict("transactions", null, txValues, SQLiteDatabase.CONFLICT_REPLACE)

            val payloadJson = JSONObject().apply {
                put("type", "expense")
                put("amount", tpl.amount)
                put("date", isoDate)
                put("description", tpl.label)
                put("category", catId)
                put("paymentMode", tpl.paymentMode)
            }

            val outboxValues = ContentValues().apply {
                put("client_mutation_id", mutationId)
                put("entity_type", "transaction")
                put("operation", "create")
                put("entity_local_id", tempId)
                put("payload", payloadJson.toString())
                put("depends_on_temp_id", null as String?)
                put("status", "pending")
                put("retry_count", 0)
                put("created_at", System.currentTimeMillis())
                put("last_attempt_at", null as Long?)
            }
            db.insertWithOnConflict("outbox", null, outboxValues, SQLiteDatabase.CONFLICT_REPLACE)

            val syncRequest = OneTimeWorkRequestBuilder<SmsSyncWorker>().build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                "OutboxSyncWork",
                ExistingWorkPolicy.KEEP,
                syncRequest
            )

            LuminaWidgetHelper.recomputeTotalsFromDb(context)
            LuminaWidgetHelper.refreshAllWidgets(context)
            Toast.makeText(
                context,
                "Logged: ${tpl.displayLabel()} · ${tpl.formattedAmount()}",
                Toast.LENGTH_SHORT
            ).show()
        } catch (e: Exception) {
            Log.e("LuminaWidgetAction", "Silent widget quick-log failed", e)
            Toast.makeText(context, "Could not log from widget. Opening app…", Toast.LENGTH_SHORT).show()
            val fallbackIntent = Intent(context, MainActivity::class.java).apply {
                putExtra("route", "/dashboard/add?template=${android.net.Uri.encode(tpl.label)}&amount=${tpl.amount}")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            context.startActivity(fallbackIntent)
        }
    }

    private fun resolveCategoryId(db: SQLiteDatabase, keyword: String): String {
        val clean = keyword.trim()
        var catId = ""
        if (clean.isNotEmpty()) {
            val cursor = db.rawQuery(
                "SELECT id FROM categories WHERE deleted = 0 AND type = 'expense' AND (LOWER(name) = LOWER(?) OR LOWER(name) LIKE LOWER(?)) LIMIT 1",
                arrayOf(clean, "%$clean%")
            )
            if (cursor.moveToFirst()) {
                catId = cursor.getString(0) ?: ""
            }
            cursor.close()
        }
        if (catId.isEmpty()) {
            val cursor = db.rawQuery(
                "SELECT id FROM categories WHERE deleted = 0 AND type = 'expense' AND LOWER(name) IN ('others', 'other', 'uncategorized') LIMIT 1",
                null
            )
            if (cursor.moveToFirst()) {
                catId = cursor.getString(0) ?: ""
            }
            cursor.close()
        }
        if (catId.isEmpty()) {
            val cursor = db.rawQuery(
                "SELECT id FROM categories WHERE deleted = 0 AND type = 'expense' LIMIT 1",
                null
            )
            if (cursor.moveToFirst()) {
                catId = cursor.getString(0) ?: ""
            }
            cursor.close()
        }
        return catId
    }
}

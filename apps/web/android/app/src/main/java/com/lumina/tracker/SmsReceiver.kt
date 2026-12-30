package com.lumina.tracker

import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.telephony.SmsMessage
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import net.sqlcipher.database.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

class SmsReceiver : BroadcastReceiver() {

    companion object {
        private var mainActivityInstance: MainActivity? = null

        @JvmStatic
        fun setMainActivity(activity: MainActivity?) {
            mainActivityInstance = activity
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if ("android.provider.Telephony.SMS_RECEIVED" != intent.action) return

        // Respect user's smsParserActive preference before intercepting SMS messages
        if (!SecurePrefs.isSmsParserActive(context)) {
            Log.d("LuminaSmsReceiver", "SMS parser disabled in settings. Skipping.")
            return
        }

        val bundle = intent.extras ?: return
        val pdus = bundle.get("pdus") as? Array<*> ?: return

        for (pdu in pdus) {
            val smsMessage = SmsMessage.createFromPdu(pdu as ByteArray)
            val sender = smsMessage.displayOriginatingAddress ?: "Unknown"
            val body = smsMessage.messageBody ?: ""

            if (!TransactionSmsFilter.shouldProcess(body)) {
                continue
            }

            // Do NOT auto-log upcoming autopay/mandate alerts as completed expenses
            if (TransactionSmsFilter.isMandate(body) &&
                !Regex("\\b(debited|paid|deducted|executed)\\b", RegexOption.IGNORE_CASE).containsMatchIn(body)
            ) {
                Log.d("LuminaSmsReceiver", "Mandate reminder detected; notifying webview without auto-logging expense.")
                mainActivityInstance?.triggerSmsReceived(sender, body)
                continue
            }

            val timestamp = smsMessage.timestampMillis
            val smsHash = SmsParser.computeSmsHash(sender, body, timestamp)

            if (SmsDedupCache.isProcessed(context, smsHash)) {
                continue
            }
            SmsDedupCache.markProcessed(context, smsHash)

            val parsedRaw = SmsParser.parse(context, sender, body, timestamp)
            // Treat confirmed refunds/reversals as income
            val parsed = if (TransactionSmsFilter.isRefund(body) && parsedRaw.direction == "expense") {
                parsedRaw.copy(direction = "income")
            } else {
                parsedRaw
            }

            if (parsed.amount <= 0.0) {
                mainActivityInstance?.triggerSmsReceived(sender, body)
                continue
            }

            val tempId = UUID.randomUUID().toString()
            // Persist to shared SQLCipher DB (never close the singleton helper DB handle!)
            try {
                val helper = LuminaDatabaseHelper.getInstance(context)
                val passcode = SecurePrefs.getDatabasePasscode(context)
                val db = helper.getWritableDatabase(passcode)

                if (!isParserActiveInDb(db)) {
                    Log.d("LuminaSmsReceiver", "SMS parser disabled in local DB settings. Skipping.")
                    continue
                }

                try {
                    TransactionNotifier.notify(context, parsed, tempId)
                } catch (e: Exception) {
                    Log.e("LuminaSmsReceiver", "Failed to post transaction notification", e)
                }

                val mutationId = UUID.randomUUID().toString()

                val resolvedCategory = resolveCategoryAndSubId(db, parsed.category, parsed.subcategory)
                val resolvedCategoryId = resolvedCategory.first
                // Only store valid ObjectId/existing sub-ID; NEVER send raw keyword string as ObjectId
                val resolvedSubId = resolvedCategory.second

                val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("UTC")
                val isoDate = sdf.format(Date(parsed.timestamp))

                val txValues = ContentValues().apply {
                    put("id", tempId)
                    put("server_id", null as String?)
                    put("client_mutation_id", mutationId)
                    put("type", parsed.direction)
                    put("amount", parsed.amount)
                    put("date", isoDate)
                    put("description", "SMS: ${parsed.merchant}")
                    put("category", resolvedCategoryId)
                    put("subcategory", resolvedSubId)
                    put("paymentMode", parsed.paymentType)
                    put("subPaymentMode", null as String?)
                    put("location", null as String?)
                    put("sync_status", "pending")
                    put("depends_on_temp_id", null as String?)
                    put("updated_at", System.currentTimeMillis())
                    put("deleted", 0)
                }
                db.insertWithOnConflict("transactions", null, txValues, SQLiteDatabase.CONFLICT_REPLACE)

                val payloadJson = JSONObject().apply {
                    put("type", parsed.direction)
                    put("amount", parsed.amount)
                    put("date", isoDate)
                    put("description", "SMS: ${parsed.merchant}")
                    if (resolvedCategoryId.isNotEmpty()) put("category", resolvedCategoryId)
                    if (!resolvedSubId.isNullOrEmpty()) put("subcategory", resolvedSubId)
                    put("paymentMode", parsed.paymentType)
                    put("metadata", JSONObject().apply {
                        put("smsHash", smsHash)
                        put("rawSms", body)
                    })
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

                // Immediately refresh all home-screen widgets with live totals & recent SMS entry
                LuminaWidgetHelper.recomputeTotalsFromDb(context)
                LuminaWidgetHelper.refreshAllWidgets(context)
            } catch (e: Exception) {
                Log.e("LuminaSmsReceiver", "Failed to write SMS transaction to local SQLite DB", e)
            }

            mainActivityInstance?.triggerSmsReceived(sender, body)
        }
    }

    private fun isParserActiveInDb(db: SQLiteDatabase): Boolean {
        return try {
            val cursor = db.rawQuery("SELECT smsParserActive FROM settings LIMIT 1", null)
            val active = if (cursor.moveToFirst()) cursor.getInt(0) != 0 else true
            cursor.close()
            active
        } catch (_: Exception) {
            true
        }
    }

    private fun resolveCategoryAndSubId(
        db: SQLiteDatabase,
        categoryName: String,
        subKeyword: String
    ): Pair<String, String?> {
        // 1. Matching category name
        var catId = ""
        var subsJson: String? = null

        var cursor = db.rawQuery(
            "SELECT id, subcategories FROM categories WHERE deleted = 0 AND LOWER(name) = LOWER(?) LIMIT 1",
            arrayOf(categoryName)
        )
        if (cursor.moveToFirst()) {
            catId = cursor.getString(0) ?: ""
            subsJson = cursor.getString(1)
        }
        cursor.close()

        // 2. Fallback: default category
        if (catId.isEmpty()) {
            cursor = db.rawQuery(
                "SELECT id, subcategories FROM categories WHERE deleted = 0 AND LOWER(name) IN ('others', 'uncategorized', 'other') LIMIT 1",
                null
            )
            if (cursor.moveToFirst()) {
                catId = cursor.getString(0) ?: ""
                subsJson = cursor.getString(1)
            }
            cursor.close()
        }

        // 3. Ultimate fallback: first active category (empty string lets backend resolve cleanly)
        if (catId.isEmpty()) {
            cursor = db.rawQuery("SELECT id, subcategories FROM categories WHERE deleted = 0 LIMIT 1", null)
            if (cursor.moveToFirst()) {
                catId = cursor.getString(0) ?: ""
                subsJson = cursor.getString(1)
            }
            cursor.close()
        }

        // Resolve subcategory ObjectId from JSON only if it actually exists (never send raw keyword string)
        var resolvedSubId: String? = null
        if (!subsJson.isNullOrEmpty() && subKeyword.isNotEmpty()) {
            try {
                val arr = JSONArray(subsJson)
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    if (obj.optString("name", "").equals(subKeyword, ignoreCase = true)) {
                        val candidateId = obj.optString("_id", "").ifEmpty { obj.optString("id", "") }
                        if (candidateId.matches(Regex("^[a-fA-F0-9]{24}$"))) {
                            resolvedSubId = candidateId
                            break
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        return Pair(catId, resolvedSubId)
    }
}

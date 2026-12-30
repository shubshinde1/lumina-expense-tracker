package com.lumina.tracker

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.util.Log
import android.widget.Toast
import androidx.core.app.RemoteInput
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import net.sqlcipher.database.SQLiteDatabase
import org.json.JSONObject
import java.util.UUID

class SmsNotificationActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_CONFIRM = "com.lumina.tracker.ACTION_SMS_CONFIRM"
        const val ACTION_IGNORE = "com.lumina.tracker.ACTION_SMS_IGNORE"
        const val ACTION_ADD_NOTE = "com.lumina.tracker.ACTION_SMS_ADD_NOTE"
        const val KEY_NOTE_INPUT = "key_sms_note_input"
        const val EXTRA_TX_ID = "extra_tx_id"
        const val EXTRA_NOTIFICATION_ID = "extra_notification_id"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val txId = intent.getStringExtra(EXTRA_TX_ID)
        val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, -1)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        when (intent.action) {
            ACTION_CONFIRM -> {
                if (notificationId != -1) manager.cancel(notificationId)
                Toast.makeText(context, "Transaction confirmed", Toast.LENGTH_SHORT).show()
            }

            ACTION_IGNORE -> {
                if (!txId.isNullOrEmpty()) {
                    softDeleteTransaction(context, txId)
                }
                if (notificationId != -1) manager.cancel(notificationId)
                Toast.makeText(context, "Ignored and removed", Toast.LENGTH_SHORT).show()
            }

            ACTION_ADD_NOTE -> {
                val results = RemoteInput.getResultsFromIntent(intent)
                val note = results?.getCharSequence(KEY_NOTE_INPUT)?.toString()?.trim()
                if (!txId.isNullOrEmpty() && !note.isNullOrEmpty()) {
                    updateTransactionDescription(context, txId, note)
                    Toast.makeText(context, "Note saved: $note", Toast.LENGTH_SHORT).show()
                }
                if (notificationId != -1) manager.cancel(notificationId)
            }
        }
    }

    private fun softDeleteTransaction(context: Context, txId: String) {
        try {
            val helper = LuminaDatabaseHelper.getInstance(context)
            val passcode = SecurePrefs.getDatabasePasscode(context)
            val db = helper.getWritableDatabase(passcode)

            val cv = ContentValues().apply {
                put("deleted", 1)
                put("sync_status", "pending")
                put("updated_at", System.currentTimeMillis())
            }
            db.update("transactions", cv, "id = ?", arrayOf(txId))

            val mutationId = UUID.randomUUID().toString()
            val outboxValues = ContentValues().apply {
                put("client_mutation_id", mutationId)
                put("entity_type", "transaction")
                put("operation", "delete")
                put("entity_local_id", txId)
                put("payload", "{}")
                put("depends_on_temp_id", txId)
                put("status", "pending")
                put("retry_count", 0)
                put("created_at", System.currentTimeMillis())
                put("last_attempt_at", null as Long?)
            }
            db.insertWithOnConflict("outbox", null, outboxValues, SQLiteDatabase.CONFLICT_REPLACE)

            enqueueSync(context)
            LuminaWidgetHelper.recomputeTotalsFromDb(context)
            LuminaWidgetHelper.refreshAllWidgets(context)
        } catch (e: Exception) {
            Log.e("SmsNotifAction", "Failed to ignore/soft-delete SMS transaction", e)
        }
    }

    private fun updateTransactionDescription(context: Context, txId: String, note: String) {
        try {
            val helper = LuminaDatabaseHelper.getInstance(context)
            val passcode = SecurePrefs.getDatabasePasscode(context)
            val db = helper.getWritableDatabase(passcode)

            val cv = ContentValues().apply {
                put("description", note)
                put("sync_status", "pending")
                put("updated_at", System.currentTimeMillis())
            }
            db.update("transactions", cv, "id = ?", arrayOf(txId))

            val mutationId = UUID.randomUUID().toString()
            val payloadJson = JSONObject().apply {
                put("description", note)
            }
            val outboxValues = ContentValues().apply {
                put("client_mutation_id", mutationId)
                put("entity_type", "transaction")
                put("operation", "update")
                put("entity_local_id", txId)
                put("payload", payloadJson.toString())
                put("depends_on_temp_id", txId)
                put("status", "pending")
                put("retry_count", 0)
                put("created_at", System.currentTimeMillis())
                put("last_attempt_at", null as Long?)
            }
            db.insertWithOnConflict("outbox", null, outboxValues, SQLiteDatabase.CONFLICT_REPLACE)

            enqueueSync(context)
            LuminaWidgetHelper.refreshAllWidgets(context)
        } catch (e: Exception) {
            Log.e("SmsNotifAction", "Failed to update SMS transaction note", e)
        }
    }

    private fun enqueueSync(context: Context) {
        val syncRequest = OneTimeWorkRequestBuilder<SmsSyncWorker>().build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "OutboxSyncWork",
            ExistingWorkPolicy.KEEP,
            syncRequest
        )
    }
}

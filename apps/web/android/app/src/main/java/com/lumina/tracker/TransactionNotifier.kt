package com.lumina.tracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput

object TransactionNotifier {
    private const val CHANNEL_ID = "transaction_alerts"
    private const val CHANNEL_NAME = "Transaction Alerts"

    @JvmStatic
    fun createChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Alerts for parsed mobile transactions"
            }
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    @JvmStatic
    @JvmOverloads
    fun notify(context: Context, tx: ParsedTransaction, txId: String? = null) {
        createChannel(context)

        val directionLabel = if (tx.direction == "income") "Credited (Income)" else "Debited (Spend)"
        val title = "₹${tx.amount} $directionLabel"
        val body = "${tx.merchant} · ${tx.category}"
        val notificationId = tx.rawSms.hashCode()

        val targetRoute = if (!txId.isNullOrEmpty()) {
            "/dashboard/edit?id=${android.net.Uri.encode(txId)}"
        } else {
            "/dashboard/add?sms=${android.net.Uri.encode(tx.rawSms)}"
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("route", targetRoute)
            putExtra("amount", tx.amount)
            putExtra("direction", tx.direction)
            putExtra("merchant", tx.merchant)
            putExtra("category", tx.category)
            putExtra("subcategory", tx.subcategory)
            putExtra("paymentType", tx.paymentType)
            putExtra("accountRef", tx.accountRef)
            putExtra("rawSms", tx.rawSms)
        }

        val immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val mutableFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }

        val contentPendingIntent = PendingIntent.getActivity(context, notificationId, intent, immutableFlags)

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(contentPendingIntent)
            .setAutoCancel(true)

        if (!txId.isNullOrEmpty()) {
            // Confirm action
            val confirmIntent = Intent(context, SmsNotificationActionReceiver::class.java).apply {
                action = SmsNotificationActionReceiver.ACTION_CONFIRM
                putExtra(SmsNotificationActionReceiver.EXTRA_TX_ID, txId)
                putExtra(SmsNotificationActionReceiver.EXTRA_NOTIFICATION_ID, notificationId)
            }
            val confirmPi = PendingIntent.getBroadcast(context, notificationId + 1, confirmIntent, immutableFlags)
            builder.addAction(0, "Confirm", confirmPi)

            // Quick Note inline reply action (requires FLAG_MUTABLE on Android 12+)
            val remoteInput = RemoteInput.Builder(SmsNotificationActionReceiver.KEY_NOTE_INPUT)
                .setLabel("Add note (e.g., Dinner with team)")
                .build()
            val noteIntent = Intent(context, SmsNotificationActionReceiver::class.java).apply {
                action = SmsNotificationActionReceiver.ACTION_ADD_NOTE
                putExtra(SmsNotificationActionReceiver.EXTRA_TX_ID, txId)
                putExtra(SmsNotificationActionReceiver.EXTRA_NOTIFICATION_ID, notificationId)
            }
            val notePi = PendingIntent.getBroadcast(context, notificationId + 2, noteIntent, mutableFlags)
            val noteAction = NotificationCompat.Action.Builder(0, "Quick Note", notePi)
                .addRemoteInput(remoteInput)
                .build()
            builder.addAction(noteAction)

            // Ignore / Undo action (soft-deletes auto-logged entry)
            val ignoreIntent = Intent(context, SmsNotificationActionReceiver::class.java).apply {
                action = SmsNotificationActionReceiver.ACTION_IGNORE
                putExtra(SmsNotificationActionReceiver.EXTRA_TX_ID, txId)
                putExtra(SmsNotificationActionReceiver.EXTRA_NOTIFICATION_ID, notificationId)
            }
            val ignorePi = PendingIntent.getBroadcast(context, notificationId + 3, ignoreIntent, immutableFlags)
            builder.addAction(0, "Ignore", ignorePi)
        }

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(notificationId, builder.build())
    }
}

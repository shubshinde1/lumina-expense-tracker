package com.lumina.tracker

import android.content.ContentValues
import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import net.sqlcipher.database.SQLiteDatabase
import org.json.JSONObject
import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

class SmsSyncWorker(
    context: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(context, workerParams) {

    companion object {
        private const val TAG = "LuminaSmsSyncWorker"
        private val ENTITY_ROUTES = mapOf(
            "transaction" to "/transactions",
            "category" to "/categories",
            "payment_mode" to "/payment-modes",
            "setting" to "/auth/settings"
        )
        private val ENTITY_TABLES = mapOf(
            "transaction" to "transactions",
            "category" to "categories",
            "payment_mode" to "payment_modes",
            "setting" to "settings"
        )

        private fun parseServerTimestamp(resJson: JSONObject): Long {
            val raw = resJson.opt("updatedAt") ?: return System.currentTimeMillis()
            if (raw is Number) return raw.toLong()
            if (raw is String && raw.isNotBlank()) {
                val patterns = listOf(
                    "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                    "yyyy-MM-dd'T'HH:mm:ss'Z'"
                )
                for (pattern in patterns) {
                    try {
                        val sdf = SimpleDateFormat(pattern, Locale.US)
                        sdf.timeZone = TimeZone.getTimeZone("UTC")
                        val parsed = sdf.parse(raw)
                        if (parsed != null) return parsed.time
                    } catch (_: Exception) {}
                }
            }
            return System.currentTimeMillis()
        }
    }

    override suspend fun doWork(): Result {
        var token = SecurePrefs.getToken(applicationContext)
        val apiUrl = SecurePrefs.getApiUrl(applicationContext)

        if (token.isNullOrEmpty() || apiUrl.isNullOrEmpty()) {
            Log.w(TAG, "Missing encrypted session credentials. Skipping background sync.")
            return Result.success()
        }

        var refreshedOnce = false

        try {
            val helper = LuminaDatabaseHelper.getInstance(applicationContext)
            val passcode = SecurePrefs.getDatabasePasscode(applicationContext)
            val db = helper.getWritableDatabase(passcode)

            // Never close `db` — it is managed by the singleton SQLiteOpenHelper across threads
            val cursor = db.rawQuery(
                "SELECT * FROM outbox WHERE status = 'pending' ORDER BY created_at ASC",
                null
            )

            val pendingList = mutableListOf<JSONObject>()
            while (cursor.moveToNext()) {
                pendingList.add(JSONObject().apply {
                    put("client_mutation_id", cursor.getString(cursor.getColumnIndexOrThrow("client_mutation_id")))
                    put("entity_type", cursor.getString(cursor.getColumnIndexOrThrow("entity_type")))
                    put("operation", cursor.getString(cursor.getColumnIndexOrThrow("operation")))
                    put("entity_local_id", cursor.getString(cursor.getColumnIndexOrThrow("entity_local_id")))
                    put("payload", cursor.getString(cursor.getColumnIndexOrThrow("payload")))
                    put("depends_on_temp_id", cursor.getString(cursor.getColumnIndexOrThrow("depends_on_temp_id")))
                    put("retry_count", cursor.getInt(cursor.getColumnIndexOrThrow("retry_count")))
                })
            }
            cursor.close()

            if (pendingList.isEmpty()) {
                return Result.success()
            }

            for (item in pendingList) {
                val mutationId = item.getString("client_mutation_id")
                val entityType = item.getString("entity_type")
                val operation = item.getString("operation")
                val localId = item.getString("entity_local_id")
                val payloadStr = item.getString("payload")
                val retryCount = item.getInt("retry_count")

                val tableName = ENTITY_TABLES[entityType] ?: continue
                val route = ENTITY_ROUTES[entityType] ?: continue

                db.update(
                    "outbox",
                    ContentValues().apply { put("status", "syncing") },
                    "client_mutation_id = ?",
                    arrayOf(mutationId)
                )
                db.update(
                    tableName,
                    ContentValues().apply { put("sync_status", "syncing") },
                    "id = ?",
                    arrayOf(localId)
                )

                val requestUrl: URL
                val method: String

                if (operation == "custom") {
                    val customObj = JSONObject(payloadStr)
                    val endpoint = customObj.getString("endpoint")
                    method = customObj.getString("httpMethod").uppercase()
                    requestUrl = URL("$apiUrl$endpoint")
                } else if (entityType == "setting" && (operation == "create" || operation == "update")) {
                    requestUrl = URL("$apiUrl$route")
                    method = "PUT"
                } else if (operation == "create") {
                    requestUrl = URL("$apiUrl$route")
                    method = "POST"
                } else {
                    val serverId = getServerId(db, tableName, localId)
                    if (serverId.isNullOrEmpty()) {
                        if (operation == "delete") {
                            db.delete(tableName, "id = ?", arrayOf(localId))
                            db.delete("outbox", "client_mutation_id = ?", arrayOf(mutationId))
                            continue
                        }
                        markFailed(db, tableName, localId, mutationId, operation)
                        continue
                    }
                    requestUrl = URL("$apiUrl$route/$serverId")
                    method = if (operation == "delete") "DELETE" else "PUT"
                }

                try {
                    val conn = requestUrl.openConnection() as HttpURLConnection
                    conn.requestMethod = method
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    conn.setRequestProperty("Accept", "application/json")
                    conn.setRequestProperty("Authorization", "Bearer $token")
                    conn.setRequestProperty("Idempotency-Key", mutationId)
                    conn.connectTimeout = 15000
                    conn.readTimeout = 15000

                    if (method != "DELETE") {
                        val bodyToSend = if (operation == "custom") {
                            JSONObject(payloadStr).optJSONObject("body")?.toString() ?: "{}"
                        } else {
                            payloadStr
                        }
                        conn.doOutput = true
                        conn.outputStream.use { os ->
                            os.write(bodyToSend.toByteArray(Charsets.UTF_8))
                        }
                    }

                    var code = conn.responseCode
                    if (code == 401 && !refreshedOnce) {
                        val nextToken = tryRefreshNativeToken(apiUrl)
                        if (!nextToken.isNullOrEmpty()) {
                            token = nextToken
                            refreshedOnce = true
                            val retryConn = requestUrl.openConnection() as HttpURLConnection
                            retryConn.requestMethod = method
                            retryConn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                            retryConn.setRequestProperty("Accept", "application/json")
                            retryConn.setRequestProperty("Authorization", "Bearer $token")
                            retryConn.setRequestProperty("Idempotency-Key", mutationId)
                            retryConn.setRequestProperty("X-Client-Type", "mobile")
                            retryConn.connectTimeout = 15000
                            retryConn.readTimeout = 15000
                            if (method != "DELETE") {
                                val bodyToSend = if (operation == "custom") {
                                    JSONObject(payloadStr).optJSONObject("body")?.toString() ?: "{}"
                                } else {
                                    payloadStr
                                }
                                retryConn.doOutput = true
                                retryConn.outputStream.use { os ->
                                    os.write(bodyToSend.toByteArray(Charsets.UTF_8))
                                }
                            }
                            code = retryConn.responseCode
                            if (code == 200 || code == 201) {
                                val responseText = retryConn.inputStream.bufferedReader().use(BufferedReader::readText)
                                val resJson = JSONObject(responseText)
                                val serverUpdatedAt = parseServerTimestamp(resJson)
                                val serverId = resJson.optString("_id", "")
                                    .ifEmpty { resJson.optString("id", "") }
                                    .ifEmpty { resJson.optJSONObject("transaction")?.optString("_id", "") ?: "" }
                                    .ifEmpty { resJson.optJSONObject("category")?.optString("_id", "") ?: "" }
                                    .ifEmpty { resJson.optJSONObject("paymentMode")?.optString("_id", "") ?: "" }
                                db.beginTransaction()
                                try {
                                    if (operation == "delete") {
                                        db.delete(tableName, "id = ?", arrayOf(localId))
                                    } else {
                                        val resolvedServerId = if (serverId.isNotEmpty()) serverId else localId
                                        db.update(
                                            tableName,
                                            ContentValues().apply {
                                                put("server_id", resolvedServerId)
                                                put("sync_status", "synced")
                                                put("updated_at", serverUpdatedAt)
                                            },
                                            "id = ?",
                                            arrayOf(localId)
                                        )
                                        if (resolvedServerId != localId && entityType != "setting") {
                                            reconcileSqliteDependencies(db, localId, resolvedServerId)
                                        }
                                    }
                                    db.delete("outbox", "client_mutation_id = ?", arrayOf(mutationId))
                                    db.setTransactionSuccessful()
                                } finally {
                                    db.endTransaction()
                                }
                                continue
                            } else if (code >= 500 || code == 429) {
                                rollbackPending(db, tableName, localId, mutationId, retryCount + 1)
                                return Result.retry()
                            } else {
                                markFailed(db, tableName, localId, mutationId, operation)
                                continue
                            }
                        }
                    }
                    if (code == 200 || code == 201) {
                        val responseText = conn.inputStream.bufferedReader().use(BufferedReader::readText)
                        val resJson = JSONObject(responseText)
                        val serverUpdatedAt = parseServerTimestamp(resJson)

                        val serverId = resJson.optString("_id", "")
                            .ifEmpty { resJson.optString("id", "") }
                            .ifEmpty { resJson.optJSONObject("transaction")?.optString("_id", "") ?: "" }
                            .ifEmpty { resJson.optJSONObject("category")?.optString("_id", "") ?: "" }
                            .ifEmpty { resJson.optJSONObject("paymentMode")?.optString("_id", "") ?: "" }

                        db.beginTransaction()
                        try {
                            if (operation == "delete") {
                                db.delete(tableName, "id = ?", arrayOf(localId))
                            } else {
                                val resolvedServerId = if (serverId.isNotEmpty()) serverId else localId
                                db.update(
                                    tableName,
                                    ContentValues().apply {
                                        put("server_id", resolvedServerId)
                                        put("sync_status", "synced")
                                        put("updated_at", serverUpdatedAt)
                                    },
                                    "id = ?",
                                    arrayOf(localId)
                                )
                                if (resolvedServerId != localId && entityType != "setting") {
                                    reconcileSqliteDependencies(db, localId, resolvedServerId)
                                }
                            }
                            db.delete("outbox", "client_mutation_id = ?", arrayOf(mutationId))
                            db.setTransactionSuccessful()
                        } finally {
                            db.endTransaction()
                        }
                    } else if (code >= 500 || code == 429) {
                        rollbackPending(db, tableName, localId, mutationId, retryCount + 1)
                        return Result.retry()
                    } else {
                        markFailed(db, tableName, localId, mutationId, operation)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Network error syncing $mutationId: ${e.message}")
                    rollbackPending(db, tableName, localId, mutationId, retryCount + 1)
                    return Result.retry()
                }
            }

            return Result.success()
        } catch (e: Exception) {
            Log.e(TAG, "Background outbox sync failed: ${e.message}", e)
            return Result.retry()
        }
    }

    private fun tryRefreshNativeToken(apiUrl: String): String? {
        val rt = SecurePrefs.getRefreshToken(applicationContext) ?: return null
        if (rt.isBlank()) return null
        return try {
            val url = URL("$apiUrl/auth/refresh")
            val conn = url.openConnection() as HttpURLConnection
            conn.requestMethod = "POST"
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("X-Client-Type", "mobile")
            conn.connectTimeout = 10000
            conn.readTimeout = 10000
            conn.doOutput = true
            val body = JSONObject().put("refreshToken", rt).toString()
            conn.outputStream.use { os -> os.write(body.toByteArray(Charsets.UTF_8)) }

            if (conn.responseCode == 200) {
                val text = conn.inputStream.bufferedReader().use(BufferedReader::readText)
                val json = JSONObject(text)
                val nextAccess = json.optString("accessToken", "").ifEmpty { json.optString("token", "") }
                val nextRefresh = json.optString("refreshToken", "")
                if (nextAccess.isNotEmpty()) {
                    SecurePrefs.setTokens(applicationContext, nextAccess, nextRefresh.ifEmpty { null })
                    return nextAccess
                }
            }
            null
        } catch (e: Exception) {
            Log.w(TAG, "Native background token refresh failed: ${e.message}")
            null
        }
    }

    private fun getServerId(db: SQLiteDatabase, tableName: String, localId: String): String? {
        val cursor = db.rawQuery("SELECT server_id FROM $tableName WHERE id = ?", arrayOf(localId))
        val serverId = if (cursor.moveToFirst()) cursor.getString(0) else null
        cursor.close()
        return serverId
    }

    private fun markFailed(
        db: SQLiteDatabase,
        tableName: String,
        localId: String,
        mutationId: String,
        operation: String
    ) {
        db.update(
            "outbox",
            ContentValues().apply { put("status", "failed") },
            "client_mutation_id = ?",
            arrayOf(mutationId)
        )
        db.update(
            tableName,
            ContentValues().apply {
                put("sync_status", "failed")
                if (operation == "delete") put("deleted", 0)
            },
            "id = ?",
            arrayOf(localId)
        )
    }

    private fun rollbackPending(
        db: SQLiteDatabase,
        tableName: String,
        localId: String,
        mutationId: String,
        nextRetry: Int
    ) {
        db.update(
            "outbox",
            ContentValues().apply {
                put("status", "pending")
                put("retry_count", nextRetry)
                put("last_attempt_at", System.currentTimeMillis())
            },
            "client_mutation_id = ?",
            arrayOf(mutationId)
        )
        db.update(
            tableName,
            ContentValues().apply { put("sync_status", "pending") },
            "id = ?",
            arrayOf(localId)
        )
    }

    private fun reconcileSqliteDependencies(db: SQLiteDatabase, tempId: String, serverId: String) {
        val cursor = db.rawQuery("SELECT client_mutation_id, payload, depends_on_temp_id FROM outbox", null)
        while (cursor.moveToNext()) {
            val mutId = cursor.getString(0)
            var payloadStr = cursor.getString(1)
            var dependsId = cursor.getString(2)
            var dirty = false

            if (dependsId == tempId) {
                dependsId = null
                dirty = true
            }
            if (payloadStr.contains(tempId)) {
                payloadStr = payloadStr.replace(tempId, serverId)
                dirty = true
            }
            if (dirty) {
                db.update(
                    "outbox",
                    ContentValues().apply {
                        put("payload", payloadStr)
                        put("depends_on_temp_id", dependsId)
                    },
                    "client_mutation_id = ?",
                    arrayOf(mutId)
                )
            }
        }
        cursor.close()

        db.execSQL(
            "UPDATE transactions SET category = ?, depends_on_temp_id = NULL WHERE category = ?",
            arrayOf(serverId, tempId)
        )
        db.execSQL(
            "UPDATE transactions SET subcategory = ?, depends_on_temp_id = NULL WHERE subcategory = ?",
            arrayOf(serverId, tempId)
        )
    }
}

package com.lumina.tracker

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys

object SecurePrefs {
    private const val TAG = "LuminaSecurePrefs"
    private const val SECURE_PREFS_NAME = "LuminaPrefsSecure"
    private const val LEGACY_PREFS_NAME = "LuminaPrefs"
    private const val KEY_TOKEN = "token"
    private const val KEY_REFRESH_TOKEN = "refreshToken"
    private const val KEY_API_URL = "apiUrl"
    private const val KEY_EMAIL = "email"
    private const val KEY_DB_PASSCODE = "dbPasscode"
    private const val KEY_SMS_PARSER_ACTIVE = "smsParserActive"

    private fun getEncryptedPrefs(context: Context): SharedPreferences? = try {
        val masterKeyAlias = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
        EncryptedSharedPreferences.create(
            SECURE_PREFS_NAME,
            masterKeyAlias,
            context,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (e: Exception) {
        Log.e(TAG, "EncryptedSharedPreferences unavailable; refusing plaintext secret fallback", e)
        null
    }

    @JvmStatic
    fun clearLegacyCredentials(context: Context) {
        context.getSharedPreferences(LEGACY_PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_TOKEN)
            .remove(KEY_EMAIL)
            .remove(KEY_API_URL)
            .apply()
    }

    @JvmStatic
    @JvmOverloads
    fun saveSession(
        context: Context,
        token: String,
        email: String,
        apiUrl: String,
        smsParserActive: Boolean = true,
        refreshToken: String? = null
    ) {
        clearLegacyCredentials(context)
        val prefs = getEncryptedPrefs(context) ?: return
        val editor = prefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_EMAIL, email)
            .putString(KEY_API_URL, apiUrl)
            .putBoolean(KEY_SMS_PARSER_ACTIVE, smsParserActive)
        if (!refreshToken.isNullOrEmpty()) {
            editor.putString(KEY_REFRESH_TOKEN, refreshToken)
        }
        editor.apply()
    }

    @JvmStatic
    fun clearSession(context: Context) {
        clearLegacyCredentials(context)
        val prefs = getEncryptedPrefs(context) ?: return
        prefs.edit()
            .remove(KEY_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_EMAIL)
            .remove(KEY_API_URL)
            .remove(KEY_SMS_PARSER_ACTIVE)
            .apply()
    }

    @JvmStatic
    fun getToken(context: Context): String? {
        return getEncryptedPrefs(context)?.getString(KEY_TOKEN, null)
    }

    @JvmStatic
    fun getRefreshToken(context: Context): String? {
        return getEncryptedPrefs(context)?.getString(KEY_REFRESH_TOKEN, null)
    }

    @JvmStatic
    fun setTokens(context: Context, accessToken: String, refreshToken: String?) {
        val prefs = getEncryptedPrefs(context) ?: return
        val editor = prefs.edit().putString(KEY_TOKEN, accessToken)
        if (!refreshToken.isNullOrEmpty()) {
            editor.putString(KEY_REFRESH_TOKEN, refreshToken)
        }
        editor.apply()
    }

    @JvmStatic
    fun getApiUrl(context: Context): String? {
        return getEncryptedPrefs(context)?.getString(KEY_API_URL, null)
    }

    @JvmStatic
    fun getEmail(context: Context): String? {
        return getEncryptedPrefs(context)?.getString(KEY_EMAIL, null)
    }

    @JvmStatic
    fun isSmsParserActive(context: Context): Boolean {
        return getEncryptedPrefs(context)?.getBoolean(KEY_SMS_PARSER_ACTIVE, true) ?: true
    }

    @JvmStatic
    fun setSmsParserActive(context: Context, active: Boolean) {
        getEncryptedPrefs(context)?.edit()?.putBoolean(KEY_SMS_PARSER_ACTIVE, active)?.apply()
    }

    @JvmStatic
    fun getDatabasePasscode(context: Context): String {
        val prefs = getEncryptedPrefs(context)
            ?: throw IllegalStateException("Android Keystore unavailable for encrypted database passcode")
        var passcode = prefs.getString(KEY_DB_PASSCODE, null)
        if (passcode == null) {
            passcode = java.util.UUID.randomUUID().toString()
            prefs.edit().putString(KEY_DB_PASSCODE, passcode).apply()
        }
        return passcode
    }
}

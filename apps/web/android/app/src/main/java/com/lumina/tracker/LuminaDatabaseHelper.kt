package com.lumina.tracker

import android.content.Context
import net.sqlcipher.database.SQLiteDatabase
import net.sqlcipher.database.SQLiteOpenHelper

class LuminaDatabaseHelper private constructor(context: Context) :
    SQLiteOpenHelper(context, DATABASE_NAME, null, DATABASE_VERSION) {

    companion object {
        const val DATABASE_NAME = "LuminaDB.db"
        const val DATABASE_VERSION = 3

        private var instance: LuminaDatabaseHelper? = null

        @Synchronized
        fun getInstance(context: Context): LuminaDatabaseHelper {
            if (instance == null) {
                SQLiteDatabase.loadLibs(context.applicationContext)
                instance = LuminaDatabaseHelper(context.applicationContext)
            }
            return instance!!
        }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS transactions (
                id TEXT PRIMARY KEY,
                server_id TEXT,
                client_mutation_id TEXT NOT NULL,
                type TEXT NOT NULL,
                amount REAL NOT NULL,
                date TEXT NOT NULL,
                description TEXT,
                category TEXT NOT NULL,
                subcategory TEXT,
                paymentMode TEXT,
                subPaymentMode TEXT,
                location TEXT,
                sync_status TEXT DEFAULT 'pending',
                depends_on_temp_id TEXT,
                updated_at INTEGER NOT NULL,
                deleted INTEGER DEFAULT 0
            );
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS outbox (
                client_mutation_id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                operation TEXT NOT NULL,
                entity_local_id TEXT NOT NULL,
                payload TEXT NOT NULL,
                depends_on_temp_id TEXT,
                status TEXT DEFAULT 'pending',
                retry_count INTEGER DEFAULT 0,
                created_at INTEGER NOT NULL,
                last_attempt_at INTEGER
            );
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS sync_meta (
                entity_type TEXT PRIMARY KEY,
                last_fetched_at INTEGER NOT NULL
            );
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS categories (
                id TEXT PRIMARY KEY,
                server_id TEXT,
                client_mutation_id TEXT,
                name TEXT NOT NULL,
                icon TEXT,
                color TEXT,
                type TEXT,
                subcategories TEXT,
                isGlobal INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending',
                depends_on_temp_id TEXT,
                updated_at INTEGER NOT NULL,
                deleted INTEGER DEFAULT 0
            );
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS payment_modes (
                id TEXT PRIMARY KEY,
                server_id TEXT,
                client_mutation_id TEXT,
                name TEXT NOT NULL,
                subPaymentModes TEXT,
                isGlobal INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending',
                depends_on_temp_id TEXT,
                updated_at INTEGER NOT NULL,
                deleted INTEGER DEFAULT 0
            );
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS settings (
                id TEXT PRIMARY KEY,
                server_id TEXT,
                client_mutation_id TEXT,
                autoOpenKeyboard INTEGER DEFAULT 1,
                smsParserActive INTEGER DEFAULT 1,
                sync_status TEXT DEFAULT 'pending',
                depends_on_temp_id TEXT,
                updated_at INTEGER NOT NULL,
                deleted INTEGER DEFAULT 0
            );
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS monthly_rollups (
                monthKey TEXT PRIMARY KEY,
                data TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
        """.trimIndent())

        db.execSQL("CREATE INDEX IF NOT EXISTS idx_tx_deleted_date ON transactions(deleted, date);")
    }

    private fun ensureColumn(db: SQLiteDatabase, table: String, column: String, definition: String) {
        val cursor = db.rawQuery("PRAGMA table_info($table)", null)
        var exists = false
        while (cursor.moveToNext()) {
            if (cursor.getString(cursor.getColumnIndexOrThrow("name")) == column) {
                exists = true
                break
            }
        }
        cursor.close()
        if (!exists) {
            db.execSQL("ALTER TABLE $table ADD COLUMN $column $definition")
        }
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        onCreate(db)
        if (oldVersion < 2) {
            ensureColumn(db, "categories", "type", "TEXT")
            ensureColumn(db, "categories", "isGlobal", "INTEGER DEFAULT 0")
            ensureColumn(db, "payment_modes", "isGlobal", "INTEGER DEFAULT 0")
        }
        if (oldVersion < 3) {
            db.execSQL("""
                CREATE TABLE IF NOT EXISTS monthly_rollups (
                    monthKey TEXT PRIMARY KEY,
                    data TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                );
            """.trimIndent())
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_tx_deleted_date ON transactions(deleted, date);")
        }
    }
}

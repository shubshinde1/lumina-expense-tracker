import Dexie, { type Table } from "dexie";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { toEpochMs } from "./entityUtils";
import { clearLegacyOfflineCaches } from "./offline";

const SQLITE_DB_VERSION = 2;
const USER_SCOPE_KEY = "lumina_db_user_id";

const ALLOWED_TABLES = new Set([
  "transactions",
  "categories",
  "payment_modes",
  "settings",
  "outbox",
  "sync_meta",
]);

const SQLITE_COLUMNS: Record<string, string[]> = {
  transactions: [
    "id",
    "server_id",
    "client_mutation_id",
    "type",
    "amount",
    "date",
    "description",
    "category",
    "subcategory",
    "paymentMode",
    "subPaymentMode",
    "location",
    "sync_status",
    "depends_on_temp_id",
    "updated_at",
    "deleted",
  ],
  categories: [
    "id",
    "server_id",
    "client_mutation_id",
    "name",
    "icon",
    "color",
    "type",
    "subcategories",
    "isGlobal",
    "sync_status",
    "depends_on_temp_id",
    "updated_at",
    "deleted",
  ],
  payment_modes: [
    "id",
    "server_id",
    "client_mutation_id",
    "name",
    "subPaymentModes",
    "isGlobal",
    "sync_status",
    "depends_on_temp_id",
    "updated_at",
    "deleted",
  ],
  settings: [
    "id",
    "server_id",
    "client_mutation_id",
    "autoOpenKeyboard",
    "smsParserActive",
    "sync_status",
    "depends_on_temp_id",
    "updated_at",
    "deleted",
  ],
  outbox: [
    "client_mutation_id",
    "entity_type",
    "operation",
    "entity_local_id",
    "payload",
    "depends_on_temp_id",
    "status",
    "retry_count",
    "created_at",
    "last_attempt_at",
  ],
};

function assertValidTable(tableName: string) {
  if (!ALLOWED_TABLES.has(tableName)) {
    throw new Error(`Invalid local DB table: ${tableName}`);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class DexieLuminaDB extends Dexie {
  transactions!: Table<any>;
  categories!: Table<any>;
  payment_modes!: Table<any>;
  settings!: Table<any>;
  outbox!: Table<any>;
  sync_meta!: Table<any>;

  constructor() {
    super("LuminaDB");
    this.version(1).stores({
      transactions: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
      categories: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
      payment_modes: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
      settings: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
      outbox: "client_mutation_id, entity_type, status, depends_on_temp_id, created_at",
      sync_meta: "entity_type",
    });
  }
}

const cryptoKeyCache = new Map<string, CryptoKey>();

const getCryptoKey = async (salt: string): Promise<CryptoKey> => {
  const existing = cryptoKeyCache.get(salt);
  if (existing) return existing;

  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(`${salt}:lumina_local_key_v1`),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  const derived = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode(`lumina_salt_${salt}`),
      iterations: 10000,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  cryptoKeyCache.set(salt, derived);
  return derived;
};

const ENC_PREFIX = "enc:v1:";

export const encryptString = async (text: string, secretSalt: string): Promise<string> => {
  if (!text || text.startsWith(ENC_PREFIX)) return text;
  try {
    const key = await getCryptoKey(secretSalt);
    const enc = new TextEncoder();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text));
    const combined = new Uint8Array(iv.length + encrypted.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encrypted), iv.length);
    return ENC_PREFIX + bytesToBase64(combined);
  } catch (e) {
    console.error("Local encryption failed:", e);
    return text;
  }
};

export const decryptString = async (cipherText: string, secretSalt: string): Promise<string> => {
  if (!cipherText || !cipherText.startsWith(ENC_PREFIX)) return cipherText;
  try {
    const key = await getCryptoKey(secretSalt);
    const dec = new TextDecoder();
    const combined = base64ToBytes(cipherText.slice(ENC_PREFIX.length));
    const iv = combined.slice(0, 12);
    const data = combined.slice(12);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return dec.decode(decrypted);
  } catch (e) {
    console.warn("Local decryption failed (key mismatch or corrupt record):", e);
    return "";
  }
};

function normalizeRowForSqlite(tableName: string, item: Record<string, any>) {
  const allowed = SQLITE_COLUMNS[tableName];
  if (!allowed) return { keys: Object.keys(item), values: Object.values(item) };

  const keys: string[] = [];
  const values: any[] = [];

  for (const col of allowed) {
    if (!(col in item)) {
      if (col === "client_mutation_id" && tableName !== "outbox") {
        keys.push(col);
        values.push(item.client_mutation_id || item.id || "");
      } else if (col === "updated_at" && tableName !== "outbox") {
        keys.push(col);
        values.push(toEpochMs(item.updated_at || item.updatedAt));
      } else if (col === "deleted" && tableName !== "outbox") {
        keys.push(col);
        values.push(item.deleted ? 1 : 0);
      }
      continue;
    }

    let val = item[col];
    if (col === "updated_at") {
      val = toEpochMs(val);
    } else if (col === "deleted" || col === "isGlobal" || col === "autoOpenKeyboard" || col === "smsParserActive") {
      val = val ? 1 : 0;
    } else if (col === "category" && typeof val === "object" && val !== null) {
      val = val._id || val.id || "";
    } else if (col === "subcategory" && typeof val === "object" && val !== null) {
      val = val._id || val.id || null;
    } else if (val !== null && typeof val === "object") {
      val = JSON.stringify(val);
    } else if (val === undefined) {
      val = null;
    }

    keys.push(col);
    values.push(val);
  }

  return { keys, values };
}

function hydrateSqliteRow(item: any) {
  const copy = { ...item };
  for (const field of ["subcategories", "subPaymentModes", "location"]) {
    if (copy[field] && typeof copy[field] === "string") {
      try {
        copy[field] = JSON.parse(copy[field]);
      } catch {
        copy[field] = field === "location" ? null : [];
      }
    }
  }
  if ("isGlobal" in copy) copy.isGlobal = Boolean(copy.isGlobal);
  if ("autoOpenKeyboard" in copy) copy.autoOpenKeyboard = Boolean(copy.autoOpenKeyboard);
  if ("smsParserActive" in copy) copy.smsParserActive = Boolean(copy.smsParserActive);
  if ("deleted" in copy) copy.deleted = Boolean(copy.deleted);
  if ("updated_at" in copy) copy.updated_at = toEpochMs(copy.updated_at);
  return copy;
}

class LuminaDBClient {
  private dexieDB: DexieLuminaDB | null = null;
  private sqliteDB: any = null;
  private initPromise: Promise<void> | null = null;
  private changeListeners = new Set<() => void>();
  private secretKey: string = "lumina_session_default_salt";
  private decryptionCache = new Map<string, { stamp: string; description: any; location: any }>();

  updateSecretSalt(userIdOrEmail: string) {
    if (userIdOrEmail && this.secretKey !== userIdOrEmail) {
      this.secretKey = userIdOrEmail;
      this.decryptionCache.clear();
    }
  }

  subscribe(callback: () => void) {
    this.changeListeners.add(callback);
    return () => {
      this.changeListeners.delete(callback);
    };
  }

  notifyChange() {
    this.changeListeners.forEach((cb) => {
      try {
        cb();
      } catch {}
    });
  }

  async init(): Promise<void> {
    if (typeof window === "undefined") return;
    if (this.dexieDB || this.sqliteDB) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const isNative = Capacitor.isNativePlatform();
      if (!isNative) {
        this.dexieDB = new DexieLuminaDB();
        return;
      }

      try {
        const { SQLiteConnection } = await import("@capacitor-community/sqlite");
        const sqlitePlugin = registerPlugin<any>("CapacitorSQLite");
        const sqlite = new SQLiteConnection(sqlitePlugin);

        let dbPassphrase = "";
        try {
          const LuminaBridge = registerPlugin<any>("LuminaBridge");
          const secureKeyRes = await LuminaBridge.getDatabasePasscode();
          if (secureKeyRes?.passcode) {
            dbPassphrase = secureKeyRes.passcode;
          }
        } catch {
          console.warn("LuminaBridge passcode unavailable; falling back to web IndexedDB");
          this.dexieDB = new DexieLuminaDB();
          return;
        }

        if (!dbPassphrase) {
          this.dexieDB = new DexieLuminaDB();
          return;
        }

        try {
          const isSecretStored = await sqlite.isSecretStored();
          if (!isSecretStored) {
            await sqlite.setEncryptionSecret(dbPassphrase);
          }
        } catch (secErr) {
          console.warn("SQLite encryption secret warning:", secErr);
        }

        const db = await sqlite.createConnection("LuminaDB.db", true, "secret", SQLITE_DB_VERSION, false);
        await db.open();
        this.sqliteDB = db;
        await this.createSqliteSchema();
      } catch (err) {
        console.error("SQLite initialization failed, falling back to Dexie:", err);
        this.dexieDB = new DexieLuminaDB();
      }
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async ensureSqliteColumn(tableName: string, columnName: string, definition: string) {
    try {
      const info = await this.sqliteDB.query(`PRAGMA table_info(${tableName})`);
      const cols = (info.values || []).map((r: any) => r.name);
      if (!cols.includes(columnName)) {
        await this.sqliteDB.execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`);
      }
    } catch (err) {
      console.warn(`SQLite migration check failed for ${tableName}.${columnName}:`, err);
    }
  }

  private async createSqliteSchema() {
    const tableQueries = [
      `CREATE TABLE IF NOT EXISTS transactions (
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
      );`,
      `CREATE TABLE IF NOT EXISTS categories (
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
      );`,
      `CREATE TABLE IF NOT EXISTS payment_modes (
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
      );`,
      `CREATE TABLE IF NOT EXISTS settings (
        id TEXT PRIMARY KEY,
        server_id TEXT,
        client_mutation_id TEXT,
        autoOpenKeyboard INTEGER DEFAULT 1,
        smsParserActive INTEGER DEFAULT 1,
        sync_status TEXT DEFAULT 'pending',
        depends_on_temp_id TEXT,
        updated_at INTEGER NOT NULL,
        deleted INTEGER DEFAULT 0
      );`,
      `CREATE TABLE IF NOT EXISTS outbox (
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
      );`,
      `CREATE TABLE IF NOT EXISTS sync_meta (
        entity_type TEXT PRIMARY KEY,
        last_fetched_at INTEGER NOT NULL
      );`,
    ];

    for (const sql of tableQueries) {
      await this.sqliteDB.execute(sql);
    }

    // Ensure v2 columns exist on older installations
    await this.ensureSqliteColumn("categories", "type", "TEXT");
    await this.ensureSqliteColumn("categories", "isGlobal", "INTEGER DEFAULT 0");
    await this.ensureSqliteColumn("payment_modes", "isGlobal", "INTEGER DEFAULT 0");
  }

  /**
   * Guarantees strict user isolation on shared devices. If a different user logs in,
   * all previous user's local records, outbox entries, and sync cursors are wiped immediately.
   */
  async ensureUserScope(userId: string): Promise<void> {
    if (typeof window === "undefined" || !userId) return;
    const prevUserId = localStorage.getItem(USER_SCOPE_KEY);
    if (prevUserId && prevUserId !== userId) {
      await this.clearAll();
    }
    localStorage.setItem(USER_SCOPE_KEY, userId);
    this.updateSecretSalt(userId);
  }

  async clearAll(): Promise<void> {
    await this.init();
    this.decryptionCache.clear();
    cryptoKeyCache.clear();
    clearLegacyOfflineCaches();

    if (typeof window !== "undefined") {
      localStorage.removeItem(USER_SCOPE_KEY);
    }

    const tables = ["transactions", "categories", "payment_modes", "settings", "outbox", "sync_meta"];
    if (this.sqliteDB) {
      for (const table of tables) {
        try {
          await this.sqliteDB.run(`DELETE FROM ${table}`);
        } catch {}
      }
    } else if (this.dexieDB) {
      for (const table of tables) {
        try {
          await (this.dexieDB as any)[table].clear();
        } catch {}
      }
    }
    this.notifyChange();
  }

  /**
   * Clears all local transaction records, decryption cache, and queued transaction outbox mutations
   * while preserving categories, payment modes, and settings.
   */
  async clearTransactions(): Promise<void> {
    await this.init();
    this.decryptionCache.clear();

    if (this.sqliteDB) {
      await this.sqliteDB.run(`DELETE FROM transactions`);
      await this.sqliteDB.run(`DELETE FROM outbox WHERE entity_type = 'transaction'`);
      await this.sqliteDB.run(`DELETE FROM sync_meta WHERE entity_type = 'transaction'`);
    } else if (this.dexieDB) {
      await this.dexieDB.transactions.clear();
      await this.dexieDB.outbox.where("entity_type").equals("transaction").delete();
      await this.dexieDB.sync_meta.delete("transaction");
    }
    this.notifyChange();
  }

  private async decryptDexieTransaction(item: any): Promise<any> {
    const id = item.id || item._id;
    const stamp = `${this.secretKey}:${toEpochMs(item.updated_at)}`;
    const cached = this.decryptionCache.get(id);
    if (cached && cached.stamp === stamp) {
      return {
        ...item,
        description: cached.description,
        location: cached.location,
        updated_at: toEpochMs(item.updated_at),
        deleted: Boolean(item.deleted),
      };
    }

    const dec = {
      ...item,
      updated_at: toEpochMs(item.updated_at),
      deleted: Boolean(item.deleted),
    };
    if (typeof dec.description === "string" && dec.description.startsWith(ENC_PREFIX)) {
      dec.description = await decryptString(dec.description, this.secretKey);
    }
    if (typeof dec.location === "string" && dec.location.startsWith(ENC_PREFIX)) {
      const locStr = await decryptString(dec.location, this.secretKey);
      try {
        dec.location = locStr ? JSON.parse(locStr) : null;
      } catch {
        dec.location = null;
      }
    }

    this.decryptionCache.set(id, {
      stamp,
      description: dec.description,
      location: dec.location,
    });
    return dec;
  }

  async getTableItems(tableName: string): Promise<any[]> {
    assertValidTable(tableName);
    await this.init();

    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(`SELECT * FROM ${tableName} WHERE deleted = 0`);
      return (res.values || []).map(hydrateSqliteRow);
    }

    const items = await (this.dexieDB as any)[tableName].toArray();
    const active = items.filter((i: any) => !i.deleted);
    if (tableName === "transactions") {
      return Promise.all(active.map((item: any) => this.decryptDexieTransaction(item)));
    }
    return active.map((i: any) => ({ ...i, updated_at: toEpochMs(i.updated_at) }));
  }

  async getItemById(tableName: string, id: string): Promise<any | null> {
    assertValidTable(tableName);
    await this.init();

    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      if (res.values && res.values.length > 0) {
        return hydrateSqliteRow(res.values[0]);
      }
      return null;
    }

    const item = await (this.dexieDB as any)[tableName].get(id);
    if (!item) return null;
    if (tableName === "transactions") {
      return this.decryptDexieTransaction(item);
    }
    return { ...item, updated_at: toEpochMs(item.updated_at) };
  }

  async putItem(tableName: string, item: any): Promise<void> {
    assertValidTable(tableName);
    await this.init();

    const normalized = {
      ...item,
      id: item.id || item._id,
      server_id: item.server_id !== undefined ? item.server_id : item._id || null,
      updated_at: toEpochMs(item.updated_at || item.updatedAt),
    };

    if (this.sqliteDB) {
      const { keys, values } = normalizeRowForSqlite(tableName, normalized);
      const placeholders = keys.map(() => "?").join(",");
      await this.sqliteDB.run(
        `INSERT OR REPLACE INTO ${tableName} (${keys.join(",")}) VALUES (${placeholders})`,
        values
      );
    } else {
      const encItem = { ...normalized };
      if (tableName === "transactions") {
        this.decryptionCache.delete(normalized.id);
        if (typeof encItem.description === "string" && encItem.description) {
          encItem.description = await encryptString(encItem.description, this.secretKey);
        }
        if (encItem.location && typeof encItem.location === "object") {
          encItem.location = await encryptString(JSON.stringify(encItem.location), this.secretKey);
        }
      }
      await (this.dexieDB as any)[tableName].put(encItem);
    }

    this.notifyChange();
  }

  async deleteItem(tableName: string, id: string): Promise<void> {
    const existing = await this.getItemById(tableName, id);
    if (existing) {
      await this.putItem(tableName, {
        ...existing,
        deleted: 1,
        sync_status: "pending",
        updated_at: Date.now(),
      });
    }
  }

  async purgeItemPermanently(tableName: string, id: string): Promise<void> {
    assertValidTable(tableName);
    await this.init();
    if (tableName === "transactions") {
      this.decryptionCache.delete(id);
    }
    if (this.sqliteDB) {
      await this.sqliteDB.run(`DELETE FROM ${tableName} WHERE id = ?`, [id]);
    } else {
      await (this.dexieDB as any)[tableName].delete(id);
    }
    this.notifyChange();
  }

  // --- Outbox CRUD ---
  async getOutboxItems(): Promise<any[]> {
    await this.init();
    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(`SELECT * FROM outbox ORDER BY created_at ASC`);
      return (res.values || []).map((item: any) => {
        if (item.payload && typeof item.payload === "string") {
          try {
            item.payload = JSON.parse(item.payload);
          } catch {}
        }
        return item;
      });
    }
    return this.dexieDB!.outbox.orderBy("created_at").toArray();
  }

  async putOutboxItem(outboxItem: any): Promise<void> {
    await this.init();
    if (this.sqliteDB) {
      const { keys, values } = normalizeRowForSqlite("outbox", outboxItem);
      const placeholders = keys.map(() => "?").join(",");
      await this.sqliteDB.run(
        `INSERT OR REPLACE INTO outbox (${keys.join(",")}) VALUES (${placeholders})`,
        values
      );
    } else {
      await this.dexieDB!.outbox.put(outboxItem);
    }
    this.notifyChange();
  }

  async deleteOutboxItem(clientMutationId: string): Promise<void> {
    await this.init();
    if (this.sqliteDB) {
      await this.sqliteDB.run(`DELETE FROM outbox WHERE client_mutation_id = ?`, [clientMutationId]);
    } else {
      await this.dexieDB!.outbox.delete(clientMutationId);
    }
    this.notifyChange();
  }

  // --- Sync Meta CRUD ---
  async getLastFetchedAt(entityType: string): Promise<number> {
    await this.init();
    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(`SELECT last_fetched_at FROM sync_meta WHERE entity_type = ?`, [
        entityType,
      ]);
      if (res.values && res.values.length > 0) {
        return Number(res.values[0].last_fetched_at) || 0;
      }
      return 0;
    }
    const meta = await this.dexieDB!.sync_meta.get(entityType);
    return meta ? Number(meta.last_fetched_at) || 0 : 0;
  }

  async setLastFetchedAt(entityType: string, timestamp: number): Promise<void> {
    await this.init();
    const safeTs = Number.isFinite(timestamp) ? timestamp : 0;
    if (this.sqliteDB) {
      await this.sqliteDB.run(
        `INSERT OR REPLACE INTO sync_meta (entity_type, last_fetched_at) VALUES (?, ?)`,
        [entityType, safeTs]
      );
    } else {
      await this.dexieDB!.sync_meta.put({ entity_type: entityType, last_fetched_at: safeTs });
    }
  }
}

export const luminaDB = new LuminaDBClient();

import Dexie, { type Table } from "dexie";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { formatDateIST, getDateKeyIST, getTodayIST, matchesTimeFilterIST } from "./dateUtils";
import { getEntityId, toEpochMs } from "./entityUtils";
import { clearLegacyOfflineCaches } from "./offline";

const SQLITE_DB_VERSION = 3;
const USER_SCOPE_KEY = "lumina_db_user_id";

export type TimeFilter = "all" | "week" | "month" | "quarter" | "year" | "custom" | "exact_date";

export interface MonthlyRollup {
  monthKey: string; // "YYYY-MM" in IST
  income: number;
  expense: number;
  count: number;
  byCategory: Record<string, { value: number; subcategories: Record<string, number> }>;
  byLocation: Record<string, number>;
  byDay: Record<string, { income: number; expense: number }>;
  updated_at: number;
}

export interface TransactionQueryOptions {
  type?: "all" | "income" | "expense";
  timeFilter?: TimeFilter;
  selectedDate?: Date;
  customStart?: string;
  customEnd?: string;
  search?: string;
  categoryId?: string;
  paymentMode?: string;
  syncStatus?: "all" | "pending" | "failed" | "synced";
  sortBy?: "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
  limit?: number;
  offset?: number;
}

export interface MonthComparison {
  currentMonthKey: string;
  prevMonthKey: string;
  currentIncome: number;
  prevIncome: number;
  currentExpense: number;
  prevExpense: number;
  incomeDeltaPct: number | null;
  expenseDeltaPct: number | null;
  categoryChanges: Array<{
    name: string;
    color: string;
    current: number;
    previous: number;
    deltaPct: number | null;
  }>;
}

export interface TransactionQueryResult {
  items: any[];
  totalCount: number;
  totalBalance: number;
  hasMore: boolean;
}

export interface SummaryTotals {
  balance: number;
  income: number;
  expense: number;
  count: number;
}

export interface AnalyticsSummary {
  totalIncome: number;
  totalExpense: number;
  netSavings: number;
  savingsRate: string | number;
  pieData: Array<{ name: string; value: number; color: string; subcategories: Record<string, number> }>;
  timelineData: Array<{ name: string; income: number; expense: number; dateMs: number }>;
  topLocations: Array<{ name: string; amount: number }>;
}

const ALLOWED_TABLES = new Set([
  "transactions",
  "categories",
  "payment_modes",
  "settings",
  "outbox",
  "sync_meta",
  "rollups",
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

function safeMonthKey(dateInput?: string | Date): string | null {
  if (!dateInput) return null;
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return null;
  return getDateKeyIST(d).slice(0, 7);
}

function createEmptyRollup(monthKey: string): MonthlyRollup {
  return {
    monthKey,
    income: 0,
    expense: 0,
    count: 0,
    byCategory: {},
    byLocation: {},
    byDay: {},
    updated_at: Date.now(),
  };
}

function addDaysToKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function getPaddedRangeISO(
  timeFilter: TimeFilter,
  options: { selectedDate?: Date; customStart?: string; customEnd?: string } = {}
): { startIso?: string; endIso?: string } {
  if (timeFilter === "all") return {};

  const nowKey = getTodayIST();
  const [nowY, nowM] = nowKey.split("-").map(Number);

  const startOfPaddedDay = (dayKey: string) =>
    new Date(`${addDaysToKey(dayKey, -1)}T00:00:00.000Z`).toISOString();
  const endOfPaddedDay = (dayKey: string) =>
    new Date(`${addDaysToKey(dayKey, 1)}T23:59:59.999Z`).toISOString();

  if (timeFilter === "exact_date" && options.selectedDate) {
    const key = getDateKeyIST(options.selectedDate);
    return { startIso: startOfPaddedDay(key), endIso: endOfPaddedDay(key) };
  }

  if (timeFilter === "week") {
    return { startIso: startOfPaddedDay(addDaysToKey(nowKey, -7)) };
  }

  if (timeFilter === "month") {
    const startKey = `${String(nowY).padStart(4, "0")}-${String(nowM).padStart(2, "0")}-01`;
    const lastDay = new Date(Date.UTC(nowY, nowM, 0)).getUTCDate();
    const endKey = `${String(nowY).padStart(4, "0")}-${String(nowM).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return { startIso: startOfPaddedDay(startKey), endIso: endOfPaddedDay(endKey) };
  }

  if (timeFilter === "quarter") {
    const [y, m, d] = nowKey.split("-").map(Number);
    const qKey = new Date(Date.UTC(y, m - 4, d)).toISOString().slice(0, 10);
    return { startIso: startOfPaddedDay(qKey) };
  }

  if (timeFilter === "year") {
    return {
      startIso: startOfPaddedDay(`${String(nowY).padStart(4, "0")}-01-01`),
      endIso: endOfPaddedDay(`${String(nowY).padStart(4, "0")}-12-31`),
    };
  }

  if (timeFilter === "custom") {
    return {
      startIso: options.customStart ? startOfPaddedDay(options.customStart) : undefined,
      endIso: options.customEnd ? endOfPaddedDay(options.customEnd) : undefined,
    };
  }

  return {};
}

function getCategoryRefId(catRef: any): string {
  if (typeof catRef === "string") return catRef;
  if (typeof catRef === "object" && catRef !== null) {
    return getEntityId(catRef) || "";
  }
  return "";
}

function getSubcategoryRefId(subRef: any): string {
  if (typeof subRef === "string") return subRef;
  if (typeof subRef === "object" && subRef !== null) {
    return getEntityId(subRef) || "";
  }
  return "";
}

export class DexieLuminaDB extends Dexie {
  transactions!: Table<any>;
  categories!: Table<any>;
  payment_modes!: Table<any>;
  settings!: Table<any>;
  outbox!: Table<any>;
  sync_meta!: Table<any>;
  rollups!: Table<MonthlyRollup>;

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

    this.version(2)
      .stores({
        transactions:
          "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted, date, type, category, [deleted+date]",
        categories: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
        payment_modes: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
        settings: "id, server_id, client_mutation_id, sync_status, depends_on_temp_id, updated_at, deleted",
        outbox: "client_mutation_id, entity_type, status, depends_on_temp_id, created_at",
        sync_meta: "entity_type",
        rollups: "monthKey",
      })
      .upgrade(async (tx) => {
        // Normalize `deleted` to integer 0/1 so compound `[deleted+date]` index matches every row
        await tx
          .table("transactions")
          .toCollection()
          .modify((row: any) => {
            row.deleted = row.deleted ? 1 : 0;
          });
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
  private rollupsInitialized = false;
  private rollupBuildPromise: Promise<void> | null = null;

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
      `CREATE TABLE IF NOT EXISTS monthly_rollups (
        monthKey TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_tx_deleted_date ON transactions(deleted, date);`,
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
    this.rollupsInitialized = false;
    clearLegacyOfflineCaches();

    if (typeof window !== "undefined") {
      localStorage.removeItem(USER_SCOPE_KEY);
    }

    const tables = ["transactions", "categories", "payment_modes", "settings", "outbox", "sync_meta"];
    if (this.sqliteDB) {
      for (const table of [...tables, "monthly_rollups"]) {
        try {
          await this.sqliteDB.run(`DELETE FROM ${table}`);
        } catch {}
      }
    } else if (this.dexieDB) {
      for (const table of [...tables, "rollups"]) {
        try {
          await (this.dexieDB as any)[table].clear();
        } catch {}
      }
    }
    this.notifyChange();
  }

  /**
   * Clears all local transaction records, monthly rollups, decryption cache, and queued
   * transaction outbox mutations while preserving categories, payment modes, and settings.
   */
  async clearTransactions(): Promise<void> {
    await this.init();
    this.decryptionCache.clear();
    this.rollupsInitialized = false;

    if (this.sqliteDB) {
      await this.sqliteDB.run(`DELETE FROM transactions`);
      await this.sqliteDB.run(`DELETE FROM monthly_rollups`);
      await this.sqliteDB.run(`DELETE FROM outbox WHERE entity_type = 'transaction'`);
      await this.sqliteDB.run(`DELETE FROM sync_meta WHERE entity_type = 'transaction'`);
    } else if (this.dexieDB) {
      await this.dexieDB.transactions.clear();
      await this.dexieDB.rollups.clear();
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

  private async hydrateTransaction(item: any): Promise<any> {
    if (this.sqliteDB) return hydrateSqliteRow(item);
    return this.decryptDexieTransaction(item);
  }

  // --- Rollup Persistence Helpers ---
  private async getAllRawRollups(): Promise<MonthlyRollup[]> {
    await this.init();
    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(`SELECT data FROM monthly_rollups ORDER BY monthKey ASC`);
      return (res.values || [])
        .map((r: any) => {
          try {
            return JSON.parse(r.data) as MonthlyRollup;
          } catch {
            return null;
          }
        })
        .filter(Boolean) as MonthlyRollup[];
    }
    return this.dexieDB!.rollups.orderBy("monthKey").toArray();
  }

  private async putRollup(rollup: MonthlyRollup): Promise<void> {
    await this.init();
    if (this.sqliteDB) {
      if (rollup.count === 0) {
        await this.sqliteDB.run(`DELETE FROM monthly_rollups WHERE monthKey = ?`, [rollup.monthKey]);
        return;
      }
      await this.sqliteDB.run(
        `INSERT OR REPLACE INTO monthly_rollups (monthKey, data, updated_at) VALUES (?, ?, ?)`,
        [rollup.monthKey, JSON.stringify(rollup), rollup.updated_at]
      );
      return;
    }
    if (rollup.count === 0) {
      await this.dexieDB!.rollups.delete(rollup.monthKey);
      return;
    }
    await this.dexieDB!.rollups.put(rollup);
  }

  private async getActiveTransactionCount(): Promise<number> {
    await this.init();
    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(`SELECT COUNT(*) AS cnt FROM transactions WHERE deleted = 0`);
      return Number(res.values?.[0]?.cnt || 0);
    }
    return this.dexieDB!.transactions.where("deleted").equals(0).count();
  }

  private accumulateIntoRollup(rollup: MonthlyRollup, tx: any) {
    const amt = Number(tx.amount) || 0;
    const dayKey = getDateKeyIST(tx.date);
    if (!rollup.byDay[dayKey]) {
      rollup.byDay[dayKey] = { income: 0, expense: 0 };
    }
    rollup.count += 1;

    if (tx.type === "income") {
      rollup.income += amt;
      rollup.byDay[dayKey].income += amt;
      return;
    }

    rollup.expense += amt;
    rollup.byDay[dayKey].expense += amt;

    const catId = getCategoryRefId(tx.category) || "__uncategorized__";
    if (!rollup.byCategory[catId]) {
      rollup.byCategory[catId] = { value: 0, subcategories: {} };
    }
    rollup.byCategory[catId].value += amt;

    const subId = getSubcategoryRefId(tx.subcategory) || "__uncategorized__";
    rollup.byCategory[catId].subcategories[subId] =
      (rollup.byCategory[catId].subcategories[subId] || 0) + amt;

    if (tx.location && typeof tx.location.address === "string" && tx.location.address.trim()) {
      const loc = tx.location.address.split(",")[0].trim();
      if (loc) {
        rollup.byLocation[loc] = (rollup.byLocation[loc] || 0) + amt;
      }
    }
  }

  private async getTransactionsInDateRange(
    startIso?: string,
    endIso?: string,
    options: { decrypt?: boolean; descending?: boolean } = {}
  ): Promise<any[]> {
    await this.init();
    const { decrypt = true, descending = true } = options;

    if (this.sqliteDB) {
      const conditions = ["deleted = 0"];
      const params: any[] = [];
      if (startIso) {
        conditions.push("date >= ?");
        params.push(startIso);
      }
      if (endIso) {
        conditions.push("date <= ?");
        params.push(endIso);
      }
      const dir = descending ? "DESC" : "ASC";
      const res = await this.sqliteDB.query(
        `SELECT * FROM transactions WHERE ${conditions.join(" AND ")} ORDER BY date ${dir}`,
        params
      );
      return (res.values || []).map(hydrateSqliteRow);
    }

    const lower = startIso || Dexie.minKey;
    const upper = endIso || Dexie.maxKey;
    let collection = this.dexieDB!.transactions
      .where("[deleted+date]")
      .between([0, lower], [0, upper], true, true);
    if (descending) collection = collection.reverse();

    const rows = await collection.toArray();
    if (!decrypt) {
      return rows.map((r: any) => ({ ...r, updated_at: toEpochMs(r.updated_at), deleted: Boolean(r.deleted) }));
    }
    return Promise.all(rows.map((r: any) => this.decryptDexieTransaction(r)));
  }

  async recomputeMonthRollup(monthKey: string): Promise<void> {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    if (!this.rollupsInitialized) return;

    const [y, m] = monthKey.split("-").map(Number);
    const startKey = `${monthKey}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const endKey = `${monthKey}-${String(lastDay).padStart(2, "0")}`;

    const startIso = new Date(`${addDaysToKey(startKey, -1)}T00:00:00.000Z`).toISOString();
    const endIso = new Date(`${addDaysToKey(endKey, 1)}T23:59:59.999Z`).toISOString();
    const candidates = await this.getTransactionsInDateRange(startIso, endIso, { decrypt: true, descending: false });

    const rollup = createEmptyRollup(monthKey);
    for (const tx of candidates) {
      if (tx.deleted) continue;
      if (safeMonthKey(tx.date) !== monthKey) continue;
      this.accumulateIntoRollup(rollup, tx);
    }
    await this.putRollup(rollup);
  }

  async rebuildAllRollups(): Promise<void> {
    await this.init();
    const activeTxs = await this.getTransactionsInDateRange(undefined, undefined, {
      decrypt: true,
      descending: false,
    });

    const map = new Map<string, MonthlyRollup>();
    for (const tx of activeTxs) {
      if (tx.deleted) continue;
      const monthKey = safeMonthKey(tx.date);
      if (!monthKey) continue;
      let rollup = map.get(monthKey);
      if (!rollup) {
        rollup = createEmptyRollup(monthKey);
        map.set(monthKey, rollup);
      }
      this.accumulateIntoRollup(rollup, tx);
    }

    if (this.sqliteDB) {
      await this.sqliteDB.run(`DELETE FROM monthly_rollups`);
      for (const rollup of map.values()) {
        await this.sqliteDB.run(
          `INSERT OR REPLACE INTO monthly_rollups (monthKey, data, updated_at) VALUES (?, ?, ?)`,
          [rollup.monthKey, JSON.stringify(rollup), rollup.updated_at]
        );
      }
    } else if (this.dexieDB) {
      await this.dexieDB.rollups.clear();
      if (map.size > 0) {
        await this.dexieDB.rollups.bulkPut(Array.from(map.values()));
      }
    }

    this.rollupsInitialized = true;
  }

  /**
   * Lazily builds monthly rollups once and verifies the rollup row count matches the
   * indexed `COUNT(*)` of active transactions (automatically catching out-of-band native SMS writes).
   */
  async ensureRollupsBuilt(): Promise<MonthlyRollup[]> {
    await this.init();
    if (this.rollupBuildPromise) {
      await this.rollupBuildPromise;
      return this.getAllRawRollups();
    }

    const [rollups, activeCount] = await Promise.all([
      this.getAllRawRollups(),
      this.getActiveTransactionCount(),
    ]);
    const rollupCount = rollups.reduce((acc, r) => acc + (r.count || 0), 0);

    if (rollupCount !== activeCount) {
      this.rollupBuildPromise = this.rebuildAllRollups().finally(() => {
        this.rollupBuildPromise = null;
      });
      await this.rollupBuildPromise;
      return this.getAllRawRollups();
    }

    this.rollupsInitialized = true;
    return rollups;
  }

  // --- Indexed Read APIs (avoids loading all transactions into memory) ---
  async getTransactionByIdOrServerId(id: string): Promise<any | null> {
    if (!id) return null;
    await this.init();

    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(
        `SELECT * FROM transactions WHERE (id = ? OR server_id = ?) AND deleted = 0 LIMIT 1`,
        [id, id]
      );
      if (res.values && res.values.length > 0) {
        return hydrateSqliteRow(res.values[0]);
      }
      return null;
    }

    const direct = await this.dexieDB!.transactions.get(id);
    if (direct && !direct.deleted) {
      return this.decryptDexieTransaction(direct);
    }

    const byServer = await this.dexieDB!.transactions.where("server_id").equals(id).first();
    if (byServer && !byServer.deleted) {
      return this.decryptDexieTransaction(byServer);
    }
    return null;
  }

  async getRecentTransactions(limit = 6): Promise<any[]> {
    await this.init();

    if (this.sqliteDB) {
      const res = await this.sqliteDB.query(
        `SELECT * FROM transactions WHERE deleted = 0 ORDER BY date DESC LIMIT ?`,
        [limit]
      );
      return (res.values || []).map(hydrateSqliteRow);
    }

    const rows = await this.dexieDB!.transactions
      .where("[deleted+date]")
      .between([0, Dexie.minKey], [0, Dexie.maxKey], true, true)
      .reverse()
      .limit(limit)
      .toArray();

    return Promise.all(rows.map((r: any) => this.decryptDexieTransaction(r)));
  }

  async queryTransactions(options: TransactionQueryOptions = {}): Promise<TransactionQueryResult> {
    await this.init();
    const {
      type = "all",
      timeFilter = "all",
      selectedDate,
      customStart,
      customEnd,
      search = "",
      categoryId = "",
      paymentMode = "",
      syncStatus = "all",
      sortBy = "date_desc",
      limit = 15,
      offset = 0,
    } = options;

    const hasSearch = search.trim().length > 0;
    const { startIso, endIso } = getPaddedRangeISO(timeFilter, {
      selectedDate,
      customStart,
      customEnd,
    });

    // Only decrypt every candidate row when searching encrypted description/location text
    const candidates = await this.getTransactionsInDateRange(startIso, endIso, {
      decrypt: hasSearch,
      descending: sortBy !== "date_asc",
    });

    const searchLower = search.trim().toLowerCase();
    const matched: any[] = [];
    let totalBalance = 0;

    for (const tx of candidates) {
      if (tx.deleted) continue;
      if (type !== "all" && tx.type !== type) continue;
      if (categoryId && getCategoryRefId(tx.category) !== categoryId) continue;
      if (paymentMode && (tx.paymentMode || "UPI") !== paymentMode) continue;
      if (syncStatus === "pending" && tx.sync_status !== "pending" && tx.sync_status !== "syncing") continue;
      if (syncStatus === "failed" && tx.sync_status !== "failed") continue;
      if (syncStatus === "synced" && tx.sync_status && tx.sync_status !== "synced") continue;
      if (!matchesTimeFilterIST(tx.date, timeFilter, { selectedDate, customStart, customEnd })) continue;

      if (hasSearch) {
        const matchDesc = (tx.description || "").toLowerCase().includes(searchLower);
        const matchMode = (tx.paymentMode || "").toLowerCase().includes(searchLower);
        const matchLoc = tx.location?.address && tx.location.address.toLowerCase().includes(searchLower);
        if (!matchDesc && !matchMode && !matchLoc) continue;
      }

      totalBalance += tx.type === "income" ? tx.amount : -tx.amount;
      matched.push(tx);
    }

    if (sortBy === "amount_desc") {
      matched.sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
    } else if (sortBy === "amount_asc") {
      matched.sort((a, b) => (Number(a.amount) || 0) - (Number(b.amount) || 0));
    } else if (sortBy === "date_asc") {
      matched.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }

    const totalCount = matched.length;
    const pageSlice = matched.slice(offset, offset + limit);
    const items = hasSearch || this.sqliteDB
      ? pageSlice
      : await Promise.all(pageSlice.map((r: any) => this.hydrateTransaction(r)));

    return {
      items,
      totalCount,
      totalBalance,
      hasMore: offset + pageSlice.length < totalCount,
    };
  }

  /**
   * Computes Month-over-Month comparison strictly from 2 cached rollup rows
   * (current IST month vs previous IST month) with zero transaction decryption.
   */
  async getMonthComparison(categories: any[]): Promise<MonthComparison> {
    const rollups = await this.ensureRollupsBuilt();
    const nowKey = getTodayIST();
    const [y, m] = nowKey.split("-").map(Number);
    const currentMonthKey = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
    const prevDate = new Date(Date.UTC(y, m - 2, 15));
    const prevMonthKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;

    const cur = rollups.find((r) => r.monthKey === currentMonthKey) || createEmptyRollup(currentMonthKey);
    const prev = rollups.find((r) => r.monthKey === prevMonthKey) || createEmptyRollup(prevMonthKey);

    const calcPct = (c: number, p: number): number | null => {
      if (p <= 0) return c > 0 ? null : 0;
      return Math.round(((c - p) / p) * 100);
    };

    const catById = new Map<string, any>();
    for (const c of categories || []) {
      const id = getEntityId(c);
      if (id) catById.set(id, c);
      if (c.server_id) catById.set(c.server_id, c);
    }

    const allCatIds = new Set([...Object.keys(cur.byCategory || {}), ...Object.keys(prev.byCategory || {})]);
    const categoryChanges = Array.from(allCatIds)
      .map((catId) => {
        const cat = catById.get(catId);
        const current = cur.byCategory?.[catId]?.value || 0;
        const previous = prev.byCategory?.[catId]?.value || 0;
        return {
          name: cat?.name || "Uncategorized",
          color: cat?.color || "#9a9daa",
          current,
          previous,
          deltaPct: calcPct(current, previous),
        };
      })
      .filter((item) => item.current > 0 || item.previous > 0)
      .sort((a, b) => Math.max(b.current, b.previous) - Math.max(a.current, a.previous))
      .slice(0, 4);

    return {
      currentMonthKey,
      prevMonthKey,
      currentIncome: cur.income || 0,
      prevIncome: prev.income || 0,
      currentExpense: cur.expense || 0,
      prevExpense: prev.expense || 0,
      incomeDeltaPct: calcPct(cur.income || 0, prev.income || 0),
      expenseDeltaPct: calcPct(cur.expense || 0, prev.expense || 0),
      categoryChanges,
    };
  }

  async getSummaryTotals(): Promise<SummaryTotals> {
    const rollups = await this.ensureRollupsBuilt();
    let income = 0;
    let expense = 0;
    let count = 0;
    for (const r of rollups) {
      income += r.income || 0;
      expense += r.expense || 0;
      count += r.count || 0;
    }
    return { balance: income - expense, income, expense, count };
  }

  async getAnalyticsSummary(options: {
    timeFilter: TimeFilter;
    selectedDate?: Date;
    customStart?: string;
    customEnd?: string;
    categories: any[];
  }): Promise<AnalyticsSummary> {
    const { timeFilter, selectedDate, customStart, customEnd, categories } = options;

    const catById = new Map<string, any>();
    for (const c of categories || []) {
      const id = getEntityId(c);
      if (id) catById.set(id, c);
      if (c.server_id) catById.set(c.server_id, c);
    }

    const resolveCategory = (catId: string) => {
      if (!catId || catId === "__uncategorized__") {
        return { name: "Uncategorized", color: "#9a9daa", subcategories: [] };
      }
      return catById.get(catId) || { name: "Uncategorized", color: "#9a9daa", subcategories: [] };
    };

    const resolveSubName = (cat: any, subId: string) => {
      if (!subId || subId === "__uncategorized__") return "Uncategorized";
      const found = (cat.subcategories || []).find((s: any) => getEntityId(s) === subId);
      return found ? found.name : "Uncategorized";
    };

    let totalIncome = 0;
    let totalExpense = 0;
    const categoryExpenses: Record<string, { value: number; color: string; subcategories: Record<string, number> }> = {};
    const dayTotals: Record<string, { income: number; expense: number }> = {};
    const locationsMap: Record<string, number> = {};

    const addCatExpense = (catId: string, subId: string, amount: number) => {
      const cat = resolveCategory(catId);
      const catName = cat.name || "Other";
      const catColor = cat.color || "#ff716c";
      if (!categoryExpenses[catName]) {
        categoryExpenses[catName] = { value: 0, color: catColor, subcategories: {} };
      }
      categoryExpenses[catName].value += amount;
      const subName = resolveSubName(cat, subId);
      categoryExpenses[catName].subcategories[subName] =
        (categoryExpenses[catName].subcategories[subName] || 0) + amount;
    };

    if (timeFilter === "all" || timeFilter === "month" || timeFilter === "year") {
      const rollups = await this.ensureRollupsBuilt();
      const nowKey = getTodayIST();
      const targetPrefix =
        timeFilter === "month" ? nowKey.slice(0, 7) : timeFilter === "year" ? nowKey.slice(0, 4) : "";

      for (const rollup of rollups) {
        if (targetPrefix && !rollup.monthKey.startsWith(targetPrefix)) continue;

        totalIncome += rollup.income || 0;
        totalExpense += rollup.expense || 0;

        for (const [dayKey, vals] of Object.entries(rollup.byDay || {})) {
          if (!dayTotals[dayKey]) dayTotals[dayKey] = { income: 0, expense: 0 };
          dayTotals[dayKey].income += vals.income || 0;
          dayTotals[dayKey].expense += vals.expense || 0;
        }

        for (const [catId, catData] of Object.entries(rollup.byCategory || {})) {
          const cat = resolveCategory(catId);
          const catName = cat.name || "Other";
          const catColor = cat.color || "#ff716c";
          if (!categoryExpenses[catName]) {
            categoryExpenses[catName] = { value: 0, color: catColor, subcategories: {} };
          }
          categoryExpenses[catName].value += catData.value || 0;
          for (const [subId, subVal] of Object.entries(catData.subcategories || {})) {
            const subName = resolveSubName(cat, subId);
            categoryExpenses[catName].subcategories[subName] =
              (categoryExpenses[catName].subcategories[subName] || 0) + (subVal || 0);
          }
        }

        for (const [loc, amt] of Object.entries(rollup.byLocation || {})) {
          locationsMap[loc] = (locationsMap[loc] || 0) + (amt || 0);
        }
      }
    } else {
      const { startIso, endIso } = getPaddedRangeISO(timeFilter, {
        selectedDate,
        customStart,
        customEnd,
      });
      const candidates = await this.getTransactionsInDateRange(startIso, endIso, {
        decrypt: true,
        descending: false,
      });

      for (const tx of candidates) {
        if (tx.deleted) continue;
        if (!matchesTimeFilterIST(tx.date, timeFilter, { selectedDate, customStart, customEnd })) continue;

        const amt = Number(tx.amount) || 0;
        const dayKey = getDateKeyIST(tx.date);
        if (!dayTotals[dayKey]) dayTotals[dayKey] = { income: 0, expense: 0 };

        if (tx.type === "income") {
          totalIncome += amt;
          dayTotals[dayKey].income += amt;
        } else {
          totalExpense += amt;
          dayTotals[dayKey].expense += amt;
          addCatExpense(getCategoryRefId(tx.category), getSubcategoryRefId(tx.subcategory), amt);
          if (tx.location && typeof tx.location.address === "string" && tx.location.address.trim()) {
            const loc = tx.location.address.split(",")[0].trim();
            if (loc) locationsMap[loc] = (locationsMap[loc] || 0) + amt;
          }
        }
      }
    }

    const dayKeys = Object.keys(dayTotals).sort();
    const distinctYears = new Set(dayKeys.map((k) => k.slice(0, 4)));
    const showYearInLabel = distinctYears.size > 1;

    const timelineData = dayKeys.map((dayKey) => {
      const dateMs = new Date(`${dayKey}T00:00:00+05:30`).getTime();
      const name = formatDateIST(new Date(dateMs), showYearInLabel
        ? { day: "numeric", month: "short", year: "2-digit" }
        : { day: "numeric", month: "short" });
      return {
        name,
        income: dayTotals[dayKey].income,
        expense: dayTotals[dayKey].expense,
        dateMs,
      };
    });

    const netSavings = totalIncome - totalExpense;
    const savingsRate = totalIncome > 0 ? ((netSavings / totalIncome) * 100).toFixed(1) : 0;

    const pieData = Object.keys(categoryExpenses)
      .map((name) => ({
        name,
        value: categoryExpenses[name].value,
        color: categoryExpenses[name].color,
        subcategories: categoryExpenses[name].subcategories,
      }))
      .sort((a, b) => b.value - a.value);

    const topLocations = Object.keys(locationsMap)
      .map((name) => ({ name, amount: locationsMap[name] }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    return {
      totalIncome,
      totalExpense,
      netSavings,
      savingsRate,
      pieData,
      timelineData,
      topLocations,
    };
  }

  // --- Generic Table CRUD ---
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

    const id = item.id || item._id;
    let prevMonthKey: string | null = null;
    if (tableName === "transactions" && this.rollupsInitialized) {
      const existing = await this.getItemById("transactions", id);
      prevMonthKey = safeMonthKey(existing?.date);
    }

    const normalized = {
      ...item,
      id,
      server_id: item.server_id !== undefined ? item.server_id : item._id || null,
      updated_at: toEpochMs(item.updated_at || item.updatedAt),
      ...(tableName === "transactions" ? { deleted: item.deleted ? 1 : 0 } : {}),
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

    if (tableName === "transactions" && this.rollupsInitialized) {
      const nextMonthKey = safeMonthKey(normalized.date);
      const affected = new Set<string>();
      if (prevMonthKey) affected.add(prevMonthKey);
      if (nextMonthKey) affected.add(nextMonthKey);
      for (const mk of affected) {
        await this.recomputeMonthRollup(mk);
      }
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

    let prevMonthKey: string | null = null;
    if (tableName === "transactions") {
      if (this.rollupsInitialized) {
        const existing = await this.getItemById("transactions", id);
        prevMonthKey = safeMonthKey(existing?.date);
      }
      this.decryptionCache.delete(id);
    }

    if (this.sqliteDB) {
      await this.sqliteDB.run(`DELETE FROM ${tableName} WHERE id = ?`, [id]);
    } else {
      await (this.dexieDB as any)[tableName].delete(id);
    }

    if (tableName === "transactions" && prevMonthKey && this.rollupsInitialized) {
      await this.recomputeMonthRollup(prevMonthKey);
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

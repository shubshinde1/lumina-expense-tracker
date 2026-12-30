"use client";

import React, { useState, useEffect } from "react";
import {
  luminaDB,
  type AnalyticsSummary,
  type MonthComparison,
  type SummaryTotals,
  type TimeFilter,
  type TransactionQueryOptions,
} from "../lib/db";
import { v4 as uuidv4 } from "uuid";
import { CloudOff, RefreshCw, AlertCircle } from "lucide-react";
import { syncEngine } from "../lib/syncEngine";

type EntityType = "transaction" | "category" | "payment_mode" | "setting";

const TABLE_BY_ENTITY: Record<EntityType, string> = {
  transaction: "transactions",
  category: "categories",
  payment_mode: "payment_modes",
  setting: "settings",
};

export function useLiveTable(tableName: string) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const fetchItems = async () => {
      try {
        const res = await luminaDB.getTableItems(tableName);
        if (active) {
          setItems(res);
          setLoading(false);
        }
      } catch (e) {
        console.error("Failed fetching live table", tableName, e);
        if (active) setLoading(false);
      }
    };

    fetchItems();
    const unsubscribe = luminaDB.subscribe(fetchItems);

    return () => {
      active = false;
      unsubscribe();
    };
  }, [tableName]);

  return { items, loading };
}

export function useLiveTransactions() {
  const { items, loading } = useLiveTable("transactions");
  const sorted = [...items].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return { transactions: sorted, loading };
}

/**
 * Loads dashboard totals from cached monthly rollups + only the latest `recentLimit`
 * transactions instead of pulling the entire ledger into memory.
 */
export function useDashboardStats(recentLimit = 6) {
  const [stats, setStats] = useState<SummaryTotals>({ balance: 0, income: 0, expense: 0, count: 0 });
  const [recentTransactions, setRecentTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [totals, recent] = await Promise.all([
          luminaDB.getSummaryTotals(),
          luminaDB.getRecentTransactions(recentLimit),
        ]);
        if (active) {
          setStats(totals);
          setRecentTransactions(recent);
          setLoading(false);
        }
      } catch (e) {
        console.error("Failed loading dashboard stats:", e);
        if (active) setLoading(false);
      }
    };

    load();
    const unsubscribe = luminaDB.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [recentLimit]);

  return { ...stats, recentTransactions, loading };
}

/**
 * Loads only the requested paginated slice of transactions using indexed date ranges,
 * decrypting only visible rows unless a text search is active.
 */
export function usePaginatedTransactions(options: TransactionQueryOptions) {
  const {
    type,
    timeFilter,
    selectedDate,
    customStart,
    customEnd,
    search,
    categoryId,
    paymentMode,
    syncStatus,
    sortBy,
    limit = 15,
    offset = 0,
  } = options;
  const selectedKey = selectedDate ? selectedDate.toISOString().slice(0, 10) : "";

  const [state, setState] = useState({
    items: [] as any[],
    totalCount: 0,
    totalBalance: 0,
    hasMore: false,
    loading: true,
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await luminaDB.queryTransactions({
          type,
          timeFilter,
          selectedDate: selectedKey ? new Date(selectedKey) : undefined,
          customStart,
          customEnd,
          search,
          categoryId,
          paymentMode,
          syncStatus,
          sortBy,
          limit,
          offset,
        });
        if (active) {
          setState({ ...res, loading: false });
        }
      } catch (e) {
        console.error("Failed querying paginated transactions:", e);
        if (active) setState((prev) => ({ ...prev, loading: false }));
      }
    };

    load();
    const unsubscribe = luminaDB.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [type, timeFilter, selectedKey, customStart, customEnd, search, categoryId, paymentMode, syncStatus, sortBy, limit, offset]);

  return state;
}

/**
 * Loads Month-over-Month comparison strictly from 2 cached rollup rows.
 */
export function useMonthComparison(categories: any[]) {
  const [comparison, setComparison] = useState<MonthComparison | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await luminaDB.getMonthComparison(categories);
        if (active) setComparison(res);
      } catch (e) {
        console.error("Failed loading month comparison:", e);
      }
    };

    load();
    const unsubscribe = luminaDB.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [categories]);

  return comparison;
}

/**
 * Computes analytics from cached monthly rollups (`all`, `month`, `year`) or indexed
 * narrow date-range queries (`week`, `quarter`, `exact_date`, `custom`).
 */
export function useAnalyticsSummary(options: {
  timeFilter: TimeFilter;
  selectedDate?: Date;
  customStart?: string;
  customEnd?: string;
  categories: any[];
}) {
  const { timeFilter, selectedDate, customStart, customEnd, categories } = options;
  const selectedKey = selectedDate ? selectedDate.toISOString().slice(0, 10) : "";

  const [summary, setSummary] = useState<AnalyticsSummary>({
    totalIncome: 0,
    totalExpense: 0,
    netSavings: 0,
    savingsRate: 0,
    pieData: [],
    timelineData: [],
    topLocations: [],
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await luminaDB.getAnalyticsSummary({
          timeFilter,
          selectedDate: selectedKey ? new Date(selectedKey) : undefined,
          customStart,
          customEnd,
          categories,
        });
        if (active) {
          setSummary(res);
          setLoading(false);
        }
      } catch (e) {
        console.error("Failed loading analytics summary:", e);
        if (active) setLoading(false);
      }
    };

    load();
    const unsubscribe = luminaDB.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [timeFilter, selectedKey, customStart, customEnd, categories]);

  return { summary, loading };
}

/**
 * Fetches a single transaction by local id or server_id via index without loading all rows.
 */
export function useSingleTransaction(id: string | null) {
  const [transaction, setTransaction] = useState<any | null>(null);
  const [loading, setLoading] = useState(Boolean(id));

  useEffect(() => {
    if (!id) {
      setTransaction(null);
      setLoading(false);
      return;
    }

    let active = true;
    const load = async () => {
      try {
        const tx = await luminaDB.getTransactionByIdOrServerId(id);
        if (active) {
          setTransaction(tx);
          setLoading(false);
        }
      } catch (e) {
        console.error("Failed fetching single transaction:", e);
        if (active) setLoading(false);
      }
    };

    load();
    const unsubscribe = luminaDB.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [id]);

  return { transaction, loading };
}

export async function retryFailedMutation(clientMutationId: string) {
  const outboxItems = await luminaDB.getOutboxItems();
  const failedItem = outboxItems.find((i) => i.client_mutation_id === clientMutationId);
  if (!failedItem) return;

  await luminaDB.putOutboxItem({ ...failedItem, status: "pending", retry_count: 0 });
  const tableName = TABLE_BY_ENTITY[failedItem.entity_type as EntityType] || "settings";
  const localEntity = await luminaDB.getItemById(tableName, failedItem.entity_local_id);
  if (localEntity) {
    await luminaDB.putItem(tableName, { ...localEntity, sync_status: "pending" });
  }
  syncEngine.sync().catch((err) => console.error("Retry sync failed:", err));
}

export async function createLocalEntity(
  type: EntityType,
  payload: any,
  dependsOnTempId: string | null = null,
  explicitId?: string
) {
  const tempId = explicitId || uuidv4();
  const mutationId = uuidv4();
  const tableName = TABLE_BY_ENTITY[type];

  const entityRecord = {
    id: tempId,
    server_id: null,
    client_mutation_id: mutationId,
    ...payload,
    sync_status: "pending",
    depends_on_temp_id: dependsOnTempId,
    updated_at: Date.now(),
    deleted: 0,
  };

  const outboxRecord = {
    client_mutation_id: mutationId,
    entity_type: type,
    operation: "create",
    entity_local_id: tempId,
    payload,
    depends_on_temp_id: dependsOnTempId,
    status: "pending",
    retry_count: 0,
    created_at: Date.now(),
    last_attempt_at: null,
  };

  await luminaDB.putItem(tableName, entityRecord);
  await luminaDB.putOutboxItem(outboxRecord);
  syncEngine.sync().catch((err) => console.error("Immediate sync failed:", err));
  return tempId;
}

export async function updateLocalEntity(type: EntityType, id: string, payload: any) {
  const tableName = TABLE_BY_ENTITY[type];
  const existing = await luminaDB.getItemById(tableName, id);
  if (!existing) return;

  const mutationId = uuidv4();
  await luminaDB.putItem(tableName, {
    ...existing,
    ...payload,
    sync_status: "pending",
    updated_at: Date.now(),
  });
  await luminaDB.putOutboxItem({
    client_mutation_id: mutationId,
    entity_type: type,
    operation: "update",
    entity_local_id: id,
    payload,
    depends_on_temp_id: existing.server_id ? null : id,
    status: "pending",
    retry_count: 0,
    created_at: Date.now(),
    last_attempt_at: null,
  });

  syncEngine.sync().catch((err) => console.error("Immediate sync failed:", err));
}

export async function deleteLocalEntity(type: EntityType, id: string) {
  const tableName = TABLE_BY_ENTITY[type];
  const existing = await luminaDB.getItemById(tableName, id);
  if (!existing) return;

  const mutationId = uuidv4();
  await luminaDB.putItem(tableName, {
    ...existing,
    deleted: 1,
    sync_status: "pending",
    updated_at: Date.now(),
  });
  await luminaDB.putOutboxItem({
    client_mutation_id: mutationId,
    entity_type: type,
    operation: "delete",
    entity_local_id: id,
    payload: {},
    depends_on_temp_id: existing.server_id ? null : id,
    status: "pending",
    retry_count: 0,
    created_at: Date.now(),
    last_attempt_at: null,
  });

  syncEngine.sync().catch((err) => console.error("Immediate sync failed:", err));
}

/**
 * Optimistically mutates a nested sub-entity (subcategory or sub-payment-mode) in `luminaDB`
 * and enqueues a custom outbox request so Categories & Payment Modes work 100% through one engine.
 */
export async function mutateLocalSubEntity(options: {
  type: "category" | "payment_mode";
  parentId: string;
  httpMethod: "post" | "put" | "delete";
  endpoint: string;
  body?: any;
  updater: (parent: any) => any;
}) {
  const tableName = TABLE_BY_ENTITY[options.type];
  const existing = await luminaDB.getItemById(tableName, options.parentId);
  if (!existing) return;

  const mutationId = uuidv4();
  const nextParent = options.updater(existing);

  await luminaDB.putItem(tableName, {
    ...nextParent,
    sync_status: "pending",
    updated_at: Date.now(),
  });

  await luminaDB.putOutboxItem({
    client_mutation_id: mutationId,
    entity_type: options.type,
    operation: "custom",
    entity_local_id: options.parentId,
    payload: {
      httpMethod: options.httpMethod,
      endpoint: options.endpoint,
      body: options.body,
    },
    depends_on_temp_id: existing.server_id ? null : options.parentId,
    status: "pending",
    retry_count: 0,
    created_at: Date.now(),
    last_attempt_at: null,
  });

  syncEngine.sync().catch((err) => console.error("Sub-entity sync failed:", err));
}

export function OfflineBadge({
  status,
  clientMutationId,
}: {
  status?: "pending" | "syncing" | "synced" | "failed";
  clientMutationId?: string;
}) {
  if (status === "synced" || !status) return null;

  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-500/10 text-zinc-400 border border-zinc-500/20 text-[9px] font-bold uppercase tracking-wider">
        <CloudOff className="w-2.5 h-2.5" />
        Offline
      </span>
    );
  }

  if (status === "syncing") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[9px] font-bold uppercase tracking-wider animate-pulse">
        <RefreshCw className="w-2.5 h-2.5 animate-spin" />
        Syncing
      </span>
    );
  }

  if (status === "failed") {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (clientMutationId) {
            retryFailedMutation(clientMutationId).catch((err) =>
              console.error("Retry click failed:", err)
            );
          }
        }}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20 text-[9px] font-bold uppercase tracking-wider hover:bg-red-500/20 cursor-pointer active:scale-95 transition-all"
        title="Sync failed. Tap to retry."
      >
        <AlertCircle className="w-2.5 h-2.5" />
        Failed — Tap to retry
      </button>
    );
  }

  return null;
}

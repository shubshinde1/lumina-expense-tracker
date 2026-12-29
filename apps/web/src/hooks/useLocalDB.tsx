"use client";

import React, { useState, useEffect } from "react";
import { luminaDB } from "../lib/db";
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

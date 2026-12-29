import api from "./api";
import { luminaDB } from "./db";
import { safeJsonParse, toEpochMs } from "./entityUtils";

const ENTITY_ROUTES: Record<string, string> = {
  transaction: "/transactions",
  category: "/categories",
  payment_mode: "/payment-modes",
  setting: "/auth/settings",
};

const ENTITY_TABLES: Record<string, string> = {
  transaction: "transactions",
  category: "categories",
  payment_mode: "payment_modes",
  setting: "settings",
};

/**
 * Topological sort keyed by `client_mutation_id` (NOT entity_local_id) so multiple
 * mutations on the same entity (e.g. create -> update -> delete) preserve order
 * while still ensuring parent temp records sync before dependent items.
 */
export function sortOutbox(items: any[]): any[] {
  const ordered = [...items].sort((a, b) => toEpochMs(a.created_at, 0) - toEpochMs(b.created_at, 0));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const result: any[] = [];
  const creatorsByLocalId = new Map<string, any>();

  for (const item of ordered) {
    if (item.operation === "create") {
      creatorsByLocalId.set(item.entity_local_id, item);
    }
  }

  function visit(item: any) {
    const mutId = item.client_mutation_id;
    if (visited.has(mutId) || visiting.has(mutId)) return;
    visiting.add(mutId);

    // Ensure the create for this same entity runs first
    if (item.operation !== "create") {
      const creator = creatorsByLocalId.get(item.entity_local_id);
      if (creator && creator.client_mutation_id !== mutId) {
        visit(creator);
      }
    }

    // Ensure any parent dependency (e.g. new category referenced by new transaction) runs first
    const depId = item.depends_on_temp_id;
    if (depId && creatorsByLocalId.has(depId)) {
      const depCreator = creatorsByLocalId.get(depId);
      if (depCreator && depCreator.client_mutation_id !== mutId) {
        visit(depCreator);
      }
    }

    visiting.delete(mutId);
    visited.add(mutId);
    result.push(item);
  }

  for (const item of ordered) {
    visit(item);
  }

  return result;
}

function hasActiveAuthToken(): boolean {
  if (typeof window === "undefined") return false;
  const cached = safeJsonParse<{ token?: string } | null>(localStorage.getItem("lumina_user"), null);
  return Boolean(cached?.token);
}

export class OutboxSyncEngine {
  private isSyncing = false;
  private pendingResync = false;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        this.sync().catch((err) => console.error("[Sync Engine] Online trigger failed:", err));
      });
    }
  }

  async sync(): Promise<void> {
    if (!hasActiveAuthToken()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    if (this.isSyncing) {
      this.pendingResync = true;
      return;
    }

    this.isSyncing = true;
    try {
      do {
        this.pendingResync = false;
        const outboxItems = await luminaDB.getOutboxItems();

        if (outboxItems.length > 0) {
          const sortedItems = sortOutbox(outboxItems);
          for (const item of sortedItems) {
            if (item.status === "failed") continue;
            const shouldContinue = await this.processMutation(item);
            if (!shouldContinue) break;
          }
        }

        await this.runDeltaPull();
      } while (this.pendingResync && navigator.onLine && hasActiveAuthToken());
    } catch (err) {
      console.error("[Sync Engine] Sync sweep error:", err);
    } finally {
      this.isSyncing = false;
      luminaDB.notifyChange();
    }
  }

  private async processMutation(outboxItem: any): Promise<boolean> {
    const { client_mutation_id, entity_type, operation, entity_local_id, payload } = outboxItem;
    const tableName = ENTITY_TABLES[entity_type];
    const route = ENTITY_ROUTES[entity_type];
    if (!tableName || !route) {
      await luminaDB.deleteOutboxItem(client_mutation_id);
      return true;
    }

    await luminaDB.putOutboxItem({ ...outboxItem, status: "syncing" });
    const localEntity = await luminaDB.getItemById(tableName, entity_local_id);
    if (localEntity) {
      await luminaDB.putItem(tableName, { ...localEntity, sync_status: "syncing" });
    }

    try {
      let response: any;
      const headers = { "Idempotency-Key": client_mutation_id };

      if (operation === "custom" && payload?.httpMethod && payload?.endpoint) {
        // Used for nested subcategory / sub-payment-mode mutations
        const method = String(payload.httpMethod).toLowerCase();
        const endpoint = String(payload.endpoint);
        if (method === "post") response = await api.post(endpoint, payload.body, { headers });
        else if (method === "put") response = await api.put(endpoint, payload.body, { headers });
        else if (method === "delete") response = await api.delete(endpoint, { headers });
        else throw new Error(`Unsupported custom method: ${method}`);
      } else if (operation === "create") {
        // Settings is a singleton endpoint backed by PUT /api/auth/settings
        if (entity_type === "setting") {
          response = await api.put(route, payload, { headers });
        } else {
          response = await api.post(route, payload, { headers });
        }
      } else if (operation === "update") {
        if (entity_type === "setting") {
          response = await api.put(route, payload, { headers });
        } else {
          const serverId = localEntity?.server_id;
          if (!serverId) {
            throw Object.assign(new Error(`Missing server_id for update on ${entity_local_id}`), {
              isPermanent: true,
            });
          }
          response = await api.put(`${route}/${serverId}`, payload, { headers });
        }
      } else if (operation === "delete") {
        if (entity_type === "setting") {
          response = { status: 200, data: {} };
        } else {
          const serverId = localEntity?.server_id;
          if (!serverId) {
            await luminaDB.purgeItemPermanently(tableName, entity_local_id);
            await luminaDB.deleteOutboxItem(client_mutation_id);
            return true;
          }
          response = await api.delete(`${route}/${serverId}`, { headers });
        }
      }

      const responseData = response?.data || {};
      const serverUpdatedAt = toEpochMs(responseData.updatedAt || responseData.transaction?.updatedAt);
      const serverId =
        responseData._id ||
        responseData.id ||
        responseData.transaction?._id ||
        responseData.category?._id ||
        responseData.paymentMode?._id;

      if (operation === "delete") {
        await luminaDB.purgeItemPermanently(tableName, entity_local_id);
      } else if (operation === "custom") {
        // Reconcile parent category / payment mode with canonical server document (including subdoc _ids)
        const canonicalId = serverId || localEntity?.server_id || entity_local_id;
        if (canonicalId && responseData._id) {
          if (entity_local_id !== canonicalId) {
            await luminaDB.purgeItemPermanently(tableName, entity_local_id);
          }
          await luminaDB.putItem(tableName, {
            ...responseData,
            id: canonicalId,
            server_id: canonicalId,
            client_mutation_id,
            sync_status: "synced",
            updated_at: serverUpdatedAt,
            deleted: responseData.deleted ? 1 : 0,
          });
        }
      } else if (localEntity) {
        const finalServerId = entity_type === "setting" ? entity_local_id : serverId || localEntity.server_id;
        if (finalServerId && finalServerId !== entity_local_id && entity_type !== "setting") {
          await luminaDB.purgeItemPermanently(tableName, entity_local_id);
          await luminaDB.putItem(tableName, {
            ...localEntity,
            ...responseData,
            id: finalServerId,
            server_id: finalServerId,
            sync_status: "synced",
            updated_at: serverUpdatedAt,
            deleted: 0,
          });
          await this.reconcileDependencies(entity_local_id, finalServerId);
        } else {
          await luminaDB.putItem(tableName, {
            ...localEntity,
            ...(entity_type === "setting" ? responseData.settings || {} : responseData),
            id: entity_local_id,
            server_id: finalServerId,
            sync_status: "synced",
            updated_at: serverUpdatedAt,
            deleted: 0,
          });
        }
      }

      await luminaDB.deleteOutboxItem(client_mutation_id);
      return true;
    } catch (err: any) {
      console.error(`[Sync Engine] Failed mutation ${client_mutation_id}:`, err);
      const isTransient = !err.isPermanent && (!err.response || err.response.status >= 500 || err.response.status === 429);

      if (isTransient) {
        const retryCount = (outboxItem.retry_count || 0) + 1;
        await luminaDB.putOutboxItem({
          ...outboxItem,
          status: "pending",
          retry_count: retryCount,
          last_attempt_at: Date.now(),
        });
        if (localEntity) {
          await luminaDB.putItem(tableName, { ...localEntity, sync_status: "pending" });
        }
        return false;
      }

      await luminaDB.putOutboxItem({
        ...outboxItem,
        status: "failed",
        last_attempt_at: Date.now(),
      });
      if (localEntity) {
        await luminaDB.putItem(tableName, {
          ...localEntity,
          // If a delete was permanently rejected by the server (e.g. category in use), restore it visibly
          ...(operation === "delete" ? { deleted: 0 } : {}),
          sync_status: "failed",
        });
      }
      return true;
    }
  }

  private async reconcileDependencies(tempId: string, serverId: string) {
    const outboxItems = await luminaDB.getOutboxItems();
    for (const item of outboxItems) {
      let dirty = false;
      const updatedItem = { ...item };

      if (updatedItem.entity_local_id === tempId) {
        updatedItem.entity_local_id = serverId;
        dirty = true;
      }
      if (updatedItem.depends_on_temp_id === tempId) {
        updatedItem.depends_on_temp_id = null;
        dirty = true;
      }
      if (updatedItem.payload) {
        const payloadStr = JSON.stringify(updatedItem.payload);
        if (payloadStr.includes(tempId)) {
          updatedItem.payload = JSON.parse(payloadStr.replaceAll(tempId, serverId));
          dirty = true;
        }
      }
      if (dirty) {
        await luminaDB.putOutboxItem(updatedItem);
      }
    }

    for (const type of ["transaction", "category", "payment_mode"]) {
      const tableName = ENTITY_TABLES[type];
      const items = await luminaDB.getTableItems(tableName);
      for (const item of items) {
        let dirty = false;
        const updatedItem = { ...item };

        if (updatedItem.depends_on_temp_id === tempId) {
          updatedItem.depends_on_temp_id = null;
          dirty = true;
        }
        if (type === "transaction") {
          if (updatedItem.category === tempId) {
            updatedItem.category = serverId;
            dirty = true;
          }
          if (updatedItem.subcategory === tempId) {
            updatedItem.subcategory = serverId;
            dirty = true;
          }
        }
        if (dirty) {
          await luminaDB.putItem(tableName, updatedItem);
        }
      }
    }
  }

  private async runDeltaPull(): Promise<void> {
    for (const type of ["category", "payment_mode", "transaction"]) {
      const route = ENTITY_ROUTES[type];
      const tableName = ENTITY_TABLES[type];
      const lastFetchedAt = await luminaDB.getLastFetchedAt(type);

      try {
        const response = await api.get(`${route}?updatedSince=${lastFetchedAt}`);
        const serverItems = Array.isArray(response.data) ? response.data : [];
        let maxUpdatedAt = lastFetchedAt;

        for (const sItem of serverItems) {
          const sId = sItem._id || sItem.id;
          if (!sId) continue;

          const sUpdatedAt = toEpochMs(sItem.updatedAt || sItem.updated_at);
          if (sUpdatedAt > maxUpdatedAt) {
            maxUpdatedAt = sUpdatedAt;
          }

          if (sItem.deleted) {
            await luminaDB.purgeItemPermanently(tableName, sId);
            continue;
          }

          const localItem = await luminaDB.getItemById(tableName, sId);
          // Never overwrite unsynced local pending changes with an older pull
          if (localItem && (localItem.sync_status === "pending" || localItem.sync_status === "syncing")) {
            continue;
          }

          const localUpdatedAt = localItem ? toEpochMs(localItem.updated_at, 0) : -1;
          if (!localItem || sUpdatedAt >= localUpdatedAt) {
            // Store category reference as string ID for transactions to match SQLite schema & local lookups
            const normalizedCategory =
              type === "transaction" && typeof sItem.category === "object" && sItem.category !== null
                ? sItem.category._id || sItem.category.id || ""
                : sItem.category;

            await luminaDB.putItem(tableName, {
              ...sItem,
              ...(type === "transaction" ? { category: normalizedCategory } : {}),
              id: sId,
              server_id: sId,
              client_mutation_id: localItem?.client_mutation_id || sId,
              sync_status: "synced",
              updated_at: sUpdatedAt,
              deleted: 0,
            });
          }
        }

        if (maxUpdatedAt > lastFetchedAt) {
          await luminaDB.setLastFetchedAt(type, maxUpdatedAt);
        }
      } catch (err) {
        console.error(`[Sync Engine] Delta pull failed for ${type}:`, err);
      }
    }
  }
}

export const syncEngine = new OutboxSyncEngine();

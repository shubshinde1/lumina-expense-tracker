"use client";

import { useEffect, useMemo, useState } from "react";
import { luminaDB } from "@/lib/db";
import { getEntityId } from "@/lib/entityUtils";

export interface MerchantSuggestion {
  key: string;
  description: string;
  type: "expense" | "income";
  categoryId: string;
  subcategoryId?: string;
  paymentMode: string;
  amount: number;
  count: number;
}

/**
 * Builds lightweight merchant/description suggestions from only the latest 150
 * transactions (never scans the full local ledger).
 */
export function useMerchantSuggestions(query: string, typeFilter?: "expense" | "income", maxResults = 4) {
  const [pool, setPool] = useState<MerchantSuggestion[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const recent = await luminaDB.getRecentTransactions(150);
        const byKey = new Map<string, MerchantSuggestion>();

        for (const tx of recent) {
          const rawDesc = typeof tx.description === "string" ? tx.description.trim() : "";
          const cleanDesc = rawDesc.replace(/^SMS:\s*/i, "").trim();
          if (!cleanDesc || cleanDesc.length < 2) continue;

          const key = cleanDesc.toLowerCase();
          const catId = typeof tx.category === "object" && tx.category !== null ? getEntityId(tx.category) : String(tx.category || "");
          const subId = typeof tx.subcategory === "object" && tx.subcategory !== null ? getEntityId(tx.subcategory) : tx.subcategory || undefined;

          const existing = byKey.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            byKey.set(key, {
              key,
              description: cleanDesc,
              type: tx.type === "income" ? "income" : "expense",
              categoryId: catId,
              subcategoryId: subId,
              paymentMode: tx.paymentMode || "UPI",
              amount: Number(tx.amount) || 0,
              count: 1,
            });
          }
        }

        if (active) {
          setPool(Array.from(byKey.values()).sort((a, b) => b.count - a.count));
        }
      } catch {}
    };

    load();
    const unsubscribe = luminaDB.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = pool.filter((item) => {
      if (typeFilter && item.type !== typeFilter) return false;
      if (!q) return false;
      if (item.key === q) return false;
      return item.key.includes(q);
    });
    return filtered.slice(0, maxResults);
  }, [pool, query, typeFilter, maxResults]);
}

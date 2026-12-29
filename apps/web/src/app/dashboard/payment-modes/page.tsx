'use client';

import { useState } from "react";
import { Plus, Trash2, Loader2, ChevronDown, Edit3, X, Check, Landmark } from "lucide-react";
import { useThemeStore } from "@/stores/useThemeStore";
import {
  useLiveTable,
  createLocalEntity,
  updateLocalEntity,
  deleteLocalEntity,
  mutateLocalSubEntity,
  OfflineBadge,
} from "@/hooks/useLocalDB";
import { getEntityId } from "@/lib/entityUtils";

export default function PaymentModesPage() {
  const { radius } = useThemeStore();

  const getCardRadiusClass = () => {
    if (radius === 0) return "rounded-none";
    if (radius === 0.5) return "rounded-2xl";
    return "rounded-[28px]";
  };

  const getToggleButtonRadiusClass = () => {
    if (radius === 0) return "rounded-none";
    if (radius === 0.5) return "rounded-xl";
    return "rounded-full";
  };

  const [expanded, setExpanded] = useState<string | null>(null);
  const [subName, setSubName] = useState("");
  
  const [newModeName, setNewModeName] = useState("");
  const [editingModeId, setEditingModeId] = useState<string | null>(null);
  const [editModeName, setEditModeName] = useState("");

  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubName, setEditSubName] = useState("");

  const { items: paymentModes = [], loading: isLoading } = useLiveTable("payment_modes");
  const [isMutating, setIsMutating] = useState(false);

  const handleCreateMode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newModeName.trim();
    if (!trimmed) return;
    setIsMutating(true);
    try {
      await createLocalEntity("payment_mode", {
        name: trimmed,
        isGlobal: false,
        subPaymentModes: [],
      });
      setNewModeName("");
    } finally {
      setIsMutating(false);
    }
  };

  const handleUpdateMode = async (modeId: string) => {
    const trimmed = editModeName.trim();
    if (!trimmed) return;
    await updateLocalEntity("payment_mode", modeId, { name: trimmed });
    setEditingModeId(null);
  };

  const handleDeleteMode = async (modeId: string) => {
    await deleteLocalEntity("payment_mode", modeId);
    setExpanded(null);
  };

  const handleAddSub = async (mode: any) => {
    const trimmed = subName.trim();
    if (!trimmed) return;
    const modeId = getEntityId(mode);
    const serverId = mode.server_id || modeId;
    const tempSubId = `temp_submode_${Date.now()}`;
    setSubName("");
    await mutateLocalSubEntity({
      type: "payment_mode",
      parentId: modeId,
      httpMethod: "post",
      endpoint: `/payment-modes/${serverId}/subpaymentmodes`,
      body: { name: trimmed },
      updater: (parent) => ({
        ...parent,
        subPaymentModes: [...(parent.subPaymentModes || []), { _id: tempSubId, id: tempSubId, name: trimmed }],
      }),
    });
  };

  const handleUpdateSub = async (mode: any, subId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const modeId = getEntityId(mode);
    const serverId = mode.server_id || modeId;
    setEditingSubId(null);
    await mutateLocalSubEntity({
      type: "payment_mode",
      parentId: modeId,
      httpMethod: "put",
      endpoint: `/payment-modes/${serverId}/subpaymentmodes/${subId}`,
      body: { name: trimmed },
      updater: (parent) => ({
        ...parent,
        subPaymentModes: (parent.subPaymentModes || []).map((s: any) =>
          getEntityId(s) === subId ? { ...s, name: trimmed } : s
        ),
      }),
    });
  };

  const handleDeleteSub = async (mode: any, subId: string) => {
    const modeId = getEntityId(mode);
    const serverId = mode.server_id || modeId;
    await mutateLocalSubEntity({
      type: "payment_mode",
      parentId: modeId,
      httpMethod: "delete",
      endpoint: `/payment-modes/${serverId}/subpaymentmodes/${subId}`,
      updater: (parent) => ({
        ...parent,
        subPaymentModes: (parent.subPaymentModes || []).filter((s: any) => getEntityId(s) !== subId),
      }),
    });
  };

  if (isLoading) {
    return (
      <div className="flex justify-center flex-col items-center gap-4 min-h-screen pb-20">
        <Loader2 className="animate-spin text-primary w-8 h-8" />
        <p className="text-xs uppercase text-muted-foreground font-bold">Loading payment modes...</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 animate-in fade-in zoom-in-95 duration-500">
      


      {/* Add Custom Payment Mode Form */}
      <section className={`bg-card p-[15px] border border-border/40 shadow-sm ${getCardRadiusClass()}`}>
        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-2.5 block">Create Payment Mode</span>
        
        <form onSubmit={handleCreateMode} className="flex gap-2.5 w-full">
          <input
            type="text"
            placeholder="e.g. E-Wallet, Voucher Card..."
            value={newModeName}
            onChange={(e) => setNewModeName(e.target.value)}
            className="flex-1 bg-background border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary transition-all placeholder:text-muted-foreground/40 font-medium"
          />
          <button
            type="submit"
            disabled={isMutating}
            className="bg-primary hover:bg-primary/95 text-black px-4 rounded-xl flex items-center justify-center transition-all hover:scale-102 active:scale-98 cursor-pointer disabled:opacity-50"
          >
            {isMutating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          </button>
        </form>
      </section>

      {/* Payment Modes List Card */}
      <section className="space-y-2">
        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">Available Modes</span>
        
        <div className={`bg-card overflow-hidden shadow-sm border border-border/40 divide-y divide-border/30 text-zinc-900 dark:text-white ${getCardRadiusClass()}`}>
          {paymentModes.map((mode: any) => {
            const modeId = getEntityId(mode);
            return (
            <div 
              key={modeId} 
              className="transition-all"
            >
              
              {/* Parent Payment Mode Header Bar */}
              <div className="px-[15px] py-[11px] flex items-center justify-between gap-4">
                <div className="flex-1 min-w-0 flex items-center gap-3">
                  <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                    <Landmark className="w-4.5 h-4.5" />
                  </div>
                  {editingModeId === modeId ? (
                    <div className="flex items-center gap-1.5 flex-1 max-w-xs">
                      <input
                        type="text"
                        value={editModeName}
                        onChange={(e) => setEditModeName(e.target.value)}
                        className="bg-background border border-border rounded-lg px-2.5 py-1 text-xs focus:outline-none w-full"
                      />
                      <button
                        onClick={() => handleUpdateMode(modeId)}
                        className="p-1.5 bg-emerald-500/10 text-emerald-500 rounded-lg"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setEditingModeId(null)}
                        className="p-1.5 bg-muted text-muted-foreground rounded-lg"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="text-left">
                      <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5 flex-wrap">
                        {mode.name}
                        {mode.isGlobal && (
                          <span className="text-[8px] bg-muted text-zinc-500 px-1.5 py-0.5 rounded uppercase tracking-wider font-semibold">System</span>
                        )}
                        <OfflineBadge status={mode.sync_status} clientMutationId={mode.client_mutation_id} />
                      </h4>
                    </div>
                  )}
                </div>

                {/* Parent Actions */}
                <div className="flex items-center gap-2">
                  {!mode.isGlobal && editingModeId !== modeId && (
                    <>
                      <button
                        onClick={() => {
                          setEditingModeId(modeId);
                          setEditModeName(mode.name);
                        }}
                        className="p-2 hover:bg-accent text-muted-foreground hover:text-foreground rounded-lg transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteMode(modeId)}
                        className="p-2 hover:bg-red-500/10 text-red-400/80 hover:text-red-400 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setExpanded(expanded === modeId ? null : modeId)}
                    className={`p-2 hover:bg-accent text-muted-foreground hover:text-foreground rounded-lg transition-transform duration-300 cursor-pointer ${
                      expanded === modeId ? "rotate-180" : ""
                    }`}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Sub-Payment Modes Nested Panel */}
              {expanded === modeId && (
                <div className="px-4 pb-4 pt-2 bg-muted/40 border-t border-border space-y-4">
                  
                  {/* Create Sub-Payment Mode Row */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder={`Add sub-mode under ${mode.name}...`}
                      value={subName}
                      onChange={(e) => setSubName(e.target.value)}
                      className="flex-1 bg-background border border-border rounded-xl px-3 py-2 text-xs focus:outline-none w-full"
                    />
                    <button
                      onClick={() => handleAddSub(mode)}
                      disabled={isMutating || !subName.trim()}
                      className="bg-secondary hover:bg-secondary/80 text-foreground px-3.5 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer border border-border disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>

                  {/* Sub-Payment Modes list */}
                  <div className="space-y-1.5">
                    {(!mode.subPaymentModes || mode.subPaymentModes.length === 0) ? (
                      <p className="text-[10px] text-muted-foreground uppercase text-center py-2">No sub-modes configured yet</p>
                    ) : (
                      mode.subPaymentModes.map((sub: any) => {
                        const subId = getEntityId(sub);
                        return (
                        <div 
                          key={subId} 
                          className="flex items-center justify-between p-2.5 rounded-xl bg-background border border-border"
                        >
                          {editingSubId === subId ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <input
                                type="text"
                                value={editSubName}
                                onChange={(e) => setEditSubName(e.target.value)}
                                className="bg-background border border-border rounded-lg px-2.5 py-1 text-xs focus:outline-none w-full"
                              />
                              <button
                                onClick={() => handleUpdateSub(mode, subId, editSubName)}
                                className="p-1 bg-emerald-500/10 text-emerald-500 rounded-lg"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setEditingSubId(null)}
                                className="p-1 bg-muted text-muted-foreground rounded-lg"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="text-xs text-foreground font-bold flex items-center gap-1.5">
                                {sub.name}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    setEditingSubId(subId);
                                    setEditSubName(sub.name);
                                  }}
                                  className="p-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={() => handleDeleteSub(mode, subId)}
                                  className="p-1.5 text-muted-foreground hover:text-red-400 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )})
                    )}
                  </div>

                </div>
              )}

            </div>
          )})}
        </div>
      </section>

    </div>
  );
}

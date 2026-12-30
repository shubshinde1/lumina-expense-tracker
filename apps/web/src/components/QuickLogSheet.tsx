"use client";

import React, { useEffect, useState } from "react";
import { X, Mic, Save, Loader2, ExternalLink, Sparkles } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import AmountInput from "@/components/AmountInput";
import { createLocalEntity, useLiveTable } from "@/hooks/useLocalDB";
import { useMerchantSuggestions } from "@/hooks/useMerchantSuggestions";
import { useThemeStore } from "@/stores/useThemeStore";
import { getEntityId } from "@/lib/entityUtils";
import { hapticLight, hapticSuccess } from "@/lib/haptics";

interface QuickLogSheetProps {
  open: boolean;
  onClose: () => void;
  defaultType?: "expense" | "income";
}

export default function QuickLogSheet({ open, onClose, defaultType = "expense" }: QuickLogSheetProps) {
  const { radius } = useThemeStore();
  const pillRoundness = radius === 0 ? "rounded-none" : "rounded-full";

  const [type, setType] = useState<"expense" | "income">(defaultType);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [paymentMode, setPaymentMode] = useState("UPI");
  const [isSaving, setIsSaving] = useState(false);

  const { items: categories = [] } = useLiveTable("categories");
  const { items: paymentModes = [] } = useLiveTable("payment_modes");
  const suggestions = useMerchantSuggestions(description, type, 4);

  useEffect(() => {
    if (open) {
      setType(defaultType);
      setAmount("");
      setDescription("");
      setCategoryId("");
      setSubcategoryId("");
      setPaymentMode("UPI");
    }
  }, [open, defaultType]);

  if (!open) return null;

  const filteredCategories = categories.filter((c: any) => c.type === type).slice(0, 8);
  const modesList = paymentModes.length > 0 ? paymentModes : [{ name: "UPI" }, { name: "Cash" }, { name: "Credit Card" }];

  const handleApplySuggestion = (s: any) => {
    hapticLight();
    setDescription(s.description);
    if (!amount && s.amount > 0) setAmount(String(s.amount));
    if (s.categoryId) setCategoryId(s.categoryId);
    if (s.subcategoryId) setSubcategoryId(s.subcategoryId);
    if (s.paymentMode) setPaymentMode(s.paymentMode);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalAmount = amount.split("+").reduce((sum, val) => sum + (Number(val) || 0), 0);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      toast.error("Enter a positive amount.");
      return;
    }
    const chosenCategory = categoryId || (filteredCategories[0] ? getEntityId(filteredCategories[0]) : "");
    if (!chosenCategory) {
      toast.error("Select a category first.");
      return;
    }

    try {
      setIsSaving(true);
      await createLocalEntity("transaction", {
        type,
        amount: finalAmount,
        description: description.trim() || filteredCategories.find((c: any) => getEntityId(c) === chosenCategory)?.name || "",
        date: new Date().toISOString(),
        category: chosenCategory,
        subcategory: subcategoryId || undefined,
        paymentMode,
      });
      hapticSuccess();
      toast.success(`Saved ${type === "income" ? "+" : "-"}₹${finalAmount.toLocaleString("en-IN")}`);
      onClose();
    } catch {
      toast.error("Failed to save transaction");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-card/95 backdrop-blur-xl border border-border rounded-t-[28px] md:rounded-[28px] p-5 pb-7 shadow-2xl space-y-4 animate-in slide-in-from-bottom duration-250"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className={`flex p-1 bg-muted ${pillRoundness} border border-border/30`}>
            <button
              type="button"
              onClick={() => {
                hapticLight();
                setType("expense");
                setCategoryId("");
              }}
              className={`px-4 py-1.5 text-xs font-bold ${pillRoundness} transition-all ${
                type === "expense" ? "bg-card text-destructive shadow-sm" : "text-muted-foreground"
              }`}
            >
              Expense
            </button>
            <button
              type="button"
              onClick={() => {
                hapticLight();
                setType("income");
                setCategoryId("");
              }}
              className={`px-4 py-1.5 text-xs font-bold ${pillRoundness} transition-all ${
                type === "income" ? "bg-card text-primary shadow-sm" : "text-muted-foreground"
              }`}
            >
              Income
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/dashboard/add?voice=true&type=${type}`}
              onClick={onClose}
              className={`w-9 h-9 flex items-center justify-center bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 transition-all ${pillRoundness}`}
              title="Voice Log"
            >
              <Mic className="w-4 h-4" />
            </Link>
            <Link
              href={`/dashboard/add?type=${type}`}
              onClick={onClose}
              className={`w-9 h-9 flex items-center justify-center bg-accent text-muted-foreground hover:text-foreground transition-all ${pillRoundness}`}
              title="Open full form"
            >
              <ExternalLink className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={onClose}
              className={`w-9 h-9 flex items-center justify-center bg-accent text-muted-foreground hover:text-foreground transition-all ${pillRoundness}`}
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="py-1">
            <AmountInput value={amount} onChange={setAmount} autoFocus />
          </div>

          <div className="space-y-2">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Note / merchant (e.g., Swiggy, Coffee)"
              className="w-full h-11 px-4 rounded-xl bg-accent/60 border border-border/60 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary"
            />
            {suggestions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                {suggestions.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => handleApplySuggestion(s)}
                    className={`px-2.5 py-1 text-[10px] font-bold bg-primary/10 text-primary border border-primary/20 shrink-0 ${pillRoundness}`}
                  >
                    {s.description} · ₹{s.amount}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {filteredCategories.map((cat: any) => {
              const id = getEntityId(cat);
              const selected = categoryId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    hapticLight();
                    setCategoryId(id);
                    setSubcategoryId("");
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold shrink-0 transition-all ${
                    selected ? "shadow-sm" : "bg-card border-border/70 text-muted-foreground"
                  }`}
                  style={
                    selected
                      ? { borderColor: cat.color, backgroundColor: `${cat.color}20`, color: cat.color }
                      : undefined
                  }
                >
                  <span className="material-symbols-outlined text-[15px]" style={{ color: cat.color }}>
                    {cat.icon}
                  </span>
                  {cat.name}
                </button>
              );
            })}
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {modesList.slice(0, 6).map((mode: any) => (
              <button
                key={mode.id || mode._id || mode.name}
                type="button"
                onClick={() => {
                  hapticLight();
                  setPaymentMode(mode.name);
                }}
                className={`px-3 py-1 text-[10px] font-bold uppercase shrink-0 transition-all ${pillRoundness} ${
                  paymentMode === mode.name
                    ? "bg-foreground text-background"
                    : "bg-accent/50 text-muted-foreground"
                }`}
              >
                {mode.name}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full h-12 bg-primary text-primary-foreground font-heading font-bold text-sm rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Quick Save {type === "income" ? "Income" : "Expense"}
          </button>
        </form>
      </div>
    </div>
  );
}


'use client';

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Save, MapPin } from "lucide-react";
import Link from "next/link";
import AmountInput from "@/components/AmountInput";
import { useAuthStore } from "@/stores/useAuthStore";
import { useThemeStore } from "@/stores/useThemeStore";
import api from "@/lib/api";
import { toLocalDateTimeLocal, fromLocalDateTimeLocal } from "@/lib/dateUtils";
import { Geolocation } from "@capacitor/geolocation";
import { useLiveTransactions, useLiveTable, updateLocalEntity } from "@/hooks/useLocalDB";
import { getEntityId } from "@/lib/entityUtils";
import { toast } from "sonner";

export default function EditTransactionPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-muted-foreground"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>}>
      <EditContent />
    </Suspense>
  );
}

function EditContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get('id');
  const user = useAuthStore((s) => s.user);
  const { radius } = useThemeStore();
  const pillRoundness = radius === 0 ? "rounded-none" : "rounded-full";
  
  const [isMounted, setIsMounted] = useState(false);
  const [type, setType] = useState<"expense" | "income">("expense");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [paymentMode, setPaymentMode] = useState("UPI");
  const [subPaymentMode, setSubPaymentMode] = useState("");
  const [locationObj, setLocationObj] = useState<{lat: number, lng: number, address: string} | null>(null);
  const [isFetchingLocation, setIsFetchingLocation] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    if (isMounted && !user) {
      router.push("/");
    }
  }, [user, router, isMounted]);

  const { transactions, loading: txLoading } = useLiveTransactions();
  const { items: categories, loading: isLoadingCats } = useLiveTable('categories');
  const { items: paymentModes = [], loading: isLoadingPayModes } = useLiveTable('payment_modes');

  const transaction = transactions.find(t => t.id === id || t.server_id === id || t._id === id);
  const isLoadingTx = txLoading;

  // Only fetch current GPS if the loaded transaction does NOT already have a saved location
  useEffect(() => {
    if (isLoadingTx || !transaction || transaction.location) return;
    let mounted = true;
    const fetchLocation = async () => {
      try {
        setIsFetchingLocation(true);
        const position = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 10000
        });

        if (!mounted) return;
        const { latitude, longitude } = position.coords;
        
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
          const data = await res.json();
          const place = data.address?.city || data.address?.town || data.address?.village || data.address?.state || `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
          setLocationObj({ lat: latitude, lng: longitude, address: place });
        } catch {
          setLocationObj({ lat: latitude, lng: longitude, address: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}` });
        }
      } catch (error: any) {
        if (!mounted) return;
        console.warn("Location error:", error.message || "Denied/Unavailable");
      } finally {
        if (mounted) setIsFetchingLocation(false);
      }
    };

    fetchLocation();
    return () => { mounted = false; };
  }, [isLoadingTx, transaction?.id]);

  useEffect(() => {
    if (transaction) {
      setType(transaction.type);
      setAmount(transaction.amount.toString());
      setDescription(transaction.description || "");
      setDate(toLocalDateTimeLocal(transaction.date));
      const catRef = transaction.category;
      if (typeof catRef === 'object' && catRef !== null) {
        setCategoryId(catRef._id || catRef.id || "");
      } else {
        setCategoryId(catRef || "");
      }

      const subCatRef = transaction.subcategory;
      if (typeof subCatRef === 'object' && subCatRef !== null) {
        setSubcategoryId(subCatRef._id || subCatRef.id || "");
      } else {
        setSubcategoryId(subCatRef || "");
      }

      setPaymentMode(transaction.paymentMode || "UPI");
      setSubPaymentMode(transaction.subPaymentMode || "");
      setLocationObj(transaction.location || null);
    }
  }, [transaction]);

  if (!isMounted) return null;
  if (!user) return null;
  if (!id) return <div className="p-12 text-center text-muted-foreground">Error: No ID Provided</div>;
  if (isLoadingTx) return <div className="p-12 text-center text-muted-foreground"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>;

  const filteredCategories = (categories || []).filter((c: any) => c.type === type);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalAmount = amount.split('+').reduce((sum, val) => sum + (Number(val) || 0), 0);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0 || !categoryId) {
      return toast.error("Please enter a positive amount and select a category.");
    }

    try {
      setIsSaving(true);
      await updateLocalEntity('transaction', id!, {
        type,
        amount: finalAmount,
        description,
        date: fromLocalDateTimeLocal(date).toISOString(),
        category: categoryId,
        subcategory: subcategoryId || undefined,
        location: locationObj || undefined,
        paymentMode,
        subPaymentMode: subPaymentMode || undefined,
      });
      router.push('/dashboard/history');
    } catch (err: any) {
      alert("Failed to edit transaction locally");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3 animate-in slide-in-from-bottom duration-500">
      <header className="flex items-center gap-3">
        {/* Type Toggle */}
        <div className={`flex p-1 bg-muted flex-1 ${pillRoundness} border border-border/20`}>
          <button
            type="button"
            onClick={() => { setType('expense'); setCategoryId(""); }}
            className={`flex-1 py-2.5 px-4 text-sm font-medium transition-all duration-300 ${pillRoundness} ${type === 'expense' ? 'bg-card text-destructive shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Expense
          </button>
          <button
            type="button"
            onClick={() => { setType('income'); setCategoryId(""); }}
            className={`flex-1 py-2.5 px-4 text-sm font-medium transition-all duration-300 ${pillRoundness} ${type === 'income' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Income
          </button>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="space-y-5">

        <div className="group relative">
          <label className="block font-medium text-xs text-muted-foreground mb-1.5 tracking-widest uppercase text-center">Amount</label>
          <AmountInput value={amount} onChange={setAmount} />
        </div>

        <div className="w-full rounded-3xl p-6 bg-card border border-border space-y-3 shadow-xl">
          <div className="group relative">
            <label className="block font-medium text-xs text-muted-foreground mb-3 tracking-widest uppercase">Category</label>

            {isLoadingCats ? (
              <div className="h-14 flex items-center justify-center bg-accent rounded-xl"><Loader2 className="animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="space-y-4">
                {(() => {
                  const chunks = [];
                  const cats = filteredCategories || [];
                  for (let i = 0; i < cats.length; i += 4) {
                    chunks.push(cats.slice(i, i + 4));
                  }
                  
                  return chunks.map((chunk, chunkIdx) => {
                    const activeCat = chunk.find((c: any) => getEntityId(c) === categoryId);
                    const activeCatIdx = chunk.findIndex((c: any) => getEntityId(c) === categoryId);
                    const pointerLefts = ["left-[12.5%]", "left-[37.5%]", "left-[62.5%]", "left-[87.5%]"];
                    const leftClass = activeCatIdx !== -1 ? pointerLefts[activeCatIdx] : "";
                    
                    return (
                      <div key={chunkIdx} className="space-y-3.5">
                        <div className="grid grid-cols-4 gap-3">
                          {chunk.map((c: any) => {
                            const cId = getEntityId(c);
                            return (
                            <button
                              key={cId}
                              type="button"
                              onClick={() => { setCategoryId(cId); setSubcategoryId(""); }}
                              className={`flex flex-col items-center justify-center p-3 rounded-2xl border transition-all ${
                                categoryId === cId 
                                  ? 'bg-accent/40 shadow-sm' 
                                  : 'bg-card/30 border-border/80 hover:bg-card/50'
                              }`}
                              style={categoryId === cId ? { borderColor: c.color, backgroundColor: `${c.color}15` } : {}}
                            >
                              <div 
                                className={`w-10 h-10 flex items-center justify-center mb-1.5 transition-all duration-300 ${pillRoundness}`}
                                style={{ 
                                  backgroundColor: categoryId === cId ? `${c.color}22` : `${c.color}0d`,
                                }}
                              >
                                <span 
                                  className="material-symbols-outlined text-lg transition-colors duration-200" 
                                  style={{ color: c.color }}
                                >
                                  {c.icon}
                                </span>
                              </div>
                              <span className="text-[10px] truncate w-full text-center text-muted-foreground font-semibold">{c.name}</span>
                            </button>
                          )})}
                        </div>

                        {activeCat && activeCat.subcategories?.length > 0 && (
                          <div className="relative bg-muted border border-border rounded-[20px] p-4 animate-in fade-in slide-in-from-top-2 duration-300 space-y-2.5 mt-2">
                            {/* Triangle pointing to selected category */}
                            <div 
                              className={`absolute top-0 -translate-y-[6.5px] -translate-x-1/2 w-3 h-3 rotate-45 border-t border-l border-border bg-muted ${leftClass}`}
                            />
                            <label className="block font-medium text-[10px] text-muted-foreground uppercase tracking-widest">
                              Sub-Category
                            </label>
                            <div className="flex flex-wrap gap-2">
                              {activeCat.subcategories.map((sub: any) => {
                                const subId = getEntityId(sub);
                                return (
                                <button
                                  key={subId}
                                  type="button"
                                  onClick={() => setSubcategoryId(subId)}
                                  className={`px-3.5 py-1.5 text-xs font-bold transition-all border ${pillRoundness} ${
                                    subcategoryId === subId 
                                      ? 'bg-primary text-black border-primary' 
                                      : 'bg-background dark:bg-zinc-800/60 text-muted-foreground hover:text-foreground border-border/40'
                                  }`}
                                >
                                  {sub.name}
                                </button>
                              )})}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>

          <div className="group relative">
            <label className="block font-medium text-xs text-muted-foreground mb-3 tracking-widest uppercase">Description (Optional)</label>
            <input
              className="w-full h-14 px-6 bg-accent rounded-xl border-none ring-1 ring-border focus:ring-primary focus:bg-secondary outline-none transition-all duration-300 text-foreground placeholder-muted-foreground/50"
              placeholder="E.g., Dinner with friends"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="group relative">
            <label className="block font-medium text-xs text-muted-foreground mb-3 tracking-widest uppercase">Date</label>
            <input
              className="w-full h-14 px-6 bg-accent rounded-xl border-none ring-1 ring-border focus:ring-primary focus:bg-secondary outline-none transition-all duration-300 text-foreground placeholder-muted-foreground/50"
              type="datetime-local"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          {/* Payment Mode */}
          <div className="group relative space-y-3">
            <label className="block font-medium text-xs text-muted-foreground uppercase">
              Payment Mode
            </label>
            {isLoadingPayModes ? (
              <div className="h-10 flex items-center justify-center bg-card/50 rounded-xl"><Loader2 className="animate-spin text-muted-foreground w-4 h-4" /></div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {paymentModes.map((mode: any) => (
                  <button
                    key={getEntityId(mode)}
                    type="button"
                    onClick={() => {
                      setPaymentMode(mode.name);
                      setSubPaymentMode("");
                    }}
                    className={`px-4 py-2 text-[11px] font-bold uppercase transition-all cursor-pointer ${pillRoundness} ${
                      paymentMode === mode.name 
                        ? 'bg-foreground text-background shadow-sm' 
                        : 'bg-accent/50 text-muted-foreground hover:bg-accent hover:text-foreground'
                    }`}
                  >
                    {mode.name}
                  </button>
                ))}
              </div>
            )}

            {/* Sub-Payment Mode Selector */}
            {paymentModes.find((m: any) => m.name === paymentMode)?.subPaymentModes?.length > 0 && (
              <div className="group relative pt-1 animate-in fade-in slide-in-from-top-4 duration-300">
                <label className="block font-medium text-[10px] text-muted-foreground uppercase mb-2">
                  Sub Payment Mode
                </label>
                <div className="flex flex-wrap gap-2">
                  {paymentModes.find((m: any) => m.name === paymentMode)?.subPaymentModes.map((sub: any) => (
                    <button
                      key={getEntityId(sub)}
                      type="button"
                      onClick={() => setSubPaymentMode(sub.name)}
                      className={`px-3 py-1.5 text-[10px] font-bold uppercase transition-all cursor-pointer ${pillRoundness} ${
                        subPaymentMode === sub.name 
                          ? 'bg-primary text-black shadow-sm' 
                          : 'bg-accent/50 text-muted-foreground hover:bg-accent hover:text-foreground'
                      }`}
                    >
                      {sub.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="group relative pt-4 pb-2 border-t border-border mt-6">
             <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <div className={`p-2 ${pillRoundness} ${isFetchingLocation ? 'bg-primary/20 text-primary animate-pulse' : locationObj ? 'bg-primary/10 text-primary' : 'bg-accent text-muted-foreground'}`}>
                  {isFetchingLocation ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4"/>}
                </div>
                <div className="flex-1">
                   <p className="font-semibold text-foreground text-xs uppercase tracking-widest flex items-center justify-between">
                      Device Location
                      {locationObj && <span className="text-[10px] text-muted-foreground font-mono bg-accent px-1.5 py-0.5 rounded opacity-50">{locationObj.lat.toFixed(2)}, {locationObj.lng.toFixed(2)}</span>}
                   </p>
                   <p className="text-[11px] truncate mt-0.5">
                     {isFetchingLocation ? "Acquiring GPS fix..." : locationObj ? locationObj.address : "Location access denied or unavailable"}
                   </p>
                </div>
             </div>
          </div>
        </div>

        <button
          disabled={isSaving}
          className="w-full flex items-center justify-center gap-2 h-16 mt-8 bg-primary text-primary-foreground font-heading font-bold text-lg rounded-xl shadow-[0_12px_24px_-8px_var(--tw-shadow-color)] [--tw-shadow-color:color-mix(in_srgb,var(--color-primary)_40%,transparent)] hover:opacity-90 active:scale-95 transition-all duration-200 disabled:opacity-50 disabled:active:scale-100"
        >
          {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          Update Changes
        </button>
      </form>
    </div>
  );
}

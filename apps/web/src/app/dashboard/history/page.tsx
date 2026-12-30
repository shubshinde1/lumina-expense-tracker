'use client';

import { Loader2, Trash2, Edit2, SearchX, MapPin, Banknote, QrCode, Building2, CreditCard, Search, X, Download, CheckSquare, Square, SlidersHorizontal } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useThemeStore } from "@/stores/useThemeStore";
import { usePrivacyStore } from "@/stores/usePrivacyStore";
import { formatDateIST, formatTimeIST, getDateKeyIST, getTodayIST, getYesterdayIST } from "@/lib/dateUtils";
import HorizontalDateSelector from "@/components/HorizontalDateSelector";
import { usePaginatedTransactions, useLiveTable, deleteLocalEntity, updateLocalEntity, OfflineBadge } from "@/hooks/useLocalDB";
import { luminaDB } from "@/lib/db";
import { useHeaderStore } from "@/stores/useHeaderStore";
import { getEntityId } from "@/lib/entityUtils";
import { exportTransactionsToCSV, exportTransactionsToExcel } from "@/lib/exportUtils";
import { hapticLight, hapticSuccess } from "@/lib/haptics";
import { HistorySkeleton } from "@/components/Skeletons";

function groupByDate(transactions: any[]) {
  const groupsMap = new Map<string, any[]>();
  
  // Purely sort descending (newest first completely)
  const sortedTransactions = [...transactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const todayStr = getTodayIST();
  const yesterdayStr = getYesterdayIST();

  sortedTransactions.forEach((tx) => {
    const txGroupDate = getDateKeyIST(tx.date);
    
    let label: string;
    if (txGroupDate === todayStr) label = 'Today';
    else if (txGroupDate === yesterdayStr) label = 'Yesterday';
    else label = formatDateIST(tx.date, { day: 'numeric', month: 'long', year: 'numeric' });

    if (!groupsMap.has(label)) groupsMap.set(label, []);
    groupsMap.get(label)!.push(tx);
  });
  
  return Array.from(groupsMap.entries()).map(([dateLabel, txs]) => ({ dateLabel, txs }));
}

export default function HistoryPage() {
  const router = useRouter();
  const { radius } = useThemeStore();
  const { masked } = usePrivacyStore();
  const pillRoundness = radius === 0 ? "rounded-none" : "rounded-full";
  
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'week' | 'month' | 'quarter' | 'custom' | 'exact_date'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [paymentModeFilter, setPaymentModeFilter] = useState<string>('');
  const [syncStatusFilter, setSyncStatusFilter] = useState<'all' | 'pending' | 'failed' | 'synced'>('all');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  // Multi-select bulk edit state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCategoryValue, setBulkCategoryValue] = useState('');
  const [bulkModeValue, setBulkModeValue] = useState('');

  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [isExportDropdownOpen, setIsExportDropdownOpen] = useState(false);
  const exportDropdownRef = useRef<HTMLDivElement>(null);

  // Search input debouncer
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(event.target as Node)) {
        setIsExportDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Reset page on filter changes
  useEffect(() => {
    setPage(1);
  }, [filter, timeFilter, selectedDate, customStart, customEnd, debouncedSearch, categoryFilter, paymentModeFilter, syncStatusFilter, sortBy]);

  const PAGE_SIZE = 15;
  const {
    items: paginatedTransactions,
    totalCount,
    totalBalance,
    hasMore,
    loading: txLoading,
  } = usePaginatedTransactions({
    type: filter,
    timeFilter,
    selectedDate,
    customStart,
    customEnd,
    search: debouncedSearch,
    categoryId: categoryFilter,
    paymentMode: paymentModeFilter,
    syncStatus: syncStatusFilter,
    sortBy,
    limit: page * PAGE_SIZE,
    offset: 0,
  });
  const { items: categories, loading: catLoading } = useLiveTable('categories');
  const { items: paymentModes = [] } = useLiveTable('payment_modes');
  const isLoading = txLoading || catLoading;

  const { setExtraTitle } = useHeaderStore();

  useEffect(() => {
    const formattedBalance = masked
      ? '₹••••'
      : `${totalBalance >= 0 ? '+' : ''}₹${Math.abs(totalBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    setExtraTitle(` | ${totalCount} transactions | ${formattedBalance}`);
    return () => {
      setExtraTitle('');
    };
  }, [totalCount, totalBalance, masked, setExtraTitle]);

  const mappedTransactions = paginatedTransactions.map(tx => {
    const catRef = tx.category;
    let matchedCategory = null;
    if (typeof catRef === 'string') {
      matchedCategory = (categories || []).find((c: any) => c.id === catRef || c.server_id === catRef || c._id === catRef);
    } else if (typeof catRef === 'object' && catRef !== null) {
      matchedCategory = {
        id: getEntityId(catRef),
        server_id: getEntityId(catRef),
        name: catRef.name,
        icon: catRef.icon,
        color: catRef.color,
        subcategories: catRef.subcategories || []
      };
    }
    return {
      ...tx,
      category: matchedCategory || { name: 'Uncategorized', icon: 'wallet', color: '#9a9daa' }
    };
  });

  const grouped = groupByDate(mappedTransactions);

  // Scroll handler for Infinite Scroll
  useEffect(() => {
    const handleScroll = (e: Event) => {
      const target = e.target as HTMLElement | Document;
      if (!target) return;

      let scrollTop = 0;
      let scrollHeight = 0;
      let clientHeight = 0;

      if (target instanceof Document) {
        scrollTop = window.scrollY || document.documentElement.scrollTop;
        scrollHeight = document.documentElement.scrollHeight;
        clientHeight = window.innerHeight;
      } else {
        scrollTop = target.scrollTop;
        scrollHeight = target.scrollHeight;
        clientHeight = target.clientHeight;
      }

      if (scrollHeight - scrollTop - clientHeight <= 120 && hasMore && !isLoading) {
        setPage(p => p + 1);
      }
    };
    window.addEventListener("scroll", handleScroll, { capture: true });
    return () => window.removeEventListener("scroll", handleScroll, { capture: true });
  }, [hasMore, isLoading]);

  const handleDelete = async (id: string) => {
    try {
      setIsDeleting(true);
      await deleteLocalEntity('transaction', id);
      setDeleteConfirmId(null);
    } catch (err) {
      console.error("Failed to delete transaction:", err);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExport = async (format: 'csv' | 'excel') => {
    try {
      setExporting(true);
      // Fetch full filtered set on-demand only when exporting
      const { items: exportRows } = await luminaDB.queryTransactions({
        type: filter,
        timeFilter,
        selectedDate,
        customStart,
        customEnd,
        search: debouncedSearch,
        categoryId: categoryFilter,
        paymentMode: paymentModeFilter,
        syncStatus: syncStatusFilter,
        sortBy,
        limit: Number.MAX_SAFE_INTEGER,
        offset: 0,
      });
      const list = exportRows.map((tx) => {
        const catRef = tx.category;
        const matchedCategory =
          typeof catRef === 'string'
            ? (categories || []).find((c: any) => getEntityId(c) === catRef || c.server_id === catRef)
            : catRef;
        return {
          ...tx,
          category: matchedCategory || { name: 'Other' },
        };
      });

      if (format === 'csv') {
        exportTransactionsToCSV(list);
      } else {
        exportTransactionsToExcel(list);
      }
    } catch (error) {
      console.error("Export failed", error);
      alert("Export failed: " + error);
    } finally {
      setExporting(false);
    }
  };

  const handleFilterChange = (updater: () => void) => {
    updater();
    setPage(1);
  };

  const toggleSelected = (id: string) => {
    hapticLight();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
    setBulkCategoryValue('');
    setBulkModeValue('');
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      setBulkBusy(true);
      for (const id of selectedIds) {
        await deleteLocalEntity('transaction', id);
      }
      hapticSuccess();
      toast.success(`Deleted ${selectedIds.size} transaction${selectedIds.size > 1 ? 's' : ''}`);
      exitSelectMode();
    } catch {
      toast.error("Bulk delete failed");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkApplyCategory = async (catId: string) => {
    if (!catId || selectedIds.size === 0) return;
    try {
      setBulkBusy(true);
      for (const id of selectedIds) {
        await updateLocalEntity('transaction', id, { category: catId, subcategory: undefined });
      }
      hapticSuccess();
      toast.success(`Updated category for ${selectedIds.size} item${selectedIds.size > 1 ? 's' : ''}`);
      exitSelectMode();
    } catch {
      toast.error("Bulk category update failed");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkApplyMode = async (mode: string) => {
    if (!mode || selectedIds.size === 0) return;
    try {
      setBulkBusy(true);
      for (const id of selectedIds) {
        await updateLocalEntity('transaction', id, { paymentMode: mode, subPaymentMode: undefined });
      }
      hapticSuccess();
      toast.success(`Updated payment mode for ${selectedIds.size} item${selectedIds.size > 1 ? 's' : ''}`);
      exitSelectMode();
    } catch {
      toast.error("Bulk payment mode update failed");
    } finally {
      setBulkBusy(false);
    }
  };

  const activeExtraFilterCount =
    (categoryFilter ? 1 : 0) +
    (paymentModeFilter ? 1 : 0) +
    (syncStatusFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'date_desc' ? 1 : 0);

  if (isLoading) {
    return <HistorySkeleton />;
  }



  return (
    <div className="space-y-3 animate-in fade-in duration-500">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3 w-full">
          {/* Search Input */}
          <div className="relative flex-1 md:flex-none md:w-64">
            <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
              <Search className="w-4 h-4 text-muted-foreground" />
            </div>
            <input 
              type="text" 
              placeholder="Search transactions..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-card border border-border rounded-xl h-[42px] pl-10 pr-10 text-sm focus:outline-none focus:ring-1 focus:ring-primary transition-all shadow-sm placeholder:text-muted-foreground/50"
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-3 flex items-center animate-in fade-in"
              >
                <X className="w-4 h-4 text-muted-foreground hover:text-foreground transition-colors" />
              </button>
            )}
          </div>

          {/* Multi-Select Bulk Edit Toggle */}
          <button
            type="button"
            onClick={() => {
              hapticLight();
              if (selectMode) exitSelectMode();
              else setSelectMode(true);
            }}
            className={`flex items-center gap-1.5 px-3 h-[42px] border rounded-xl text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              selectMode
                ? "bg-primary/15 border-primary/40 text-primary"
                : "bg-card border-border text-muted-foreground hover:text-foreground"
            }`}
            title="Select multiple transactions"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{selectMode ? "Done" : "Select"}</span>
          </button>

          {/* More Filters Toggle */}
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`relative flex items-center gap-1.5 px-3 h-[42px] border rounded-xl text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              showMoreFilters || activeExtraFilterCount > 0
                ? "bg-primary/15 border-primary/40 text-primary"
                : "bg-card border-border text-muted-foreground hover:text-foreground"
            }`}
            title="Filter & Sort"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {activeExtraFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-primary text-black text-[9px] font-black leading-none">
                {activeExtraFilterCount}
              </span>
            )}
          </button>

          {/* Export Dropdown */}
          <div className="relative" ref={exportDropdownRef}>
            <button
              type="button"
              onClick={() => setIsExportDropdownOpen(!isExportDropdownOpen)}
              disabled={exporting || totalCount === 0}
              className="flex items-center gap-1.5 px-3.5 h-[42px] bg-card border border-border rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-accent/40 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
            >
              {exporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> Exporting...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-primary" /> Export
                </>
              )}
            </button>
            {isExportDropdownOpen && (
              <div className="absolute right-0 top-full pt-1.5 z-50 min-w-[125px] animate-in fade-in slide-in-from-top-2 duration-150">
                <div className="bg-[#131315] border border-border rounded-xl shadow-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      handleExport('csv');
                      setIsExportDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 text-xs text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
                  >
                    CSV format
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleExport('excel');
                      setIsExportDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 text-xs text-zinc-400 hover:text-white hover:bg-primary/10 hover:text-primary transition-colors flex items-center gap-1.5 border-t border-border/20 cursor-pointer font-medium"
                  >
                    Excel (.xls)
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Primary Type Filters */}
      <div className="flex gap-1 p-1 bg-card rounded-2xl border border-border w-full">
        {(['all', 'income', 'expense'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`flex-1 px-4 py-2 rounded-xl text-xs font-bold uppercase transition-all ${filter === f
                ? f === 'income' ? 'bg-primary/10 text-primary'
                  : f === 'expense' ? 'bg-destructive/10 text-destructive'
                    : 'bg-accent text-foreground'
                : 'text-muted-foreground hover:text-foreground'
              }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Extra Filter & Sort Panel */}
      {(showMoreFilters || activeExtraFilterCount > 0) && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 p-3 bg-card border border-border rounded-2xl animate-in fade-in duration-200">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg bg-accent/50 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="">All Categories</option>
            {(categories || []).map((c: any) => (
              <option key={getEntityId(c)} value={getEntityId(c)}>{c.name}</option>
            ))}
          </select>

          <select
            value={paymentModeFilter}
            onChange={(e) => setPaymentModeFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg bg-accent/50 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="">All Modes</option>
            {(paymentModes.length > 0 ? paymentModes : [{ name: "UPI" }, { name: "Cash" }, { name: "Credit Card" }, { name: "Debit Card" }, { name: "Net Banking" }]).map((m: any) => (
              <option key={m.id || m._id || m.name} value={m.name}>{m.name}</option>
            ))}
          </select>

          <select
            value={syncStatusFilter}
            onChange={(e) => setSyncStatusFilter(e.target.value as any)}
            className="h-9 px-2.5 rounded-lg bg-accent/50 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="all">All Sync Status</option>
            <option value="pending">Pending Sync</option>
            <option value="failed">Failed Sync</option>
            <option value="synced">Synced Only</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="h-9 px-2.5 rounded-lg bg-accent/50 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="date_desc">Newest First</option>
            <option value="date_asc">Oldest First</option>
            <option value="amount_desc">Highest Amount</option>
            <option value="amount_asc">Lowest Amount</option>
          </select>

          {activeExtraFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('');
                setPaymentModeFilter('');
                setSyncStatusFilter('all');
                setSortBy('date_desc');
              }}
              className="col-span-2 md:col-span-4 text-[10px] font-bold uppercase tracking-wider text-primary hover:underline text-right"
            >
              Reset extra filters
            </button>
          )}
        </div>
      )}
      
      {/* Time Filters */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar whitespace-nowrap pb-1">
        {(['all', 'week', 'month', 'quarter', 'custom'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setTimeFilter(f)}
            className={`px-3 py-1.5 border text-[10px] font-bold uppercase transition-all shrink-0 ${pillRoundness} ${timeFilter === f ? 'bg-primary/20 text-primary border-primary/30' : 'bg-card text-muted-foreground/70 border-border hover:bg-accent'}`}
          >
            {f === 'all' ? 'All Time' : f === 'week' ? 'Past 7 Days' : f === 'month' ? 'This Month' : f === 'quarter' ? 'Past 3 Months' : 'Custom'}
          </button>
        ))}
      </div>

      {/* Date Selector - Standards Cross-Page Component */}
      <div className="animate-in fade-in duration-300">
        <HorizontalDateSelector 
          selectedDate={selectedDate} 
          onDateChange={(d) => {
            setSelectedDate(d);
            setTimeFilter('exact_date');
          }} 
        />
      </div>
      
      {/* Custom Date Inputs */}
      {timeFilter === 'custom' && (
        <div className="flex items-center gap-3 p-3 bg-accent rounded-xl animate-in fade-in duration-300">
           <div className="flex-1">
             <label className="text-[10px] uppercase text-muted-foreground mb-1 block">Start Date</label>
             <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)} className="w-full bg-card rounded-lg border-border text-xs py-2 px-3 focus:outline-none focus:ring-1 focus:ring-primary" />
           </div>
           <div className="flex-1">
             <label className="text-[10px] uppercase text-muted-foreground mb-1 block">End Date</label>
             <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)} className="w-full bg-card rounded-lg border-border text-xs py-2 px-3 focus:outline-none focus:ring-1 focus:ring-primary" />
           </div>
        </div>
      )}

      {/* Summary strip moved to main header */}

      {/* Grouped or Sorted Transactions */}
      {totalCount === 0 ? (
        <div className="text-center py-16 flex flex-col items-center gap-3">
          <SearchX className="w-10 h-10 text-muted-foreground/30" />
          <p className="text-sm font-medium text-muted-foreground">No transactions found</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortBy === 'date_desc' ? (
            grouped.map(({ dateLabel, txs }) => (
              <div key={dateLabel}>
                <p className="text-[11px] font-bold uppercase text-muted-foreground mb-2 px-1">{dateLabel}</p>
                <div className="bg-card rounded-[24px] overflow-hidden border border-border/80 dark:border-zinc-800/40 shadow-sm">
                  {txs.map((tx: any) => {
                    const txId = getEntityId(tx);
                    const subCategoryName = tx.subcategory && tx.category?.subcategories 
                      ? tx.category.subcategories.find((s: any) => getEntityId(s) === tx.subcategory)?.name 
                      : null;

                    return (
                      <SwipeableTxCard 
                        key={txId} 
                        tx={tx} 
                        masked={masked}
                        selectMode={selectMode}
                        selected={selectedIds.has(txId)}
                        onToggleSelect={() => toggleSelected(txId)}
                        subCategoryName={subCategoryName} 
                        onEdit={() => router.push(`/dashboard/edit?id=${txId}`)}
                        onDelete={() => setDeleteConfirmId(txId)}
                      />
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <div className="bg-card rounded-[24px] overflow-hidden border border-border/80 dark:border-zinc-800/40 shadow-sm">
              {mappedTransactions.map((tx: any) => {
                const txId = getEntityId(tx);
                const subCategoryName = tx.subcategory && tx.category?.subcategories 
                  ? tx.category.subcategories.find((s: any) => getEntityId(s) === tx.subcategory)?.name 
                  : null;

                return (
                  <SwipeableTxCard 
                    key={txId} 
                    tx={tx} 
                    masked={masked}
                    selectMode={selectMode}
                    selected={selectedIds.has(txId)}
                    onToggleSelect={() => toggleSelected(txId)}
                    subCategoryName={subCategoryName} 
                    onEdit={() => router.push(`/dashboard/edit?id=${txId}`)}
                    onDelete={() => setDeleteConfirmId(txId)}
                  />
                );
              })}
            </div>
          )}
          

          {!hasMore && totalCount > 0 && (
            <p className="text-[10px] text-center text-muted-foreground uppercase py-4">End of transaction history</p>
          )}
        </div>
      )}

      {/* Floating Bulk Edit Action Bar */}
      {selectMode && selectedIds.size > 0 && (
        <div className="fixed bottom-24 left-4 right-4 z-[85] max-w-md mx-auto bg-card/95 backdrop-blur-xl border border-primary/30 shadow-2xl rounded-2xl p-3 flex flex-wrap items-center gap-2 animate-in slide-in-from-bottom duration-200">
          <span className="text-xs font-bold text-primary px-2 shrink-0">
            {selectedIds.size} selected
          </span>
          <select
            value={bulkCategoryValue}
            disabled={bulkBusy}
            onChange={(e) => {
              const v = e.target.value;
              setBulkCategoryValue(v);
              handleBulkApplyCategory(v);
            }}
            className="flex-1 min-w-[110px] h-8 px-2 rounded-lg bg-accent border border-border/60 text-[11px] text-foreground"
          >
            <option value="">Set Category…</option>
            {(categories || []).map((c: any) => (
              <option key={getEntityId(c)} value={getEntityId(c)}>{c.name}</option>
            ))}
          </select>
          <select
            value={bulkModeValue}
            disabled={bulkBusy}
            onChange={(e) => {
              const v = e.target.value;
              setBulkModeValue(v);
              handleBulkApplyMode(v);
            }}
            className="flex-1 min-w-[100px] h-8 px-2 rounded-lg bg-accent border border-border/60 text-[11px] text-foreground"
          >
            <option value="">Set Mode…</option>
            {(paymentModes.length > 0 ? paymentModes : [{ name: "UPI" }, { name: "Cash" }, { name: "Credit Card" }, { name: "Debit Card" }]).map((m: any) => (
              <option key={m.id || m._id || m.name} value={m.name}>{m.name}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={handleBulkDelete}
            className="h-8 px-3 rounded-lg bg-destructive text-white text-[11px] font-bold flex items-center gap-1 active:scale-95 disabled:opacity-50"
          >
            {bulkBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
            Delete
          </button>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-card w-full max-w-sm rounded-3xl p-6 border border-border shadow-2xl scale-100 animate-in zoom-in-95 duration-200">
            <div className="w-16 h-16 bg-destructive/10 rounded-full flex items-center justify-center mx-auto mb-4 border border-destructive/20">
               <Trash2 className="w-7 h-7 text-destructive" />
            </div>
            <h3 className="font-heading font-bold text-center text-xl text-foreground mb-2">Delete Transaction?</h3>
            <p className="text-center text-sm text-muted-foreground mb-6">Are you sure you want to completely remove this record? This action is permanent and cannot be undone.</p>
            <div className="flex gap-3">
              <button 
                onClick={() => setDeleteConfirmId(null)} 
                className="flex-1 py-3.5 rounded-xl font-bold text-sm bg-accent text-foreground hover:bg-accent/80 transition-colors"
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button 
                onClick={() => { 
                  if (deleteConfirmId) {
                    handleDelete(deleteConfirmId);
                  }
                }} 
                disabled={isDeleting}
                className="flex-1 py-3.5 rounded-xl font-bold text-sm bg-destructive text-white hover:bg-destructive/90 shadow-[0_8px_16px_-4px_var(--tw-shadow-color)] [--tw-shadow-color:color-mix(in_srgb,var(--color-destructive)_40%,transparent)] transition-all active:scale-95 flex items-center justify-center gap-2"
              >
                {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SwipeableTxCard({ tx, subCategoryName, masked, selectMode, selected, onToggleSelect, onEdit, onDelete }: any) {
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (selectMode) return;
    setStartX(e.touches[0].clientX - dragX);
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (selectMode || !isDragging) return;
    const currentX = e.touches[0].clientX;
    const dx = currentX - startX;
    
    if (dx > 0) setDragX(0);
    else if (dx < -140) setDragX(-140);
    else setDragX(dx);
  };

  const handleTouchEnd = () => {
    if (selectMode) return;
    setIsDragging(false);
    if (dragX < -70) {
      setDragX(-140);
    } else {
      setDragX(0); 
    }
  };

  const handleCardClick = (e: React.MouseEvent) => {
    if (selectMode) {
      e.stopPropagation();
      onToggleSelect();
      return;
    }
    if (dragX === -140) {
      e.stopPropagation();
      setDragX(0);
    }
  };

  return (
    <div className="relative overflow-hidden border-b border-border/40 last:border-b-0 bg-card">
      <div className="absolute inset-y-0 right-0 flex md:hidden items-center justify-end w-[140px]" style={{ zIndex: 0 }}>
        <button 
          onClick={(e) => { e.preventDefault(); onEdit(); }} 
          className="h-full flex-1 flex flex-col items-center justify-center bg-primary/20 hover:bg-primary/30 text-primary transition-colors border-r border-border/10"
        >
           <Edit2 className="w-4 h-4 mb-1" />
           <span className="text-[10px] font-bold uppercase">Edit</span>
        </button>
        <button 
          onClick={(e) => { e.preventDefault(); onDelete(); }} 
          className="h-full flex-1 flex flex-col items-center justify-center bg-destructive/20 hover:bg-destructive/30 text-destructive transition-colors"
        >
           <Trash2 className="w-4 h-4 mb-1" />
           <span className="text-[10px] font-bold uppercase">Delete</span>
        </button>
      </div>
      
      <div 
        onClick={handleCardClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ transform: `translateX(${dragX}px)`, transition: isDragging ? 'none' : 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)' }}
        className="relative z-10 flex items-center justify-between p-4 bg-card group hover:bg-accent/40 md:py-3 cursor-grab active:cursor-grabbing w-full"
      >
        <div className="flex items-center gap-3 flex-1 min-w-0 pointer-events-none md:pointer-events-auto">
          {selectMode && (
            <div className="shrink-0 text-primary">
              {selected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-muted-foreground" />}
            </div>
          )}
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center border shrink-0"
            style={{
              backgroundColor: `${tx.category?.color || '#888'}20`,
              borderColor: `${tx.category?.color || '#888'}40`,
              color: tx.category?.color || '#888'
            }}
          >
            <span className="material-symbols-outlined text-[20px]">{tx.category?.icon || 'wallet'}</span>
          </div>
          <div className="pr-2 flex-1 min-w-0">
            <h4 className="font-semibold text-sm text-foreground leading-tight truncate">{tx.description || tx.category?.name || "Unknown"}</h4>
            <div className="flex flex-col gap-0.5 mt-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate w-full">
                <span className="shrink-0">{tx.category?.name} {subCategoryName && <span className="opacity-70 font-medium tracking-tight">/ {subCategoryName}</span>}</span>
                <span className="w-1 h-1 rounded-full bg-border shrink-0" />
                <span className="shrink-0 font-medium tracking-tight text-muted-foreground/80">{formatTimeIST(tx.date, { hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              {tx.location?.address && (
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground/60 truncate w-full">
                    <MapPin className="w-2.5 h-2.5 shrink-0"/> 
                    <span className="truncate">{tx.location.address}</span>
                  </div>
              )}
            </div>
          </div>
        </div>

        <div className="relative flex items-center shrink-0 pointer-events-none md:pointer-events-auto h-full">
          <div className="flex flex-col items-end transform transition-transform duration-300 md:group-hover:-translate-x-[90px]">
            <p className={`font-bold font-heading text-sm ${tx.type === 'income' ? 'text-primary' : 'text-destructive'}`}>
              {masked
                ? `${tx.type === 'income' ? '+' : '-'}₹•••`
                : `${tx.type === 'income' ? '+' : '-'}₹${tx.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
            </p>
            {(() => {
              const mode = tx.paymentMode || 'UPI';
              let colorClasses = "bg-indigo-500/10 text-indigo-500"; 
              let Icon = QrCode;
              if (mode === 'Cash') { colorClasses = "bg-emerald-500/10 text-emerald-500"; Icon = Banknote; }
              else if (mode === 'Net Banking') { colorClasses = "bg-blue-500/10 text-blue-500"; Icon = Building2; }
              else if (mode === 'Credit Card') { colorClasses = "bg-amber-500/10 text-amber-500"; Icon = CreditCard; }
              else if (mode === 'Debit Card') { colorClasses = "bg-orange-500/10 text-orange-500"; Icon = CreditCard; }

              return (
                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap justify-end">
                  <OfflineBadge status={tx.sync_status} clientMutationId={tx.client_mutation_id} />
                  <div className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full ${colorClasses}`}>
                    <Icon className="w-[10px] h-[10px]" />
                    <span className="text-[9px] uppercase font-bold tracking-widest">
                      {tx.subPaymentMode ? `${mode} (${tx.subPaymentMode})` : mode}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="hidden md:flex absolute right-0 top-1/2 -translate-y-1/2 items-center gap-1 bg-accent rounded-full opacity-0 group-hover:opacity-100 transition-all duration-300 p-1 z-10 pointer-events-none group-hover:pointer-events-auto">
              <button
                onClick={(e) => { e.preventDefault(); onEdit(); }}
                className="w-8 h-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-card flex items-center justify-center transition-all bg-transparent"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={(e) => { e.preventDefault(); onDelete(); }}
                className="w-8 h-8 rounded-full text-muted-foreground flex items-center justify-center hover:bg-destructive hover:text-white transition-all bg-transparent"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
          </div>
        </div>
      </div>
    </div>
  );
}

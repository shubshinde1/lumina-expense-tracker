'use client';

import { useAnalyticsSummary, useMonthComparison, useLiveTable } from "@/hooks/useLocalDB";
import { Loader2, PieChart as PieChartIcon, TrendingUp, TrendingDown, Calendar, Wallet, MapPin, Target, ChevronDown, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { useState, useEffect } from "react";
import { 
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, 
  XAxis, YAxis, AreaChart, Area 
} from "recharts";
import { useThemeStore } from "@/stores/useThemeStore";
import { usePrivacyStore } from "@/stores/usePrivacyStore";
import HorizontalDateSelector from "@/components/HorizontalDateSelector";
import { AnalyticsSkeleton } from "@/components/Skeletons";

export default function AnalyticsPage() {
  const { radius, accentColor } = useThemeStore();
  const { masked } = usePrivacyStore();
  const pillRoundness = radius === 0 ? "rounded-none" : "rounded-full";
  const [timeFilter, setTimeFilter] = useState<'all' | 'week' | 'month' | 'quarter' | 'year' | 'custom' | 'exact_date'>('all');
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const { items: categories, loading: catLoading } = useLiveTable('categories');
  const { summary, loading: summaryLoading } = useAnalyticsSummary({
    timeFilter,
    selectedDate,
    customStart,
    customEnd,
    categories,
  });
  const monthComparison = useMonthComparison(categories);
  const isLoading = summaryLoading || catLoading;

  if (isLoading || !mounted) {
    return <AnalyticsSkeleton />;
  }

  const { totalIncome, totalExpense, netSavings, savingsRate, pieData, timelineData, topLocations } = summary;

  return (
    <div className="space-y-3 animate-in fade-in duration-500 overflow-hidden">

      {/* Time Filters Secondary Bar */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar whitespace-nowrap pb-1">
        {(['all', 'week', 'month', 'year', 'custom'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setTimeFilter(f)}
            className={`px-3 py-1.5 border text-[10px] font-bold uppercase transition-all shrink-0 ${pillRoundness} ${timeFilter === f ? 'bg-primary/20 text-primary border-primary/30' : 'bg-card text-muted-foreground/70 border-border hover:bg-accent'}`}
          >
            {f === 'all' ? 'All Time' : f === 'week' ? 'Past 7 Days' : f === 'month' ? 'This Month' : f === 'year' ? 'This Year' : 'Custom'}
          </button>
        ))}
      </div>

      {/* Modern Date Selection (Standardized) - Always Visible */}
      <section className="animate-in slide-in-from-top-2 fade-in duration-700">
         <HorizontalDateSelector 
          selectedDate={selectedDate} 
          onDateChange={(d) => {
            setSelectedDate(d);
            setTimeFilter('exact_date');
          }} 
         />
      </section>
      
      {/* Custom Date Inputs */}
      {timeFilter === 'custom' && (
        <div className="flex items-center gap-3 p-3 bg-accent rounded-xl animate-in fade-in duration-300">
           <div className="flex-1">
             <label className="text-[10px] uppercase  text-muted-foreground mb-1 block">Start Date</label>
             <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)} className="w-full bg-card rounded-lg border-border text-xs py-2 px-3 focus:outline-none focus:ring-1 focus:ring-primary" />
           </div>
           <div className="flex-1">
             <label className="text-[10px] uppercase  text-muted-foreground mb-1 block">End Date</label>
             <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)} className="w-full bg-card rounded-lg border-border text-xs py-2 px-3 focus:outline-none focus:ring-1 focus:ring-primary" />
           </div>
        </div>
      )}

      {/* Unified Metric Grid Card */}
      <div className="rounded-3xl bg-card border border-border overflow-hidden shadow-sm divide-y divide-border/30 dark:divide-zinc-800/40">
        <div className="grid grid-cols-2 divide-x divide-border/30 dark:divide-zinc-800/40">
          <div className="p-4.5 flex flex-col justify-center bg-card/30">
            <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1 flex items-center gap-1.5"><TrendingUp className="w-3.5 h-3.5 text-primary"/> Income</p>
            <h3 className="font-heading text-lg font-bold text-foreground">{masked ? "₹••••" : `₹${totalIncome.toLocaleString('en-IN')}`}</h3>
          </div>
          <div className="p-4.5 flex flex-col justify-center bg-card/30">
            <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1 flex items-center gap-1.5"><TrendingDown className="w-3.5 h-3.5 text-destructive"/> Expense</p>
            <h3 className="font-heading text-lg font-bold text-foreground">{masked ? "₹••••" : `₹${totalExpense.toLocaleString('en-IN')}`}</h3>
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x divide-border/30 dark:divide-zinc-800/40">
          <div className="p-4.5 flex flex-col justify-center bg-card/30">
            <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1 flex items-center gap-1.5"><Wallet className="w-3.5 h-3.5 text-emerald-400"/> Net Savings</p>
            <h3 className={`font-heading text-lg font-bold ${netSavings >= 0 ? 'text-emerald-400' : 'text-destructive'}`}>{masked ? "₹••••" : `₹${netSavings.toLocaleString('en-IN')}`}</h3>
          </div>
          <div className="p-4.5 flex flex-col justify-center relative overflow-hidden bg-card/30">
            <div className="absolute right-[-10px] bottom-[-10px] opacity-[0.02] text-foreground"><Target className="w-24 h-24"/></div>
            <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1 flex items-center gap-1.5"><Target className="w-3.5 h-3.5 text-cyan-400"/> Savings Rate</p>
            <h3 className="font-heading text-lg font-bold text-foreground">{savingsRate}%</h3>
          </div>
        </div>
      </div>

      {/* Month-over-Month Comparison Card (computed from 2 cached rollup rows) */}
      {monthComparison && (monthComparison.currentExpense > 0 || monthComparison.prevExpense > 0 || monthComparison.currentIncome > 0 || monthComparison.prevIncome > 0) && (
        <section className="w-full rounded-3xl p-5 bg-card border border-border space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Month vs Last Month
            </h3>
            <span className="text-[10px] font-mono text-muted-foreground/70">
              {monthComparison.currentMonthKey} vs {monthComparison.prevMonthKey}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-accent/40 border border-border/40">
              <p className="text-[10px] uppercase font-bold text-muted-foreground mb-1">Spending</p>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-foreground">
                  {masked ? "₹•••" : `₹${monthComparison.currentExpense.toLocaleString('en-IN')}`}
                </span>
                {monthComparison.expenseDeltaPct !== null ? (
                  <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${monthComparison.expenseDeltaPct > 0 ? 'text-destructive' : 'text-primary'}`}>
                    {monthComparison.expenseDeltaPct > 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                    {Math.abs(monthComparison.expenseDeltaPct)}%
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-muted-foreground">New</span>
                )}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-accent/40 border border-border/40">
              <p className="text-[10px] uppercase font-bold text-muted-foreground mb-1">Income</p>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-foreground">
                  {masked ? "₹•••" : `₹${monthComparison.currentIncome.toLocaleString('en-IN')}`}
                </span>
                {monthComparison.incomeDeltaPct !== null ? (
                  <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${monthComparison.incomeDeltaPct >= 0 ? 'text-primary' : 'text-destructive'}`}>
                    {monthComparison.incomeDeltaPct >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                    {Math.abs(monthComparison.incomeDeltaPct)}%
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-muted-foreground">New</span>
                )}
              </div>
            </div>
          </div>
          {monthComparison.categoryChanges.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {monthComparison.categoryChanges.map((cat) => (
                <div key={cat.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/50 border border-border/40 text-[10px] font-semibold text-foreground">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cat.color }} />
                  <span>{cat.name}</span>
                  {cat.deltaPct !== null ? (
                    <span className={cat.deltaPct > 0 ? 'text-destructive font-bold' : 'text-primary font-bold'}>
                      {cat.deltaPct > 0 ? `↑ ${cat.deltaPct}%` : `↓ ${Math.abs(cat.deltaPct)}%`}
                    </span>
                  ) : (
                    <span className="text-muted-foreground font-bold">New</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Cash Flow Timeline */}
      {timelineData.length > 0 && (
         <section className="w-full py-2 px-1">
          <h3 className="font-heading text-xs font-bold text-muted-foreground uppercase tracking-widest mb-5 flex items-center gap-2 px-1"><Calendar className="w-4 h-4 text-primary"/> Cash Flow Trend</h3>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timelineData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorIncome" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorExpense" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-destructive)" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="var(--color-destructive)" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis dataKey="name" stroke="#acaaad" tick={{ fill: '#acaaad', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={20} />
                <YAxis stroke="#acaaad" tick={{ fill: '#acaaad', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(val) => `₹${val / 1000}k`} />
                <RechartsTooltip contentStyle={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)', borderRadius: '12px', fontSize: 12 }} />
                <Area type="monotone" dataKey="income" stroke="var(--color-primary)" fillOpacity={1} fill="url(#colorIncome)" strokeWidth={2} />
                <Area type="monotone" dataKey="expense" stroke="var(--color-destructive)" fillOpacity={1} fill="url(#colorExpense)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Expenses by Category */}
        <section className="w-full rounded-3xl p-5 bg-card border border-border">
          <h3 className="font-heading text-sm font-bold text-foreground mb-2 flex items-center gap-2"><PieChartIcon className="w-4 h-4 text-primary"/> Spending by Category</h3>
          <div className="h-56 w-full relative">
            {pieData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={50} outerRadius={70} paddingAngle={4} dataKey="value" stroke="none">
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Amount']} contentStyle={{ backgroundColor: 'var(--color-card)', borderRadius: '12px', border: '1px solid var(--color-border)', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs uppercase ">No expenses</div>
            )}
          </div>
          
          <div className="flex flex-col gap-2 mt-2 max-h-80 overflow-y-auto pr-2 custom-scrollbar">
            {(() => {
              const totalExpenseValue = pieData.reduce((sum, entry) => sum + entry.value, 0);
              return pieData.map((entry, index) => {
                const isExpanded = expandedCategory === entry.name;
                const percentage = totalExpenseValue > 0 ? Math.round((entry.value / totalExpenseValue) * 100) : 0;
                
                return (
                  <div key={index} className="flex flex-col">
                    <button 
                      onClick={() => setExpandedCategory(isExpanded ? null : entry.name)}
                      className="flex flex-col w-full hover:bg-accent/40 p-2.5 rounded-xl transition-all duration-200 group/item text-left gap-2"
                    >
                      <div className="flex items-center gap-3 w-full">
                        <div className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm" style={{ backgroundColor: entry.color }}></div>
                        <span className="text-xs font-semibold text-foreground flex-1 truncate">{entry.name}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs font-bold font-mono text-foreground/95">{masked ? "₹•••" : `₹${entry.value.toLocaleString('en-IN', {maximumFractionDigits: 0})}`}</span>
                          <span className="text-[10px] text-muted-foreground font-black">({percentage}%)</span>
                          <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground/50 transition-transform duration-300 ${isExpanded ? 'rotate-180 text-primary' : ''}`} />
                        </div>
                      </div>
                      <div className="w-full h-1 bg-accent/60 rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${percentage}%`, backgroundColor: entry.color }} />
                      </div>
                    </button>
                    
                    {isExpanded && (
                      <div className="pl-8 pr-2 py-2 flex flex-col gap-2 border-l-2 ml-1.5 border-primary/20 animate-in slide-in-from-top-1 duration-300">
                        {Object.entries(entry.subcategories)
                          .sort((a, b) => b[1] - a[1])
                          .map(([subName, subVal]) => (
                          <div key={subName} className="flex justify-between items-center group/sub">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">{subName}</span>
                            <span className="text-[11px] font-mono font-medium text-foreground/70 group-hover/sub:text-primary transition-colors">
                              {masked ? "₹•••" : `₹${subVal.toLocaleString('en-IN', {maximumFractionDigits: 0})}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        </section>

        {/* Top Spending Locations */}
        {topLocations.length > 0 && (
          <section className="w-full rounded-3xl p-5 bg-card border border-border">
            <h3 className="font-heading text-sm font-bold text-foreground mb-4 flex items-center gap-2"><MapPin className="w-4 h-4 text-primary"/> Top Spending Locations</h3>
            <div className="space-y-4 pt-2">
              {topLocations.map((loc, i) => (
                <div key={i}>
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="text-xs text-foreground truncate max-w-[70%]">{loc.name}</span>
                    <span className="text-[11px] font-bold text-muted-foreground font-mono">{masked ? "₹•••" : `₹${loc.amount.toLocaleString('en-IN', {maximumFractionDigits: 0})}`}</span>
                  </div>
                  <div className="w-full h-1.5 bg-accent rounded-full overflow-hidden">
                     <div className="h-full rounded-full" style={{ width: `${(loc.amount / topLocations[0].amount) * 100}%`, backgroundColor: accentColor }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

    </div>
  );
}

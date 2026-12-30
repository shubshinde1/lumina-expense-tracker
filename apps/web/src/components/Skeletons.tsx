export function DashboardSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="py-2 px-1 space-y-4">
        <div className="h-3 w-28 rounded bg-muted/60" />
        <div className="h-12 w-56 rounded-xl bg-muted/60" />
        <div className="grid grid-cols-2 gap-4 pt-2">
          <div className="h-24 rounded-3xl bg-muted/40 border border-border/30" />
          <div className="h-24 rounded-3xl bg-muted/40 border border-border/30" />
        </div>
      </div>
      <div className="flex gap-2 overflow-hidden">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-8 w-24 rounded-full bg-muted/40 shrink-0" />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-3xl bg-card border border-border/50" />
        ))}
      </div>
      <div className="space-y-2 pt-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 rounded-2xl bg-card/60 border border-border/30" />
        ))}
      </div>
    </div>
  );
}

export function HistorySkeleton() {
  return (
    <div className="space-y-3 animate-pulse">
      <div className="h-[42px] rounded-xl bg-card border border-border/50" />
      <div className="h-10 rounded-2xl bg-card border border-border/50" />
      <div className="flex gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-7 w-20 rounded-full bg-card border border-border/50" />
        ))}
      </div>
      <div className="rounded-[24px] overflow-hidden border border-border/50 bg-card divide-y divide-border/30">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-18 p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-muted/50" />
              <div className="space-y-2">
                <div className="h-3.5 w-32 rounded bg-muted/50" />
                <div className="h-2.5 w-24 rounded bg-muted/40" />
              </div>
            </div>
            <div className="h-4 w-16 rounded bg-muted/50" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="flex gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-7 w-20 rounded-full bg-card border border-border/50" />
        ))}
      </div>
      <div className="h-36 rounded-3xl bg-card border border-border/50" />
      <div className="h-28 rounded-3xl bg-card border border-border/50" />
      <div className="h-48 rounded-3xl bg-card border border-border/50" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="h-64 rounded-3xl bg-card border border-border/50" />
        <div className="h-64 rounded-3xl bg-card border border-border/50" />
      </div>
    </div>
  );
}

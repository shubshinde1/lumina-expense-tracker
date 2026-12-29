"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Home, PieChart, PlusCircle, LayoutList, ArrowDownRight, ArrowUpRight, User, Mic } from "lucide-react";
import React, { useState, useEffect, useRef, cloneElement } from "react";
import { useThemeStore } from "@/stores/useThemeStore";

export default function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { radius } = useThemeStore();
  const fabRoundnessClass = radius === 0 ? "rounded-none" : "rounded-full";

  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const [isHolding, setIsHolding] = useState(false);
  const [dragSelection, setDragSelection] = useState<"expense" | "income" | "voice" | null>(null);
  const handledByTouchRef = useRef(false);

  const [isFabAnimating, setIsFabAnimating] = useState(false);
  const fabTimerRef = useRef<NodeJS.Timeout | null>(null);

  const triggerFabAnimation = () => {
    if (fabTimerRef.current) clearTimeout(fabTimerRef.current);
    setIsFabAnimating(true);
    fabTimerRef.current = setTimeout(() => setIsFabAnimating(false), 500);
  };

  useEffect(() => {
    return () => {
      if (fabTimerRef.current) clearTimeout(fabTimerRef.current);
    };
  }, []);

  useEffect(() => {
    router.prefetch("/dashboard/add");
    router.prefetch("/dashboard/edit");
    router.prefetch("/dashboard/analytics");
    router.prefetch("/dashboard/history");
    router.prefetch("/dashboard/categories");
    router.prefetch("/dashboard/payment-modes");
    router.prefetch("/dashboard/settings");
  }, [router]);

  const handleTouchStart = (e: React.TouchEvent) => {
    handledByTouchRef.current = false;
    setTouchStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
    setIsHolding(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStart || !isHolding) return;
    const dx = e.touches[0].clientX - touchStart.x;
    const dy = e.touches[0].clientY - touchStart.y;

    if (dy < -30) {
      if (dx < -30) setDragSelection("expense");
      else if (dx > 30) setDragSelection("income");
      else setDragSelection("voice");
    } else {
      setDragSelection(null);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    setIsHolding(false);
    handledByTouchRef.current = true;

    if (dragSelection === "expense") {
      router.push("/dashboard/add?type=expense");
    } else if (dragSelection === "income") {
      router.push("/dashboard/add?type=income");
    } else if (dragSelection === "voice") {
      router.push("/dashboard/add?voice=true");
    } else if (touchStart) {
      const totalDx = Math.abs(e.changedTouches[0].clientX - touchStart.x);
      const totalDy = Math.abs(e.changedTouches[0].clientY - touchStart.y);
      if (totalDx < 10 && totalDy < 10) {
        triggerFabAnimation();
        router.push("/dashboard/add");
      }
    }

    setDragSelection(null);
    setTouchStart(null);
    setTimeout(() => {
      handledByTouchRef.current = false;
    }, 350);
  };

  return (
    <nav className="fixed bottom-0 left-0 right-0 h-20 bg-card/80 backdrop-blur-xl border-t border-border z-50 px-6 pb-safe">
      <ul className="flex items-center justify-between h-full max-w-md mx-auto relative cursor-default">
        <NavItem
          href="/dashboard"
          icon={<Home />}
          label="Home"
          active={pathname === "/dashboard" || pathname === "/dashboard/"}
        />
        <NavItem
          href="/dashboard/analytics"
          icon={<PieChart />}
          label="Analytics"
          active={pathname.startsWith("/dashboard/analytics")}
        />

        <li className="relative -top-6 group z-50">
          <div
            className={`absolute bottom-full left-1/2 -translate-x-1/2 pb-3 flex items-center gap-4 transition-all duration-300 pointer-events-none translate-y-4 ${
              isHolding
                ? "opacity-100 translate-y-0 pointer-events-auto"
                : "opacity-0 group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto"
            } z-10`}
          >
            <div
              onClick={() => router.push("/dashboard/add?type=expense")}
              className={`flex flex-col items-center gap-1.5 transition-transform cursor-pointer ${
                dragSelection === "expense" ? "scale-115 -translate-y-1" : "scale-100"
              }`}
            >
              <div
                className={`w-11 h-11 flex items-center justify-center shadow-lg transition-colors ${fabRoundnessClass} ${
                  dragSelection === "expense" ? "bg-red-500 shadow-red-500/50" : "bg-destructive"
                }`}
              >
                <ArrowUpRight className="w-5 h-5 text-white" strokeWidth={3} />
              </div>
              <span
                className={`text-[9px] font-black uppercase tracking-wider bg-[#131315]/90 border border-zinc-800 px-2 py-0.5 rounded-lg backdrop-blur ${
                  dragSelection === "expense" ? "text-red-500 border-red-500/30" : "text-destructive/80"
                }`}
              >
                Expense
              </span>
            </div>

            <div
              onClick={() => router.push("/dashboard/add?voice=true")}
              className={`flex flex-col items-center gap-1.5 transition-transform cursor-pointer ${
                dragSelection === "voice" ? "scale-115 -translate-y-1" : "scale-100"
              }`}
            >
              <div
                className={`w-11 h-11 flex items-center justify-center shadow-lg transition-colors ${fabRoundnessClass} ${
                  dragSelection === "voice" ? "bg-emerald-500 shadow-emerald-500/50" : "bg-emerald-600"
                }`}
              >
                <Mic className="w-5 h-5 text-white animate-pulse" strokeWidth={2.5} />
              </div>
              <span
                className={`text-[9px] font-black uppercase tracking-wider bg-[#131315]/90 border border-zinc-800 px-2 py-0.5 rounded-lg backdrop-blur ${
                  dragSelection === "voice" ? "text-emerald-500 border-emerald-500/30" : "text-emerald-500/80"
                }`}
              >
                Dictate
              </span>
            </div>

            <div
              onClick={() => router.push("/dashboard/add?type=income")}
              className={`flex flex-col items-center gap-1.5 transition-transform cursor-pointer ${
                dragSelection === "income" ? "scale-115 -translate-y-1" : "scale-100"
              }`}
            >
              <div
                className={`w-11 h-11 flex items-center justify-center shadow-lg transition-colors ${fabRoundnessClass} ${
                  dragSelection === "income" ? "bg-[#1fc46a] shadow-[#1fc46a]/50" : "bg-primary"
                }`}
              >
                <ArrowDownRight className="w-5 h-5 text-black" strokeWidth={3} />
              </div>
              <span
                className={`text-[9px] font-black uppercase tracking-wider bg-[#131315]/90 border border-zinc-800 px-2 py-0.5 rounded-lg backdrop-blur ${
                  dragSelection === "income" ? "text-[#1fc46a] border-primary/30" : "text-primary/80"
                }`}
              >
                Income
              </span>
            </div>
          </div>

          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onClick={() => {
              if (handledByTouchRef.current) return;
              triggerFabAnimation();
              if (!isHolding) router.push("/dashboard/add");
            }}
            className="flex flex-col items-center cursor-pointer select-none touch-none"
          >
            <div
              className={`flex items-center justify-center w-14 h-14 transition-all border-[4px] border-background relative z-20 ${fabRoundnessClass} ${
                isHolding
                  ? "bg-[#0e0e10] scale-95 border-primary/50 text-white shadow-[0_0_30px] shadow-primary/30"
                  : "bg-primary text-primary-foreground shadow-[0_8px_16px_-4px] shadow-primary/30"
              }`}
            >
              <PlusCircle
                className={`w-6 h-6 transition-transform duration-300 ${
                  isHolding ? "rotate-45 text-white/50" : ""
                } ${isFabAnimating ? "animate-fab-spin-pop" : ""}`}
                strokeWidth={2.5}
              />
              {dragSelection && (
                <div
                  className={`absolute inset-0 border-2 border-primary animate-ping opacity-50 pointer-events-none ${fabRoundnessClass}`}
                />
              )}
            </div>
          </div>
        </li>

        <NavItem
          href="/dashboard/history"
          icon={<LayoutList />}
          label="History"
          active={pathname.startsWith("/dashboard/history") || pathname.startsWith("/dashboard/edit")}
        />
        <NavItem
          href="/dashboard/settings"
          icon={<User />}
          label="Profile"
          active={pathname.startsWith("/dashboard/settings")}
        />
      </ul>
    </nav>
  );
}

function NavItem({
  href,
  icon,
  label,
  active,
  badgeCount,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  active: boolean;
  badgeCount?: number;
}) {
  const [isAnimating, setIsAnimating] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const triggerAnimation = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setIsAnimating(true);
    timerRef.current = setTimeout(() => setIsAnimating(false), 500);
  };

  useEffect(() => {
    if (active) triggerAnimation();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [active]);

  return (
    <li>
      <Link
        href={href}
        onClick={triggerAnimation}
        className="flex flex-col items-center justify-center space-y-1 w-12 group transition-all relative"
      >
        <div
          className={`relative w-5 h-5 transition-colors ${
            active ? "text-primary" : "text-muted-foreground group-hover:text-primary"
          } ${isAnimating ? "animate-tab-squish" : ""}`}
        >
          {cloneElement(icon as React.ReactElement<any>, { className: "w-5 h-5" })}
          {cloneElement(icon as React.ReactElement<any>, {
            className: "w-5 h-5 absolute inset-0 transition-all duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
            fill: "currentColor",
            style: {
              clipPath: active ? "inset(0% 0 0 0)" : "inset(100% 0 0 0)",
            },
          })}
        </div>
        {badgeCount !== undefined && badgeCount > 0 && (
          <span className="absolute -top-1.5 -right-1 px-1.5 py-0.5 rounded-full bg-primary text-black font-heading font-black text-[8px] flex items-center justify-center border border-card shadow-[0_2px_8px] shadow-primary/30">
            {badgeCount}
          </span>
        )}
        <span
          className={`text-[10px] font-bold transition-colors ${
            active ? "text-primary" : "text-muted-foreground/50 group-hover:text-primary"
          }`}
        >
          {label}
        </span>
      </Link>
    </li>
  );
}

"use client";

import React, { useEffect, useState, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import BottomNav from "@/components/BottomNav";
import Link from "next/link";
import { Bell, Loader2, ArrowLeft } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import { toast } from "sonner";
import { useHeaderStore } from "@/stores/useHeaderStore";
import { useNotificationAlerts } from "@/hooks/useNotifications";
import { isCapacitorNative } from "@/lib/entityUtils";
import { syncEngine } from "@/lib/syncEngine";
import { luminaDB } from "@/lib/db";

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const authReady = useAuthStore((s) => s.authReady);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);
  const [isMounted, setIsMounted] = useState(false);
  const { extraTitle } = useHeaderStore();

  // Single centralized notification polling & alert listener for the entire dashboard
  const { unreadCount } = useNotificationAlerts();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Restore short-lived in-memory access token via HttpOnly refresh cookie on mount
  useEffect(() => {
    if (!isMounted) return;
    bootstrapSession().catch(() => {});
  }, [isMounted, bootstrapSession]);

  // Route guard: redirect unauthenticated users before rendering or syncing protected views
  useEffect(() => {
    if (isMounted && authReady && !user) {
      router.replace("/");
    }
  }, [isMounted, authReady, user, router]);

  // Bootstrap unified local database scope & sync once authenticated
  useEffect(() => {
    if (!isMounted || !authReady || !user?._id) return;
    let active = true;
    (async () => {
      await luminaDB.ensureUserScope(user._id);
      if (active && accessToken) {
        syncEngine.sync().catch((err) => console.error("Initial layout sync failed:", err));
      }
    })();
    return () => {
      active = false;
    };
  }, [isMounted, authReady, user?._id, accessToken]);

  // Pull-to-refresh state
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isActivelyPulling, setIsActivelyPulling] = useState(false);
  const touchStartY = useRef(0);
  const isPulling = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isRefreshing) return;
    const scrollTop = scrollContainerRef.current?.scrollTop || 0;
    if (scrollTop === 0) {
      touchStartY.current = e.touches[0].clientY;
      isPulling.current = true;
      setIsActivelyPulling(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const scrollTop = scrollContainerRef.current?.scrollTop || 0;
    if (scrollTop === 0 && isPulling.current) {
      const diff = e.touches[0].clientY - touchStartY.current;
      if (diff > 0) {
        setPullDistance(Math.min(diff * 0.45, 80));
        if (e.cancelable) e.preventDefault();
      } else {
        isPulling.current = false;
        setIsActivelyPulling(false);
        setPullDistance(0);
      }
    } else {
      isPulling.current = false;
      setIsActivelyPulling(false);
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (!isPulling.current || isRefreshing) return;
    isPulling.current = false;
    setIsActivelyPulling(false);

    if (pullDistance >= 50) {
      setIsRefreshing(true);
      setPullDistance(50);
      try {
        await syncEngine.sync();
        queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } catch (err) {
        console.error("Refresh failed:", err);
      } finally {
        setIsRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  // Online/offline banner
  const [showOfflineBanner, setShowOfflineBanner] = useState(false);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerOfflineBanner = () => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setShowOfflineBanner(true);
    bannerTimerRef.current = setTimeout(() => setShowOfflineBanner(false), 4000);
  };

  useEffect(() => {
    if (typeof window !== "undefined" && !window.navigator.onLine) {
      triggerOfflineBanner();
    }

    const handleOnline = () => {
      setShowOfflineBanner(false);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      toast.success("Connected to internet!");
      syncEngine.sync().catch(() => {});
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    };

    const handleOffline = () => {
      triggerOfflineBanner();
      toast.warning("You are currently offline. Working in offline mode.");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, [queryClient]);

  const checkConnection = async () => {
    const checkToast = toast.loading("Syncing with server...");
    try {
      await syncEngine.sync();
      setShowOfflineBanner(false);
      toast.success("Synced with server!", { id: checkToast });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch {
      triggerOfflineBanner();
      toast.error("Still offline. Please check your internet connection.", { id: checkToast });
    }
  };

  // Properly cleaned-up native Capacitor launch navigation listener
  useEffect(() => {
    if (!isMounted || !isCapacitorNative()) return;
    let active = true;
    let cleanupFns: Array<() => void> = [];

    (async () => {
      try {
        const { registerPlugin } = await import("@capacitor/core");
        const LuminaBridge = registerPlugin<any>("LuminaBridge");

        const checkForLaunchRoute = async () => {
          const res = await LuminaBridge.getLaunchRoute();
          if (active && res?.route) {
            router.push(res.route);
          }
        };

        await checkForLaunchRoute();

        const handleNativeNavigate = (e: Event) => {
          const route = (e as CustomEvent<{ route?: string }>).detail?.route;
          if (active && route) router.push(route);
        };

        const handleResume = () => {
          checkForLaunchRoute().catch(() => {});
        };

        window.addEventListener("navigateToRoute", handleNativeNavigate);
        document.addEventListener("resume", handleResume);
        window.addEventListener("focus", handleResume);

        cleanupFns = [
          () => window.removeEventListener("navigateToRoute", handleNativeNavigate),
          () => document.removeEventListener("resume", handleResume),
          () => window.removeEventListener("focus", handleResume),
        ];
      } catch (err) {
        console.warn("Launch navigation setup failed:", err);
      }
    })();

    return () => {
      active = false;
      cleanupFns.forEach((fn) => fn());
    };
  }, [isMounted, router]);

  const getPageTitle = (path: string) => {
    if (path === "/dashboard" || path === "/dashboard/") return "Home";
    if (path.startsWith("/dashboard/analytics")) return "Analytics";
    if (path.startsWith("/dashboard/history")) return "History";
    if (path.startsWith("/dashboard/notifications")) return "Notifications";
    if (path.startsWith("/dashboard/settings")) return "Settings";
    if (path.startsWith("/dashboard/categories")) return "Categories";
    if (path.startsWith("/dashboard/payment-modes")) return "Payment Modes";
    if (path.startsWith("/dashboard/add")) return "Add Transaction";
    if (path.startsWith("/dashboard/edit")) return "Edit Transaction";
    return "Lumina";
  };

  const getBackButtonHref = (path: string) => {
    if (path.startsWith("/dashboard/categories")) return "/dashboard/settings";
    if (path.startsWith("/dashboard/payment-modes")) return "/dashboard/settings";
    if (path.startsWith("/dashboard/notifications")) return "/dashboard";
    if (path.startsWith("/dashboard/add")) return "/dashboard";
    if (path.startsWith("/dashboard/edit")) return "/dashboard/history";
    return "/dashboard";
  };

  const hasBackButton = (path: string) =>
    path.startsWith("/dashboard/categories") ||
    path.startsWith("/dashboard/payment-modes") ||
    path.startsWith("/dashboard/notifications") ||
    path.startsWith("/dashboard/add") ||
    path.startsWith("/dashboard/edit");

  // Do not flash protected dashboard shell before auth resolves
  if (!isMounted || !authReady || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-7 h-7 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen pb-20 bg-background text-foreground flex flex-col">
      <div className="sticky top-0 z-45 w-full bg-background/80 backdrop-blur-md border-b border-border/40">
        {showOfflineBanner && (
          <div
            onClick={checkConnection}
            className="bg-amber-500/10 hover:bg-amber-500/15 border-b border-amber-500/20 px-4 py-2 text-center text-xs font-bold text-amber-500 flex items-center justify-center gap-2 cursor-pointer transition-all select-none active:scale-[0.99] animate-in slide-in-from-top duration-300"
          >
            <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span>Working Offline. Tap to reconnect.</span>
          </div>
        )}

        <header className="px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {hasBackButton(pathname) && (
              <Link
                href={getBackButtonHref(pathname)}
                className="w-10 h-10 rounded-xl bg-card border border-border/50 flex items-center justify-center shadow-sm hover:bg-accent/40 active:scale-95 transition-all"
                title="Back"
              >
                <ArrowLeft className="w-4.5 h-4.5 text-foreground" />
              </Link>
            )}
            <h1 className="font-heading text-xl font-black tracking-tight text-foreground">
              {pathname === "/dashboard" || pathname === "/dashboard/" ? (
                <>
                  {getGreeting()}, <span className="text-primary">{user.name?.split(" ")[0] || "there"}</span>
                </>
              ) : (
                <span className="flex items-center gap-1 flex-wrap text-sm md:text-xl font-black">
                  <span className="text-xl font-black">{getPageTitle(pathname)}</span>
                  {pathname.startsWith("/dashboard/history") && extraTitle && (
                    <span className="text-xs md:text-sm font-semibold text-muted-foreground/60">
                      {extraTitle}
                    </span>
                  )}
                </span>
              )}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/notifications"
              className="w-10 h-10 rounded-xl bg-card border border-border/50 flex items-center justify-center relative shadow-sm hover:bg-accent/40 active:scale-95 transition-all"
              title="Notifications"
            >
              <Bell className="w-4.5 h-4.5 text-muted-foreground hover:text-foreground transition-colors" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-primary text-black font-heading font-black text-[8px] flex items-center justify-center border border-card shadow-[0_2px_8px_rgba(107,254,156,0.3)] animate-pulse">
                  {unreadCount}
                </span>
              )}
            </Link>
          </div>
        </header>
      </div>

      <main
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto no-scrollbar relative select-none touch-pan-y"
      >
        <div
          className="absolute left-0 right-0 flex items-center justify-center pointer-events-none z-40 transition-transform duration-100 ease-out"
          style={{
            transform: `translateY(${Math.max(0, pullDistance - 45)}px)`,
            opacity: Math.min(pullDistance / 45, 1),
          }}
        >
          <div className="bg-card/90 backdrop-blur-md border border-border/80 p-2 rounded-full shadow-lg flex items-center justify-center">
            <Loader2
              className={`w-5 h-5 text-primary ${isRefreshing ? "animate-spin" : ""}`}
              style={{
                transform: !isRefreshing ? `rotate(${pullDistance * 6}deg)` : undefined,
              }}
            />
          </div>
        </div>

        <div
          className={`p-5 md:p-10 pb-32 max-w-5xl mx-auto w-full space-y-3 ${
            !isActivelyPulling ? "transition-all duration-300" : ""
          }`}
          style={{
            transform: pullDistance > 0 ? `translateY(${pullDistance}px)` : undefined,
          }}
        >
          {children}
        </div>
      </main>

      <BottomNav />
    </div>
  );
}

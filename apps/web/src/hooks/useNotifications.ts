"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import api from "@/lib/api";
import { getApiBaseUrl } from "@/lib/apiBase";
import { useAuthStore } from "@/stores/useAuthStore";

const FALLBACK_REFETCH_MS = 5 * 60 * 1000; // 5-minute safety net only (replaces 20s polling)
const RECONNECT_DELAYS_MS = [3000, 6000, 12000, 30000, 60000];

export function useNotificationsQuery() {
  const accessToken = useAuthStore((s) => s.accessToken);
  return useQuery<any[]>({
    queryKey: ["notifications"],
    queryFn: async () => {
      const response = await api.get("/notifications");
      return Array.isArray(response.data) ? response.data : [];
    },
    enabled: Boolean(accessToken),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: FALLBACK_REFETCH_MS,
    refetchIntervalInBackground: false,
    staleTime: 60 * 1000,
  });
}

/**
 * Mounted ONCE inside DashboardLayout.
 * Uses a single Server-Sent Events stream (authenticated via short-lived single-use ticket)
 * for instant (<1s) delivery with zero idle DB polling, plus event-driven refresh on
 * focus, reconnect, and foreground SMS events.
 */
export function useNotificationAlerts() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const { data: notifications = [], isFetched } = useNotificationsQuery();
  const router = useRouter();
  const queryClient = useQueryClient();
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const showToastForNotification = (notif: any) => {
    if (!notif?._id) return;
    toast(notif.title, {
      description: notif.message,
      action: notif.actionUrl
        ? {
            label: "View",
            onClick: () => {
              api.put(`/notifications/${notif._id}/read`).then(() => {
                queryClient.invalidateQueries({ queryKey: ["notifications"] });
              });
              router.push(notif.actionUrl);
            },
          }
        : undefined,
    });

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([100, 50, 100]);
    }
  };

  // Seed seen IDs once initial fetch finishes so pre-existing unread alerts never blast on load
  useEffect(() => {
    if (!isFetched) return;
    if (!initializedRef.current) {
      notifications.forEach((n: any) => {
        if (n?._id) seenIdsRef.current.add(n._id);
      });
      initializedRef.current = true;
      return;
    }

    const newUnread = notifications.filter((n: any) => n?._id && !n.isRead && !seenIdsRef.current.has(n._id));
    if (newUnread.length > 0) {
      showToastForNotification(newUnread[0]);
    }
    notifications.forEach((n: any) => {
      if (n?._id) seenIdsRef.current.add(n._id);
    });
  }, [notifications, isFetched]);

  // Real-time Server-Sent Events subscription
  useEffect(() => {
    if (!accessToken || typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }

    let disposed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const cleanupSource = () => {
      if (source) {
        source.close();
        source = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || retryTimer) return;
      const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)];
      attempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (!disposed && navigator.onLine) {
          connect();
        }
      }, delay);
    };

    const connect = async () => {
      if (disposed || !navigator.onLine) return;
      cleanupSource();

      try {
        const res = await api.post("/notifications/stream-ticket");
        const ticket = res.data?.ticket;
        if (!ticket || disposed) return;

        const streamUrl = `${getApiBaseUrl()}/notifications/stream?ticket=${encodeURIComponent(ticket)}`;
        source = new EventSource(streamUrl);

        source.onopen = () => {
          attempt = 0;
        };

        source.addEventListener("notification", (event: MessageEvent) => {
          try {
            const incoming = JSON.parse(event.data);
            if (!incoming?._id) return;

            queryClient.setQueryData<any[]>(["notifications"], (old = []) => {
              if (old.some((n) => n._id === incoming._id)) return old;
              return [incoming, ...old].slice(0, 50);
            });

            if (!incoming.isRead && !seenIdsRef.current.has(incoming._id)) {
              seenIdsRef.current.add(incoming._id);
              showToastForNotification(incoming);
            }
          } catch {}
        });

        source.addEventListener("refresh", () => {
          queryClient.invalidateQueries({ queryKey: ["notifications"] });
        });

        source.onerror = () => {
          cleanupSource();
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    connect();

    const handleOnline = () => {
      attempt = 0;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      connect();
    };

    const handleSmsReceived = () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("bankSmsReceived", handleSmsReceived);

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      cleanupSource();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("bankSmsReceived", handleSmsReceived);
    };
  }, [accessToken, queryClient]);

  return {
    notifications,
    unreadCount: notifications.filter((n: any) => !n.isRead).length,
  };
}

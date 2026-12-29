"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";

export function useNotificationsQuery() {
  const user = useAuthStore((s) => s.user);
  return useQuery<any[]>({
    queryKey: ["notifications"],
    queryFn: async () => {
      const response = await api.get("/notifications");
      return Array.isArray(response.data) ? response.data : [];
    },
    enabled: Boolean(user?.token),
    refetchInterval: 20000,
    refetchIntervalInBackground: false,
    staleTime: 10000,
  });
}

/**
 * Mounted ONCE inside DashboardLayout so notifications poll once and only toast
 * genuinely NEW unread arrivals (never blasting on initial page load or double-toasting).
 */
export function useNotificationAlerts() {
  const { data: notifications = [] } = useNotificationsQuery();
  const router = useRouter();
  const queryClient = useQueryClient();
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!initializedRef.current) {
      if (notifications.length > 0) {
        notifications.forEach((n: any) => seenIdsRef.current.add(n._id));
        initializedRef.current = true;
      }
      return;
    }

    const newUnread = notifications.filter((n: any) => !n.isRead && !seenIdsRef.current.has(n._id));
    if (newUnread.length > 0) {
      const latest = newUnread[0];
      toast(latest.title, {
        description: latest.message,
        action: latest.actionUrl
          ? {
              label: "View",
              onClick: () => {
                api.put(`/notifications/${latest._id}/read`).then(() => {
                  queryClient.invalidateQueries({ queryKey: ["notifications"] });
                });
                router.push(latest.actionUrl);
              },
            }
          : undefined,
      });

      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([100, 50, 100]);
      }
    }

    notifications.forEach((n: any) => seenIdsRef.current.add(n._id));
  }, [notifications, router, queryClient]);

  return {
    notifications,
    unreadCount: notifications.filter((n: any) => !n.isRead).length,
  };
}

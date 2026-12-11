"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check, ArrowRight, RefreshCw } from "lucide-react";
import {
  DashboardLayout,
  PageHeader,
} from "@/components/layout/DashboardLayout";
import { EmptyState } from "@/components/ui";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { getErrorMessage } from "@/lib/network";
import {
  getNotifications,
  getNotificationHref,
  getNotificationTypeLabel,
  markNotificationsRead,
  markNotificationRead,
  subscribeToNotifications,
} from "@/services/notificationService";
import type { Notification } from "@/types";

export function NotificationsPage() {
  const { user } = useAuth();
  const { show } = useToast();
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadVersion = useRef(0);
  const activeUserId = useRef<string | null>(null);
  const [notificationOwnerId, setNotificationOwnerId] = useState<string | null>(
    null,
  );

  const loadNotifications = useCallback(async () => {
    if (!user || activeUserId.current !== user.id) return;
    const version = ++loadVersion.current;
    setLoading(true);
    setError(null);
    try {
      const next = await getNotifications(user.id);
      if (version === loadVersion.current && activeUserId.current === user.id) {
        setNotifications(next);
        setNotificationOwnerId(user.id);
      }
    } catch (err) {
      console.error("[NotificationsPage] load failed:", err);
      if (version === loadVersion.current && activeUserId.current === user.id) {
        setNotificationOwnerId(user.id);
        setError(
          getErrorMessage(
            err,
            "Could not load your notifications. Please try again.",
          ),
        );
      }
    } finally {
      if (version === loadVersion.current && activeUserId.current === user.id) {
        setLoading(false);
      }
    }
  }, [user]);

  useEffect(() => {
    activeUserId.current = user?.id ?? null;
    if (!user) return;
    let active = true;
    const init = async () => {
      if (active) await loadNotifications();
    };
    void init();

    const unsubscribe = subscribeToNotifications(user.id, () => {
      void loadNotifications();
    });
    return () => {
      active = false;
      if (activeUserId.current === user.id) activeUserId.current = null;
      unsubscribe();
    };
  }, [user, loadNotifications]);

  if (!user) return null;
  const visibleNotifications =
    notificationOwnerId === user.id ? notifications : [];
  const unreadCount = visibleNotifications.filter(
    (notification) => !notification.read,
  ).length;

  const markAllRead = async () => {
    loadVersion.current += 1;
    try {
      const readIds = new Set(
        await markNotificationsRead(
          user.id,
          visibleNotifications.map((notification) => notification.id),
        ),
      );
      if (activeUserId.current !== user.id) return;
      setNotifications((current) =>
        current.filter((notification) => !readIds.has(notification.id)),
      );
      setError(null);
    } catch (error) {
      if (activeUserId.current === user.id) {
        const message = getErrorMessage(
          error,
          "Could not mark notifications as read. Please retry.",
        );
        setError(message);
        show(message, "error");
      }
    }
  };

  const handleOpenNotification = async (notification: Notification) => {
    if (!notification.read) {
      loadVersion.current += 1;
      try {
        await markNotificationRead(user.id, notification.id);
        if (activeUserId.current !== user.id) return;
        setNotificationOwnerId(user.id);
        setNotifications((current) =>
          current.filter((item) => item.id !== notification.id),
        );
        setError(null);
      } catch (error) {
        if (activeUserId.current === user.id) {
          const message = getErrorMessage(
            error,
            "Could not update this notification. Please retry.",
          );
          setError(message);
          show(message, "error");
        }
        return;
      }
    }
    const href = getNotificationHref(notification, user.role);
    if (href !== "/notifications") {
      router.push(href);
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        title="Notifications"
        description="Review updates about your SkillSphere activity."
        action={
          unreadCount > 0 ? (
            <Button variant="secondary" onClick={markAllRead}>
              <Check className="h-4 w-4" /> Mark all read
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <div className="card p-8 text-center text-ink-400">
          Loading notifications...
        </div>
      ) : error && notifications.length === 0 ? (
        <div className="card p-8 text-center space-y-3">
          <p className="text-sm text-red-400">{error}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadNotifications()}
          >
            <RefreshCw className="w-4 h-4" /> Retry
          </Button>
        </div>
      ) : visibleNotifications.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Bell className="w-6 h-6" />}
            title="No notifications"
            description="New updates will appear here."
          />
        </div>
      ) : (
        <div className="card divide-y divide-ink-100">
          {error && (
            <p role="alert" className="p-4 text-sm text-red-400">
              {error}
            </p>
          )}
          {visibleNotifications.map((notification) => {
            const href = getNotificationHref(notification, user.role);
            const hasDestination = href !== "/notifications";
            return (
              <button
                key={notification.id}
                type="button"
                className={`w-full p-4 text-left hover:bg-ink-50 transition-colors ${notification.read ? "" : "bg-brand-50/40"}`}
                onClick={() => handleOpenNotification(notification)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <p className="min-w-0 break-words font-medium text-ink [overflow-wrap:anywhere]">
                      {notification.title}
                    </p>
                    <Badge
                      variant={notification.read ? "gray" : "brand"}
                      className="max-w-full shrink-0"
                    >
                      {getNotificationTypeLabel(notification.type ?? "")}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!notification.read && (
                      <span className="h-2 w-2 rounded-full bg-brand" />
                    )}
                    {hasDestination && (
                      <ArrowRight className="w-4 h-4 text-ink-300" />
                    )}
                  </div>
                </div>
                <p className="mt-1 break-words text-sm text-ink-400 [overflow-wrap:anywhere]">
                  {notification.message}
                </p>
                <p className="mt-2 text-xs text-ink-300">
                  {new Date(notification.createdAt).toLocaleString()}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </DashboardLayout>
  );
}

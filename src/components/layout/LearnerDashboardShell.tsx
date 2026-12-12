"use client";

import { Drawer } from "@base-ui/react/drawer";
import { Popover } from "@base-ui/react/popover";
import { ArrowRight, Bell, GraduationCap, LogOut, Menu, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, type ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { useVisibleNotificationTracker } from "@/hooks/useVisibleNotificationTracker";
import { cn } from "@/lib/utils";
import type { Notification, User } from "@/types";

export interface DashboardNavItem {
  to: string;
  label: string;
  icon: ReactNode;
}

interface NotificationPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: Notification[];
  unreadCount: number;
  error: string | null;
  onViewed: (notificationId: string) => void;
  onSelect: (notification: Notification) => Promise<void>;
}

interface LearnerDashboardShellProps {
  title?: string;
  workspaceLabel?: string;
  navigationLabel?: string;
  accountLabel?: string;
  user: User;
  navGroups: { label: string; items: DashboardNavItem[] }[];
  activeNavPath?: string;
  profileHref: string;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  onLogout: () => Promise<void>;
  notificationPanel: NotificationPanelProps;
  children: ReactNode;
}

const controlClass =
  "rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-800";
const iconButtonClass = `${controlClass} inline-flex h-11 w-11 shrink-0 items-center justify-center text-ink-400 hover:bg-ink-100 hover:text-ink motion-safe:transition-colors`;

interface LearnerSidebarProps extends Pick<
  LearnerDashboardShellProps,
  | "user"
  | "navGroups"
  | "activeNavPath"
  | "profileHref"
  | "onLogout"
  | "navigationLabel"
  | "accountLabel"
> {
  onNavigate?: () => void;
  closeControl?: ReactNode;
}

function LearnerSidebar({
  user,
  navGroups,
  activeNavPath,
  profileHref,
  onLogout,
  onNavigate,
  closeControl,
  navigationLabel,
  accountLabel,
}: LearnerSidebarProps) {
  return (
    <>
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-ink-200/80 px-4">
        <Link
          href="/"
          onClick={onNavigate}
          className={`${controlClass} flex min-w-0 items-center gap-2.5`}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-900">
            <GraduationCap className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="font-heading text-base font-semibold tracking-tight text-ink">
            SkillSphere
          </span>
        </Link>
        {closeControl}
      </div>

      <nav
        aria-label={`${navigationLabel} navigation`}
        className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-4"
      >
        {navGroups.map(({ label, items }) => (
          <div key={label}>
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-widest text-ink-300">
              {label}
            </p>
            <ul className="space-y-0.5">
              {items.map(({ to, label, icon }) => {
                const active = activeNavPath === to;
                return (
                  <li key={to}>
                    <Link
                      href={to}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        controlClass,
                        "flex min-h-11 items-center gap-2.5 border-l-2 px-2.5 py-1.5 text-sm leading-snug motion-safe:transition-colors lg:min-h-9",
                        active
                          ? "border-brand-800 bg-brand-50 font-semibold text-brand-900"
                          : "border-transparent text-ink-400 hover:bg-ink-100 hover:text-ink",
                      )}
                    >
                      <span className="shrink-0" aria-hidden="true">
                        {icon}
                      </span>
                      <span>{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-ink-200/80 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        <Link
          href={profileHref}
          onClick={onNavigate}
          aria-current={activeNavPath === profileHref ? "page" : undefined}
          aria-label={accountLabel}
          className={`${controlClass} flex min-w-0 items-center gap-2.5 px-2 py-2 hover:bg-ink-100 motion-safe:transition-colors`}
        >
          <Avatar src={user.avatar} name={user.name} size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-ink">
              {user.name || "My Profile"}
            </span>
            <span className="block truncate text-xs text-ink-300">
              {user.email}
            </span>
          </span>
        </Link>
        <button
          type="button"
          onClick={() => void onLogout()}
          className={`${controlClass} flex min-h-11 w-full items-center gap-2.5 px-2.5 text-sm text-ink-400 hover:bg-ink-100 hover:text-ink motion-safe:transition-colors lg:min-h-9`}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </>
  );
}

function LearnerNotifications({
  open,
  onOpenChange,
  rows,
  unreadCount,
  error,
  onViewed,
  onSelect,
}: NotificationPanelProps) {
  const {
    listRef,
    notificationRef,
    recordVisibleNotifications,
  } = useVisibleNotificationTracker(open, onViewed);
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) recordVisibleNotifications();
      onOpenChange(nextOpen);
    },
    [onOpenChange, recordVisibleNotifications],
  );

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        type="button"
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        className={`${iconButtonClass} relative border border-ink-200 data-[popup-open]:border-brand-300 data-[popup-open]:bg-brand-50 data-[popup-open]:text-brand-900`}
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-900 px-0.5 text-[10px] font-semibold tabular-nums text-brand-50"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50"
        >
          <Popover.Popup className="flex max-h-[var(--available-height,70dvh)] w-[min(23rem,calc(100vw_-_1.5rem))] max-w-[var(--available-width)] flex-col overflow-hidden rounded-xl border border-ink-200 bg-ink-800 text-ink shadow-card outline-none data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-safe:transition-opacity motion-safe:duration-150">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-200 px-4 py-1">
              <Popover.Title className="text-base font-semibold">
                Notifications
              </Popover.Title>
              <Popover.Close
                type="button"
                aria-label="Close notifications"
                className={iconButtonClass}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Popover.Close>
            </div>
            <div
              ref={listRef}
              className="scrollbar-thin min-h-0 max-h-[55dvh] flex-1 overflow-y-auto overscroll-contain"
            >
              {error && (
                <p
                  role="alert"
                  className="border-b border-ink-200 px-4 py-3 text-sm text-red-400"
                >
                  {error}
                </p>
              )}
              {rows.length === 0 ? (
                <p className="px-4 py-5 text-sm text-ink-400">
                  No notifications
                </p>
              ) : (
                <ul className="divide-y divide-ink-200/80">
                  {rows.map((notification) => (
                    <li key={notification.id}>
                      <button
                        type="button"
                        ref={notificationRef}
                        data-notification-id={notification.id}
                        onClick={() => void onSelect(notification)}
                        className={cn(
                          "grid w-full grid-cols-[0.5rem_minmax(0,1fr)] gap-2.5 px-4 py-3 text-left outline-none hover:bg-ink-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-800 motion-safe:transition-colors",
                          !notification.read && "bg-brand-50/50",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1.5 h-2 w-2 rounded-full",
                            !notification.read && "bg-brand-800",
                          )}
                        />
                        <span className="min-w-0">
                          {!notification.read && (
                            <span className="sr-only">Unread. </span>
                          )}
                          <span
                            className={cn(
                              "block break-words text-sm text-ink",
                              !notification.read && "font-semibold",
                            )}
                          >
                            {notification.title}
                          </span>
                          <span className="mt-1 block break-words text-xs leading-relaxed text-ink-400">
                            {notification.message}
                          </span>
                          <time
                            dateTime={notification.createdAt}
                            className="mt-2 block text-[11px] text-ink-300"
                          >
                            {new Date(notification.createdAt).toLocaleString(
                              undefined,
                              {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              },
                            )}
                          </time>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-t border-ink-200 px-4">
              <Link
                href="/notifications"
                onClick={() => handleOpenChange(false)}
                className={`${controlClass} inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-900 hover:text-ink`}
              >
                View all <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function LearnerDashboardShell({
  title = "Dashboard",
  workspaceLabel = "Learner workspace",
  navigationLabel = "Learner",
  accountLabel = "My Profile",
  user,
  navGroups,
  activeNavPath,
  profileHref,
  mobileOpen,
  onMobileOpenChange,
  onLogout,
  notificationPanel,
  children,
}: LearnerDashboardShellProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) onMobileOpenChange(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [mobileOpen, onMobileOpenChange]);

  const sidebar = {
    user,
    navGroups,
    activeNavPath,
    profileHref,
    onLogout,
    navigationLabel,
  };

  return (
    <div className="flex min-h-dvh bg-ink-50">
      <aside className="surface-sidebar sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-ink-200/80 lg:flex">
        <LearnerSidebar {...sidebar} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="surface-navigation sticky top-0 z-20 border-b border-ink-200/80">
          <div className="mx-auto flex h-16 w-full max-w-[1380px] items-center justify-between gap-3 px-4 sm:px-6 xl:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <Drawer.Root
                open={mobileOpen}
                onOpenChange={onMobileOpenChange}
                swipeDirection="left"
              >
                <Drawer.Trigger
                  type="button"
                  aria-label={`Open ${navigationLabel.toLowerCase()} navigation`}
                  className={`${iconButtonClass} border border-ink-200 lg:hidden`}
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </Drawer.Trigger>
                <Drawer.Portal>
                  <Drawer.Backdrop className="fixed inset-0 z-40 bg-ink-900/75 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-safe:transition-opacity motion-safe:duration-200" />
                  <Drawer.Viewport className="pointer-events-none fixed inset-0 z-50">
                    <Drawer.Popup className="surface-sidebar pointer-events-auto flex h-full max-w-full w-[min(18rem,calc(100vw_-_2rem))] translate-x-[var(--drawer-swipe-movement-x,0px)] flex-col border-r border-ink-200 outline-none data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full motion-safe:transition-transform motion-safe:duration-200 motion-safe:data-[swiping]:transition-none">
                      <Drawer.Title className="sr-only">
                        {navigationLabel} navigation
                      </Drawer.Title>
                      <LearnerSidebar
                        {...sidebar}
                        onNavigate={() => onMobileOpenChange(false)}
                        closeControl={
                          <Drawer.Close
                            type="button"
                            aria-label={`Close ${navigationLabel.toLowerCase()} navigation`}
                            className={iconButtonClass}
                          >
                            <X className="h-5 w-5" aria-hidden="true" />
                          </Drawer.Close>
                        }
                      />
                    </Drawer.Popup>
                  </Drawer.Viewport>
                </Drawer.Portal>
              </Drawer.Root>
              <div className="min-w-0">
                <p className="hidden text-[11px] font-medium text-ink-300 sm:block">
                  {workspaceLabel}
                </p>
                <p className="truncate text-sm font-semibold leading-tight text-ink">
                  {title}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
              <LearnerNotifications {...notificationPanel} />
              <Link
                href={profileHref}
                aria-label={accountLabel}
                className={`${controlClass} inline-flex min-h-11 min-w-11 items-center justify-center gap-2 p-1 hover:bg-ink-100 motion-safe:transition-colors sm:pr-2`}
              >
                <Avatar
                  src={user.avatar}
                  name={user.name}
                  size="sm"
                  className="ring-1 ring-ink-200"
                />
                <span className="hidden max-w-28 truncate text-sm font-medium text-ink sm:block">
                  {user.name.trim().split(/\s+/, 1)[0]}
                </span>
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1380px] flex-1 px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

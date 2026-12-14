"use client";

import { useEffect, useRef, useCallback, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  UserCircle,
  Users,
  CalendarDays,
  Bookmark,
  GraduationCap,
  Compass,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  ClipboardList,
  Bell,
  LogOut,
  Menu,
  X,
  Shield,
  ShieldCheck,
  Sparkles,
  Wand2,
  Star,
  MessageSquare,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { getErrorMessage } from "@/lib/network";
import { Avatar } from "@/components/ui/Avatar";
import {
  LearnerDashboardShell,
  type DashboardNavItem,
} from "@/components/layout/LearnerDashboardShell";
import {
  getNotifications,
  getNotificationHref,
  markNotificationsRead,
  subscribeToNotifications,
} from "@/services/notificationService";
import { useVisibleNotificationTracker } from "@/hooks/useVisibleNotificationTracker";
import type { Notification } from "@/types";
import { useState } from "react";

const learnerLinks = {
  dashboard: {
    to: "/learner",
    label: "Dashboard",
    icon: <LayoutDashboard className="w-[18px] h-[18px]" />,
  },
  messages: {
    to: "/learner/messages",
    label: "Messages",
    icon: <MessageSquare className="w-[18px] h-[18px]" />,
  },
  mentors: {
    to: "/learner/mentors",
    label: "Find Mentors",
    icon: <Compass className="w-[18px] h-[18px]" />,
  },
  saved: {
    to: "/learner/saved",
    label: "Saved Mentors",
    icon: <Bookmark className="w-[18px] h-[18px]" />,
  },
  sessions: {
    to: "/learner/sessions",
    label: "My Sessions",
    icon: <CalendarDays className="w-[18px] h-[18px]" />,
  },
  workshops: {
    to: "/learner/workshops",
    label: "Workshops",
    icon: <BookOpen className="w-[18px] h-[18px]" />,
  },
  courseEnquiries: {
    to: "/learner/course-enquiries",
    label: "My Courses & Enquiries",
    icon: <BookOpenCheck className="w-[18px] h-[18px]" />,
  },
  advisor: {
    to: "/learner/career-advisor",
    label: "Career Advisor",
    icon: <Sparkles className="w-[18px] h-[18px]" />,
  },
  roadmap: {
    to: "/learner/roadmap",
    label: "Learning Roadmap",
    icon: <GraduationCap className="w-[18px] h-[18px]" />,
  },
  generator: {
    to: "/learner/roadmap/create",
    label: "AI Roadmap Generator",
    icon: <Wand2 className="w-[18px] h-[18px]" />,
  },
  progress: {
    to: "/learner/progress",
    label: "My Progress",
    icon: <BarChart3 className="w-[18px] h-[18px]" />,
  },
  profile: {
    to: "/learner/profile",
    label: "My Profile",
    icon: <UserCircle className="w-[18px] h-[18px]" />,
  },
} satisfies Record<string, DashboardNavItem>;

const learnerNav = Object.values(learnerLinks);
const learnerNavGroups = [
  { label: "Overview", items: [learnerLinks.dashboard] },
  {
    label: "Learning",
    items: [
      learnerLinks.roadmap,
      learnerLinks.progress,
      learnerLinks.workshops,
      learnerLinks.courseEnquiries,
      learnerLinks.advisor,
      learnerLinks.generator,
    ],
  },
  {
    label: "Mentorship",
    items: [
      learnerLinks.mentors,
      learnerLinks.saved,
      learnerLinks.sessions,
      learnerLinks.messages,
    ],
  },
];

const mentorLinks = {
  dashboard: {
    to: "/mentor",
    label: "Dashboard",
    icon: <LayoutDashboard className="w-[18px] h-[18px]" />,
  },
  messages: {
    to: "/mentor/messages",
    label: "Messages",
    icon: <MessageSquare className="w-[18px] h-[18px]" />,
  },
  requests: {
    to: "/mentor/requests",
    label: "Mentorship Requests",
    icon: <ClipboardList className="w-[18px] h-[18px]" />,
  },
  sessions: {
    to: "/mentor/sessions",
    label: "Sessions",
    icon: <CalendarDays className="w-[18px] h-[18px]" />,
  },
  workshops: {
    to: "/mentor/workshops",
    label: "My Workshops",
    icon: <BookOpen className="w-[18px] h-[18px]" />,
  },
  courses: {
    to: "/mentor/courses",
    label: "My Courses & Pricing",
    icon: <BookOpenCheck className="w-[18px] h-[18px]" />,
  },
  recommendations: {
    to: "/mentor/student-recommendations",
    label: "Student Recommendations",
    icon: <Star className="w-[18px] h-[18px]" />,
  },
  profile: {
    to: "/mentor/profile",
    label: "My Profile",
    icon: <UserCircle className="w-[18px] h-[18px]" />,
  },
} satisfies Record<string, DashboardNavItem>;

const mentorNav = Object.values(mentorLinks);
const mentorNavGroups = [
  { label: "Overview", items: [mentorLinks.dashboard] },
  {
    label: "Mentorship",
    items: [
      mentorLinks.messages,
      mentorLinks.requests,
      mentorLinks.sessions,
      mentorLinks.recommendations,
    ],
  },
  { label: "Resources", items: [mentorLinks.courses, mentorLinks.workshops] },
];

const adminLinks = {
  overview: {
    to: "/admin/dashboard",
    label: "Overview",
    icon: <LayoutDashboard className="w-[18px] h-[18px]" />,
  },
  verification: {
    to: "/admin/verification",
    label: "Mentor Verification",
    icon: <ShieldCheck className="w-[18px] h-[18px]" />,
  },
  users: {
    to: "/admin/users",
    label: "User Management",
    icon: <Users className="w-[18px] h-[18px]" />,
  },
  mentors: {
    to: "/admin/mentors",
    label: "Mentors",
    icon: <Compass className="w-[18px] h-[18px]" />,
  },
  learners: {
    to: "/admin/learners",
    label: "Learner Talent Pool",
    icon: <GraduationCap className="w-[18px] h-[18px]" />,
  },
  workshops: {
    to: "/admin/workshops",
    label: "Workshop Management",
    icon: <BookOpen className="w-[18px] h-[18px]" />,
  },
  skills: {
    to: "/admin/skills",
    label: "Skill Catalog",
    icon: <Bookmark className="w-[18px] h-[18px]" />,
  },
  recommendations: {
    to: "/admin/recommendations",
    label: "Recommendations & Talent",
    icon: <Star className="w-[18px] h-[18px]" />,
  },
  reports: {
    to: "/admin/reports",
    label: "Reports",
    icon: <BarChart3 className="w-[18px] h-[18px]" />,
  },
  notifications: {
    to: "/admin/notifications",
    label: "Notifications",
    icon: <Bell className="w-[18px] h-[18px]" />,
  },
  settings: {
    to: "/admin/settings",
    label: "Account Settings",
    icon: <Shield className="w-[18px] h-[18px]" />,
  },
} satisfies Record<string, DashboardNavItem>;

const adminNav = Object.values(adminLinks);
const adminNavGroups = [
  { label: "Overview", items: [adminLinks.overview] },
  {
    label: "People & trust",
    items: [
      adminLinks.verification,
      adminLinks.users,
      adminLinks.mentors,
      adminLinks.learners,
    ],
  },
  {
    label: "Platform",
    items: [
      adminLinks.workshops,
      adminLinks.skills,
      adminLinks.recommendations,
    ],
  },
  {
    label: "Oversight",
    items: [adminLinks.reports, adminLinks.notifications, adminLinks.settings],
  },
];

const restrictedNav: DashboardNavItem[] = [
  {
    to: "/mentor/account",
    label: "Profile",
    icon: <UserCircle className="w-[18px] h-[18px]" />,
  },
];

function getNavItems(role: string): DashboardNavItem[] {
  if (role === "learner") return learnerNav;
  if (role === "mentor") return mentorNav;
  return adminNav;
}

function isNavRouteMatch(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`);
}

interface DashboardLayoutProps {
  children: ReactNode;
  title?: string;
  restricted?: boolean;
  variant?: "learner-dashboard" | "mentor-dashboard";
}

export function DashboardLayout({
  children,
  title,
  restricted = false,
  variant,
}: DashboardLayoutProps) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);
  const [notifOpenPath, setNotifOpenPath] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationOwnerId, setNotificationOwnerId] = useState<string | null>(
    null,
  );
  const [notificationError, setNotificationError] = useState<string | null>(
    null,
  );
  const { show } = useToast();
  const notifRef = useRef<HTMLDivElement>(null);
  const notificationLoadVersion = useRef(0);
  const viewedNotificationIds = useRef(new Set<string>());
  const viewedNotificationUserId = useRef<string | null>(null);
  const notificationWasOpen = useRef(false);

  const mobileOpen = mobileOpenPath === pathname;
  const notifOpen = notifOpenPath === pathname;
  const setMobileOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setMobileOpenPath((prev) => {
        const wasOpen = prev === pathname;
        const shouldOpen = typeof next === "function" ? next(wasOpen) : next;
        return shouldOpen ? pathname : null;
      });
    },
    [pathname],
  );

  const navItems = restricted
    ? restrictedNav
    : user
      ? getNavItems(user.role)
      : [];
  const activeNavPath = navItems
    .filter((item) => isNavRouteMatch(pathname, item.to))
    .sort((a, b) => b.to.length - a.to.length)[0]?.to;
  const roleLabel =
    user?.role === "learner"
      ? "Learner"
      : user?.role === "mentor"
        ? "Mentor"
        : "Admin";
  const roleBase =
    user?.role === "learner"
      ? "/learner"
      : user?.role === "mentor"
        ? "/mentor"
        : "/admin/dashboard";
  const profileHref = restricted
    ? "/mentor/account"
    : user?.role === "admin"
      ? "/admin/settings"
      : `${roleBase}/profile`;
  const showLearnerDashboard =
    variant === "learner-dashboard" && user?.role === "learner" && !restricted;
  const showMentorDashboard =
    variant === "mentor-dashboard" && user?.role === "mentor" && !restricted;
  const showAdminDashboard = user?.role === "admin" && !restricted;
  const showWorkspaceShell =
    showLearnerDashboard || showMentorDashboard || showAdminDashboard;
  const workspaceTitle =
    title ??
    navItems.find((item) => item.to === activeNavPath)?.label ??
    "Dashboard";

  const userId = user?.id;
  const visibleNotifications =
    notificationOwnerId === userId ? notifications : [];
  const visibleNotificationError =
    notificationOwnerId === userId ? notificationError : null;
  const unreadCount = visibleNotifications.filter((n) => !n.read).length;
  const trackViewedNotification = useCallback(
    (notificationId: string) => {
      if (viewedNotificationUserId.current === userId && userId) {
        viewedNotificationIds.current.add(notificationId);
      }
    },
    [userId],
  );
  const {
    listRef: notificationListRef,
    notificationRef,
    recordVisibleNotifications,
  } = useVisibleNotificationTracker(
    notifOpen && !showWorkspaceShell,
    trackViewedNotification,
  );

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const load = async () => {
      const version = notificationLoadVersion.current;
      try {
        const next = await getNotifications(userId);
        if (active && version === notificationLoadVersion.current) {
          setNotifications(next);
          setNotificationOwnerId(userId);
          setNotificationError(null);
        }
      } catch (error) {
        if (active && version === notificationLoadVersion.current) {
          setNotifications([]);
          setNotificationOwnerId(userId);
          setNotificationError(
            getErrorMessage(
              error,
              "Could not load notifications. Open the inbox to retry.",
            ),
          );
        }
      }
    };
    void load();
    const unsubscribe = subscribeToNotifications(userId, () => {
      void load();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId]);

  const handleLogout = async () => {
    setNotifOpenPath(null);
    setMobileOpenPath(null);
    viewedNotificationIds.current.clear();
    viewedNotificationUserId.current = null;
    try {
      await logout();
      router.push("/login");
    } catch (error) {
      show(
        getErrorMessage(error, "Could not sign out. Please try again."),
        "error",
      );
    }
  };

  const handleMarkNotificationsRead = useCallback(
    async (notificationIds: string[]): Promise<boolean> => {
      if (!user || notificationIds.length === 0) return true;
      notificationLoadVersion.current += 1;
      try {
        const readIds = new Set(
          await markNotificationsRead(user.id, notificationIds),
        );
        setNotificationOwnerId(user.id);
        setNotifications((current) =>
          current.filter((notification) => !readIds.has(notification.id)),
        );
        setNotificationError(null);
        return true;
      } catch (error: unknown) {
        setNotificationOwnerId(user.id);
        const message = getErrorMessage(
          error,
          "Could not update notifications. Open the inbox to retry.",
        );
        setNotificationError(message);
        show(message, "error");
        return false;
      }
    },
    [show, user],
  );

  // The workspace popover and the regular dashboard menu share this close lifecycle.
  const closeNotif = useCallback(
    (markViewed = true) => {
      if (markViewed) recordVisibleNotifications();
      const sessionUserId = viewedNotificationUserId.current;
      const viewedIds = [...viewedNotificationIds.current];
      viewedNotificationIds.current.clear();
      viewedNotificationUserId.current = null;
      setNotifOpenPath(null);

      if (markViewed && user && sessionUserId === user.id && viewedIds.length > 0) {
        void handleMarkNotificationsRead(viewedIds);
      }
    },
    [handleMarkNotificationsRead, recordVisibleNotifications, user],
  );

  useEffect(() => {
    if (notificationWasOpen.current && !notifOpen) {
      closeNotif();
    }
    notificationWasOpen.current = notifOpen;
  }, [closeNotif, notifOpen]);

  useEffect(() => {
    if (!notifOpen || showWorkspaceShell) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        closeNotif();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeNotif();
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, {
      passive: true,
    });
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [notifOpen, closeNotif, showWorkspaceShell]);

  const handleMobileOpenChange = useCallback(
    (open: boolean) => {
      if (open) closeNotif();
      setMobileOpen(open);
    },
    [closeNotif, setMobileOpen],
  );

  const handleNotificationOpenChange = (open: boolean) => {
    if (open) {
      if (!showWorkspaceShell) setMobileOpenPath(null);
      viewedNotificationIds.current.clear();
      viewedNotificationUserId.current = user?.id ?? null;
      setNotifOpenPath(pathname);
      return;
    }
    closeNotif();
  };

  const handleOpenNotification = async (notification: Notification) => {
    closeNotif(false);
    if (user) router.push(getNotificationHref(notification, user.role));
  };

  if (showWorkspaceShell && user) {
    return (
      <LearnerDashboardShell
        title={workspaceTitle}
        workspaceLabel={
          showLearnerDashboard
            ? "Learner workspace"
            : showMentorDashboard
              ? "Mentor workspace"
              : "Administration workspace"
        }
        navigationLabel={
          showLearnerDashboard
            ? "Learner"
            : showMentorDashboard
              ? "Mentor"
              : "Admin"
        }
        accountLabel={
          showAdminDashboard ? "Admin account settings" : "My Profile"
        }
        user={user}
        navGroups={
          showLearnerDashboard
            ? learnerNavGroups
            : showMentorDashboard
              ? mentorNavGroups
              : adminNavGroups
        }
        activeNavPath={activeNavPath}
        profileHref={profileHref}
        mobileOpen={mobileOpen}
        onMobileOpenChange={handleMobileOpenChange}
        onLogout={handleLogout}
        notificationPanel={{
          open: notifOpen,
          onOpenChange: handleNotificationOpenChange,
          rows: visibleNotifications,
          unreadCount,
          error: visibleNotificationError,
          onViewed: trackViewedNotification,
          onSelect: handleOpenNotification,
        }}
      >
        {children}
      </LearnerDashboardShell>
    );
  }

  return (
    <div className="min-h-screen bg-ink-50 flex">
      {/* Sidebar */}
      <aside
        className={`surface-sidebar fixed lg:sticky top-0 left-0 h-[100dvh] lg:h-screen w-64 border-r border-ink-200 flex flex-col z-40 transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="flex items-center gap-2.5 px-5 py-5 border-b border-ink-200">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-brand flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <span className="font-heading text-lg font-bold text-ink tracking-tight">
              SkillSphere
            </span>
          </Link>
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto scrollbar-thin">
          <p className="px-3 mb-2 text-xs font-semibold text-ink-300 uppercase tracking-wider">
            {roleLabel} Menu
          </p>
          <div className="flex flex-col gap-0.5">
            {navItems.map((item) => {
              const isActive = item.to === activeNavPath;
              return (
                <Link
                  key={item.to}
                  href={item.to}
                  onClick={() => setMobileOpen(false)}
                  aria-current={isActive ? "page" : undefined}
                  className={`nav-link ${isActive ? "nav-link-active" : ""}`}
                >
                  {item.icon}
                  <span className="nav-label-underline">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="px-3 py-4 border-t border-ink-200">
          <div className="flex items-center gap-3 px-3 py-2 rounded-lg">
            <Avatar src={user?.avatar} name={user?.name ?? ""} size="sm" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-ink truncate">
                {user?.name}
              </p>
              <p className="text-xs text-ink-400 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="nav-link w-full mt-2 text-red-400 hover:bg-red-950 hover:text-red-300"
          >
            <LogOut className="w-[18px] h-[18px]" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-ink-900/30 z-30 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="surface-navigation sticky top-0 z-20 border-b border-ink-200 px-4 lg:px-8 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden p-2 rounded-lg hover:bg-ink-100 text-ink-400"
            >
              {mobileOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>
            {title && (
              <h1 className="text-lg font-semibold text-ink hidden sm:block ml-2">
                {title}
              </h1>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => handleNotificationOpenChange(!notifOpen)}
                aria-expanded={notifOpen}
                aria-haspopup="dialog"
                aria-label={
                  unreadCount > 0
                    ? `Notifications (${unreadCount} unread)`
                    : "Notifications"
                }
                className="relative p-2 rounded-lg hover:bg-ink-100 text-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-300"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Notifications"
                  className="fixed inset-x-4 top-[4.25rem] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-w-sm bg-ink-800 rounded-xl border border-ink-200 shadow-card-hover z-50 overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-ink-200 flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-ink">
                      Notifications
                    </p>
                    <div className="flex items-center gap-2">
                      <Link
                        href="/notifications"
                        onClick={() => closeNotif()}
                        className="text-xs font-medium text-brand-800 hover:underline whitespace-nowrap"
                      >
                        View all
                      </Link>
                      <button
                        type="button"
                        onClick={() => closeNotif()}
                        aria-label="Close notifications"
                        className="p-1 rounded-md text-ink-400 hover:text-ink hover:bg-ink-100 transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div
                    ref={notificationListRef}
                    className="max-h-[65dvh] sm:max-h-80 overflow-y-auto scrollbar-thin"
                  >
                    {visibleNotificationError && (
                      <p
                        role="alert"
                        className="border-b border-ink-200 px-4 py-3 text-sm text-center text-red-400"
                      >
                        {visibleNotificationError}
                      </p>
                    )}
                    {visibleNotifications.length === 0 ? (
                      <p className="px-4 py-6 text-sm text-ink-400 text-center">
                        No notifications
                      </p>
                    ) : (
                      visibleNotifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          ref={notificationRef}
                          data-notification-id={n.id}
                          onClick={() => void handleOpenNotification(n)}
                          className={`w-full px-4 py-3 border-b border-ink-100 last:border-b-0 hover:bg-ink-100 text-left transition-colors ${
                            n.read ? "" : "bg-brand-500/10"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium text-ink break-words min-w-0">
                              {n.title}
                            </p>
                            {!n.read && (
                              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />
                            )}
                          </div>
                          <p className="text-xs text-ink-400 mt-0.5 break-words">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <Link
              href={profileHref}
              className="flex items-center gap-2 p-1 pr-2 rounded-lg hover:bg-ink-100"
            >
              <Avatar src={user?.avatar} name={user?.name ?? ""} size="sm" />
              <span className="text-sm font-medium text-ink hidden sm:block">
                {user?.name?.split(" ")[0]}
              </span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign Out"
              title="Sign Out"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg text-sm font-medium text-red-400 hover:bg-red-950/60 hover:text-red-300 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl mx-auto w-full">
          {children}
        </main>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex min-w-0 flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div className="min-w-0">
        <h1 className="break-words text-page-title font-heading font-bold text-ink">
          {title}
        </h1>
        {description && (
          <p className="mt-1 break-words text-sm text-ink-400">{description}</p>
        )}
      </div>
      {action && (
        <div className="w-full min-w-0 sm:w-auto sm:shrink-0 [&>*]:w-full sm:[&>*]:w-auto">
          {action}
        </div>
      )}
    </div>
  );
}

export function RoleGuard({
  role,
  children,
}: {
  role: "learner" | "mentor" | "admin";
  children: ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }

    if (user.role !== role) {
      const base =
        user.role === "learner"
          ? "/learner"
          : user.role === "mentor"
            ? "/mentor"
            : "/admin";

      router.replace(base);
    }
  }, [loading, user, role, router]);

  if (!user || user.role !== role) {
    return null;
  }

  return <>{children}</>;
}

export function AdminBadge() {
  return (
    <div className="flex items-center gap-1.5 text-xs text-ink-400">
      <Shield className="w-3.5 h-3.5" />
      Admin Access
    </div>
  );
}

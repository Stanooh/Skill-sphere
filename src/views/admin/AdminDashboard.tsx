"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  DashboardLayout,
  PageHeader,
} from "@/components/layout/DashboardLayout";
import { DashboardGreeting } from "@/components/layout/DashboardGreeting";
import { EmptyState } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import {
  ArrowRight,
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Loader2,
  ShieldCheck,
  Star,
  TrendingUp,
  Users,
} from "lucide-react";
import { getAdminDashboardData } from "@/services/adminService";
import type { AdminDashboardData } from "@/services/adminService";

export function AdminDashboard() {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await getAdminDashboardData();
        if (active) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (active)
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load dashboard data",
          );
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <DashboardLayout>
        <PageHeader
          title="Platform Overview"
          description="Monitor SkillSphere activity and key metrics."
        />
        <div
          className="card flex min-h-56 flex-col items-center justify-center gap-3 p-8 text-ink-400"
          role="status"
        >
          <Loader2
            className="h-6 w-6 animate-spin text-brand-800 motion-reduce:animate-none"
            aria-hidden="true"
          />
          <p className="text-sm">Loading platform overview…</p>
        </div>
      </DashboardLayout>
    );
  }

  if (error || !data) {
    return (
      <DashboardLayout>
        <PageHeader
          title="Platform Overview"
          description="Monitor SkillSphere activity and key metrics."
        />
        <div className="card border-red-800 p-6" role="alert">
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-red-500"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-ink">
                Could not load platform overview
              </p>
              <p className="mt-1 text-sm text-ink-400">
                {error ??
                  "Unknown error. Check your Supabase connection and admin permissions."}
              </p>
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const { stats, topMentors, recentSessions, upcomingWorkshops } = data;
  const metrics = [
    {
      label: "Platform users",
      value: stats.totalUsers,
      detail: `${stats.totalLearners} learners · ${stats.totalMentors} mentors · ${stats.totalAdmins} admins`,
      icon: <Users className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: "Mentor applications",
      value: stats.pendingApplications,
      detail: `${stats.totalApplications} submitted`,
      icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
      attention: stats.pendingApplications > 0,
    },
    {
      label: "Activated mentors",
      value: stats.activatedMentors,
      detail: `of ${stats.totalMentors} mentor accounts`,
      icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: "Mentorship sessions",
      value: stats.totalSessions,
      detail: `${stats.pendingSessions} pending · ${stats.activeSessions} active · ${stats.completedSessions} completed`,
      icon: <CalendarDays className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: "Workshops",
      value: stats.totalWorkshops,
      detail: `${stats.publishedWorkshops} published · ${stats.totalWorkshopRegistrations} registrations`,
      icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: "Skill catalog",
      value: stats.totalSkills,
      detail: "Available platform skills",
      icon: <TrendingUp className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        title={<DashboardGreeting />}
        description="A live operational snapshot of SkillSphere."
        action={
          <Link href="/admin/verification" className="btn-primary min-h-11">
            Review applications
            {stats.pendingApplications > 0 && (
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs tabular-nums">
                {stats.pendingApplications}
              </span>
            )}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      />

      <section
        className="card overflow-hidden"
        aria-labelledby="platform-metrics-heading"
      >
        <div className="flex flex-col gap-1 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-end sm:justify-between">
          <h2
            id="platform-metrics-heading"
            className="text-base font-semibold text-ink"
          >
            Platform snapshot
          </h2>
          <p className="text-xs text-ink-400">
            Current totals from SkillSphere data
          </p>
        </div>
        <dl className="grid divide-y divide-ink-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-3">
          {metrics.map((metric, index) => (
            <div
              key={metric.label}
              className={`flex min-w-0 gap-3 px-5 py-4 ${index > 1 ? "sm:border-t sm:border-ink-200 xl:border-t-0" : ""} ${index > 2 ? "xl:border-l xl:border-ink-200" : ""}`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${metric.attention ? "bg-amber-950 text-amber-300" : "bg-ink-100 text-brand-800"}`}
              >
                {metric.icon}
              </span>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-ink-400">
                  {metric.label}
                </dt>
                <dd
                  className={`mt-0.5 text-2xl font-bold tabular-nums ${metric.attention ? "text-amber-300" : "text-ink"}`}
                >
                  {metric.value}
                </dd>
                <p className="mt-1 text-xs leading-relaxed text-ink-400">
                  {metric.detail}
                </p>
              </div>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-5">
        <section
          className="card overflow-hidden xl:col-span-3"
          aria-labelledby="recent-sessions-heading"
        >
          <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
            <div>
              <h2
                id="recent-sessions-heading"
                className="text-lg font-semibold text-ink"
              >
                Recent sessions
              </h2>
              <p className="mt-0.5 text-sm text-ink-400">
                Latest mentorship activity recorded
              </p>
            </div>
            <Link
              href="/admin/reports"
              className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-brand-800 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
            >
              Reports <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          {recentSessions.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title="No sessions yet"
              description="Mentorship sessions will appear here once learners request them."
              className="!py-10"
            />
          ) : (
            <ul className="divide-y divide-ink-100">
              {recentSessions.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={session.learnerName} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {session.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-ink-400">
                        {session.learnerName} <span aria-hidden="true">→</span>{" "}
                        {session.mentorName}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                    <time
                      dateTime={session.createdAt}
                      className="text-xs text-ink-400"
                    >
                      {new Date(session.createdAt).toLocaleDateString()}
                    </time>
                    <Badge
                      variant={
                        session.status === "accepted"
                          ? "green"
                          : session.status === "pending"
                            ? "amber"
                            : session.status === "completed"
                              ? "brand"
                              : "gray"
                      }
                    >
                      {session.status}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-5 xl:col-span-2">
          <section
            className="card overflow-hidden"
            aria-labelledby="top-mentors-heading"
          >
            <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
              <div>
                <h2
                  id="top-mentors-heading"
                  className="text-base font-semibold text-ink"
                >
                  Top-rated mentors
                </h2>
                <p className="mt-0.5 text-xs text-ink-400">
                  By learner ratings
                </p>
              </div>
              <Link
                href="/admin/mentors"
                aria-label="View all mentors"
                className="rounded-lg p-2 text-ink-400 hover:bg-ink-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            {topMentors.length === 0 ? (
              <EmptyState
                icon={<Star className="h-5 w-5" />}
                title="No rated mentors yet"
                description="Mentor ratings will appear here once learners submit reviews."
                className="!py-8"
              />
            ) : (
              <ul className="divide-y divide-ink-100 px-5">
                {topMentors.map((mentor) => (
                  <li
                    key={mentor.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        src={mentor.avatarUrl ?? undefined}
                        name={mentor.fullName ?? undefined}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">
                          {mentor.fullName}
                        </p>
                        <p className="truncate text-xs text-ink-400">
                          {mentor.professionalTitle || "Mentor"}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-sm">
                      <Star
                        className="h-4 w-4 fill-amber-400 text-amber-400"
                        aria-hidden="true"
                      />
                      <span className="font-semibold tabular-nums text-ink">
                        {mentor.rating.toFixed(1)}
                      </span>
                      <span className="text-xs text-ink-400">
                        ({mentor.reviewCount})
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="card overflow-hidden"
            aria-labelledby="upcoming-workshops-heading"
          >
            <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
              <div>
                <h2
                  id="upcoming-workshops-heading"
                  className="text-base font-semibold text-ink"
                >
                  Upcoming workshops
                </h2>
                <p className="mt-0.5 text-xs text-ink-400">
                  Published events and registrations
                </p>
              </div>
              <Link
                href="/admin/workshops"
                aria-label="View all workshops"
                className="rounded-lg p-2 text-ink-400 hover:bg-ink-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            {upcomingWorkshops.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="h-5 w-5" />}
                title="No published workshops"
                description="Published mentor workshops will appear here."
                className="!py-8"
              />
            ) : (
              <ul className="divide-y divide-ink-100 px-5">
                {upcomingWorkshops.map((workshop) => (
                  <li key={workshop.id} className="py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 truncate text-sm font-medium text-ink">
                        {workshop.title}
                      </p>
                      <Badge variant="green">Published</Badge>
                    </div>
                    <p className="mt-1 text-xs text-ink-400">
                      {workshop.mentorName}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
                      <time dateTime={workshop.date}>
                        {new Date(workshop.date).toLocaleDateString()}
                      </time>
                      <span>
                        {workshop.registrationCount}/{workshop.capacity}{" "}
                        registered
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}

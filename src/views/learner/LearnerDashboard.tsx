"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  LoaderCircle,
  MessageSquareText,
  Sparkles,
  Wand2,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { DashboardGreeting } from "@/components/layout/DashboardGreeting";
import { Badge } from "@/components/ui/Badge";
import { LearnerAgenda } from "@/components/learner/LearnerAgenda";
import { LearnerRoadmapOverview } from "@/components/learner/LearnerRoadmapOverview";
import { RecommendedMentorList } from "@/components/mentors/RecommendedMentorList";
import { WorkshopCard } from "@/components/workshops/WorkshopCard";
import { getLearnerWorkshops } from "@/services/workshopService";
import { getSessionsForLearner } from "@/services/sessionService";
import { getLearnerCourseEnrollments } from "@/services/courseService";
import {
  getSavedMentorIds,
  saveMentor,
  unsaveMentor,
} from "@/services/savedMentorService";
import {
  getLearnerProgressSummary,
  subscribeToRoadmapProgress,
  type LearnerProgressSummary,
} from "@/services/roadmapProgressService";
import { useToast } from "@/context/ToastContext";
import { getErrorMessage } from "@/lib/network";
import type { CourseEnrollment, Session, Workshop } from "@/types";
import { useEffect, useState, useCallback } from "react";

const learningTools = [
  {
    icon: Sparkles,
    title: "AI Career Advisor",
    description: "Get guidance on your career or learning direction.",
    action: "Ask Career Advisor",
    href: "/learner/career-advisor",
  },
  {
    icon: Wand2,
    title: "AI Roadmap Generator",
    description: "Build a learning plan with phases, projects, and milestones.",
    action: "Generate AI Roadmap",
    href: "/learner/roadmap/create",
  },
];

export function LearnerDashboard() {
  const { user } = useAuth();
  const { show } = useToast();
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [courseEnrollments, setCourseEnrollments] = useState<CourseEnrollment[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [progressSummary, setProgressSummary] =
    useState<LearnerProgressSummary | null>(null);

  const refreshProgress = useCallback(async () => {
    if (!user) return;
    const summary = await getLearnerProgressSummary(user.id);
    setProgressSummary(summary);
  }, [user]);

  const refreshWorkshops = useCallback(async () => {
    if (!user) return;
    try {
      const currentWorkshops = await getLearnerWorkshops(user.id);
      setWorkshops(
        currentWorkshops.filter((workshop) => workshop.status === "published"),
      );
    } catch (error) {
      show(
        getErrorMessage(
          error,
          "Could not refresh your workshop registrations.",
        ),
        "error",
      );
    }
  }, [show, user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void Promise.all([
      getSessionsForLearner(user.id),
      getSavedMentorIds(user.id),
      getLearnerProgressSummary(user.id),
      getLearnerWorkshops(user.id),
      getLearnerCourseEnrollments(user.id),
    ])
      .then(([sess, saved, prog, events, enrollments]) => {
        if (!active) return;
        setWorkshops(events.filter((w) => w.status === "published"));
        setState("ready");
        setSessions(sess);
        setSavedIds(new Set(saved));
        setProgressSummary(prog);
        setCourseEnrollments(enrollments);
      })
      .catch(() => {
        if (active) setState("error");
      });
    const unsubscribe = subscribeToRoadmapProgress(user.id, () => {
      void refreshProgress().catch(() => {
        if (active) show("Could not refresh your progress.", "error");
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user, refreshProgress, show]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (state === "ready" && !document.hidden) void refreshWorkshops();
    };
    window.addEventListener("focus", refreshWhenVisible);
    window.addEventListener("pageshow", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener("pageshow", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refreshWorkshops, state]);

  useEffect(() => {
    if (state === "ready" && window.location.hash === "#recommended-mentors") {
      document.getElementById("recommended-mentors")?.scrollIntoView();
    }
  }, [state]);

  if (!user) return null;
  const latestRoadmap = progressSummary?.roadmaps[0] ?? null;
  const upcomingSessions = sessions.filter(
    (s) => s.status === "accepted" || s.status === "pending",
  );
  if (state !== "ready") {
    const isLoading = state === "loading";
    const StatusIcon = isLoading ? LoaderCircle : AlertCircle;

    return (
      <DashboardLayout variant="learner-dashboard">
        <div
          role={isLoading ? "status" : "alert"}
          className="flex items-start gap-3 rounded-xl border border-ink-200 bg-ink-800 p-4 text-sm leading-6 text-ink-400"
        >
          <StatusIcon
            className={`mt-0.5 size-5 shrink-0 text-brand-800 ${isLoading ? "motion-safe:animate-spin" : ""}`}
            aria-hidden="true"
          />
          {isLoading
            ? "Loading dashboard…"
            : "Could not load your dashboard. Please refresh."}
        </div>
      </DashboardLayout>
    );
  }

  const handleSaveToggle = async (mentorId: string) => {
    const wasSaved = savedIds.has(mentorId);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (wasSaved) next.delete(mentorId);
      else next.add(mentorId);
      return next;
    });
    try {
      if (wasSaved) {
        await unsaveMentor(user.id, mentorId);
        show("Mentor removed from saved.", "info");
      } else {
        await saveMentor(user.id, mentorId);
        show("Mentor saved!", "success");
      }
    } catch (err) {
      console.error(err);
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (wasSaved) next.add(mentorId);
        else next.delete(mentorId);
        return next;
      });
      show("Failed to update saved mentors.", "error");
    }
  };

  return (
    <DashboardLayout variant="learner-dashboard">
      <div className="space-y-8 sm:space-y-9">
        <header>
          <h1 className="break-words text-page-title font-heading font-bold tracking-tight">
            <DashboardGreeting />
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-400">
            Continue your learning journey where you left off.
          </p>
        </header>

        <div className="grid items-start gap-x-8 gap-y-7 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            <LearnerRoadmapOverview
              roadmap={latestRoadmap}
              summary={progressSummary}
            />

            <section
              aria-labelledby="learner-courses-title"
              className="rounded-xl border border-ink-200 bg-ink-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 px-4 py-3">
                <div>
                  <h2 id="learner-courses-title" className="text-lg font-semibold tracking-tight">
                    My Courses
                  </h2>
                  <p className="mt-0.5 text-sm text-ink-400">
                    Official course enrolments, separate from pending enquiries
                  </p>
                </div>
                <Link
                  href="/learner/course-enquiries"
                  className="btn-ghost inline-flex min-h-11 items-center gap-1 px-2 text-sm text-brand-900 motion-reduce:transition-none"
                >
                  View all <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
              {courseEnrollments.length === 0 ? (
                <div className="flex items-start gap-3 p-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-800">
                    <BookOpenCheck className="size-[18px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">No accepted course enrolments yet</p>
                    <p className="mt-1 text-sm text-ink-400">
                      A mentor must accept your course enquiry before it appears here.
                    </p>
                    <Link
                      href="/learner/course-enquiries"
                      className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-brand-900 hover:underline"
                    >
                      View course enquiries
                    </Link>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-ink-200">
                  {courseEnrollments.slice(0, 3).map((enrollment) => (
                    <li key={enrollment.id} className="space-y-2 px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="break-words text-sm font-semibold">{enrollment.courseTitle}</h3>
                          <p className="mt-0.5 text-xs text-ink-400">
                            Mentor: {enrollment.mentorName} · Enrolled{" "}
                            {new Date(enrollment.enrolledAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </p>
                        </div>
                        <Badge
                          variant={
                            enrollment.status === "active"
                              ? "green"
                              : enrollment.status === "completed"
                                ? "brand"
                                : "gray"
                          }
                        >
                          {enrollment.status === "active"
                            ? "Active"
                            : enrollment.status === "completed"
                              ? "Completed"
                              : "Cancelled"}
                        </Badge>
                      </div>
                      <p className="line-clamp-2 text-sm text-ink-400">{enrollment.courseDescription}</p>
                      <div className="flex flex-wrap gap-3 text-xs text-ink-400">
                        <span>{enrollment.courseCategory} · {enrollment.courseDuration}</span>
                        {enrollment.mentorId && (
                          <Link
                            href={`/mentors/${encodeURIComponent(enrollment.mentorId)}`}
                            className="font-semibold text-brand-900 hover:underline"
                          >
                            View mentor
                          </Link>
                        )}
                        {enrollment.conversationId && (
                          <Link
                            href={`/learner/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}
                            className="inline-flex items-center gap-1 font-semibold text-brand-900 hover:underline"
                          >
                            <MessageSquareText className="size-3.5" aria-hidden="true" />
                            Conversation
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="learner-tools-title">
              <h2
                id="learner-tools-title"
                className="mb-3 text-lg font-semibold tracking-tight"
              >
                Learning tools
              </h2>
              <ul className="divide-y divide-ink-200 rounded-xl border border-ink-200 bg-ink-800">
                {learningTools.map(
                  ({ icon: ToolIcon, title, description, action, href }) => (
                    <li
                      key={href}
                      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"
                    >
                      <span className="grid size-9 place-items-center rounded-lg bg-brand-50 text-brand-800">
                        <ToolIcon className="size-[18px]" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold">{title}</h3>
                        <p className="mt-1 text-sm leading-snug text-ink-400">
                          {description}
                        </p>
                      </div>
                      <Link
                        href={href}
                        className="btn-ghost col-start-2 min-h-11 max-w-full justify-self-start text-sm text-brand-900 motion-reduce:transition-none sm:col-start-3"
                      >
                        {action}
                        <ArrowRight
                          className="size-4 shrink-0"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ),
                )}
              </ul>
            </section>
          </div>

          <LearnerAgenda
            upcomingSessions={upcomingSessions}
            recentActivity={progressSummary?.recentActivity ?? []}
          />
        </div>

        <section
          id="recommended-mentors"
          aria-labelledby="recommended-mentors-title"
          className="min-w-0 scroll-mt-24 border-t border-ink-200 pt-5"
        >
          <DiscoveryHeading
            id="recommended-mentors-title"
            label="Recommended mentors"
            href="/learner/mentors?view=all"
            actionLabel="View Other Mentors"
          />
          <RecommendedMentorList
            variant="learner-dashboard"
            learnerId={user.id}
            savedIds={savedIds}
            onSaveToggle={handleSaveToggle}
            limit={3}
          />
        </section>

        <section
          aria-labelledby="recommended-workshops-title"
          className="min-w-0 border-t border-ink-200 pt-5"
        >
          <DiscoveryHeading
            id="recommended-workshops-title"
            label="Recommended workshops"
            href="/learner/workshops"
          />
          {workshops.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl border border-ink-200 bg-ink-800 p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink-100 text-ink-400">
                <BookOpen className="size-[18px]" aria-hidden="true" />
              </span>
              <p className="text-sm text-ink-400">
                No published workshops yet.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {workshops.slice(0, 3).map((workshop) => (
                <WorkshopCard
                  variant="learner-dashboard"
                  key={workshop.id}
                  workshop={workshop}
                  isRegistered={workshop.registeredLearnerIds.includes(user.id)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}

function DiscoveryHeading({
  id,
  label,
  href,
  actionLabel,
}: {
  id: string;
  label: string;
  href: string;
  actionLabel?: string;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
      <h2
        id={id}
        className="min-w-0 text-lg font-semibold tracking-tight sm:text-xl"
      >
        {label}
      </h2>
      <Link
        href={href}
        aria-label={actionLabel ?? `View all ${label.toLowerCase()}`}
        className="btn-ghost min-h-11 shrink-0 px-2 text-sm text-brand-900 motion-reduce:transition-none"
      >
        {actionLabel ?? "View all"}{" "}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  );
}

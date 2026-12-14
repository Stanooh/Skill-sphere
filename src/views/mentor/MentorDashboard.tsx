"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  LoaderCircle,
  MessageSquare,
  Star,
  UserCircle,
  Users,
} from "lucide-react";
import {
  DashboardLayout,
  PageHeader,
} from "@/components/layout/DashboardLayout";
import { DashboardGreeting } from "@/components/layout/DashboardGreeting";
import { EmptyState } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { useAuth } from "@/context/AuthContext";
import { getErrorMessage } from "@/lib/network";
import { getMyMentorProfile } from "@/services/mentorProfileService";
import {
  getMentorRatingSummary,
  getMentorReviews,
} from "@/services/mentorReviewService";
import { fetchRecommendationsForMentor } from "@/services/recommendationService";
import { getSessionsForMentor } from "@/services/sessionService";
import { getMentorWorkshops } from "@/services/workshopService";
import { getMentorCourseEnrollments } from "@/services/courseService";
import type {
  Availability,
  CourseEnrollment,
  MentorProfile,
  MentorRatingSummary,
  MentorReview,
  Session,
  StudentRecommendation,
  Workshop,
  WorkshopStatus,
} from "@/types";

type DashboardState = "loading" | "ready" | "error";
type RecommendationsState =
  | { status: "loading" }
  | {
      status: "ready";
      userId: string;
      recommendations: StudentRecommendation[];
    }
  | { status: "error"; userId: string; message: string };

const availabilityConfig: Record<Availability, string> = {
  available: "Available",
  limited: "Limited availability",
  unavailable: "Unavailable",
};

const workshopStatusConfig: Record<
  WorkshopStatus,
  { label: string; variant: "gray" | "green" | "brand" | "red" }
> = {
  draft: { label: "Draft", variant: "gray" },
  published: { label: "Published", variant: "green" },
  completed: { label: "Completed", variant: "brand" },
  cancelled: { label: "Cancelled", variant: "red" },
};

function formatSessionDay(value: string) {
  return new Date(value).toLocaleDateString(undefined, { weekday: "short" });
}

function formatSessionDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatWorkshopDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function MentorDashboard() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<MentorProfile | null>(null);
  const [reviews, setReviews] = useState<MentorReview[]>([]);
  const [ratingSummary, setRatingSummary] =
    useState<MentorRatingSummary | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [courseEnrollments, setCourseEnrollments] = useState<CourseEnrollment[]>([]);
  const [state, setState] = useState<DashboardState>("loading");
  const [recommendationsState, setRecommendationsState] =
    useState<RecommendationsState>({ status: "loading" });
  const [recommendationsRetry, setRecommendationsRetry] = useState(0);
  const [snapshotTime, setSnapshotTime] = useState<number | null>(null);

  useEffect(() => {
    if (!user) return;

    let active = true;
    Promise.all([
      getMyMentorProfile(user.id),
      getMentorReviews(user.id),
      getMentorRatingSummary(user.id),
      getSessionsForMentor(user.id),
      getMentorWorkshops(user.id),
      getMentorCourseEnrollments(user.id),
    ])
      .then(
        ([
          profileData,
          reviewsData,
          summaryData,
          sessionsData,
          workshopsData,
          courseEnrollmentsData,
        ]) => {
          if (!active) return;
          setProfile(profileData);
          setReviews(reviewsData);
          setRatingSummary(summaryData);
          setSessions(sessionsData);
          setWorkshops(workshopsData);
          setCourseEnrollments(courseEnrollmentsData);
          setSnapshotTime(Date.now());
          setState("ready");
        },
      )
      .catch((error) => {
        if (!active) return;
        console.error("Failed to load mentor dashboard:", error);
        setState("error");
      });
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;

    let active = true;
    fetchRecommendationsForMentor(user.id)
      .then((recommendations) => {
        if (active)
          setRecommendationsState({
            status: "ready",
            userId: user.id,
            recommendations,
          });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Failed to load mentor recommendations:", error);
        setRecommendationsState({
          status: "error",
          userId: user.id,
          message: getErrorMessage(
            error,
            "Could not load your written recommendations. Please try again.",
          ),
        });
      });

    return () => {
      active = false;
    };
  }, [user, recommendationsRetry]);

  const currentRecommendationsState =
    recommendationsState.status !== "loading" &&
    recommendationsState.userId !== user?.id
      ? { status: "loading" as const }
      : recommendationsState;

  if (!user) return null;

  if (state !== "ready") {
    return (
      <DashboardLayout title="Mentor Dashboard" variant="mentor-dashboard">
        <div
          className="card flex min-h-48 flex-col items-center justify-center gap-3 p-8 text-center"
          role={state === "loading" ? "status" : "alert"}
        >
          {state === "loading" ? (
            <>
              <LoaderCircle
                className="h-7 w-7 animate-spin text-brand-800 motion-reduce:animate-none"
                aria-hidden="true"
              />
              <p className="text-sm text-ink-500">
                Loading your mentor workspace…
              </p>
            </>
          ) : (
            <>
              <AlertCircle
                className="h-7 w-7 text-red-500"
                aria-hidden="true"
              />
              <p className="font-semibold text-ink">
                Unable to load your dashboard
              </p>
              <p className="text-sm text-ink-500">
                Please refresh the page to try again.
              </p>
            </>
          )}
        </div>
      </DashboardLayout>
    );
  }

  const pendingRequests = sessions.filter(
    (session) => session.status === "pending",
  );
  const upcomingSessions = sessions.filter(
    (session) =>
      session.status === "accepted" &&
      new Date(session.scheduledDate).getTime() >= (snapshotTime ?? 0),
  );
  const profileComplete = profile?.profileComplete === true;
  const availability = profile
    ? availabilityConfig[profile.availability]
    : null;
  const totalReviews = ratingSummary?.totalReviews ?? profile?.reviewCount ?? 0;
  const averageRating = ratingSummary?.averageRating ?? profile?.rating ?? 0;

  return (
    <DashboardLayout title="Mentor Dashboard" variant="mentor-dashboard">
      <PageHeader
        title={<DashboardGreeting />}
        description="Your mentorship workspace: stay on top of sessions, requests, and learner support."
        action={
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link
              href="/mentor/requests"
              className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-4"
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              Review requests
              {pendingRequests.length > 0 && (
                <span
                  className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold"
                  aria-label={`${pendingRequests.length} pending`}
                >
                  {pendingRequests.length}
                </span>
              )}
            </Link>
            <Link
              href="/mentor/profile"
              className="btn-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              Manage availability
            </Link>
          </div>
        }
      />

      <section
        className="mb-6 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-ink-200 bg-ink-200 sm:grid-cols-3"
        aria-label="Mentor status"
      >
        <div className="flex items-center gap-3 bg-white px-4 py-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-800">
            <UserCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-ink-500">Profile</p>
            <p className="text-sm font-semibold text-ink">
              {profileComplete ? "Ready for learners" : "Needs completion"}
            </p>
          </div>
          <Badge variant={profileComplete ? "green" : "amber"}>
            {profileComplete ? "Complete" : "Incomplete"}
          </Badge>
        </div>
        <div className="flex items-center gap-3 bg-white px-4 py-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-500">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-ink-500">Availability</p>
            <p className="text-sm font-semibold text-ink">
              {availability ?? "Not set up"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 bg-white px-4 py-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-50 text-green-700">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-ink-500">Mentor access</p>
            <p className="text-sm font-semibold text-ink">Approved workspace</p>
          </div>
        </div>
      </section>

      {!profileComplete && (
        <div
          className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4"
          role="status"
        >
          <AlertCircle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-400"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-amber-200">
              Complete your mentor profile
            </p>
            <p className="mt-1 text-sm text-amber-200">
              A complete profile helps learners understand your expertise and
              mentorship style.
            </p>
          </div>
          <Link
            href="/mentor/profile"
            className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-amber-200 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
          >
            Update profile <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <section
          className="card overflow-hidden lg:col-span-3"
          aria-labelledby="upcoming-sessions-heading"
        >
          <div className="flex items-center justify-between gap-4 border-b border-ink-100 px-5 py-4">
            <div className="min-w-0">
              <h2
                id="upcoming-sessions-heading"
                className="text-lg font-bold text-ink"
              >
                Upcoming sessions
              </h2>
              <p className="mt-0.5 text-sm text-ink-500">
                Your confirmed mentorship schedule
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Badge variant={upcomingSessions.length > 0 ? "green" : "gray"}>
                {upcomingSessions.length} scheduled
              </Badge>
              <Link
                href="/mentor/sessions"
                className="hidden items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800 sm:inline-flex"
              >
                View all <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
          {upcomingSessions.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title="No upcoming sessions"
              description="Accepted mentorship sessions will appear here."
              action={
                <Link
                  href="/mentor/sessions"
                  className="btn-secondary btn-sm inline-flex min-h-10 items-center justify-center gap-2"
                >
                  Open sessions
                </Link>
              }
              className="!py-8"
            />
          ) : (
            <ul className="divide-y divide-ink-100">
              {upcomingSessions.slice(0, 4).map((session) => (
                <li
                  key={session.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <time
                      dateTime={session.scheduledDate}
                      className="flex w-12 shrink-0 flex-col items-center border-r border-ink-100 pr-3 text-center"
                    >
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">
                        {formatSessionDay(session.scheduledDate)}
                      </span>
                      <span className="text-sm font-bold text-ink">
                        {formatSessionDate(session.scheduledDate)}
                      </span>
                    </time>
                    <Avatar
                      src={session.learnerAvatar}
                      name={session.learnerName || "SkillSphere Learner"}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink">
                        {session.title}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-ink-500">
                        with{" "}
                        <span className="font-medium text-ink-700">
                          {session.learnerName || "SkillSphere Learner"}
                        </span>
                        {" · "}
                        {session.durationMinutes} min
                      </p>
                    </div>
                  </div>
                  <Badge variant="green">Confirmed</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          className="card overflow-hidden lg:col-span-2"
          aria-labelledby="pending-requests-heading"
        >
          <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-4">
            <div className="min-w-0">
              <h2
                id="pending-requests-heading"
                className="text-lg font-bold text-ink"
              >
                Mentorship requests
              </h2>
              <p className="mt-0.5 text-sm text-ink-500">
                Learners waiting for your response
              </p>
            </div>
            <Badge variant={pendingRequests.length > 0 ? "amber" : "gray"}>
              {pendingRequests.length} pending
            </Badge>
          </div>
          {pendingRequests.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="You're all caught up"
              description="New mentorship requests will show up here."
              className="!py-8"
            />
          ) : (
            <ul className="divide-y divide-ink-100">
              {pendingRequests.slice(0, 4).map((request) => (
                <li
                  key={request.id}
                  className="flex items-start gap-3 px-5 py-4"
                >
                  <Avatar
                    src={request.learnerAvatar}
                    name={request.learnerName || "SkillSphere Learner"}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-ink">
                      {request.title}
                    </p>
                    <p className="mt-1 break-words text-xs text-ink-500">
                      {request.learnerName || "SkillSphere Learner"}
                    </p>
                    <p className="mt-1 text-xs text-ink-400">
                      {formatSessionDate(request.scheduledDate)} ·{" "}
                      {request.durationMinutes} min
                    </p>
                  </div>
                  <Link
                    href={`/mentor/requests?requestId=${encodeURIComponent(request.id)}`}
                    className="btn-secondary btn-sm inline-flex min-h-10 shrink-0 items-center justify-center"
                    aria-label={`Review request from ${request.learnerName || "learner"}`}
                  >
                    Review
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {pendingRequests.length > 0 && (
            <div className="border-t border-ink-100 px-5 py-3">
              <Link
                href="/mentor/requests"
                className="inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
              >
                Manage all requests{" "}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-5">
        <section
          className="card p-5 lg:col-span-3"
          aria-labelledby="workshops-heading"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 id="workshops-heading" className="text-lg font-bold text-ink">
                My workshops
              </h2>
              <p className="mt-0.5 text-sm text-ink-500">
                Your workshop activity
              </p>
            </div>
            <Link
              href="/mentor/workshops"
              className="inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
            >
              Manage <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          {workshops.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="h-6 w-6" />}
              title="No workshops yet"
              description="Your workshops will appear here when you create them."
              action={
                <Link
                  href="/mentor/workshops"
                  className="btn-secondary btn-sm inline-flex min-h-10 items-center justify-center gap-2"
                >
                  Open workshops
                </Link>
              }
              className="!py-8"
            />
          ) : (
            <ul className="divide-y divide-ink-100">
              {workshops.slice(0, 4).map((workshop) => {
                const status = workshopStatusConfig[workshop.status];
                return (
                  <li
                    key={workshop.id}
                    className="flex flex-col gap-2 py-3 first:pt-1 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink">
                        {workshop.title}
                      </p>
                      <p className="mt-1 text-xs text-ink-500">
                        {formatWorkshopDate(workshop.date)} ·{" "}
                        {workshop.registeredCount}/{workshop.capacity}{" "}
                        registered
                      </p>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          className="card p-5 lg:col-span-2"
          aria-labelledby="supporting-tools-heading"
        >
          <div className="mb-3">
            <h2
              id="supporting-tools-heading"
              className="text-lg font-bold text-ink"
            >
              Supporting tools
            </h2>
            <p className="mt-0.5 text-sm text-ink-500">
              Stay connected and support learners
            </p>
          </div>
          <nav aria-label="Mentor tools" className="divide-y divide-ink-100">
            <Link
              href="/mentor/student-recommendations"
              className="group flex items-center gap-3 py-3 first:pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-800">
                <Star className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">
                  Student recommendations
                </span>
                <span className="mt-0.5 block text-xs text-ink-500">
                  Review learners and publish recommendations
                </span>
              </span>
              <ArrowRight
                className="h-4 w-4 shrink-0 text-ink-400 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
            <Link
              href="/mentor/messages"
              className="group flex items-center gap-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-600">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">
                  Messages
                </span>
                <span className="mt-0.5 block text-xs text-ink-500">
                  Continue learner conversations
                </span>
              </span>
              <ArrowRight
                className="h-4 w-4 shrink-0 text-ink-400 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
            <Link
              href="/mentor/profile"
              className="group flex items-center gap-3 py-3 last:pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-600">
                <UserCircle className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">
                  Profile & availability
                </span>
                <span className="mt-0.5 block text-xs text-ink-500">
                  Update your mentor details and schedule
                </span>
              </span>
              <ArrowRight
                className="h-4 w-4 shrink-0 text-ink-400 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </nav>
        </section>
      </div>

      <section
        className="card mt-6 overflow-hidden"
        aria-labelledby="course-enrollments-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-4">
          <div>
            <h2 id="course-enrollments-heading" className="text-lg font-bold text-ink">
              Course enrolments
            </h2>
            <p className="mt-0.5 text-sm text-ink-500">
              Learners officially enrolled in your courses
            </p>
          </div>
          <Link
            href="/mentor/courses?tab=enrollments"
            className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
          >
            View enrolments <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {courseEnrollments.length === 0 ? (
          <EmptyState
            icon={<BookOpenCheck className="h-6 w-6" />}
            title="No enrolled course learners yet"
            description="When you accept an eligible course enquiry, the learner will appear here."
            className="!py-8"
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {courseEnrollments.slice(0, 4).map((enrollment) => (
              <li
                key={enrollment.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-ink">
                    {enrollment.learnerName}
                  </p>
                  <p className="mt-0.5 break-words text-xs text-ink-500">
                    {enrollment.courseTitle} · Enrolled{" "}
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
                {enrollment.conversationId && (
                  <Link
                    href={`/mentor/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}
                    className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800"
                  >
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    Conversation
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className="card mt-6 p-5"
        aria-labelledby="written-recommendations-heading"
      >
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2
              id="written-recommendations-heading"
              className="text-lg font-bold text-ink"
            >
              My written recommendations
            </h2>
            <p className="mt-0.5 text-sm text-ink-500">
              Professional recommendations you have written for learners
            </p>
          </div>
          <Link
            href="/mentor/student-recommendations"
            className="inline-flex min-h-10 shrink-0 items-center gap-1 self-start text-sm font-semibold text-brand-800 hover:text-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-800 sm:self-auto"
          >
            Manage recommendations{" "}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {currentRecommendationsState.status === "loading" ? (
          <div
            className="flex min-h-32 flex-col items-center justify-center gap-3 py-6"
            role="status"
          >
            <LoaderCircle
              className="h-6 w-6 animate-spin text-brand-800 motion-reduce:animate-none"
              aria-hidden="true"
            />
            <p className="text-sm text-ink-500">
              Loading your recommendations…
            </p>
          </div>
        ) : currentRecommendationsState.status === "error" ? (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <p role="alert" className="break-words text-sm text-red-200">
                {currentRecommendationsState.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setRecommendationsState({ status: "loading" });
                setRecommendationsRetry((retry) => retry + 1);
              }}
              className="btn-secondary inline-flex min-h-10 shrink-0 items-center justify-center px-3 text-sm"
            >
              Try again
            </button>
          </div>
        ) : currentRecommendationsState.recommendations.length === 0 ? (
          <EmptyState
            icon={<Star className="h-6 w-6" />}
            title="No written recommendations yet"
            description="Recommendations you write for learners will appear here."
            action={
              <Link
                href="/mentor/student-recommendations"
                className="btn-secondary btn-sm inline-flex min-h-10 items-center justify-center"
              >
                Write a recommendation
              </Link>
            }
            className="!py-8"
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {currentRecommendationsState.recommendations.map(
              (recommendation) => (
                <li
                  key={recommendation.id}
                  className="min-w-0 py-4 first:pt-2 last:pb-1"
                >
                  <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-ink-500">
                      Written on{" "}
                      <time dateTime={recommendation.createdAt}>
                        {new Date(recommendation.createdAt).toLocaleDateString(
                          undefined,
                          {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          },
                        )}
                      </time>
                      {recommendation.updatedAt !== recommendation.createdAt &&
                        " · Edited"}
                    </p>
                    <Badge
                      variant={
                        recommendation.studentApprovalStatus === "accepted"
                          ? "green"
                          : recommendation.studentApprovalStatus === "pending"
                            ? "amber"
                            : "gray"
                      }
                    >
                      {recommendation.studentApprovalStatus === "accepted"
                        ? "Learner consent received"
                        : recommendation.studentApprovalStatus === "pending"
                          ? "Pending learner review"
                          : "Declined by learner"}
                    </Badge>
                  </div>
                  <p className="break-words whitespace-pre-wrap text-sm leading-relaxed text-ink-700">
                    {recommendation.recommendation}
                  </p>
                </li>
              ),
            )}
          </ul>
        )}
      </section>

      <section className="mt-6" aria-label="Mentor reviews">
        <div className="mb-3">
          <h2 className="text-lg font-bold text-ink">Reviews & ratings</h2>
          <p className="mt-0.5 text-sm text-ink-500">
            Feedback shared by learners you have supported
          </p>
        </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="card p-5">
            <div className="flex items-center gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Overall rating
                </p>
                <p className="mt-1 text-3xl font-bold text-ink">
                  {totalReviews > 0 ? averageRating.toFixed(1) : "—"}
                </p>
              </div>
              <div className="min-w-0">
                <div
                  role="img"
                  aria-label={`${averageRating.toFixed(1)} out of 5 stars`}
                  className="flex items-center gap-0.5"
                >
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`h-4 w-4 ${
                        averageRating >= star
                          ? "fill-amber-400 text-amber-400"
                          : averageRating >= star - 0.5
                            ? "fill-amber-400/50 text-amber-400"
                            : "text-ink-200"
                      }`}
                      aria-hidden="true"
                    />
                  ))}
                </div>
                <p className="mt-1 text-xs text-ink-500">
                  {totalReviews} {totalReviews === 1 ? "review" : "reviews"}
                </p>
              </div>
            </div>
            <div className="mt-5 space-y-2.5">
              {[5, 4, 3, 2, 1].map((stars) => {
                const count =
                  ratingSummary?.distribution[stars as 1 | 2 | 3 | 4 | 5] ?? 0;
                const percentage =
                  totalReviews > 0 ? (count / totalReviews) * 100 : 0;
                return (
                  <div key={stars} className="flex items-center gap-2 text-xs">
                    <span className="w-3 text-right font-medium text-ink-500">
                      {stars}
                    </span>
                    <Star
                      className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                      aria-hidden="true"
                    />
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100">
                      <div
                        className="h-full rounded-full bg-amber-400 transition-[width] duration-300 motion-reduce:transition-none"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                    <span className="w-5 text-right text-ink-400">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card p-5 lg:col-span-2">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-ink">Learner reviews</h3>
                <p className="mt-0.5 text-xs text-ink-500">
                  Most recent feedback
                </p>
              </div>
              <Badge variant="gray">{reviews.length} total</Badge>
            </div>
            {reviews.length === 0 ? (
              <EmptyState
                icon={<Star className="h-6 w-6" />}
                title="No reviews yet"
                description="Learner feedback will appear here after a mentorship."
                className="!py-8"
              />
            ) : (
              <ul className="divide-y divide-ink-100">
                {reviews.map((review) => (
                  <li key={review.id} className="flex gap-3 py-4 first:pt-2">
                    <Avatar
                      src={review.learnerAvatar}
                      name={review.learnerName || "SkillSphere Learner"}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <p className="text-sm font-semibold text-ink">
                          {review.learnerName || "SkillSphere Learner"}
                        </p>
                        <time
                          dateTime={review.createdAt}
                          className="text-xs text-ink-400"
                        >
                          {new Date(review.createdAt).toLocaleDateString(
                            undefined,
                            { month: "short", day: "numeric", year: "numeric" },
                          )}
                        </time>
                      </div>
                      <div
                        role="img"
                        aria-label={`${review.rating} out of 5 stars`}
                        className="mt-1.5 flex items-center gap-0.5"
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`h-3.5 w-3.5 ${review.rating >= star ? "fill-amber-400 text-amber-400" : "text-ink-200"}`}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-ink-600">
                        {review.review ||
                          "Rating provided without written comment."}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </DashboardLayout>
  );
}

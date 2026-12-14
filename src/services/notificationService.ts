import { createClient } from "@/lib/supabase/client";
import { getErrorMessage, handleRealtimeStatus } from "@/lib/network";
import type { Notification } from "@/types";

type DbNotification = {
  id: string;
  user_id: string;
  notification_type: string;
  title: string;
  message: string;
  read: boolean;
  related_application_id: string | null;
  related_entity_id: string | null;
  created_at: string;
};

function mapNotification(row: DbNotification): Notification {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.notification_type,
    title: row.title,
    message: row.message,
    read: row.read,
    createdAt: row.created_at,
    relatedApplicationId: row.related_application_id ?? undefined,
    relatedEntityId: row.related_entity_id ?? undefined,
  };
}

function reportError(operation: string, error: unknown): void {
  console.error(`[notifications] ${operation} failed`, error);
}

export async function getNotifications(
  userId: string,
): Promise<Notification[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .eq("read", false)
    .order("created_at", { ascending: false });

  if (error) {
    reportError("load notifications", error);
    throw new Error(
      getErrorMessage(
        error,
        "Could not load your notifications. Please try again.",
      ),
    );
  }
  return (data as DbNotification[]).map(mapNotification);
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read: true })
    .eq("id", notificationId)
    .eq("user_id", userId)
    .eq("read", false)
    .select("id");

  if (error) {
    reportError("mark notification read", error);
    throw new Error(
      getErrorMessage(
        error,
        "Could not update this notification. Please retry.",
      ),
    );
  }
}

export async function markNotificationsRead(
  userId: string,
  notificationIds: string[],
): Promise<string[]> {
  if (notificationIds.length === 0) return [];

  const supabase = createClient();
  const { data, error } = await supabase
    .from("notifications")
    .update({ read: true })
    .in("id", notificationIds)
    .eq("user_id", userId)
    .eq("read", false)
    .select("id");

  if (error) {
    reportError("mark notifications read", error);
    throw new Error(
      getErrorMessage(
        error,
        "Could not mark notifications as read. Please retry.",
      ),
    );
  }
  return (data ?? []).map((row) => row.id);
}

const notificationSubscribers = new Map<
  string,
  {
    channel: ReturnType<ReturnType<typeof createClient>["channel"]>;
    callbacks: Set<() => void>;
  }
>();

export function subscribeToNotifications(
  userId: string,
  onChange: () => void,
): () => void {
  const supabase = createClient();
  let subscription = notificationSubscribers.get(userId);
  if (subscription) {
    subscription.callbacks.add(onChange);
  } else {
    const callbacks = new Set([onChange]);
    const channel = supabase
      .channel(`notifications:${userId}:${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => callbacks.forEach((callback) => callback()),
      )
      .subscribe(handleRealtimeStatus);
    subscription = { channel, callbacks };
    notificationSubscribers.set(userId, subscription);
  }

  return () => {
    const current = notificationSubscribers.get(userId);
    if (!current) return;
    current.callbacks.delete(onChange);
    if (current.callbacks.size === 0) {
      notificationSubscribers.delete(userId);
      void supabase.removeChannel(current.channel);
    }
  };
}

export function getNotificationHref(
  notification: Notification,
  role: "learner" | "mentor" | "admin",
): string {
  const base =
    role === "learner" ? "/learner" : role === "mentor" ? "/mentor" : "/admin";
  const entityId = notification.relatedEntityId;

  switch (notification.type) {
    case "message_received":
      return entityId
        ? `${base}/messages?conversationId=${encodeURIComponent(entityId)}`
        : `${base}/messages`;
    case "mentorship_request":
    case "session_cancelled":
      if (role === "mentor") {
        return entityId
          ? `/mentor/requests?requestId=${encodeURIComponent(entityId)}`
          : "/mentor/requests";
      }
      return entityId
        ? `/learner/sessions?sessionId=${encodeURIComponent(entityId)}`
        : "/learner/sessions";
    case "session_accepted":
    case "session_declined":
    case "session_completed":
      if (role === "learner") {
        return entityId
          ? `/learner/sessions?sessionId=${encodeURIComponent(entityId)}`
          : "/learner/sessions";
      }
      return entityId
        ? `/mentor/sessions?sessionId=${encodeURIComponent(entityId)}`
        : "/mentor/sessions";
    case "mentor_review_received":
      return role === "mentor"
        ? "/mentor/profile"
        : entityId
          ? `/learner/mentors/${encodeURIComponent(entityId)}`
          : "/learner/mentors";
    case "workshop_update":
    case "workshop_published":
    case "workshop_registration":
      return role === "admin" ? "/admin/workshops" : `${base}/workshops`;
    case "course_enquiry":
      return role === "mentor" && entityId
        ? `/mentor/courses?tab=enquiries&enquiryId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "course_enquiry_response":
      return role === "learner" && entityId
        ? `/learner/course-enquiries?enquiryId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "course_enrollment_accepted":
      return role === "learner" && entityId
        ? `/learner/course-enquiries?enrollmentId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "course_milestone_submission":
      return role === "mentor" && entityId
        ? `/mentor/courses?tab=enrollments&enrollmentId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "course_milestone_approved":
    case "course_milestone_changes_requested":
      return role === "learner" && entityId
        ? `/learner/course-enquiries?enrollmentId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "course_completion_request":
      return role === "mentor" && entityId
        ? `/mentor/courses?tab=completion-reviews&completionRequestId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "course_completion_approved":
    case "course_completion_rejected":
      return role === "learner" && entityId
        ? `/learner/course-enquiries?completionRequestId=${encodeURIComponent(entityId)}`
        : "/notifications";
    case "recommendation_received":
      return role === "learner"
        ? "/learner/profile#recommendations"
        : "/mentor/student-recommendations";
    case "employer_contact":
      return "/learner/profile#inquiries";
    case "contact_reply":
      return role === "admin" ? "/notifications" : `${base}/messages`;
    case "mentor_approved":
    case "competency_verified":
    case "identity_verification":
      return role === "mentor" ? "/mentor/verification" : "/learner";
    case "application_submitted":
      return role === "mentor" ? "/mentor/apply" : "/admin/verification";
    case "application_review_required":
      return "/admin/verification";
    case "mentor_interview":
      return role === "mentor" ? "/mentor/verification" : "/admin/verification";
    case "roadmap_update":
      return "/learner/roadmap";
    case "progress_update":
      return "/learner/progress";
    case "career_advisor_update":
      return "/learner/career-advisor";
    default:
      return "/notifications";
  }
}

const TYPE_LABELS: Record<string, string> = {
  mentorship_request: "Mentorship Request",
  session_accepted: "Session Accepted",
  session_declined: "Session Declined",
  session_cancelled: "Request Cancelled",
  session_completed: "Session Completed",
  message_received: "Message",
  mentor_review_received: "Rating & Review",
  workshop_update: "Workshop",
  workshop_published: "Workshop",
  workshop_registration: "Workshop",
  course_enquiry: "Course Enquiry",
  course_enquiry_response: "Course Enquiry",
  course_enrollment_accepted: "Course Enrolment",
  course_milestone_submission: "Milestone Submission",
  course_milestone_approved: "Milestone Review",
  course_milestone_changes_requested: "Milestone Review",
  course_completion_request: "Completion Review",
  course_completion_approved: "Course Completion",
  course_completion_rejected: "Course Completion",
  recommendation_received: "Recommendation",
  employer_contact: "Opportunity",
  contact_reply: "Inquiry Reply",
  mentor_approved: "Verification",
  competency_verified: "Verification",
  identity_verification: "Verification",
  application_submitted: "Application",
  application_review_required: "Admin Review",
  mentor_interview: "Mentor Interview",
  roadmap_update: "Roadmap",
  progress_update: "Progress",
  career_advisor_update: "Career Advisor",
};

export function getNotificationTypeLabel(type: string): string {
  return TYPE_LABELS[type] ?? "Update";
}

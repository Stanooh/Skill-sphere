import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/network";

const pendingClaims = new Map<string, Promise<boolean>>();

export function claimFirstDashboardVisit(userId: string): Promise<boolean> {
  const pending = pendingClaims.get(userId);
  if (pending) return pending;

  const request = Promise.resolve(
    createClient().rpc("claim_first_dashboard_visit", { p_user_id: userId }),
  )
    .then(({ data, error }) => {
      if (error) {
        throw new Error(
          getErrorMessage(error, "Could not load your dashboard greeting."),
        );
      }
      if (typeof data !== "boolean") {
        throw new Error("Could not determine your dashboard visit status.");
      }
      return data;
    })
    .finally(() => {
      if (pendingClaims.get(userId) === request) pendingClaims.delete(userId);
    });

  pendingClaims.set(userId, request);
  return request;
}

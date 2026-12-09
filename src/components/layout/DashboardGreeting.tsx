"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { claimFirstDashboardVisit } from "@/services/dashboardGreetingService";

export function DashboardGreeting() {
  const { user } = useAuth();
  const userId = user?.id;
  const [visit, setVisit] = useState<{
    userId: string;
    isFirstVisit: boolean;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    void claimFirstDashboardVisit(userId)
      .then((isFirstVisit) => {
        if (active) setVisit({ userId, isFirstVisit });
      })
      .catch((error: unknown) => {
        console.error("[DashboardGreeting] visit claim failed:", error);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const isCurrentVisit = visit?.userId === user?.id;
  const prefix =
    isCurrentVisit && visit?.isFirstVisit === false
      ? "Welcome back"
      : "Welcome";
  const normalizedName = user?.name.trim() ?? "";
  const firstName =
    normalizedName &&
    !normalizedName.includes("@") &&
    normalizedName.toLowerCase() !== "user"
      ? normalizedName.split(/\s+/)[0]
      : "";

  return (
    <>
      {prefix}
      {firstName ? `, ${firstName}` : ""}
    </>
  );
}

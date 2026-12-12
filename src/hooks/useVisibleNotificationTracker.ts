"use client";

import { useCallback, useEffect, useRef } from "react";

export function useVisibleNotificationTracker(
  open: boolean,
  onViewed: (notificationId: string) => void,
) {
  const listRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const onViewedRef = useRef(onViewed);

  useEffect(() => {
    onViewedRef.current = onViewed;
  }, [onViewed]);

  const notificationRef = useCallback((element: HTMLButtonElement | null) => {
    if (element) observerRef.current?.observe(element);
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!open || !list || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
          const notificationId = (entry.target as HTMLElement).dataset.notificationId;
          if (notificationId) onViewedRef.current(notificationId);
        }
      },
      { root: list, threshold: 0.5 },
    );
    observerRef.current = observer;
    list
      .querySelectorAll<HTMLButtonElement>("[data-notification-id]")
      .forEach((element) => observer.observe(element));

    return () => {
      observer.disconnect();
      if (observerRef.current === observer) observerRef.current = null;
    };
  }, [open]);

  return { listRef, notificationRef };
}

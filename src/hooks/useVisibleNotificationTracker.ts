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

  const recordVisibleNotifications = useCallback(() => {
    const list = listRef.current;
    if (!open || !list) return;

    const bounds = list.getBoundingClientRect();
    const visibleLeft = bounds.left + list.clientLeft;
    const visibleTop = bounds.top + list.clientTop;
    const visibleRight = visibleLeft + list.clientWidth;
    const visibleBottom = visibleTop + list.clientHeight;

    list.querySelectorAll<HTMLButtonElement>("[data-notification-id]").forEach((element) => {
      const rect = element.getBoundingClientRect();
      const width = Math.max(
        0,
        Math.min(rect.right, visibleRight) - Math.max(rect.left, visibleLeft),
      );
      const height = Math.max(
        0,
        Math.min(rect.bottom, visibleBottom) - Math.max(rect.top, visibleTop),
      );
      const area = rect.width * rect.height;
      if (area > 0 && (width * height) / area >= 0.5) {
        const notificationId = element.dataset.notificationId;
        if (notificationId) onViewedRef.current(notificationId);
      }
    });
  }, [open]);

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

  return { listRef, notificationRef, recordVisibleNotifications };
}

"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

type Phase = "idle" | "loading" | "done";

// Give up waiting after this long so the bar can never get stuck on screen.
const SAFETY_TIMEOUT_MS = 15_000;

function sameDocument(url: URL) {
  return url.pathname === window.location.pathname && url.search === window.location.search;
}

/**
 * Thin bar along the top of the window while an in-app navigation is in flight.
 * Starts on clicks of same-origin links and on submits of GET filter forms
 * (<Form action="/path">); finishes when the URL changes.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [phase, setPhase] = useState<Phase>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The URL changed: the navigation has rendered.
  useEffect(() => {
    setPhase((current) => (current === "loading" ? "done" : current));
  }, [pathname, searchParams]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (phase === "loading") timer.current = setTimeout(() => setPhase("done"), SAFETY_TIMEOUT_MS);
    if (phase === "done") timer.current = setTimeout(() => setPhase("idle"), 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [phase]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download")) return;
      if (anchor.target && anchor.target !== "_self") return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (sameDocument(url)) return;
      setPhase("loading");
    }

    function onSubmit(event: SubmitEvent) {
      const form = event.target as HTMLFormElement | null;
      const action = form?.getAttribute("action");
      // Only navigation forms (GET to an app path). Forms that save data post with fetch
      // and show their own button spinners.
      if (!form || !action?.startsWith("/") || (form.method && form.method.toLowerCase() !== "get")) return;
      const url = new URL(action, window.location.href);
      const params = new URLSearchParams();
      new FormData(form).forEach((value, key) => {
        if (typeof value === "string") params.append(key, value);
      });
      url.search = params.toString() ? `?${params}` : "";
      if (sameDocument(url)) return;
      setPhase("loading");
    }

    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
    };
  }, []);

  if (phase === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5">
      <div className={phase === "loading" ? "nav-progress-bar nav-progress-loading" : "nav-progress-bar nav-progress-done"} />
    </div>
  );
}

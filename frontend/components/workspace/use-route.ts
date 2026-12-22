import { useCallback, useEffect, useRef, useState } from "react";
import type { ClaimState } from "@/lib/api";
import { claimStates } from "@/lib/claim-format";

export type Route = { view: "overview" } | { view: "upload" } | { view: "claims"; states: ClaimState[] } | { view: "claim"; id: string };

export function routeHash(route: Route): string {
  if (route.view === "claims") return `#claims${route.states.length ? `/${route.states.join(",")}` : ""}`;
  return route.view === "claim" ? `#claim/${encodeURIComponent(route.id)}` : `#${route.view}`;
}

function parse(hash: string): Route | null {
  const [view, rest = ""] = hash.replace(/^#/, "").split("/");
  if (view === "" || view === "overview") return { view: "overview" };
  if (view === "upload") return { view };
  if (view === "claims") return { view, states: rest.split(",").filter((state): state is ClaimState => claimStates.includes(state as ClaimState)) };
  if (view === "claim" && rest) { try { return { view, id: decodeURIComponent(rest) }; } catch { return null; } }
  return null;
}

/**
 * The current view, kept in the URL hash so that Back, reload and links work.
 * `guard` runs before leaving a view and may ask first; it calls its argument to continue.
 */
export function useRoute(guard: (proceed: () => void) => void, onShow: (route: Route) => void) {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash) ?? { view: "overview" });
  const latest = useRef({ route, guard, onShow });
  useEffect(() => { latest.current = { route, guard, onShow }; });

  const show = useCallback((next: Route) => {
    setRoute(next);
    latest.current.onShow(next);
    window.scrollTo(0, 0);
  }, []);
  const go = useCallback((next: Route) => {
    latest.current.guard(() => {
      if (window.location.hash !== routeHash(next)) window.history.pushState(null, "", routeHash(next));
      show(next);
    });
  }, [show]);

  useEffect(() => {
    const onPop = () => {
      const next = parse(window.location.hash);
      const current = latest.current.route;
      if (!next || routeHash(next) === routeHash(current)) return;
      let asking = true;
      latest.current.guard(() => {
        if (!asking) window.history.pushState(null, "", routeHash(next));
        show(next);
        asking = false;
      });
      // The guard is waiting for an answer: keep showing the address of the open claim.
      if (asking) { asking = false; window.history.pushState(null, "", routeHash(current)); }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [show]);

  return { route, go };
}

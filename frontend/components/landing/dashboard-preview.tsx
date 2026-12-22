"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Overview } from "@/components/workspace/overview";
import { Route, routeHash } from "@/components/workspace/use-route";
import type { ClaimOverview, ClaimSummary } from "@/lib/api";
import { createSampleSource } from "@/lib/claims-source";

/** The workspace's own Overview with the demo claims. Every button opens the demo workspace there. */
export function DashboardPreview() {
  const router = useRouter();
  const [data, setData] = useState<{ summary: ClaimSummary; overview: ClaimOverview } | null>(null);
  useEffect(() => {
    const source = createSampleSource();
    Promise.all([source.summary(), source.overview()]).then(([summary, overview]) => setData({ summary, overview }));
  }, []);
  const go = (route: Route) => router.push(`/demo${routeHash(route)}` as "/demo");
  if (!data) return <div className="h-[760px]" />;
  return <Overview title="h3" summary={data.summary} overview={data.overview} onGo={go} onOpen={(job) => go({ view: "claim", id: job.job_id })} />;
}

import type { Metadata } from "next";
import { DemoWorkspace } from "@/components/workspace/demo";

export const metadata: Metadata = {
  title: "Demo workspace · Mediclaim OS",
  description: "Review fictional medical claims: see what was flagged, compare values with the pages and record a decision. No account needed.",
};

export default function DemoPage() {
  return <DemoWorkspace />;
}

import type { Metadata } from "next";
import { DemoWorkspace } from "@/components/demo/workspace";

export const metadata: Metadata = {
  title: "Demo · Mediclaim OS",
  description: "Run a fictional medical claim PDF and explore its structured patient, discharge, and billing data with Mediclaim OS.",
};

export default function DemoPage() {
  return <DemoWorkspace />;
}

import type { Metadata } from "next";
import { DemoWorkspace } from "@/components/demo/workspace";

export const metadata: Metadata = {
  title: "Sample claim · Mediclaim OS",
  description: "Compare a fictional medical claim PDF with the patient, hospital stay and billing details taken from it.",
};

export default function DemoPage() {
  return <DemoWorkspace />;
}

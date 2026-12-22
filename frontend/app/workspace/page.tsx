import type { Metadata } from "next";
import { Workspace } from "@/components/workspace/workspace";

export const metadata: Metadata = {
  title: "Workspace · Mediclaim OS",
  description: "Upload medical claim PDFs, check the extracted values against their source pages and record review decisions.",
};

export default function WorkspacePage() {
  return <Workspace />;
}

import type { Metadata } from "next";
import localFont from "next/font/local";
import { HostedDemoNotice } from "@/components/hosted-demo-notice";
import "./tailwind.css";

const inter = localFont({
  src: "./fonts/inter-variable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Mediclaim OS · Review medical claims without retyping them",
  description: "Extract patient, policy, hospital stay and billing details from medical claim PDFs, check each value against its page and record your decision.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans antialiased"><HostedDemoNotice />{children}</body>
    </html>
  );
}

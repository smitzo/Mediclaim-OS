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
  title: "Mediclaim OS · Medical claim PDFs to validated JSON",
  description: "Mediclaim OS classifies every page of a medical claim PDF, routes pages to specialist extraction agents and returns one validated patient, discharge and billing record.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans antialiased"><HostedDemoNotice />{children}</body>
    </html>
  );
}

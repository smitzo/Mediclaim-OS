const CONTACT_EMAIL = "joshismit2812@gmail.com";

/** Shown on hosted free-tier deployments (NEXT_PUBLIC_HOSTED_DEMO=true). */
export function HostedDemoNotice() {
  if (process.env.NEXT_PUBLIC_HOSTED_DEMO !== "true") return null;
  return (
    <aside aria-label="About this demo" className="border-b border-white/10 bg-[#0b1027] px-4 py-2.5 text-center text-[13px] leading-5 text-white/80">
      <span className="font-semibold text-[#d9d0ff]">Demo on free hosting.</span>{" "}
      The first request after a quiet period can take about a minute. Don&apos;t upload real patient records.{" "}
      For a full deployment, contact{" "}
      <a href={`mailto:${CONTACT_EMAIL}`} className="rounded font-medium text-white underline underline-offset-4 hover:text-[#d9d0ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c9bbff]">
        {CONTACT_EMAIL}
      </a>.
    </aside>
  );
}

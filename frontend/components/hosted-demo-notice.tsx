const CONTACT_EMAIL = "joshismit2812@gmail.com";

/** Shown on hosted free-tier deployments (NEXT_PUBLIC_HOSTED_DEMO=true). */
export function HostedDemoNotice() {
  if (process.env.NEXT_PUBLIC_HOSTED_DEMO !== "true") return null;
  return (
    <aside aria-label="About this demo" className="border-b border-white/10 bg-[#0b1027] px-4 py-2.5 text-center text-[13px] leading-5 text-white/75">
      <span className="font-semibold text-[#d9d0ff]">Demo on free hosting.</span>{" "}
      Uploaded documents and results are temporary and may be cleared at any time, so please don&apos;t upload real patient records.{" "}
      For the full service, contact{" "}
      <a href={`mailto:${CONTACT_EMAIL}`} className="rounded font-medium text-white underline underline-offset-4 hover:text-[#d9d0ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c9bbff]">
        {CONTACT_EMAIL}
      </a>.
    </aside>
  );
}

export function BrandMark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl bg-[#c9bbff] text-[#0b1027] ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 32 32" className="h-[70%] w-[70%]" fill="none" stroke="currentColor" strokeLinejoin="round">
        <path d="M10 6.5h8.5L23 11v13.5a1.5 1.5 0 0 1-1.5 1.5h-11.5A1.5 1.5 0 0 1 8.5 24.5v-16.5A1.5 1.5 0 0 1 10 6.5Z" strokeWidth="2" />
        <path d="M18.5 6.5V11H23" strokeWidth="2" />
        <path d="M15.75 14v7M12.25 17.5h7" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Brand({ tone = "dark" }: { tone?: "dark" | "light" }) {
  return (
    <span className="inline-flex items-center gap-3 whitespace-nowrap">
      <BrandMark />
      <span className={`text-[17px] font-semibold tracking-tight ${tone === "dark" ? "text-white" : "text-slate-950"}`}>Mediclaim OS</span>
    </span>
  );
}

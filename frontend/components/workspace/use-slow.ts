import { useEffect, useState } from "react";

/** True once something has been pending long enough to need an explanation. */
export function useSlow(pending: boolean, delay = 4000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setSlow(true), delay);
    return () => { window.clearTimeout(timer); setSlow(false); };
  }, [pending, delay]);
  return slow;
}

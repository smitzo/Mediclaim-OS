"use client";

import { useEffect, useRef } from "react";
import { dangerButton, secondaryButton } from "@/components/ui";

export type Confirmation = { title: string; body: string; action: string; onConfirm: () => void };

/** A native modal dialog: it traps focus, closes on Escape and returns focus when it closes. */
export function ConfirmDialog({ confirmation, onClose }: { confirmation: Confirmation | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (confirmation) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirmation]);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="confirm-title" aria-describedby="confirm-body" className="m-auto w-[min(440px,calc(100vw-32px))] rounded-2xl p-6 text-slate-950 shadow-2xl backdrop:bg-[#070b1a]/60">
      <h2 id="confirm-title" className="text-lg font-semibold">{confirmation?.title}</h2>
      <p id="confirm-body" className="mt-2 text-sm leading-6 text-slate-600">{confirmation?.body}</p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onClose}>Cancel</button>
        <button type="button" className={dangerButton} onClick={() => { confirmation?.onConfirm(); onClose(); }}>{confirmation?.action}</button>
      </div>
    </dialog>
  );
}

"use client";

import { useEffect, useId, useRef } from "react";

export default function MessageDialog({ title, message, closeLabel, onClose }: {
  title: string;
  message: string;
  closeLabel: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
  }, []);

  return (
    <dialog ref={dialog} role="alertdialog" aria-labelledby={titleId} aria-describedby={messageId}
      onClose={onClose} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl border border-rose-100 bg-white p-6 shadow-xl backdrop:bg-slate-950/55">
      <h2 id={titleId} className="text-lg font-bold text-gray-950">{title}</h2>
      <p id={messageId} className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-600">{message}</p>
      <button type="button" onClick={() => dialog.current?.close()}
        className="mt-5 min-h-11 w-full rounded-full bg-primary px-4 text-sm font-semibold text-white">
        {closeLabel}
      </button>
    </dialog>
  );
}

"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
export default function ConfirmDialog({title, confirmLabel, cancelLabel, onConfirm, onClose}: {title:string; confirmLabel:string; cancelLabel:string; onConfirm:()=>void|Promise<void>; onClose:()=>void}) {
 const id=useId(), panel=useRef<HTMLDivElement>(null);
 const submitting = useRef(false);
 const [busy,setBusy]=useState(false), [error,setError]=useState("");
 useEffect(()=>{ const previous=document.activeElement as HTMLElement|null; const overflow=document.body.style.overflow; document.body.style.overflow="hidden"; panel.current?.querySelector("button")?.focus(); return ()=>{document.body.style.overflow=overflow;previous?.focus();}; },[]);
 return createPortal(<div className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-slate-950/60 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] backdrop-blur-sm" onClick={()=>{if(!busy)onClose();}}>
 <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby={id} className="max-h-full w-full min-w-0 max-w-sm overflow-y-auto rounded-[28px] border border-white/50 bg-white p-6 shadow-2xl" onClick={e=>e.stopPropagation()} onKeyDown={e=>{
 if(e.key==="Escape"&&!busy){e.stopPropagation();onClose();}
 if(e.key==="Tab"){const buttons=panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"); if(!buttons?.length){e.preventDefault();return;} const first=buttons[0],last=buttons[buttons.length-1]; if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
 }}><h2 id={id} className="text-lg font-bold text-gray-900">{title}</h2>{error&&<p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
 <div className="mt-6 grid grid-cols-2 gap-2.5"><button disabled={busy} onClick={onClose} className="min-h-12 rounded-2xl bg-slate-100 px-3 text-sm font-semibold text-gray-800">{cancelLabel}</button><button disabled={busy} aria-busy={busy} onClick={async()=>{if(submitting.current)return;submitting.current=true;setBusy(true);setError("");try{await onConfirm();onClose();}catch(error){setError(error instanceof Error?error.message:"Please try again.");}finally{submitting.current=false;setBusy(false);}}} className="min-h-12 rounded-2xl bg-rose-700 px-3 text-sm font-semibold text-white disabled:opacity-50">{confirmLabel}</button></div></div></div>,document.body);
}

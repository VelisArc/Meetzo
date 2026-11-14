"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
export default function ConfirmDialog({title, confirmLabel, cancelLabel, onConfirm, onClose}: {title:string; confirmLabel:string; cancelLabel:string; onConfirm:()=>void|Promise<void>; onClose:()=>void}) {
 const id=useId(), panel=useRef<HTMLDivElement>(null);
 const submitting = useRef(false);
 const [busy,setBusy]=useState(false), [error,setError]=useState("");
 useEffect(()=>{ const previous=document.activeElement as HTMLElement|null; const overflow=document.body.style.overflow; document.body.style.overflow="hidden"; panel.current?.querySelector("button")?.focus(); return ()=>{document.body.style.overflow=overflow;previous?.focus();}; },[]);
 return createPortal(<div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center" onClick={()=>{if(!busy)onClose();}}>
 <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby={id} className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl" onClick={e=>e.stopPropagation()} onKeyDown={e=>{
 if(e.key==="Escape"&&!busy){e.stopPropagation();onClose();}
 if(e.key==="Tab"){const buttons=panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"); if(!buttons?.length){e.preventDefault();return;} const first=buttons[0],last=buttons[buttons.length-1]; if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
 }}><h2 id={id} className="text-lg font-bold text-gray-900">{title}</h2>{error&&<p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
 <div className="mt-5 grid grid-cols-2 gap-3"><button disabled={busy} onClick={onClose} className="min-h-12 rounded-xl bg-gray-100 px-3 text-sm font-semibold text-gray-800">{cancelLabel}</button><button disabled={busy} aria-busy={busy} onClick={async()=>{if(submitting.current)return;submitting.current=true;setBusy(true);setError("");try{await onConfirm();onClose();}catch(error){setError(error instanceof Error?error.message:"Please try again.");}finally{submitting.current=false;setBusy(false);}}} className="min-h-12 rounded-xl bg-rose-600 px-3 text-sm font-semibold text-white disabled:opacity-50">{confirmLabel}</button></div></div></div>,document.body);
}

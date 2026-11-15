"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/database";

export default function TrustedContactAccept() {
  const t = useTranslations("trustedContact");
  const [token, setToken] = useState(""); const [busy, setBusy] = useState(false); const [accepted, setAccepted] = useState(false); const [error, setError] = useState("");
  useEffect(() => { setToken(new URLSearchParams(window.location.search).get("token") || ""); }, []);
  async function accept() {
    setBusy(true); setError("");
    try { const response = await apiFetch("/api/safety/trusted-contact/accept",{method:"POST",body:JSON.stringify({token})}); const data=await response.json().catch(()=>({})) as {error?:string}; if(!response.ok) throw new Error(data.error||t("expired")); setAccepted(true); }
    catch(e){setError(e instanceof Error?e.message:t("error"));} finally{setBusy(false);}
  }
  return <main className="grid min-h-[75dvh] place-items-center bg-surface-muted px-4 py-12"><section className="w-full max-w-md rounded-3xl border bg-white p-6 text-center"><span className={`mx-auto grid h-14 w-14 place-items-center rounded-2xl ${accepted?"bg-emerald-100 text-emerald-700":"bg-primary/5 text-primary"}`}>{accepted?<CheckCircle2 size={26}/>:<ShieldCheck size={26}/>}</span><h1 className="mt-4 text-2xl font-black">{accepted?t("doneTitle"):t("title")}</h1><p className="mt-3 text-sm leading-relaxed text-gray-600">{t("body")}</p>{error&&<p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{!accepted&&<button onClick={()=>void accept()} disabled={!token||busy} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-white disabled:opacity-50">{busy?<Loader2 size={16} className="animate-spin"/>:t("accept")}</button>}</section></main>;
}

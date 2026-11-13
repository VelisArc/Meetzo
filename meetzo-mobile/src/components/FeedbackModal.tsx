"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { submitFeedback, uploadPhoto } from "@/lib/database";
import { X, Send, CheckCircle2, Loader2, ImagePlus } from "lucide-react";

export function FeedbackModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("feedback");
  const tc = useTranslations("common");
  const { user } = useAuth();
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const pickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImage(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const send = async () => {
    if (!user || !message.trim()) return;
    setSending(true);
    setError(null);
    try {
      let imageUrl: string | undefined;
      if (image) {
        imageUrl = (await uploadPhoto(user.uid, image)) || undefined;
      }
      const ok = await submitFeedback({ subject: subject.trim(), message: message.trim(), imageUrl });
      if (!ok) throw new Error("submit failed");
      setSent(true);
      setTimeout(() => {
        setSent(false);
        setSubject("");
        setMessage("");
        setImage(null);
        setImagePreview(null);
        onClose();
      }, 1500);
    } catch {
      setError(t("sendError"));
    }
    setSending(false);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-primary">{t("title")}</h2>
          <button onClick={onClose} aria-label={tc("close")} className="text-primary/40 hover:text-primary transition-colors">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {sent ? (
          <div className="flex flex-col items-center gap-3 py-8">
            <CheckCircle2 size={44} className="text-emerald-500" />
            <p className="text-sm font-semibold text-primary">{t("sentTitle")}</p>
            <p className="text-xs text-primary-muted text-center">{t("sentDesc")}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t("subjectPlaceholder")}
              className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary"
            />
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("messagePlaceholder")}
              className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary min-h-28"
            />
            {imagePreview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imagePreview} alt="Attachment" className="w-24 h-24 object-cover rounded-xl border border-primary/10" />
            )}
            <button
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-2 text-xs font-medium text-primary/70 hover:text-primary transition-all"
            >
              <ImagePlus size={15} /> {t("attachImage")}
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickImage} />
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <button
              onClick={send}
              disabled={sending || !message.trim()}
              className="w-full flex items-center justify-center gap-2 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:opacity-90 transition-all disabled:opacity-50"
            >
              {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
              {t("send")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
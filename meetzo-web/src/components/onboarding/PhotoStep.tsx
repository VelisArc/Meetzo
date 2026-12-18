"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useOnboarding } from "./OnboardingContext";
import { useAuth } from "@/components/AuthProvider";
import { uploadPhoto } from "@/lib/database";
import { verifyProfilePhoto } from "@/lib/photoVerification";
import { ArrowRight, ArrowLeft, Camera, X, Loader2, AlertTriangle } from "lucide-react";

const MAX_PHOTOS = 6;

export default function PhotoStep() {
  const t = useTranslations("onboarding");
  const tv = useTranslations("photoVerify");
  const { user } = useAuth();
  const { data, updateData, nextStep, prevStep } = useOnboarding();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const processFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setVerifyError(null);
    const currentPhotos = [...data.photos];
    const availableSlots = MAX_PHOTOS - currentPhotos.length;
    const toUpload = Array.from(files).filter(f => f.type.startsWith("image/")).slice(0, availableSlots);

    if (toUpload.length === 0) return;
    setUploadingCount(prev => prev + toUpload.length);

    for (const file of toUpload) {
      try {
        const verification = await verifyProfilePhoto(file);
        if (!verification.ok) {
          setVerifyError(tv(verification.reason || "no_face"));
          continue;
        }

        // Step 1: Read verified photo immediately as Data URL so image is visible right away
        const localDataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string) || "");
          reader.readAsDataURL(file);
        });

        if (!localDataUrl) continue;

        let finalUrl = localDataUrl;
        if (user) {
          try {
            const remoteUrl = await uploadPhoto(user.uid, file);
            if (remoteUrl && !remoteUrl.startsWith("blob:")) {
              finalUrl = remoteUrl;
            }
          } catch (uploadErr) {
            console.warn("R2 upload deferred to onboarding completion:", uploadErr);
          }
        }

        currentPhotos.push(finalUrl);
        updateData({ photos: [...currentPhotos] });
      } catch (err) {
        console.error("Photo processing error:", err);
      } finally {
        setUploadingCount(prev => Math.max(0, prev - 1));
      }
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void processFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const removePhoto = (index: number) => {
    updateData({ photos: data.photos.filter((_, i) => i !== index) });
  };

  const canAddMore = data.photos.length + uploadingCount < MAX_PHOTOS;

  return (
    <div className="space-y-5">
      {/* Photo Grid */}
      <div className="grid grid-cols-3 gap-2">
        {data.photos.map((photo, index) => (
          <div key={index} className="relative aspect-square rounded-xl overflow-hidden border-2 border-primary/10">
            <Image
              src={photo}
              alt={`Photo ${index + 1}`}
              width={200}
              height={200}
              className="w-full h-full object-cover"
            />
            <button
              onClick={() => removePhoto(index)}
              className="absolute top-1 right-1 w-6 h-6 bg-black/60 text-white rounded-full flex items-center justify-center hover:bg-rose-500 transition-all"
            >
              <X size={12} />
            </button>
            {index === 0 && (
              <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[8px] font-medium bg-primary text-white rounded">{t("photoMain")}</span>
            )}
          </div>
        ))}
        {uploadingCount > 0 && (
          <div className="aspect-square rounded-xl border-2 border-primary/20 bg-primary/5 flex flex-col items-center justify-center animate-pulse">
            <Loader2 size={24} className="text-primary animate-spin mb-1" />
            <span className="text-[9px] text-primary-muted font-medium">{t("uploading")}</span>
          </div>
        )}
        {canAddMore && (
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`aspect-square rounded-xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-all ${
              dragActive
                ? "border-primary bg-primary/5"
                : "border-primary/20 bg-primary/5 hover:border-primary/40 hover:bg-primary/10"
            }`}
          >
            <Camera size={20} className="text-primary/40 mb-1" />
            <span className="text-[10px] text-primary-muted font-medium">{t("photoAdd", { count: data.photos.length, max: MAX_PHOTOS })}</span>
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Info */}
      {verifyError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-50 px-3.5 py-2.5 text-left text-xs text-rose-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-rose-600" />
          <span>{verifyError}</span>
        </div>
      )}

      <div className="text-center">
        <p className="text-xs text-primary-muted">
          {data.photos.length === 0
            ? t("photoEmpty")
            : canAddMore
              ? t("photoAdded", { count: data.photos.length })
              : t("photoAddedMax", { count: data.photos.length })}
        </p>
      </div>

      {/* Navigation */}
      <div className="flex gap-3">
        <button
          onClick={prevStep}
          className="px-5 py-3.5 text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 rounded-xl flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={18} />
          {t("back")}
        </button>
        <button
          onClick={nextStep}
          disabled={data.photos.length === 0 || uploadingCount > 0}
          className="flex-1 py-3.5 text-sm font-medium text-white bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {uploadingCount > 0 ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>{t("uploading")}</span>
            </>
          ) : (
            <>
              <span>{t("continue")}</span>
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </div>
    </div>
  );
}



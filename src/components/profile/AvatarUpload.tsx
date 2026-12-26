"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/compressImage";
import AvatarThumbnail from "@/components/profile/AvatarThumbnail";
import { PROFILE_PRIMARY, PROFILE_SECONDARY } from "@/components/profile/profileButtons";

export default function AvatarUpload({
  userId,
  currentUrl,
  name,
  showName = false,
  noun = "photo",
}: {
  userId: string;
  currentUrl: string | null;
  name: string;
  /** The person's name beside their photo, where the page does not say it. */
  showName?: boolean;
  /** What the buttons call it: a hospital has a logo. */
  noun?: "photo" | "logo";
}) {
  const [avatarUrl, setAvatarUrl] = useState(currentUrl);
  const [pendingFile, setPendingFile] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const supabase = createClient();

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file) return;

    setError(null);
    try {
      const compressed = await compressImage(file);
      setPendingFile(compressed);
      setPreviewUrl(URL.createObjectURL(compressed));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process photo. Please try again.");
    }
  }

  function handleCancel() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingFile(null);
    setPreviewUrl(null);
    setError(null);
  }

  async function handleSave() {
    if (!pendingFile) return;
    setError(null);
    setUploading(true);
    try {
      // Fixed path per user (not a new filename each time) so re-uploading
      // overwrites instead of accumulating old avatars in storage forever.
      const path = `${userId}/avatar.jpg`;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, pendingFile, { upsert: true, contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from("avatars").getPublicUrl(path);
      // Cache-bust so the new photo shows immediately instead of a stale
      // cached copy at the same URL.
      const urlWithVersion = `${publicUrl}?v=${Date.now()}`;

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: urlWithVersion })
        .eq("id", userId);
      if (updateError) throw updateError;

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setAvatarUrl(urlWithVersion);
      setPendingFile(null);
      setPreviewUrl(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload photo. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex items-center gap-4 flex-wrap">
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt=""
          style={{ width: 64, height: 64 }}
          className="rounded-full object-cover shrink-0 border-2 border-teal-300"
        />
      ) : (
        <AvatarThumbnail url={avatarUrl} name={name} size={64} className="text-lg" />
      )}
      <div className="min-w-0 flex-1 basis-48">
        {showName && <p className="mb-1.5 text-lg font-bold leading-snug text-slate-900 [overflow-wrap:anywhere]">{name}</p>}
        {pendingFile ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCancel}
              disabled={uploading}
              className={PROFILE_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={uploading}
              className={PROFILE_PRIMARY}
            >
              {uploading ? "Saving…" : `Save ${noun}`}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={PROFILE_SECONDARY}
          >
            {avatarUrl ? `Change ${noun}` : `Add a ${noun}`}
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          aria-label="Choose a profile photo"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      </div>
    </div>
  );
}

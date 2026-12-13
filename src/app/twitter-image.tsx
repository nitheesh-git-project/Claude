import { renderShareImage } from "@/components/system/shareImage";

// The link-preview picture -- see shareImage.tsx. Re-rendered hourly so a
// change to the clinic's name or tagline reaches previews.
export const revalidate = 3600;
export const alt = "The clinic's mark and name: physiotherapy at home or by video";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderShareImage();
}

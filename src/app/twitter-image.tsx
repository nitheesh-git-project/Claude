import { renderShareImage } from "@/components/system/shareImage";

// The link-preview picture -- see shareImage.tsx. Re-rendered hourly so a
// change to the clinic's name or the home-visit switch reaches previews.
export const revalidate = 3600;
export const alt = "A smiling patient exercising along to a video physiotherapy session on a laptop, beside the clinic's name and a Book a video session button";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderShareImage();
}

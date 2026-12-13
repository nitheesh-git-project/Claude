import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { getLayoutSettings } from "@/lib/siteSettingsCache";

/** The size every chat app and social network crops a link preview to. */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

/**
 * The picture shown when a link to the site is shared: the mark, the
 * clinic's name and its tagline on the brand teal. The name and tagline are
 * the admin's (Settings -> Brand & Contact Details), falling back to the
 * defaults when the row cannot be read -- a preview card is never worth
 * failing a build over.
 */
export async function renderShareImage(): Promise<ImageResponse> {
  let brand = DEFAULT_ADMIN_SETTINGS;
  try {
    brand = parseAdminSettings((await getLayoutSettings()).brand);
  } catch {
    // Keep the defaults.
  }
  const mark = await readFile(join(process.cwd(), "public/brand/moverestore-mark.png"));
  const markSrc = `data:image/png;base64,${mark.toString("base64")}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px 96px",
          background: "linear-gradient(135deg, #134e4a 0%, #0f766e 55%, #10b981 100%)",
          color: "#ffffff",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img>. */}
        <img src={markSrc} width={128} height={128} alt="" style={{ borderRadius: 28, background: "#ffffff" }} />
        <div style={{ marginTop: 48, fontSize: 76, fontWeight: 700, lineHeight: 1.1 }}>{brand.siteName}</div>
        <div style={{ marginTop: 20, fontSize: 40, opacity: 0.9 }}>{brand.siteTagline}</div>
      </div>
    ),
    SHARE_IMAGE_SIZE
  );
}

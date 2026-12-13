import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { siteOrigin } from "@/lib/seo";
import { shareCardCopy, shareCardHost, type ShareCardCopy } from "@/lib/shareCard";
import { getLayoutSettings } from "@/lib/siteSettingsCache";

/** The size every chat app and social network crops a link preview to. */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

// The site's own palette (Tailwind's teal, emerald and slate), written out
// because the renderer reads inline styles, not the stylesheet.
const INK = "#0f172a";
const MUTED = "#475569";
const TEAL_900 = "#134e4a";
const TEAL_700 = "#0f766e";
const TEAL_100 = "#ccfbf1";
const EMERALD = "#10b981";

// The photograph is the home page's hero (a patient exercising along to a
// laptop), read from the same file, so swapping in the clinic's own photo
// changes the card too. Its frame on the card is a fixed crop that keeps the
// face and the laptop both in view, and the claims sit on the bare wall
// above the laptop rather than over it -- see the "every photograph shows a
// screen and a face" rule in docs/rules/public-site.md.
const PHOTO = { width: 1800, height: 1350 };
const FRAME = { width: 540, height: 566 };
const PHOTO_SCALE = FRAME.height / PHOTO.height;
const PHOTO_SHIFT_X = -165;

function asDataUrl(bytes: Buffer, mime: string): string {
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

function BadgeIcon({ icon }: { icon: ShareCardCopy["badges"][number]["icon"] }) {
  const paths = {
    video: "M3 7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm14 3.2 4-2.6v8.8l-4-2.6v-3.6Z",
    home: "M12 3.5 3 10.6V20a1 1 0 0 0 1 1h5.5v-6h5v6H20a1 1 0 0 0 1-1v-9.4L12 3.5Z",
    plan: "M7 3h10a2 2 0 0 1 2 2v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2Zm1.5 6.5h7v-2h-7v2Zm0 4h7v-2h-7v2Zm0 4h4.5v-2H8.5v2Z",
  };
  return (
    <div
      style={{
        width: 44,
        height: 44,
        borderRadius: 14,
        background: TEAL_100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg width="24" height="24" viewBox="0 0 24 24">
        <path d={paths[icon]} fill={TEAL_700} />
      </svg>
    </div>
  );
}

/**
 * The picture shown when a link to the site is shared. It reads as a small
 * version of the home page: the clinic's mark and name, the hero's headline,
 * its first button and its photograph, with two short true claims pinned to
 * the photo. The name is the admin's (Settings -> Brand & Contact Details)
 * and the home-visit wording follows the home-visit switch; either falls
 * back to the safe default when the settings row cannot be read -- a preview
 * card is never worth failing a build over.
 */
export async function renderShareImage(): Promise<ImageResponse> {
  let brand = DEFAULT_ADMIN_SETTINGS;
  let homeVisitOn = false;
  try {
    const settings = await getLayoutSettings();
    brand = parseAdminSettings(settings.brand);
    homeVisitOn = settings.homeVisit?.home_visit_enabled === true;
  } catch {
    // Keep the defaults: no home-visit promise, the default name.
  }
  const copy = shareCardCopy({ homeVisitOn });
  const host = shareCardHost(siteOrigin(process.env));
  // Each path is written out whole: a path built from a variable makes the
  // bundler trace the entire project into this function.
  const [mark, photo, extraBold, semiBold] = await Promise.all([
    readFile(join(process.cwd(), "public/brand/moverestore-mark.png")),
    readFile(join(process.cwd(), "public/photos/hero-therapy.jpg")),
    readFile(join(process.cwd(), "assets/og/PlusJakartaSans-ExtraBold.ttf")),
    readFile(join(process.cwd(), "assets/og/PlusJakartaSans-SemiBold.ttf")),
  ]);
  const markSrc = asDataUrl(mark, "image/png");
  const photoSrc = asDataUrl(photo, "image/jpeg");

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          fontFamily: "Jakarta",
          color: INK,
          background: "linear-gradient(135deg, #ffffff 0%, #f0fdfa 55%, #ccfbf1 100%)",
        }}
      >
        {/* Soft brand-coloured glow behind the text column. */}
        <div
          style={{
            position: "absolute",
            left: -160,
            bottom: -220,
            width: 520,
            height: 520,
            borderRadius: 520,
            background: "radial-gradient(circle, rgba(16,185,129,0.18) 0%, rgba(16,185,129,0) 70%)",
          }}
        />

        {/* Text column */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: 628,
            padding: "52px 0 52px 64px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img>. */}
            <img src={markSrc} width={56} height={56} alt="" />
            <div style={{ marginLeft: 14, fontSize: 26, fontWeight: 600, color: TEAL_900 }}>{brand.siteName}</div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "8px 18px",
                  borderRadius: 999,
                  background: TEAL_100,
                  color: TEAL_900,
                  fontSize: 20,
                  fontWeight: 600,
                  letterSpacing: 1.5,
                  textTransform: "uppercase",
                }}
              >
                <div style={{ width: 10, height: 10, borderRadius: 10, background: EMERALD, marginRight: 10 }} />
                {copy.eyebrow}
              </div>
            </div>
            <div
              style={{
                marginTop: 22,
                fontSize: 56,
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: -1.5,
                textWrap: "balance",
              }}
            >
              {copy.headline}
            </div>
            <div
              style={{
                marginTop: 6,
                fontSize: 56,
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: -1.5,
                textWrap: "balance",
                color: TEAL_700,
              }}
            >
              {copy.accent}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "18px 30px",
                borderRadius: 999,
                background: `linear-gradient(90deg, ${TEAL_700} 0%, ${EMERALD} 100%)`,
                color: "#ffffff",
                fontSize: 26,
                fontWeight: 800,
                boxShadow: "0 12px 28px rgba(15,118,110,0.35)",
              }}
            >
              {copy.cta}
              <svg width="26" height="26" viewBox="0 0 24 24" style={{ marginLeft: 12 }}>
                <path d="M5 12h12m-5-6 6 6-6 6" stroke="#ffffff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <div style={{ marginLeft: 24, fontSize: 22, fontWeight: 600, color: MUTED }}>{host}</div>
          </div>
        </div>

        {/* Photograph with the two claims pinned to it */}
        <div
          style={{
            position: "absolute",
            top: 32,
            right: 32,
            width: FRAME.width,
            height: FRAME.height,
            display: "flex",
            borderRadius: 36,
            overflow: "hidden",
            boxShadow: "0 24px 60px rgba(19,78,74,0.28)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img>. */}
          <img
            src={photoSrc}
            alt=""
            width={Math.round(PHOTO.width * PHOTO_SCALE)}
            height={FRAME.height}
            style={{ position: "absolute", top: 0, left: PHOTO_SHIFT_X }}
          />
          <div
            style={{
              position: "absolute",
              top: 24,
              right: 24,
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
            }}
          >
            {copy.badges.map((badge, i) => (
              <div
                key={badge.label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  marginTop: i === 0 ? 0 : 12,
                  padding: "10px 20px 10px 10px",
                  borderRadius: 20,
                  background: "rgba(255,255,255,0.96)",
                  boxShadow: "0 8px 24px rgba(15,23,42,0.18)",
                  fontSize: 22,
                  fontWeight: 600,
                  color: INK,
                }}
              >
                <BadgeIcon icon={badge.icon} />
                <div style={{ marginLeft: 14 }}>{badge.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    {
      ...SHARE_IMAGE_SIZE,
      fonts: [
        { name: "Jakarta", data: extraBold, weight: 800, style: "normal" },
        { name: "Jakarta", data: semiBold, weight: 600, style: "normal" },
      ],
    }
  );
}

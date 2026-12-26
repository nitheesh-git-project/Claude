#!/usr/bin/env node
// One-time helper to obtain a Google OAuth2 refresh token for the Calendar
// integration (src/lib/googleCalendar.ts). Run this once, from your own
// machine, after creating a Web-application OAuth2 Client in Google Cloud
// Console and setting the consent screen's Publishing status to
// "In production" (testing-status refresh tokens expire after 7 days).
//
// Setup, before running this script:
//   1. https://console.cloud.google.com -> create/select a project.
//   2. Enable the "Google Calendar API" and the "Google Meet API".
//   3. APIs & Services -> Credentials -> Create Credentials -> OAuth client ID
//      -> Application type: Web application.
//      -> Authorized redirect URIs: add http://localhost:53682/oauth2callback
//   4. APIs & Services -> OAuth consent screen -> Publishing status:
//      "In production" (not "Testing").
//   5. Sign in to the Gmail account that should organize the sessions, and
//      create a new, separate Calendar (Settings -> Add calendar -> Create
//      new calendar) so sessions don't clutter that account's main calendar.
//      Copy its Calendar ID from that calendar's Settings page.
//   6. Set GOOGLE_CALENDAR_CLIENT_ID / GOOGLE_CALENDAR_CLIENT_SECRET in
//      .env.local from the OAuth client created in step 3, and
//      GOOGLE_CALENDAR_ID from step 5.
//
// Usage:
//   node scripts/get-google-refresh-token.mjs
// It opens a local HTTP server, prints an auth URL for you to open in a
// browser, and once you approve access, prints the refresh token to save as
// GOOGLE_CALENDAR_REFRESH_TOKEN in .env.local.

import http from "node:http";
import { readFileSync } from "node:fs";

const REDIRECT_URI = "http://localhost:53682/oauth2callback";
// Two scopes, not one. calendar.events creates the session's event and its
// Meet link; meetings.space.settings is what lets the app switch that
// meeting to open access so neither the patient nor the therapist is held in
// a waiting room until somebody admits them (src/lib/googleMeetSpace.ts).
//
// A refresh token minted before the second scope existed keeps working for
// calendar events and returns 403 on the access change -- the app degrades
// to the old waiting-room behaviour and lists the affected sessions under
// Settings -> System Health -> Waiting Room. Re-run this script to fix it.
const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/meetings.space.settings",
];

function loadEnvLocal() {
  try {
    const text = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of text.split("\n")) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2];
      }
    }
  } catch {
    // .env.local may not exist yet -- rely on real env vars instead.
  }
}

loadEnvLocal();

const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error(
    "Missing GOOGLE_CALENDAR_CLIENT_ID / GOOGLE_CALENDAR_CLIENT_SECRET.\n" +
      "Set them in .env.local first (see this script's header comment for setup steps)."
  );
  process.exit(1);
}

// Google's OAuth consent screen and token endpoint, called directly (no
// googleapis dependency).
const authUrl =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    access_type: "offline",
    prompt: "consent", // forces a refresh token even if this account has authorized before
    scope: SCOPES.join(" "),
  });

async function exchangeCode(code) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code",
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error([body.error, body.error_description].filter(Boolean).join(": ") || `HTTP ${res.status}`);
  }
  return body;
}

console.log("\n1. Open this URL in a browser, signed in as the account that should organize sessions:\n");
console.log(authUrl);
console.log("\n2. Approve access. You'll be redirected back here automatically.\n");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT_URI);
  if (url.pathname !== "/oauth2callback") {
    res.writeHead(404).end();
    return;
  }
  const code = url.searchParams.get("code");
  if (!code) {
    res.writeHead(400).end("Missing code");
    return;
  }
  try {
    const tokens = await exchangeCode(code);
    res.writeHead(200, { "Content-Type": "text/plain" }).end(
      "Success - you can close this tab and check your terminal."
    );
    console.log("\nSave this in .env.local:\n");
    console.log(`GOOGLE_CALENDAR_REFRESH_TOKEN=${tokens.refresh_token}\n`);
    if (!tokens.refresh_token) {
      console.error(
        "No refresh token returned - this Google account likely already granted this app access before.\n" +
          "Revoke prior access at https://myaccount.google.com/permissions and re-run this script."
      );
    }
  } catch (err) {
    console.error("Failed to exchange code for tokens:", err);
    res.writeHead(500).end("Failed - check your terminal.");
  } finally {
    server.close();
  }
});

server.listen(53682);

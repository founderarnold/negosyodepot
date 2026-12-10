import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

const present = (value: string | undefined) => typeof value === "string" && value.trim().length > 0;

const sha256Pattern = /^[0-9a-f]{64}$/;

export function pilotSubjectHash(subject: string) {
  return createHash("sha256").update(subject).digest("hex");
}

function pilotSubjectHashes() {
  return (process.env.PILOT_ALLOWED_SUBJECT_HASHES ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => sha256Pattern.test(value));
}

export function pilotAccessAllowed(subject: string) {
  const production = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  if (process.env.PILOT_ACCESS_MODE !== "allowlist") return !production;
  const expected = Buffer.from(pilotSubjectHash(subject), "hex");
  return pilotSubjectHashes().some((value) => timingSafeEqual(expected, Buffer.from(value, "hex")));
}

export function fulfillmentConfig() {
  const databaseConfigured = present(process.env.NEXT_PUBLIC_SUPABASE_URL) && present(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const pilotAccessMode = process.env.PILOT_ACCESS_MODE === "allowlist" ? "allowlist" : "disabled";
  const production = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  const controlledPilot = pilotAccessMode === "allowlist" && pilotSubjectHashes().length > 0;
  const enabled = process.env.NEXT_PUBLIC_FULFILLMENT_ENABLED === "true" && databaseConfigured && (!production || controlledPilot);
  return { databaseConfigured, enabled, pilotAccessMode };
}

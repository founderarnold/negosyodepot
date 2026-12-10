import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const secret = () => {
  const value = process.env.INTEGRATION_EVENT_SIGNING_SECRET;
  if (!value || value.length < 32) throw new Error("integration_signing_secret_not_configured");
  return value;
};

export function marketplaceSignature(timestamp: string, eventId: string, body: string) {
  return createHmac("sha256", secret()).update(`${timestamp}.${eventId}.${body}`).digest("hex");
}

export function verifyMarketplaceSignature(timestamp: string, eventId: string, body: string, signature: string) {
  const seconds = Number(timestamp);
  if (!Number.isSafeInteger(seconds) || Math.abs(Math.floor(Date.now() / 1000) - seconds) > 300) return false;
  if (!/^[A-Za-z0-9._:-]{8,200}$/.test(eventId) || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(marketplaceSignature(timestamp, eventId, body), "hex");
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

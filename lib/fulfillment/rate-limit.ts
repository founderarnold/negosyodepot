import "server-only";
import { createHash } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentError } from "@/lib/fulfillment/responses";

type Limit = { allowed: boolean; count: number; retryAfter: number };

function clientKey(req: NextRequest, subject?: string) {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = req.headers.get("x-real-ip") ?? forwarded ?? "unknown";
  const salt = process.env.RATE_LIMIT_SALT ?? process.env.INTEGRATION_EVENT_SIGNING_SECRET;
  if (!salt || salt.length < 32) throw new Error("rate_limit_salt_not_configured");
  return createHash("sha256").update(`${salt}:${subject ?? "anonymous"}:${ip}`).digest("hex");
}

export async function enforceRateLimit(
  req: NextRequest,
  scope: string,
  maximum = 20,
  windowSeconds = 60,
  subject?: string,
): Promise<Limit> {
  const { data, error } = await fulfillmentAdmin().rpc("consume_security_rate_limit", {
    target_key_hash: clientKey(req, subject),
    target_scope: scope,
    maximum_requests: maximum,
    window_seconds: windowSeconds,
  });
  if (error || !data?.[0]) throw new Error("rate_limit_unavailable");
  return {
    allowed: Boolean(data[0].allowed),
    count: Number(data[0].request_count),
    retryAfter: Number(data[0].retry_after_seconds),
  };
}

export async function enforceMutationRateLimit(
  req: NextRequest,
  scope: string,
  subject: string,
  maximum = 20,
  windowSeconds = 60,
) {
  try {
    const limit = await enforceRateLimit(req, scope, maximum, windowSeconds, subject);
    return limit.allowed
      ? null
      : fulfillmentError("rate_limit_exceeded", 429, { retryAfter: limit.retryAfter });
  } catch {
    return fulfillmentError("rate_limit_unavailable", 503);
  }
}

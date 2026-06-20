// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Razorpay webhook helpers.
// IMPORTANT: signature verification happens BEFORE we trust any payload.
// Spec D8 + Razorpay docs: HMAC-SHA256(raw_body, webhook_secret).

import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Validate Razorpay's `X-Razorpay-Signature` header against the raw request
 * body using the configured webhook secret. Returns true if the signature
 * matches; false otherwise. Constant-time comparison.
 *
 * @param rawBody  the EXACT raw bytes received (string / Buffer)
 * @param signatureHeader  value of `X-Razorpay-Signature`
 * @param webhookSecret    your Razorpay webhook secret (set in dashboard)
 */
export function verifyRazorpaySignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const expected = createHmac('sha256', webhookSecret).update(body).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Map Razorpay event names to our internal billing actions. */
export type RazorpayAction =
  | { kind: 'activate'; subscriptionId: string; periodEnd: Date }
  | { kind: 'past-due'; subscriptionId: string }
  | { kind: 'cancel'; subscriptionId: string }
  | { kind: 'noop' };

export function classifyRazorpayEvent(event: any): RazorpayAction {
  const eventType: string = event?.event ?? '';
  const sub = event?.payload?.subscription?.entity;
  const subId = sub?.id;
  switch (eventType) {
    case 'subscription.activated':
    case 'subscription.charged':
    case 'subscription.resumed':
    case 'subscription.updated':
      if (!subId) return { kind: 'noop' };
      return {
        kind: 'activate',
        subscriptionId: subId,
        periodEnd: sub?.current_end
          ? new Date(sub.current_end * 1000)
          : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      };
    case 'subscription.halted':
    case 'subscription.pending':
      if (!subId) return { kind: 'noop' };
      return { kind: 'past-due', subscriptionId: subId };
    case 'subscription.cancelled':
    case 'subscription.completed':
      if (!subId) return { kind: 'noop' };
      return { kind: 'cancel', subscriptionId: subId };
    default:
      return { kind: 'noop' };
  }
}

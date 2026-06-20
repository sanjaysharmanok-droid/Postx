// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Razorpay webhook receiver. Public (no auth) but signature-validated.
//
// Wiring: Razorpay dashboard → Webhooks → URL = https://yourdomain/razorpay-webhook
// The webhook secret you configure in Razorpay must be saved to AppConfig under
// key `RAZORPAY_WEBHOOK_SECRET` (operator-set, encrypted, hydrated to env at boot).

import { Controller, Headers, Post, Req, RawBodyRequest, HttpException, Logger } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AppConfigScope, BillingProvider, SubscriptionStatus } from '@prisma/client';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import { BillingService } from '@gitroom/nestjs-libraries/billing-engine/billing.service';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  classifyRazorpayEvent,
  verifyRazorpaySignature,
} from '@gitroom/nestjs-libraries/billing-engine/razorpay.webhook';

@ApiTags('RazorpayWebhook')
@Controller('/razorpay-webhook')
export class RazorpayWebhookController {
  private readonly _log = new Logger('RazorpayWebhookController');

  constructor(
    private readonly _config: AppConfigService,
    private readonly _billing: BillingService,
    private readonly _plans: PrismaRepository<'somediaPlan'>
  ) {}

  @Post('/')
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId: string
  ) {
    const secret = await this._config.tryGetConfig('RAZORPAY_WEBHOOK_SECRET', {
      scope: AppConfigScope.GLOBAL,
    });
    if (!secret) {
      throw new HttpException('Razorpay webhook secret not configured on this server', 503);
    }

    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const valid = verifyRazorpaySignature(rawBody, signature, secret);

    // Diagnostic-only log (operator-readable; doesn't leak the secret).
    if (!valid) {
      this._log.warn(
        `bad sig: rawBody=${rawBody.length}b, sig=${signature?.slice(0, 10)}…, secret-tail=${secret.slice(-4)}`
      );
    }

    // Parse payload AFTER signature check.
    const payload = req.body ?? {};
    const action = valid ? classifyRazorpayEvent(payload) : { kind: 'noop' as const };

    // Find the plan this event maps to (by externalSubscriptionId on activate /
    // past-due / cancel; noop events aren't logged because we have no plan ref).
    const subId = (action as any).subscriptionId as string | undefined;
    const plan = subId
      ? await this._plans.model.somediaPlan.findFirst({
          where: { externalSubscriptionId: subId },
        })
      : null;

    if (plan) {
      await this._billing.logBillingEvent({
        planId: plan.id,
        provider: BillingProvider.RAZORPAY,
        externalEventId: eventId,
        eventType: payload?.event ?? 'unknown',
        payload,
        signatureValid: valid,
      });
    }

    if (!valid) {
      this._log.warn(`Webhook with bad signature, eventId=${eventId}`);
      throw new HttpException('Invalid signature', 400);
    }

    if (!plan && subId) {
      // We received a valid event but never created a plan with that subscription id.
      // Could be a webhook fired before our checkout flow stamps the plan; ack and move on.
      this._log.warn(`No plan matches subscriptionId=${subId} (event=${payload?.event}); ack-only`);
      return { ok: true, action: 'no-matching-plan' };
    }

    switch (action.kind) {
      case 'activate':
        if (plan) await this._billing.markActive(plan.id, action.subscriptionId, action.periodEnd);
        break;
      case 'past-due':
        if (plan) await this._billing.markPastDue(plan.id);
        break;
      case 'cancel':
        if (plan) await this._billing.markCancelled(plan.id);
        break;
      case 'noop':
        break;
    }
    return { ok: true, action: action.kind };
  }
}

// Fallback enum import not used at runtime, keeps `SubscriptionStatus` reachable.
void SubscriptionStatus;

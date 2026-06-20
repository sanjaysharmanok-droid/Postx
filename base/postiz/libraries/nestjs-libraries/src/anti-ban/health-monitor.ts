// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban Module 6: Account Health Monitor (spec C3.6)
//
// Goal: when an account starts misbehaving (publish errors, 429s, auth fails,
// shadowban-shaped engagement drops), pause it before it gets a hard ban.
//
// Triggers (any of these):
//   - 3 PUBLISH_FAIL events in the last 24h → auto-pause
//   - 1 AUTH_FAIL → auto-pause + flag "reconnect needed"
//   - 5 RATE_LIMIT_HIT events in 6h → auto-pause for 24h
//   - SHADOWBAN_SUSPECT raised → auto-pause + alert operator
//
// "Auto-pause" = mark Integration.disabled = true + emit a HealthEvent.
// Recovery is manual: operator reviews → resets disabled flag.

import { Injectable, Logger } from '@nestjs/common';
import {
  HealthEventSeverity,
  HealthEventType,
} from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export interface HealthRecordOptions {
  integrationId: string;
  type: HealthEventType;
  severity?: HealthEventSeverity;
  detail?: string;
  meta?: any;
}

@Injectable()
export class AccountHealthMonitor {
  private readonly _log = new Logger('AccountHealthMonitor');

  constructor(
    private readonly _events: PrismaRepository<'healthEvent'>,
    private readonly _integrations: PrismaRepository<'integration'>
  ) {}

  async record(input: HealthRecordOptions) {
    await this._events.model.healthEvent.create({
      data: {
        integrationId: input.integrationId,
        type: input.type,
        severity: input.severity ?? HealthEventSeverity.WARN,
        detail: input.detail?.slice(0, 1000),
        meta: input.meta ?? null,
      },
    });

    // After every event, re-evaluate whether to auto-pause.
    await this._maybeAutoPause(input.integrationId);
  }

  /** Called by the worker after a successful publish — recovery signal. */
  async recordHealthy(integrationId: string, detail?: string) {
    await this._events.model.healthEvent.create({
      data: {
        integrationId,
        type: HealthEventType.HEALTHY,
        severity: HealthEventSeverity.INFO,
        detail,
      },
    });
  }

  /** Is the account currently safe to publish to? */
  async isSafe(integrationId: string): Promise<boolean> {
    const integ = await this._integrations.model.integration.findUnique({
      where: { id: integrationId },
      select: { disabled: true, refreshNeeded: true },
    });
    if (!integ) return false;
    if (integ.disabled || integ.refreshNeeded) return false;
    return true;
  }

  // ---- private ---------------------------------------------------------------

  private async _maybeAutoPause(integrationId: string) {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const since6h = new Date(Date.now() - 6 * 60 * 60 * 1000);

    const recent = await this._events.model.healthEvent.findMany({
      where: { integrationId, createdAt: { gte: since24h } },
      select: { type: true, createdAt: true },
    });

    const publishFails = recent.filter((e) => e.type === HealthEventType.PUBLISH_FAIL).length;
    const authFails = recent.filter((e) => e.type === HealthEventType.AUTH_FAIL).length;
    const rateLimits6h = recent.filter(
      (e) => e.type === HealthEventType.RATE_LIMIT_HIT && e.createdAt >= since6h
    ).length;
    const shadowSuspect = recent.some((e) => e.type === HealthEventType.SHADOWBAN_SUSPECT);

    let pauseReason: string | null = null;
    if (authFails >= 1) pauseReason = 'Auth failure — token expired or revoked, reconnect needed';
    else if (shadowSuspect) pauseReason = 'Shadowban suspected — engagement crashed unexpectedly';
    else if (publishFails >= 3) pauseReason = `${publishFails} publish failures in last 24h`;
    else if (rateLimits6h >= 5) pauseReason = `${rateLimits6h} rate-limit hits in last 6h`;

    if (pauseReason) {
      await this._integrations.model.integration.update({
        where: { id: integrationId },
        data: { disabled: true },
      });
      this._log.warn(`Auto-paused integration ${integrationId}: ${pauseReason}`);
      // Mark the pause itself as a CRITICAL event for the audit trail.
      await this._events.model.healthEvent.create({
        data: {
          integrationId,
          type: HealthEventType.SHADOWBAN_SUSPECT, // catch-all for "account is in trouble"
          severity: HealthEventSeverity.CRITICAL,
          detail: `Auto-paused: ${pauseReason}`,
        },
      });
    }
  }
}

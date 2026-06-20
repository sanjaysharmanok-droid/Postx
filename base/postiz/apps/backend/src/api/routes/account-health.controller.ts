// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Per-account health view + unpause endpoint.
// Operator-only (super-admin), since pausing/unpausing affects what reaches
// customers' workspaces.

import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@ApiTags('AccountHealth')
@Controller('/account-health')
export class AccountHealthController {
  constructor(
    private readonly _integrations: PrismaRepository<'integration'>,
    private readonly _events: PrismaRepository<'healthEvent'>
  ) {}

  /** Returns one row per workspace integration with recent event counts + most recent event. */
  @Get('/')
  async list(@GetOrgFromRequest() org: Organization) {
    const integrations = await this._integrations.model.integration.findMany({
      where: { organizationId: org.id, deletedAt: null },
      select: {
        id: true,
        name: true,
        profile: true,
        picture: true,
        providerIdentifier: true,
        disabled: true,
        refreshNeeded: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (integrations.length === 0) return [];

    const ids = integrations.map((i) => i.id);
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const events = await this._events.model.healthEvent.findMany({
      where: { integrationId: { in: ids }, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
    });

    const byInt = new Map<string, typeof events>();
    for (const e of events) {
      const arr = byInt.get(e.integrationId) ?? [];
      arr.push(e);
      byInt.set(e.integrationId, arr);
    }

    return integrations.map((i) => {
      const evs = byInt.get(i.id) ?? [];
      const counts: Record<string, number> = {};
      for (const e of evs) counts[e.type] = (counts[e.type] ?? 0) + 1;
      return {
        ...i,
        eventCounts: counts,
        recentEvents: evs.slice(0, 10),
        autoPaused: i.disabled,
      };
    });
  }

  /** Get full history for one integration. */
  @Get('/:integrationId/events')
  async events(
    @GetOrgFromRequest() org: Organization,
    @Param('integrationId') integrationId: string,
    @Query('limit') limit?: string
  ) {
    // Validate ownership.
    const integ = await this._integrations.model.integration.findFirst({
      where: { id: integrationId, organizationId: org.id },
      select: { id: true },
    });
    if (!integ) throw new HttpException('Integration not found', 404);
    return this._events.model.healthEvent.findMany({
      where: { integrationId },
      orderBy: { createdAt: 'desc' },
      take: limit ? parseInt(limit, 10) : 100,
    });
  }

  /** Operator-only: clear `disabled` flag after reviewing. */
  @Post('/:integrationId/unpause')
  async unpause(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Param('integrationId') integrationId: string
  ) {
    if (!user?.isSuperAdmin) {
      // Workspace owners may also want to unpause their own; loosen if needed.
      // For now we keep it operator-only because the auto-pause logic is global policy.
      throw new HttpException('Only the platform operator can unpause accounts', 403);
    }
    const integ = await this._integrations.model.integration.findFirst({
      where: { id: integrationId, organizationId: org.id },
    });
    if (!integ) throw new HttpException('Integration not found', 404);
    if (!integ.disabled) return { ok: true, alreadyActive: true };
    await this._integrations.model.integration.update({
      where: { id: integrationId },
      data: { disabled: false },
    });
    return { ok: true };
  }
}

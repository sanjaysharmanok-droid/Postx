// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — AppConfig repository (raw DB access, no decryption).

import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AppConfigScope } from '@prisma/client';

@Injectable()
export class AppConfigRepository {
  constructor(
    private readonly _appConfig: PrismaRepository<'appConfig'>,
    private readonly _auditLog: PrismaRepository<'auditLog'>
  ) {}

  findOne(scope: AppConfigScope, key: string, organizationId?: string | null) {
    // Prisma's compound-unique `where` rejects null for nullable parts in v6+.
    // The (scope, organizationId, key) combination is still unique at DB level,
    // so a findFirst here is safe.
    return this._appConfig.model.appConfig.findFirst({
      where: {
        scope,
        organizationId: organizationId ?? null,
        key,
      },
    });
  }

  list(scope: AppConfigScope, organizationId?: string | null) {
    return this._appConfig.model.appConfig.findMany({
      where: {
        scope,
        organizationId: organizationId ?? null,
      },
      select: {
        id: true,
        scope: true,
        organizationId: true,
        key: true,
        hint: true,
        description: true,
        updatedById: true,
        createdAt: true,
        updatedAt: true,
        // valueEnc deliberately omitted — never exposed via list().
      },
      orderBy: { key: 'asc' },
    });
  }

  async upsert(input: {
    scope: AppConfigScope;
    organizationId?: string | null;
    key: string;
    valueEnc: string;
    hint?: string;
    description?: string;
    updatedById?: string | null;
  }) {
    const orgId = input.organizationId ?? null;
    // Manual upsert: same null-in-compound-unique limitation as findOne.
    const existing = await this._appConfig.model.appConfig.findFirst({
      where: { scope: input.scope, organizationId: orgId, key: input.key },
      select: { id: true },
    });
    if (existing) {
      return this._appConfig.model.appConfig.update({
        where: { id: existing.id },
        data: {
          valueEnc: input.valueEnc,
          hint: input.hint,
          description: input.description,
          updatedById: input.updatedById ?? null,
        },
      });
    }
    return this._appConfig.model.appConfig.create({
      data: {
        scope: input.scope,
        organizationId: orgId,
        key: input.key,
        valueEnc: input.valueEnc,
        hint: input.hint,
        description: input.description,
        updatedById: input.updatedById ?? null,
      },
    });
  }

  async delete(scope: AppConfigScope, key: string, organizationId?: string | null) {
    const existing = await this._appConfig.model.appConfig.findFirst({
      where: { scope, organizationId: organizationId ?? null, key },
      select: { id: true },
    });
    if (!existing) return { count: 0 };
    await this._appConfig.model.appConfig.delete({ where: { id: existing.id } });
    return { count: 1 };
  }

  audit(input: {
    organizationId?: string | null;
    actorUserId?: string | null;
    action: string;
    target?: string;
    meta?: any;
    ip?: string;
    userAgent?: string;
  }) {
    return this._auditLog.model.auditLog.create({
      data: {
        organizationId: input.organizationId ?? null,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        target: input.target,
        meta: input.meta,
        ip: input.ip,
        userAgent: input.userAgent,
      },
    });
  }
}

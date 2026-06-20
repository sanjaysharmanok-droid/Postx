// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Settings → Integrations API.
// All endpoints require a super-admin for GLOBAL scope; ORGANIZATION scope
// requires an org-owner. Plaintext values never leave the server.

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppConfigScope, Organization, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import {
  ProviderId,
  ProviderKeys,
  runConnectionTest,
} from '@gitroom/nestjs-libraries/app-config/connection-tests';

@ApiTags('AppConfig')
@Controller('/app-config')
export class AppConfigController {
  constructor(private readonly _config: AppConfigService) {}

  /** Owners can edit their own org-scoped config. Super-admins can edit GLOBAL. */
  private resolveScope(user: User, requested?: string): AppConfigScope {
    if (requested === 'GLOBAL') {
      if (!user?.isSuperAdmin) throw new HttpException('Forbidden: GLOBAL scope is super-admin only', 403);
      return AppConfigScope.GLOBAL;
    }
    return AppConfigScope.ORGANIZATION;
  }

  @Get('/')
  async list(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Query('scope') scope?: string
  ) {
    const resolved = this.resolveScope(user, scope);
    return this._config.list({
      scope: resolved,
      organizationId: resolved === AppConfigScope.ORGANIZATION ? org.id : undefined,
    });
  }

  @Post('/')
  async set(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Body() body: { key: string; value: string; scope?: string; description?: string }
  ) {
    if (!body?.key || typeof body.value !== 'string') {
      throw new HttpException('key and value (string) are required', 400);
    }
    const resolved = this.resolveScope(user, body.scope);
    return this._config.setConfig(body.key, body.value, {
      scope: resolved,
      organizationId: resolved === AppConfigScope.ORGANIZATION ? org.id : undefined,
      description: body.description,
      updatedById: user.id,
    });
  }

  @Delete('/:key')
  async unset(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Param('key') key: string,
    @Query('scope') scope?: string
  ) {
    const resolved = this.resolveScope(user, scope);
    return this._config.unset(key, {
      scope: resolved,
      organizationId: resolved === AppConfigScope.ORGANIZATION ? org.id : undefined,
      updatedById: user.id,
    });
  }

  /** Lightweight metadata: what providers exist, what keys they need. */
  @Get('/providers')
  providers() {
    return Object.entries(ProviderKeys).map(([id, keys]) => ({ id, keys }));
  }

  /** Run a "Test connection" for one provider in the chosen scope. */
  @Post('/test/:provider')
  async test(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Param('provider') provider: string,
    @Body() body: { scope?: string } = {}
  ) {
    const id = provider as ProviderId;
    if (!ProviderKeys[id]) throw new HttpException(`Unknown provider: ${provider}`, 400);

    const resolved = this.resolveScope(user, body.scope);
    const creds = await this._config.getMany(ProviderKeys[id], {
      scope: resolved,
      organizationId: resolved === AppConfigScope.ORGANIZATION ? org.id : undefined,
    });
    return runConnectionTest(id, creds);
  }
}

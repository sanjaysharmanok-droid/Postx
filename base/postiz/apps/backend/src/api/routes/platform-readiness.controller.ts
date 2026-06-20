// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Operator dashboard endpoint: which platforms are connectable?
// Returns one row per social platform with the credentials it requires and
// whether they are currently set in AppConfig. Customer-facing routes use
// this to gracefully hide platforms whose credentials aren't ready yet.

import { Controller, Get, HttpException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppConfigScope, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';

interface PlatformReadiness {
  id: string;             // 'instagram' | 'threads' | 'x' | ...
  label: string;
  requiredKeys: string[];
  setKeys: string[];
  ready: boolean;
}

const PLATFORMS: { id: string; label: string; keys: string[] }[] = [
  { id: 'instagram-standalone', label: 'Instagram (Direct Login)', keys: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'] },
  { id: 'instagram-via-fb',     label: 'Instagram (via Facebook)',  keys: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'] },
  { id: 'facebook',             label: 'Facebook Pages',             keys: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'] },
  { id: 'threads',              label: 'Threads',                    keys: ['THREADS_APP_ID', 'THREADS_APP_SECRET'] },
  { id: 'x',                    label: 'X (Twitter)',                keys: ['X_API_KEY', 'X_API_SECRET'] },
];

@ApiTags('PlatformReadiness')
@Controller('/platform-readiness')
export class PlatformReadinessController {
  constructor(private readonly _config: AppConfigService) {}

  @Get('/')
  async list(@GetUserFromRequest() user: User): Promise<PlatformReadiness[]> {
    if (!user?.isSuperAdmin) {
      throw new HttpException('Forbidden — operator only', 403);
    }

    const result: PlatformReadiness[] = [];
    for (const p of PLATFORMS) {
      const setKeys: string[] = [];
      for (const k of p.keys) {
        const v = await this._config.tryGetConfig(k, { scope: AppConfigScope.GLOBAL });
        if (v && v.trim().length > 0) setKeys.push(k);
      }
      result.push({
        id: p.id,
        label: p.label,
        requiredKeys: p.keys,
        setKeys,
        ready: setKeys.length === p.keys.length,
      });
    }
    return result;
  }
}

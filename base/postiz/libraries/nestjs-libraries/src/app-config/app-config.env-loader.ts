// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — On boot, hydrate process.env from AppConfig (GLOBAL scope).
//
// Why: Postiz's existing providers (Instagram/Threads/X/etc.) read credentials
// from process.env directly. Rather than refactor all of them, we copy GLOBAL
// AppConfig values into process.env *once* at startup. This gives us:
//   1. Per-spec C1: operator only manages MASTER_ENCRYPTION_KEY in env.
//   2. Zero changes to dozens of existing providers.
//   3. Hot updates via UI take effect on next restart (acceptable for platform
//      credentials, which change rarely).
//
// process.env values that already exist (from .env / docker / k8s secrets)
// take precedence — that lets operators override at deploy-time if needed.

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AppConfigScope } from '@prisma/client';
import { AppConfigRepository } from '@gitroom/nestjs-libraries/app-config/app-config.repository';
import { decryptValue } from '@gitroom/nestjs-libraries/app-config/crypto';

@Injectable()
export class AppConfigEnvLoader implements OnModuleInit {
  private readonly _log = new Logger('AppConfigEnvLoader');

  constructor(private readonly _repo: AppConfigRepository) {}

  async onModuleInit() {
    try {
      const rows = await this._repo.list(AppConfigScope.GLOBAL, null);
      let hydrated = 0;
      let skipped = 0;

      for (const meta of rows) {
        // The list() call deliberately omits valueEnc; re-fetch with full row.
        const full = await this._repo.findOne(AppConfigScope.GLOBAL, meta.key, null);
        if (!full?.valueEnc) continue;

        // Don't trample explicit env values — operator override wins.
        if (process.env[meta.key] !== undefined && process.env[meta.key] !== '') {
          skipped++;
          continue;
        }
        try {
          process.env[meta.key] = decryptValue(full.valueEnc);
          hydrated++;
        } catch (e) {
          this._log.error(
            `Failed to decrypt AppConfig key "${meta.key}". ` +
            `Likely the MASTER_ENCRYPTION_KEY changed. ` +
            `Re-save the value via Settings → Integrations.`
          );
        }
      }

      this._log.log(
        `Hydrated ${hydrated} env var(s) from AppConfig` +
        (skipped > 0 ? `, ${skipped} skipped (already in env)` : '')
      );
    } catch (e: any) {
      // Don't crash boot — first-time setup may have no AppConfig rows yet.
      this._log.warn(`AppConfig env hydration skipped: ${e?.message ?? e}`);
    }
  }
}

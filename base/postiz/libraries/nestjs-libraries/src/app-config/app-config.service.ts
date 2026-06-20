// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Encrypted app-config service (spec C1).
// Reads/writes the AppConfig table, transparently encrypting/decrypting with
// MASTER_ENCRYPTION_KEY. Caches plaintext values in memory for fast hot-path
// reads (e.g. publishers checking platform credentials per request).

import { Injectable, NotFoundException } from '@nestjs/common';
import { AppConfigScope } from '@prisma/client';
import { AppConfigRepository } from '@gitroom/nestjs-libraries/app-config/app-config.repository';
import {
  buildHint,
  decryptValue,
  encryptValue,
} from '@gitroom/nestjs-libraries/app-config/crypto';

type CacheKey = string; // `${scope}|${orgId ?? '_'}|${key}`

interface CacheEntry {
  value: string;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;

function ck(scope: AppConfigScope, orgId: string | null | undefined, key: string): CacheKey {
  return `${scope}|${orgId ?? '_'}|${key}`;
}

@Injectable()
export class AppConfigService {
  private readonly _cache = new Map<CacheKey, CacheEntry>();

  constructor(private readonly _repo: AppConfigRepository) {}

  /**
   * Get a decrypted value. Throws NotFoundException if missing.
   * Resolution order (when scope=ORGANIZATION): org-scoped → falls back to GLOBAL.
   */
  async getConfig(
    key: string,
    opts: { scope?: AppConfigScope; organizationId?: string } = {}
  ): Promise<string> {
    const v = await this.tryGetConfig(key, opts);
    if (v == null) {
      throw new NotFoundException(`Missing config: ${key}`);
    }
    return v;
  }

  async tryGetConfig(
    key: string,
    opts: { scope?: AppConfigScope; organizationId?: string } = {}
  ): Promise<string | null> {
    const scope = opts.scope ?? AppConfigScope.GLOBAL;
    const organizationId = opts.organizationId;

    // Cache lookup first (the org-scoped slot is its own cache key).
    const cKey = ck(scope, organizationId, key);
    const cached = this._cache.get(cKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    // DB lookup with org→global fallback.
    let row = await this._repo.findOne(scope, key, organizationId ?? null);
    if (!row && scope === AppConfigScope.ORGANIZATION) {
      row = await this._repo.findOne(AppConfigScope.GLOBAL, key, null);
    }
    if (!row) {
      this._cache.delete(cKey);
      return null;
    }

    const plaintext = decryptValue(row.valueEnc);
    this._cache.set(cKey, {
      value: plaintext,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return plaintext;
  }

  /**
   * Bulk read: returns a map { key -> plaintext or null } scoped as requested.
   * Useful when a feature needs many keys at once (e.g. boot Meta provider).
   */
  async getMany(
    keys: string[],
    opts: { scope?: AppConfigScope; organizationId?: string } = {}
  ): Promise<Record<string, string | null>> {
    const out: Record<string, string | null> = {};
    await Promise.all(
      keys.map(async (k) => {
        out[k] = await this.tryGetConfig(k, opts);
      })
    );
    return out;
  }

  async setConfig(
    key: string,
    value: string,
    opts: {
      scope?: AppConfigScope;
      organizationId?: string;
      description?: string;
      updatedById?: string | null;
    } = {}
  ) {
    const scope = opts.scope ?? AppConfigScope.GLOBAL;
    const valueEnc = encryptValue(value);
    const hint = buildHint(value);

    const row = await this._repo.upsert({
      scope,
      organizationId: opts.organizationId,
      key,
      valueEnc,
      hint,
      description: opts.description,
      updatedById: opts.updatedById,
    });

    // Invalidate cache for this exact slot.
    this._cache.delete(ck(scope, opts.organizationId, key));

    await this._repo.audit({
      organizationId: opts.organizationId,
      actorUserId: opts.updatedById ?? null,
      action: 'config.set',
      target: `${scope}:${opts.organizationId ?? '_'}:${key}`,
      meta: { hint },
    });

    // Return the safe view (no plaintext, no ciphertext).
    return {
      id: row.id,
      scope: row.scope,
      organizationId: row.organizationId,
      key: row.key,
      hint: row.hint,
      description: row.description,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * List metadata only (no values). Safe to expose to the UI.
   */
  list(
    opts: { scope?: AppConfigScope; organizationId?: string } = {}
  ) {
    const scope = opts.scope ?? AppConfigScope.GLOBAL;
    return this._repo.list(scope, opts.organizationId ?? null);
  }

  async unset(
    key: string,
    opts: { scope?: AppConfigScope; organizationId?: string; updatedById?: string | null } = {}
  ) {
    const scope = opts.scope ?? AppConfigScope.GLOBAL;
    await this._repo.delete(scope, key, opts.organizationId ?? null);
    this._cache.delete(ck(scope, opts.organizationId, key));
    await this._repo.audit({
      organizationId: opts.organizationId,
      actorUserId: opts.updatedById ?? null,
      action: 'config.unset',
      target: `${scope}:${opts.organizationId ?? '_'}:${key}`,
    });
    return { ok: true };
  }

  /** Test only — clears the in-process cache. */
  _flushCache() {
    this._cache.clear();
  }
}

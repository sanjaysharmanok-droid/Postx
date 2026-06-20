// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Analytics service. Aggregates PostAnalytics for charts +
// "best time / best hook" computation.

import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export interface DashboardSummary {
  windowDays: number;
  postsPublished: number;
  totalReach: number;
  totalImpressions: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  followerCountByIntegration: { integrationId: string; latest: number | null }[];
}

export interface PerAccountRow {
  integrationId: string;
  integrationName: string | null;
  integrationProfile: string | null;
  platform: string;
  postsPublished: number;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  followers: number | null;
}

export interface BestHook {
  hook: string;
  posts: number;
  avgEngagement: number; // (likes + comments + shares) / impressions
  totalEngagement: number;
}

export interface BestHourBucket {
  hour: number;          // 0..23 in workspace UTC
  posts: number;
  avgEngagement: number;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly _analytics: PrismaRepository<'postAnalytics'>,
    private readonly _scheduled: PrismaRepository<'scheduledJob'>,
    private readonly _integrations: PrismaRepository<'integration'>
  ) {}

  /** Headline numbers for the workspace dashboard. */
  async summary(organizationId: string, windowDays = 30): Promise<DashboardSummary> {
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

    // Use the LATEST snapshot per externalPostId (most recent metric values).
    const latest = await this._latestPerPost(organizationId, since);

    const totals = latest.reduce(
      (a, r) => {
        a.totalReach += r.reach ?? 0;
        a.totalImpressions += r.impressions ?? 0;
        a.totalLikes += r.likes ?? 0;
        a.totalComments += r.comments ?? 0;
        a.totalShares += r.shares ?? 0;
        a.totalSaves += r.saves ?? 0;
        return a;
      },
      {
        totalReach: 0,
        totalImpressions: 0,
        totalLikes: 0,
        totalComments: 0,
        totalShares: 0,
        totalSaves: 0,
      }
    );

    // Latest follower count per integration (a sparse, account-level snapshot).
    const followerLatest = await this._latestFollowerByIntegration(organizationId, since);

    return {
      windowDays,
      postsPublished: latest.length,
      ...totals,
      followerCountByIntegration: followerLatest,
    };
  }

  /** Per-account rollup. */
  async byAccount(organizationId: string, windowDays = 30): Promise<PerAccountRow[]> {
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const latest = await this._latestPerPost(organizationId, since);

    const integrations = await this._integrations.model.integration.findMany({
      where: { organizationId, deletedAt: null },
      select: { id: true, name: true, profile: true, providerIdentifier: true },
    });
    const intById = new Map(integrations.map((i) => [i.id, i]));

    // Group by integration.
    const byInt = new Map<string, ReturnType<AnalyticsService['_latestPerPost']> extends Promise<infer T> ? T : never>();
    for (const row of latest) {
      const arr: any[] = (byInt.get(row.integrationId) as any) ?? [];
      arr.push(row);
      byInt.set(row.integrationId, arr as any);
    }

    const out: PerAccountRow[] = [];
    for (const i of integrations) {
      const rows = (byInt.get(i.id) as any[]) ?? [];
      const totals = rows.reduce(
        (a, r) => {
          a.reach += r.reach ?? 0;
          a.impressions += r.impressions ?? 0;
          a.likes += r.likes ?? 0;
          a.comments += r.comments ?? 0;
          a.shares += r.shares ?? 0;
          if ((r.accountFollowers ?? 0) > a.followers) a.followers = r.accountFollowers;
          return a;
        },
        { reach: 0, impressions: 0, likes: 0, comments: 0, shares: 0, followers: 0 }
      );
      out.push({
        integrationId: i.id,
        integrationName: i.name,
        integrationProfile: i.profile,
        platform: i.providerIdentifier,
        postsPublished: rows.length,
        reach: totals.reach,
        impressions: totals.impressions,
        likes: totals.likes,
        comments: totals.comments,
        shares: totals.shares,
        followers: totals.followers || null,
      });
    }
    return out.sort((a, b) => b.impressions - a.impressions);
  }

  /** Top-N hooks ranked by avg engagement rate. */
  async bestHooks(organizationId: string, windowDays = 60, topN = 10): Promise<BestHook[]> {
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const latest = await this._latestPerPost(organizationId, since);

    const map = new Map<string, { posts: number; totalEng: number; totalImp: number }>();
    for (const r of latest) {
      if (!r.hook) continue;
      const eng = (r.likes ?? 0) + (r.comments ?? 0) + (r.shares ?? 0);
      const imp = Math.max(1, r.impressions ?? r.reach ?? 0);
      const cur = map.get(r.hook) ?? { posts: 0, totalEng: 0, totalImp: 0 };
      cur.posts++;
      cur.totalEng += eng;
      cur.totalImp += imp;
      map.set(r.hook, cur);
    }

    return Array.from(map.entries())
      .map(([hook, v]) => ({
        hook,
        posts: v.posts,
        avgEngagement: v.totalEng / v.totalImp,
        totalEngagement: v.totalEng,
      }))
      .filter((r) => r.posts >= 1)
      .sort((a, b) => b.avgEngagement - a.avgEngagement)
      .slice(0, topN);
  }

  /** Hour-of-day buckets ranked by avg engagement. */
  async bestHours(organizationId: string, windowDays = 60): Promise<BestHourBucket[]> {
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    // Need scheduledAt → join with scheduledJob.
    const latest = await this._latestPerPost(organizationId, since);
    const jobIds = latest.map((r) => r.scheduledJobId).filter(Boolean) as string[];
    if (!jobIds.length) return [];
    const jobs = await this._scheduled.model.scheduledJob.findMany({
      where: { id: { in: jobIds } },
      select: { id: true, scheduledAt: true },
    });
    const jobById = new Map(jobs.map((j) => [j.id, j]));

    const buckets = new Map<number, { posts: number; totalEng: number; totalImp: number }>();
    for (const r of latest) {
      if (!r.scheduledJobId) continue;
      const job = jobById.get(r.scheduledJobId);
      if (!job) continue;
      const hour = job.scheduledAt.getUTCHours();
      const eng = (r.likes ?? 0) + (r.comments ?? 0) + (r.shares ?? 0);
      const imp = Math.max(1, r.impressions ?? r.reach ?? 0);
      const cur = buckets.get(hour) ?? { posts: 0, totalEng: 0, totalImp: 0 };
      cur.posts++;
      cur.totalEng += eng;
      cur.totalImp += imp;
      buckets.set(hour, cur);
    }

    return Array.from(buckets.entries())
      .map(([hour, v]) => ({
        hour,
        posts: v.posts,
        avgEngagement: v.totalEng / v.totalImp,
      }))
      .sort((a, b) => a.hour - b.hour);
  }

  // ---- internal --------------------------------------------------------------

  /**
   * For each (externalPostId) within the window, return the LATEST snapshot.
   * Implemented via Prisma — since Postgres distinct-on isn't expressible in
   * Prisma's typed query API, we groupBy max(capturedAt) then re-fetch.
   */
  private async _latestPerPost(organizationId: string, since: Date) {
    const groups = await this._analytics.model.postAnalytics.groupBy({
      by: ['externalPostId'],
      where: { organizationId, capturedAt: { gte: since } },
      _max: { capturedAt: true },
    });
    if (!groups.length) return [];
    const orFilters = groups
      .filter((g) => g._max.capturedAt)
      .map((g) => ({ externalPostId: g.externalPostId, capturedAt: g._max.capturedAt! }));
    return this._analytics.model.postAnalytics.findMany({
      where: { OR: orFilters },
    });
  }

  private async _latestFollowerByIntegration(organizationId: string, since: Date) {
    const integrations = await this._integrations.model.integration.findMany({
      where: { organizationId, deletedAt: null },
      select: { id: true },
    });
    const out: { integrationId: string; latest: number | null }[] = [];
    for (const i of integrations) {
      const r = await this._analytics.model.postAnalytics.findFirst({
        where: {
          integrationId: i.id,
          accountFollowers: { not: null },
          capturedAt: { gte: since },
        },
        orderBy: { capturedAt: 'desc' },
        select: { accountFollowers: true },
      });
      out.push({ integrationId: i.id, latest: r?.accountFollowers ?? null });
    }
    return out;
  }
}

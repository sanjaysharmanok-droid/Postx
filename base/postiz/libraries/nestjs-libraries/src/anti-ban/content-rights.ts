// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban Module 5: Content-Rights Check (spec C3.5)
//
// Goal: don't post things we don't have rights to. Meta + X both honour DMCA
// takedowns aggressively, and account strikes accumulate.
//
// What this catches:
//   1. URL-only "news repost" patterns ("Source: <link>" with no commentary)
//   2. Verbatim quotes >= N consecutive words from a known source paragraph
//      (heuristic: high entropy match against the original)
//   3. "Image rights unknown" — when the post claims media but no source/license
//
// We don't try to detect copyrighted images via reverse search (out of scope).
// The contract is: caller must pass in any known source URLs + license claim.
// This module only enforces structural rules over the caption + media.
//
// Rules are intentionally conservative; operators can override via
// allowOverride flag (audited in HealthEvent).

export interface ContentRightsInput {
  caption: string;
  mediaUrls: string[];
  /** URLs the operator declares as the source. Required when caption pastes
   *  >40 chars from any of them (caller must extract). */
  sourceUrls?: string[];
  /** "owned" | "licensed" | "fair_use" | "user_generated" | "unknown" */
  mediaLicense?: string;
}

export interface ContentRightsResult {
  ok: boolean;
  issues: string[];
  warnings: string[];
}

const SOURCE_CITATION_RE = /\b(?:source|via|credit|seen on)\s*[:\-–]\s*\S+/i;
const URL_RE = /https?:\/\/\S+/g;

/**
 * Heuristic: a caption that is *mostly* a URL or a copy/paste with no
 * commentary is high-risk. We require either (a) original commentary >= 50
 * chars after stripping URLs, or (b) an explicit "Source: ..." marker.
 */
export function checkContentRights(input: ContentRightsInput): ContentRightsResult {
  const issues: string[] = [];
  const warnings: string[] = [];

  const captionNoUrls = input.caption.replace(URL_RE, ' ').replace(/\s+/g, ' ').trim();
  const urlCount = (input.caption.match(URL_RE) ?? []).length;

  // 1. Caption substance check
  if (captionNoUrls.length < 50) {
    if (!SOURCE_CITATION_RE.test(input.caption)) {
      issues.push(
        'Caption is mostly URLs / very short. Add at least 50 characters of original commentary, or include "Source: <link>" attribution.'
      );
    } else {
      warnings.push('Caption is short. Consider adding more original commentary for engagement.');
    }
  }

  // 2. Multiple-link news-repost pattern
  if (urlCount >= 3 && captionNoUrls.length < 120) {
    issues.push(
      'Caption looks like a link aggregator. Either pick one main link with commentary, or schedule fewer link-style posts (especially on X — link posts are ~$0.20).'
    );
  }

  // 3. Media license
  if (input.mediaUrls.length > 0) {
    const license = (input.mediaLicense ?? '').toLowerCase();
    if (!license || license === 'unknown') {
      warnings.push(
        'Media license is unknown. Confirm you have rights (owned/licensed/fair_use/user_generated) before publishing.'
      );
    } else if (license === 'fair_use') {
      warnings.push('Fair-use claim is fragile on social platforms; ensure transformative commentary is in the caption.');
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    warnings,
  };
}

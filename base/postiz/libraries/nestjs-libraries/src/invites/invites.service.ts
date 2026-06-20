// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Invite-based onboarding (spec D6).
// Agency model: operator creates a single-use, expiring link → recipient opens it →
// signs in (or registers) → connects a social account → account lands in the
// inviter's workspace.

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { InviteStatus, SomediaInvite, SomediaInviteRole } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export interface CreateInviteInput {
  organizationId: string;
  createdByUserId: string;
  role?: SomediaInviteRole;
  email?: string;
  noteForRecipient?: string;
  /** Days until expiry. Default 7. */
  expiresInDays?: number;
}

@Injectable()
export class InvitesService {
  constructor(
    private readonly _invites: PrismaRepository<'somediaInvite'>,
    private readonly _orgs: PrismaRepository<'organization'>,
    private readonly _users: PrismaRepository<'user'>,
    private readonly _userOrgs: PrismaRepository<'userOrganization'>
  ) {}

  /** 32-byte URL-safe random token (base64url ≈ 43 chars). */
  private _newToken() {
    return randomBytes(32).toString('base64url');
  }

  async create(input: CreateInviteInput) {
    const expiresAt = new Date(
      Date.now() + (input.expiresInDays ?? 7) * 24 * 60 * 60 * 1000
    );
    const token = this._newToken();
    return this._invites.model.somediaInvite.create({
      data: {
        organizationId: input.organizationId,
        createdByUserId: input.createdByUserId,
        token,
        role: input.role ?? SomediaInviteRole.CONNECTOR,
        email: input.email?.toLowerCase() ?? null,
        noteForRecipient: input.noteForRecipient ?? null,
        expiresAt,
      },
    });
  }

  /** List invites for a workspace. Newest first. */
  list(organizationId: string, status?: InviteStatus) {
    return this._invites.model.somediaInvite.findMany({
      where: { organizationId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Public lookup — used by the unauthenticated landing page. */
  async preview(token: string) {
    const inv = await this._invites.model.somediaInvite.findUnique({
      where: { token },
      include: {
        organization: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true, email: true, picture: { select: { path: true } } } },
      },
    });
    if (!inv) throw new NotFoundException('Invite not found');
    const status = await this._effectiveStatus(inv);
    return {
      token: inv.token,
      status,
      role: inv.role,
      email: inv.email,
      noteForRecipient: inv.noteForRecipient,
      organization: inv.organization,
      createdBy: {
        name: inv.createdBy?.name ?? null,
        email: inv.createdBy?.email ?? null,
        avatar: inv.createdBy?.picture?.path ?? null,
      },
      expiresAt: inv.expiresAt,
    };
  }

  /**
   * Accept an invite for an already-authenticated user. Creates a UserOrganization
   * row with the invite's role and marks the invite ACCEPTED.
   */
  async accept(token: string, acceptingUserId: string, acceptingUserEmail: string) {
    const inv = await this._invites.model.somediaInvite.findUnique({ where: { token } });
    if (!inv) throw new NotFoundException('Invite not found');

    const status = await this._effectiveStatus(inv);
    if (status !== InviteStatus.PENDING) {
      throw new BadRequestException(`Invite is ${status.toLowerCase()}, cannot accept`);
    }
    if (inv.email && inv.email !== acceptingUserEmail.toLowerCase()) {
      throw new BadRequestException(
        `This invite is reserved for ${inv.email}; sign in with that email to accept.`
      );
    }

    // Add to organization if not already a member.
    const existing = await this._userOrgs.model.userOrganization.findFirst({
      where: { userId: acceptingUserId, organizationId: inv.organizationId },
    });
    if (!existing) {
      await this._userOrgs.model.userOrganization.create({
        data: {
          userId: acceptingUserId,
          organizationId: inv.organizationId,
          role: this._mapInviteRoleToOrgRole(inv.role),
          disabled: false,
        },
      });
    }

    // Stamp the invite.
    await this._invites.model.somediaInvite.update({
      where: { id: inv.id },
      data: { status: InviteStatus.ACCEPTED, acceptedAt: new Date(), acceptedByUserId: acceptingUserId },
    });

    return { ok: true, organizationId: inv.organizationId, role: inv.role };
  }

  async revoke(id: string, organizationId: string) {
    return this._invites.model.somediaInvite.updateMany({
      where: { id, organizationId, status: InviteStatus.PENDING },
      data: { status: InviteStatus.REVOKED },
    });
  }

  // ---- helpers ---------------------------------------------------------------

  /** Lazily flips PENDING → EXPIRED if past expiresAt; returns the resolved status. */
  private async _effectiveStatus(inv: SomediaInvite): Promise<InviteStatus> {
    if (inv.status === InviteStatus.PENDING && inv.expiresAt.getTime() < Date.now()) {
      await this._invites.model.somediaInvite.update({
        where: { id: inv.id },
        data: { status: InviteStatus.EXPIRED },
      });
      return InviteStatus.EXPIRED;
    }
    return inv.status;
  }

  private _mapInviteRoleToOrgRole(role: SomediaInviteRole): 'USER' | 'ADMIN' | 'SUPERADMIN' {
    if (role === SomediaInviteRole.ADMIN) return 'ADMIN';
    return 'USER'; // MEMBER + CONNECTOR both map to USER at the org-membership level
  }
}

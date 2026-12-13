import type { Express, Request, Response } from 'express';
import { query, withTransaction } from '../lib/db';
import { generateInviteCode, isUuid } from '../lib/security';
import { requireUser, type UserPrincipal } from './auth';

export interface FamilyMemberDto {
  id: string;
  username: string;
  displayName: string;
  joinedAt: string;
}

export interface FamilyInviteDto {
  id: string;
  code: string;
  createdBy: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface FamilyDto {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  members: FamilyMemberDto[];
  invites: FamilyInviteDto[];
}

export async function isFamilyMember(familyId: string, userId: string): Promise<boolean> {
  if (!isUuid(familyId)) return false;
  const res = await query<{ exists: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM family_members WHERE family_id = $1 AND user_id = $2
     ) AS exists`,
    [familyId, userId]
  );
  return Boolean(res.rows[0]?.exists);
}

export async function loadFamilyDetail(familyId: string): Promise<FamilyDto | null> {
  const famRes = await query<{
    id: string;
    name: string;
    created_by: string;
    created_at: Date;
  }>('SELECT id, name, created_by, created_at FROM families WHERE id = $1', [familyId]);

  const fam = famRes.rows[0];
  if (!fam) return null;

  const [membersRes, invitesRes] = await Promise.all([
    query<{
      id: string;
      username: string;
      display_name: string;
      joined_at: Date;
    }>(
      `SELECT u.id, u.username, u.display_name, fm.joined_at
       FROM family_members fm
       JOIN users u ON u.id = fm.user_id
       WHERE fm.family_id = $1
       ORDER BY fm.joined_at ASC`,
      [familyId]
    ),
    query<{
      id: string;
      code: string;
      created_by: string;
      expires_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, code, created_by, expires_at, created_at
       FROM family_invites
       WHERE family_id = $1
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC`,
      [familyId]
    ),
  ]);

  return {
    id: fam.id,
    name: fam.name,
    createdBy: fam.created_by,
    createdAt: fam.created_at.toISOString(),
    members: membersRes.rows.map((m) => ({
      id: m.id,
      username: m.username,
      displayName: m.display_name,
      joinedAt: m.joined_at.toISOString(),
    })),
    invites: invitesRes.rows.map((inv) => ({
      id: inv.id,
      code: inv.code,
      createdBy: inv.created_by,
      expiresAt: inv.expires_at ? inv.expires_at.toISOString() : null,
      createdAt: inv.created_at.toISOString(),
    })),
  };
}

export async function listUserFamiliesDetailed(userId: string): Promise<FamilyDto[]> {
  const famIdsRes = await query<{ family_id: string }>(
    `SELECT fm.family_id
     FROM family_members fm
     JOIN families f ON f.id = fm.family_id
     WHERE fm.user_id = $1
     ORDER BY f.created_at ASC`,
    [userId]
  );

  const results = await Promise.all(
    famIdsRes.rows.map((row) => loadFamilyDetail(row.family_id))
  );
  return results.filter((f): f is FamilyDto => f !== null);
}

export function registerFamilyRoutes(app: Express): void {
  // GET /api/families
  app.get('/api/families', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const families = await listUserFamiliesDetailed(user.userId);
      res.json({ families });
    } catch (err) {
      console.error('[Families] GET error:', err);
      res.status(500).json({ error: 'Failed to load families.' });
    }
  });

  // POST /api/families
  app.post('/api/families', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

      if (!name || name.length > 80) {
        res.status(400).json({ error: 'Family name is required (max 80 characters).' });
        return;
      }

      const familyId = await withTransaction(async (client) => {
        const famInsert = await client.query<{ id: string }>(
          'INSERT INTO families (name, created_by) VALUES ($1, $2) RETURNING id',
          [name, user.userId]
        );
        const newId = famInsert.rows[0].id;
        await client.query(
          'INSERT INTO family_members (family_id, user_id) VALUES ($1, $2)',
          [newId, user.userId]
        );
        return newId;
      });

      const family = await loadFamilyDetail(familyId);
      res.status(201).json({ family });
    } catch (err) {
      console.error('[Families] POST error:', err);
      res.status(500).json({ error: 'Failed to create family.' });
    }
  });

  // POST /api/families/:id/invites
  app.post('/api/families/:id/invites', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const familyId = req.params.id;
      if (!isUuid(familyId)) {
        res.status(400).json({ error: 'Invalid family ID.' });
        return;
      }

      if (!(await isFamilyMember(familyId, user.userId))) {
        res.status(403).json({ error: 'You are not a member of this family.' });
        return;
      }

      let expiresAt: Date | null = null;
      const expiresInDays = req.body?.expiresInDays;
      if (expiresInDays !== null && expiresInDays !== undefined) {
        const days = Number(expiresInDays);
        if (!Number.isFinite(days) || days < 1 || days > 365) {
          res.status(400).json({ error: 'expiresInDays must be between 1 and 365 (or null).' });
          return;
        }
        expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      } else {
        // Default 30 days expiry
        expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      }

      const code = generateInviteCode();
      const inserted = await query<{
        id: string;
        code: string;
        created_by: string;
        expires_at: Date | null;
        created_at: Date;
      }>(
        `INSERT INTO family_invites (family_id, code, created_by, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, code, created_by, expires_at, created_at`,
        [familyId, code, user.userId, expiresAt]
      );

      const inv = inserted.rows[0];
      res.status(201).json({
        invite: {
          id: inv.id,
          code: inv.code,
          createdBy: inv.created_by,
          expiresAt: inv.expires_at ? inv.expires_at.toISOString() : null,
          createdAt: inv.created_at.toISOString(),
        },
      });
    } catch (err) {
      console.error('[Families] Create invite error:', err);
      res.status(500).json({ error: 'Failed to generate invite code.' });
    }
  });

  // DELETE /api/families/:id/invites/:inviteId
  app.delete('/api/families/:id/invites/:inviteId', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const { id: familyId, inviteId } = req.params;
      if (!isUuid(familyId) || !isUuid(inviteId)) {
        res.status(400).json({ error: 'Invalid family or invite ID.' });
        return;
      }

      if (!(await isFamilyMember(familyId, user.userId))) {
        res.status(403).json({ error: 'You are not a member of this family.' });
        return;
      }

      const updated = await query(
        `UPDATE family_invites
         SET revoked_at = NOW()
         WHERE id = $1 AND family_id = $2 AND revoked_at IS NULL`,
        [inviteId, familyId]
      );

      if (updated.rowCount === 0) {
        res.status(404).json({ error: 'Invite not found or already revoked.' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[Families] Revoke invite error:', err);
      res.status(500).json({ error: 'Failed to revoke invite.' });
    }
  });

  // POST /api/families/join
  app.post('/api/families/join', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      if (!code || code.length > 128) {
        res.status(400).json({ error: 'A valid invite code is required.' });
        return;
      }

      const inviteRes = await query<{
        id: string;
        family_id: string;
        expires_at: Date | null;
        revoked_at: Date | null;
      }>(
        `SELECT id, family_id, expires_at, revoked_at
         FROM family_invites
         WHERE code = $1
         LIMIT 1`,
        [code]
      );

      const invite = inviteRes.rows[0];
      if (!invite || invite.revoked_at !== null) {
        res.status(404).json({ error: 'Invite code is invalid or has been revoked.' });
        return;
      }
      if (invite.expires_at && invite.expires_at.getTime() <= Date.now()) {
        res.status(410).json({ error: 'Invite code has expired.' });
        return;
      }

      const insertRes = await query(
        `INSERT INTO family_members (family_id, user_id)
         VALUES ($1, $2)
         ON CONFLICT (family_id, user_id) DO NOTHING`,
        [invite.family_id, user.userId]
      );

      const family = await loadFamilyDetail(invite.family_id);
      res.json({
        family,
        alreadyMember: insertRes.rowCount === 0,
      });
    } catch (err) {
      console.error('[Families] Join error:', err);
      res.status(500).json({ error: 'Failed to join family.' });
    }
  });

  // DELETE /api/families/:id/leave
  app.delete('/api/families/:id/leave', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const familyId = req.params.id;
      if (!isUuid(familyId)) {
        res.status(400).json({ error: 'Invalid family ID.' });
        return;
      }

      const deleted = await withTransaction(async (client) => {
        const delRes = await client.query(
          'DELETE FROM family_members WHERE family_id = $1 AND user_id = $2',
          [familyId, user.userId]
        );
        if (delRes.rowCount === 0) {
          return false;
        }
        const remaining = await client.query<{ count: string }>(
          'SELECT COUNT(*)::text AS count FROM family_members WHERE family_id = $1',
          [familyId]
        );
        if (Number(remaining.rows[0]?.count ?? 0) === 0) {
          // Collections have ON DELETE SET NULL so owners keep their collections as personal
          await client.query('DELETE FROM families WHERE id = $1', [familyId]);
        }
        return true;
      });

      if (!deleted) {
        res.status(404).json({ error: 'You are not a member of this family.' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[Families] Leave error:', err);
      res.status(500).json({ error: 'Failed to leave family.' });
    }
  });
}

import type { Express, Request, Response } from 'express';
import { query, withTransaction } from '../lib/db';
import { hashPassword, isUuid } from '../lib/security';
import { requireUser, type UserPrincipal } from './auth';
import { canUserAccessCollection, getCollectionRow, HttpError } from './collections';
import { isFamilyMember } from './families';

const GUEST_USERNAME_REGEX = /^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$|^[a-z0-9]{2,32}$/;

export interface GuestAccountDto {
  id: string;
  username: string;
  displayName: string;
  ownerUserId: string;
  familyId: string | null;
  familyName: string | null;
  isActive: boolean;
  collectionIds: string[];
  createdAt: string;
  updatedAt: string;
}

async function verifyCollectionIdsAccessible(
  userId: string,
  rawIds: unknown
): Promise<string[]> {
  if (!Array.isArray(rawIds)) return [];
  const uniqueIds = Array.from(
    new Set(rawIds.filter((id): id is string => typeof id === 'string' && isUuid(id)))
  );
  for (const colId of uniqueIds) {
    const col = await getCollectionRow(colId);
    if (!col || !(await canUserAccessCollection(userId, col))) {
      throw new HttpError(403, 'You can only grant Guests access to collections you own or share.');
    }
  }
  return uniqueIds;
}

async function assertCanManageGuest(
  userId: string,
  guestId: string
): Promise<{ id: string; owner_user_id: string; family_id: string | null }> {
  if (!isUuid(guestId)) {
    throw new HttpError(400, 'Invalid guest account ID.');
  }
  const found = await query<{ id: string; owner_user_id: string; family_id: string | null }>(
    'SELECT id, owner_user_id, family_id FROM guest_accounts WHERE id = $1',
    [guestId]
  );
  const guest = found.rows[0];
  if (!guest) {
    throw new HttpError(404, 'Guest account not found.');
  }
  if (guest.owner_user_id === userId) {
    return guest;
  }
  if (guest.family_id && (await isFamilyMember(guest.family_id, userId))) {
    return guest;
  }
  throw new HttpError(403, 'You do not have permission to manage this guest account.');
}

async function loadGuestDto(guestId: string): Promise<GuestAccountDto | null> {
  const res = await query<{
    id: string;
    username: string;
    display_name: string;
    owner_user_id: string;
    family_id: string | null;
    family_name: string | null;
    is_active: boolean;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT g.id, g.username, g.display_name, g.owner_user_id, g.family_id,
            f.name AS family_name, g.is_active, g.created_at, g.updated_at
     FROM guest_accounts g
     LEFT JOIN families f ON f.id = g.family_id
     WHERE g.id = $1`,
    [guestId]
  );
  const row = res.rows[0];
  if (!row) return null;

  const accessRes = await query<{ collection_id: string }>(
    'SELECT collection_id FROM guest_collection_access WHERE guest_id = $1',
    [guestId]
  );

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    ownerUserId: row.owner_user_id,
    familyId: row.family_id,
    familyName: row.family_name,
    isActive: row.is_active,
    collectionIds: accessRes.rows.map((r) => r.collection_id),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function registerGuestRoutes(app: Express): void {
  // GET /api/guests
  app.get('/api/guests', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const listRes = await query<{ id: string }>(
        `SELECT g.id
         FROM guest_accounts g
         WHERE g.owner_user_id = $1
            OR g.family_id IN (SELECT family_id FROM family_members WHERE user_id = $1)
         ORDER BY g.created_at DESC`,
        [user.userId]
      );

      const guests = (
        await Promise.all(listRes.rows.map((r) => loadGuestDto(r.id)))
      ).filter((g): g is GuestAccountDto => g !== null);

      res.json({ guests });
    } catch (err) {
      console.error('[Guests] GET error:', err);
      res.status(500).json({ error: 'Failed to load guest accounts.' });
    }
  });

  // POST /api/guests
  app.post('/api/guests', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const password =
        typeof req.body?.password === 'string'
          ? req.body.password.trim()
          : typeof req.body?.pin === 'string'
            ? req.body.pin.trim()
            : '';

      if (!username || !GUEST_USERNAME_REGEX.test(username)) {
        res.status(400).json({
          error: 'Guest username must be 2–32 characters (letters, numbers, dots, underscores, hyphens).',
        });
        return;
      }
      if (!displayName || displayName.length > 64) {
        res.status(400).json({ error: 'Guest display name is required (max 64 characters).' });
        return;
      }
      if (password.length < 4 || password.length > 128) {
        res.status(400).json({ error: 'Guest password/PIN must be 4–128 characters.' });
        return;
      }

      let familyId: string | null = null;
      if (req.body?.familyId) {
        if (typeof req.body.familyId !== 'string' || !isUuid(req.body.familyId)) {
          res.status(400).json({ error: 'Invalid familyId.' });
          return;
        }
        if (!(await isFamilyMember(req.body.familyId, user.userId))) {
          res.status(403).json({ error: 'You are not a member of the selected family.' });
          return;
        }
        familyId = req.body.familyId;
      }

      const collectionIds = await verifyCollectionIdsAccessible(
        user.userId,
        req.body?.collectionIds
      );

      const existingUser = await query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(username) = $1 LIMIT 1',
        [username]
      );
      if (existingUser.rows.length > 0) {
        res.status(409).json({
          error: 'That username is already used by a registered account. Please choose another guest username.',
        });
        return;
      }

      const passwordHash = hashPassword(password);
      const createdId = await withTransaction(async (client) => {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO guest_accounts (username, display_name, password_hash, owner_user_id, family_id, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           RETURNING id`,
          [username, displayName, passwordHash, user.userId, familyId]
        );
        const guestId = ins.rows[0].id;
        for (const colId of collectionIds) {
          await client.query(
            `INSERT INTO guest_collection_access (guest_id, collection_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [guestId, colId]
          );
        }
        return guestId;
      });

      const guest = await loadGuestDto(createdId);
      res.status(201).json({ guest });
    } catch (err: unknown) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        res.status(409).json({ error: 'A guest account with that username already exists.' });
        return;
      }
      console.error('[Guests] POST error:', err);
      res.status(500).json({ error: 'Failed to create guest account.' });
    }
  });

  // PUT /api/guests/:id
  app.put('/api/guests/:id', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const guest = await assertCanManageGuest(user.userId, req.params.id);

      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : undefined;
      if (displayName !== undefined && (!displayName || displayName.length > 64)) {
        res.status(400).json({ error: 'Guest display name must be 1–64 characters.' });
        return;
      }

      const isActive =
        req.body?.isActive !== undefined ? Boolean(req.body.isActive) : undefined;

      const newPassword =
        typeof req.body?.password === 'string' && req.body.password.trim()
          ? req.body.password.trim()
          : typeof req.body?.pin === 'string' && req.body.pin.trim()
            ? req.body.pin.trim()
            : undefined;
      if (newPassword !== undefined && (newPassword.length < 4 || newPassword.length > 128)) {
        res.status(400).json({ error: 'Guest password/PIN must be 4–128 characters.' });
        return;
      }

      const collectionIds =
        req.body?.collectionIds !== undefined
          ? await verifyCollectionIdsAccessible(user.userId, req.body.collectionIds)
          : undefined;

      await withTransaction(async (client) => {
        if (displayName !== undefined) {
          await client.query(
            'UPDATE guest_accounts SET display_name = $1, updated_at = NOW() WHERE id = $2',
            [displayName, guest.id]
          );
        }
        if (isActive !== undefined) {
          await client.query(
            'UPDATE guest_accounts SET is_active = $1, updated_at = NOW() WHERE id = $2',
            [isActive, guest.id]
          );
          if (!isActive) {
            await client.query('DELETE FROM sessions WHERE guest_id = $1', [guest.id]);
          }
        }
        if (newPassword !== undefined) {
          await client.query(
            'UPDATE guest_accounts SET password_hash = $1, updated_at = NOW() WHERE id = $2',
            [hashPassword(newPassword), guest.id]
          );
          // Revoke existing sessions on password reset
          await client.query('DELETE FROM sessions WHERE guest_id = $1', [guest.id]);
        }
        if (collectionIds !== undefined) {
          await client.query('DELETE FROM guest_collection_access WHERE guest_id = $1', [
            guest.id,
          ]);
          for (const colId of collectionIds) {
            await client.query(
              `INSERT INTO guest_collection_access (guest_id, collection_id)
               VALUES ($1, $2) ON CONFLICT DO NOTHING`,
              [guest.id, colId]
            );
          }
        }
      });

      const updated = await loadGuestDto(guest.id);
      res.json({ guest: updated });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Guests] PUT error:', err);
      res.status(500).json({ error: 'Failed to update guest account.' });
    }
  });

  // DELETE /api/guests/:id
  app.delete('/api/guests/:id', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const guest = await assertCanManageGuest(user.userId, req.params.id);
      await query('DELETE FROM guest_accounts WHERE id = $1', [guest.id]);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Guests] DELETE error:', err);
      res.status(500).json({ error: 'Failed to delete guest account.' });
    }
  });
}

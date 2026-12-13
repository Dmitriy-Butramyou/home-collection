import type { Express, Request, Response } from 'express';
import { query, withTransaction } from '../lib/db';
import { hashPassword, isUuid } from '../lib/security';
import {
  requireAdmin,
  type ApprovalStatus,
  type UserPrincipal,
} from './auth';

export interface AdminUserDto {
  id: string;
  email: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
  approvalStatus: ApprovalStatus;
  approvedAt: string | null;
  createdAt: string;
}

const VALID_APPROVAL_STATUSES = new Set<ApprovalStatus>(['pending', 'approved', 'rejected']);

function toAdminUserDto(row: {
  id: string;
  email: string;
  username: string;
  display_name: string;
  is_admin: boolean;
  approval_status: ApprovalStatus;
  approved_at: Date | null;
  created_at: Date;
}): AdminUserDto {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    isAdmin: row.is_admin,
    approvalStatus: row.approval_status,
    approvedAt: row.approved_at ? row.approved_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export function registerAdminRoutes(app: Express): void {
  // GET /api/admin/users
  app.get('/api/admin/users', requireAdmin, async (_req: Request, res: Response) => {
    try {
      const result = await query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
        is_admin: boolean;
        approval_status: ApprovalStatus;
        approved_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, email, username, display_name, is_admin, approval_status, approved_at, created_at
         FROM users
         ORDER BY
           CASE approval_status
             WHEN 'pending' THEN 0
             WHEN 'approved' THEN 1
             ELSE 2
           END,
           created_at DESC`
      );

      const users = result.rows.map(toAdminUserDto);
      const pendingCount = users.filter((u) => u.approvalStatus === 'pending').length;
      const approvedCount = users.filter((u) => u.approvalStatus === 'approved').length;
      const rejectedCount = users.filter((u) => u.approvalStatus === 'rejected').length;

      res.json({
        users,
        counts: {
          total: users.length,
          pending: pendingCount,
          approved: approvedCount,
          rejected: rejectedCount,
        },
      });
    } catch (err) {
      console.error('[Admin] GET /users error:', err);
      res.status(500).json({ error: 'Failed to load users.' });
    }
  });

  // PATCH /api/admin/users/:id/approval
  app.patch('/api/admin/users/:id/approval', requireAdmin, async (req: Request, res: Response) => {
    try {
      const admin = req.authPrincipal as UserPrincipal;
      const targetId = req.params.id;
      const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';

      if (!isUuid(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      if (!VALID_APPROVAL_STATUSES.has(nextStatus as ApprovalStatus)) {
        res.status(400).json({ error: 'Status must be one of: pending, approved, rejected.' });
        return;
      }
      if (targetId === admin.userId && nextStatus !== 'approved') {
        res.status(400).json({ error: 'You cannot revoke approval from your own account.' });
        return;
      }

      const updated = await withTransaction(async (client) => {
        const existingRes = await client.query<{
          id: string;
          is_admin: boolean;
          approval_status: ApprovalStatus;
        }>('SELECT id, is_admin, approval_status FROM users WHERE id = $1 FOR UPDATE', [targetId]);

        const existing = existingRes.rows[0];
        if (!existing) {
          return null;
        }

        if (existing.is_admin && existing.approval_status === 'approved' && nextStatus !== 'approved') {
          const adminCountRes = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM users WHERE is_admin = TRUE AND approval_status = 'approved'`
          );
          if ((adminCountRes.rows[0]?.count ?? 0) <= 1) {
            throw new Error('LAST_ADMIN');
          }
        }

        const updateRes = await client.query<{
          id: string;
          email: string;
          username: string;
          display_name: string;
          is_admin: boolean;
          approval_status: ApprovalStatus;
          approved_at: Date | null;
          created_at: Date;
        }>(
          `UPDATE users
           SET approval_status = $1,
               approved_at = CASE WHEN $1 = 'approved' THEN NOW() ELSE NULL END,
               approved_by = CASE WHEN $1 = 'approved' THEN $2::uuid ELSE NULL END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING id, email, username, display_name, is_admin, approval_status, approved_at, created_at`,
          [nextStatus, admin.userId, targetId]
        );

        if (nextStatus !== 'approved') {
          await client.query('DELETE FROM sessions WHERE user_id = $1', [targetId]);
        }

        return updateRes.rows[0];
      });

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      res.json({ user: toAdminUserDto(updated) });
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_ADMIN') {
        res.status(400).json({ error: 'Cannot revoke access from the last approved administrator.' });
        return;
      }
      console.error('[Admin] PATCH /approval error:', err);
      res.status(500).json({ error: 'Failed to update user approval status.' });
    }
  });

  // PATCH /api/admin/users/:id/role
  app.patch('/api/admin/users/:id/role', requireAdmin, async (req: Request, res: Response) => {
    try {
      const admin = req.authPrincipal as UserPrincipal;
      const targetId = req.params.id;
      const isAdmin = Boolean(req.body?.isAdmin);

      if (!isUuid(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      if (targetId === admin.userId && !isAdmin) {
        res.status(400).json({ error: 'You cannot remove administrator access from your own account.' });
        return;
      }

      const updated = await withTransaction(async (client) => {
        const existingRes = await client.query<{
          id: string;
          is_admin: boolean;
          approval_status: ApprovalStatus;
        }>('SELECT id, is_admin, approval_status FROM users WHERE id = $1 FOR UPDATE', [targetId]);

        const existing = existingRes.rows[0];
        if (!existing) {
          return null;
        }

        if (existing.is_admin && !isAdmin) {
          const adminCountRes = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM users WHERE is_admin = TRUE AND approval_status = 'approved'`
          );
          if ((adminCountRes.rows[0]?.count ?? 0) <= 1) {
            throw new Error('LAST_ADMIN');
          }
        }

        const updateRes = await client.query<{
          id: string;
          email: string;
          username: string;
          display_name: string;
          is_admin: boolean;
          approval_status: ApprovalStatus;
          approved_at: Date | null;
          created_at: Date;
        }>(
          `UPDATE users
           SET is_admin = $1,
               approval_status = CASE WHEN $1 = TRUE THEN 'approved' ELSE approval_status END,
               approved_at = CASE WHEN $1 = TRUE THEN COALESCE(approved_at, NOW()) ELSE approved_at END,
               approved_by = CASE WHEN $1 = TRUE THEN COALESCE(approved_by, $2::uuid) ELSE approved_by END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING id, email, username, display_name, is_admin, approval_status, approved_at, created_at`,
          [isAdmin, admin.userId, targetId]
        );

        return updateRes.rows[0];
      });

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      res.json({ user: toAdminUserDto(updated) });
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_ADMIN') {
        res.status(400).json({ error: 'Cannot demote the last approved administrator.' });
        return;
      }
      console.error('[Admin] PATCH /role error:', err);
      res.status(500).json({ error: 'Failed to update user role.' });
    }
  });

  // POST /api/admin/users/:id/reset-password
  app.post('/api/admin/users/:id/reset-password', requireAdmin, async (req: Request, res: Response) => {
    try {
      const targetId = req.params.id;
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      if (!isUuid(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
        return;
      }

      const passwordHash = hashPassword(password);
      const updated = await withTransaction(async (client) => {
        const resUpdate = await client.query<{ id: string }>(
          'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2 RETURNING id',
          [passwordHash, targetId]
        );
        if (resUpdate.rows.length === 0) return false;
        await client.query('DELETE FROM sessions WHERE user_id = $1', [targetId]);
        return true;
      });

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[Admin] POST /reset-password error:', err);
      res.status(500).json({ error: 'Failed to reset user password.' });
    }
  });

  // DELETE /api/admin/users/:id
  app.delete('/api/admin/users/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const admin = req.authPrincipal as UserPrincipal;
      const targetId = req.params.id;

      if (!isUuid(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      if (targetId === admin.userId) {
        res.status(400).json({ error: 'You cannot delete your own account.' });
        return;
      }

      const deleted = await withTransaction(async (client) => {
        const existingRes = await client.query<{
          id: string;
          is_admin: boolean;
          approval_status: ApprovalStatus;
        }>('SELECT id, is_admin, approval_status FROM users WHERE id = $1 FOR UPDATE', [targetId]);
        const existing = existingRes.rows[0];
        if (!existing) return false;

        if (existing.is_admin && existing.approval_status === 'approved') {
          const adminCountRes = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM users WHERE is_admin = TRUE AND approval_status = 'approved'`
          );
          if ((adminCountRes.rows[0]?.count ?? 0) <= 1) {
            throw new Error('LAST_ADMIN');
          }
        }

        await client.query('DELETE FROM users WHERE id = $1', [targetId]);
        return true;
      });

      if (!deleted) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      res.json({ ok: true });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'LAST_ADMIN') {
        res.status(400).json({ error: 'Cannot delete the last approved administrator.' });
        return;
      }
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23503') {
        res.status(409).json({
          error: 'This user still owns shared families or items. Reject/disable their access instead of deleting.',
        });
        return;
      }
      console.error('[Admin] DELETE /users error:', err);
      res.status(500).json({ error: 'Failed to delete user.' });
    }
  });
}

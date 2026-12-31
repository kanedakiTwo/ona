import type { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { eq } from 'drizzle-orm'
import type { Role } from '@ona/shared'
import { env } from '../config/env.js'
import { db } from '../db/connection.js'
import { users } from '../db/schema.js'
import { runWithCostUser } from '../services/costLedger.js'

export interface AuthRequest extends Request {
  userId?: string
  /** Set by `authMiddleware` from a fresh per-request DB read. */
  user?: { id: string; role: Role; suspendedAt: Date | null }
}

/**
 * Authenticate the JWT, fetch fresh role + suspension state from DB, and
 * reject suspended users with `code: 'SUSPENDED'`.
 *
 * Per spec: privileged routes are low-volume; freshness > caching, so each
 * request pays one indexed lookup. The cache from the prior implementation
 * was removed because role / suspended_at must be live (admin demotions and
 * suspensions take effect on the next request).
 */
export async function authMiddleware(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No token provided' })
    return
  }

  const token = authHeader.slice(7)
  let decoded: { userId: string }
  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as { userId: string }
  } catch (err) {
    // Expired tokens get a distinct code so the web client can wipe local auth
    // and bounce to /login (same recovery path as USER_NOT_FOUND) instead of
    // surfacing a confusing generic error on every request.
    if (err instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        error: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
        code: 'TOKEN_EXPIRED',
      })
      return
    }
    // Bad signature / malformed (e.g. signed with a rotated JWT_SECRET): same
    // recovery path as an expired token.
    res.status(401).json({
      error: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
      code: 'INVALID_TOKEN',
    })
    return
  }

  const [row] = await db
    .select({
      id: users.id,
      role: users.role,
      suspendedAt: users.suspendedAt,
    })
    .from(users)
    .where(eq(users.id, decoded.userId))
    .limit(1)

  if (!row) {
    res.status(401).json({
      error: 'Sesión inválida. Vuelve a iniciar sesión.',
      code: 'USER_NOT_FOUND',
    })
    return
  }

  if (row.suspendedAt) {
    res.status(401).json({
      error:
        'Tu cuenta está suspendida. Contacta con el equipo de Mimoia si crees que es un error.',
      code: 'SUSPENDED',
    })
    return
  }

  req.userId = row.id
  req.user = {
    id: row.id,
    role: row.role as Role,
    suspendedAt: row.suspendedAt,
  }
  // Paid provider calls made while handling this request (however deep) are
  // billed to this user in the cost ledger. Handlers behind a multipart parser
  // (multer) lose the context and must re-enter it — see costLedger.ts.
  runWithCostUser(row.id, next)
}

/**
 * Best-effort auth: if a valid Bearer token is present, populate
 * `req.userId` / `req.user` exactly like `authMiddleware`. If the token is
 * missing, malformed, or the user is suspended / deleted, the request
 * continues anonymously (no 401). Use this on endpoints that have a
 * public anonymous mode but should personalise responses for logged-in
 * users (e.g. GET /recipes returns system recipes for anonymous and
 * system + own for authenticated).
 */
export async function optionalAuthMiddleware(
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    next()
    return
  }
  const token = authHeader.slice(7)
  let decoded: { userId: string }
  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as { userId: string }
  } catch {
    next()
    return
  }
  const [row] = await db
    .select({ id: users.id, role: users.role, suspendedAt: users.suspendedAt })
    .from(users)
    .where(eq(users.id, decoded.userId))
    .limit(1)
  if (row && !row.suspendedAt) {
    req.userId = row.id
    req.user = { id: row.id, role: row.role as Role, suspendedAt: row.suspendedAt }
    runWithCostUser(row.id, next)
    return
  }
  next()
}

/**
 * Admin-only gate. Must run AFTER `authMiddleware` — it relies on
 * `req.user.role` already being set.
 */
/** La mesa de la Yaya (D-1045): the «revisora» or an admin. */
export function requireReviewer(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  if (req.user?.role !== 'admin' && req.user?.role !== 'reviewer') {
    res.status(403).json({
      error: 'Esta página es solo para la revisora de las recetas.',
      code: 'NOT_REVIEWER',
    })
    return
  }
  next()
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  if (req.user?.role !== 'admin') {
    res.status(403).json({
      error: 'Acceso restringido al equipo de Mimoia.',
      code: 'NOT_ADMIN',
    })
    return
  }
  next()
}

import type { Role } from '@ona/shared'
import { env } from '../config/env.js'

/**
 * The role an account gets on every login: `admin` from `ADMIN_EMAILS`
 * (PRO-1271), `reviewer` («revisora» of La mesa de la Yaya, D-1045) from
 * `REVIEWER_EMAILS`, `user` otherwise. Exact match on the stored email: both
 * lists are lowercased and new accounts are stored lowercased, so an account
 * whose email differs from a listed one only in its capitals gets neither.
 * An email in both lists is admin.
 */
export function roleForEmail(
  email: string,
  admins: readonly string[] = env.ADMIN_EMAILS,
  reviewers: readonly string[] = env.REVIEWER_EMAILS,
): Role {
  if (admins.includes(email)) return 'admin'
  return reviewers.includes(email) ? 'reviewer' : 'user'
}

/**
 * «Danos tu opinión» (specs/feedback.md, 2026-12-11): Mimo opens saying
 * FEEDBACK_INVITE; the person's answer, whatever its words, must find Mimo
 * with `leave_feedback` at hand, or the opinion would be lost.
 */
import { describe, expect, it } from 'vitest'
import { selectToolGroups } from '../services/assistant/toolGroups.js'
import { FEEDBACK_INVITE } from '../../../web/src/lib/feedbackInvite.js'

describe('«Danos tu opinión» opens Mimo with the right tool', () => {
  it('an answer with no tell-tale words still gets leave_feedback', () => {
    const sel = selectToolGroups({
      message: 'la lista debería ir ordenada por tiendas',
      history: [{ role: 'assistant', content: FEEDBACK_INVITE }],
      page: 'other',
    })
    expect(sel.tools.has('leave_feedback')).toBe(true)
  })

  it('speaks in first person and says where it goes', () => {
    expect(FEEDBACK_INVITE).toMatch(/^¿Me das tu opinión\?/)
    expect(FEEDBACK_INVITE).toMatch(/Cuéntame/)
    expect(FEEDBACK_INVITE).toMatch(/equipo/)
  })
})

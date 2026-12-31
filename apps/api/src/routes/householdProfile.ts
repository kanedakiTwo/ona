/**
 * «Tu ficha» (PRO-317, D-064, D-110; specs/household-profile.md → «Tu ficha»).
 * Everything on the caller's primary household, filtered with the ficha's
 * visibility (a member's health only to that member; a `child` member: 403).
 *
 *   GET    /household/profile                       → FichaView
 *   GET    /household/profile/facts/:id/why         → FichaWhyView
 *   POST   /household/profile/facts/:id/confirm     «Así es»
 *   POST   /household/profile/facts/:id/correct     { text, validUntil? } → { kind: 'value' | 'note' }
 *   DELETE /household/profile/facts/:id             «Olvidar»
 *   GET    /household/profile/changes?days=60       → FichaChangeView[]
 *   POST   /household/profile/changes/:id/undo      «Deshacer» (what Mimo did)
 *   POST   /household/profile/questions/:id         { answer: 'yes' | 'no' | 'later' }
 *   PUT    /household/profile/learning              { paused } «Aprender de lo que hago»
 *   POST   /household/profile/persons               { alias, ageBand, ageMonths? }
 *   PATCH  /household/profile/persons/:id           { alias, ageBand, ageMonths? }
 *   DELETE /household/profile/persons/:id
 *   GET    /household/profile/export                «Descargar mi ficha»
 *   POST   /household/profile/facts                 { type, value, about, personId?, validUntil? } «Apunta que…» (Mimo, PRO-319)
 *   POST   /household/profile/question/ask          Mimo asks the pending question (one a week; WhatsApp in its 24 h window)
 *
 * Per-route auth, mounted before the catch-all routers. Mimo's tools reach the
 * same actions over loopback (PRO-319, D-051).
 */
import { Router, type Response } from 'express'
import { z } from 'zod'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { CHANNEL_HEADER } from '../services/menuEdits.js'
import { interpretCorrection } from '../services/profile/correction.js'
import {
  FichaError,
  addPerson,
  answerQuestion,
  askPendingQuestion,
  confirmFact,
  correctFact,
  correctFactWithNote,
  exportFicha,
  factForCorrection,
  forgetFact,
  loadFichaChanges,
  loadFichaView,
  loadFichaWhy,
  removePerson,
  setLearningPaused,
  undoChange,
  updatePerson,
  writeProfileFact,
} from '../services/profile/fichaStore.js'
import { groupOfAgeBand, personBefore, readerHouseholdId, syncHouseholdSizeSafely } from '../services/householdPeople.js'

const router = Router()

function fail(res: Response, err: unknown, what: string) {
  if (err instanceof FichaError) {
    res.status(err.status).json({ error: err.message, code: err.code })
    return
  }
  console.error(`[ficha] ${what} failed:`, err)
  res.status(500).json({ error: 'Internal server error' })
}

const correctSchema = z.object({
  text: z.string().trim().min(2).max(600),
  validUntil: z.string().datetime({ offset: true }).nullable().optional(),
})
const answerSchema = z.object({ answer: z.enum(['yes', 'no', 'later']) })
const learningSchema = z.object({ paused: z.boolean() })
const writeFactSchema = z.object({
  type: z.string().trim().min(1).max(60),
  value: z.unknown(),
  about: z.enum(['me', 'household', 'person']).default('me'),
  personId: z.string().uuid().nullable().optional(),
  validUntil: z.string().datetime({ offset: true }).nullable().optional(),
})
const personSchema = z.object({ alias: z.string().trim().min(1).max(40), ageBand: z.string(), ageMonths: z.number().int().nullable().optional() })

router.get('/household/profile', authMiddleware, async (req: AuthRequest, res) => {
  try {
    res.json(await loadFichaView(req.userId!))
  } catch (err) {
    fail(res, err, 'view')
  }
})

router.get('/household/profile/facts/:id/why', authMiddleware, async (req: AuthRequest, res) => {
  try {
    res.json(await loadFichaWhy(req.userId!, String(req.params.id)))
  } catch (err) {
    fail(res, err, 'why')
  }
})

router.post('/household/profile/facts/:id/confirm', authMiddleware, async (req: AuthRequest, res) => {
  try {
    await confirmFact(req.userId!, String(req.params.id))
    res.json({ ok: true })
  } catch (err) {
    fail(res, err, 'confirm')
  }
})

router.post('/household/profile/facts/:id/correct', authMiddleware, validate(correctSchema), async (req: AuthRequest, res) => {
  try {
    const factId = String(req.params.id)
    const current = await factForCorrection(req.userId!, factId)
    const text = String(req.body.text)
    const out = await interpretCorrection({ type: current.type, currentValue: current.value, currentSentence: current.sentence, text, userId: req.userId! })
    const validUntil = req.body.validUntil === undefined ? undefined : req.body.validUntil ? new Date(req.body.validUntil) : null
    if (out.kind === 'value') await correctFact(req.userId!, factId, { value: out.value, validUntil, text })
    else await correctFactWithNote(req.userId!, factId, { note: out.note, text })
    res.json({ kind: out.kind })
  } catch (err) {
    fail(res, err, 'correct')
  }
})

router.delete('/household/profile/facts/:id', authMiddleware, async (req: AuthRequest, res) => {
  try {
    await forgetFact(req.userId!, String(req.params.id))
    res.status(204).end()
  } catch (err) {
    fail(res, err, 'forget')
  }
})

router.get('/household/profile/changes', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 60))
    res.json(await loadFichaChanges(req.userId!, { days }))
  } catch (err) {
    fail(res, err, 'changes')
  }
})

router.post('/household/profile/changes/:id/undo', authMiddleware, async (req: AuthRequest, res) => {
  try {
    await undoChange(req.userId!, String(req.params.id))
    res.json({ ok: true })
  } catch (err) {
    fail(res, err, 'undo')
  }
})

router.post('/household/profile/questions/:id', authMiddleware, validate(answerSchema), async (req: AuthRequest, res) => {
  try {
    await answerQuestion(req.userId!, String(req.params.id), req.body.answer)
    res.json({ ok: true })
  } catch (err) {
    fail(res, err, 'answer')
  }
})

router.put('/household/profile/learning', authMiddleware, validate(learningSchema), async (req: AuthRequest, res) => {
  try {
    res.json({ paused: await setLearningPaused(req.userId!, req.body.paused) })
  } catch (err) {
    fail(res, err, 'learning')
  }
})

router.post('/household/profile/persons', authMiddleware, validate(personSchema), async (req: AuthRequest, res) => {
  try {
    const person = await addPerson(req.userId!, req.body)
    // PRO-1203: the size of the house comes from its people.
    await syncHouseholdSizeSafely(await readerHouseholdId(req.userId!), { added: groupOfAgeBand(person.ageBand) })
    res.status(201).json(person)
  } catch (err) {
    fail(res, err, 'add person')
  }
})

router.patch('/household/profile/persons/:id', authMiddleware, validate(personSchema), async (req: AuthRequest, res) => {
  try {
    const before = await personBefore(req.userId!, String(req.params.id))
    const person = await updatePerson(req.userId!, String(req.params.id), req.body)
    const after = groupOfAgeBand(person.ageBand)
    if (before && before.group !== after) await syncHouseholdSizeSafely(before.householdId, { removed: before.group, added: after })
    res.json(person)
  } catch (err) {
    fail(res, err, 'update person')
  }
})

router.delete('/household/profile/persons/:id', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const before = await personBefore(req.userId!, String(req.params.id))
    await removePerson(req.userId!, String(req.params.id))
    if (before) await syncHouseholdSizeSafely(before.householdId, { removed: before.group })
    res.status(204).end()
  } catch (err) {
    fail(res, err, 'remove person')
  }
})

/** The conversation's channel (Mimo calls over loopback with `x-mimoia-channel`); anything else is the web. */
const channelOf = (req: AuthRequest): 'web' | 'whatsapp' => (req.get(CHANNEL_HEADER) === 'whatsapp' ? 'whatsapp' : 'web')

router.post('/household/profile/facts', authMiddleware, validate(writeFactSchema), async (req: AuthRequest, res) => {
  try {
    const validUntil = req.body.validUntil === undefined ? undefined : req.body.validUntil ? new Date(req.body.validUntil) : null
    const out = await writeProfileFact(req.userId!, { type: req.body.type, value: req.body.value, about: req.body.about, personId: req.body.personId ?? null, validUntil, channel: channelOf(req) })
    res.status(out.action === 'added' ? 201 : 200).json(out)
  } catch (err) {
    fail(res, err, 'write fact')
  }
})

router.post('/household/profile/question/ask', authMiddleware, async (req: AuthRequest, res) => {
  try {
    res.json(await askPendingQuestion(req.userId!, { channel: channelOf(req) }))
  } catch (err) {
    fail(res, err, 'ask question')
  }
})

router.get('/household/profile/export', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const data = await exportFicha(req.userId!)
    res.setHeader('Content-Disposition', `attachment; filename="mi-ficha-mimoia-${data.exportedAt.slice(0, 10)}.json"`)
    res.json(data)
  } catch (err) {
    fail(res, err, 'export')
  }
})

export default router

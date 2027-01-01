/**
 * Contract tests for the WhatsApp inbound orchestrator. Every side effect is a
 * fake, so these pin the whole user-visible flow: linking, gating, budget,
 * voice notes, recipe photos and the chat round-trip.
 */
import { describe, it, expect, vi } from 'vitest'
import { enqueueInbound, processInbound, isEmojiOnly, isCourtesyOnly, awaitsAnswer, COPY, ackTextForTools, photoIntent, withoutMenuReadyLines, WEEK_IMAGE_ALT, type InboundDeps } from '../services/whatsapp/inbound.js'
import { weekMenuCaption, weekMenuDigest } from '../services/menuText.js'
import { buildChatHistory } from '../services/whatsapp/history.js'
import type { InboundMessage } from '../services/whatsapp/webhookParser.js'
import type { LinkWithUser } from '../services/whatsapp/store.js'
import type { HistoryRow } from '../services/whatsapp/history.js'
import type { OutboundMessage } from '../services/whatsapp/render.js'
import { BUDGET_WARNING_LINE, EMPTY_USAGE } from '../services/advisorBudget.js'
import { appSkills } from '../services/assistant/appSkills.js'
import type { AppApi } from '../services/assistant/appApi.js'
import { AI_DISCLOSURE_FIRST_PERSON, BRAND_SUPPORT_EMAIL, NotASchoolMenuError } from '@ona/shared'
import Anthropic from '@anthropic-ai/sdk'
import { API_SALDO_REPLY, setApiSaldoWriterForTests } from '../services/apiSaldo.js'
import { captionWithoutInvite, signupCaption, signupWords } from '../services/whatsapp/signupReply.js'
import { COALESCE_WINDOW_MS } from '../services/whatsapp/coalesce.js'
import { checkinReplyIdOfEmoji } from '../services/whatsapp/checkinButtons.js'
import { madridParts } from '../services/madridTime.js'
import { PAUSE_ASK_KIND, avisoPauseState, avisosPausedBefore, type ActivityRow } from '../services/whatsapp/fatigue.js'
import { listCodeReply, menuCodeReply, recognizeCodeIntent, type RunSkill } from '../services/assistant/codeReply.js'
import { capNoticeWhatsApp } from '../services/capNotice.js'
import type { ToolTrace } from '../services/assistant/types.js'
import { VOICE_NOTE_NOTE } from '../services/assistant/voiceNote.js'

const NOW = new Date('2026-10-06T12:00:00Z')
const PHONE = '34600111222'
const WEB = 'https://ona.test'

function msg(partial: Partial<InboundMessage> = {}): InboundMessage {
  return {
    wamid: 'wamid.in',
    from: PHONE,
    timestamp: Math.floor(NOW.getTime() / 1000) - 5,
    profileName: 'Miguel',
    kind: 'text',
    text: '¿Qué ceno hoy?',
    mediaId: null,
    mimeType: null,
    replyId: null,
    rawType: 'text',
    ...partial,
  }
}

const LINK: LinkWithUser = {
  userId: 'user-1',
  phone: PHONE,
  notify: true,
  lastInboundAt: null,
  email: 'miguel@example.com',
  username: 'miguel',
  suspendedAt: null,
  onboardingDone: true,
}

function setup(overrides: {
  link?: LinkWithUser | null
  consume?: (code: string, currentUserId?: string | null) => { userId: string; onboardingDone?: boolean; sameUser?: boolean } | null
  budgetExceeded?: boolean
  history?: HistoryRow[]
  recentLinkHint?: boolean
  allowed?: boolean
  chatReply?: { message: string; uiHint?: string; data?: unknown; toolsUsed?: string[]; survey?: string; toolTrace?: ToolTrace[] }
  menuDigest?: InboundDeps['menuDigest']
  menuImage?: InboundDeps['menuImage']
  /** Only picture messages fail (e.g. the media upload). */
  imageSendFails?: boolean
  transcribe?: InboundDeps['transcribe']
  importRecipeFromImage?: InboundDeps['importRecipeFromImage']
  setRecipeSource?: InboundDeps['setRecipeSource']
  sendFails?: boolean
  outboundKinds?: Map<string, Date>
  supportEmail?: string
  paused?: boolean
  /** Mimo's spend so far this month (checkBudget) and what the turn adds (recordUsage). */
  spentMicros?: number
  addedMicros?: number
  recordDinnerCheckin?: InboundDeps['recordDinnerCheckin']
  /** Any other dep (19-nov: language, setAvisoKind, saveOptOutReason). */
  extra?: Partial<InboundDeps>
} = {}) {
  const sent: OutboundMessage[] = []
  const outbound: { kind: string; body: string; status: string; meta?: unknown }[] = []
  const historyUserIds: string[] = []
  const inboundUpdates: { status: string; body?: string | null; userId?: string | null; errorMessage?: string | null; meta?: unknown }[] = []
  const chat = vi.fn(async () => ({
    ...(overrides.chatReply ?? { message: 'Hoy toca crema de calabaza.', uiHint: 'menu' }),
    usage: EMPTY_USAGE,
  }))
  const recordUsage = vi.fn(async (_u: string, _usage: unknown, _opts?: { countsTowardBudget?: boolean }) => overrides.addedMicros ?? 0)
  const setNotify = vi.fn(async () => true)
  const checkBudget = vi.fn(async () => ({
    exceeded: overrides.budgetExceeded ?? false,
    budgetMicros: 5_000_000,
    ...(overrides.spentMicros !== undefined ? { spentMicros: overrides.spentMicros } : {}),
  }))

  const deps: InboundDeps = {
    webUrl: WEB,
    now: () => NOW,
    isUserAllowed: () => overrides.allowed ?? true,
    store: {
      getLinkByPhone: async () => (overrides.link === undefined ? LINK : overrides.link),
      consumeLinkCode: async (code, _phone, _name, currentUserId) => overrides.consume?.(code, currentUserId) ?? null,
      touchInbound: async () => {},
      updateInbound: async (_wamid, patch) => {
        inboundUpdates.push(patch)
      },
      insertOutbound: async (row) => {
        outbound.push({ kind: row.kind, body: row.body, status: row.status, ...(row.meta ? { meta: row.meta } : {}) })
      },
      loadHistoryRows: async (_phone, _since, userId) => {
        historyUserIds.push(userId)
        return overrides.history ?? []
      },
      hasRecentOutbound: async () => overrides.recentLinkHint ?? false,
      recentOutboundKinds: async () => overrides.outboundKinds ?? new Map(),
      setNotify,
    },
    supportEmail: overrides.supportEmail,
    client: {
      sendMessage: async (_to, m) => {
        if (overrides.sendFails) throw new Error('Graph 500')
        if (overrides.imageSendFails && m.type === 'image') throw new Error('Graph media 400')
        sent.push(m)
        return `wamid.out.${sent.length}`
      },
      markReadWithTyping: async () => {},
      downloadMedia: async () => ({ buffer: Buffer.from('bytes'), mimeType: 'audio/ogg' }),
    },
    chat,
    checkBudget,
    recordUsage,
    transcribe: overrides.transcribe,
    importRecipeFromImage: overrides.importRecipeFromImage,
    setRecipeSource: overrides.setRecipeSource,
    menuDigest: overrides.menuDigest,
    menuImage: overrides.menuImage,
    recordDinnerCheckin: overrides.recordDinnerCheckin,
    ...(overrides.paused !== undefined ? { isPaused: async () => overrides.paused! } : {}),
    ...overrides.extra,
  }
  return { deps, sent, outbound, inboundUpdates, chat, recordUsage, historyUserIds, setNotify, checkBudget }
}

describe('processInbound — unlinked numbers', () => {
  it('links the phone when the message carries a valid code', async () => {
    const t = setup({ link: null, consume: (code) => (code === '4F7K2A' ? { userId: 'user-1' } : null) })
    await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), t.deps)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.linked('Miguel') })
    // Proactive messages are opt-in: the link is followed by the question.
    expect(t.sent[1]).toMatchObject({ type: 'buttons', text: COPY.optInPrompt })
    expect((t.sent[1] as any).buttons.map((b: any) => b.title)).toEqual(['Sí, avísame', 'No, gracias'])
    expect(t.outbound[1]).toMatchObject({ kind: 'optin_prompt' })
    expect(t.outbound[0]).toMatchObject({ kind: 'system', status: 'sent' })
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'ignored', userId: 'user-1' })
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('still links a message prefilled before the rename (old brand name before the code)', async () => {
    const t = setup({ link: null, consume: (code) => (code === '4F7K2A' ? { userId: 'user-1' } : null) })
    await processInbound(msg({ text: 'Vincular ONA: 4F7K2A' }), t.deps)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.linked('Miguel') })
  })

  it('says the code is invalid when it looks like a code but does not match', async () => {
    const t = setup({ link: null })
    await processInbound(msg({ text: 'Vincular Mimoia: 9ZZZZ9' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.badCode }])
  })

  it('the first message of the WhatsApp sign-up (reenfoque, 2026-12-11): short, AI disclosure, two questions, the dishes only if needed', () => {
    const m = COPY.linkedOnboarding('Ana')
    expect(m.startsWith('¡Hola, Ana! Soy Mimo, de Mimoia. Te hago el menú de la semana y la lista de la compra con lo que ya coméis en casa. No hace falta saber cocinar.')).toBe(true)
    // AI Act art. 50: AI, can be wrong, not a health professional.
    expect(m).toContain('Soy un asistente de inteligencia artificial (IA): puedo equivocarme y no sustituyo a un profesional sanitario.')
    expect(m).toMatch(/Para tu primer menú me faltan tres cosas:/)
    expect(m).toMatch(/\*1\.\* ¿Cuántos sois en casa\? \(adultos y niños de 2 a 10 años\)/)
    expect(m).toMatch(/\*2\.\* ¿Qué cocináis a la semana\? Por ejemplo: «6 cenas y 1 comida»\./)
    expect(m).toMatch(/\*3\.\* Dime tres platos que hagáis a menudo\./)
    expect(m).toMatch(/Si hay algo que no os guste, dímelo y no lo pongo\. Puedes contestar con una nota de voz\.$/)
    expect(m).not.toMatch(/entrar en calor/i)
    expect(m).not.toMatch(/Tres platos que hacéis/)
    // Health data never through WhatsApp (PRO-24): it asks tastes, not allergies.
    expect(m).not.toMatch(/alergi/)
  })

  it('a household that already told its dishes on the web is not asked for them again', () => {
    const m = COPY.linkedOnboarding('Ana', { askDishes: false })
    expect(m).toMatch(/Para tu primer menú me faltan dos cosas:/)
    expect(m).not.toMatch(/platos que hagáis/)
    expect(m).not.toMatch(/\*3\.\*/)
    expect(m).toMatch(/\*2\.\* ¿Qué cocináis a la semana\?/)
  })

  it('the welcome fits a phone screen: about 14 lines of 36 characters (one more with the dishes question)', () => {
    // Characters / 36, bold marks left out. The legal AI sentence is a little
    // longer than the draft's, hence the half line of margin.
    const lines = (t: string) => t.replace(/\*/g, '').length / 36
    expect(lines(COPY.linkedOnboarding('Ana', { askDishes: false }))).toBeLessThanOrEqual(14.5)
    expect(lines(COPY.linkedOnboarding('Ana'))).toBeLessThanOrEqual(15.5)
  })

  it('the opt-in question says what Mimo writes and that it can be changed just by asking (Mimo has the tool)', () => {
    expect(COPY.optInPrompt).toBe('¿Quieres que también te escriba yo? Poco y solo lo útil: si una cena necesita empezar pronto o dejar algo en remojo, te aviso, y por la noche te pregunto qué tal salió. Puedes cambiarlo cuando quieras, pídemelo.')
    for (const text of [COPY.optInPrompt, COPY.optInReoffer]) {
      expect(text).not.toMatch(/sábados|congelados/)
    }
  })

  it('points an unknown number to the connect page (no token in the link)', async () => {
    const first = setup({ link: null })
    await processInbound(msg({ text: 'hola' }), first.deps)
    expect(first.sent).toEqual([{ type: 'text', text: COPY.connect(`${WEB}/whatsapp/conectar`) }])
    expect(first.sent[0].text).not.toMatch(/[?&]t=/)
    expect(first.outbound[0].kind).toBe('link')
    expect(first.chat).not.toHaveBeenCalled()
  })

  it('discloses that Mimo is an AI in the first message of either path (AI Act art. 50)', async () => {
    const unknown = setup({ link: null })
    await processInbound(msg({ text: 'hola' }), unknown.deps)
    expect(unknown.sent[0].text).toContain(AI_DISCLOSURE_FIRST_PERSON)
    expect(unknown.sent[0].text).toMatch(/^Hola, soy Mimo, el asistente de Mimoia: te pienso el menú de la semana y te hago la lista de la compra\./)

    const linking = setup({ link: null, consume: () => ({ userId: 'user-1' }) })
    await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), linking.deps)
    expect(linking.sent[0].text).toContain(AI_DISCLOSURE_FIRST_PERSON)
    expect(linking.sent[0].text).toContain('conectado con Mimoia')
    expect(linking.sent[0].text).toContain('Pregúntame qué toca hoy, pídeme la lista de la compra, dime «hoy no llego, algo rápido» o mándame un audio.')
  })

  it('every text the bot sends on its own says Mimo / Mimoia, never the old name', () => {
    const texts = Object.values(COPY).flatMap((v) =>
      typeof v === 'function' ? [(v as (x?: string) => string)('x'), (v as (x?: string) => string)()] : [v],
    )
    for (const text of texts) expect(text).not.toMatch(/\b(ONA|Ona)\b/)
  })

  it('sends the connect hint at most once an hour', async () => {
    const again = setup({ link: null, recentLinkHint: true })
    await processInbound(msg({ text: 'hola?' }), again.deps)
    expect(again.sent).toEqual([])
  })
})

describe('processInbound — gates', () => {
  it('the Gratis plan (PRO-385) gets only the notice to choose a plan: no Mimo, no budget check', async () => {
    const t = setup({ paused: true })
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.gratis(`${WEB}/profile/suscripcion`) }])
    expect(t.outbound[0]).toMatchObject({ kind: 'gratis' })
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.checkBudget).not.toHaveBeenCalled()
    expect(COPY.gratis('x')).toBe('En el plan Gratis, Mimo descansa. Con Esencial vuelve a haceros la semana él solo.\n\nElige tu plan aquí:\nx')
  })

  it('the Gratis notice goes once a day: a second message the same day gets nothing', async () => {
    const t = setup({ paused: true, recentLinkHint: true })
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([])
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'ignored', errorMessage: 'plan-gratis' })
  })

  it('an account that is not on Gratis talks to Mimo as always', async () => {
    const t = setup({ paused: false })
    await processInbound(msg(), t.deps)
    expect(t.chat).toHaveBeenCalledOnce()
  })

  it('refuses suspended accounts', async () => {
    const t = setup({ link: { ...LINK, suspendedAt: new Date() } })
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.suspended(undefined) }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('refuses accounts outside WHATSAPP_ALLOWED_EMAILS', async () => {
    const t = setup({ allowed: false })
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.notAllowed }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('stops at the monthly budget without calling the model', async () => {
    const t = setup({ budgetExceeded: true })
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: capNoticeWhatsApp(5000, WEB) }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('checks the budget before paying for transcription or photo extraction', async () => {
    const transcribe = vi.fn(async () => 'hola')
    const importRecipeFromImage = vi.fn(async () => ({ recipeId: 'r', name: 'x', warnings: [] }))
    const t = setup({ budgetExceeded: true, transcribe, importRecipeFromImage })
    await processInbound(msg({ kind: 'audio', text: null, mediaId: 'M', mimeType: 'audio/ogg' }), t.deps)
    await processInbound(msg({ kind: 'image', text: null, mediaId: 'M2', mimeType: 'image/jpeg' }), t.deps)
    expect(transcribe).not.toHaveBeenCalled()
    expect(importRecipeFromImage).not.toHaveBeenCalled()
  })

  it("loads history for this phone AND this user (a moved phone doesn't leak the previous owner's chat)", async () => {
    const t = setup()
    await processInbound(msg(), t.deps)
    expect(t.historyUserIds).toEqual(['user-1'])
  })

  it('drops stale messages Meta re-delivers hours later', async () => {
    const t = setup()
    await processInbound(msg({ timestamp: Math.floor(NOW.getTime() / 1000) - 3 * 3600 }), t.deps)
    expect(t.sent).toEqual([])
    expect(t.inboundUpdates).toEqual([{ status: 'ignored', errorMessage: 'stale' }])
  })
})

describe('processInbound — chat round-trip', () => {
  it('passes text + rebuilt history to chat in whatsapp mode and replies with a deep link', async () => {
    const t = setup({
      history: [
        { direction: 'in', body: 'hola', status: 'processed', createdAt: new Date(NOW.getTime() - 60_000) },
        { direction: 'out', kind: 'reply', body: '¡Hola!', status: 'sent', createdAt: new Date(NOW.getTime() - 50_000) },
      ],
    })
    await processInbound(msg(), t.deps)
    expect(t.chat).toHaveBeenCalledWith(
      'user-1',
      '¿Qué ceno hoy?',
      [
        { role: 'user', content: 'hola' },
        { role: 'assistant', content: '¡Hola!' },
      ],
      expect.objectContaining({ mode: 'whatsapp' }),
    )
    expect(t.sent).toEqual([{ type: 'text', text: `Hoy toca crema de calabaza.\n\nVer menú: ${WEB}/menu` }])
    expect(t.recordUsage).toHaveBeenCalledOnce()
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: '¿Qué ceno hoy?' })
    expect(t.outbound).toEqual([{ kind: 'reply', body: `Hoy toca crema de calabaza.\n\nVer menú: ${WEB}/menu`, status: 'sent' }])
  })

  it('treats a tapped button as the user typing its title', async () => {
    const t = setup()
    await processInbound(msg({ kind: 'interactive', text: 'Sí', replyId: 'opt:0' }), t.deps)
    expect(t.chat).toHaveBeenCalledWith('user-1', 'Sí', [], expect.objectContaining({ mode: 'whatsapp' }))
  })

  it('renders [[opciones]] as reply buttons', async () => {
    const t = setup({ chatReply: { message: '¿Genero el menú?\n[[opciones: Sí | No]]' } })
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([
      { type: 'buttons', text: '¿Genero el menú?', buttons: [{ id: 'opt:0', title: 'Sí' }, { id: 'opt:1', title: 'No' }] },
    ])
  })

  it('PRO-141: a reply that repeats the buttons Mimo just sent goes out without them', async () => {
    const asked = new Date(NOW.getTime() - 60_000)
    const t = setup({
      history: [
        { direction: 'out', kind: 'reply', body: '¿Cuánto cocináis en casa?\n⟦botones: Casi a diario | 3-4 días | Poco⟧', status: 'sent', createdAt: asked },
        { direction: 'in', body: 'Casi a diario', status: 'processed', createdAt: new Date(asked.getTime() + 20_000) },
      ],
      chatReply: { message: 'Dime tres platos que os gusten mucho.\n[[opciones: Casi a diario | 3-4 días | Poco]]' },
    })
    await processInbound(msg({ text: 'Casi a diario' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: 'Dime tres platos que os gusten mucho.' }])
  })

  it('PRO-141: new buttons still go out, and the stored body records them for next time', async () => {
    const t = setup({
      history: [{ direction: 'out', kind: 'reply', body: 'Hola\n⟦botones: Sí | No⟧', status: 'sent', createdAt: new Date(NOW.getTime() - 60_000) }],
      chatReply: { message: '¿Cuánto cocináis?\n[[opciones: Casi a diario | 3-4 días | Poco]]' },
    })
    await processInbound(msg(), t.deps)
    expect(t.sent[0]).toMatchObject({ type: 'buttons', text: '¿Cuánto cocináis?' })
    expect(t.outbound.at(-1)?.body).toBe('¿Cuánto cocináis?\n⟦botones: Casi a diario | 3-4 días | Poco⟧')
  })

  it('apologises and marks the message failed when chat throws', async () => {
    const t = setup()
    t.chat.mockRejectedValueOnce(new Error('Anthropic down'))
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.error }])
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'failed', errorMessage: 'Anthropic down' })
  })

  it('PRO-1101: Anthropic sin saldo → el texto propio de Mimo, y queda apuntado', async () => {
    const record = vi.fn(async () => true)
    setApiSaldoWriterForTests({ record, close: async () => true })
    const t = setup()
    t.chat.mockRejectedValueOnce(
      new Anthropic.BadRequestError(
        400,
        { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' } },
        undefined,
        new Headers(),
      ),
    )
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: API_SALDO_REPLY }])
    expect(API_SALDO_REPLY).toBe('Ahora mismo no puedo contestarte; lo estamos arreglando. Vuelve a escribirme en un rato.')
    expect(record).toHaveBeenCalledTimes(1)
    setApiSaldoWriterForTests(null)
  })

  it('logs a failed send instead of throwing', async () => {
    const t = setup({ sendFails: true })
    await expect(processInbound(msg(), t.deps)).resolves.toBeUndefined()
    expect(t.outbound[0]).toMatchObject({ kind: 'reply', status: 'failed' })
  })

  it('never answers an emoji reaction (Miguel, 2026-11-18): no reply, no chat, kept as ignored', async () => {
    const t = setup()
    await processInbound(msg({ kind: 'unsupported', text: '❤️', rawType: 'reaction' }), t.deps)
    expect(t.sent).toEqual([])
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.inboundUpdates).toEqual([{ status: 'ignored', userId: 'user-1', errorMessage: 'emoji' }])
  })

  it('never answers a message that is only emoji, but does answer text with an emoji', async () => {
    for (const text of ['👍', '👍🏻', '❤️❤️', ' 😂😂 ', '🙏🏻!']) {
      const t = setup()
      await processInbound(msg({ text }), t.deps)
      expect(t.sent, text).toEqual([])
      expect(t.chat, text).not.toHaveBeenCalled()
    }
    const t = setup()
    await processInbound(msg({ text: 'Ok, añade leche 👍' }), t.deps)
    expect(t.chat).toHaveBeenCalled()
  })

  it('isEmojiOnly: emoji with no letter or digit', () => {
    expect(['👍', '👌🏽', '❤️', '🎉🎉', '👨‍👩‍👧'].every(isEmojiOnly)).toBe(true)
    expect(['', ' ', '?', 'ok', 'Ok 👍', '2 🍕', '1', '#', 'sí 🙂'].some(isEmojiOnly)).toBe(false)
  })

  it('answers unsupported message types politely', async () => {
    const t = setup()
    await processInbound(msg({ kind: 'unsupported', text: null, rawType: 'sticker' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.unsupported }])
  })
})

describe('processInbound — voice notes', () => {
  const audio = () => msg({ kind: 'audio', text: null, mediaId: 'MEDIA1', mimeType: 'audio/ogg; codecs=opus' })

  it('transcribes and chats with the transcript', async () => {
    const transcribe = vi.fn(async () => 'ponme lentejas el jueves')
    const t = setup({ transcribe })
    await processInbound(audio(), t.deps)
    expect(transcribe).toHaveBeenCalledWith(Buffer.from('bytes'), 'audio/ogg; codecs=opus')
    // PRO-1336: the model gets the words with the voice-note note above them.
    expect(t.chat).toHaveBeenCalledWith('user-1', `${VOICE_NOTE_NOTE}\n\nponme lentejas el jueves`, [], expect.objectContaining({ mode: 'whatsapp' }))
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: 'ponme lentejas el jueves' })
  })

  it('asks to repeat when transcription fails or is empty', async () => {
    const t = setup({ transcribe: async () => '   ' })
    await processInbound(audio(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.audioFailed }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  // PRO-1336: three transcribed audios — clear, doubtful and empty.
  it('claro: actúa y la respuesta empieza por lo entendido (si Mimo no lo dijo, lo pone el código)', async () => {
    const t = setup({
      transcribe: async () => 'Quita el pescado del jueves y pon tortilla',
      chatReply: {
        message: 'Hecho:\n- Jueves 15, cena: Tortilla de patatas',
        toolsUsed: ['swap_meal'],
        toolTrace: [{ name: 'swap_meal', input: '{}', summary: 'Jueves 15, cena: Tortilla de patatas (antes: Merluza al horno)' }],
      },
    })
    await processInbound(audio(), t.deps)
    expect(t.chat).toHaveBeenCalledOnce()
    expect(t.sent).toHaveLength(1)
    expect(t.sent[0].text).toBe('Entendido: «Quita el pescado del jueves y pon tortilla».\nHecho:\n- Jueves 15, cena: Tortilla de patatas')
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: 'Quita el pescado del jueves y pon tortilla' })
  })

  it('claro: si Mimo ya dice lo entendido, no se repite; si solo lee, no hay línea', async () => {
    const said = setup({
      transcribe: async () => 'quita el pescado del jueves',
      chatReply: {
        message: 'Entendido: quitar el pescado del jueves.\nHecho:\n- Jueves 15, cena: quitada',
        toolsUsed: ['clear_meal'],
        toolTrace: [{ name: 'clear_meal', input: '{}', summary: 'Jueves 15, cena: quitada' }],
      },
    })
    await processInbound(audio(), said.deps)
    expect(said.sent[0].text).toBe('Entendido: quitar el pescado del jueves.\nHecho:\n- Jueves 15, cena: quitada')

    const read = setup({ transcribe: async () => 'qué cenamos el jueves', chatReply: { message: 'El jueves cenáis merluza al horno.' } })
    await processInbound(audio(), read.deps)
    expect(read.sent[0].text).toBe('El jueves cenáis merluza al horno.')
  })

  it('dudoso: no llama al modelo ni cambia nada; dice lo que oyó y pregunta', async () => {
    const t = setup({ transcribe: async () => 'Eh… pescado.' })
    await processInbound(audio(), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent).toEqual([{ type: 'text', text: 'He oído «Eh… pescado», pero no sé bien qué quieres que haga. ¿Me lo repites o me lo escribes?' }])
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: 'Eh… pescado.', meta: { tools: [], voiceNote: 'doubtful' } })
  })

  it('una palabra que contesta a la pregunta de Mimo sí va al modelo', async () => {
    const asked: HistoryRow = {
      direction: 'out',
      kind: 'reply',
      status: 'sent',
      body: '¿Qué quieres quitar del jueves?',
      createdAt: new Date(NOW.getTime() - 60_000),
    } as HistoryRow
    const t = setup({ transcribe: async () => 'Pescado.', history: [asked] })
    await processInbound(audio(), t.deps)
    expect(t.chat).toHaveBeenCalledOnce()
  })

  it('vacío: pide repetirlo (también un fantasma del reconocimiento de voz)', async () => {
    const t = setup({ transcribe: async () => 'Subtítulos realizados por la comunidad de Amara.org' })
    await processInbound(audio(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.audioFailed }])
    expect(COPY.audioFailed).toMatch(/¿Me lo repites/)
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('asks to type when speech-to-text is not configured', async () => {
    const t = setup()
    await processInbound(audio(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.audioUnavailable }])
  })
})

describe('processInbound — recipe photos', () => {
  const photo = () => msg({ kind: 'image', text: 'la de mi abuela', mediaId: 'MEDIA2', mimeType: 'image/jpeg' })

  it('imports the recipe and links to it', async () => {
    const importRecipeFromImage = vi.fn(async () => ({ recipeId: 'r9', name: 'Tortilla de patatas', warnings: [] }))
    const t = setup({ importRecipeFromImage })
    await processInbound(photo(), t.deps)
    expect(importRecipeFromImage).toHaveBeenCalledWith(Buffer.from('bytes'), 'image/jpeg', 'user-1')
    expect(t.sent).toHaveLength(2) // "Recibida la foto…" + the result
    expect(t.sent[1].text).toContain('*Tortilla de patatas*')
    expect(t.sent[1].text).toContain(`Ver receta: ${WEB}/recipes/r9`)
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: '[Foto de una receta: la de mi abuela]' })
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('mentions unmatched ingredients so the user reviews them', async () => {
    const t = setup({ importRecipeFromImage: async () => ({ recipeId: 'r9', name: 'X', warnings: ['1 ingrediente(s) no encontrado(s)'] }) })
    await processInbound(photo(), t.deps)
    expect(t.sent.at(-1)!.text).toContain('Revisa los ingredientes')
  })

  it('a photo that is not a recipe goes to Mimo, who sees it and answers', async () => {
    const t = setup({
      importRecipeFromImage: async () => {
        throw new Error('No se pudo identificar una receta en la imagen')
      },
    })
    t.chat.mockImplementationOnce(async () => ({ message: 'Es una plancha de hierro: precaliéntala bien.', usage: EMPTY_USAGE }))
    await processInbound(photo(), t.deps)
    expect(t.chat).toHaveBeenCalledOnce()
    const opts = t.chat.mock.calls[0][3] as any
    expect(opts.images).toEqual([{ mediaType: 'image/jpeg', data: Buffer.from('bytes').toString('base64') }])
    expect(t.sent.map((m) => m.text)).toEqual([COPY.ackPhoto, 'Es una plancha de hierro: precaliéntala bien.'])
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: '[Foto] la de mi abuela', meta: expect.objectContaining({ photo: true }) })
  })

  it('a photo with a question goes straight to Mimo (2026-10-11: «¿cómo cambia la receta?» got «no hay receta»)', async () => {
    const importRecipeFromImage = vi.fn()
    const t = setup({ importRecipeFromImage })
    t.chat.mockImplementationOnce(async () => ({ message: 'En plancha, piel abajo y fuego medio.', usage: EMPTY_USAGE }))
    await processInbound(msg({ kind: 'image', text: 'Lo hago hoy en esta plancha. Como cambia la receta?', mediaId: 'M3', mimeType: 'image/jpeg' }), t.deps)
    expect(importRecipeFromImage).not.toHaveBeenCalled()
    expect(t.chat.mock.calls[0][1]).toBe('Lo hago hoy en esta plancha. Como cambia la receta?')
    expect((t.chat.mock.calls[0][3] as any).images).toHaveLength(1)
    expect(t.sent.map((m) => m.text)).toEqual(['En plancha, piel abajo y fuego medio.'])
  })

  it('without photo import wired, Mimo still looks at the photo', async () => {
    const t = setup()
    t.chat.mockImplementationOnce(async () => ({ message: 'Qué buena pinta.', usage: EMPTY_USAGE }))
    await processInbound(photo(), t.deps)
    expect((t.chat.mock.calls[0][3] as any).images).toHaveLength(1)
    expect(t.sent.map((m) => m.text)).toEqual(['Qué buena pinta.'])
  })

  it('photoIntent: questions go to Mimo, everything else is a recipe to import', () => {
    expect(photoIntent('')).toBe('import')
    expect(photoIntent('la de mi abuela')).toBe('import')
    expect(photoIntent('guárdala')).toBe('import')
    expect(photoIntent('¿Puedo usar esta sartén?')).toBe('ask')
    expect(photoIntent('Como cambia la receta?')).toBe('ask')
    expect(photoIntent('cómo lo hago en la barbacoa')).toBe('ask')
  })
})

describe('processInbound — the link to the original of a screenshot (PRO-66)', () => {
  const photo = () => msg({ kind: 'image', text: '', mediaId: 'MEDIA5', mimeType: 'image/png' })
  const IG = 'https://www.instagram.com/reel/abc123/'
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)
  /** The inbound row of «guárdame <IG>» that got «mándame una captura». */
  const unreadLinkRow = (at: Date): HistoryRow => ({
    direction: 'in',
    kind: 'text',
    body: `guárdame ${IG}`,
    status: 'processed',
    createdAt: at,
    meta: {
      toolTrace: [{
        name: 'import_recipe_from_url',
        input: JSON.stringify({ url: IG }),
        summary: 'No se ha guardado nada. Responde al usuario exactamente: «No he podido leer la receta de este vídeo; mándame una captura».',
      }],
    },
  })
  /** The inbound row of a screenshot after which Mimo asked for the link. */
  const askedRow = (at: Date): HistoryRow => ({
    direction: 'in',
    kind: 'image',
    body: '[Foto de una receta]',
    status: 'processed',
    createdAt: at,
    meta: { photo: true, photoRecipeId: 'r7', photoRecipeName: 'Pasta cremosa', sourceAsked: true },
  })

  it('an unread link + a screenshot within 30 min: the recipe keeps that link, no question', async () => {
    const importRecipeFromImage = vi.fn(async () => ({ recipeId: 'r7', name: 'Pasta cremosa', warnings: [], looksLikeScreenshot: true }))
    const t = setup({ importRecipeFromImage, history: [unreadLinkRow(minutesAgo(10))] })
    await processInbound(photo(), t.deps)
    expect(importRecipeFromImage).toHaveBeenCalledWith(Buffer.from('bytes'), 'image/png', 'user-1', { sourceUrl: IG })
    const reply = t.sent.at(-1)!.text
    expect(reply).toContain('*Pasta cremosa*')
    expect(reply).toContain('fuente')
    expect(reply).not.toContain('¿Tienes el enlace del original?')
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', meta: expect.objectContaining({ photoRecipeId: 'r7', photoSourceUrl: IG }) })
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('an unread link older than 30 min is not used', async () => {
    const importRecipeFromImage = vi.fn(async () => ({ recipeId: 'r7', name: 'Pasta cremosa', warnings: [], looksLikeScreenshot: true }))
    const t = setup({ importRecipeFromImage, setRecipeSource: async () => true, history: [unreadLinkRow(minutesAgo(45))] })
    await processInbound(photo(), t.deps)
    expect(importRecipeFromImage).toHaveBeenCalledWith(Buffer.from('bytes'), 'image/png', 'user-1')
    expect(t.sent.at(-1)!.text).toContain('¿Tienes el enlace del original?')
  })

  it('a screenshot with no recent link: Mimo asks for the original', async () => {
    const t = setup({
      importRecipeFromImage: async () => ({ recipeId: 'r7', name: 'Pasta cremosa', warnings: [], looksLikeScreenshot: true }),
      setRecipeSource: async () => true,
    })
    await processInbound(photo(), t.deps)
    expect(t.sent.at(-1)!.text).toContain('¿Tienes el enlace del original? Así lo guardo como fuente.')
    expect(t.inboundUpdates.at(-1)).toMatchObject({
      status: 'processed',
      meta: expect.objectContaining({ photoRecipeId: 'r7', photoRecipeName: 'Pasta cremosa', sourceAsked: true }),
    })
  })

  it('a cookbook page or a handwritten note: no question', async () => {
    const t = setup({
      importRecipeFromImage: async () => ({ recipeId: 'r8', name: 'Lentejas', warnings: [], looksLikeScreenshot: false }),
      setRecipeSource: async () => true,
    })
    await processInbound(photo(), t.deps)
    expect(t.sent.at(-1)!.text).not.toContain('enlace del original')
    expect(t.sent.at(-1)!.text).toContain('¿Quieres que la ponga en el menú')
  })

  it('the link that answers the question becomes the source of that recipe, not a new recipe', async () => {
    const setRecipeSource = vi.fn(async () => true)
    const t = setup({ setRecipeSource, history: [askedRow(minutesAgo(5))] })
    await processInbound(msg({ text: `toma ${IG}` }), t.deps)
    expect(setRecipeSource).toHaveBeenCalledWith('user-1', 'r7', IG)
    expect(t.chat).not.toHaveBeenCalled() // no import_recipe_from_url, no second recipe
    const reply = t.sent.at(-1)!.text
    expect(reply).toContain('*Pasta cremosa*')
    expect(reply).toContain(`${WEB}/recipes/r7`)
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', meta: expect.objectContaining({ sourceAttachedTo: 'r7' }) })
  })

  it('a link after the 30 minutes goes to Mimo as usual', async () => {
    const setRecipeSource = vi.fn(async () => true)
    const t = setup({ setRecipeSource, history: [askedRow(minutesAgo(31))] })
    await processInbound(msg({ text: IG }), t.deps)
    expect(setRecipeSource).not.toHaveBeenCalled()
    expect(t.chat).toHaveBeenCalledOnce()
  })

  it('a question already answered is not answered twice', async () => {
    const setRecipeSource = vi.fn(async () => true)
    const answered: HistoryRow = { direction: 'in', kind: 'text', body: IG, status: 'processed', createdAt: minutesAgo(3), meta: { sourceAttachedTo: 'r7' } }
    const t = setup({ setRecipeSource, history: [askedRow(minutesAgo(5)), answered] })
    await processInbound(msg({ text: 'https://otra.receta.es/croquetas' }), t.deps)
    expect(setRecipeSource).not.toHaveBeenCalled()
    expect(t.chat).toHaveBeenCalledOnce()
  })
})

describe('processInbound — "me pongo con ello" acks', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  it('sends the generic ack when the turn stays silent past the delay, before the reply', async () => {
    const t = setup()
    t.chat.mockImplementationOnce(async () => {
      await wait(40)
      return { message: 'Hoy toca lentejas.', usage: EMPTY_USAGE }
    })
    await processInbound(msg(), { ...t.deps, ackAfterMs: 5 })
    expect(t.sent.map((m) => m.text)).toEqual([COPY.working, 'Hoy toca lentejas.'])
    expect(t.outbound.map((o) => o.kind)).toEqual(['ack', 'reply'])
  })

  it('stays quiet when the answer is fast, and never acks after the reply', async () => {
    const t = setup()
    await processInbound(msg(), { ...t.deps, ackAfterMs: 20 })
    await wait(40)
    expect(t.outbound.map((o) => o.kind)).toEqual(['reply'])
  })

  it('acks immediately with a specific text when a slow skill starts, and only once', async () => {
    const t = setup()
    t.chat.mockImplementationOnce(async (_u, _m, _h, opts: any) => {
      opts.onToolStart(['generate_weekly_menu'])
      await wait(40) // the generic timer (5 ms) must not add a second ack
      opts.onToolStart(['get_shopping_list'])
      return { message: 'Menú listo.', uiHint: 'menu', usage: EMPTY_USAGE }
    })
    await processInbound(msg({ text: 'Genera el menú de la semana' }), { ...t.deps, ackAfterMs: 5 })
    expect(t.sent[0].text).toBe(ackTextForTools(['generate_weekly_menu']))
    expect(t.outbound.map((o) => o.kind)).toEqual(['ack', 'reply'])
  })

  it('acks a recipe photo right away', async () => {
    const t = setup({ importRecipeFromImage: async () => ({ recipeId: 'r9', name: 'Tortilla', warnings: [] }) })
    await processInbound(msg({ kind: 'image', text: null, mediaId: 'M', mimeType: 'image/jpeg' }), { ...t.deps, ackAfterMs: 60_000 })
    expect(t.sent[0].text).toBe(COPY.ackPhoto)
    expect(t.outbound.map((o) => o.kind)).toEqual(['ack', 'reply'])
  })

  it('maps only slow skills to an ack', () => {
    expect(ackTextForTools(['get_todays_menu'])).toBeNull()
    expect(ackTextForTools(['get_todays_menu', 'import_recipe_from_url'])).toMatch(/receta/)
  })
})

describe('processInbound — control words (BAJA / ALTA / HUMANO)', () => {
  it('BAJA turns proactive messages off before any other gate (even over budget)', async () => {
    const t = setup({ budgetExceeded: true })
    await processInbound(msg({ text: 'BAJA' }), t.deps)
    expect(t.setNotify).toHaveBeenCalledWith('user-1', false)
    expect(t.checkBudget).not.toHaveBeenCalled()
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent).toEqual([{ type: 'text', text: COPY.stopped }])
    expect(t.outbound[0]).toMatchObject({ kind: 'optout' })
  })

  it('honours a late STOP that would otherwise be dropped as stale', async () => {
    const t = setup()
    await processInbound(msg({ text: 'stop', timestamp: Math.floor(NOW.getTime() / 1000) - 5 * 60 * 60 }), t.deps)
    expect(t.setNotify).toHaveBeenCalledWith('user-1', false)
  })

  it('also works for a suspended or not-allowed account', async () => {
    const t = setup({ allowed: false, link: { ...LINK, suspendedAt: new Date() } })
    await processInbound(msg({ text: 'Darme de baja' }), t.deps)
    expect(t.setNotify).toHaveBeenCalledWith('user-1', false)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.stopped })
  })

  it('ALTA (or the "Sí, avísame" button) turns them on: «te escribiré lo justo» the first time (PRO-248)', async () => {
    const t = setup()
    await processInbound(msg({ kind: 'interactive', text: 'Sí, avísame', rawType: 'interactive' }), t.deps)
    expect(t.setNotify).toHaveBeenCalledWith('user-1', true)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.startedFirst })
    expect(COPY.startedFirst).toBe('Hecho: te escribiré lo justo. Escribe BAJA si quieres que pare.')
    expect(COPY.startedFirst).not.toMatch(/vuelvo/)
  })

  it('ALTA after a BAJA (or a previous yes) turns them back on: «vuelvo a escribirte»', async () => {
    const t = setup({ outboundKinds: new Map([['optout', new Date(NOW.getTime() - 86_400_000)]]) })
    await processInbound(msg({ text: 'ALTA' }), t.deps)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.started })
  })

  it('PRO-248: BAJA records the «no» so the avisos are never offered again', async () => {
    const t = setup()
    const markDeclined = vi.fn(async () => undefined)
    t.deps.optIn = { markDeclined, claimReoffer: vi.fn(async () => false) }
    await processInbound(msg({ text: 'BAJA' }), t.deps)
    expect(markDeclined).toHaveBeenCalledWith('user-1')
  })

  it('HUMANO gives the support contact without calling the model', async () => {
    const t = setup({ supportEmail: 'hola@ona.test' })
    await processInbound(msg({ text: 'Quiero hablar con una persona' }), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent[0].text).toContain('hola@ona.test')
  })

  it('PRO-179: without SUPPORT_EMAIL, HUMANO and the suspended notice give hola@mimoia.com', async () => {
    const t = setup()
    await processInbound(msg({ text: 'Quiero hablar con una persona' }), t.deps)
    expect(t.sent[0].text).toContain(BRAND_SUPPORT_EMAIL)
    expect(t.sent[0].text).not.toContain('te invitó')
    expect(COPY.suspended(undefined)).toContain(BRAND_SUPPORT_EMAIL)
    expect(COPY.suspended('')).toContain(BRAND_SUPPORT_EMAIL)
    expect(COPY.suspended(undefined)).not.toContain('te invitó')
  })

  it('"para la cena pon lentejas" is a request, not an opt-out', async () => {
    const t = setup()
    await processInbound(msg({ text: 'para la cena pon lentejas' }), t.deps)
    expect(t.setNotify).not.toHaveBeenCalled()
    expect(t.chat).toHaveBeenCalled()
  })

  it('an unlinked number that wrote BAJA never gets the connect hint again', async () => {
    const first = setup({ link: null })
    await processInbound(msg({ text: 'BAJA' }), first.deps)
    expect(first.sent).toEqual([{ type: 'text', text: COPY.stoppedUnlinked }])
    const later = setup({ link: null, outboundKinds: new Map([['optout', new Date(NOW.getTime() - 60_000)]]) })
    await processInbound(msg({ text: 'hola' }), later.deps)
    expect(later.sent).toEqual([])
  })

  it('"No, gracias" right after the opt-in question is answered without the model', async () => {
    const t = setup({ outboundKinds: new Map([['system', new Date(NOW.getTime() - 120_000)], ['optin_prompt', new Date(NOW.getTime() - 60_000)]]) })
    await processInbound(msg({ kind: 'interactive', text: 'No, gracias', rawType: 'interactive' }), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.optInDeclined })
  })

  it('"No, gracias" to anything else goes to the model', async () => {
    const t = setup({ outboundKinds: new Map([['optin_prompt', new Date(NOW.getTime() - 120_000)], ['weekly_nudge', new Date(NOW.getTime() - 60_000)]]) })
    await processInbound(msg({ text: 'No, gracias' }), t.deps)
    expect(t.chat).toHaveBeenCalled()
  })
})


describe('processInbound — the reply carries the menu / list, not just a link (2026-10-08)', () => {
  // The real digest (Thursday 15 Oct, week 12–18), as wiring.ts builds it.
  const MENU_TEXT = weekMenuDigest(
    { weekStart: '2026-10-12', days: [{}, {}, {}, { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r1', recipeName: 'Lentejas' }] }, dinner: { dishes: [{ kind: 'recipe', recipeId: 'r2', recipeName: 'Crema' }] } }] },
    { today: '2026-10-15', webUrl: WEB },
  )
  const textOf = (sent: OutboundMessage[]) => sent.map((m) => m.text).join('\n')

  it('after generating the week, the reply is the digest alone: no "Hecho / menú listo" on top, no second menu link', async () => {
    const menuDigest = vi.fn(async () => MENU_TEXT)
    const t = setup({
      chatReply: { message: 'Hecho:\n- Menú de la semana listo', uiHint: 'menu', data: { id: 'm-9', days: [] }, toolsUsed: ['generate_weekly_menu'] },
      menuDigest,
    })
    await processInbound(msg({ text: 'genera el menú de la semana' }), t.deps)
    expect(menuDigest).toHaveBeenCalledWith('user-1', 'm-9', 'generated', 'es')
    expect(t.sent).toEqual([{ type: 'text', text: MENU_TEXT }])
    const text = textOf(t.sent)
    expect(text.startsWith('Listo: tu menú hasta el domingo 🍽️')).toBe(true)
    expect(text).not.toMatch(/Hecho|men[uú] de la semana listo/i)
    expect(text).not.toContain('Ver menú')
    expect(text.match(/\/menu/g)).toHaveLength(1)
    expect(text).not.toContain('/recipes/')
    // stored in history too, so the next turn can iterate on it
    expect(t.outbound.at(-1)!.body).toContain('*Jueves 15 · hoy*\n☀️ Lentejas\n🌙 Crema')
  })

  it('what the model says besides "menú listo" (another change, a warning) stays above the digest', async () => {
    const t = setup({
      chatReply: {
        message: 'Hecho:\n- Menú de la semana listo\n- Sábado 17, cena: comemos fuera\n\nNo había dorada; he puesto lubina.',
        uiHint: 'menu',
        data: { id: 'm-9', days: [] },
        toolsUsed: ['generate_weekly_menu', 'set_meal_note'],
      },
      menuDigest: async () => MENU_TEXT,
    })
    await processInbound(msg({ text: 'genera el menú, el sábado cenamos fuera' }), t.deps)
    const text = textOf(t.sent)
    expect(text).toBe(`Hecho:\n- Sábado 17, cena: comemos fuera\n\nNo había dorada; he puesto lubina.\n\n${MENU_TEXT}`)
  })

  it('withoutMenuReadyLines drops only the "menú listo" line and a bare ack', () => {
    expect(withoutMenuReadyLines('Hecho:\n- Tu primer menú de la semana listo')).toBe('')
    expect(withoutMenuReadyLines('Hecho: menú de la semana listo.')).toBe('')
    expect(withoutMenuReadyLines('Tu menú de la semana está listo.')).toBe('')
    expect(withoutMenuReadyLines('Hecho:\n- Menu de la semana listo\n- Jueves 15, comida: Entrecot')).toBe('Hecho:\n- Jueves 15, comida: Entrecot')
    expect(withoutMenuReadyLines('Ojo: no queda pescado en el catálogo para el viernes.')).toBe('Ojo: no queda pescado en el catálogo para el viernes.')
  })

  it('asking for the shopping list returns the list itself', async () => {
    const items = [
      { id: 'a', ingredientId: null, name: 'Cebolla', quantity: 300, unit: 'g', aisle: 'produce', checked: false, inStock: false },
      { id: 'b', ingredientId: null, name: 'Leche', quantity: 1, unit: 'u', aisle: 'lacteos', checked: true, inStock: false },
    ]
    const t = setup({ chatReply: { message: 'Esta es tu lista:', uiHint: 'shopping_list', data: items, toolsUsed: ['get_shopping_list'] } })
    await processInbound(msg({ text: 'dame la lista de la compra' }), t.deps)
    const text = textOf(t.sent)
    expect(text).toContain('*Frutas y verduras:* Cebolla (300 g)')
    expect(text).not.toContain('Leche')
    expect(text).toContain(`${WEB}/shopping`)
  })

  it('other turns are untouched and never read the menu', async () => {
    const menuDigest = vi.fn(async () => MENU_TEXT)
    const t = setup({ chatReply: { message: 'Hoy toca crema de calabaza.', uiHint: 'menu', toolsUsed: ['get_todays_menu'] }, menuDigest })
    await processInbound(msg(), t.deps)
    expect(menuDigest).not.toHaveBeenCalled()
    expect(textOf(t.sent)).not.toContain('*Jueves 15')
  })

  it('a failing menu read still sends the reply (the model text and the app link, untouched)', async () => {
    const t = setup({
      chatReply: { message: 'Hecho:\n- Menú de la semana listo', uiHint: 'menu', data: { menuId: 'm-9' }, toolsUsed: ['generate_weekly_menu'] },
      menuDigest: async () => { throw new Error('db down') },
    })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(textOf(t.sent)).toContain('Menú de la semana listo')
    expect(textOf(t.sent)).toContain(`Ver menú: ${WEB}/menu`)
  })
})

describe('processInbound — the generated week goes out as ONE picture with a short caption (2026-10-15)', () => {
  const WEEK = {
    weekStart: '2026-10-12',
    days: [{}, {}, {}, { lunch: { dishes: [{ kind: 'recipe' as const, recipeId: 'r1', recipeName: 'Lentejas' }] }, dinner: { dishes: [{ kind: 'recipe' as const, recipeId: 'r2', recipeName: 'Crema' }] } }],
  }
  const OPTS = { today: '2026-10-15', webUrl: WEB }
  const MENU_TEXT = weekMenuDigest(WEEK, OPTS)
  const CAPTION = weekMenuCaption(WEEK, OPTS)
  const JPEG = Buffer.from('fake-jpeg')
  const generated = (message = 'Hecho:\n- Menú de la semana listo', extra: Record<string, unknown> = {}) => ({
    message,
    uiHint: 'menu',
    data: { id: 'm-9', days: [] },
    toolsUsed: ['generate_weekly_menu'],
    ...extra,
  })

  it('sends one image message whose caption is the opener, the menu link and the invite', async () => {
    const menuImage = vi.fn(async () => ({ jpeg: JPEG, caption: CAPTION }))
    const t = setup({ chatReply: generated(), menuDigest: async () => MENU_TEXT, menuImage })
    await processInbound(msg({ text: 'genera el menú de la semana' }), t.deps)
    expect(menuImage).toHaveBeenCalledWith('user-1', 'm-9', 'generated', 'es')
    expect(t.sent).toHaveLength(1)
    const m = t.sent[0]
    expect(m).toMatchObject({ type: 'image', mimeType: 'image/jpeg', image: JPEG })
    expect(m.text).toBe(
      'Listo: tu menú hasta el domingo 🍽️\n📖 Recetas y lista de la compra: ona.test/menu\n¿Cambio algo? Dímelo, p. ej. «hoy, pescado».',
    )
    // No day blocks in the caption: the picture has them.
    expect(m.text).not.toContain('*Jueves')
    expect(m.text).not.toMatch(/Hecho|Ver menú/)
  })

  it('history keeps the caption plus a mark saying a picture of the week was sent', async () => {
    const t = setup({ chatReply: generated(), menuDigest: async () => MENU_TEXT, menuImage: async () => ({ jpeg: JPEG, caption: CAPTION }) })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(t.outbound).toHaveLength(1)
    expect(t.outbound[0]).toMatchObject({ kind: 'reply', status: 'sent' })
    expect(t.outbound[0].body).toBe(`⟦imagen enviada: ${WEEK_IMAGE_ALT}⟧\n${CAPTION}`)
    const history = buildChatHistory(
      [
        { direction: 'in', body: 'genera el menú', status: 'processed', createdAt: new Date(NOW.getTime() - 2000) },
        { direction: 'out', kind: 'reply', body: t.outbound[0].body, status: 'sent', createdAt: new Date(NOW.getTime() - 1000) },
      ],
      NOW,
    )
    expect(history.at(-1)!.content).toContain('⟦imagen enviada: el menú de la semana, día a día⟧')
    expect(history.at(-1)!.content).toContain('Listo: tu menú hasta el domingo')
  })

  it("the model's other words go in the caption, above the opener (an empty «Hecho:» goes)", async () => {
    const t = setup({
      chatReply: generated('Hecho:\n- Menú de la semana listo\n\nNo había dorada; he puesto lubina.'),
      menuDigest: async () => MENU_TEXT,
      menuImage: async () => ({ jpeg: JPEG, caption: CAPTION }),
    })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(t.sent).toHaveLength(1)
    expect(t.sent[0].text).toBe(`No había dorada; he puesto lubina.\n\n${CAPTION}`)
  })

  it('buttons from the model go after the picture, without a second menu link', async () => {
    const t = setup({
      chatReply: generated('Menú de la semana listo.\n\n¿Te preparo la lista de la compra?\n[[opciones: Sí | No]]'),
      menuDigest: async () => MENU_TEXT,
      menuImage: async () => ({ jpeg: JPEG, caption: CAPTION }),
    })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(t.sent.map((m) => m.type)).toEqual(['image', 'buttons'])
    // 19-nov: one question at a time — no «¿Cambio algo?» under the picture when Mimo asks.
    expect(t.sent[0].text).toBe(captionWithoutInvite(CAPTION))
    expect(t.sent[0].text).not.toContain('¿Cambio algo?')
    expect(t.sent[1].text).toBe('¿Te preparo la lista de la compra?')
    expect(t.sent.map((m) => m.text).join('\n')).not.toContain('Ver menú')
  })

  it('drawing the picture fails → exactly the text digest of before', async () => {
    const t = setup({
      chatReply: generated(),
      menuDigest: async () => MENU_TEXT,
      menuImage: async () => { throw new Error('satori exploded') },
    })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: MENU_TEXT }])
    expect(t.outbound).toEqual([{ kind: 'reply', body: MENU_TEXT, status: 'sent' }])
  })

  it('nothing to draw (null) → the text digest', async () => {
    const t = setup({ chatReply: generated(), menuDigest: async () => MENU_TEXT, menuImage: async () => null })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: MENU_TEXT }])
  })

  it('the upload/send of the picture fails → the text digest goes out instead; the failed picture stays out of history', async () => {
    const t = setup({
      chatReply: generated(),
      menuDigest: async () => MENU_TEXT,
      menuImage: async () => ({ jpeg: JPEG, caption: CAPTION }),
      imageSendFails: true,
    })
    await processInbound(msg({ text: 'genera el menú' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: MENU_TEXT }])
    expect(t.outbound.map((o) => [o.kind, o.status])).toEqual([['image_failed', 'failed'], ['reply', 'sent']])
    const history = buildChatHistory(
      t.outbound.map((o, i) => ({ direction: 'out', kind: o.kind, body: o.body, status: o.status, createdAt: new Date(NOW.getTime() - 1000 + i) })),
      NOW,
    )
    expect(history.map((h) => h.content).join('\n')).not.toContain('⟦imagen enviada')
  })

  it("one-day messages stay text: today's menu never draws the week", async () => {
    const menuImage = vi.fn(async () => ({ jpeg: JPEG, caption: CAPTION }))
    const t = setup({ chatReply: { message: 'Hoy toca crema de calabaza.', uiHint: 'menu', toolsUsed: ['get_todays_menu'] }, menuImage })
    await processInbound(msg(), t.deps)
    expect(menuImage).not.toHaveBeenCalled()
    expect(t.sent.every((m) => m.type !== 'image')).toBe(true)
  })

  it('«dame el menú de la semana» (get_weekly_menu) → the same picture with a «Tu menú» caption, not the model\'s list', async () => {
    const VIEW_CAPTION = weekMenuCaption(WEEK, { ...OPTS, view: 'viewing' })
    const menuImage = vi.fn(async () => ({ jpeg: JPEG, caption: VIEW_CAPTION }))
    const t = setup({
      chatReply: {
        message: 'Tu menú de esta semana:\n*Jueves 15*\n- Comida: Lentejas\n- Cena: Crema',
        uiHint: 'menu',
        data: { menuId: 'm-1', weekStart: '2026-10-12', days: WEEK.days, skippedDays: [] },
        toolsUsed: ['get_weekly_menu'],
      },
      menuDigest: async () => weekMenuDigest(WEEK, { ...OPTS, view: 'viewing' }),
      menuImage,
    })
    await processInbound(msg({ text: 'dame el menú de la semana' }), t.deps)
    expect(menuImage).toHaveBeenCalledWith('user-1', 'm-1', 'viewing', 'es')
    expect(t.sent).toHaveLength(1)
    expect(t.sent[0]).toMatchObject({ type: 'image', text: VIEW_CAPTION })
    expect(VIEW_CAPTION.startsWith('Tu menú de esta semana 🍽️\n')).toBe(true)
    expect(t.outbound[0].body).toBe(`⟦imagen enviada: ${WEEK_IMAGE_ALT}⟧\n${VIEW_CAPTION}`)
  })

  it('19-nov: the sign-up ends in ONE message — the picture, one line, one question at most; the health link and the opt-in come later', async () => {
    const t = setup({
      link: { ...LINK, onboardingDone: false },
      chatReply: {
        message: 'Con las recetas que tengo no he conseguido acercarme mucho a lo que os gusta. Te he puesto el salmón al horno con patatas el jueves. ¿Os gusta el pescado? ¿Qué soléis cenar un martes normal?',
        toolsUsed: ['complete_onboarding'],
        data: { id: 'menu-1', days: [] },
      },
      menuDigest: async () => MENU_TEXT,
      menuImage: async () => ({ jpeg: JPEG, caption: CAPTION }),
    })
    await processInbound(msg({ text: 'Salmón al horno con patatas' }), t.deps)
    expect(t.sent.map((m) => m.type)).toEqual(['image'])
    expect(t.outbound.map((o) => o.kind)).toEqual(['reply'])
    const text = t.sent[0].text!
    expect(text).toBe(`Te he puesto el salmón al horno con patatas el jueves. ¿Qué soléis cenar un martes normal?\n\n${signupCaption(CAPTION, true)}`)
    expect(text).not.toMatch(/acercarme|se parece poco|gen[eé]ric|acertaré menos/)
    expect((text.match(/\?/g) ?? []).length).toBe(1)
    expect(text).not.toContain('¿Cambio algo?')
    expect(text).not.toContain(COPY.optInPrompt)
  })

  it('PRO-1041: an allergy told in the sign-up — the link to save it on the web stays in that one message (the «?» of a link is not a question)', async () => {
    const ALLERGY_LINK = 'https://mimoia.com/profile/casa/alergias?next=%2Fmenu#marcar=sin%20gluten'
    const t = setup({
      link: { ...LINK, onboardingDone: false },
      chatReply: {
        message: `Te he puesto el salmón al horno con patatas el jueves. Por WhatsApp no guardo datos de salud: guarda lo del gluten aquí, ya va marcado: ${ALLERGY_LINK}\n¿Os gusta el pescado? ¿Qué soléis cenar un martes normal?`,
        toolsUsed: ['complete_onboarding'],
        data: { id: 'menu-1', days: [] },
      },
      menuDigest: async () => MENU_TEXT,
      menuImage: async () => ({ jpeg: JPEG, caption: CAPTION }),
    })
    await processInbound(msg({ text: 'Soy celíaca. Somos dos y cocinamos todas las cenas' }), t.deps)
    expect(t.sent.map((m) => m.type)).toEqual(['image'])
    const text = t.sent[0].text!
    expect(text).toContain(ALLERGY_LINK)
    // Still one question at most: the last one.
    expect(text).not.toContain('¿Os gusta el pescado?')
    expect(text).toContain('¿Qué soléis cenar un martes normal?')
  })

  it('PRO-1041: signupWords keeps a sentence whose only «?» is inside a link, wherever the question is', () => {
    const link = 'https://mimoia.com/profile/casa/alergias?next=%2Fmenu#marcar=marisco'
    expect(signupWords(`Ya tenéis el menú. Guárdalo aquí: ${link}\n¿Qué soléis cenar un martes normal?`)).toBe(
      `Ya tenéis el menú. Guárdalo aquí: ${link} ¿Qué soléis cenar un martes normal?`,
    )
    expect(signupWords(`Ya tenéis el menú. ¿Qué soléis cenar un martes normal? Guárdalo aquí: ${link}`)).toBe(
      `Ya tenéis el menú. ¿Qué soléis cenar un martes normal? Guárdalo aquí: ${link}`,
    )
  })
})

describe('processInbound — WhatsApp-first sign-up (2026-10-10)', () => {
  const NEW_LINK: LinkWithUser = { ...LINK, onboardingDone: false }

  it('reenfoque (2026-12-11): a household that told its dishes on the web is not asked for them again', async () => {
    const t = setup({
      link: null,
      consume: () => ({ userId: 'user-1', onboardingDone: false }),
      extra: { hasSignupDishes: vi.fn(async () => true) },
    })
    await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.linkedOnboarding('Miguel', { askDishes: false }) }])
    expect(t.sent[0].text).not.toMatch(/platos que hagáis|Tres platos|entrar en calor/)
  })

  it('reenfoque (2026-12-11): a household with no dishes yet (or a failing lookup) is asked for three', async () => {
    for (const hasSignupDishes of [vi.fn(async () => false), vi.fn(async () => { throw new Error('db') })]) {
      const t = setup({ link: null, consume: () => ({ userId: 'user-1', onboardingDone: false }), extra: { hasSignupDishes } })
      await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), t.deps)
      expect(t.sent[0].text).toMatch(/\*3\.\* Dime tres platos que hagáis a menudo\./)
      expect(hasSignupDishes).toHaveBeenCalledWith('user-1')
    }
  })

  it('a new account that links gets the first question in the chat; the opt-in waits', async () => {
    const t = setup({ link: null, consume: () => ({ userId: 'user-1', onboardingDone: false }) })
    await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.linkedOnboarding('Miguel') }])
    // Miguel's wording (2026-10-15) keeps the disclosure's three parts (AI Act art. 50).
    expect(t.sent[0].text).toMatch(/asistente de inteligencia artificial \(IA\)[\s\S]*puedo equivocarme y no sustituyo a un profesional sanitario/)
    expect(t.sent[0].text).toMatch(/¿Cuántos sois en casa\?/)
    expect(t.outbound.map((o) => o.kind)).toEqual(['onboarding'])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('an account that already did the first steps links as before (opt-in right away)', async () => {
    const t = setup({ link: null, consume: () => ({ userId: 'user-1', onboardingDone: true }) })
    await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), t.deps)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.linked('Miguel') })
    expect(t.outbound.map((o) => o.kind)).toEqual(['system', 'optin_prompt'])
  })

  it('until the first steps are done, the chat runs in onboarding mode', async () => {
    const pending = setup({ link: NEW_LINK })
    await processInbound(msg({ text: 'Somos 2 adultos y un niño de 6' }), pending.deps)
    expect(pending.chat).toHaveBeenCalledWith('user-1', 'Somos 2 adultos y un niño de 6', [], expect.objectContaining({ mode: 'whatsapp', onboarding: true }))

    const done = setup()
    await processInbound(msg(), done.deps)
    expect(done.chat).toHaveBeenCalledWith('user-1', '¿Qué ceno hoy?', [], expect.objectContaining({ onboarding: false }))
  })

  it('complete_onboarding → the first menu in the chat, and nothing else in that second (19-nov: health link and opt-in later)', async () => {
    const t = setup({
      link: NEW_LINK,
      chatReply: { message: 'Hecho:\n- Tu primer menú de la semana listo', toolsUsed: ['complete_onboarding'], data: { id: 'menu-1', days: [] } },
      menuDigest: async (_userId, menuId) => (menuId === 'menu-1' ? 'Listo: tu menú hasta el domingo 🍽️\n\n*Martes 6 · hoy*\n☀️ Lentejas' : null),
    })
    await processInbound(msg({ text: 'Lentejas, tortilla y pescado al horno' }), t.deps)
    expect(t.outbound.map((o) => o.kind)).toEqual(['reply'])
    // The digest alone: the model's "Hecho: - Tu primer menú…" isn't stacked on top (2026-10-15).
    expect(t.sent).toEqual([{ type: 'text', text: `Listo: tu menú hasta el domingo 🍽️\n\n*Martes 6 · hoy*\n☀️ Lentejas` }])
  })

  // PRO-07: the sign-up ends with three suggestions, once, after the opt-in answer.
  // Reenfoque (2026-12-11): in ONE message with the answer's confirmation.
  describe('the three suggestions after the opt-in (PRO-07)', () => {
    const at = (msAgo: number) => new Date(NOW.getTime() - msAgo)
    const afterSignup = () =>
      new Map([['onboarding', at(600_000)], ['reply', at(180_000)], ['system', at(120_000)], ['optin_prompt', at(60_000)]])

    it('"Sí, avísame" → avisos on, and ONE message: the confirmation (PRO-248: «te escribiré») with the suggestions under it', async () => {
      const t = setup({ outboundKinds: afterSignup() })
      await processInbound(msg({ kind: 'interactive', text: 'Sí, avísame', rawType: 'interactive' }), t.deps)
      expect(t.setNotify).toHaveBeenCalledWith('user-1', true)
      expect(t.outbound.map((o) => o.kind)).toEqual(['first_steps'])
      expect(t.sent).toEqual([{ type: 'text', text: COPY.firstSteps(`${WEB}/menu`, COPY.startedFirst) }])
      const text = (t.sent[0] as { text: string }).text
      expect(text.startsWith('Hecho: te escribiré lo justo. Escribe BAJA si quieres que pare.\n\n')).toBe(true)
      expect(t.chat).not.toHaveBeenCalled()
    })

    it('"No, gracias" → the «no» recorded, and ONE message: the confirmation (PRO-248: always) with the suggestions', async () => {
      const t = setup({ outboundKinds: afterSignup() })
      const markDeclined = vi.fn(async () => undefined)
      t.deps.optIn = { markDeclined, claimReoffer: vi.fn(async () => false) }
      await processInbound(msg({ kind: 'interactive', text: 'No, gracias', rawType: 'interactive' }), t.deps)
      expect(t.outbound.map((o) => o.kind)).toEqual(['first_steps'])
      expect(t.sent).toEqual([{ type: 'text', text: COPY.firstSteps(`${WEB}/menu`, COPY.optInDeclined) }])
      expect((t.sent[0] as { text: string }).text.startsWith(`${COPY.optInDeclined}\n\n`)).toBe(true)
      expect(markDeclined).toHaveBeenCalledWith('user-1')
    })

    it('the suggestions: at most three one-line examples, «¿Qué cenamos hoy?» first, no recipe photo, and the web link last', () => {
      const text = COPY.firstSteps(`${WEB}/menu`, COPY.startedFirst)
      const examples = text.split('\n').filter((l) => /^\p{Extended_Pictographic}/u.test(l))
      expect(examples.length).toBeGreaterThan(0)
      expect(examples.length).toBeLessThanOrEqual(3)
      expect(examples[0]).toContain('«¿Qué cenamos hoy?»')
      for (const l of examples) expect(l.length).toBeLessThanOrEqual(60)
      expect(text).not.toMatch(/foto|📸/)
      // 2026-10-15: the WhatsApp sign-up ends sending them back to the web.
      expect(text).toMatch(new RegExp(`vuelve a Mimoia en la web[\\s\\S]*${WEB}/menu$`))
    })

    it('only once: not again on a later ALTA', async () => {
      const kinds = afterSignup()
      kinds.set('first_steps', at(30_000))
      const t = setup({ outboundKinds: kinds })
      await processInbound(msg({ text: 'ALTA' }), t.deps)
      expect(t.outbound.map((o) => o.kind)).toEqual(['optin'])
    })

    it('not for an account that did the first steps on the web (no onboarding in the chat)', async () => {
      const t = setup({ outboundKinds: new Map([['system', at(120_000)], ['optin_prompt', at(60_000)]]) })
      await processInbound(msg({ kind: 'interactive', text: 'Sí, avísame', rawType: 'interactive' }), t.deps)
      expect(t.outbound.map((o) => o.kind)).toEqual(['optin'])
    })

    it('not with the first menu (19-nov: the opt-in question comes ~10 min later, signupFollowUps.ts)', async () => {
      const t = setup({
        link: NEW_LINK,
        chatReply: { message: 'Hecho:\n- Tu primer menú de la semana listo', toolsUsed: ['complete_onboarding'] },
        outboundKinds: new Map([['onboarding', at(600_000)]]),
      })
      await processInbound(msg({ text: 'Lentejas y tortilla' }), t.deps)
      expect(t.outbound.map((o) => o.kind)).toEqual(['reply'])
    })
  })

  describe('the one extra offer of the avisos (PRO-248)', () => {
    it('when due, it goes after the reply, in one line, with the same two buttons', async () => {
      const t = setup({ chatReply: { message: 'Hoy toca lentejas.' } })
      const claimReoffer = vi.fn(async () => true)
      t.deps.optIn = { markDeclined: vi.fn(async () => undefined), claimReoffer }
      await processInbound(msg({ text: '¿Qué comemos hoy?' }), t.deps)
      expect(claimReoffer).toHaveBeenCalledWith('user-1', NOW)
      expect(t.outbound.map((o) => o.kind)).toEqual(['reply', 'optin_prompt'])
      const offer = t.sent.at(-1) as any
      expect(offer.type).toBe('buttons')
      expect(offer.text).toBe(COPY.optInReoffer)
      expect(offer.text.split('\n')).toHaveLength(1)
      expect(offer.buttons.map((b: any) => b.title)).toEqual(['Sí, avísame', 'No, gracias'])
    })

    it('not when it is not due (said no, already offered, avisos on, too soon: claimReoffer decides)', async () => {
      const t = setup({ chatReply: { message: 'Hoy toca lentejas.' } })
      t.deps.optIn = { markDeclined: vi.fn(async () => undefined), claimReoffer: vi.fn(async () => false) }
      await processInbound(msg({ text: '¿Qué comemos hoy?' }), t.deps)
      expect(t.outbound.map((o) => o.kind)).toEqual(['reply'])
    })

    it('never during the WhatsApp sign-up', async () => {
      const t = setup({ link: NEW_LINK, chatReply: { message: '¿Cuántos sois?' } })
      const claimReoffer = vi.fn(async () => true)
      t.deps.optIn = { markDeclined: vi.fn(async () => undefined), claimReoffer }
      await processInbound(msg({ text: 'hola' }), t.deps)
      expect(claimReoffer).not.toHaveBeenCalled()
    })
  })
})

// 2026-10-15: Miguel tried the WhatsApp sign-up of a new account from his
// already linked phone; «Vincular Mimoia: QUPTV7» went to Mimo, who answered
// «No puedo vincular cuentas desde el chat».
describe('processInbound — a linked number sends a link code', () => {
  it("its own account's code: nothing changes, no model call", async () => {
    const t = setup({ consume: (code, current) => (code === '4F7K2A' ? { userId: current!, sameUser: true } : null) })
    await processInbound(msg({ text: 'Vincular Mimoia: 4F7K2A' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.alreadyLinked }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it("another account's code: the number moves there and that account's sign-up starts", async () => {
    const t = setup({ consume: (code) => (code === 'QUPTV7' ? { userId: 'user-new', onboardingDone: false } : null) })
    await processInbound(msg({ text: 'Vincular Mimoia: QUPTV7' }), t.deps)
    expect(t.sent).toEqual([
      { type: 'text', text: COPY.movedAccount },
      { type: 'text', text: COPY.linkedOnboarding('Miguel') },
    ])
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'ignored', userId: 'user-new' })
    expect(t.chat).not.toHaveBeenCalled()
  })

  it("another account's code for an account already set up: linked + the opt-in question", async () => {
    const t = setup({ consume: () => ({ userId: 'user-2', onboardingDone: true }) })
    await processInbound(msg({ text: 'Vincular Mimoia: QUPTV7' }), t.deps)
    expect(t.sent[0]).toEqual({ type: 'text', text: COPY.movedAccount })
    expect(t.sent[1]).toEqual({ type: 'text', text: COPY.linked('Miguel') })
    expect(t.sent[2]).toMatchObject({ type: 'buttons', text: COPY.optInPrompt })
  })

  it('an expired or wrong code: says so, keeps the link, no model call', async () => {
    const t = setup()
    await processInbound(msg({ text: 'Vincular Mimoia: 9ZZZZ9' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: COPY.badCodeLinked }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('a normal message that happens to contain a code-like word still goes to Mimo', async () => {
    const t = setup({ consume: () => ({ userId: 'user-2' }) })
    await processInbound(msg({ text: 'Ponme el plato 2 del menú, el de la receta ABC2DE que vi ayer' }), t.deps)
    expect(t.chat).toHaveBeenCalled()
  })
})

describe('processInbound — late answer to «¿hiciste la cena?» (PRO-250)', () => {
  const checkin: HistoryRow = { direction: 'out', kind: 'dinner_checkin', body: '¿Hiciste hoy la cena (*Hummus casero*)? Así lo apunto.', status: 'sent', createdAt: new Date('2026-10-16T21:10:00Z') }

  it('at 00:30 Mimo is told the reply is about Friday 16; history keeps the user words only', async () => {
    const t = setup({ history: [checkin] })
    t.deps.now = () => new Date('2026-10-16T22:30:00Z')
    await processInbound(msg({ kind: 'interactive', text: 'Sí, la hice', replyId: 'checkin:yes', timestamp: Math.floor(new Date('2026-10-16T22:30:00Z').getTime() / 1000) }), t.deps)
    const sentText = (t.chat.mock.calls[0] as unknown[])[1] as string
    expect(sentText).toContain('contesta al aviso de la cena del viernes 16 de octubre')
    expect(sentText.endsWith('Sí, la hice')).toBe(true)
    expect(t.inboundUpdates.find((u) => u.status === 'processed')?.body).toBe('Sí, la hice')
  })

  it('during the day nothing is added', async () => {
    const t = setup({ history: [checkin] })
    await processInbound(msg({ text: 'Sí, la hice' }), t.deps)
    expect((t.chat.mock.calls[0] as unknown[])[1]).toBe('Sí, la hice')
  })
})

describe('processInbound — the shopping list the tool really returns (18-nov)', () => {
  it('get_shopping_list → its own data ({ listId, items }) → the list under the reply', async () => {
    // The real tool, fed by a fake app API: what the engine puts in `data`.
    const api: AppApi = async (method, path) =>
      (method === 'GET' && path === '/shopping-list'
        ? {
            id: 'L1',
            items: [
              { id: 'a', ingredientId: 'i1', name: 'Cebolla', quantity: 300, unit: 'g', aisle: 'produce', checked: false, inStock: false },
              { id: 'b', ingredientId: 'i2', name: 'Leche', quantity: 1, unit: 'u', aisle: 'lacteos', checked: true, inStock: false },
            ],
          }
        : {}) as any
    const tool = appSkills.find((sk) => sk.name === 'get_shopping_list')!
    const result = await tool.handler({}, { userId: 'user-1', db: null, api, channel: 'whatsapp' } as any)
    expect(result.data).toMatchObject({ listId: 'L1' })
    const t = setup({ chatReply: { message: 'Aquí la tienes:', uiHint: result.uiHint, data: result.data, toolsUsed: ['get_shopping_list'] } })
    await processInbound(msg({ text: 'mándame la lista de la compra' }), t.deps)
    const text = t.sent.map((m) => m.text).join('\n')
    expect(text).toContain('*Tu lista de la compra* · 1 cosa')
    expect(text).toContain('*Frutas y verduras:* Cebolla (300 g)')
    expect(text).not.toContain('Leche')
  })
})

describe('processInbound — «¿hiciste la cena?» buttons, no model (18-nov)', () => {
  const sentAt = new Date(NOW.getTime() - 60 * 60 * 1000)
  const tap = (replyId: string, text: string) => msg({ kind: 'interactive', text, replyId, rawType: 'interactive' })

  it('«Sí, ¡a repetir!» is recorded on the check-in day with a fixed line, even with the cap used up', async () => {
    const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
    const t = setup({ budgetExceeded: true, outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin })
    await processInbound(tap('checkin:yes:5', 'Sí, ¡a repetir!'), t.deps)
    expect(recordDinnerCheckin).toHaveBeenCalledWith('user-1', { cooked: true, rating: 5 }, sentAt)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.checkBudget).not.toHaveBeenCalled()
    expect(t.sent).toEqual([{ type: 'text', text: 'Apuntada la cena: *Merluza en salsa*, y que es para repetir.' }])
    expect(t.outbound.at(-1)).toMatchObject({ kind: 'reply' })
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: 'Sí, ¡a repetir!', meta: { tools: ['log_cooked', 'update_recipe_notes'] } })
  })

  it('«Sí, estuvo bien», «Sí, hecho» and «No» get their own fixed line', async () => {
    const cases: Array<[string, string, object, string]> = [
      ['checkin:yes:3', 'Sí, estuvo bien', { cooked: true, rating: 3 }, 'Apuntada la cena: *Merluza en salsa*, y que estuvo bien.'],
      ['checkin:yes', 'Sí, hecho', { cooked: true, rating: null }, 'Apuntada la cena: *Merluza en salsa*.'],
      ['checkin:no', 'No', { cooked: false, rating: null }, 'Vale, dejo la cena (*Merluza en salsa*) como no hecha. ¿Te la pongo otro día de esta semana? Dime cuál y la muevo.'],
    ]
    for (const [id, title, answer, line] of cases) {
      const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
      const t = setup({ outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin })
      await processInbound(tap(id, title), t.deps)
      expect(recordDinnerCheckin, id).toHaveBeenCalledWith('user-1', answer, sentAt)
      expect(t.chat, id).not.toHaveBeenCalled()
      expect(t.sent, id).toEqual([{ type: 'text', text: line }])
    }
  })

  it('PRO-1576: «No la hice» marks that dinner as not made (mark_meal_eaten, eaten=false) and offers to put it on another day', async () => {
    const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
    const markMealEaten = vi.fn(async () => ({ summary: 'Hecho' }))
    const t = setup({ outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin, extra: { markMealEaten } })
    await processInbound(tap('checkin:no', 'No la hice'), t.deps)
    expect(recordDinnerCheckin).toHaveBeenCalledWith('user-1', { cooked: false, rating: null }, sentAt)
    expect(markMealEaten).toHaveBeenCalledWith('user-1', { day: madridParts(sentAt).isoDate, meal: 'dinner', eaten: false })
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent).toHaveLength(1)
    const reply = (t.sent[0] as { text: string }).text
    expect(reply).toContain('*Merluza en salsa*')
    expect(reply).toContain('como no hecha')
    expect(reply).toMatch(/otro día/)
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', meta: { tools: ['mark_meal_eaten'] } })
  })

  it('PRO-1576: a 👍 never marks the dinner as not made; a failed mark still answers', async () => {
    const markMealEaten = vi.fn(async () => ({}))
    const up = setup({ outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin: vi.fn(async () => ({ name: 'Merluza en salsa' })), extra: { markMealEaten } })
    await processInbound(tap('checkin:up', '👍'), up.deps)
    expect(markMealEaten).not.toHaveBeenCalled()
    const failing = vi.fn(async () => {
      throw new Error('db down')
    })
    const t = setup({ outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin: vi.fn(async () => ({ name: 'Merluza en salsa' })), extra: { markMealEaten: failing } })
    await processInbound(tap('checkin:no', 'No la hice'), t.deps)
    expect(failing).toHaveBeenCalled()
    expect(t.sent).toHaveLength(1)
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', meta: { tools: [] } })
  })

  it('a typed 👍🏻 / 👎🏽 right after the check-in counts as the button (reviewer 20-nov: it was dropped as a lone emoji)', async () => {
    const checkinRow: HistoryRow = { direction: 'out', kind: 'dinner_checkin', body: '¿Qué tal ha salido hoy la cena?\n⟦botones: 👍 | 👎 | No la hice⟧', status: 'sent', createdAt: sentAt }
    const cases: Array<[string, object, string]> = [
      ['👍🏻', { cooked: true, rating: 4 }, 'Apuntada la cena: *Merluza en salsa*, y que os gustó.'],
      ['👍👍 ', { cooked: true, rating: 4 }, 'Apuntada la cena: *Merluza en salsa*, y que os gustó.'],
      ['👎🏽', { cooked: true, rating: 1 }, 'Apuntada la cena: *Merluza en salsa*. No la vuelvo a poner sola en el menú.'],
    ]
    for (const [text, answer, line] of cases) {
      const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
      const t = setup({ history: [checkinRow], outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin })
      await processInbound(msg({ text }), t.deps)
      expect(recordDinnerCheckin, text).toHaveBeenCalledWith('user-1', answer, sentAt)
      expect(t.chat, text).not.toHaveBeenCalled()
      expect(t.sent, text).toEqual([{ type: 'text', text: line }])
      expect(t.inboundUpdates.at(-1), text).toMatchObject({ status: 'processed', meta: { tools: ['log_cooked', 'update_recipe_notes'] } })
    }
  })

  it('a typed 👍 that is not answering the check-in stays silent; a reaction never answers', async () => {
    const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
    const checkinRow: HistoryRow = { direction: 'out', kind: 'dinner_checkin', body: '¿Qué tal la cena?', status: 'sent', createdAt: sentAt }
    // The household already answered and Mimo replied since (more than 30 min ago).
    const answered = setup({
      history: [
        checkinRow,
        { direction: 'in', body: 'Riquísima', status: 'processed', createdAt: new Date(sentAt.getTime() + 60_000) },
        { direction: 'out', kind: 'reply', body: 'Apuntada.', status: 'sent', createdAt: new Date(sentAt.getTime() + 120_000) },
      ],
      outboundKinds: new Map([['dinner_checkin', sentAt]]),
      recordDinnerCheckin,
    })
    await processInbound(msg({ text: '👍🏻' }), answered.deps)
    const reaction = setup({ history: [checkinRow], outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin })
    await processInbound(msg({ kind: 'unsupported', text: '👍', rawType: 'reaction' }), reaction.deps)
    for (const t of [answered, reaction]) {
      expect(t.sent).toEqual([])
      expect(t.chat).not.toHaveBeenCalled()
      expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'ignored', errorMessage: 'emoji' })
    }
    expect(recordDinnerCheckin).not.toHaveBeenCalled()
  })

  it('another emoji right after Mimo asked something goes to Mimo, like a «vale»', async () => {
    const t = setup({ history: [{ direction: 'out', kind: 'reply', body: '¿Te cambio la cena del jueves por merluza?', status: 'sent', createdAt: new Date(NOW.getTime() - 5 * 60_000) }] })
    await processInbound(msg({ text: '❤️' }), t.deps)
    expect(t.chat).toHaveBeenCalled()
  })

  it('checkinReplyIdOfEmoji: 👍 / 👎 with any skin tone, repeated or with «!»; nothing else', () => {
    expect(['👍', '👍🏻', '👍🏿!', '👍 👍', '👍️'].map(checkinReplyIdOfEmoji)).toEqual(Array(5).fill('checkin:up'))
    expect(['👎', '👎🏼'].map(checkinReplyIdOfEmoji)).toEqual(['checkin:down', 'checkin:down'])
    expect(['', '❤️', '👍👎', 'ok 👍', '👌', null].map(checkinReplyIdOfEmoji)).toEqual(Array(6).fill(null))
  })

  it('no check-in in the last 30 h, or nothing to record that day → Mimo answers as before', async () => {
    const none = setup({ recordDinnerCheckin: vi.fn(async () => ({ name: 'x' })) })
    await processInbound(tap('checkin:yes', 'Sí, hecho'), none.deps)
    expect(none.chat).toHaveBeenCalled()
    const empty = setup({ outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin: vi.fn(async () => null) })
    await processInbound(tap('checkin:yes', 'Sí, hecho'), empty.deps)
    expect(empty.chat).toHaveBeenCalled()
  })
})

describe('processInbound — the avisos of 19-nov', () => {
  const tap = (replyId: string, text: string) => msg({ kind: 'interactive', text, replyId, rawType: 'interactive' })

  it('«Lo hago» under «hora de cocinar»: a fixed line, no model, even with the cap used up', async () => {
    const t = setup({ budgetExceeded: true })
    await processInbound(tap('cooking:ok', 'Lo hago'), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.checkBudget).not.toHaveBeenCalled()
    expect(t.sent).toEqual([{ type: 'text', text: '¡Genial! Que salga rica la cena.' }])
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: 'Lo hago' })
  })

  it('«Cambia a algo rápido» reaches Mimo as a clear request to swap tonight’s dinner', async () => {
    const t = setup()
    await processInbound(tap('cooking:swap', 'Cambia a algo rápido'), t.deps)
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect((t.chat.mock.calls[0] as unknown[])[1]).toBe('Cámbiame la cena de hoy por algo rápido')
  })

  it('«¿Te sigo avisando?» (PRO-1303, one for every aviso): «No» switches them off, «Sí» keeps them; no model', async () => {
    const setAvisoKind = vi.fn(async () => {})
    const no = setup({ budgetExceeded: true, extra: { setAvisoKind } })
    await processInbound(tap('avisos:no:todos', 'No'), no.deps)
    expect(setAvisoKind).toHaveBeenLastCalledWith('user-1', 'todos', false)
    expect(no.chat).not.toHaveBeenCalled()
    expect(no.sent[0].text).toContain('no te mando más esos avisos')
    const yes = setup({ extra: { setAvisoKind } })
    await processInbound(tap('avisos:si:todos', 'Sí'), yes.deps)
    expect(setAvisoKind).toHaveBeenLastCalledWith('user-1', 'todos', true)
    expect(yes.sent).toEqual([{ type: 'text', text: 'Hecho, te sigo avisando.' }])
    // A question of one kind sent before PRO-1303 still gets its answer.
    const old = setup({ extra: { setAvisoKind } })
    await processInbound(tap('avisos:si:dinner_checkin', 'Sí'), old.deps)
    expect(setAvisoKind).toHaveBeenLastCalledWith('user-1', 'dinner_checkin', true)
  })

  it('BAJA: the first time it also asks why, with three buttons; the answer is an opinion, no model', async () => {
    const saveOptOutReason = vi.fn(async () => {})
    const first = setup({ extra: { saveOptOutReason } })
    await processInbound(msg({ text: 'BAJA' }), first.deps)
    expect(first.setNotify).toHaveBeenCalledWith('user-1', false)
    expect(first.sent).toHaveLength(1)
    const m = first.sent[0]
    expect(m.type).toBe('buttons')
    expect(m.text).toContain(COPY.stopped)
    expect(m.type === 'buttons' && m.buttons.map((b) => b.title)).toEqual(['Demasiados mensajes', 'No me sirven', 'Otra cosa'])
    expect(first.outbound[0]).toMatchObject({ kind: 'optout' })

    const again = setup({ extra: { saveOptOutReason }, outboundKinds: new Map([['optout', new Date(NOW.getTime() - 86_400_000)]]) })
    await processInbound(msg({ text: 'BAJA' }), again.deps)
    expect(again.sent).toEqual([{ type: 'text', text: COPY.stopped }])

    const answer = setup({ budgetExceeded: true, extra: { saveOptOutReason } })
    await processInbound(tap('baja:demasiados', 'Demasiados mensajes'), answer.deps)
    expect(saveOptOutReason).toHaveBeenCalledWith('user-1', 'demasiados', 'Demasiados mensajes')
    expect(answer.chat).not.toHaveBeenCalled()
    expect(answer.sent).toEqual([{ type: 'text', text: 'Gracias, lo apunto.' }])
  })

  it('a survey goes as a message of its own after the reply, never under the reply’s buttons', async () => {
    const t = setup({ chatReply: { message: '¿Te cambio la cena? [[opciones: Sí | No]]', survey: 'Una cosa rápida, si te apetece: ¿cómo te sentirías?' } })
    await processInbound(msg({ text: 'qué cenamos' }), t.deps)
    expect(t.sent).toHaveLength(2)
    expect(t.sent[0].type).toBe('buttons')
    expect(t.sent[0].text).not.toContain('Una cosa rápida')
    expect(t.sent[1]).toEqual({ type: 'text', text: 'Una cosa rápida, si te apetece: ¿cómo te sentirías?' })
    expect(t.outbound.map((o) => o.kind)).toEqual(['reply', 'survey'])
  })

  it('in English for a household that writes in English', async () => {
    const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
    const sentAt = new Date(NOW.getTime() - 60 * 60 * 1000)
    const t = setup({ outboundKinds: new Map([['dinner_checkin', sentAt]]), recordDinnerCheckin, extra: { language: async () => 'en' } })
    await processInbound(tap('checkin:up', '👍'), t.deps)
    expect(recordDinnerCheckin).toHaveBeenCalledWith('user-1', { cooked: true, rating: 4 }, sentAt)
    expect(t.sent).toEqual([{ type: 'text', text: 'Noted: *Merluza en salsa*, and that you liked it.' }])
  })
})

describe('processInbound — thanks and acknowledgements, no model (18-nov)', () => {
  const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60 * 1000)
  const out = (body: string, at: Date, kind = 'reply'): HistoryRow => ({ direction: 'out', kind, body, status: 'sent', createdAt: at })

  it('isCourtesyOnly: thanks / acks in any mix, with emoji or punctuation', () => {
    for (const t of ['gracias', 'Muchas gracias!!', 'vale', 'Ok', 'OK 👍', 'genial', 'Perfecto, gracias 🙏', 'muy bien', 'Vale, muchas gracias Mimo', 'graciass', 'de acuerdo', 'Mil gracias.']) {
      expect(isCourtesyOnly(t), t).toBe(true)
    }
    for (const t of ['', '👍', 'sí', 'No', 'No, gracias', 'vale, añade leche', 'gracias, ¿y mañana qué toca?', 'muy', 'ok cambia el jueves', 'gracias por nada no']) {
      expect(isCourtesyOnly(t), t).toBe(false)
    }
  })

  it('a «gracias» with no question pending: no reply, no model, kept as ignored', async () => {
    const t = setup({ history: [out('Hecho:\n- Jueves 15, cena: Merluza', minsAgo(5))] })
    await processInbound(msg({ text: 'Gracias! 🙏' }), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.checkBudget).not.toHaveBeenCalled()
    expect(t.sent).toEqual([])
    expect(t.inboundUpdates).toEqual([{ status: 'ignored', userId: 'user-1', errorMessage: 'courtesy' }])
  })

  it('«vale» right after Mimo asked something, or with its buttons waiting, goes to Mimo', async () => {
    const asked = setup({ history: [out('¿Te cambio la cena del jueves por merluza?', minsAgo(10))] })
    await processInbound(msg({ text: 'vale' }), asked.deps)
    expect(asked.chat).toHaveBeenCalled()
    const buttons = setup({ history: [out('Te propongo esto.\n⟦botones: Sí | No⟧', minsAgo(10), 'dinner_checkin')] })
    await processInbound(msg({ text: 'ok' }), buttons.deps)
    expect(buttons.chat).toHaveBeenCalled()
  })

  it('a question older than 30 min does not count', () => {
    expect(awaitsAnswer([out('¿Te lo apunto?', minsAgo(45))], NOW)).toBe(false)
    expect(awaitsAnswer([out('¿Te lo apunto?', minsAgo(20)), out('Un momento, me pongo con ello…', minsAgo(19), 'ack')], NOW)).toBe(true)
    expect(awaitsAnswer([], NOW)).toBe(false)
  })
})

describe('processInbound — Mimo\'s monthly cap (18-nov)', () => {
  it('the WhatsApp sign-up (and its first menu) does not count toward the cap; later turns do', async () => {
    const signup = setup({ link: { ...LINK, onboardingDone: false }, chatReply: { message: 'Listo', toolsUsed: ['complete_onboarding'] } })
    await processInbound(msg({ text: 'somos 3' }), signup.deps)
    expect(signup.recordUsage).toHaveBeenCalledWith('user-1', EMPTY_USAGE, { countsTowardBudget: false })
    const later = setup()
    await processInbound(msg(), later.deps)
    expect(later.recordUsage).toHaveBeenCalledWith('user-1', EMPTY_USAGE, { countsTowardBudget: true })
  })

  it('the turn that crosses 80 % of the cap carries the notice once; the others do not', async () => {
    const crossing = setup({ spentMicros: 3_900_000, addedMicros: 200_000 })
    await processInbound(msg(), crossing.deps)
    expect(crossing.sent.at(-1)?.text.endsWith(BUDGET_WARNING_LINE)).toBe(true)
    for (const [spent, added] of [[4_100_000, 200_000], [1_000_000, 200_000]]) {
      const t = setup({ spentMicros: spent, addedMicros: added })
      await processInbound(msg(), t.deps)
      expect(t.sent.map((m) => m.text).join('\n')).not.toContain(BUDGET_WARNING_LINE)
    }
  })
})

describe('enqueueInbound — texts sent one after another are one turn (19-nov)', () => {
  it('«2 adultos» and «Casi a diario» 3 s apart → ONE turn to Mimo, in order; the first is kept out of history (merged)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const t = setup({ link: { ...LINK, onboardingDone: false } })
      const a = enqueueInbound(msg({ wamid: 'w1', text: '2 adultos' }), t.deps)
      await vi.advanceTimersByTimeAsync(3_000)
      const b = enqueueInbound(msg({ wamid: 'w2', text: 'Casi a diario' }), t.deps)
      await vi.advanceTimersByTimeAsync(COALESCE_WINDOW_MS)
      await Promise.all([a, b])
      expect(t.chat).toHaveBeenCalledTimes(1)
      expect((t.chat.mock.calls[0] as unknown[])[1]).toBe('2 adultos\nCasi a diario')
      expect(t.inboundUpdates[0]).toMatchObject({ status: 'ignored', errorMessage: 'merged' })
      expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: '2 adultos\nCasi a diario' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a button or BAJA is never joined: the waiting text goes first as its own turn, then it alone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const t = setup()
      const a = enqueueInbound(msg({ wamid: 'w3', text: 'y el jueves pescado' }), t.deps)
      const b = enqueueInbound(msg({ wamid: 'w4', kind: 'interactive', text: 'Sí', rawType: 'interactive' }), t.deps)
      const c = enqueueInbound(msg({ wamid: 'w5', text: 'BAJA' }), t.deps)
      await vi.advanceTimersByTimeAsync(COALESCE_WINDOW_MS)
      await Promise.all([a, b, c])
      expect(t.chat.mock.calls.map((call) => (call as unknown[])[1])).toEqual(['y el jueves pescado', 'Sí'])
      expect(t.setNotify).toHaveBeenCalledWith('user-1', false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('processInbound — PRO-1292: el menú lo lee el código, sin modelo', () => {
  const recipe = (name: string) => ({ kind: 'recipe', recipeId: `r-${name}`, recipeName: name })
  const DAY = { lunch: { dishes: [recipe('Lentejas')] }, dinner: { dishes: [recipe('Pollo al horno')] } }
  const JPEG = Buffer.from('jpeg')
  // The real recognizer and reply; only the menu tools are fakes.
  const codeReply = (runSkill: RunSkill): InboundDeps['codeReply'] => async (userId, text) => {
    const intent = recognizeCodeIntent(text)
    if (intent?.kind !== 'ver_menu') return null
    const response = await menuCodeReply(intent, { userId, db: {} }, { runSkill, now: NOW })
    return response ? { kind: intent.kind, response } : null
  }
  const daySkill: RunSkill = async () => ({
    data: { date: '2026-10-06', weekStart: '2026-10-05', menuId: 'm-1', day: DAY },
    summary: 'Menu del martes 6 de octubre: comida: Lentejas; cena: Pollo al horno',
    uiHint: 'menu',
  })

  it('«¿Qué hay hoy?»: una línea por comida, sin enlaces, sin modelo ni coste, y el rastro para ⟦hecho: …⟧', async () => {
    const t = setup({ extra: { codeReply: codeReply(daySkill) } })
    await processInbound(msg({ text: '¿Qué hay hoy?' }), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    // No model turn → nothing metered: no chat row in cost_events, nothing toward the monthly cap.
    expect(t.recordUsage).not.toHaveBeenCalled()
    expect(t.checkBudget).not.toHaveBeenCalled()
    expect(t.sent).toEqual([{ type: 'text', text: 'Hoy, martes 6:\n- Comida: Lentejas\n- Cena: Pollo al horno' }])
    const update = t.inboundUpdates.at(-1)!
    expect(update).toMatchObject({ status: 'processed', body: '¿Qué hay hoy?', meta: { tools: ['get_todays_menu'], codeReply: 'ver_menu' } })
    const history = buildChatHistory(
      [
        { direction: 'in', body: '¿Qué hay hoy?', status: 'processed', createdAt: new Date(NOW.getTime() - 2000), meta: update.meta },
        { direction: 'out', kind: 'reply', body: t.outbound[0].body, status: 'sent', createdAt: new Date(NOW.getTime() - 1000) },
      ],
      NOW,
    )
    expect(history[1].content).toBe(
      '⟦hecho: get_todays_menu {"day":"hoy"} → Menu del martes 6 de octubre: comida: Lentejas; cena: Pollo al horno⟧\nHoy, martes 6:\n- Comida: Lentejas\n- Cena: Pollo al horno',
    )
  })

  it('también con el tope del mes agotado (no gasta)', async () => {
    const t = setup({ budgetExceeded: true, extra: { codeReply: codeReply(daySkill) } })
    await processInbound(msg({ text: 'qué cenamos hoy' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: 'Hoy, martes 6:\n- Cena: Pollo al horno' }])
    expect(t.chat).not.toHaveBeenCalled()
  })

  it('«mándame el menú»: la imagen de la semana, como siempre', async () => {
    const days = [DAY, {}, {}, {}, {}, {}, {}]
    const weekSkill: RunSkill = async () => ({ data: { menuId: 'm-1', weekStart: '2026-10-05', days, skippedDays: [] }, summary: 'Menu de la semana…', uiHint: 'menu' })
    const menuImage = vi.fn(async () => ({ jpeg: JPEG, caption: 'Tu menú de esta semana 🍽️\nona.test/menu' }))
    const t = setup({ menuImage, menuDigest: async () => 'digest', extra: { codeReply: codeReply(weekSkill) } })
    await processInbound(msg({ text: 'Mándame el menú' }), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(menuImage).toHaveBeenCalledWith('user-1', 'm-1', 'viewing', 'es')
    expect(t.sent).toHaveLength(1)
    expect(t.sent[0]).toMatchObject({ type: 'image', text: 'Tu menú de esta semana 🍽️\nona.test/menu' })
  })

  it('«¿qué hay hoy? y cámbiame el jueves» va al modelo, como hoy', async () => {
    const runSkill = vi.fn(daySkill)
    const t = setup({ extra: { codeReply: codeReply(runSkill) } })
    await processInbound(msg({ text: '¿qué hay hoy? y cámbiame el jueves' }), t.deps)
    expect(runSkill).not.toHaveBeenCalled()
    expect(t.chat).toHaveBeenCalledOnce()
    expect(t.recordUsage).toHaveBeenCalledOnce()
  })

  it('sin menú guardado contesta el modelo (puede ofrecer hacerlo)', async () => {
    const t = setup({ extra: { codeReply: codeReply(async () => ({ data: null, summary: 'No hay menu', uiHint: 'text' })) } })
    await processInbound(msg({ text: '¿Qué hay hoy?' }), t.deps)
    expect(t.chat).toHaveBeenCalledOnce()
  })

  it('en el alta por WhatsApp, y a quien escribe en inglés, contesta el modelo', async () => {
    const runSkill = vi.fn(daySkill)
    const signup = setup({ link: { ...LINK, onboardingDone: false }, extra: { codeReply: codeReply(runSkill) } })
    await processInbound(msg({ text: '¿Qué hay hoy?' }), signup.deps)
    expect(signup.chat).toHaveBeenCalledOnce()
    expect(runSkill).not.toHaveBeenCalled()
    const english = setup({ extra: { codeReply: codeReply(runSkill), language: async () => 'en' } })
    await processInbound(msg({ text: '¿Qué hay hoy?' }), english.deps)
    expect(english.chat).toHaveBeenCalledOnce()
    expect(english.sent.every((m) => m.type !== 'text' || !m.text.startsWith('Hoy, '))).toBe(true)
  })
})

describe('processInbound — PRO-1302: con el tope agotado, lo que no gasta sigue funcionando', () => {
  const DAY = { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-1', recipeName: 'Lentejas' }] } }
  const daySkill: RunSkill = async (name) =>
    name === 'get_shopping_list'
      ? { data: { listId: 'l-1', items: [{ name: 'Leche', aisle: 'lacteos', quantity: 1, unit: 'L', checked: false, inStock: false }] }, summary: 'Te faltan 1 cosas: Leche.', uiHint: 'shopping_list' }
      : { data: { date: '2026-10-06', weekStart: '2026-10-05', menuId: 'm-1', day: DAY }, summary: 'Menu del martes', uiHint: 'menu' }
  const codeReply: InboundDeps['codeReply'] = async (userId, text) => {
    const intent = recognizeCodeIntent(text)
    if (intent?.kind === 'ver_lista') {
      const response = await listCodeReply({ userId, db: {}, channel: 'whatsapp' }, { runSkill: daySkill })
      return response ? { kind: intent.kind, response } : null
    }
    if (intent?.kind !== 'ver_menu') return null
    const response = await menuCodeReply(intent, { userId, db: {} }, { runSkill: daySkill, now: NOW })
    return response ? { kind: intent.kind, response } : null
  }
  /** One household over the cap, with its `cap_hits` mark kept across messages (like the real table). */
  function capped(extra: Partial<InboundDeps> = {}, history: HistoryRow[] = []) {
    let told = false
    const noteCap = vi.fn(async () => {
      if (told) return false
      told = true
      return true
    })
    const checkBudget = vi.fn(async () => ({ exceeded: true, budgetMicros: 6_000_000, spentMicros: 6_100_000, cap: 'asistente' as const, told }))
    const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
    const t = setup({
      history,
      outboundKinds: new Map([['dinner_checkin', new Date(NOW.getTime() - 3_600_000)]]),
      recordDinnerCheckin,
      extra: { checkBudget, noteCap, codeReply, ...extra },
    })
    return { ...t, noteCap, budget: checkBudget }
  }
  const notice = capNoticeWhatsApp(6000, WEB)

  it('un botón y «¿qué hay hoy?» contestan; una petición al modelo recibe el aviso una sola vez', async () => {
    const t = capped()
    await processInbound(msg({ kind: 'interactive', text: 'Sí, hecho', replyId: 'checkin:yes', rawType: 'interactive' }), t.deps)
    await processInbound(msg({ text: '¿Qué hay hoy?' }), t.deps)
    await processInbound(msg({ text: 'la lista de la compra' }), t.deps)
    expect(t.sent.map((m) => m.text)).toEqual([
      'Apuntada la cena: *Merluza en salsa*.',
      'Hoy, martes 6:\n- Comida: Lentejas',
      expect.stringContaining('*Tu lista de la compra* · 1 cosa'),
    ])
    await processInbound(msg({ text: 'Cámbiame la cena del jueves' }), t.deps)
    await processInbound(msg({ text: '¿Y algo con pescado?' }), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent.slice(3)).toEqual([{ type: 'text', text: notice }])
    expect(t.noteCap).toHaveBeenCalledOnce()
    expect(t.inboundUpdates.slice(-2).map((u) => u.errorMessage)).toEqual(['over_cap', 'over_cap_told'])
  })

  it('el aviso dice qué sigue funcionando y dónde ver el menú y la lista', () => {
    expect(notice).toContain('tus 6.000 créditos de Mimo')
    expect(notice).toContain('los botones de mis avisos, «¿qué hay hoy?», «mándame el menú» y «la lista de la compra»')
    expect(notice).toContain(`Menú: ${WEB}/menu`)
    expect(notice).toContain(`Lista: ${WEB}/shopping`)
    expect(capNoticeWhatsApp(6000, WEB, 'en')).toContain(`${WEB}/shopping`)
  })

  it('el turno que llega al tope se termina entero y lleva el aviso al final (no el del 80 %)', async () => {
    const noteCap = vi.fn(async () => true)
    const t = setup({ spentMicros: 4_900_000, addedMicros: 200_000, chatReply: { message: 'Hoy toca crema de calabaza.' }, extra: { noteCap } })
    await processInbound(msg(), t.deps)
    expect(t.chat).toHaveBeenCalledOnce()
    expect(t.sent.at(-1)?.text).toBe(`Hoy toca crema de calabaza.\n\n${capNoticeWhatsApp(5000, WEB)}`)
    expect(t.sent.map((m) => m.text).join('\n')).not.toContain(BUDGET_WARNING_LINE)
    expect(noteCap).toHaveBeenCalledWith('user-1', { cap: 'asistente', spentMicros: 5_100_000, budgetMicros: 5_000_000 })
  })

  it('si ese turno pregunta algo, la respuesta lo termina (una vez) y entonces va el aviso', async () => {
    const asking = setup({ spentMicros: 4_900_000, addedMicros: 200_000, chatReply: { message: '¿Te cambio el jueves por merluza?' }, extra: { noteCap: vi.fn(async () => true) } })
    await processInbound(msg({ text: 'Cámbiame el jueves' }), asking.deps)
    expect(asking.sent).toEqual([{ type: 'text', text: '¿Te cambio el jueves por merluza?' }])
    expect(asking.deps.noteCap).not.toHaveBeenCalled()

    const question: HistoryRow = { direction: 'out', kind: 'reply', body: '¿Te cambio el jueves por merluza?', status: 'sent', createdAt: new Date(NOW.getTime() - 60_000) }
    const t = capped({ chat: vi.fn(async () => ({ message: 'Hecho: el jueves, merluza en salsa.', actionTaken: true, usage: EMPTY_USAGE })) }, [question])
    await processInbound(msg({ text: 'sí' }), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: `Hecho: el jueves, merluza en salsa.\n\n${notice}` }])
    expect(t.noteCap).toHaveBeenCalledOnce()
    // Only once: the next one (even answering another question) is the cap.
    await processInbound(msg({ text: 'y el viernes también' }), t.deps)
    expect(t.deps.chat).toHaveBeenCalledOnce()
    expect(t.sent).toHaveLength(1)
  })

  it('sin la marca del mes (Telegram, o no se sabe), el aviso va como antes', async () => {
    const t = setup({ budgetExceeded: true })
    await processInbound(msg(), t.deps)
    await processInbound(msg(), t.deps)
    expect(t.sent).toEqual([{ type: 'text', text: capNoticeWhatsApp(5000, WEB) }, { type: 'text', text: capNoticeWhatsApp(5000, WEB) }])
  })
})

describe('2026-11-26: a PDF that is not the school menu goes to Mimo (the nutritionist\'s diet)', () => {
  const pdf = (text: string | null) => msg({ kind: 'document', text, mediaId: 'PDF1', mimeType: 'application/pdf', rawType: 'document' })
  const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj')
  const withPdf = (t: ReturnType<typeof setup>) => {
    t.deps.client.downloadMedia = async () => ({ buffer: PDF_BYTES, mimeType: 'application/pdf' })
    return t
  }

  it('no caption and not a school menu: Mimo reads it as a document, with a default line; history keeps «[Adjunto]»', async () => {
    const readSchoolMenu = vi.fn(async () => {
      throw new NotASchoolMenuError()
    })
    const t = withPdf(setup({ extra: { readSchoolMenu } }))
    t.chat.mockImplementationOnce(async () => ({ message: 'He apuntado lo que puedo de la dieta de tu nutricionista.', usage: EMPTY_USAGE }))
    await processInbound(pdf(null), t.deps)
    expect(readSchoolMenu).toHaveBeenCalledOnce()
    expect(t.chat).toHaveBeenCalledOnce()
    expect(t.chat.mock.calls[0][1]).toBe('Te mando este archivo.')
    expect((t.chat.mock.calls[0][3] as any).images).toEqual([{ mediaType: 'application/pdf', data: PDF_BYTES.toString('base64') }])
    expect(t.inboundUpdates.at(-1)).toMatchObject({ status: 'processed', body: '[Adjunto]' })
    expect(t.sent.map((m) => m.text)).toEqual(['He apuntado lo que puedo de la dieta de tu nutricionista.'])
    expect(t.sent.map((m) => m.text)).not.toContain(COPY.unsupported)
  })

  it('a caption about the diet: straight to Mimo, without reading it as the school menu', async () => {
    const readSchoolMenu = vi.fn()
    const t = withPdf(setup({ extra: { readSchoolMenu } }))
    await processInbound(pdf('Esta es la dieta de mi nutricionista'), t.deps)
    expect(readSchoolMenu).not.toHaveBeenCalled()
    expect(t.chat.mock.calls[0][1]).toBe('Esta es la dieta de mi nutricionista')
    expect((t.chat.mock.calls[0][3] as any).images[0].mediaType).toBe('application/pdf')
    expect(t.inboundUpdates.at(-1)).toMatchObject({ body: '[Adjunto] Esta es la dieta de mi nutricionista' })
  })

  it('the school menu still wins when it is one (no caption needed), and Mimo is not called', async () => {
    const readSchoolMenu = vi.fn(async () => [{ date: '2026-12-01', dish: 'Lentejas', group: 'legumbre' as const }])
    const t = withPdf(setup({ extra: { readSchoolMenu } }))
    await processInbound(pdf(null), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent.at(-1)?.text).toMatch(/^He apuntado el menú del cole \(1 día\)/)
  })

  it('«menú del cole» that turns out not to be one: the school menu answer, as before, not Mimo', async () => {
    const readSchoolMenu = vi.fn(async () => {
      throw new NotASchoolMenuError()
    })
    const t = withPdf(setup({ extra: { readSchoolMenu } }))
    await processInbound(pdf('el menú del cole de diciembre'), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent.map((m) => m.text)).toContain(COPY.schoolMenuNotFound)
  })

  it('a PDF too big to read: said in Spanish, no Mimo', async () => {
    const t = setup()
    t.deps.client.downloadMedia = async () => ({ buffer: Buffer.from('%PDF-1.4\n' + '<< /Type /Page >>\n'.repeat(101)), mimeType: 'application/pdf' })
    await processInbound(pdf('la dieta'), t.deps)
    expect(t.chat).not.toHaveBeenCalled()
    expect(t.sent.map((m) => m.text).join(' ')).toMatch(/demasiado grande/)
  })

  it('a photo «la dieta de mi nutricionista» is not imported as a recipe: Mimo looks at it', async () => {
    const importRecipeFromImage = vi.fn()
    const t = setup({ importRecipeFromImage })
    await processInbound(msg({ kind: 'image', text: 'la dieta de mi nutricionista', mediaId: 'IMG9', mimeType: 'image/jpeg' }), t.deps)
    expect(importRecipeFromImage).not.toHaveBeenCalled()
    expect((t.chat.mock.calls[0][3] as any).images).toHaveLength(1)
  })
})

describe('processInbound — PRO-1435: an aviso answered while paused by silence', () => {
  const tap = (replyId: string, text: string) => msg({ kind: 'interactive', text, replyId, rawType: 'interactive' })
  const ago = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000)
  const sentAt = ago(1)
  // 3 avisos unanswered, then «¿Te sigo avisando?» and a check-in: every aviso waits.
  const pausedRows = (): Array<ActivityRow & { wamid?: string | null }> => [
    { direction: 'out', kind: 'cooking_reminder', status: 'sent', createdAt: ago(96) },
    { direction: 'out', kind: 'dinner_checkin', status: 'sent', createdAt: ago(72) },
    { direction: 'out', kind: 'shopping_reminder', status: 'sent', createdAt: ago(48) },
    { direction: 'out', kind: PAUSE_ASK_KIND, status: 'sent', createdAt: ago(24) },
    { direction: 'out', kind: 'dinner_checkin', status: 'sent', createdAt: sentAt },
  ]
  // The webhook stores the inbound row before processing it (routes/whatsapp.ts).
  const received = (rows: Array<ActivityRow & { wamid?: string | null }>) => [...rows, { wamid: 'wamid.in', direction: 'in', kind: 'interactive', status: 'received', createdAt: NOW }]

  it('a dinner rating button lifts the pause and the reply says so in one line', async () => {
    const rows = pausedRows()
    expect(avisoPauseState(rows, null, NOW)).toBe('paused')
    const activity = received(rows)
    const recordDinnerCheckin = vi.fn(async () => ({ name: 'Merluza en salsa' }))
    const t = setup({
      outboundKinds: new Map([['dinner_checkin', sentAt]]),
      recordDinnerCheckin,
      extra: { avisosWerePaused: async (_phone, wamid) => avisosPausedBefore(activity, wamid) },
    })
    await processInbound(tap('checkin:yes:5', 'Sí, ¡a repetir!'), t.deps)
    expect(recordDinnerCheckin).toHaveBeenCalledWith('user-1', { cooked: true, rating: 5 }, sentAt)
    expect(t.chat).not.toHaveBeenCalled()
    expect(avisoPauseState(activity, null, NOW)).toBe('send')
    expect(t.sent).toEqual([
      { type: 'text', text: 'Apuntada la cena: *Merluza en salsa*, y que es para repetir.\nComo me has contestado, vuelvo a mandarte mis avisos.' },
    ])
  })

  it('«Lo hago» while paused says it too; without a pause, no line', async () => {
    const paused = setup({ extra: { avisosWerePaused: async (_p, wamid) => avisosPausedBefore(received(pausedRows()), wamid) } })
    await processInbound(tap('cooking:ok', 'Lo hago'), paused.deps)
    expect(paused.sent).toEqual([{ type: 'text', text: '¡Genial! Que salga rica la cena.\nComo me has contestado, vuelvo a mandarte mis avisos.' }])

    const answered = [...pausedRows(), { wamid: 'wamid.before', direction: 'in', kind: 'text', status: 'processed', createdAt: ago(12) }]
    const active = setup({ extra: { avisosWerePaused: async (_p, wamid) => avisosPausedBefore(received(answered), wamid) } })
    await processInbound(tap('cooking:ok', 'Lo hago'), active.deps)
    expect(active.sent).toEqual([{ type: 'text', text: '¡Genial! Que salga rica la cena.' }])
  })
})

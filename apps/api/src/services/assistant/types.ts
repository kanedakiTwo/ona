export interface SkillDefinition {
  name: string
  description: string // Spanish - Claude reads this to decide when to use the tool
  parameters: Record<string, any> // JSON Schema for Anthropic tool input_schema
  handler: (params: any, ctx: SkillContext) => Promise<SkillResult>
}

export interface SkillContext {
  userId: string
  db: any
  /**
   * The app's own REST API, called as this user (see appApi.ts). Skills built
   * on it get exactly the UI's behaviour and permissions. Tests inject a fake.
   */
  api?: import('./appApi.js').AppApi
  /**
   * Where the conversation happens. On `whatsapp` health data (allergies,
   * intolerances, restrictions, physical data) is never stored (Meta's terms
   * 4.2, LEG-03, PRO-24): the skills point to the web profile instead.
   */
  channel?: import('./systemPrompt.js').AssistantMode
  /** PRO-313: the chat app the `whatsapp` mode runs in (Telegram); only the usage events read it (PRO-1022). */
  surface?: import('./systemPrompt.js').ChatSurface
  /**
   * PRO-1298: when the person sent this turn's message (WhatsApp: Meta's
   * timestamp, so a message queued behind a slow turn keeps its own time).
   * A menu made after it means the message asked for the menu it already got.
   */
  requestedAt?: Date
  /**
   * PRO-1298: the turn is a tapped button (WhatsApp): its title and the
   * message it answered. A button never makes a whole week unless one of
   * them asks for it.
   */
  button?: { title: string; asked?: string | null }
  /**
   * PRO-1381: what the person said this turn and in the turns before (their
   * messages only), so a minor's name they gave never reaches the memory or
   * the ficha (`aliasMinorNames`).
   */
  said?: string
}

export interface SkillResult {
  data: any
  summary: string // Natural language for Claude to incorporate
  uiHint?:
    | 'text'
    | 'menu'
    | 'recipe'
    | 'shopping_list'
    | 'nutrition'
    | 'confirmation'
    | 'cooking_navigate'
    | 'cooking_timer'
    | 'cooking_step'
}

export interface AssistantResponse {
  message: string
  skillUsed?: string
  data?: any
  uiHint?: string
  actionTaken?: boolean
  /** Every skill run this turn, in order (for logs and the daily review). */
  toolsUsed?: string[]
  /**
   * Signals for the daily review (no longer corrective rounds since
   * 2026-10-12): unverified_claim | truncated | refusal | health_talk (PRO-62).
   */
  corrections?: string[]
  /** What each tool got and returned this turn (history + daily review). */
  toolTrace?: ToolTrace[]
  /** An offer line went at the end of this reply (PRO-262 / PRO-164 invites, PRO-285 leftovers question): no other offer line this turn (PRO-248). */
  offerAdded?: boolean
  /**
   * 19-nov: a survey (PRO-285 leftovers, PRO-334 Sean Ellis) due this turn,
   * sent by WhatsApp as a message of its own after the reply — never stuck to
   * it nor under another question's buttons.
   */
  survey?: string
}

export interface ToolTrace {
  name: string
  /** Tool input as compact JSON, bounded. */
  input: string
  /** What the tool told the model, bounded. */
  summary: string
  error?: boolean
  /** 21-nov: the tool said it changed nothing (`data.replaced === false`, e.g. the week already had a menu). */
  unchanged?: boolean
  /** PRO-1298: how long the tool took, in ms (the menu's wait in /admin/usage). */
  ms?: number
  /** PRO-1330: the model round (1, 2…) that asked for it; tools of one round go together. */
  round?: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

"use client"

/**
 * «La pizarra de la cocina» (landing, chapter 04; specs/design-system.md):
 * a real week of seven dinners from the catalogue (photo, name, minutes of
 * work), fish and pulses marked, and up to six notes as if written by hand
 * (pale green strokes on the dark green, cream text) that draw themselves
 * one by one as you scroll. On a phone the week is a list and each note sits
 * by its dish with a short arrow.
 *
 * Every note is something the product does: weekly rules («los miércoles,
 * una crema»), the work-time cap of 20 minutes, fewer people some days, the
 * household's own dishes from the sign-up and the ones they asked to try.
 * The dishes and minutes are the catalogue's (active time) as of 2026-12-15.
 */

import { useRef } from "react"
import Link from "next/link"
import { motion, useInView, useReducedMotion } from "motion/react"

const CATALOGUE_PHOTO = "https://ona-api-production.up.railway.app/images/recipes"
const STROKE = "#95D5B2"

type Mark = "Pescado" | "Legumbre"

interface Dinner {
  day: string
  name: string
  /** Minutes of work (the recipe's active time). */
  min: number
  img: string
  mark?: Mark
  /** Diners when fewer than usual. */
  diners?: number
  /** The note beside the dish on a phone. */
  note?: string
}

export const WEEK: Dinner[] = [
  {
    day: "Lunes",
    name: "Pechugas de pollo a la plancha con ajitos",
    min: 14,
    img: `${CATALOGUE_PHOTO}/798427bb-68a1-400c-8bd2-5fc525b735d9.jpg`,
    note: "este ya lo hacíais: nos lo dijiste al empezar",
  },
  {
    day: "Martes",
    name: "Merluza en salsa verde con guisantes",
    min: 14,
    img: `${CATALOGUE_PHOTO}/865101f8-ddbf-4f3a-b69f-5ffb5c0065a4.jpg`,
    mark: "Pescado",
    diners: 2,
    note: "martes y jueves cenáis solo dos",
  },
  {
    day: "Miércoles",
    name: "Crema de calabacín",
    min: 8,
    img: `${CATALOGUE_PHOTO}/97aaa08f-5c7b-4e5b-a9ad-81435cc603c6.jpg`,
    note: "los miércoles, siempre una crema",
  },
  {
    day: "Jueves",
    name: "Garbanzos con espinacas",
    min: 10,
    img: "/images/recipes/garbanzos-con-espinacas.jpg",
    mark: "Legumbre",
    diners: 2,
  },
  {
    day: "Viernes",
    name: "Tortilla francesa",
    min: 12,
    img: `${CATALOGUE_PHOTO}/265954cf-a4bb-4a29-951d-39d8c9d9362a.jpg`,
  },
  {
    day: "Sábado",
    name: "Fajitas de pollo",
    min: 12,
    img: `${CATALOGUE_PHOTO}/44eca33b-8b18-4a66-b5b9-2af977990102.jpg`,
    note: "este dijiste que te apetecía probarlo",
  },
  {
    day: "Domingo",
    name: "Salmón en papillote con verduras",
    min: 12,
    img: `${CATALOGUE_PHOTO}/b54cdadd-b11f-4a6f-9852-229c5f1dd810.jpg`,
    mark: "Pescado",
  },
]

export const WORK_NOTE = "ninguno pasa de 20 minutos de trabajo"

export const PROMISES = ["No pensar la cena", "Menos tiempo", "Sano y variado", "Tirar menos", "Recetas a vuestra medida"]

/* Hand-drawn arrows, 64×44. Each is a curve plus a two-stroke head. */
const ARROWS = {
  downLeft: ["M54 4 C 50 20, 36 30, 12 38", "M12 38 L 20 30", "M12 38 L 23 40"],
  downRight: ["M10 4 C 14 20, 28 30, 52 38", "M52 38 L 44 30", "M52 38 L 41 40"],
  down: ["M30 2 C 24 14, 36 26, 32 40", "M32 40 L 25 33", "M32 40 L 38 34"],
  up: ["M32 42 C 38 30, 26 18, 32 4", "M32 4 L 25 11", "M32 4 L 38 11"],
  upLeft: ["M54 40 C 48 26, 34 14, 12 6", "M12 6 L 22 4", "M12 6 L 18 15"],
  /** Phone: a short hook from the note back up to its dish. */
  hook: ["M22 30 C 10 28, 6 20, 8 6", "M8 6 L 3 13", "M8 6 L 14 12"],
} as const

type ArrowKind = keyof typeof ARROWS

function Arrow({ kind, show, delay, reduced, className }: { kind: ArrowKind; show: boolean; delay: number; reduced: boolean; className?: string }) {
  const viewBox = kind === "hook" ? "0 0 28 34" : "0 0 64 44"
  return (
    <svg viewBox={viewBox} className={className} fill="none" aria-hidden>
      {ARROWS[kind].map((d, i) => (
        <motion.path
          key={i}
          d={d}
          stroke={STROKE}
          strokeWidth={2}
          strokeLinecap="round"
          initial={reduced ? false : { pathLength: 0, opacity: 0 }}
          animate={show || reduced ? { pathLength: 1, opacity: 1 } : undefined}
          transition={{ delay: delay + (i === 0 ? 0 : 0.45), duration: i === 0 ? 0.5 : 0.15, ease: "easeOut" }}
        />
      ))}
    </svg>
  )
}

function NoteText({ children, show, delay, reduced, className }: { children: React.ReactNode; show: boolean; delay: number; reduced: boolean; className?: string }) {
  return (
    <motion.p
      className={`font-italic text-xl italic leading-tight text-[#FAF6EE] ${className ?? ""}`}
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={show || reduced ? { opacity: 1, y: 0 } : undefined}
      transition={{ delay: delay + 0.3, duration: 0.5 }}
      data-testid="week-note"
    >
      {children}
    </motion.p>
  )
}

/** Desktop notes: where each sits on the 7-column grid and which way its arrows point. */
const DESK_TOP = [
  { order: 0, text: WEEK[0].note!, col: "col-start-1 col-span-2", align: "items-start", arrows: [{ kind: "down" as ArrowKind, cls: "ml-6" }] },
  { order: 1, text: WEEK[1].note!, col: "col-start-2 col-span-3", align: "items-center", arrows: [{ kind: "downLeft" as ArrowKind, cls: "" }, { kind: "downRight" as ArrowKind, cls: "" }] },
  { order: 3, text: WEEK[5].note!, col: "col-start-5 col-span-3", align: "items-center", arrows: [{ kind: "down" as ArrowKind, cls: "" }] },
]
const DESK_BOTTOM = [
  { order: 2, text: WEEK[2].note!, col: "col-start-2 col-span-3", align: "items-center", arrows: [{ kind: "up" as ArrowKind, cls: "" }] },
  { order: 4, text: WORK_NOTE, col: "col-start-5 col-span-3", align: "items-center", arrows: [{ kind: "upLeft" as ArrowKind, cls: "" }] },
]

export default function WeekBoard() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.25 })
  const reduced = useReducedMotion() ?? false
  const step = 0.7

  return (
    <section ref={ref} className="bg-[#1B4332] py-24 text-[#FAF6EE] md:py-32" data-testid="week-board">
      <div className="public-container">
        <div className="mb-12 grid grid-cols-1 items-end gap-6 md:mb-16 md:grid-cols-12">
          <div className="md:col-span-7">
            <div className="text-eyebrow mb-4 text-[#95D5B2]!">Capítulo 04 · Una semana de verdad</div>
            <h2 className="text-editorial-lg text-[#FAF6EE]">
              Una pechuga a la plancha también <span className="font-italic italic text-[#95D5B2]">cuenta</span>.
            </h2>
          </div>
          <div className="md:col-span-4 md:col-start-9">
            <p className="text-base leading-relaxed text-[#FAF6EE]/80">
              Así es una semana con Mimoia: siete cenas del recetario, sencillas y de las que ya se hacen en casa.
            </p>
          </div>
        </div>

        {/* Phone: the week as a list, each note by its dish. */}
        <div className="md:hidden">
          <div className="mb-4 flex items-end justify-end gap-1">
            <NoteText show={inView} delay={0} reduced={reduced} className="text-right">
              {WORK_NOTE}
            </NoteText>
            <Arrow kind="down" show={inView} delay={0} reduced={reduced} className="h-9 w-12 flex-none" />
          </div>
          <ol className="divide-y divide-[#FAF6EE]/15 border-y border-[#FAF6EE]/15">
            {WEEK.map((d, i) => (
              <li key={d.day} className="py-4" data-testid="week-day">
                <div className="flex items-center gap-4">
                  <img src={d.img} alt="" loading="lazy" className="h-[72px] w-[72px] flex-none rounded-xl object-cover" />
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-[0.2em] text-[#95D5B2]">{d.day}</div>
                    <div className="font-display text-[17px] leading-snug">{d.name}</div>
                    <DishMeta d={d} />
                  </div>
                </div>
                {d.note && (
                  <div className="ml-[60px] mt-1 flex items-start gap-1">
                    <Arrow kind="hook" show={inView} delay={(i + 1) * 0.35} reduced={reduced} className="h-8 w-7 flex-none" />
                    <NoteText show={inView} delay={(i + 1) * 0.35} reduced={reduced} className="pt-3 text-lg">
                      {d.note}
                    </NoteText>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>

        {/* Desktop: the board, notes above and below their days. */}
        <div className="hidden md:block">
          <div className="grid grid-cols-7 gap-x-4">
            {DESK_TOP.map((n) => (
              <div key={n.text} className={`${n.col} flex flex-col ${n.align} pb-2`}>
                <NoteText show={inView} delay={n.order * step} reduced={reduced} className="max-w-[16rem] text-center">
                  {n.text}
                </NoteText>
                <div className="flex w-full justify-around">
                  {n.arrows.map((a, k) => (
                    <Arrow key={k} kind={a.kind} show={inView} delay={n.order * step} reduced={reduced} className={`h-11 w-16 ${a.cls}`} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <ol className="grid grid-cols-7 gap-x-4">
            {WEEK.map((d) => (
              <li key={d.day} data-testid="week-day-desk">
                <div className="text-[10px] uppercase tracking-[0.2em] text-[#95D5B2]">{d.day}</div>
                <img src={d.img} alt="" loading="lazy" className="mt-2 aspect-square w-full rounded-2xl object-cover" />
                <div className="mt-3 font-display text-base leading-snug">{d.name}</div>
                <DishMeta d={d} />
              </li>
            ))}
          </ol>
          <div className="grid grid-cols-7 gap-x-4 pt-2">
            {DESK_BOTTOM.map((n) => (
              <div key={n.text} className={`${n.col} flex flex-col ${n.align}`}>
                <div className="flex w-full justify-around">
                  {n.arrows.map((a, k) => (
                    <Arrow key={k} kind={a.kind} show={inView} delay={n.order * step} reduced={reduced} className="h-11 w-16" />
                  ))}
                </div>
                <NoteText show={inView} delay={n.order * step} reduced={reduced} className="max-w-[16rem] text-center">
                  {n.text}
                </NoteText>
              </div>
            ))}
          </div>
        </div>

        <p
          className="mt-14 border-t border-[#FAF6EE]/20 pt-8 text-center font-display text-lg leading-relaxed text-[#FAF6EE] md:text-xl"
          data-testid="week-promises"
        >
          {PROMISES.map((p, i) => (
            <span key={p}>
              {i > 0 && (
                <>
                  {" "}
                  <span className="px-1 text-[#95D5B2]">·</span>{" "}
                </>
              )}
              <span className="whitespace-nowrap">{p}</span>
            </span>
          ))}
          {/* Legal (2026-11-08): with paid plans, what each includes is one click away. */}
          <span className="block pt-3 font-body text-xs text-[#FAF6EE]/70">
            <Link href="/como-funciona#precios" className="underline underline-offset-2 hover:text-[#95D5B2]" data-testid="week-plans-link">
              Ver qué incluye cada plan
            </Link>
          </span>
        </p>
      </div>
    </section>
  )
}

function DishMeta({ d }: { d: Dinner }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#FAF6EE]/70">
      <span>{d.min} min</span>
      {d.diners && <span>· para {d.diners}</span>}
      {d.mark && (
        <span className="rounded-full border border-[#95D5B2]/60 px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#95D5B2]">
          {d.mark}
        </span>
      )}
    </div>
  )
}

"use client"

/**
 * «La semana de Mimo en seis mensajes»: the landing's hero photo slot as
 * Instagram-like stories (specs/design-system.md → landing). Photos and text
 * live in code (no video): light, easy to change and, later, to translate.
 *
 * - Six bars on top; the active one fills in STORY_MS and the next message
 *   comes on its own, looping.
 * - A tap on the frame pauses (and a second one goes on); a bar jumps to its
 *   message and pauses there.
 * - Reduced motion: nothing moves by itself; a tap shows the next message.
 *
 * The first message is the hero's «foto grande»: the crema de calabaza with
 * «Esta noche cenáis: Crema de calabaza · Mañana: Tortilla de patatas».
 * PHOTOS: messages 2 and 3 have their own vertical 4:5 photos in
 * /public/landing (AI-generated, 2026-12-16); the rest are still catalogue
 * placeholders (landscape, cropped to 4:5): swap each `img` when its own exists.
 */

import { useState } from "react"
import { useReducedMotion } from "motion/react"
import { MimoAvatar } from "@/components/brand/Mimoia"

export const STORY_MS = 4000

const CATALOGUE_PHOTO = "https://ona-api-production.up.railway.app/images/recipes"

type Card =
  | { kind: "rotulo" }
  | { kind: "list"; lines: string[] }
  | { kind: "swap"; day: string; from: string; to: string }

interface Story {
  day: string
  img: string
  alt: string
  /** Where the plate sits in the landscape photo once cropped to 4:5. */
  position?: string
  user?: string
  mimo: string
  card?: Card
}

export const STORIES: Story[] = [
  {
    day: "Jueves",
    img: "/images/recipes/crema-de-calabaza.jpg",
    alt: "Un cuenco de crema de calabaza",
    position: "50% 55%",
    mimo: "Ya tienes pensada la semana que viene.",
    card: { kind: "rotulo" },
  },
  {
    day: "Sábado",
    img: "/landing/compra-verduras.jpg",
    alt: "Verduras frescas en la frutería del barrio",
    mimo: "Aquí tienes la compra de la semana, por pasillos.",
    card: { kind: "list", lines: ["Calabaza · 1 kg", "Contramuslos de pollo · 8", "Bacalao desalado · 400 g", "Huevos · 1 docena"] },
  },
  {
    day: "Lunes",
    img: "/landing/pollo-guisado.jpg",
    alt: "Contramuslos de pollo guisados",
    mimo: "Saca el pollo del congelador para esta noche.",
  },
  {
    day: "Martes",
    // Legal (2026-12-15): the swap must have no egg at all — the catalogue's «Bacalao con
    // tomate» is covered with mayonnaise; «Merluza a la gallega» has none (checked in production).
    img: `${CATALOGUE_PHOTO}/36b4f962-56ae-4532-bdd0-60affb280daf.jpg`,
    alt: "Merluza a la gallega",
    user: "Lucas es alérgico al huevo.",
    mimo: "Apuntado, y cambiado el plato.",
    card: { kind: "swap", day: "Viernes", from: "Tortilla de patatas", to: "Merluza a la gallega" },
  },
  {
    day: "Miércoles",
    img: "/images/recipes/crema-de-calabacin.jpg",
    alt: "Crema de calabacín",
    user: "Quiero una crema todos los jueves.",
    mimo: "Hecho: todos los jueves, una crema.",
  },
  {
    day: "Domingo",
    img: "/images/recipes/albondigas-en-salsa-espanola.jpg",
    alt: "Albóndigas en salsa",
    user: "Te paso la receta de albóndigas de mi madre.",
    mimo: "Tu receta ya está en tu recetario.",
  },
]

export default function HeroStories() {
  const reduced = useReducedMotion() ?? false
  const [active, setActive] = useState(0)
  const [paused, setPaused] = useState(false)
  const playing = !paused && !reduced

  const next = () => setActive((i) => (i + 1) % STORIES.length)

  function onTap() {
    if (reduced) next()
    else setPaused((p) => !p)
  }

  function jump(i: number) {
    setActive(i)
    setPaused(true)
  }

  return (
    <div
      className="relative aspect-[4/5] overflow-hidden rounded-[28px] bg-[#1A1612] text-[#1A1612]"
      data-testid="hero-pase"
      data-active={active}
      data-paused={playing ? "false" : "true"}
      role="region"
      aria-roledescription="pase de mensajes"
      aria-label="La semana de Mimo en seis mensajes"
    >
      {STORIES.map((s, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={s.img}
          src={s.img}
          alt={i === active ? s.alt : ""}
          aria-hidden={i !== active}
          loading={i === 0 ? "eager" : "lazy"}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${i === active ? "opacity-100" : "opacity-0"}`}
          style={{ objectPosition: s.position ?? "50% 50%" }}
        />
      ))}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#1A1612]/55 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-[#1A1612]/70 via-[#1A1612]/25 to-transparent" />

      {/* The whole frame is the pause button; bars sit above it. */}
      <button
        type="button"
        onClick={onTap}
        className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[#FAF6EE]"
        aria-label={reduced ? "Siguiente mensaje" : playing ? "Pausar" : "Seguir"}
        data-testid="hero-pase-tap"
      />

      <div className="absolute inset-x-0 top-0 z-20 px-4 pt-3">
        <div className="flex gap-1">
          {STORIES.map((s, i) => (
            <button
              key={i}
              type="button"
              onClick={() => jump(i)}
              className="flex-1 py-2"
              aria-label={`Mensaje ${i + 1} de ${STORIES.length}`}
              aria-current={i === active ? "step" : undefined}
            >
              <span className="block h-[3px] overflow-hidden rounded-full bg-[#FAF6EE]/35">
                {i < active || (i === active && reduced) ? (
                  <span className="block h-full w-full rounded-full bg-[#FAF6EE]" />
                ) : i === active ? (
                  <span
                    key={`fill-${active}`}
                    className="story-fill block h-full rounded-full bg-[#FAF6EE]"
                    style={{ animationDuration: `${STORY_MS}ms`, animationPlayState: playing ? "running" : "paused" }}
                    onAnimationEnd={() => {
                      // Under reduced motion the global CSS ends every animation at once.
                      if (playing && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) next()
                    }}
                  />
                ) : null}
              </span>
            </button>
          ))}
        </div>
        <div className="pointer-events-none mt-1 flex items-center gap-2 text-[#FAF6EE]">
          <MimoAvatar size={28} />
          <span className="text-sm font-semibold">Mimo</span>
          <span className="text-sm text-[#FAF6EE]/75">· {STORIES[active].day}</span>
          {!playing && !reduced && (
            <span className="ml-auto rounded-full bg-[#1A1612]/50 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em]">
              En pausa
            </span>
          )}
        </div>
      </div>

      <StoryBody story={STORIES[active]} key={active} />
    </div>
  )
}

function StoryBody({ story }: { story: Story }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 p-4 md:p-5" data-testid="hero-pase-body">
      {story.user && (
        <p className="ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-[#D8F3DC] px-3.5 py-2 text-sm leading-snug">
          {story.user}
        </p>
      )}
      <p
        className="mr-auto max-w-[85%] rounded-2xl rounded-bl-md bg-[#FFFEFA] px-3.5 py-2 text-[15px] font-medium leading-snug"
        data-testid="hero-pase-mimo"
      >
        {story.mimo}
      </p>
      {story.card?.kind === "rotulo" && (
        <p className="rounded-2xl bg-[#FAF6EE]/95 px-4 py-3 leading-snug" data-testid="hero-rotulo">
          <span className="block text-[9px] uppercase tracking-[0.2em] text-[#6E655B]">Esta noche cenáis:</span>{" "}
          <span className="font-display text-base">Crema de calabaza</span>{" "}
          <span className="text-sm text-[#4A4239]">· Mañana: Tortilla de patatas</span>
        </p>
      )}
      {story.card?.kind === "list" && (
        <ul className="rounded-2xl bg-[#FAF6EE]/95 px-4 py-3 text-sm">
          {story.card.lines.map((l) => (
            <li key={l} className="flex items-center gap-2 py-0.5">
              <span className="h-3.5 w-3.5 flex-none rounded-[4px] border border-[#7A7066]" />
              {l}
            </li>
          ))}
        </ul>
      )}
      {story.card?.kind === "swap" && (
        <p className="rounded-2xl bg-[#FAF6EE]/95 px-4 py-3 text-sm leading-snug">
          <span className="block text-[9px] uppercase tracking-[0.2em] text-[#6E655B]">{story.card.day}</span>
          <span className="text-[#7A7066] line-through">{story.card.from}</span>
          {" → "}
          <span className="font-display text-base">{story.card.to}</span>
        </p>
      )}
    </div>
  )
}

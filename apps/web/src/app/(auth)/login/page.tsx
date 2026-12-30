"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { campaignCodeFromLocation, householdInviteTokenFromNext, nextFromLocation, useNextSuffix } from "@/lib/safeNext"
import { landingAfterLogin, reviewerHome } from "@/lib/mesa"
import { ArrowRight } from "lucide-react"
import { Accent, AUTH_PILL, AuthError, AuthField, AuthFooterLink, AuthHeading, AuthShell } from "@/components/auth/AuthShell"
import { RequiredNote } from "@/components/FieldLabel"
import { useAuth } from "@/lib/auth"
import { GoogleSignIn } from "@/components/auth/GoogleSignIn"
import { signupAttributionForRegister } from "@/lib/signupAttribution"
import { loginErrorMessage } from "@/lib/loginErrors"

const HERO_IMG = "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1200&q=85&auto=format&fit=crop"

export default function LoginPage() {
  const { login } = useAuth()
  const router = useRouter()

  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const nextSuffix = useNextSuffix()
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)
    try {
      const role = (await login(username, password))?.role
      router.push(landingAfterLogin(nextFromLocation(), role))
    } catch (err) {
      setError(loginErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthShell
      image={HERO_IMG}
      backHref="/"
      caption={{ eyebrow: "Mimoia", title: <>Bienvenida <Accent>a la mesa</Accent>.</> }}
      footer={
        <>
          <span>¿Aún no tienes cuenta?</span>
          <AuthFooterLink href={`/register${nextSuffix}`}>Crear cuenta gratis →</AuthFooterLink>
        </>
      }
    >
      <AuthHeading
        eyebrow="Acceso"
        title={
          <>
            Hola de <Accent>nuevo</Accent>.
          </>
        }
        lead="Entra a tu cuenta y sigue cocinando con criterio."
      />

      {/* PRO-1503: an account with that Google email signs in; a new one is created (from here too). */}
      <GoogleSignIn
        context="signin"
        extra={() => {
          const next = nextFromLocation()
          return {
            inviteCode: campaignCodeFromLocation(),
            householdInviteToken: householdInviteTokenFromNext(next),
            ...signupAttributionForRegister(),
          }
        }}
        onDone={({ created, role }) =>
          router.push(
            created
              ? (nextFromLocation() ?? reviewerHome(role) ?? "/onboarding")
              : landingAfterLogin(nextFromLocation(), role),
          )
        }
      />

      <form onSubmit={handleSubmit} className="mt-7 flex flex-col gap-5">
        {error && <AuthError>{error}</AuthError>}

        <AuthField label="Usuario o email" value={username} onChange={setUsername} autoFocus autoComplete="username" />

        <AuthField
          label="Contraseña"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />

        <Link href="/recuperar" className="-mt-2 self-end text-[13px] text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          ¿Has olvidado la contraseña?
        </Link>

        <RequiredNote className="-mt-2" />

        <button type="submit" disabled={isSubmitting || !username || !password} className={AUTH_PILL}>
          {isSubmitting ? "Entrando..." : "Entrar"}
          <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" aria-hidden />
        </button>
      </form>
    </AuthShell>
  )
}

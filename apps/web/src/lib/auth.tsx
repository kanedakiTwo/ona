"use client"

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react"
import { api } from "@/lib/api"
import { clearSessionData } from "@/lib/pwa/sessionData"
import type { SignupAttribution } from "@/lib/signupAttribution"

import type { Role } from "@ona/shared"

interface User {
  id: string
  username: string
  email: string
  /** Authorization role. Server is source of truth; this is decoration for navbar gating. */
  role: Role
  /** ISO string set by the admin. While non-null, login is rejected. */
  suspendedAt?: string | null
  onboardingDone: boolean
  [key: string]: any
}

interface AuthState {
  token: string | null
  user: User | null
  isLoading: boolean
  /** Resolves to the signed-in account (its role picks where to land). */
  login: (username: string, password: string) => Promise<User>
  register: (
    username: string,
    email: string,
    password: string,
    ageConfirmed: boolean,
    invite?: { inviteCode?: string; householdInviteToken?: string; waitlistToken?: string; newsletterOptIn?: boolean } & SignupAttribution,
  ) => Promise<User>
  /**
   * «Continuar con Google» (PRO-1503): the ID token from Google Identity
   * Services. `needs_signup`: no account with that Google account or email
   * yet; send it again with `ageConfirmed: true` to create it.
   */
  signInWithGoogle: (credential: string, extra?: GoogleSignInExtra) => Promise<GoogleSignInResult>
  logout: () => void
  updateUser: (updates: Partial<User>) => void
}

export type GoogleSignInExtra = {
  ageConfirmed?: boolean
  newsletterOptIn?: boolean
  inviteCode?: string
  householdInviteToken?: string
  waitlistToken?: string
} & SignupAttribution

export type GoogleSignInResult =
  | { status: "signed_in" | "created"; user: User }
  | { status: "needs_signup"; email: string }

const AuthContext = createContext<AuthState | undefined>(undefined)

interface AuthResponse {
  token: string
  user: User
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const storedToken = localStorage.getItem("ona_token")
    const storedUser = localStorage.getItem("ona_user")

    if (storedToken && storedUser) {
      setToken(storedToken)
      try {
        const parsed = JSON.parse(storedUser)
        // Backfill `role` for users whose cached payload predates the field.
        if (!parsed.role) parsed.role = 'user'
        setUser(parsed)
      } catch {
        localStorage.removeItem("ona_token")
        localStorage.removeItem("ona_user")
      }
    }

    setIsLoading(false)
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    const data = await api.post<AuthResponse>("/login", { username, password })
    await clearSessionData()
    localStorage.setItem("ona_token", data.token)
    localStorage.setItem("ona_user", JSON.stringify(data.user))
    setToken(data.token)
    setUser(data.user)
    return data.user
  }, [])

  const register = useCallback(
    async (
      username: string,
      email: string,
      password: string,
      ageConfirmed: boolean,
      invite?: { inviteCode?: string; householdInviteToken?: string; waitlistToken?: string; newsletterOptIn?: boolean } & SignupAttribution,
    ) => {
      const data = await api.post<AuthResponse>("/register", {
        username,
        email,
        password,
        ageConfirmed,
        ...invite,
      })
      await clearSessionData()
      localStorage.setItem("ona_token", data.token)
      localStorage.setItem("ona_user", JSON.stringify(data.user))
      setToken(data.token)
      setUser(data.user)
      return data.user
    },
    []
  )

  const signInWithGoogle = useCallback(async (credential: string, extra?: GoogleSignInExtra): Promise<GoogleSignInResult> => {
    const data = await api.post<
      | ({ status: "signed_in" | "created" } & AuthResponse)
      | { status: "needs_signup"; email: string }
    >("/auth/google", { credential, ...extra })
    if (data.status === "needs_signup") return data
    await clearSessionData()
    localStorage.setItem("ona_token", data.token)
    localStorage.setItem("ona_user", JSON.stringify(data.user))
    setToken(data.token)
    setUser(data.user)
    return { status: data.status, user: data.user }
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem("ona_token")
    localStorage.removeItem("ona_user")
    setToken(null)
    setUser(null)
    // Send the user to the landing — soft-routing via Next would keep the
    // auth-gated page mounted (the navbar already disappears when token is
    // null, but the page itself can read stale data before React re-renders).
    // A hard nav guarantees a clean slate.
    // Cached API responses / queued mutations belong to this user: wipe them
    // before the next person can use this device.
    if (typeof window !== "undefined") {
      void clearSessionData().finally(() => {
        window.location.href = "/"
      })
    }
  }, [])

  const updateUser = useCallback((updates: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev
      const updated = { ...prev, ...updates }
      localStorage.setItem("ona_user", JSON.stringify(updated))
      return updated
    })
  }, [])

  return (
    <AuthContext.Provider value={{ token, user, isLoading, login, register, signInWithGoogle, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}

export { AuthContext }

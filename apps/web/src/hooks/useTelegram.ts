/**
 * Telegram channel hooks for the Perfil row (PRO-313, pieces 2 and 3; see
 * specs/telegram.md). Linking finishes in Telegram (the person presses
 * «Iniciar» on the bot), so while a link is pending the status polls until
 * the API reports `linked: true`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export interface TelegramStatus {
  /** The channel is on in the server (the three TELEGRAM_* variables). */
  available: boolean
  linked: boolean
  /** «Avisos por Telegram»: the avisos come here and not by WhatsApp. */
  notify: boolean
  /** t.me link to the bot, once linked. */
  chatLink: string | null
}

export interface TelegramLinkCode {
  expiresAt: string
  /** https://t.me/<bot>?start=<code> */
  url: string
}

const STATUS_KEY = ["telegram", "status"] as const

export function useTelegramStatus(opts: { pollWhilePending?: boolean } = {}) {
  return useQuery<TelegramStatus>({
    queryKey: STATUS_KEY,
    queryFn: () => api.get<TelegramStatus>("/telegram/status"),
    staleTime: 30_000,
    refetchInterval: (query) => (opts.pollWhilePending && !query.state.data?.linked ? 3_000 : false),
  })
}

export function useTelegramLinkCode() {
  return useMutation<TelegramLinkCode, Error, void>({
    mutationFn: () => api.post<TelegramLinkCode>("/telegram/link-code"),
  })
}

export function useTelegramNotify() {
  const qc = useQueryClient()
  return useMutation<{ notify: boolean }, Error, boolean>({
    mutationFn: (notify) => api.patch<{ notify: boolean }>("/telegram/link", { notify }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: STATUS_KEY })
      // Perfil → Avisos says where each aviso arrives.
      void qc.invalidateQueries({ queryKey: ["alerts"] })
    },
  })
}

export function useTelegramUnlink() {
  const qc = useQueryClient()
  return useMutation<void, Error, void>({
    mutationFn: () => api.delete<void>("/telegram/link"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: STATUS_KEY })
      void qc.invalidateQueries({ queryKey: ["alerts"] })
    },
  })
}

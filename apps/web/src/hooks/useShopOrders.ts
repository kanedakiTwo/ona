/**
 * "Compra en mis tiendas" hooks (specs/shop-orders.md): the household's
 * shops and the per-shop orders drafted from the shopping list.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { LineDecision, RedPrepareInfo, Shop, ShopInput, ShopOrder } from "@ona/shared"
import { api } from "@/lib/api"

export function useShops() {
  return useQuery<Shop[]>({
    queryKey: ["shops"],
    queryFn: () => api.get<Shop[]>("/shops"),
    staleTime: 30_000,
  })
}

export function useSaveShop() {
  const qc = useQueryClient()
  return useMutation<Shop, Error, { id?: string; body: ShopInput }>({
    mutationFn: ({ id, body }) => (id ? api.patch<Shop>(`/shops/${id}`, body) : api.post<Shop>("/shops", body)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shops"] })
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
    },
  })
}

export function useDeleteShop() {
  const qc = useQueryClient()
  return useMutation<void, Error, { id: string }>({
    mutationFn: ({ id }) => api.delete<void>(`/shops/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shops"] })
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
    },
  })
}

/** Move a shop up / down (or to the front) among the shops of its kind (PRO-287): the first súper gets the súper order. */
export function useMoveShop() {
  const qc = useQueryClient()
  return useMutation<Shop[], Error, { id: string; to: "up" | "down" | "first" }>({
    mutationFn: ({ id, to }) => api.patch<Shop[]>(`/shops/${id}`, { move: to }),
    onSuccess: (shops) => {
      qc.setQueryData(["shops"], shops)
      qc.invalidateQueries({ queryKey: ["shops"] })
    },
  })
}

export function useShopOrders(includeClosed = false) {
  return useQuery<ShopOrder[]>({
    queryKey: ["shop-orders", includeClosed],
    queryFn: () => api.get<ShopOrder[]>(`/shop-orders${includeClosed ? "?all=1" : ""}`),
  })
}

export interface PrepareResult {
  orders: ShopOrder[]
  unassigned: Array<{ name: string; quantity: number; unit: string; kind: string }>
  skipped: Array<{ name: string; reason: string }>
  /** Pantry staples the recipes use, assumed at home ("¿Te falta algo de esto?"). */
  pantry: string[]
  hasShops: boolean
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
  /** PRO-1124: ask the household's postal code (once; the API marks it as asked). */
  askPostalCode?: boolean
=======
  /** Red de tiendas: postal code, the once-asked choice, assigned shops (specs/red-tiendas.md). */
  red?: RedPrepareInfo
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
}

export function usePrepareShopOrders() {
  const qc = useQueryClient()
  return useMutation<PrepareResult, Error, { days?: number }>({
    mutationFn: (body) => api.post<PrepareResult>("/shop-orders/prepare", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      qc.invalidateQueries({ queryKey: ["shopping-list"] })
    },
  })
}

function useOrderMutation<V>(fn: (vars: V) => Promise<ShopOrder>, alsoList = false) {
  const qc = useQueryClient()
  return useMutation<ShopOrder, Error, V>({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      if (alsoList) qc.invalidateQueries({ queryKey: ["shopping-list"] })
    },
  })
}

export interface LinePatch {
  key: string
  remove?: boolean
  note?: string | null
  quantity?: number
  unit?: "g" | "ml" | "u" | "cda" | "cdita"
  moveToShopId?: string
  choice?: string
  include?: boolean
}

export interface OrderPatchBody {
  id: string
  lines?: LinePatch[]
  add?: Array<{ name: string; quantity?: number; unit?: "g" | "ml" | "u" }>
  fulfilment?: "recoger" | "domicilio"
  address?: string | null
  capEur?: number | null
  /** Red orders: «como mucho» (null = back to the computed one). */
  maxEur?: number | null
}

export const usePatchShopOrder = () =>
  useOrderMutation<OrderPatchBody>(({ id, ...body }) =>
    api.patch<ShopOrder>(`/shop-orders/${id}`, body),
  )

export const useMarkShopOrderSent = () => useOrderMutation<{ id: string }>(({ id }) => api.post<ShopOrder>(`/shop-orders/${id}/sent`))

export const useSubmitShopReply = () =>
  useOrderMutation<{ id: string; text: string }>(({ id, text }) => api.post<ShopOrder>(`/shop-orders/${id}/quote`, { text }))

export const useApproveShopOrder = () =>
  useOrderMutation<{ id: string; decisions: Record<string, LineDecision>; capEur?: number | null }>(({ id, ...body }) =>
    api.post<ShopOrder>(`/shop-orders/${id}/approve`, body),
  )

export const useCloseShopOrder = () =>
  useOrderMutation<{ id: string; finalTotalEur?: number | null }>(
    ({ id, finalTotalEur }) => api.post<ShopOrder>(`/shop-orders/${id}/close`, { finalTotalEur: finalTotalEur ?? null }),
    true,
  )

export const useCancelShopOrder = () => useOrderMutation<{ id: string }>(({ id }) => api.post<ShopOrder>(`/shop-orders/${id}/cancel`))

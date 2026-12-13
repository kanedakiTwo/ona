/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): her queue and her four
 * actions. The page keeps its own copy of the 10 it is showing; a fresh
 * fetch («Otras 10») brings the next ones.
 */
import { useMutation, useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { MesaNoInput, MesaQueue, MesaRecipe, MesaTagsPatch } from "@ona/shared"

export function useMesaQueue(enabled: boolean) {
  return useQuery({
    queryKey: ["mesa", "recetas"],
    queryFn: () => api.get<MesaQueue>("/mesa/recetas"),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}

export function useMesaYes() {
  return useMutation({
    mutationFn: (id: string) => api.post<{ id: string; name: string; published: boolean; waitingPhoto: boolean }>(`/mesa/recetas/${id}/si`),
  })
}

export function useMesaNo() {
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: MesaNoInput }) => api.post<{ id: string; name: string }>(`/mesa/recetas/${id}/no`, input),
  })
}

export function useMesaUndoNo() {
  return useMutation({
    mutationFn: (id: string) => api.post<{ id: string; name: string }>(`/mesa/recetas/${id}/deshacer`),
  })
}

export function useMesaTags() {
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: MesaTagsPatch }) => api.patch<MesaRecipe>(`/mesa/recetas/${id}/etiquetas`, patch),
  })
}

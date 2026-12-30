/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): her queue and her
 * actions, «Arreglar» included (D-1065). The page keeps its own copy of the 10 it is showing; a fresh
 * fetch («Otras 10») brings the next ones.
 */
import { useMutation, useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { MesaArreglo, MesaGuardarArregloInput, MesaNoInput, MesaPropuesta, MesaQueue, MesaRecipe, MesaTagsPatch } from "@ona/shared"

export function useMesaQueue(enabled: boolean) {
  return useQuery({
    queryKey: ["mesa", "recetas"],
    queryFn: () => api.get<MesaQueue>("/mesa/recetas"),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}

/** «Revisarla» from the catalogue (17-dic): that recipe as her card; 404 when it already has her answer. */
export function useMesaCard(id: string | null) {
  return useQuery({
    queryKey: ["mesa", "receta", id],
    queryFn: () => api.get<MesaRecipe>(`/mesa/recetas/${id}`),
    enabled: !!id,
    staleTime: 0,
    retry: false,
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

/** «Arreglar»: what she says → the changes Mimo reads in it (nothing saved yet). */
export function useMesaFixProposal() {
  return useMutation({
    mutationFn: ({ id, texto }: { id: string; texto: string }) => api.post<MesaPropuesta>(`/mesa/recetas/${id}/arreglar`, { texto }),
  })
}

/** «Arreglar»: what she accepted, saved at once (allergen changes held for Miguel). */
export function useMesaFixSave() {
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: MesaGuardarArregloInput }) => api.post<MesaArreglo>(`/mesa/recetas/${id}/arreglar/guardar`, input),
  })
}

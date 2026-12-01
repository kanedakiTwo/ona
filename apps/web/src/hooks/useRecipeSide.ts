import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { Recipe } from "@ona/shared"

/**
 * PRO-1342: «Sin acompañamiento» (or back with it) for a dish in the
 * household. The ficha changes at once; the shopping list is refetched.
 */
export function useSetRecipeSide(recipeId: string) {
  const queryClient = useQueryClient()
  const mark = (skip: boolean) =>
    queryClient.setQueriesData<Recipe | undefined>({ queryKey: ["recipe", recipeId] }, (old) =>
      old?.sides ? { ...old, sides: old.sides.map((s) => ({ ...s, skipped: skip })) } : old,
    )
  return useMutation({
    mutationFn: (skip: boolean) => api.put<{ skip: boolean }>(`/recipes/${recipeId}/side`, { skip }),
    onMutate: (skip) => mark(skip),
    onError: (_err, skip) => mark(!skip),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["recipe", recipeId] })
      queryClient.invalidateQueries({ queryKey: ["shopping-list"] })
    },
  })
}

import { redirect } from "next/navigation"

/** The pantry lives on the «Cocinar» page since 2026-11 (specs/cook-now.md). */
export default function PantryRedirect() {
  redirect("/cocinar#despensa")
}

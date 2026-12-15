import { sql } from 'drizzle-orm'
import { menus } from '../db/schema.js'

/**
 * PRO-1480: the `set` of an update that changes ONE slot of a saved menu, in
 * the row as it is when the statement runs (`jsonb_set`), and takes its day
 * out of «sin cocinar». Mimo's four swaps of one turn run at once: writing
 * the whole `days` read at the start, the last one undid the other three.
 * `meal` must be a meal key (breakfast, lunch, snack, dinner).
 */
export function menuSlotSet(dayIndex: number, meal: string, slot: unknown) {
  return {
    days: sql`jsonb_set(${menus.days}, ${`{${dayIndex},${meal}}`}::text[], ${JSON.stringify(slot)}::jsonb, true)`,
    skippedDays: sql`array_remove(${menus.skippedDays}, ${dayIndex}::integer)`,
  }
}

"use client"

import { useEffect } from "react"
import { rememberSignupAttribution } from "@/lib/signupAttribution"

/**
 * Server-rendered public pages (the blog) remember the `?ref` / `utm_*` /
 * `?invita` they were opened with for a later sign-up (D-1067, PRO-162).
 */
export function RememberSignupAttribution() {
  useEffect(() => rememberSignupAttribution(), [])
  return null
}

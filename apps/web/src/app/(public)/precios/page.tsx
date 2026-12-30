import type { Metadata } from "next"
import { planByKey } from "@ona/shared"
import { PricingPage } from "@/components/billing/PricingPage"
import { SITE_URL } from "@/lib/site"

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Precios · Mimoia",
  alternates: { canonical: "/precios" },
  description: `Esencial, ${planByKey("esencial").prices.mensual.label}, o Plus, ${planByKey("plus").prices.mensual.label}, para todo tu hogar. Qué incluye cada plan y en qué se diferencian.`,
}

export default function Page() {
  return <PricingPage />
}

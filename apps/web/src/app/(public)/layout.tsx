import PublicNavbar from "@/components/shared/PublicNavbar"
import Footer from "@/components/shared/Footer"
import { RememberSignupAttribution } from "@/components/shared/RememberSignupAttribution"

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* A campaign link to any public page (/blog/*, /como-funciona…) counts at sign-up (D-1067). */}
      <RememberSignupAttribution />
      <PublicNavbar />
      {children}
      <Footer />
    </>
  )
}

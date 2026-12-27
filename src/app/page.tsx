import { PortfolioChat } from "@/components/layout/PortfolioChat";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { CapabilitiesSection } from "@/components/sections/CapabilitiesSection";
import { CaseStudiesSection } from "@/components/sections/CaseStudiesSection";
import { ContactSection } from "@/components/sections/ContactSection";
import { ExperienceSection } from "@/components/sections/ExperienceSection";
import { HeroSection } from "@/components/sections/HeroSection";

export default function HomePage() {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">
        <HeroSection />
        <CapabilitiesSection />
        <ExperienceSection />
        <CaseStudiesSection />
        <ContactSection />
      </main>
      <SiteFooter />
      <PortfolioChat />
    </div>
  );
}

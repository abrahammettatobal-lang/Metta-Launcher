import { Navbar } from "@/components/Navbar";
import { Hero } from "@/components/Hero";
import { LabSection } from "@/components/LabSection";
import { MakeSection } from "@/components/MakeSection";
import { Loaders } from "@/components/Loaders";
import { FriendsSection } from "@/components/FriendsSection";
import { FeatureGrid } from "@/components/FeatureGrid";
import { DownloadSection } from "@/components/DownloadSection";
import { InstallHelp } from "@/components/InstallHelp";
import { SecuritySection } from "@/components/SecuritySection";
import { ChangelogSection } from "@/components/ChangelogSection";
import { FAQ } from "@/components/FAQ";
import { SponsorBadge } from "@/components/SponsorBadge";
import { Footer } from "@/components/Footer";

export default function Page() {
  return (
    <main>
      <Navbar />
      <Hero />
      <LabSection />
      <MakeSection />
      <Loaders />
      <FriendsSection />
      <FeatureGrid />
      <DownloadSection />
      <InstallHelp />
      <SecuritySection />
      <ChangelogSection />
      <FAQ />
      <SponsorBadge className="border-t border-line py-10" />
      <Footer />
    </main>
  );
}

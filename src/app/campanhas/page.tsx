import type { Metadata } from "next";

import { RecantoCampaignsList } from "@/components/RecantoCampaignsList";
import { RecantoSiteChrome } from "@/components/RecantoSiteChrome";
import { loadHomeCampaigns } from "@/app/homeActions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Campanhas | Recanto do Ron Ron",
  description:
    "Rifas e vaquinhas do Recanto do Ron Ron em Ponta Grossa — abertas e encerradas.",
};

export default async function CampanhasPage() {
  const { raffles, vaquinhas } = await loadHomeCampaigns();

  return (
    <RecantoSiteChrome>
      <div className="mb-5 sm:mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          Campanhas
        </h1>
        <p className="mt-2 text-sm text-stone-600 sm:text-base">
          Rifas e vaquinhas abertas e encerradas do Recanto.
        </p>
      </div>
      <RecantoCampaignsList raffles={raffles} vaquinhas={vaquinhas} />
    </RecantoSiteChrome>
  );
}

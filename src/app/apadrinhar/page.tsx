import type { Metadata } from "next";
import Link from "next/link";

import { ApadrinharClient } from "@/app/apadrinhar/ApadrinharClient";
import { ApadrinharPortalClient } from "@/app/apadrinhar/ApadrinharPortalClient";
import {
  loadSponsorshipByToken,
  loadSponsorshipCat,
} from "@/app/apadrinhar/actions";
import { FormClosedNotice } from "@/components/FormClosedNotice";
import { SiteShell } from "@/components/SiteShell";

const PAGE_LABEL = "Apadrinhar";
const SITE_NAME = "Recanto do Ron Ron";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ catId?: string; token?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const token = params.token?.trim() ?? "";
  const catId = params.catId?.trim() ?? "";

  if (token) {
    const access = await loadSponsorshipByToken(token);
    const catName = access.sponsorship?.cat.name?.trim();
    if (access.ok && catName) {
      return { title: `Meu apadrinhamento · ${catName} | ${SITE_NAME}` };
    }
    return { title: `Meu apadrinhamento | ${SITE_NAME}` };
  }

  if (catId) {
    const access = await loadSponsorshipCat(catId);
    const catName = access.cat?.name?.trim();
    if (access.ok && catName) {
      return { title: `Apadrinhar ${catName} | ${SITE_NAME}` };
    }
  }

  return { title: `${PAGE_LABEL} | ${SITE_NAME}` };
}

export default async function ApadrinharPage({
  searchParams,
}: {
  searchParams: Promise<{ catId?: string; token?: string }>;
}) {
  const params = await searchParams;
  const token = params.token?.trim() ?? "";
  const catId = params.catId?.trim() ?? "";

  if (token) {
    const access = await loadSponsorshipByToken(token);
    if (!access.ok || !access.sponsorship) {
      return (
        <SiteShell title="Meu apadrinhamento" layout="wide">
          <FormClosedNotice
            title="Link inválido"
            message={
              access.message ||
              "Este link de apadrinhamento não foi encontrado."
            }
          />
          <p className="mt-4 text-center text-sm">
            <Link
              href="/gatinhos"
              className="font-semibold text-brand-dark hover:text-brand-950"
            >
              Ver gatinhos →
            </Link>
          </p>
        </SiteShell>
      );
    }

    return (
      <SiteShell eyebrow={SITE_NAME} title="Meu apadrinhamento" layout="wide">
        <ApadrinharPortalClient initialSponsorship={access.sponsorship} />
      </SiteShell>
    );
  }

  if (!catId) {
    return (
      <SiteShell title={PAGE_LABEL} layout="wide">
        <FormClosedNotice
          title="Escolha um gatinho"
          message="Abra Apadrinhar a partir da lista de gatinhos para continuar."
        />
        <p className="mt-4 text-center text-sm">
          <Link
            href="/gatinhos"
            className="font-semibold text-brand-dark hover:text-brand-950"
          >
            Ver gatinhos →
          </Link>
        </p>
      </SiteShell>
    );
  }

  const access = await loadSponsorshipCat(catId);

  if (!access.ok || !access.cat) {
    return (
      <SiteShell title={PAGE_LABEL} layout="wide">
        <FormClosedNotice
          title="Indisponível"
          message={
            access.message ||
            "Este gato não está disponível para apadrinhamento."
          }
        />
        <p className="mt-4 text-center text-sm">
          <Link
            href="/gatinhos"
            className="font-semibold text-brand-dark hover:text-brand-950"
          >
            Ver outros gatinhos →
          </Link>
        </p>
      </SiteShell>
    );
  }

  return (
    <SiteShell eyebrow={SITE_NAME} title={PAGE_LABEL} layout="wide">
      <ApadrinharClient cat={access.cat} />
    </SiteShell>
  );
}

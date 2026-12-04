export type SponsorshipBillingMode = "manual" | "subscription";

export type SponsorshipPaymentMethod = "pix" | "credit_card" | "subscription";

export type SponsorshipPaymentStatus =
  | "awaiting_payment"
  | "paid"
  | "failed"
  | "expired"
  | "skipped";

export type PublicSponsorshipCat = {
  id: string;
  name: string;
  sex: string;
  furColor: string;
  birthDateApprox: string | null;
  photoUrl: string;
  status: string;
  hasSponsor: boolean;
  sponsorshipMonthlyTotalCents: number;
  activeSponsorsCount: number;
  fiv: string;
  felv: string;
  neutered: boolean;
};

export type SponsorshipPaymentOrder = {
  id: string;
  status: SponsorshipPaymentStatus;
  amountCents: number;
  paymentMethod: SponsorshipPaymentMethod;
  pixCopyPaste: string;
  pixQrBase64: string;
  pixTicketUrl?: string;
  expiresAt: string | null;
  paidAt: string | null;
  publicToken: string;
  sponsorshipId: string;
};

export type PublicSponsorshipPayment = {
  id: string;
  periodYm: string;
  amountCents: number;
  paymentMethod: SponsorshipPaymentMethod;
  status: SponsorshipPaymentStatus;
  paidAt: string | null;
  createdAt: string;
};

export type PublicSponsorshipPortal = {
  id: string;
  publicToken: string;
  amountCents: number;
  billingMode: SponsorshipBillingMode;
  status: string;
  billingDay: number;
  paidCount: number;
  currentPeriodYm: string;
  catAdopted: boolean;
  canPayCurrentPeriod: boolean;
  endReason: string;
  startedAt: string | null;
  endedAt: string | null;
  payments: PublicSponsorshipPayment[];
  cat: {
    id: string;
    name: string;
    sex: string;
    photoUrl: string;
    status: string;
  };
};

export function formatCentsBrl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatPeriodYm(periodYm: string): string {
  const raw = periodYm.slice(0, 10);
  const [year, month] = raw.split("-");
  if (!year || !month) return periodYm;
  return `${month}/${year}`;
}

export function formatPaymentStatusLabel(status: SponsorshipPaymentStatus): string {
  switch (status) {
    case "paid":
      return "Pago";
    case "awaiting_payment":
      return "Aguardando";
    case "expired":
      return "Expirado";
    case "failed":
      return "Falhou";
    case "skipped":
      return "Isento";
    default:
      return status;
  }
}

function getSponsorshipSiteBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    "https://recantoronron.com.br"
  );
}

export function getSponsorshipPortalUrl(token: string): string {
  return `${getSponsorshipSiteBaseUrl()}/apadrinhar?token=${encodeURIComponent(token)}`;
}

export function getSponsorshipListingUrl(): string {
  return `${getSponsorshipSiteBaseUrl()}/gatinhos`;
}

export function getSponsorshipAdoptedWhatsAppMessage(input: {
  sponsorName: string;
  catName: string;
  listingUrl?: string;
}): string {
  const first = (input.sponsorName.trim().split(/\s+/)[0] || "").trim();
  const greeting = first ? `Oi, ${first}!` : "Oi!";
  const cat = input.catName.trim() || "gatinho";
  const listingUrl = input.listingUrl?.trim() || getSponsorshipListingUrl();
  return [
    greeting,
    "",
    `Que notícia feliz: o ${cat} foi adotado e agora vai ter uma família!`,
    "Agradecemos muito pelo tempo em que você o apadrinhou — sua ajuda fez toda a diferença.",
    "",
    "Se quiser continuar ajudando, você pode apadrinhar outro gatinho por aqui:",
    listingUrl,
  ].join("\n");
}

export function getSponsorshipDeceasedWhatsAppMessage(input: {
  sponsorName: string;
  catName: string;
  listingUrl?: string;
}): string {
  const first = (input.sponsorName.trim().split(/\s+/)[0] || "").trim();
  const greeting = first ? `Oi, ${first}…` : "Oi…";
  const cat = input.catName.trim() || "gatinho";
  const listingUrl = input.listingUrl?.trim() || getSponsorshipListingUrl();
  return [
    greeting,
    "",
    `Com o coração apertado, precisamos te contar que o ${cat} faleceu.`,
    "Agradecemos de verdade pelo tempo em que você o apadrinhou — sua ajuda fez diferença na vida dele.",
    "",
    "Se quiser continuar ajudando outros gatinhos, você pode apadrinhar outro por aqui:",
    listingUrl,
  ].join("\n");
}

export function getSponsorshipMissingWhatsAppMessage(input: {
  sponsorName: string;
  catName: string;
  listingUrl?: string;
}): string {
  const first = (input.sponsorName.trim().split(/\s+/)[0] || "").trim();
  const greeting = first ? `Oi, ${first}…` : "Oi…";
  const cat = input.catName.trim() || "gatinho";
  const listingUrl = input.listingUrl?.trim() || getSponsorshipListingUrl();
  return [
    greeting,
    "",
    `Com tristeza, precisamos te contar que o ${cat} fugiu e está desaparecido.`,
    "Agradecemos muito pelo tempo em que você o apadrinhou.",
    "",
    "Se quiser continuar ajudando, você pode apadrinhar outro gatinho por aqui:",
    listingUrl,
  ].join("\n");
}

export function getSponsorshipThanksWhatsAppMessage(input: {
  sponsorName: string;
  catName: string;
  portalUrl: string;
}): string {
  const first = (input.sponsorName.trim().split(/\s+/)[0] || "").trim();
  const greeting = first ? `Oi, ${first}!` : "Oi!";
  const cat = input.catName.trim() || "gatinho";
  return [
    greeting,
    "",
    `Que alegria ter você apadrinhando o ${cat}!`,
    "Obrigado pela sua ajuda — ela faz toda a diferença.",
    "",
    "Guarde este link para acompanhar os meses e o gatinho:",
    input.portalUrl,
  ].join("\n");
}

export function getSponsorshipCancelWhatsAppMessage(input: {
  sponsorName: string;
  catName: string;
}): string {
  const first = (input.sponsorName.trim().split(/\s+/)[0] || "").trim();
  const greeting = first ? `Oi, ${first}…` : "Oi…";
  const cat = input.catName.trim() || "gatinho";
  return [
    greeting,
    "",
    `Ficamos tristes em saber que você cancelou o apadrinhamento, o ${cat} vai sentir falta da sua ajuda.`,
  ].join("\n");
}

export function getSponsorshipBillingReminderWhatsAppMessage(input: {
  sponsorName: string;
  catName: string;
  amountCents: number;
  portalUrl: string;
}): string {
  const first = (input.sponsorName.trim().split(/\s+/)[0] || "").trim();
  const greeting = first ? `Oi, ${first}!` : "Oi!";
  const cat = input.catName.trim() || "gatinho";
  const amount = formatCentsBrl(input.amountCents);
  return [
    greeting,
    "",
    `Passando só para lembrar com carinho: o apadrinhamento do ${cat} deste mês (${amount}).`,
    "Se puder continuar ajudando, o link está aqui:",
    input.portalUrl,
  ].join("\n");
}

export {
  cardChargeCentsFromDonation,
  cardFeeCentsFromDonation,
} from "@/lib/mpFees";

export function mapPublicSponsorshipCat(
  raw: Record<string, unknown>
): PublicSponsorshipCat {
  const birthRaw = raw.birth_date_approx;
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? "").trim() || "Gato",
    sex: String(raw.sex ?? ""),
    furColor: String(raw.fur_color ?? "").trim(),
    birthDateApprox:
      birthRaw == null || String(birthRaw).trim() === ""
        ? null
        : String(birthRaw).slice(0, 10),
    photoUrl: String(raw.photo_url ?? "").trim(),
    status: String(raw.status ?? ""),
    hasSponsor: Boolean(raw.has_sponsor),
    sponsorshipMonthlyTotalCents: Number(
      raw.sponsorship_monthly_total_cents ?? 0
    ),
    activeSponsorsCount: Number(raw.active_sponsors_count ?? 0),
    fiv: String(raw.fiv ?? "").trim(),
    felv: String(raw.felv ?? "").trim(),
    neutered: Boolean(raw.neutered),
  };
}

export function formatSponsorshipCatNeutered(
  sex: string,
  neutered: boolean
): string {
  if (!neutered) {
    return sex === "femea" ? "Não castrada" : "Não castrado";
  }
  return sex === "femea" ? "Castrada" : "Castrado";
}

function mapPaymentMethod(value: unknown): SponsorshipPaymentMethod {
  if (value === "credit_card") return "credit_card";
  if (value === "subscription") return "subscription";
  return "pix";
}

export function mapPublicSponsorshipPortal(
  raw: Record<string, unknown>
): PublicSponsorshipPortal {
  const catRaw = (raw.cat ?? {}) as Record<string, unknown>;
  const paymentsRaw = Array.isArray(raw.payments)
    ? (raw.payments as Array<Record<string, unknown>>)
    : [];

  return {
    id: String(raw.id ?? ""),
    publicToken: String(raw.public_token ?? ""),
    amountCents: Number(raw.amount_cents ?? 0),
    billingMode:
      raw.billing_mode === "subscription" ? "subscription" : "manual",
    status: String(raw.status ?? ""),
    billingDay: Number(raw.billing_day ?? 1),
    paidCount: Number(raw.paid_count ?? 0),
    currentPeriodYm: String(raw.current_period_ym ?? ""),
    catAdopted: Boolean(raw.cat_adopted),
    canPayCurrentPeriod: Boolean(raw.can_pay_current_period),
    endReason: String(raw.end_reason ?? ""),
    startedAt: raw.started_at == null ? null : String(raw.started_at),
    endedAt: raw.ended_at == null ? null : String(raw.ended_at),
    payments: paymentsRaw.map((row) => ({
      id: String(row.id ?? ""),
      periodYm: String(row.period_ym ?? ""),
      amountCents: Number(row.amount_cents ?? 0),
      paymentMethod: mapPaymentMethod(row.payment_method),
      status: String(row.status ?? "expired") as SponsorshipPaymentStatus,
      paidAt: row.paid_at == null ? null : String(row.paid_at),
      createdAt: String(row.created_at ?? ""),
    })),
    cat: {
      id: String(catRaw.id ?? ""),
      name: String(catRaw.name ?? "").trim() || "Gato",
      sex: String(catRaw.sex ?? ""),
      photoUrl: String(catRaw.photo_url ?? "").trim(),
      status: String(catRaw.status ?? ""),
    },
  };
}

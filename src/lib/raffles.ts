export type RaffleStatus = "open" | "closed" | "drawn";
export type RaffleNumberStatus = "available" | "reserved" | "paid";

export type RaffleOrderStatus =
  | "awaiting_payment"
  | "paid"
  | "rejected"
  | "expired";

export type PublicRaffle = {
  id: string;
  title: string;
  itemsDescription: string;
  priceCents: number;
  numbersCount: number;
  photoUrls: string[];
  status: RaffleStatus;
  drawnNumber: number | null;
  winnerName: string | null;
  publicToken: string;
  drawAt: string | null;
};

export type PublicRaffleNumber = {
  number: number;
  status: RaffleNumberStatus;
};

export type PublicRaffleWinner = {
  drawIndex: number;
  drawnNumber: number;
  buyerName: string;
};

export type RafflePaymentMethod = "pix" | "credit_card";

export type BuyerOrder = {
  id: string;
  status: RaffleOrderStatus;
  numbers: number[];
  totalCents: number;
  paymentMethod?: RafflePaymentMethod;
  pixCopyPaste: string;
  pixQrBase64: string;
  /** Link do ticket Pix do Mercado Pago (só na sessão após gerar). */
  pixTicketUrl?: string;
  paymentProofUrl: string;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string | null;
  buyerPhone?: string;
  buyerName?: string;
};

export function mapRafflePaymentMethod(raw: unknown): RafflePaymentMethod {
  return raw === "credit_card" ? "credit_card" : "pix";
}

export function formatCentsBrl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function mapPublicRaffle(raw: Record<string, unknown>): PublicRaffle {
  return {
    id: String(raw.id ?? ""),
    title: String(raw.title ?? ""),
    itemsDescription: String(raw.items_description ?? ""),
    priceCents: Number(raw.price_cents ?? 0),
    numbersCount: Number(raw.numbers_count ?? 0),
    photoUrls: Array.isArray(raw.photo_urls)
      ? (raw.photo_urls as string[])
      : [],
    status: raw.status as RaffleStatus,
    drawnNumber: raw.drawn_number == null ? null : Number(raw.drawn_number),
    winnerName: (() => {
      const name = String(raw.winner_name ?? "").trim();
      return name || null;
    })(),
    publicToken: String(raw.public_token ?? ""),
    drawAt: raw.draw_at == null ? null : String(raw.draw_at),
  };
}

export function mapPublicNumbers(raw: unknown): PublicRaffleNumber[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const row = item as Record<string, unknown>;
    return {
      number: Number(row.number),
      status: row.status as RaffleNumberStatus,
    };
  });
}

export function mapPublicWinners(raw: unknown): PublicRaffleWinner[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const row = item as Record<string, unknown>;
      return {
        drawIndex: Number(row.draw_index ?? 0),
        drawnNumber: Number(row.drawn_number ?? 0),
        buyerName: String(row.buyer_name ?? "").trim(),
      };
    })
    .filter((item) => item.drawIndex > 0 && item.drawnNumber > 0)
    .sort((a, b) => a.drawIndex - b.drawIndex);
}

export function mapBuyerOrders(raw: unknown): BuyerOrder[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const row = item as Record<string, unknown>;
    return {
      id: String(row.id ?? ""),
      status: row.status as BuyerOrder["status"],
      numbers: Array.isArray(row.numbers) ? (row.numbers as number[]) : [],
      totalCents: Number(row.total_cents ?? 0),
      paymentMethod: mapRafflePaymentMethod(row.payment_method),
      pixCopyPaste: String(row.pix_copy_paste ?? ""),
      pixQrBase64: String(row.pix_qr_base64 ?? ""),
      paymentProofUrl: String(row.payment_proof_url ?? ""),
      expiresAt: row.expires_at == null ? null : String(row.expires_at),
      paidAt: row.paid_at == null ? null : String(row.paid_at),
      createdAt: row.created_at == null ? null : String(row.created_at),
      buyerName: row.buyer_name == null ? undefined : String(row.buyer_name),
      buyerPhone: row.buyer_phone == null ? undefined : String(row.buyer_phone),
    };
  });
}

/** E-mail técnico do pagador no Checkout Transparente (MP exige e-mail válido). */
export function technicalPayerEmail(
  phone: string,
  product: "vaquinha" | "rifa" | "apadrinha" = "rifa"
): string {
  const digits = phone.replace(/\D/g, "") || "00000000000";
  const prefix =
    product === "vaquinha"
      ? "vaquinha"
      : product === "apadrinha"
        ? "apadrinha"
        : "rifa";
  // .invalid é rejeitado pelo MP; domínio técnico do site.
  return `${prefix}.${digits}@recantoronron.com.br`;
}

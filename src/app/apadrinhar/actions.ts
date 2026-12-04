"use server";

import {
  createCardPayment,
  createPixPayment,
  formatCardRejectionMessage,
} from "@/lib/mercadopago";
import {
  fullNameError,
  normalizeFullName,
  normalizePhone,
  phoneError,
} from "@/lib/masks";
import { consumeActionRateLimit } from "@/lib/actionRateLimit";
import { isEvolutionConfigured, sendWhatsAppText } from "@/lib/evolution";
import { notifySponsorshipPaidSideEffects } from "@/lib/notifySponsorshipPaid";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getSupabaseServer } from "@/lib/supabase";
import {
  cardChargeCentsFromDonation,
  getSponsorshipCancelWhatsAppMessage,
  mapPublicSponsorshipCat,
  mapPublicSponsorshipPortal,
  type PublicSponsorshipCat,
  type PublicSponsorshipPortal,
  type SponsorshipBillingMode,
  type SponsorshipPaymentMethod,
  type SponsorshipPaymentOrder,
} from "@/lib/sponsorships";

function sponsorshipWebhookUrl() {
  return `${
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    "https://recantoronron.com.br"
  }/api/apadrinhamentos/webhook`;
}

function adminOrThrow() {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada.");
  }
  return admin;
}

function parseAmountToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 30) return null;
  return Math.round(value * 100);
}

async function loadCatName(catId: string): Promise<string> {
  const admin = getSupabaseAdmin();
  if (!admin) return "gatinho";
  const { data } = await admin
    .from("cats")
    .select("name")
    .eq("id", catId)
    .maybeSingle();
  return String(data?.name ?? "").trim() || "gatinho";
}

export async function loadSponsorshipCat(catId: string): Promise<{
  ok: boolean;
  message?: string;
  cat?: PublicSponsorshipCat;
}> {
  const id = catId.trim();
  if (!id) {
    return { ok: false, message: "Gato não informado." };
  }

  const supabase = getSupabaseServer();
  const { data, error } = await supabase.rpc("list_cats_for_sponsorship_public");
  if (error) {
    console.error("list_cats_for_sponsorship_public", error);
    return { ok: false, message: "Não foi possível carregar o gato." };
  }

  const payload = data as {
    ok?: boolean;
    cats?: Array<Record<string, unknown>>;
  } | null;

  const row = (payload?.cats ?? []).find((item) => String(item.id) === id);
  if (!row) {
    return {
      ok: false,
      message: "Este gato não está disponível para apadrinhamento.",
    };
  }

  return { ok: true, cat: mapPublicSponsorshipCat(row) };
}

export async function loadSponsorshipByToken(token: string): Promise<{
  ok: boolean;
  message?: string;
  sponsorship?: PublicSponsorshipPortal;
}> {
  const publicToken = token.trim();
  if (!publicToken) {
    return { ok: false, message: "Link inválido." };
  }

  const supabase = getSupabaseServer();
  const { data, error } = await supabase.rpc("get_sponsorship_public", {
    p_token: publicToken,
  });

  if (error) {
    console.error("get_sponsorship_public", error);
    return { ok: false, message: "Não foi possível carregar o apadrinhamento." };
  }

  const payload = data as {
    ok?: boolean;
    message?: string;
    sponsorship?: Record<string, unknown>;
  } | null;

  if (!payload?.ok || !payload.sponsorship) {
    return {
      ok: false,
      message: payload?.message || "Apadrinhamento não encontrado.",
    };
  }

  return {
    ok: true,
    sponsorship: mapPublicSponsorshipPortal(payload.sponsorship),
  };
}

export async function createSponsorshipDonation(input: {
  catId: string;
  amountText: string;
  sponsorName: string;
  sponsorPhone: string;
  sponsorEmail?: string;
  isAnonymous: boolean;
  billingMode: SponsorshipBillingMode;
  notifyOnAdoption: boolean;
}): Promise<{
  ok: boolean;
  message?: string;
  order?: SponsorshipPaymentOrder;
}> {
  const rate = await consumeActionRateLimit({
    bucket: "action:sponsorship-donate",
    limit: 15,
    windowSeconds: 600,
  });
  if (!rate.ok) {
    return { ok: false, message: rate.message };
  }

  const amountCents = parseAmountToCents(input.amountText);
  if (amountCents == null) {
    return {
      ok: false,
      message: "O valor mínimo do apadrinhamento é R$ 30,00.",
    };
  }

  const name = normalizeFullName(input.sponsorName);
  const nameError = fullNameError(name);
  if (nameError) return { ok: false, message: nameError };

  const phone = normalizePhone(input.sponsorPhone);
  const sponsorPhoneError = phoneError(phone);
  if (sponsorPhoneError) return { ok: false, message: sponsorPhoneError };

  // Assinatura recorrente fica off por enquanto — só Pix/cartão mensal.
  const billingMode: SponsorshipBillingMode = "manual";

  try {
    const admin = adminOrThrow();
    const { data, error } = await admin.rpc("create_sponsorship_checkout", {
      p_cat_id: input.catId.trim(),
      p_amount_cents: amountCents,
      p_sponsor_name: name,
      p_sponsor_phone: phone,
      p_sponsor_email: (input.sponsorEmail ?? "").trim(),
      p_is_anonymous: input.isAnonymous,
      p_billing_mode: billingMode,
      p_notify_on_adoption: input.notifyOnAdoption,
    });

    if (error) {
      return {
        ok: false,
        message: error.message || "Não foi possível iniciar o apadrinhamento.",
      };
    }

    const created = data as {
      ok?: boolean;
      sponsorship_id?: string;
      payment_id?: string;
      public_token?: string;
      amount_cents?: number;
      expires_at?: string;
      cat_id?: string;
    } | null;

    if (!created?.ok || !created.payment_id || !created.sponsorship_id) {
      return {
        ok: false,
        message: "Não foi possível iniciar o apadrinhamento.",
      };
    }

    const releasePayment = async () => {
      try {
        await admin
          .from("sponsorship_payments")
          .update({ expires_at: "1970-01-01T00:00:00" })
          .eq("id", created.payment_id)
          .eq("status", "awaiting_payment");
        await admin.rpc("release_expired_sponsorship_payments", {
          p_sponsorship_id: created.sponsorship_id,
        });
      } catch (releaseError) {
        console.error("release sponsorship after pix failure", releaseError);
      }
    };

    await admin.rpc("set_sponsorship_payment_method", {
      p_payment_id: created.payment_id,
      p_payment_method: "pix" satisfies SponsorshipPaymentMethod,
    });

    const catName = await loadCatName(String(created.cat_id ?? input.catId));
    let pix;
    try {
      pix = await createPixPayment({
        orderId: created.payment_id,
        amountCents,
        description: `Apadrinhamento · ${catName}`,
        productKind: "apadrinha",
        campaignId: String(created.sponsorship_id),
        campaignTitle: catName,
        buyerPhone: phone,
        expirationMinutes: 30,
        notificationUrl: sponsorshipWebhookUrl(),
      });
    } catch (pixError) {
      await releasePayment();
      throw pixError;
    }

    const { error: attachError } = await admin.rpc(
      "attach_sponsorship_payment_pix",
      {
        p_payment_id: created.payment_id,
        p_mp_payment_id: pix.id,
        p_pix_copy_paste: pix.qrCode,
        p_pix_qr_base64: pix.qrCodeBase64,
      }
    );

    if (attachError) {
      console.error("attach_sponsorship_payment_pix", attachError);
      await releasePayment();
      return {
        ok: false,
        message:
          attachError.message ||
          "Não foi possível montar o Pix. Tente de novo.",
      };
    }

    return {
      ok: true,
      order: {
        id: created.payment_id,
        status: "awaiting_payment",
        amountCents,
        paymentMethod: "pix",
        pixCopyPaste: pix.qrCode,
        pixQrBase64: pix.qrCodeBase64,
        pixTicketUrl: pix.ticketUrl || undefined,
        expiresAt: created.expires_at ?? null,
        paidAt: null,
        publicToken: String(created.public_token ?? ""),
        sponsorshipId: created.sponsorship_id,
      },
    };
  } catch (error) {
    console.error("createSponsorshipDonation", error);
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Não foi possível gerar o Pix agora.",
    };
  }
}

export async function paySponsorshipWithCard(input: {
  catId: string;
  amountText: string;
  sponsorName: string;
  sponsorPhone: string;
  sponsorEmail?: string;
  isAnonymous: boolean;
  billingMode: SponsorshipBillingMode;
  notifyOnAdoption: boolean;
  cardToken: string;
  paymentMethodId: string;
  issuerId?: string | number | null;
  installments?: number;
}): Promise<{
  ok: boolean;
  message?: string;
  order?: SponsorshipPaymentOrder;
}> {
  const rate = await consumeActionRateLimit({
    bucket: "action:sponsorship-card",
    limit: 15,
    windowSeconds: 600,
  });
  if (!rate.ok) {
    return { ok: false, message: rate.message };
  }

  const amountCents = parseAmountToCents(input.amountText);
  if (amountCents == null) {
    return {
      ok: false,
      message: "O valor mínimo do apadrinhamento é R$ 30,00.",
    };
  }

  const name = normalizeFullName(input.sponsorName);
  const nameError = fullNameError(name);
  if (nameError) return { ok: false, message: nameError };

  const phone = normalizePhone(input.sponsorPhone);
  const sponsorPhoneError = phoneError(phone);
  if (sponsorPhoneError) return { ok: false, message: sponsorPhoneError };

  // Assinatura recorrente fica off por enquanto — só Pix/cartão mensal.
  const billingMode: SponsorshipBillingMode = "manual";

  try {
    const admin = adminOrThrow();
    const { data, error } = await admin.rpc("create_sponsorship_checkout", {
      p_cat_id: input.catId.trim(),
      p_amount_cents: amountCents,
      p_sponsor_name: name,
      p_sponsor_phone: phone,
      p_sponsor_email: (input.sponsorEmail ?? "").trim(),
      p_is_anonymous: input.isAnonymous,
      p_billing_mode: billingMode,
      p_notify_on_adoption: input.notifyOnAdoption,
    });

    if (error) {
      return {
        ok: false,
        message: error.message || "Não foi possível iniciar o apadrinhamento.",
      };
    }

    const created = data as {
      ok?: boolean;
      sponsorship_id?: string;
      payment_id?: string;
      public_token?: string;
      expires_at?: string;
      cat_id?: string;
    } | null;

    if (!created?.ok || !created.payment_id || !created.sponsorship_id) {
      return {
        ok: false,
        message: "Não foi possível iniciar o apadrinhamento.",
      };
    }

    const releasePayment = async () => {
      try {
        await admin
          .from("sponsorship_payments")
          .update({ expires_at: "1970-01-01T00:00:00" })
          .eq("id", created.payment_id)
          .eq("status", "awaiting_payment");
        await admin.rpc("release_expired_sponsorship_payments", {
          p_sponsorship_id: created.sponsorship_id,
        });
      } catch (releaseError) {
        console.error("release sponsorship after card failure", releaseError);
      }
    };

    await admin.rpc("set_sponsorship_payment_method", {
      p_payment_id: created.payment_id,
      p_payment_method: "credit_card" satisfies SponsorshipPaymentMethod,
    });

    const catName = await loadCatName(String(created.cat_id ?? input.catId));
    const chargeCents = cardChargeCentsFromDonation(amountCents);
    let card;
    try {
      card = await createCardPayment({
        orderId: created.payment_id,
        amountCents: chargeCents,
        description: `Apadrinhamento · ${catName}`,
        productKind: "apadrinha",
        campaignId: String(created.sponsorship_id),
        campaignTitle: catName,
        token: input.cardToken,
        paymentMethodId: input.paymentMethodId,
        installments: input.installments ?? 1,
        issuerId: input.issuerId,
        buyerPhone: phone,
        notificationUrl: sponsorshipWebhookUrl(),
      });
    } catch (cardError) {
      await releasePayment();
      return {
        ok: false,
        message:
          cardError instanceof Error
            ? cardError.message
            : "Não foi possível cobrar o cartão.",
      };
    }

    const rejected =
      card.status === "rejected" ||
      card.status === "cancelled" ||
      card.status === "refunded";

    if (rejected) {
      await releasePayment();
      return {
        ok: false,
        message: formatCardRejectionMessage(card.statusDetail),
      };
    }

    const { error: attachError } = await admin.rpc(
      "attach_sponsorship_payment_pix",
      {
        p_payment_id: created.payment_id,
        p_mp_payment_id: card.id,
        p_pix_copy_paste: "",
        p_pix_qr_base64: "",
      }
    );

    if (attachError) {
      console.error("attach_sponsorship_payment_pix card", attachError);
      await releasePayment();
      return {
        ok: false,
        message:
          attachError.message ||
          "Não foi possível registrar o pagamento. Tente de novo.",
      };
    }

    // Garante método cartão após attach (RPC Pix força pix).
    await admin.rpc("set_sponsorship_payment_method", {
      p_payment_id: created.payment_id,
      p_payment_method: "credit_card",
    });

    let status: SponsorshipPaymentOrder["status"] = "awaiting_payment";
    let paidAt: string | null = null;

    if (card.status === "approved") {
      const { data: markData, error: markError } = await admin.rpc(
        "mark_sponsorship_payment_paid",
        {
          p_payment_id: created.payment_id,
          p_mp_payment_id: card.id,
          p_amount_cents: chargeCents,
        }
      );
      if (markError) {
        console.error("mark_sponsorship_payment_paid card", markError);
      } else {
        const markResult = markData as {
          ok?: boolean;
          status?: string;
          duplicate?: boolean;
          notify_push?: boolean;
          notify_whatsapp?: boolean;
        } | null;
        if (markResult?.ok && markResult.status === "paid") {
          status = "paid";
          paidAt = new Date().toISOString();
          if (!markResult.duplicate) {
            try {
              await notifySponsorshipPaidSideEffects(created.payment_id, {
                notifyPush: markResult.notify_push !== false,
                notifyWhatsapp: markResult.notify_whatsapp === true,
              });
            } catch (notifyError) {
              console.error("notifySponsorshipPaidSideEffects card", notifyError);
            }
          }
        }
      }
    }

    return {
      ok: true,
      order: {
        id: created.payment_id,
        status,
        amountCents,
        paymentMethod: "credit_card",
        pixCopyPaste: "",
        pixQrBase64: "",
        expiresAt: created.expires_at ?? null,
        paidAt,
        publicToken: String(created.public_token ?? ""),
        sponsorshipId: created.sponsorship_id,
      },
    };
  } catch (error) {
    console.error("paySponsorshipWithCard", error);
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Não foi possível cobrar o cartão agora.",
    };
  }
}

export async function getSponsorshipPaymentStatus(paymentId: string): Promise<{
  ok: boolean;
  message?: string;
  status?: SponsorshipPaymentOrder["status"];
  paidAt?: string | null;
}> {
  const id = paymentId.trim();
  if (!id) return { ok: false, message: "Pagamento inválido." };

  try {
    const admin = adminOrThrow();
    await admin.rpc("release_expired_sponsorship_payments", {
      p_sponsorship_id: null,
    });

    const { data, error } = await admin
      .from("sponsorship_payments")
      .select("id, status, paid_at")
      .eq("id", id)
      .maybeSingle();

    if (error || !data) {
      return { ok: false, message: "Pagamento não encontrado." };
    }

    return {
      ok: true,
      status: data.status as SponsorshipPaymentOrder["status"],
      paidAt: data.paid_at ?? null,
    };
  } catch (error) {
    console.error("getSponsorshipPaymentStatus", error);
    return { ok: false, message: "Não foi possível consultar o pagamento." };
  }
}

export async function cancelSponsorshipPublic(input: {
  token: string;
}): Promise<{
  ok: boolean;
  message?: string;
  alreadyCancelled?: boolean;
  whatsappSent?: boolean;
  sponsorship?: PublicSponsorshipPortal;
}> {
  const rate = await consumeActionRateLimit({
    bucket: "action:sponsorship-cancel",
    limit: 10,
    windowSeconds: 600,
  });
  if (!rate.ok) {
    return { ok: false, message: rate.message };
  }

  const token = input.token.trim();
  if (!token) {
    return { ok: false, message: "Link inválido." };
  }

  try {
    const admin = adminOrThrow();
    const { data, error } = await admin.rpc("cancel_sponsorship_public", {
      p_token: token,
    });

    if (error) {
      return {
        ok: false,
        message: error.message || "Não foi possível cancelar o apadrinhamento.",
      };
    }

    const payload = data as {
      ok?: boolean;
      message?: string;
      already_cancelled?: boolean;
      status?: string;
      sponsor_name?: string;
      sponsor_phone?: string;
      cat_name?: string;
    } | null;

    if (!payload?.ok) {
      return {
        ok: false,
        message:
          payload?.message || "Não foi possível cancelar o apadrinhamento.",
      };
    }

    const alreadyCancelled = Boolean(payload.already_cancelled);
    const phone = String(payload.sponsor_phone ?? "").trim();
    const sponsorName = String(payload.sponsor_name ?? "");
    const catName = String(payload.cat_name ?? "");
    let whatsappSent = false;

    if (!alreadyCancelled && phone && isEvolutionConfigured()) {
      try {
        await sendWhatsAppText({
          phone,
          text: getSponsorshipCancelWhatsAppMessage({
            sponsorName,
            catName,
          }),
        });
        whatsappSent = true;
      } catch (whatsError) {
        console.error("cancelSponsorshipPublic whatsapp", whatsError);
      }
    }

    const refreshed = await loadSponsorshipByToken(token);
    const fallbackMessage = alreadyCancelled
      ? payload.status === "encerrado"
        ? "Este apadrinhamento já estava encerrado."
        : "Este apadrinhamento já estava cancelado."
      : "Apadrinhamento cancelado.";
    return {
      ok: true,
      alreadyCancelled,
      whatsappSent,
      sponsorship: refreshed.sponsorship,
      message: String(payload.message ?? fallbackMessage),
    };
  } catch (error) {
    console.error("cancelSponsorshipPublic", error);
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Não foi possível cancelar o apadrinhamento.",
    };
  }
}

export async function createSponsorshipPeriodDonation(input: {
  token: string;
}): Promise<{
  ok: boolean;
  message?: string;
  order?: SponsorshipPaymentOrder;
}> {
  const rate = await consumeActionRateLimit({
    bucket: "action:sponsorship-period",
    limit: 15,
    windowSeconds: 600,
  });
  if (!rate.ok) {
    return { ok: false, message: rate.message };
  }

  const token = input.token.trim();
  if (!token) {
    return { ok: false, message: "Link inválido." };
  }

  try {
    const admin = adminOrThrow();
    const { data, error } = await admin.rpc(
      "create_sponsorship_period_payment",
      { p_token: token }
    );

    if (error) {
      return {
        ok: false,
        message: error.message || "Não foi possível gerar o pagamento do mês.",
      };
    }

    const created = data as {
      ok?: boolean;
      sponsorship_id?: string;
      payment_id?: string;
      public_token?: string;
      amount_cents?: number;
      expires_at?: string;
      cat_id?: string;
    } | null;

    if (!created?.ok || !created.payment_id || !created.sponsorship_id) {
      return {
        ok: false,
        message: "Não foi possível gerar o pagamento do mês.",
      };
    }

    const releasePayment = async () => {
      try {
        await admin
          .from("sponsorship_payments")
          .update({ expires_at: "1970-01-01T00:00:00" })
          .eq("id", created.payment_id)
          .eq("status", "awaiting_payment");
        await admin.rpc("release_expired_sponsorship_payments", {
          p_sponsorship_id: created.sponsorship_id,
        });
      } catch (releaseError) {
        console.error("release period payment after pix failure", releaseError);
      }
    };

    await admin.rpc("set_sponsorship_payment_method", {
      p_payment_id: created.payment_id,
      p_payment_method: "pix",
    });

    const amountCents = Number(created.amount_cents ?? 0);
    const catName = await loadCatName(String(created.cat_id ?? ""));
    let pix;
    try {
      pix = await createPixPayment({
        orderId: created.payment_id,
        amountCents,
        description: `Apadrinhamento · ${catName}`,
        productKind: "apadrinha",
        campaignId: String(created.sponsorship_id),
        campaignTitle: catName,
        buyerPhone: "",
        expirationMinutes: 30,
        notificationUrl: sponsorshipWebhookUrl(),
      });
    } catch (pixError) {
      await releasePayment();
      throw pixError;
    }

    const { error: attachError } = await admin.rpc(
      "attach_sponsorship_payment_pix",
      {
        p_payment_id: created.payment_id,
        p_mp_payment_id: pix.id,
        p_pix_copy_paste: pix.qrCode,
        p_pix_qr_base64: pix.qrCodeBase64,
      }
    );

    if (attachError) {
      await releasePayment();
      return {
        ok: false,
        message:
          attachError.message ||
          "Não foi possível montar o Pix. Tente de novo.",
      };
    }

    return {
      ok: true,
      order: {
        id: created.payment_id,
        status: "awaiting_payment",
        amountCents,
        paymentMethod: "pix",
        pixCopyPaste: pix.qrCode,
        pixQrBase64: pix.qrCodeBase64,
        pixTicketUrl: pix.ticketUrl || undefined,
        expiresAt: created.expires_at ?? null,
        paidAt: null,
        publicToken: String(created.public_token ?? token),
        sponsorshipId: created.sponsorship_id,
      },
    };
  } catch (error) {
    console.error("createSponsorshipPeriodDonation", error);
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Não foi possível gerar o Pix agora.",
    };
  }
}

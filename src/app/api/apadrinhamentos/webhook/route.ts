import { NextRequest, NextResponse } from "next/server";

import {
  fetchMercadoPagoPayment,
  parseMercadoPagoOrderId,
  verifyMercadoPagoWebhookSignature,
} from "@/lib/mercadopago";
import { notifySponsorshipPaidSideEffects } from "@/lib/notifySponsorshipPaid";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      data?: { id?: string | number };
      type?: string;
      action?: string;
      id?: string | number;
    };

    const queryId =
      request.nextUrl.searchParams.get("data.id") ||
      request.nextUrl.searchParams.get("id") ||
      "";
    const dataId = String(body.data?.id ?? body.id ?? queryId).trim();
    if (!dataId) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const valid = await verifyMercadoPagoWebhookSignature({
      xSignature: request.headers.get("x-signature"),
      xRequestId: request.headers.get("x-request-id"),
      dataId,
    });
    if (!valid) {
      return NextResponse.json(
        { ok: false, message: "Assinatura inválida" },
        { status: 401 }
      );
    }

    const payment = await fetchMercadoPagoPayment(dataId);
    if (payment.status !== "approved") {
      return NextResponse.json({ ok: true, status: payment.status });
    }

    const paymentId = parseMercadoPagoOrderId(payment.externalReference);
    if (!paymentId) {
      return NextResponse.json(
        { ok: false, message: "Sem referência" },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "Admin ausente" },
        { status: 500 }
      );
    }

    const { data, error } = await admin.rpc("mark_sponsorship_payment_paid", {
      p_payment_id: paymentId,
      p_mp_payment_id: payment.id,
      p_amount_cents: payment.transactionAmountCents,
    });

    if (error) {
      console.error("mark_sponsorship_payment_paid webhook", error);
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 500 }
      );
    }

    const result = data as {
      ok?: boolean;
      status?: string;
      duplicate?: boolean;
      message?: string;
      notify_push?: boolean;
      notify_whatsapp?: boolean;
    } | null;

    if (!result?.ok) {
      return NextResponse.json(
        { ok: false, message: result?.message || "Falha ao marcar pago" },
        { status: 400 }
      );
    }

    let notifications = { push: false, whatsapp: false };
    if (result.status === "paid" && !result.duplicate) {
      notifications = await notifySponsorshipPaidSideEffects(paymentId, {
        notifyPush: result.notify_push !== false,
        notifyWhatsapp: result.notify_whatsapp === true,
      });
    }

    return NextResponse.json({
      ok: true,
      status: result.status,
      duplicate: Boolean(result.duplicate),
      ...notifications,
    });
  } catch (error) {
    console.error("apadrinhamentos webhook", error);
    return NextResponse.json(
      { ok: false, message: "Erro interno" },
      { status: 500 }
    );
  }
}

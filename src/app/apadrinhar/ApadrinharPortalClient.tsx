"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";

import {
  cancelSponsorshipPublic,
  createSponsorshipPeriodDonation,
  getSponsorshipPaymentStatus,
  loadSponsorshipByToken,
} from "@/app/apadrinhar/actions";
import { SiteAlert, type SiteAlertState } from "@/components/SiteAlert";
import { PawMark } from "@/components/PawMark";
import { formatCatSexLabel } from "@/lib/availableCats";
import { pixQrImageUrl } from "@/lib/pixBrCode";
import {
  formatCentsBrl,
  formatPaymentStatusLabel,
  formatPeriodYm,
  getSponsorshipPortalUrl,
  type PublicSponsorshipPortal,
  type SponsorshipPaymentOrder,
} from "@/lib/sponsorships";

function parseExpiresAtMs(value: string | null): number | null {
  if (!value) return null;
  const raw = value.trim().replace(" ", "T");
  if (!raw) return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const ms = new Date(raw).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = new Date(`${raw}-03:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function ApadrinharPortalClient({
  initialSponsorship,
}: {
  initialSponsorship: PublicSponsorshipPortal;
}) {
  const [sponsorship, setSponsorship] = useState(initialSponsorship);
  const [activeOrder, setActiveOrder] =
    useState<SponsorshipPaymentOrder | null>(null);
  const [alert, setAlert] = useState<SiteAlertState>(null);
  const [pending, startTransition] = useTransition();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const portalUrl = getSponsorshipPortalUrl(sponsorship.publicToken);
  const expiresAtMs = useMemo(
    () => parseExpiresAtMs(activeOrder?.expiresAt ?? null),
    [activeOrder?.expiresAt]
  );
  const remainingMs =
    expiresAtMs == null ? null : Math.max(0, expiresAtMs - nowMs);

  const paidMonths = useMemo(
    () => sponsorship.payments.filter((item) => item.status === "paid"),
    [sponsorship.payments]
  );

  useEffect(() => {
    if (!activeOrder || activeOrder.status !== "awaiting_payment") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeOrder]);

  useEffect(() => {
    if (!activeOrder || activeOrder.status !== "awaiting_payment") return;

    let cancelled = false;
    const poll = async () => {
      const result = await getSponsorshipPaymentStatus(activeOrder.id);
      if (cancelled || !result.ok) return;
      if (result.status === "paid") {
        setActiveOrder((current) =>
          current
            ? {
                ...current,
                status: "paid",
                paidAt: result.paidAt ?? current.paidAt,
              }
            : current
        );
        const refreshed = await loadSponsorshipByToken(sponsorship.publicToken);
        if (refreshed.ok && refreshed.sponsorship) {
          setSponsorship(refreshed.sponsorship);
        }
        setAlert({
          title: "Pagamento confirmado",
          message: "Obrigado! Este mês já está registrado.",
          tone: "success",
        });
      } else if (result.status === "expired") {
        setActiveOrder((current) =>
          current ? { ...current, status: "expired" } : current
        );
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeOrder, sponsorship.publicToken]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setAlert({
        title: "Não copiou",
        message: "Selecione o link e copie manualmente.",
        tone: "error",
      });
    }
  }

  function handlePayMonth() {
    startTransition(async () => {
      const result = await createSponsorshipPeriodDonation({
        token: sponsorship.publicToken,
      });
      if (!result.ok || !result.order) {
        setAlert({
          title: "Não foi possível pagar",
          message: result.message || "Tente de novo.",
          tone: "error",
        });
        return;
      }
      setActiveOrder(result.order);
      setAlert({
        title: "Pix gerado",
        message: "Pague em até 5 minutos. A confirmação é automática.",
        tone: "success",
      });
    });
  }

  async function copyPix() {
    if (!activeOrder?.pixCopyPaste) return;
    try {
      await navigator.clipboard.writeText(activeOrder.pixCopyPaste);
      setAlert({
        title: "Pix copiado",
        message: "Cole no app do seu banco.",
        tone: "success",
      });
    } catch {
      setAlert({
        title: "Não copiou",
        message: "Selecione o código e copie manualmente.",
        tone: "error",
      });
    }
  }

  const showPix =
    activeOrder?.status === "awaiting_payment" &&
    Boolean(activeOrder.pixCopyPaste || activeOrder.pixTicketUrl);

  const qrSrc = activeOrder?.pixQrBase64
    ? `data:image/png;base64,${activeOrder.pixQrBase64}`
    : activeOrder?.pixCopyPaste
      ? pixQrImageUrl(activeOrder.pixCopyPaste)
      : null;

  return (
    <div className="flex flex-col gap-5">
      <SiteAlert alert={alert} onClose={() => setAlert(null)} />

      <div className="overflow-hidden rounded-[1.75rem] border border-white/70 bg-white/90 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
        {sponsorship.cat.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={sponsorship.cat.photoUrl}
            alt={sponsorship.cat.name}
            className="aspect-[4/5] max-h-72 w-full object-cover sm:aspect-[16/10]"
          />
        ) : (
          <div className="flex aspect-[16/10] w-full items-center justify-center bg-brand-bg text-brand-dark">
            <PawMark className="h-12 w-12 opacity-70" />
          </div>
        )}
        <div className="space-y-2 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
            Seu apadrinhamento
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            {sponsorship.cat.name}
          </h1>
          <p className="text-sm text-stone-600">
            {formatCatSexLabel(sponsorship.cat.sex)} ·{" "}
            {formatCentsBrl(sponsorship.amountCents)}/mês · dia{" "}
            {sponsorship.billingDay}
          </p>
        </div>
      </div>

      {sponsorship.catAdopted || sponsorship.status === "encerrado" ? (
        <div className="rounded-[1.75rem] border border-emerald-200/80 bg-emerald-50/90 px-5 py-5">
          <p className="text-lg font-semibold text-emerald-950">
            {sponsorship.cat.name} foi adotado
          </p>
          <p className="mt-2 text-sm leading-relaxed text-emerald-900">
            Obrigado por ter cuidado dele até aqui. Seu apadrinhamento foi
            encerrado e não há novas cobranças.
          </p>
        </div>
      ) : sponsorship.status === "cancelado" ? (
        <div className="rounded-[1.75rem] border border-stone-200 bg-stone-50 px-5 py-5">
          <p className="text-lg font-semibold text-stone-900">
            Apadrinhamento cancelado
          </p>
          <p className="mt-2 text-sm leading-relaxed text-stone-700">
            Você não receberá mais lembretes deste apadrinhamento. Se um dia
            quiser voltar a ajudar {sponsorship.cat.name}, a porta do Recanto
            continua aberta.
          </p>
        </div>
      ) : sponsorship.status === "pausado" ? (
        <div className="rounded-[1.75rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
          Este apadrinhamento está pausado. Fale com o Recanto se quiser
          reativar.
        </div>
      ) : null}

      <div className="rounded-[1.75rem] border border-white/70 bg-white/90 p-5 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
        <p className="text-sm font-semibold text-stone-900">
          Guarde este link
        </p>
        <p className="mt-1 text-xs text-stone-500">
          Com ele você acompanha os meses pagos e o status do gatinho.
        </p>
        <p className="mt-3 break-all rounded-2xl bg-stone-50 px-3 py-2 text-xs text-stone-700">
          {portalUrl}
        </p>
        <button
          type="button"
          onClick={() => void copyLink()}
          className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-2xl bg-brand-dark px-4 text-sm font-semibold text-white"
        >
          {copied ? "Link copiado" : "Copiar meu link"}
        </button>
      </div>

      {showPix && activeOrder ? (
        <div className="rounded-[1.75rem] border border-white/70 bg-white/90 p-5 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
          <p className="text-base font-semibold text-stone-900">
            Pague {formatCentsBrl(activeOrder.amountCents)} via Pix
          </p>
          {remainingMs != null ? (
            <p className="mt-1 text-sm text-stone-600">
              Expira em {formatCountdown(remainingMs)}
            </p>
          ) : null}
          {qrSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrSrc}
              alt="QR Code Pix"
              className="mx-auto mt-4 h-52 w-52 rounded-2xl border border-stone-200 bg-white p-2"
            />
          ) : null}
          {activeOrder.pixCopyPaste ? (
            <div className="mt-4 space-y-2">
              <textarea
                readOnly
                value={activeOrder.pixCopyPaste}
                className="min-h-24 w-full rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-700"
              />
              <button
                type="button"
                onClick={() => void copyPix()}
                className="inline-flex h-11 w-full items-center justify-center rounded-2xl bg-brand-dark px-4 text-sm font-semibold text-white"
              >
                Copiar Pix
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!sponsorship.catAdopted &&
      sponsorship.canPayCurrentPeriod &&
      !showPix &&
      sponsorship.status !== "cancelado" ? (
        <button
          type="button"
          disabled={pending || cancelling}
          onClick={handlePayMonth}
          className="inline-flex h-12 w-full items-center justify-center rounded-2xl bg-brand-dark px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending
            ? "Gerando Pix..."
            : `Pagar mês atual (${formatCentsBrl(sponsorship.amountCents)})`}
        </button>
      ) : null}

      {!sponsorship.catAdopted &&
      sponsorship.status !== "cancelado" &&
      sponsorship.status !== "encerrado" ? (
        <div className="rounded-[1.75rem] border border-rose-200/80 bg-rose-50/70 p-5">
          {!confirmCancel ? (
            <button
              type="button"
              disabled={cancelling || pending}
              onClick={() => setConfirmCancel(true)}
              className="inline-flex h-11 w-full items-center justify-center rounded-2xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-800"
            >
              Cancelar apadrinhamento
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm leading-relaxed text-rose-950">
                Tem certeza? Vamos sentir falta do seu apoio ao{" "}
                {sponsorship.cat.name}. Você não receberá mais lembretes deste
                apadrinhamento.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setConfirmCancel(false)}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => {
                    void (async () => {
                      try {
                        setCancelling(true);
                        const result = await cancelSponsorshipPublic({
                          token: sponsorship.publicToken,
                        });
                        if (!result.ok) {
                          setAlert({
                            title: "Não cancelou",
                            message:
                              result.message ||
                              "Tente de novo em instantes.",
                            tone: "error",
                          });
                          return;
                        }
                        if (result.sponsorship) {
                          setSponsorship(result.sponsorship);
                        } else {
                          setSponsorship((current) => ({
                            ...current,
                            status: "cancelado",
                            canPayCurrentPeriod: false,
                          }));
                        }
                        setActiveOrder(null);
                        setConfirmCancel(false);
                        setAlert({
                          title: result.alreadyCancelled
                            ? "Já cancelado"
                            : "Apadrinhamento cancelado",
                          message:
                            result.message ||
                            (result.whatsappSent
                              ? "Enviamos uma mensagem no seu WhatsApp. Sentiremos sua falta."
                              : "Apadrinhamento cancelado."),
                          tone: "info",
                        });
                      } finally {
                        setCancelling(false);
                      }
                    })();
                  }}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-rose-700 px-4 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {cancelling ? "Cancelando..." : "Sim, cancelar"}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      <div className="rounded-[1.75rem] border border-white/70 bg-white/90 p-5 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
        <div className="mb-3 flex items-end justify-between gap-3">
          <p className="text-base font-semibold text-stone-900">
            Meses doados
          </p>
          <p className="text-xs text-stone-500">
            {paidMonths.length}{" "}
            {paidMonths.length === 1 ? "mês pago" : "meses pagos"}
          </p>
        </div>

        {sponsorship.payments.length === 0 ? (
          <p className="text-sm text-stone-500">
            Nenhum pagamento registrado ainda.
          </p>
        ) : (
          <ul className="space-y-3">
            {sponsorship.payments.map((payment) => (
              <li
                key={payment.id}
                className="flex items-center justify-between gap-3 border-b border-stone-100 pb-3 last:border-b-0 last:pb-0"
              >
                <div>
                  <p className="text-sm font-medium text-stone-900">
                    {formatPeriodYm(payment.periodYm)}
                  </p>
                  <p className="text-xs text-stone-500">
                    {formatCentsBrl(payment.amountCents)}
                    {payment.paymentMethod === "credit_card"
                      ? " · Cartão"
                      : payment.paymentMethod === "subscription"
                        ? " · Assinatura"
                        : " · Pix"}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    payment.status === "paid"
                      ? "bg-emerald-100 text-emerald-800"
                      : payment.status === "awaiting_payment"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-stone-100 text-stone-600"
                  }`}
                >
                  {formatPaymentStatusLabel(payment.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-center text-sm">
        <Link
          href="/gatinhos"
          className="font-semibold text-brand-dark hover:text-brand-950"
        >
          Ver gatinhos →
        </Link>
      </p>
    </div>
  );
}

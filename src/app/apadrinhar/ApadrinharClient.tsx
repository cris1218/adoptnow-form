"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  createSponsorshipDonation,
  getSponsorshipPaymentStatus,
  paySponsorshipWithCard,
} from "@/app/apadrinhar/actions";
import { SiteAlert, type SiteAlertState } from "@/components/SiteAlert";
import { FieldError, fieldBorderClass } from "@/components/FormFields";
import { PawMark } from "@/components/PawMark";
import {
  formatApproximateAge,
  formatCatSexLabel,
  formatFivFelvResult,
} from "@/lib/availableCats";
import { pixQrImageUrl } from "@/lib/pixBrCode";
import {
  fullNameError,
  maskPhone,
  phoneError,
} from "@/lib/masks";
import {
  cardChargeCentsFromDonation,
  cardFeeCentsFromDonation,
  formatCentsBrl,
  formatSponsorshipCatNeutered,
  getSponsorshipPortalUrl,
  type PublicSponsorshipCat,
  type SponsorshipBillingMode,
  type SponsorshipPaymentOrder,
} from "@/lib/sponsorships";

function CatDetail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-semibold leading-snug text-stone-900">
        {value}
      </p>
    </div>
  );
}

const SHOW_CARD_PAYMENT = true;

const VaquinhaCardBrick = dynamic(
  () =>
    import("@/components/VaquinhaCardBrick").then(
      (mod) => mod.VaquinhaCardBrick
    ),
  {
    ssr: false,
    loading: () => (
      <p className="text-sm text-stone-500">Carregando cartão...</p>
    ),
  }
);

type PayMethod = "pix" | "credit_card";

function parseAmountToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 30) return null;
  return Math.round(value * 100);
}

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

export function ApadrinharClient({ cat }: { cat: PublicSponsorshipCat }) {
  const [sponsorName, setSponsorName] = useState("");
  const [sponsorPhone, setSponsorPhone] = useState("");
  const [sponsorEmail, setSponsorEmail] = useState("");
  const [amountText, setAmountText] = useState("50");
  const [payMethod, setPayMethod] = useState<PayMethod>("pix");
  const [nameTouched, setNameTouched] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [activeOrder, setActiveOrder] =
    useState<SponsorshipPaymentOrder | null>(null);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [alert, setAlert] = useState<SiteAlertState>(null);
  const [pending, startTransition] = useTransition();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [cardBrickKey, setCardBrickKey] = useState(0);
  const [cardProcessing, setCardProcessing] = useState(false);
  const [cardWaiting, setCardWaiting] = useState(false);
  const [cardRejectMessage, setCardRejectMessage] = useState<string | null>(
    null
  );
  const [linkCopied, setLinkCopied] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const lightboxRef = useRef<HTMLDialogElement>(null);

  const amountCents = useMemo(
    () => parseAmountToCents(amountText),
    [amountText]
  );
  const nameError = fullNameError(sponsorName);
  const phoneErr = phoneError(sponsorPhone);
  const billingMode: SponsorshipBillingMode = "manual";

  const expiresAtMs = useMemo(
    () => parseExpiresAtMs(activeOrder?.expiresAt ?? null),
    [activeOrder?.expiresAt]
  );
  const remainingMs =
    expiresAtMs == null ? null : Math.max(0, expiresAtMs - nowMs);

  useEffect(() => {
    if (!activeOrder || activeOrder.status !== "awaiting_payment") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeOrder]);

  useEffect(() => {
    const dialog = lightboxRef.current;
    if (!dialog) return;
    if (lightboxOpen) {
      if (!dialog.open) dialog.showModal();
      document.body.style.overflow = "hidden";
    } else {
      if (dialog.open) dialog.close();
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [lightboxOpen]);

  useEffect(() => {
    if (!activeOrder || activeOrder.status !== "awaiting_payment") return;
    if (paymentConfirmed) return;

    let cancelled = false;
    const poll = async () => {
      const result = await getSponsorshipPaymentStatus(activeOrder.id);
      if (cancelled || !result.ok) return;
      if (result.status === "paid") {
        setPaymentConfirmed(true);
        setActiveOrder((current) =>
          current
            ? {
                ...current,
                status: "paid",
                paidAt: result.paidAt ?? current.paidAt,
              }
            : current
        );
        setCardModalOpen(false);
        setAlert({
          title: "Apadrinhamento confirmado",
          message: "Obrigado por cuidar deste gatinho!",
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
  }, [activeOrder, paymentConfirmed]);

  function showAlert(
    title: string,
    message: string,
    tone: NonNullable<SiteAlertState>["tone"]
  ) {
    setAlert({ title, message, tone });
  }

  function validateSponsor(): boolean {
    setNameTouched(true);
    setPhoneTouched(true);
    if (nameError || phoneErr) return false;
    if (amountCents == null) {
      showAlert("Valor", "Informe um valor mensal de pelo menos R$ 30,00.", "error");
      return false;
    }
    return true;
  }

  function handleDonatePix() {
    if (!validateSponsor()) return;

    startTransition(async () => {
      const result = await createSponsorshipDonation({
        catId: cat.id,
        amountText,
        sponsorName,
        sponsorPhone,
        sponsorEmail,
        billingMode,
      });
      if (!result.ok || !result.order) {
        showAlert(
          "Não foi possível continuar",
          result.message || "Tente de novo.",
          "error"
        );
        return;
      }
      setPaymentConfirmed(false);
      setActiveOrder(result.order);
      showAlert(
        "Pix gerado",
        "Pague em até 5 minutos. A confirmação é automática.",
        "success"
      );
    });
  }

  function openCardModal() {
    if (!validateSponsor()) return;
    setCardRejectMessage(null);
    setCardWaiting(false);
    setCardProcessing(false);
    setCardBrickKey((current) => current + 1);
    setCardModalOpen(true);
  }

  function closeCardModal() {
    if (cardProcessing || cardWaiting) return;
    setCardModalOpen(false);
    setCardRejectMessage(null);
  }

  async function handleDonateCard(data: {
    cardToken: string;
    paymentMethodId: string;
    issuerId?: string | number | null;
    installments: number;
  }) {
    setCardRejectMessage(null);
    setCardProcessing(true);
    try {
      const result = await paySponsorshipWithCard({
        catId: cat.id,
        amountText,
        sponsorName,
        sponsorPhone,
        sponsorEmail,
        billingMode,
        cardToken: data.cardToken,
        paymentMethodId: data.paymentMethodId,
        issuerId: data.issuerId,
        installments: data.installments,
      });

      if (!result.ok || !result.order) {
        setCardRejectMessage(
          result.message || "Pagamento recusado. Tente outro cartão."
        );
        setCardBrickKey((current) => current + 1);
        throw new Error(result.message || "Pagamento recusado");
      }

      setActiveOrder(result.order);

      if (result.order.status === "paid") {
        setPaymentConfirmed(true);
        setCardModalOpen(false);
        setCardWaiting(false);
        showAlert(
          "Apadrinhamento confirmado",
          "Obrigado por cuidar deste gatinho!",
          "success"
        );
        return;
      }

      setCardWaiting(true);
      setPaymentConfirmed(false);
    } finally {
      setCardProcessing(false);
    }
  }

  async function copyPix() {
    if (!activeOrder?.pixCopyPaste) return;
    try {
      await navigator.clipboard.writeText(activeOrder.pixCopyPaste);
      showAlert("Pix copiado", "Cole no app do seu banco.", "success");
    } catch {
      showAlert(
        "Não copiou",
        "Selecione o código e copie manualmente.",
        "error"
      );
    }
  }

  const showPix =
    Boolean(activeOrder) &&
    activeOrder?.status === "awaiting_payment" &&
    activeOrder.paymentMethod === "pix" &&
    Boolean(activeOrder.pixCopyPaste || activeOrder.pixTicketUrl);

  const qrSrc = activeOrder?.pixQrBase64
    ? `data:image/png;base64,${activeOrder.pixQrBase64}`
    : activeOrder?.pixCopyPaste
      ? pixQrImageUrl(activeOrder.pixCopyPaste)
      : null;

  const showForm = !showPix && !paymentConfirmed;
  const cardChargeCents =
    amountCents != null ? cardChargeCentsFromDonation(amountCents) : 0;
  const cardFeeCents =
    amountCents != null ? cardFeeCentsFromDonation(amountCents) : 0;
  const personalLink = activeOrder?.publicToken
    ? getSponsorshipPortalUrl(activeOrder.publicToken)
    : "";
  const fivLabel = formatFivFelvResult(cat.fiv);
  const felvLabel = formatFivFelvResult(cat.felv);

  async function copyPersonalLink() {
    if (!personalLink) return;
    try {
      await navigator.clipboard.writeText(personalLink);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      showAlert(
        "Não copiou",
        "Selecione o link e copie manualmente.",
        "error"
      );
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <SiteAlert alert={alert} onClose={() => setAlert(null)} />

      <div className="overflow-hidden rounded-[1.75rem] border border-white/70 bg-white/90 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
        {cat.photoUrl ? (
          <button
            type="button"
            aria-label={`Ampliar foto de ${cat.name}`}
            onClick={() => setLightboxOpen(true)}
            className="block w-full cursor-zoom-in border-0 bg-transparent p-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cat.photoUrl}
              alt={cat.name}
              className="aspect-[4/5] max-h-80 w-full object-cover sm:aspect-[16/10]"
            />
          </button>
        ) : (
          <div className="flex aspect-[16/10] w-full items-center justify-center bg-brand-bg text-brand-dark">
            <PawMark className="h-12 w-12 opacity-70" />
          </div>
        )}
        <div className="space-y-4 p-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">
              {cat.name}
            </h1>
            <p className="text-sm text-stone-600">
              {formatCatSexLabel(cat.sex)}
              {cat.hasSponsor
                ? ` · já tem ${cat.activeSponsorsCount} ${
                    cat.activeSponsorsCount === 1 ? "padrinho" : "padrinhos"
                  }`
                : ""}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-2xl border border-stone-200 bg-stone-50/80 p-3">
            <CatDetail
              label="Cor do pelo"
              value={cat.furColor || "Não informada"}
            />
            <CatDetail
              label="Idade aprox."
              value={formatApproximateAge(cat.birthDateApprox)}
            />
            <CatDetail
              label="Castração"
              value={formatSponsorshipCatNeutered(cat.sex, cat.neutered)}
            />
            {fivLabel ? <CatDetail label="FIV" value={fivLabel} /> : null}
            {felvLabel ? <CatDetail label="FELV" value={felvLabel} /> : null}
          </div>

          <p className="text-sm leading-relaxed text-stone-600">
            Apadrinhar {cat.name} é um gesto de carinho enquanto{" "}
            {cat.sex === "femea" ? "ela" : "ele"} espera a família certa. Com um
            valor mensal você ajuda no cuidado do dia a dia.
          </p>
        </div>
      </div>

      {paymentConfirmed ? (
        <div className="rounded-[1.75rem] border border-emerald-200/80 bg-emerald-50/90 px-5 py-5 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
          <p className="text-lg font-semibold text-emerald-950">
            Obrigado por apadrinhar {cat.name}!
          </p>
          <p className="mt-2 text-sm text-emerald-900">
            Seu pagamento deste mês foi confirmado
            {activeOrder?.amountCents
              ? ` (${formatCentsBrl(activeOrder.amountCents)})`
              : ""}
            .
          </p>

          {personalLink ? (
            <div className="mt-4 rounded-2xl border border-emerald-200 bg-white/80 p-4">
              <p className="text-sm font-semibold text-stone-900">
                Seu link do apadrinhamento
              </p>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Guarde este link: nele você vê os meses pagos e se{" "}
                {cat.name} for adotado.
              </p>
              <p className="mt-3 break-all rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-700">
                {personalLink}
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void copyPersonalLink()}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-brand-dark px-4 text-sm font-semibold text-white"
                >
                  {linkCopied ? "Link copiado" : "Copiar link"}
                </button>
                <Link
                  href={personalLink}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl border border-brand-dark px-4 text-sm font-semibold text-brand-dark"
                >
                  Abrir meu portal
                </Link>
              </div>
            </div>
          ) : null}

          <Link
            href="/gatinhos"
            className="mt-4 inline-flex text-sm font-semibold text-brand-dark hover:text-brand-950"
          >
            Voltar aos gatinhos →
          </Link>
        </div>
      ) : null}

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

      {showForm ? (
        <div className="rounded-[1.75rem] border border-white/70 bg-white/90 p-5 shadow-[0_18px_50px_rgba(14,90,88,0.12)]">
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-stone-700">
                Seu nome
              </label>
              <input
                value={sponsorName}
                onChange={(event) => setSponsorName(event.target.value)}
                onBlur={() => setNameTouched(true)}
                className={`h-11 w-full rounded-2xl border bg-white px-3 text-sm ${fieldBorderClass(
                  nameTouched && Boolean(nameError)
                )}`}
                placeholder="Nome completo"
                autoComplete="name"
              />
              {nameTouched && nameError ? (
                <FieldError id="sponsor-name-error" message={nameError} />
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-stone-700">
                WhatsApp
              </label>
              <input
                value={sponsorPhone}
                onChange={(event) =>
                  setSponsorPhone(maskPhone(event.target.value))
                }
                onBlur={() => setPhoneTouched(true)}
                className={`h-11 w-full rounded-2xl border bg-white px-3 text-sm ${fieldBorderClass(
                  phoneTouched && Boolean(phoneErr)
                )}`}
                placeholder="(00) 00000-0000"
                inputMode="tel"
                autoComplete="tel"
              />
              {phoneTouched && phoneErr ? (
                <FieldError id="sponsor-phone-error" message={phoneErr} />
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-stone-700">
                E-mail (opcional)
              </label>
              <input
                value={sponsorEmail}
                onChange={(event) => setSponsorEmail(event.target.value)}
                className="h-11 w-full rounded-2xl border border-stone-200 bg-white px-3 text-sm"
                placeholder="email@exemplo.com"
                inputMode="email"
                autoComplete="email"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-stone-700">
                Valor mensal (R$)
              </label>
              <input
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                className="h-11 w-full rounded-2xl border border-stone-200 bg-white px-3 text-sm"
                placeholder="50,00"
                inputMode="decimal"
              />
              <p className="mt-1 text-xs text-stone-500">Mínimo R$ 30,00</p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-stone-700">
                Como quer pagar este mês
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayMethod("pix")}
                  className={`h-11 rounded-2xl border text-sm font-semibold ${
                    payMethod === "pix"
                      ? "border-brand-dark bg-brand-dark text-white"
                      : "border-stone-300 bg-white text-stone-800"
                  }`}
                >
                  Pix
                </button>
                {SHOW_CARD_PAYMENT ? (
                  <button
                    type="button"
                    onClick={() => setPayMethod("credit_card")}
                    className={`h-11 rounded-2xl border text-sm font-semibold ${
                      payMethod === "credit_card"
                        ? "border-brand-dark bg-brand-dark text-white"
                        : "border-stone-300 bg-white text-stone-800"
                    }`}
                  >
                    Cartão
                  </button>
                ) : null}
              </div>
              {payMethod === "credit_card" && amountCents != null ? (
                <p className="text-xs text-stone-500">
                  No cartão cobramos {formatCentsBrl(cardChargeCents)} (inclui
                  taxa de {formatCentsBrl(cardFeeCents)}).
                </p>
              ) : null}
            </div>

            {payMethod === "pix" ? (
              <button
                type="button"
                disabled={pending}
                onClick={handleDonatePix}
                className="inline-flex h-12 w-full items-center justify-center rounded-2xl bg-brand-dark px-4 text-sm font-semibold text-white disabled:opacity-60"
              >
                {pending ? "Gerando Pix..." : "Apadrinhar com Pix"}
              </button>
            ) : (
              <button
                type="button"
                disabled={pending}
                onClick={openCardModal}
                className="inline-flex h-12 w-full items-center justify-center rounded-2xl bg-brand-dark px-4 text-sm font-semibold text-white disabled:opacity-60"
              >
                Apadrinhar com cartão
              </button>
            )}
          </div>
        </div>
      ) : null}

      {cardModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[1.75rem] bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold text-stone-900">
                  Cartão · {cat.name}
                </p>
                {amountCents != null ? (
                  <p className="mt-1 text-sm text-stone-600">
                    Total {formatCentsBrl(cardChargeCents)}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={closeCardModal}
                className="text-2xl leading-none text-stone-500"
                aria-label="Fechar"
              >
                ×
              </button>
            </div>
            {cardRejectMessage ? (
              <p className="mb-3 rounded-2xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {cardRejectMessage}
              </p>
            ) : null}
            {cardWaiting ? (
              <p className="text-sm text-stone-600">
                Aguardando confirmação do pagamento...
              </p>
            ) : amountCents != null ? (
              <VaquinhaCardBrick
                amountCents={cardChargeCents}
                brickKey={String(cardBrickKey)}
                disabled={cardProcessing}
                onPay={handleDonateCard}
                onError={(message) => setCardRejectMessage(message)}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      <dialog
        ref={lightboxRef}
        aria-label={`Foto de ${cat.name}`}
        onClose={() => setLightboxOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setLightboxOpen(false);
        }}
        className="recanto-lightbox fixed inset-0 z-50 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0 open:flex"
      >
        <div
          className="relative flex h-full w-full items-center justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))]"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setLightboxOpen(false);
            }}
            className="recanto-lightbox-ui absolute right-4 top-[max(0.75rem,env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl font-bold leading-none text-stone-800 shadow-lg"
            aria-label="Fechar foto"
          >
            ×
          </button>
          {cat.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cat.photoUrl}
              alt={cat.name}
              className="recanto-lightbox-image max-h-full max-w-full object-contain"
              onClick={(event) => event.stopPropagation()}
            />
          ) : null}
        </div>
      </dialog>
    </div>
  );
}

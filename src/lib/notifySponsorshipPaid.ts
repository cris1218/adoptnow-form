import { isEvolutionConfigured, sendWhatsAppText } from "@/lib/evolution";
import { notifyStaffSponsorshipPaid } from "@/lib/notifyStaff";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  getSponsorshipPortalUrl,
  getSponsorshipThanksWhatsAppMessage,
} from "@/lib/sponsorships";

export async function notifySponsorshipPaidSideEffects(
  paymentId: string,
  options?: {
    notifyPush?: boolean;
    notifyWhatsapp?: boolean;
  }
): Promise<{
  push: boolean;
  whatsapp: boolean;
}> {
  const notifyPush = options?.notifyPush !== false;
  const notifyWhatsapp = options?.notifyWhatsapp === true;

  const admin = getSupabaseAdmin();
  if (!admin) return { push: false, whatsapp: false };

  const { data, error } = await admin
    .from("sponsorship_payments")
    .select("id, sponsorship_id, amount_cents")
    .eq("id", paymentId)
    .maybeSingle();

  if (error || !data) {
    console.error("notifySponsorshipPaidSideEffects load", error?.message);
    return { push: false, whatsapp: false };
  }

  const { data: sponsorship } = await admin
    .from("sponsorships")
    .select("id, cat_id, is_anonymous, sponsor_id, public_token")
    .eq("id", data.sponsorship_id)
    .maybeSingle();

  if (!sponsorship) return { push: false, whatsapp: false };

  const [{ data: cat }, { data: sponsor }] = await Promise.all([
    admin.from("cats").select("name").eq("id", sponsorship.cat_id).maybeSingle(),
    admin
      .from("sponsors")
      .select("name, phone")
      .eq("id", sponsorship.sponsor_id)
      .maybeSingle(),
  ]);

  const catName = String(cat?.name ?? "").trim() || "gatinho";
  const sponsorName = String(sponsor?.name ?? "");
  const sponsorPhone = String(sponsor?.phone ?? "").trim();
  const portalUrl = getSponsorshipPortalUrl(
    String(sponsorship.public_token ?? "")
  );

  let push = false;
  if (notifyPush) {
    try {
      const sent = await notifyStaffSponsorshipPaid({
        sponsorshipId: String(sponsorship.id),
        paymentId: String(data.id),
        catName,
        isAnonymous: Boolean(sponsorship.is_anonymous),
        sponsorName,
        amountCents: Number(data.amount_cents ?? 0),
      });
      push = sent > 0;
    } catch (err) {
      console.error("notifyStaffSponsorshipPaid", err);
    }
  }

  let whatsapp = false;
  if (notifyWhatsapp && !sponsorPhone) {
    console.warn("sponsorship thanks whatsapp skipped: sem telefone");
  } else if (notifyWhatsapp && !isEvolutionConfigured()) {
    console.warn(
      "sponsorship thanks whatsapp skipped: EVOLUTION_API_URL/KEY ausentes"
    );
  } else if (notifyWhatsapp) {
    try {
      await sendWhatsAppText({
        phone: sponsorPhone,
        text: getSponsorshipThanksWhatsAppMessage({
          sponsorName,
          catName,
          portalUrl,
        }),
      });
      whatsapp = true;
    } catch (err) {
      console.error("sponsorship thanks whatsapp", err);
    }
  }

  return { push, whatsapp };
}

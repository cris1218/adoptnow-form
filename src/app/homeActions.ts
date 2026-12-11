"use server";

import { connection } from "next/server";

import {
  listAvailableAdoptionCats,
  type AvailableAdoptionCat,
} from "@/lib/availableCats";
import {
  mapHomeRaffle,
  mapHomeVaquinha,
  type HomeRaffleCard,
  type HomeVaquinhaCard,
} from "@/lib/home";
import { getSupabaseServer } from "@/lib/supabase";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

async function listCampaignsViaAdmin(): Promise<{
  raffles: HomeRaffleCard[];
  vaquinhas: HomeVaquinhaCard[];
} | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const [rafflesResult, vaquinhasResult, paidOrdersResult] = await Promise.all([
    admin
      .from("raffles")
      .select(
        "id, title, items_description, price_cents, numbers_count, photo_urls, public_token, draw_at, status, created_at"
      )
      .in("status", ["open", "closed", "drawn"])
      .order("created_at", { ascending: false }),
    admin
      .from("vaquinhas")
      .select(
        "id, title, description, goal_cents, photo_urls, public_token, ends_at, status, created_at"
      )
      .in("status", ["open", "closed"])
      .order("created_at", { ascending: false }),
    admin
      .from("vaquinha_orders")
      .select("vaquinha_id, amount_cents")
      .eq("status", "paid"),
  ]);

  if (rafflesResult.error) {
    console.error("listCampaignsViaAdmin raffles", rafflesResult.error);
  }
  if (vaquinhasResult.error) {
    console.error("listCampaignsViaAdmin vaquinhas", vaquinhasResult.error);
  }
  if (paidOrdersResult.error) {
    console.error("listCampaignsViaAdmin orders", paidOrdersResult.error);
  }

  const raisedByVaquinha = new Map<
    string,
    { raisedCents: number; paidCount: number }
  >();
  for (const row of (paidOrdersResult.data ?? []) as Array<{
    vaquinha_id: string;
    amount_cents: number;
  }>) {
    const current = raisedByVaquinha.get(row.vaquinha_id) ?? {
      raisedCents: 0,
      paidCount: 0,
    };
    current.raisedCents += Number(row.amount_cents ?? 0);
    current.paidCount += 1;
    raisedByVaquinha.set(row.vaquinha_id, current);
  }

  const raffles = ((rafflesResult.data ?? []) as Record<string, unknown>[])
    .map(mapHomeRaffle)
    .sort((a, b) => {
      const rank = (status: HomeRaffleCard["status"]) =>
        status === "open" ? 0 : status === "closed" ? 1 : 2;
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return 0;
    });

  const vaquinhas = ((vaquinhasResult.data ?? []) as Record<string, unknown>[])
    .map((row) => {
      const extras = raisedByVaquinha.get(String(row.id ?? ""));
      return mapHomeVaquinha({
        ...row,
        raised_cents: extras?.raisedCents ?? 0,
        paid_count: extras?.paidCount ?? 0,
      });
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "open" ? -1 : 1;
      return 0;
    });

  return { raffles, vaquinhas };
}

async function listCampaignsViaRpc(): Promise<{
  raffles: HomeRaffleCard[];
  vaquinhas: HomeVaquinhaCard[];
}> {
  const supabase = getSupabaseServer();
  const [rafflesResult, vaquinhasResult] = await Promise.all([
    supabase.rpc("list_open_raffles_public"),
    supabase.rpc("list_open_vaquinhas_public"),
  ]);

  if (rafflesResult.error) {
    console.error("list_open_raffles_public", rafflesResult.error);
  }
  if (vaquinhasResult.error) {
    console.error("list_open_vaquinhas_public", vaquinhasResult.error);
  }

  const rafflesPayload = rafflesResult.data as {
    ok?: boolean;
    raffles?: Record<string, unknown>[];
  } | null;
  const vaquinhasPayload = vaquinhasResult.data as {
    ok?: boolean;
    vaquinhas?: Record<string, unknown>[];
  } | null;

  return {
    raffles: Array.isArray(rafflesPayload?.raffles)
      ? rafflesPayload.raffles.map(mapHomeRaffle)
      : [],
    vaquinhas: Array.isArray(vaquinhasPayload?.vaquinhas)
      ? vaquinhasPayload.vaquinhas.map(mapHomeVaquinha)
      : [],
  };
}

export async function loadHomeCampaigns(): Promise<{
  cats: AvailableAdoptionCat[];
  raffles: HomeRaffleCard[];
  vaquinhas: HomeVaquinhaCard[];
}> {
  await connection();

  const supabase = getSupabaseServer();
  const [cats, viaAdmin] = await Promise.all([
    listAvailableAdoptionCats(supabase),
    listCampaignsViaAdmin(),
  ]);

  const campaigns = viaAdmin ?? (await listCampaignsViaRpc());

  return {
    cats,
    raffles: campaigns.raffles,
    vaquinhas: campaigns.vaquinhas,
  };
}

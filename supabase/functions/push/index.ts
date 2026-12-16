// The Hair Lounge: telefon bildirimi gönderen Supabase Edge Function.
// Veritabanı (pg_net) çağırır; x-thl-secret başlığı ile korunur.
// Gerekli gizli değerler (Supabase > Edge Functions > Secrets): VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SECRET
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
webpush.setVapidDetails("https://thehairloungekuafor.com", Deno.env.get("VAPID_PUBLIC")!, Deno.env.get("VAPID_PRIVATE")!);

const GUN = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const AY = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const tarih = (d: string) => { const [y, m, g] = d.split("-").map(Number); const x = new Date(Date.UTC(y, m - 1, g)); return `${g} ${AY[m - 1]} ${GUN[x.getUTCDay()]}`; };
const saat = (t: string) => t.slice(0, 5);

Deno.serve(async (req) => {
  if (req.headers.get("x-thl-secret") !== Deno.env.get("PUSH_SECRET")) return new Response("yetkisiz", { status: 401 });
  const { type, id, user } = await req.json();

  const { data: admins } = await sb.from("admins").select("user_id");
  const adminIds = new Set((admins ?? []).map((a) => a.user_id as string));
  const targets = new Map<string, { title: string; body: string; url: string }>();
  const add = (uid: string | null | undefined, title: string, body: string) => {
    if (!uid || targets.has(uid)) return;
    targets.set(uid, { title, body, url: adminIds.has(uid) ? "/yonetim/" : "/calisan/" });
  };

  const tl = (n: number) => new Intl.NumberFormat("tr-TR").format(Math.round(n || 0)) + " ₺";
  if (type === "test") {
    add(user, "The Hair Lounge", "Bildirimler bu cihazda çalışıyor.");
  } else if (type === "hafta") {
    // Haftalık kapanış: yalnızca yönetim
    const { data: r, error } = await sb.rpc("week_report");
    if (error || !r) return new Response("rapor alınamadı: " + (error?.message ?? ""), { status: 500 });
    const ilk = (n: string) => (n || "").split(" ")[0].toLocaleLowerCase("tr-TR").replace(/^./, (c) => c.toLocaleUpperCase("tr-TR"));
    const berber = (r.staff as { name: string; total: number }[]).filter((x) => x.total > 0).map((x) => `${ilk(x.name)} ${tl(x.total)}`).join(", ");
    const body = `Ciro ${tl(r.total)} (nakit ${tl(r.cash)}, kart ${tl(r.card)}${r.havale ? `, havale ${tl(r.havale)}` : ""}) · Gider ${tl(r.exp_total)} · Kalan ${tl(r.net)}` +
      (berber ? ` · ${berber}` : "") +
      (r.debt || r.debt_in ? ` · Borç yazılan ${tl(r.debt ?? 0)}, tahsil edilen ${tl(r.debt_in ?? 0)}` : "") +
      (r.debt_open ? ` · Toplam açık borç ${tl(r.debt_open)}` : "") + (r.open_tickets ? ` · ${r.open_tickets} açık adisyon var!` : "") + " · 💾 Ayarlar > Yedek indir'i unutmayın";
    for (const u of adminIds) targets.set(u, { title: "Haftalık kapanış", body, url: "/yonetim/#hafta" });
  } else if (type === "gun") {
    // Günü kapat hatırlatması: yalnızca yönetim
    const bugun = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
    const { data: r, error } = await sb.rpc("period_report", { p_from: bugun, p_to: bugun });
    if (error || !r) return new Response("rapor alınamadı: " + (error?.message ?? ""), { status: 500 });
    const body = `Bugün henüz kapatılmadı. Ciro ${tl(r.total)} (nakit ${tl(r.cash)}, kart ${tl(r.card)}${r.havale ? `, havale ${tl(r.havale)}` : ""}) · ${r.tickets} adisyon · Kasada olması gereken nakit ${tl(r.cash_net + (r.adv_cash ?? 0))}` +
      (r.open_tickets ? ` · ${r.open_tickets} açık adisyon var` : "");
    for (const u of adminIds) targets.set(u, { title: "Günü kapatmayı unutmayın", body, url: "/yonetim/" });
  } else if (type === "avans") {
    // Çalışan kendi avansını yazdı: yönetime bilgi
    const { data: v } = await sb.from("advances").select("amount,pay,note,staff_id").eq("id", id).single();
    if (!v) return new Response("avans yok", { status: 404 });
    const { data: st } = await sb.from("staff").select("name").eq("id", v.staff_id).single();
    const body = `${st?.name ?? "Çalışan"} ${tl(v.amount)} avans yazdı (${v.pay})${v.note ? ` · ${v.note}` : ""}`;
    for (const u of adminIds) targets.set(u, { title: "Avans yazıldı", body, url: "/yonetim/" });
  } else {
    const { data: a } = await sb.from("appointments").select("*").eq("id", id).single();
    if (!a) return new Response("randevu yok", { status: 404 });
    const { data: st } = a.staff_id ? await sb.from("staff").select("name,user_id").eq("id", a.staff_id).single() : { data: null };
    const berber = st?.name ?? "Fark etmez";
    const ozet = `${a.customer_name} · ${tarih(a.day)} ${saat(a.at)} · ${a.service_name}`;
    if (type === "talep") {
      for (const u of adminIds) add(u, "Yeni online randevu talebi", `${ozet} · Berber: ${berber}. Onay bekliyor.`);
    } else if (type === "yeni" || type === "degisti") {
      const t = type === "yeni" ? "Personel randevu yazdı" : "Randevu değişti";
      for (const u of adminIds) add(u, t, `${ozet} · Berber: ${berber}${a.phone ? ". Müşteriye mesajı gönderin." : ""}`);
    } else if (type === "onay") {
      add(st?.user_id, "Takviminize randevu eklendi", ozet);
    } else if (type === "iptal") {
      add(st?.user_id, "Randevu iptal edildi", `${ozet} · Berber: ${berber}`);
      for (const u of adminIds) add(u, "Randevu iptal edildi", `${ozet} · Berber: ${berber}`);
    } else if (type === "hatirlat") {
      add(st?.user_id, "10 dakika sonra randevu", `${saat(a.at)} ${a.customer_name} · ${a.service_name}`);
      for (const u of adminIds) add(u, "10 dakika sonra randevu", `${saat(a.at)} ${a.customer_name} · ${a.service_name} · ${berber}`);
    } else return new Response("bilinmeyen tür", { status: 400 });
  }

  if (!targets.size) return Response.json({ sent: 0, subs: 0 });
  const { data: subs } = await sb.from("push_subs").select("id,user_id,endpoint,p256dh,auth").in("user_id", [...targets.keys()]);
  let sent = 0, gone = 0, failed = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    const m = targets.get(s.user_id)!;
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ ...m, tag: `${type}-${id ?? Date.now()}` }), { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { await sb.from("push_subs").delete().eq("id", s.id); gone++; } else failed++;
    }
  }));
  return Response.json({ sent, gone, failed, subs: subs?.length ?? 0 });
});

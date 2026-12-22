// Comparador de precios: lee precios públicos de D1, Jumbo, Olímpica (VTEX) y Supermú y Mundo Huevo (Shopify)
// solo para los productos del catálogo del hogar. La IA (Claude Haiku 5.5) se usa una sola vez por producto para emparejar;
// las revisiones siguientes son consulta directa. La corre pg_cron cada 3 días (cabecera x-cron-token) o un miembro desde la app.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-token",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

type Tienda = { tipo: "vtex" | "shopify"; host: string; nombre: string };
const TIENDAS: Record<string, Tienda> = {
  d1: { tipo: "vtex", host: "https://www.d1.com.co", nombre: "D1" },
  // Éxito y Carulla responden 403 (bloqueo anti-robots de Cloudflare) a consultas automáticas: no se usan.
  jumbo: { tipo: "vtex", host: "https://www.jumbocolombia.com", nombre: "Jumbo" },
  olimpica: { tipo: "vtex", host: "https://www.olimpica.com", nombre: "Olímpica" },
  supermu: { tipo: "shopify", host: "https://supermu.com", nombre: "Supermú" },
  mundohuevo: { tipo: "shopify", host: "https://mundohuevo.com", nombre: "Mundo Huevo" }, // sede Placita de Flórez
};
const UA = { "User-Agent": "Mozilla/5.0 (compatible; hogar-app comparador familiar)", Accept: "application/json" };
type Cand = { ref: string; nombre: string; precio: number; url: string };

async function getJSON(url: string) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try { const r = await fetch(url, { headers: UA, signal: ctl.signal }); if (!r.ok) return null; return await r.json(); }
  catch { return null; } finally { clearTimeout(t); }
}
const vtexCand = (h: string, p: any): Cand | null => {
  const it = p?.items?.[0], of = it?.sellers?.[0]?.commertialOffer;
  if (!of || !(of.Price > 0)) return null;
  return { ref: String(p.productId), nombre: p.productName, precio: Math.round(of.Price), url: p.link || `${h}/${p.linkText}/p` };
};

async function buscar(t: Tienda, q: string): Promise<Cand[]> {
  if (t.tipo === "vtex") {
    const d = await getJSON(`${t.host}/api/catalog_system/pub/products/search?ft=${encodeURIComponent(q)}&_from=0&_to=9`);
    return (Array.isArray(d) ? d : []).map((p) => vtexCand(t.host, p)).filter(Boolean) as Cand[];
  }
  // El buscador de Shopify exige todas las palabras: si no hay resultados, se quita el tamaño y luego se deja solo lo principal
  const sinTam = q.replace(/\b\d+([.,]\d+)?\s*(g|gr|kg|ml|l|und)?\b/gi, " ").replace(/\s+/g, " ").trim();
  const intentos = [...new Set([q, sinTam, sinTam.split(" ").filter((w) => w.length > 3).slice(0, 2).join(" "), sinTam.split(" ")[0]])].filter((x) => x.length > 2);
  let prods: any[] = [];
  for (const x of intentos) {
    const d = await getJSON(`${t.host}/search/suggest.json?q=${encodeURIComponent(x)}&resources[type]=product&resources[limit]=10`);
    prods = (d?.resources?.results?.products || []).filter((p: any) => p.available !== false);
    // Descarta parecidos por letras ("lechuga" y "lechera"): el nombre debe compartir al menos una palabra con lo buscado
    prods = prods.filter((p: any) => raices(p.title).some((w) => raices(sinTam).includes(w)));
    if (prods.length) break;
  }
  return prods
    .map((p: any) => ({ ref: p.handle, nombre: p.title, precio: Math.round(Number(p.price)), url: `${t.host}/products/${p.handle}` }))
    .filter((c: Cand) => c.precio > 0);
}

// Precios actuales por ref
async function precios(t: Tienda, refs: string[]): Promise<Record<string, Cand>> {
  const out: Record<string, Cand> = {};
  if (t.tipo === "vtex") {
    for (let i = 0; i < refs.length; i += 40) {
      const qs = refs.slice(i, i + 40).map((r) => `fq=productId:${encodeURIComponent(r)}`).join("&");
      const d = await getJSON(`${t.host}/api/catalog_system/pub/products/search?${qs}&_from=0&_to=49`);
      (Array.isArray(d) ? d : []).forEach((p) => { const c = vtexCand(t.host, p); if (c) out[c.ref] = c; });
    }
    // Si la consulta agrupada no trajo alguno, se pide solo
    const falt = refs.filter((r) => !out[r]);
    await pool(falt, 6, async (r) => { const d = await getJSON(`${t.host}/api/catalog_system/pub/products/search?fq=productId:${encodeURIComponent(r)}`); const c = Array.isArray(d) && vtexCand(t.host, d[0]); if (c) out[r] = c; });
  } else {
    await pool(refs, 6, async (h) => {
      const d = await getJSON(`${t.host}/products/${encodeURIComponent(h)}.json`);
      const v = d?.product?.variants?.[0];
      if (v && Number(v.price) > 0) out[h] = { ref: h, nombre: d.product.title, precio: Math.round(Number(v.price)), url: `${t.host}/products/${h}` };
    });
  }
  return out;
}
async function pool<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0; await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) await f(xs[i++]); }));
}
const norm = (s: unknown) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const raices = (s: string) => s.split(/[^\p{L}\p{N}]+/u).map(norm).filter((w) => w.length > 2 && !["con", "sin", "para", "del", "por", "las", "los", "und", "unds"].includes(w)).map((w) => w.slice(0, 5));
const limpiar = (s: string) => s.replace(/\(.*?\)/g, " ").replace(/\bx\s*\d+\b/gi, " ").replace(/\s+/g, " ").trim();

// La familia es vegetariana: come huevo y lácteos, pero nada de carne (res, cerdo, pollo, pescado, embutidos de carne).
const esCarne = (n: string) => {
  const s = n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /(practicarne|menudencia|\bpollo|\bres\b|cerdo|salchich|jamon|tocineta|chorizo|morcilla|\bcarne|atun|pescado|tilapia|camaron|costilla|pechuga|mortadela|salami|longaniza)/.test(s) && !/(vegan|vegetal|vegetarian|soya|gluten|garbanzo|plant)/.test(s);
};
const VEG = "IMPORTANTE: la familia es VEGETARIANA (come huevo; nada de carne de res, cerdo, pollo, pescado ni mariscos). Nunca elijas un producto con carne o embutido de carne. Si el producto es salchicha, chorizo, jamón, tocineta, morcilla, carne, pollo desmechado o similar, solo sirve la versión vegetariana/vegana (de soya, gluten, garbanzo, plantas); si no hay, indice -1.";
const SCHEMA = {
  type: "object",
  properties: {
    elecciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          tienda: { type: "string" },
          indice: { type: "integer", description: "índice del candidato elegido, o -1 si ninguno sirve" },
          cantidad: { type: "number", description: "tamaño del producto elegido en la unidad base (ej. 1000 para 1 kg, 500 para 500 ml, 6 para x6); 0 si no se sabe" },
          unidad_base: { type: "string", enum: ["g", "ml", "und"] },
        },
        required: ["id", "tienda", "indice", "cantidad", "unidad_base"],
        additionalProperties: false,
      },
    },
  },
  required: ["elecciones"],
  additionalProperties: false,
};

async function emparejar(adm: any, apiKey: string, limite: number) {
  const { data: prods } = await adm.from("productos").select("id,nombre,precio,unidad,categoria,tienda");
  const hechos: any[] = []; // por páginas: la API devuelve máximo 1000 filas
  for (let i = 0; ; i += 1000) {
    const { data, error } = await adm.from("precios_web").select("producto_id,tienda").order("producto_id").order("tienda").range(i, i + 999);
    if (error) throw error;
    hechos.push(...data);
    if (data.length < 1000) break;
  }
  const tiene = new Set(hechos.map((h: any) => h.producto_id + "|" + h.tienda));
  const pend = (prods || []).filter((p: any) => Object.keys(TIENDAS).some((t) => !tiene.has(p.id + "|" + t))).slice(0, limite);
  if (!pend.length) return { emparejados: 0, pendientes: 0 };

  // Candidatos por producto y tienda
  const cands: Record<string, Record<string, Cand[]>> = {};
  await pool(pend, 3, async (p: any) => {
    cands[p.id] = {};
    await Promise.all(Object.entries(TIENDAS).filter(([k]) => !tiene.has(p.id + "|" + k)).map(async ([k, t]) => { cands[p.id][k] = (await buscar(t, limpiar(p.nombre))).filter((c) => !esCarne(c.nombre)); }));
  });

  const client = new Anthropic({ apiKey });
  const filas: any[] = [];
  let debug = "";
  for (let i = 0; i < pend.length; i += 4) {
    const lote = pend.slice(i, i + 4);
    const desc = lote.map((p: any) => ({
      id: p.id, producto: p.nombre, categoria: p.categoria, precio_que_pagan: +p.precio || null, unidad: p.unidad || "", donde_lo_compran: p.tienda || "",
      candidatos: Object.fromEntries(Object.entries(cands[p.id] || {}).map(([k, arr]) => [k, arr.map((c, j) => `${j}: ${c.nombre} — $${c.precio}`)])),
    }));
    const r = await client.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: `Un hogar en Medellín compara precios de su mercado en supermercados de Colombia. Para cada producto y cada tienda, elige el candidato que sea ESE MISMO producto (cualquier marca vale si no dicen marca), en la presentación más parecida a la que suelen comprar (guíate por el precio que pagan y la unidad). Si ningún candidato es ese producto (otro producto, un combo raro, comida preparada distinta, otro sabor u otro ingrediente, producto fresco contra enlatado o en pasabocas), pon indice -1. Es mejor no elegir que elegir algo parecido. Da el tamaño del elegido en unidad base: g, ml o und. Devuelve una elección por cada producto y tienda listados. ${VEG}\n${JSON.stringify(desc)}` }],
    } as any);
    const txt = (r.content.find((b: any) => b.type === "text") as any)?.text || "{}";
    let el: any[] = []; try { el = JSON.parse(txt).elecciones || []; } catch { /* lote sin respuesta */ }
    if (!debug) debug = `${r.stop_reason} ${txt.slice(0, 400)}`;
    for (const p of lote) for (const k of Object.keys(cands[p.id] || {})) {
      const e = el.find((x) => String(x.id) === String(p.id) && norm(x.tienda) === k);
      const c = e && e.indice >= 0 ? cands[p.id][k][e.indice] : null;
      filas.push(c
        ? { producto_id: p.id, tienda: k, ref: c.ref, nombre_web: c.nombre, url: c.url, cantidad: e.cantidad || null, unidad_base: e.unidad_base, precio: c.precio, actualizado: new Date().toISOString() }
        : { producto_id: p.id, tienda: k, ref: null, nombre_web: null, url: null, cantidad: null, unidad_base: null, precio: null, actualizado: new Date().toISOString() });
    }
  }
  if (filas.length) {
    await adm.from("precios_web").upsert(filas);
    const h = filas.filter((f) => f.precio).map((f) => ({ producto_id: f.producto_id, tienda: f.tienda, precio: f.precio }));
    if (h.length) await adm.from("precios_web_hist").insert(h);
  }
  const quedan = (prods || []).length - pend.length - (prods || []).filter((p: any) => Object.keys(TIENDAS).every((t) => tiene.has(p.id + "|" + t))).length;
  return { emparejados: pend.length, encontrados: filas.filter((f) => f.ref).length, pendientes: Math.max(0, quedan), debug };
}

async function actualizar(adm: any) {
  const { data: filas } = await adm.from("precios_web").select("*").not("ref", "is", null);
  let subieron = 0, bajaron = 0, iguales = 0, sinDato = 0;
  const now = new Date().toISOString();
  for (const [k, t] of Object.entries(TIENDAS)) {
    const mias = (filas || []).filter((f: any) => f.tienda === k);
    if (!mias.length) continue;
    const act = await precios(t, [...new Set(mias.map((f: any) => f.ref))] as string[]);
    const upd: any[] = [], hist: any[] = [];
    for (const f of mias) {
      const c = act[f.ref];
      if (!c) { sinDato++; continue; }
      if (+f.precio !== c.precio) {
        if (+f.precio) (c.precio > +f.precio ? subieron++ : bajaron++);
        upd.push({ ...f, precio_ant: f.precio, precio: c.precio, cambio_en: now, actualizado: now });
        hist.push({ producto_id: f.producto_id, tienda: k, precio: c.precio });
      } else { iguales++; upd.push({ ...f, actualizado: now }); }
    }
    if (upd.length) await adm.from("precios_web").upsert(upd);
    if (hist.length) await adm.from("precios_web_hist").insert(hist);
  }
  return { subieron, bajaron, iguales, sinDato };
}

// Éxito y Carulla bloquean consultas directas: se usan los resultados de Google (vía Serper.dev), que muestran su precio.
// Solo para los productos que más compran (y los de listas abiertas). Precio "según Google": vence en 2 días si no se renueva.
const SCHEMA_G = {
  type: "object",
  properties: {
    elecciones: { type: "array", items: { type: "object", properties: {
      id: { type: "string" }, tienda: { type: "string" },
      indice: { type: "integer", description: "resultado elegido o -1" },
      precio: { type: "number", description: "precio final que se paga hoy (con descuento si lo hay), en pesos; 0 si no aparece" },
      oferta: { type: "boolean", description: "true si el resultado muestra descuento" },
      cantidad: { type: "number" }, unidad_base: { type: "string", enum: ["g", "ml", "und"] },
    }, required: ["id", "tienda", "indice", "precio", "oferta", "cantidad", "unidad_base"], additionalProperties: false } },
  },
  required: ["elecciones"], additionalProperties: false,
};
async function google(adm: any, apiKey: string, serper: string, limite: number) {
  const { data: prods } = await adm.from("productos").select("id,nombre,precio,unidad,tienda");
  const { data: its } = await adm.from("lista_items").select("producto_id");
  const freq: Record<string, number> = {};
  (its || []).forEach((x: any) => freq[x.producto_id] = (freq[x.producto_id] || 0) + 1);
  const elegidos = (prods || []).filter((p: any) => freq[p.id]).sort((a: any, b: any) => freq[b.id] - freq[a.id]).slice(0, limite);
  const sitios: Record<string, string> = { exito: "exito.com", carulla: "carulla.com" };
  const res: Record<string, Record<string, any[]>> = {};
  const tareas = elegidos.flatMap((p: any) => Object.keys(sitios).map((t) => [p, t] as [any, string]));
  await pool(tareas, 5, async ([p, t]) => {
    const r = await fetch("https://google.serper.dev/search", { method: "POST", headers: { "X-API-KEY": serper, "Content-Type": "application/json" }, body: JSON.stringify({ q: `site:${sitios[t]} ${limpiar(p.nombre)}`, gl: "co", hl: "es", num: 6 }) }).then((x) => x.ok ? x.json() : null).catch(() => null);
    ((res[p.id] ||= {})[t] = (r?.organic || []).map((o: any) => ({ titulo: o.title, texto: o.snippet, link: o.link })));
  });
  const client = new Anthropic({ apiKey });
  const filas: any[] = [];
  const vence = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < elegidos.length; i += 5) {
    const lote = elegidos.slice(i, i + 5);
    const desc = lote.map((p: any) => ({ id: p.id, producto: p.nombre, precio_que_pagan: +p.precio || null, unidad: p.unidad || "",
      resultados: Object.fromEntries(Object.entries(res[p.id] || {}).map(([t, arr]) => [t, arr.map((o, j) => `${j}: ${o.titulo} — ${o.texto}`)])) }));
    const r = await client.messages.create({
      model: "claude-haiku-5-5", max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_G } },
      messages: [{ role: "user", content: `Resultados de Google de las tiendas Éxito y Carulla (Colombia). Para cada producto y tienda elige el resultado que sea ESE MISMO producto en una presentación parecida a la que compran y que muestre precio en el texto. Si hay precio tachado y precio con descuento, usa el de descuento (ignora precios solo con tarjeta) y marca oferta. Si ninguno sirve o no hay precio, indice -1. Da el tamaño en unidad base (g, ml o und). ${VEG}\n${JSON.stringify(desc)}` }],
    } as any);
    const txt = (r.content.find((b: any) => b.type === "text") as any)?.text || "{}";
    let el: any[] = []; try { el = JSON.parse(txt).elecciones || []; } catch { /* sin respuesta */ }
    for (const e of el) {
      const t = norm(e.tienda), o = res[e.id]?.[t]?.[e.indice];
      if (!o || !(e.precio > 0) || !sitios[t]) continue;
      filas.push({ producto_id: e.id, tienda: t, ref: "google", nombre_web: o.titulo, url: o.link, cantidad: e.cantidad || null, unidad_base: e.unidad_base, precio: Math.round(e.precio), oferta: !!e.oferta, vence, actualizado: new Date().toISOString() });
    }
  }
  // Guarda con historial y cambio de precio
  const { data: prev } = await adm.from("precios_web").select("producto_id,tienda,precio").in("tienda", ["exito", "carulla"]);
  const ant = Object.fromEntries((prev || []).map((f: any) => [f.producto_id + "|" + f.tienda, +f.precio]));
  const now = new Date().toISOString();
  filas.forEach((f) => { const a = ant[f.producto_id + "|" + f.tienda]; if (a && a !== f.precio) { f.precio_ant = a; f.cambio_en = now; } });
  if (filas.length) {
    await adm.from("precios_web").upsert(filas);
    const h = filas.filter((f) => ant[f.producto_id + "|" + f.tienda] !== f.precio).map((f) => ({ producto_id: f.producto_id, tienda: f.tienda, precio: f.precio }));
    if (h.length) await adm.from("precios_web_hist").insert(h);
  }
  return { productos: elegidos.length, consultas: tareas.length, guardados: filas.length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const cfg = async (c: string) => (await adm.from("config_privada").select("valor").eq("clave", c).maybeSingle()).data?.valor;
    const token = req.headers.get("x-cron-token");
    let ok = !!token && token === (await cfg("CRON_TOKEN"));
    if (!ok) {
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      ok = !!(await sb.rpc("es_miembro")).data;
    }
    if (!ok) return json({ error: "Sin acceso" }, 403);

    const body = await req.json().catch(() => ({}));
    const { modo = "todo", limite = 12 } = body;
    const res: any = {};
    if (modo === "emparejar" || modo === "todo") {
      const apiKey = Deno.env.get("ANTHROPIC_API_KEY") || (await cfg("ANTHROPIC_API_KEY"));
      if (apiKey) res.emparejar = await emparejar(adm, apiKey, Math.min(+limite || 12, 24));
    }
    if (modo === "actualizar" || modo === "todo") res.actualizar = await actualizar(adm);
    if (modo === "google") {
      const apiKey = Deno.env.get("ANTHROPIC_API_KEY") || (await cfg("ANTHROPIC_API_KEY"));
      const serper = await cfg("SERPER_API_KEY");
      if (apiKey && serper) res.google = await google(adm, apiKey, serper, Math.min(+body.limite || 30, 40));
      else res.google = "falta clave";
    }
    if (modo === "probar") {
      const q = body.q || "arroz";
      for (const [k, t] of Object.entries(TIENDAS)) {
        const c = (await buscar(t, q)).slice(0, 3);
        if (c.length || t.tipo !== "vtex") { res[k] = c; continue; }
        const r = await fetch(`${t.host}/api/catalog_system/pub/products/search?ft=${encodeURIComponent(q)}&_from=0&_to=1`, { headers: UA }).catch((e) => e);
        res[k] = r instanceof Response ? `HTTP ${r.status} ${(await r.text()).slice(0, 120)}` : String(r);
      }
    }
    return json(res);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});

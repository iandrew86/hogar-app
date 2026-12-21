// Lee la foto de una factura de mercado con Claude Sonnet 5.5 y devuelve tienda, fecha, productos y total.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SCHEMA = {
  type: "object",
  properties: {
    tienda: { type: ["string", "null"], description: "Nombre comercial de la tienda, o null si no se ve" },
    fecha: { type: ["string", "null"], description: "Fecha de la compra en formato AAAA-MM-DD, o null" },
    total: { type: "number", description: "Total pagado en pesos" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          nombre: { type: "string", description: "Nombre claro del producto en español, sin códigos" },
          cantidad: { type: "number" },
          unidad: { type: "string", description: "und, kg, lb, g, l, ml, docena, paquete, bolsa, caja, six-pack o atado" },
          precio_unitario: { type: "number" },
          total_linea: { type: "number" },
          categoria: { type: "string", enum: ["Frutas y verduras", "Despensa", "Proteínas vegetales", "Panes sin gluten", "Panadería y preparados", "Enlatados y salsas", "Congelados", "Snacks y dulces", "Lácteos", "Carnes", "Aseo personal", "Aseo hogar", "Desechables"] },
        },
        required: ["nombre", "cantidad", "unidad", "precio_unitario", "total_linea", "categoria"],
        additionalProperties: false,
      },
    },
  },
  required: ["tienda", "fecha", "total", "items"],
  additionalProperties: false,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: ok } = await sb.rpc("es_miembro");
    if (!ok) return json({ error: "Sin acceso" }, 403);
    // La clave vive como secreto de la función o, si no, en la tabla privada config_privada (solo la lee el service role).
    let apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) {
      const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      apiKey = (await adm.from("config_privada").select("valor").eq("clave", "ANTHROPIC_API_KEY").maybeSingle()).data?.valor;
    }
    if (!apiKey) return json({ error: "Falta la clave de Claude en Supabase" }, 500);

    const { imagen, tipo, tiendas = [], productos = [] } = await req.json();
    if (!imagen) return json({ error: "No llegó la foto" }, 400);

    const client = new Anthropic({ apiKey });
    const r = await client.beta.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: tipo || "image/jpeg", data: imagen } },
          {
            type: "text",
            text: `Esta es la foto de una factura de supermercado en Colombia (pesos colombianos, sin decimales; el punto separa miles).
Extrae cada producto comprado con su cantidad, unidad, precio unitario y total de la línea. Ignora subtotales, IVA, descuentos generales, propinas y medios de pago.
Si una línea tiene un descuento propio, usa el precio ya descontado. Escribe los nombres de forma clara (por ejemplo "Arroz Diana 1 kg" en vez de "ARR DIANA 1000G").
Si un producto se parece a uno de esta lista, usa exactamente ese nombre: ${JSON.stringify(productos).slice(0, 4000)}
Tiendas conocidas: ${JSON.stringify(tiendas)}. Si la tienda coincide con una, usa ese nombre; si no se ve la tienda, devuelve null.`,
          },
        ],
      }],
    } as any);
    if (r.stop_reason === "refusal") return json({ error: "No se pudo leer la factura" }, 422);
    const txt = r.content.find((b: any) => b.type === "text") as any;
    return json(JSON.parse(txt.text));
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});

// Lee la foto de una etiqueta de precio en la góndola (Claude Haiku 5.5, barato) y dice qué productos del catálogo son el mismo.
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
    nombre: { type: ["string", "null"], description: "Nombre claro del producto con marca y tamaño, ej. 'Arroz Diana 1 kg'; null si no se lee" },
    precio: { type: ["number", "null"], description: "Precio de venta en pesos (si hay precio con descuento, ese); null si no se lee" },
    unidad: { type: "string", description: "und, kg, lb, g, l, ml, docena, paquete, bolsa, caja, six-pack o atado" },
    tamano: { type: ["string", "null"], description: "Tamaño o contenido del empaque, ej. '500 g', '1 L', '30 und'; null si no aplica" },
    categoria: { type: "string", enum: ["Frutas y verduras", "Despensa", "Proteínas vegetales", "Panes sin gluten", "Panadería y preparados", "Enlatados y salsas", "Congelados", "Snacks y dulces", "Lácteos", "Carnes", "Aseo personal", "Aseo hogar", "Desechables"] },
    iguales: { type: "array", items: { type: "string" }, description: "Nombres EXACTOS de la lista del catálogo que son el mismo producto (o equivalente de otra marca con el mismo tamaño)" },
  },
  required: ["nombre", "precio", "unidad", "tamano", "categoria", "iguales"],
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
    let apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) {
      const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      apiKey = (await adm.from("config_privada").select("valor").eq("clave", "ANTHROPIC_API_KEY").maybeSingle()).data?.valor;
    }
    if (!apiKey) return json({ error: "Falta la clave de Claude en Supabase" }, 500);

    const { imagen, tipo, productos = [] } = await req.json();
    if (!imagen) return json({ error: "No llegó la foto" }, 400);

    const client = new Anthropic({ apiKey });
    const r = await client.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: tipo || "image/jpeg", data: imagen } },
          {
            type: "text",
            text: `Foto de una etiqueta de precio (o del empaque con su precio) en un supermercado de Colombia. Pesos sin decimales; el punto separa miles.
Lee el producto y su precio de venta. Luego busca en este catálogo los que sean el mismo producto y tamaño: ${JSON.stringify(productos).slice(0, 12000)}`,
          },
        ],
      }],
    } as any);
    if (r.stop_reason === "refusal") return json({ error: "No se pudo leer la etiqueta" }, 422);
    const txt = r.content.find((b: any) => b.type === "text") as any;
    return json(JSON.parse(txt.text));
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});

// Asistente "Pregúntale": responde preguntas sobre las finanzas del hogar con los datos que manda la app.
// modo "chat": responde la pregunta. modo "resumen": resumen del mes con consejos.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SISTEMA = `Eres el asistente de finanzas de un hogar en Colombia (Andrés y Ángela, con su hijo Samuel). Te escriben desde su app "Hogar".
Responde SIEMPRE en español sencillo y cálido, como un amigo que sabe de plata, para alguien que no es experto en finanzas ni en tecnología.
Reglas:
- Usa solo los datos que vienen abajo. Si un dato no está, dilo con honestidad y explica qué registrar en la app para poder responder. No inventes cifras.
- Pesos colombianos con punto de miles y sin decimales, por ejemplo $1.250.000.
- Sé breve: 2 a 6 frases o una lista corta. Nada de tablas ni títulos con #. Puedes usar **negrita** para la cifra clave y viñetas que empiecen con "- ".
- Da consejos concretos y realistas para esta familia (por ejemplo: qué deuda pagar primero por su tasa, en qué categoría recortar y cuánto). Sin regaños.
- Los "ámbitos" catálogo y empresa son negocios aparte: no los mezcles con los gastos de la casa salvo que pregunten.
- El diezmo y las ofrendas son una decisión de fe de la familia: respétalos, nunca sugieras quitarlos.`;

const RESUMEN = `Haz el resumen del mes para la familia, en este orden y muy corto:
1) Una frase de cómo va el mes (bien, regular o mal) con la cifra clave.
2) "- " En qué se fue más la plata (las 3 categorías más grandes y si subieron frente al mes pasado).
3) "- " Pagos y deudas: qué falta por pagar y qué deuda conviene atacar primero.
4) Tres consejos concretos para lo que queda del mes o el próximo, con montos.
Termina con una frase de ánimo.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: ok } = await sb.rpc("es_miembro");
    if (!ok) return json({ error: "Sin acceso" }, 403);
    // Misma clave que leer-factura: secreto de la función o tabla privada config_privada (solo service role).
    let apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) {
      const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      apiKey = (await adm.from("config_privada").select("valor").eq("clave", "ANTHROPIC_API_KEY").maybeSingle()).data?.valor;
    }
    if (!apiKey) return json({ error: "Falta la clave de Claude en Supabase" }, 500);

    const { modo = "chat", pregunta = "", historial = [], contexto = "", quien = "" } = await req.json();
    if (modo === "chat" && !String(pregunta).trim()) return json({ error: "Escribe una pregunta" }, 400);

    const msgs = (Array.isArray(historial) ? historial : []).slice(-10)
      .filter((m: any) => (m?.rol === "yo" || m?.rol === "ia") && m?.texto)
      .map((m: any) => ({ role: m.rol === "yo" ? "user" : "assistant", content: String(m.texto).slice(0, 4000) }));
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    msgs.push({ role: "user", content: modo === "resumen" ? RESUMEN : String(pregunta).slice(0, 2000) });

    const client = new Anthropic({ apiKey });
    const r = await client.beta.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 3000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: [
        { type: "text", text: SISTEMA },
        { type: "text", text: `${quien ? `Quien pregunta: ${quien}.\n` : ""}DATOS DE LA APP (actualizados ahora):\n${String(contexto).slice(0, 60000)}` },
      ],
      messages: msgs,
    } as any);
    if (r.stop_reason === "refusal") return json({ error: "No pude responder eso" }, 422);
    const texto = r.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
    return json({ texto });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});

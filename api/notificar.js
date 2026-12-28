// Vercel: correos de "nuevo comprobante" (a la propietaria) y "pedido enviado" (al cliente).
// Variables: SUPABASE_URL, SUPABASE_ANON_KEY, RESEND_API_KEY, CORREO_REMITENTE, CORREO_PROPIETARIA, URL_TIENDA
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: apikey, RESEND_API_KEY, CORREO_REMITENTE } = process.env;
  const headers = { apikey, Authorization: req.headers.authorization || "", "Content-Type": "application/json" };
  const rpc = (f, body) => fetch(`${url}/rest/v1/rpc/${f}`, { method: "POST", headers, body: JSON.stringify(body) }).then(r => r.json());
  const enviar = async (to, subject, text) => {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: CORREO_REMITENTE, to, subject, text })
    });
    return r.ok ? res.status(200).send("ok") : res.status(502).send(await r.text());
  };
  const id = Number(req.body?.pedido);
  if (!Number.isInteger(id)) return res.status(400).send("Pedido inválido");

  if (req.body.tipo === "comprobante") {
    // La función de la base solo responde al dueño del pedido
    const d = await rpc("aviso_comprobante", { p: id });
    if (!d?.prendas) return res.status(400).send("Nada que avisar");
    return enviar(process.env.CORREO_PROPIETARIA, `Mi Clóset RD: comprobante del pedido #${id}`,
      `${d.nombre} subió el comprobante de su pedido #${id}.\n\n${d.prendas}\nTotal: RD$ ${d.total}\n\nWhatsApp: ${d.telefono}\nCorreo: ${d.email}\nDirección: ${d.direccion}\n\nRevisa tu banco y valida el pago en ${process.env.URL_TIENDA}/admin.html`);
  }

  if (await rpc("es_admin", {}) !== true) return res.status(403).send("No autorizado");
  const [o] = await fetch(`${url}/rest/v1/pedidos?id=eq.${id}&select=*,perfiles(email)`, { headers }).then(r => r.json());
  if (!o || o.estado !== "enviado") return res.status(400).send("El pedido no está enviado");
  return enviar(o.perfiles.email, `Mi Clóset RD: tu pedido #${id} fue enviado`,
    `¡Hola! Tu pedido #${id} ya va en camino.${o.guia ? "\nGuía: " + o.guia : ""}\n\nGracias por tu compra en Mi Clóset RD.`);
}

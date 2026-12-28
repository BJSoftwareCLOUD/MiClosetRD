// Vercel: crea y cobra pagos de PayPal. El monto siempre sale de la base de datos, nunca del navegador.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const e = process.env, base = e.PAYPAL_API || "https://api-m.sandbox.paypal.com", tasa = Number(e.TASA_USD);
  if (!(tasa > 0)) return res.status(500).send("Falta configurar TASA_USD");
  const json = async r => { const d = await r.json().catch(() => null); if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(d)}`); return d; };
  const servicio = { apikey: e.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + e.SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json" };
  const rpc = async (f, body) => {
    const r = await fetch(`${e.SUPABASE_URL}/rest/v1/rpc/${f}`, { method: "POST", headers: servicio, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(await r.text());
    return r.status === 204 ? null : r.json();
  };
  const { accion, pedido, orden } = req.body || {};
  const id = Number(pedido);
  if (!Number.isInteger(id)) return res.status(400).send("Pedido inválido");
  let cobrado = false;
  const avisar = (subject, text) => fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: e.CORREO_REMITENTE, to: e.CORREO_PROPIETARIA, subject, text })
  }).catch(() => {});
  try {
    const user = await json(await fetch(`${e.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: e.SUPABASE_ANON_KEY, Authorization: req.headers.authorization || "" } }));
    const total = await rpc("paypal_preparar", { p: id, u: user.id });
    if (!total) return res.status(400).send("Este pedido ya no se puede pagar. Escríbenos por WhatsApp.");
    const token = (await json(await fetch(`${base}/v1/oauth2/token`, { method: "POST", body: "grant_type=client_credentials",
      headers: { Authorization: "Basic " + Buffer.from(`${e.PAYPAL_CLIENT_ID}:${e.PAYPAL_SECRET}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" } }))).access_token;
    const pp = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    const fila = `${e.SUPABASE_URL}/rest/v1/pedidos?id=eq.${id}`;

    if (accion === "crear") {
      const usd = (total / tasa).toFixed(2);
      const o = await json(await fetch(`${base}/v2/checkout/orders`, { method: "POST", headers: pp,
        body: JSON.stringify({ intent: "CAPTURE", purchase_units: [{ custom_id: String(id), description: `Mi Clóset RD pedido #${id}`, amount: { currency_code: "USD", value: usd } }] }) }));
      const g = await fetch(fila, { method: "PATCH", headers: servicio, body: JSON.stringify({ paypal_orden: o.id, paypal_usd: usd }) });
      if (!g.ok) throw new Error(await g.text());
      return res.status(200).json({ id: o.id });
    }

    // Solo se cobra la orden que este servidor creó para este pedido
    const [p] = await json(await fetch(fila + "&select=paypal_orden", { headers: servicio }));
    if (accion !== "capturar" || !orden || p?.paypal_orden !== orden) return res.status(400).send("Pago no reconocido");
    const c = await json(await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(orden)}/capture`, { method: "POST", headers: pp }));
    const captura = c.purchase_units?.[0]?.payments?.captures?.[0];
    if (captura?.status !== "COMPLETED") return res.status(402).send("PayPal aún no confirma el pago. No pagues otra vez; escríbenos por WhatsApp.");
    cobrado = true;
    await rpc("paypal_pagado", { p: id, orden });
    await avisar(`Mi Clóset RD: pedido #${id} pagado por PayPal`, `El pedido #${id} (RD$ ${total}) fue pagado. Orden PayPal ${orden}. Confirma en tu cuenta y prepara el envío: ${e.URL_TIENDA}/admin.html`);
    return res.status(200).send("ok");
  } catch (err) {
    console.error(err);
    if (cobrado) await avisar(`URGENTE: revisar pago PayPal del pedido #${id}`, `PayPal cobró (orden ${orden}) pero el pedido no se actualizó. Revisa el stock o devuelve el dinero.`);
    return res.status(500).send(cobrado ? "Recibimos el pago, pero hay que revisarlo. No pagues otra vez; escríbenos por WhatsApp." : "No se pudo procesar el pago con PayPal");
  }
}

// Vercel: todos los correos de la tienda.
// Variables: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, CORREO_REMITENTE, CORREO_PROPIETARIA, URL_TIENDA
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const e = process.env, url = e.SUPABASE_URL;
  const headers = { apikey: e.SUPABASE_ANON_KEY, Authorization: req.headers.authorization || "", "Content-Type": "application/json" };
  const rpc = (f, body) => fetch(`${url}/rest/v1/rpc/${f}`, { method: "POST", headers, body: JSON.stringify(body) }).then(r => r.json());
  const resend = async (ruta, body) => {
    const r = await fetch("https://api.resend.com/" + ruta, { method: "POST", headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(await r.text());
  };
  const enviar = (to, subject, text) => resend("emails", { from: e.CORREO_REMITENTE, to, subject: "Mi Clóset RD: " + subject, text });
  const { tipo, pedido, prenda } = req.body || {};
  try {
    const user = await fetch(`${url}/auth/v1/user`, { headers }).then(r => r.ok ? r.json() : null);
    if (!user) return res.status(401).send("Inicia sesión");

    if (tipo === "clave") {
      await enviar(user.email, "tu contraseña cambió", `La contraseña de tu cuenta se cambió. Si no fuiste tú, usa «Olvidé mi contraseña» en ${e.URL_TIENDA} y escríbenos.`);
      return res.status(200).send("ok");
    }

    if (tipo === "novedad") {
      if (await rpc("es_admin", {}) !== true) return res.status(403).send("No autorizado");
      const servicio = { apikey: e.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + e.SUPABASE_SERVICE_ROLE_KEY };
      const [p] = await fetch(`${url}/rest/v1/prendas?id=eq.${Number(prenda)}&activa=is.true&stock=gt.0`, { headers }).then(r => r.json());
      if (!p) return res.status(400).send("Prenda no disponible");
      const lista = await fetch(`${url}/rest/v1/suscriptores?activo=is.true&select=email,token`, { headers: servicio }).then(r => r.json());
      for (let i = 0; i < lista.length; i += 100)
        await resend("emails/batch", lista.slice(i, i + 100).map(s => ({ from: e.CORREO_REMITENTE, to: s.email, subject: "Mi Clóset RD: llegó " + p.nombre,
          text: `Nueva prenda: ${p.nombre} (${p.ref}), talla ${p.talla}, RD$ ${p.precio}.\n\nMírala en ${e.URL_TIENDA}\n\nPara no recibir más: ${e.URL_TIENDA}/api/suscribir?b=${s.token}` })));
      return res.status(200).send("ok");
    }

    const id = Number(pedido);
    if (!Number.isInteger(id)) return res.status(400).send("Pedido inválido");
    if (tipo === "comprobante") {
      // La función de la base solo responde al dueño del pedido, una vez por comprobante
      const d = await rpc("aviso_comprobante", { p: id });
      if (!d?.prendas) return res.status(400).send("Nada que avisar");
      await enviar(e.CORREO_PROPIETARIA, `comprobante del pedido #${id}`,
        `${d.nombre} subió el comprobante del pedido #${id}.\n\n${d.prendas}\nTotal: RD$ ${d.total}\n\nWhatsApp: ${d.telefono}\nCorreo: ${d.email}\nDirección: ${d.direccion}\n\nRevisa tu banco y valida en ${e.URL_TIENDA}/admin.html`);
      await enviar(d.email, `recibimos tu comprobante #${id}`, `Recibimos el comprobante de tu pedido #${id}. Te avisaremos al validar el pago.`);
      return res.status(200).send("ok");
    }

    // Las reglas de la base solo dejan ver el pedido a su dueño y a la administradora
    const [o] = await fetch(`${url}/rest/v1/pedidos?id=eq.${id}&select=*,perfiles(email)`, { headers }).then(r => r.json());
    if (!o) return res.status(404).send("Pedido no encontrado");
    if (tipo === "pedido") {
      if (o.cliente !== user.id || o.estado !== "pendiente_pago") return res.status(400).send("Nada que avisar");
      await enviar(o.perfiles.email, `pedido #${id} creado`, `Creamos tu pedido #${id} por RD$ ${o.total}. Entra a ${e.URL_TIENDA}, transfiere y sube tu comprobante. Reservamos las prendas 24 horas.`);
      return res.status(200).send("ok");
    }
    if (await rpc("es_admin", {}) !== true) return res.status(403).send("No autorizado");
    const textos = {
      pagado: ["pago confirmado", `Confirmamos el pago de tu pedido #${id}. Pronto lo enviamos.`],
      enviado: ["pedido enviado", `Tu pedido #${id} ya va en camino.${o.guia ? "\nGuía: " + o.guia : ""}`],
      entregado: ["pedido entregado", `Tu pedido #${id} fue entregado. ¡Gracias por tu compra!`],
      cancelado: ["pedido cancelado", `Tu pedido #${id} fue cancelado. Escríbenos si tienes dudas.`]
    }[o.estado];
    if (!textos) return res.status(400).send("Nada que avisar");
    await enviar(o.perfiles.email, `${textos[0]} #${id}`, textos[1]);
    return res.status(200).send("ok");
  } catch (err) {
    console.error(err);
    return res.status(502).send("No se pudo enviar el correo");
  }
}

// Base de datos de demostración: imita a Supabase y guarda todo en este navegador.
const CLAVE = "mc-demo-v2", SES = "mc-ses-" + (location.pathname.includes("admin") ? "admin" : "tienda");
const PRENDAS = [["White Elegance","Un diseño delicado para brillar con elegancia.","S",1500,"white-elegance"],["Nude Elegance","Un diseño sofisticado y femenino que no pasa desapercibido.","M",1000,"nude"],["Timeless Chic","Femenino, delicado y con un encanto especial.","M",700,"timeless"],["Blue Print Set","Un conjunto que roba miradas.","S",700,"blue-set"],["White Wide Leg","Elegancia y comodidad en una sola pieza.","S",700,"wide-leg"],["Satin Glow","Un toque de glamour y delicadeza para destacar.","S",550,"satin-glow"],["Blue Floral","Delicadeza y elegancia en cada detalle.","S",500,"blue-floral"],["Soft Blue","Un toque de delicadeza y estilo para destacar.","M",400,"soft-blue"],["Ivory Top","Simple, delicado y elegante.","S",350,"ivory"],["Black Is Always a Good Idea","Elegante, delicada y con mucho estilo.","M",600,"black-top"],["Pants Camila","Un clásico que nunca falla.","US 2",950,"black-pants"]];
const ref = id => "FR-" + String(id).padStart(3, "0");
function inicial() {
  const d = { perfiles: [
      { id: "admin", email: "admin@demo.com", password: "demo123", nombre: "Administradora", telefono: "", direccion: "", es_admin: true },
      { id: "cli", email: "cliente@demo.com", password: "demo123", nombre: "Cliente de prueba", telefono: "8095550100", direccion: "Calle de ejemplo 1, Santiago", es_admin: false }],
    prendas: PRENDAS.map(([nombre, descripcion, talla, precio, f], i) => ({ id: i + 1, ref: ref(i + 1), nombre, descripcion, talla, precio, stock: 1, activa: true, foto: `img/${f}.jpg` })),
    pedidos: [], pedido_items: [], notificaciones: [], suscriptores: [], ajustes: [{ id: 1, datos_transferencia: "DATOS DE EJEMPLO\nBanco: Banco de prueba\nCuenta de ahorros: 000000000\nTitular: Nombre de ejemplo" }] };
  // Dos ventas de ejemplo para que el panel no salga vacío
  [["enviado", 9], ["comprobante_enviado", 8]].forEach(([estado, pid], i) => {
    const p = d.prendas[pid - 1];
    d.pedidos.push({ id: i + 1, cliente: "cli", estado, total: p.precio, direccion: "Calle de ejemplo 1, Santiago", comprobante: null, guia: null, creado: new Date().toISOString() });
    d.pedido_items.push({ pedido: i + 1, prenda: p.id, ref: p.ref, nombre: p.nombre, talla: p.talla, precio: p.precio });
    if (estado === "enviado") p.stock = 0;
  });
  return d;
}
let memoria;
const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || memoria || inicial(); } catch { return memoria || inicial(); } };
const guardar = d => { memoria = d; try { localStorage.setItem(CLAVE, JSON.stringify(d)); } catch { throw new Error("No cabe en este navegador. Usa una foto más pequeña."); } };
const sesion = (v) => { try { if (v !== undefined) v ? sessionStorage.setItem(SES, v) : sessionStorage.removeItem(SES); return sessionStorage.getItem(SES); } catch { return null; } };
const siguiente = lista => Math.max(0, ...lista.map(x => x.id)) + 1;
const aviso = (d, cliente, mensaje) => d.notificaciones.push({ id: siguiente(d.notificaciones), cliente, mensaje, leida: false, creada: new Date().toISOString() });
const reservadas = (d, pid) => d.pedido_items.filter(i => i.prenda === pid && d.pedidos.some(o => o.id === i.pedido && (o.estado === "comprobante_enviado" || (o.estado === "pendiente_pago" && Date.now() - new Date(o.creado) < 864e5)))).length;
const fallo = m => { throw new Error(m); };
const RPC = {
  es_admin: (d, u) => !!u?.es_admin,
  catalogo: d => d.prendas.filter(p => p.activa && p.stock > 0).map(p => ({ ...p, disponible: Math.max(p.stock - reservadas(d, p.id), 0) })),
  crear_pedido(d, u, { ids, envio }) {
    if (!u) fallo("Inicia sesión para pedir");
    if (!envio?.direccion?.trim()) fallo("Escribe la dirección de envío");
    Object.assign(u, { nombre: envio.nombre, telefono: envio.telefono, direccion: envio.direccion });
    const id = siguiente(d.pedidos), ps = d.prendas.filter(p => ids.includes(p.id) && p.activa);
    for (const p of ps) if (p.stock - reservadas(d, p.id) < 1) fallo(p.nombre + " ya no está disponible");
    if (!ps.length) fallo("El pedido está vacío");
    ps.forEach(p => d.pedido_items.push({ pedido: id, prenda: p.id, ref: p.ref, nombre: p.nombre, talla: p.talla, precio: p.precio }));
    d.pedidos.push({ id, cliente: u.id, estado: "pendiente_pago", total: ps.reduce((a, p) => a + p.precio, 0), envio, direccion: [envio.direccion, envio.ciudad, envio.referencia].filter(Boolean).join(", "), comprobante: null, guia: null, creado: new Date().toISOString() });
    return id;
  },
  quitar_prenda(d, u, { p, prenda }) {
    const o = d.pedidos.find(x => x.id === p && x.cliente === u?.id && x.estado === "pendiente_pago") || fallo("Este pedido ya no se puede cambiar");
    d.pedido_items = d.pedido_items.filter(i => !(i.pedido === p && i.prenda === prenda));
    const quedan = d.pedido_items.filter(i => i.pedido === p);
    if (quedan.length) o.total = quedan.reduce((a, i) => a + i.precio, 0); else o.estado = "cancelado";
  },
  cancelar_mi_pedido(d, u, { p }) {
    const o = d.pedidos.find(x => x.id === p && x.cliente === u?.id && x.estado === "pendiente_pago") || fallo("Este pedido ya no se puede cancelar");
    o.estado = "cancelado";
  },
  enviar_comprobante(d, u, { p, ruta }) {
    const o = d.pedidos.find(x => x.id === p && x.cliente === u?.id) || fallo("Pedido no encontrado");
    o.comprobante = ruta; o.estado = "comprobante_enviado";
  },
  cambiar_estado(d, u, { p, nuevo, n_guia }) {
    if (!u?.es_admin) fallo("No autorizado");
    const o = d.pedidos.find(x => x.id === p) || fallo("Pedido no existe");
    const porPagar = ["pendiente_pago", "comprobante_enviado"].includes(o.estado);
    if (nuevo === "pagado" && porPagar) {
      for (const i of d.pedido_items.filter(i => i.pedido === p)) { const r = d.prendas.find(x => x.id === i.prenda); if (r.stock < 1) fallo("Sin stock: " + r.nombre); r.stock--; }
      aviso(d, o.cliente, `Confirmamos el pago de tu pedido #${p}.`);
    } else if (nuevo === "entregado" && o.estado === "enviado") aviso(d, o.cliente, `Tu pedido #${p} fue entregado. ¡Gracias!`);
    else if (nuevo === "enviado" && o.estado === "pagado") aviso(d, o.cliente, `Tu pedido #${p} fue enviado.${n_guia ? " Guía: " + n_guia : ""}`);
    else if (nuevo === "cancelado" && porPagar) aviso(d, o.cliente, `Tu pedido #${p} fue cancelado.`);
    else fallo("Cambio no permitido");
    o.estado = nuevo; if (n_guia) o.guia = n_guia;
  }
};
const responder = f => { try { return { data: f() ?? null, error: null }; } catch (error) { return { data: null, error }; } };
const actual = d => d.perfiles.find(p => p.id === sesion()) || null;
function from(tabla) {
  const filtros = []; let accion = "select", valor, uno = false, desc = false, cuenta = false;
  const q = {
    select(_, o) { cuenta = !!o?.head; return q; }, insert(v) { accion = "insert"; valor = v; return q; }, update(v) { accion = "update"; valor = v; return q; },
    eq(k, v) { filtros.push(x => String(x[k]) === String(v)); return q; }, order(_, o) { desc = o?.ascending === false; return q; }, single() { uno = true; return q; },
    then(res, rej) {
      const r = responder(() => {
        const d = leer(), u = actual(d);
        // Igual que en la base real: cada cliente solo ve y cambia lo suyo
        const mio = x => u?.es_admin && tabla !== "notificaciones" ? true : tabla === "notificaciones" || tabla === "pedidos" ? x.cliente === u?.id : tabla === "perfiles" ? x.id === u?.id : true;
        let filas = d[tabla].filter(x => mio(x) && filtros.every(f => f(x)));
        if (accion === "insert") { const id = siguiente(d[tabla]); d[tabla].push({ id, ref: ref(id), ...valor }); guardar(d); return null; }
        if (accion === "update") { filas.forEach(x => Object.assign(x, valor)); guardar(d); return null; }
        if (tabla === "pedidos") filas = filas.map(o => ({ ...o, pedido_items: d.pedido_items.filter(i => i.pedido === o.id), perfiles: d.perfiles.find(p => p.id === o.cliente) }));
        if (desc) filas.reverse();
        return uno ? filas[0] : filas;
      });
      if (cuenta) r.count = r.data?.length || 0;
      return Promise.resolve(r).then(res, rej);
    }
  };
  return q;
}
// Reduce las fotos para que quepan en el navegador
const aTexto = async f => {
  const leerUrl = () => new Promise((si, no) => { const r = new FileReader(); r.onload = () => si(r.result); r.onerror = no; r.readAsDataURL(f); });
  if (!f.type.startsWith("image/")) return leerUrl();
  const img = await createImageBitmap(f), k = Math.min(1, 700 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement("canvas"), { width: img.width * k, height: img.height * k });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", .75);
};
const archivos = {};
const leerArchivo = r => archivos[r] || (() => { try { return localStorage.getItem("mc-f-" + r); } catch { return null; } })();
const oyentes = [], emitir = () => oyentes.forEach(f => f("cambio", sesion() ? { user: { id: sesion() } } : null));
export const demo = {
  from,
  rpc: (n, args) => Promise.resolve(responder(() => { const d = leer(), r = RPC[n](d, actual(d), args); guardar(d); return r; })),
  storage: { from: () => ({
    async upload(ruta, f) { archivos[ruta] = await aTexto(f); try { localStorage.setItem("mc-f-" + ruta, archivos[ruta]); } catch {} return { data: {}, error: null }; },
    getPublicUrl: r => ({ data: { publicUrl: leerArchivo(r) || "" } }),
    createSignedUrl: async r => ({ data: { signedUrl: leerArchivo(r) || "" }, error: null })
  }) },
  auth: {
    getSession: async () => ({ data: { session: sesion() ? { user: { id: sesion() }, access_token: "demo" } : null } }),
    onAuthStateChange(f) { oyentes.push(f); setTimeout(emitir); },
    async signInWithPassword({ email, password }) {
      const p = leer().perfiles.find(x => x.email === email.toLowerCase() && x.password === password);
      if (!p) return { data: null, error: new Error("Correo o contraseña incorrectos") };
      sesion(p.id); emitir(); return { data: {}, error: null };
    },
    async signUp({ email, password, options }) {
      const d = leer();
      if (d.perfiles.some(x => x.email === email.toLowerCase())) return { data: null, error: new Error("Ese correo ya tiene cuenta") };
      const id = "u" + Date.now();
      d.perfiles.push({ id, email: email.toLowerCase(), password, nombre: "", telefono: "", direccion: "", ...options.data, es_admin: false });
      guardar(d); sesion(id); emitir(); return { data: { session: true }, error: null };
    },
    async updateUser({ password }) { const d = leer(); actual(d).password = password; guardar(d); return { data: {}, error: null }; },
    async signOut() { sesion(null); emitir(); }
  }
};

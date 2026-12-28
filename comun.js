import { SUPABASE_URL, SUPABASE_ANON_KEY, WHATSAPP, PAYPAL_CLIENT_ID } from "./config.js";
export { WHATSAPP, PAYPAL_CLIENT_ID };
// Mientras config.js no tenga un proyecto real, la tienda funciona en modo demostración
export const DEMO = SUPABASE_URL.includes("TU-PROYECTO");
export const db = DEMO ? (await import("./demo.js")).demo
  : (await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")).createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export const $ = id => document.getElementById(id);
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const rd = n => "RD$ " + Number(n).toLocaleString("en-US");
export const wa = (tel, msg) => `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
export const foto = f => !f ? "" : f.startsWith("img/") || f.startsWith("http") ? f : db.storage.from("prendas").getPublicUrl(f).data.publicUrl;
export const ESTADOS = { pendiente_pago: "Pendiente de pago", comprobante_enviado: "Pendiente de verificación", pagado: "En proceso de envío", enviado: "Enviado", entregado: "Entregado", cancelado: "Cancelado" };
// Lanza el error de Supabase para mostrarlo al usuario
export async function ok(q) { const { data, error } = await q; if (error) throw error; return data; }
export const intentar = f => async (...a) => { try { await f(...a); } catch (e) { avisar(e.message); } };
// Ventanas propias (funcionan también dentro de navegadores que bloquean alert y confirm)
function ventana(msg, { campo = false, cancelar = false, nodo, tipo = "text" } = {}) {
  return new Promise(si => {
    const d = document.createElement("dialog");
    d.innerHTML = `<form method="dialog"><p>${esc(msg)}</p>${campo ? `<input type="${tipo}">` : ""}<button class="p" value="ok">Aceptar</button>${cancelar ? '<button value="no">Cancelar</button>' : ""}</form>`;
    if (nodo) d.querySelector("p").after(nodo);
    d.onclose = () => { d.remove(); si(d.returnValue === "ok" ? (campo ? d.querySelector("input").value : true) : (campo ? null : false)); };
    document.body.append(d); d.showModal();
  });
}
export const avisar = (m, nodo) => ventana(m, { nodo });
export const confirmar = m => ventana(m, { cancelar: true });
export const preguntar = (m, tipo) => ventana(m, { campo: true, cancelar: true, tipo });
const TRAZOS = {
  tienda: '<path d="M12 9V8a2 2 0 1 0-2-2"/><path d="M12 9l9 7a1 1 0 0 1-.6 2H3.6a1 1 0 0 1-.6-2z"/>',
  bolsa: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  campana: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  persona: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  inicio: '<path d="M4 11l8-7 8 7v9H4z"/>', mas: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  foto: '<rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="4"/><path d="M8 6l2-3h4l2 3"/>'
};
export const icono = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${TRAZOS[n]}</svg>`;
export const pintarIconos = () => document.querySelectorAll("[data-i]").forEach(e => e.insertAdjacentHTML("afterbegin", icono(e.dataset.i)));

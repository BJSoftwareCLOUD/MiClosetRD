# Instalación

1. **Supabase**: crea un proyecto, abre SQL Editor, pega `supabase.sql` y ejecútalo.
2. En `config.js` pon la URL y la clave anon del proyecto.
3. **Vercel**: sube esta carpeta (GitHub o `vercel deploy`). En Environment Variables agrega
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `RESEND_API_KEY`, `CORREO_REMITENTE`,
   `CORREO_PROPIETARIA` = `nicoleramosferreira282@gmail.com` (avisos de pago) y `URL_TIENDA` (sin / al final).
4. En Supabase > Authentication > URL Configuration pon la dirección de Vercel como Site URL.
5. Regístrate en la tienda y ejecuta en SQL Editor:
   `update perfiles set es_admin = true where email = 'nicoleramosferreira282@gmail.com';`
6. Entra a `/admin.html`, revisa los datos en "Cuenta bancaria"
   (se cargan con `datos-pago.sql`, que va aparte).

**PayPal** (opcional): en developer.paypal.com crea una app. Pon el Client ID en `config.js` y en Vercel
`PAYPAL_CLIENT_ID`, `PAYPAL_SECRET`, `PAYPAL_API` (`https://api-m.sandbox.paypal.com` para probar,
`https://api-m.paypal.com` en real), `TASA_USD` (pesos por dólar) y `SUPABASE_SERVICE_ROLE_KEY` (secreta: nunca en `config.js`).

**Correo**: Resend (resend.com) exige verificar un dominio propio para escribir a los clientes.

**Antes de publicar**, prueba un pedido completo: registro, pedido, comprobante, validación y envío.

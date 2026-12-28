-- Mi Clóset RD: ejecutar DESPUÉS de base-de-datos.sql (se puede ejecutar más de una vez)
create table if not exists suscriptores(
  email text primary key, token uuid not null unique default gen_random_uuid(),
  activo boolean not null default false, enviado timestamptz not null default now());
alter table suscriptores enable row level security;
drop policy if exists ver on suscriptores;
create policy ver on suscriptores for select using (es_admin());

alter table pedidos add column if not exists envio jsonb;
alter table pedidos drop constraint if exists pedidos_estado_check;
alter table pedidos add constraint pedidos_estado_check
  check (estado in ('pendiente_pago','comprobante_enviado','pagado','enviado','entregado','cancelado'));

drop function if exists crear_pedido(bigint[]);
create or replace function crear_pedido(ids bigint[], envio jsonb) returns bigint language plpgsql security definer set search_path = public as
$$ declare v_dir text; v_pedido bigint; v_total int := 0; r prendas;
begin
  if auth.uid() is null then raise exception 'Inicia sesión para pedir'; end if;
  if coalesce(trim(envio->>'direccion'),'') = '' or coalesce(trim(envio->>'telefono'),'') = '' then raise exception 'Completa los datos de envío'; end if;
  if coalesce(cardinality(ids),0) = 0 then raise exception 'El pedido está vacío'; end if;
  v_dir := concat_ws(', ', nullif(envio->>'direccion',''), nullif(envio->>'ciudad',''), nullif(envio->>'referencia',''));
  update perfiles set nombre = envio->>'nombre', telefono = envio->>'telefono', direccion = envio->>'direccion' where id = auth.uid();
  insert into pedidos(cliente,total,direccion,envio) values (auth.uid(),0,v_dir,envio) returning id into v_pedido;
  for r in select * from prendas where id = any(ids) and activa order by id for update loop
    if r.stock - reservadas(r.id) < 1 then raise exception '% ya no está disponible', r.nombre; end if;
    insert into pedido_items values (v_pedido, r.id, r.ref, r.nombre, r.talla, r.precio);
    v_total := v_total + r.precio;
  end loop;
  if v_total = 0 then raise exception 'Esas prendas ya no existen'; end if;
  update pedidos set total = v_total where id = v_pedido;
  return v_pedido;
end $$;

-- El cliente solo cambia su pedido mientras no haya enviado comprobante
create or replace function cancelar_mi_pedido(p bigint) returns void language plpgsql security definer set search_path = public as
$$ begin
  update pedidos set estado = 'cancelado', paypal_orden = null where id = p and cliente = auth.uid() and estado = 'pendiente_pago';
  if not found then raise exception 'Este pedido ya no se puede cancelar'; end if;
end $$;

create or replace function quitar_prenda(p bigint, prenda bigint) returns void language plpgsql security definer set search_path = public as
$$ begin
  perform 1 from pedidos where id = p and cliente = auth.uid() and estado = 'pendiente_pago' for update;
  if not found then raise exception 'Este pedido ya no se puede cambiar'; end if;
  delete from pedido_items i where i.pedido = p and i.prenda = quitar_prenda.prenda;
  if exists (select 1 from pedido_items i where i.pedido = p) then
    update pedidos set total = (select sum(precio) from pedido_items i where i.pedido = p), paypal_orden = null where id = p;
  else perform cancelar_mi_pedido(p);
  end if;
end $$;

create or replace function cambiar_estado(p bigint, nuevo text, n_guia text default null) returns void
language plpgsql security definer set search_path = public as
$$ declare o pedidos; r record; msg text;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  select * into o from pedidos where id = p for update;
  if not found then raise exception 'Pedido no existe'; end if;
  if nuevo = 'pagado' and o.estado in ('pendiente_pago','comprobante_enviado') then
    for r in select prenda, nombre from pedido_items where pedido = p order by prenda loop
      update prendas set stock = stock - 1 where id = r.prenda and stock > 0;
      if not found then raise exception 'Sin stock: %', r.nombre; end if;
    end loop;
    msg := 'Recibimos tu pago del pedido #' || p || '. Está en proceso de envío.';
  elsif nuevo = 'enviado' and o.estado = 'pagado' then
    msg := 'Tu pedido #' || p || ' fue enviado.' || coalesce(' Guía: ' || nullif(n_guia,''), '');
  elsif nuevo = 'entregado' and o.estado = 'enviado' then
    msg := 'Tu pedido #' || p || ' fue entregado. ¡Gracias!';
  elsif nuevo = 'cancelado' and o.estado in ('pendiente_pago','comprobante_enviado') then
    msg := 'Tu pedido #' || p || ' fue cancelado. Escríbenos si tienes dudas.';
  else raise exception 'Cambio no permitido: % -> %', o.estado, nuevo;
  end if;
  update pedidos set estado = nuevo, guia = coalesce(n_guia, guia) where id = p;
  insert into notificaciones(cliente,mensaje) values (o.cliente, msg);
end $$;

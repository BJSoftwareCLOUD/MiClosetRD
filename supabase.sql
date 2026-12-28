-- Ejecutar una sola vez en Supabase > SQL Editor
create table perfiles(
  id uuid primary key references auth.users on delete cascade,
  email text, nombre text default '', telefono text default '', direccion text default '',
  es_admin boolean not null default false);

create table prendas(
  id bigint generated always as identity primary key,
  ref text generated always as ('FR-' || lpad(id::text,3,'0')) stored,
  nombre text not null, descripcion text default '', talla text default '',
  precio int not null check (precio > 0), stock int not null default 1 check (stock >= 0),
  foto text default '', activa boolean not null default true);

create table pedidos(
  id bigint generated always as identity primary key,
  cliente uuid not null references perfiles(id),
  estado text not null default 'pendiente_pago'
    check (estado in ('pendiente_pago','comprobante_enviado','pagado','enviado','cancelado')),
  total int not null, direccion text not null, comprobante text, guia text, avisado text, paypal_orden text, paypal_usd numeric(10,2),
  creado timestamptz not null default now());

create table pedido_items(
  pedido bigint references pedidos(id) on delete cascade,
  prenda bigint references prendas(id),
  ref text, nombre text, talla text, precio int,
  primary key (pedido, prenda));

create table notificaciones(
  id bigint generated always as identity primary key,
  cliente uuid not null references perfiles(id) on delete cascade,
  mensaje text not null, leida boolean not null default false,
  creada timestamptz not null default now());

create table ajustes(id int primary key default 1 check (id = 1), datos_transferencia text default '');
insert into ajustes default values;

create function es_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select es_admin from perfiles where id = auth.uid()), false) $$;

create function nuevo_usuario() returns trigger language plpgsql security definer set search_path = public as
$$ begin
  insert into perfiles(id,email,nombre,telefono,direccion) values (new.id, new.email,
    coalesce(new.raw_user_meta_data->>'nombre',''), coalesce(new.raw_user_meta_data->>'telefono',''),
    coalesce(new.raw_user_meta_data->>'direccion',''));
  return new;
end $$;
create trigger al_registrarse after insert on auth.users for each row execute function nuevo_usuario();

-- Unidades reservadas: pedidos sin pagar de menos de 24 h, o con comprobante en revisión
create function reservadas(p bigint) returns int language sql stable security definer set search_path = public as
$$ select count(*)::int from pedido_items i join pedidos o on o.id = i.pedido
   where i.prenda = p and (o.estado = 'comprobante_enviado'
     or (o.estado = 'pendiente_pago' and o.creado > now() - interval '24 hours')) $$;

create function catalogo() returns table(id bigint, ref text, nombre text, descripcion text, talla text, precio int, foto text, disponible int)
language sql stable security definer set search_path = public as
$$ select p.id,p.ref,p.nombre,p.descripcion,p.talla,p.precio,p.foto, greatest(p.stock - reservadas(p.id),0)
   from prendas p where p.activa and p.stock > 0 order by p.id $$;

create function crear_pedido(ids bigint[]) returns bigint language plpgsql security definer set search_path = public as
$$ declare v_dir text; v_pedido bigint; v_total int := 0; r prendas;
begin
  if auth.uid() is null then raise exception 'Inicia sesión para pedir'; end if;
  select direccion into v_dir from perfiles where id = auth.uid();
  if coalesce(trim(v_dir),'') = '' then raise exception 'Completa tu dirección de envío'; end if;
  if coalesce(cardinality(ids),0) = 0 then raise exception 'El pedido está vacío'; end if;
  insert into pedidos(cliente,total,direccion) values (auth.uid(),0,v_dir) returning id into v_pedido;
  for r in select * from prendas where id = any(ids) and activa order by id for update loop
    if r.stock - reservadas(r.id) < 1 then raise exception '% ya no está disponible', r.nombre; end if;
    insert into pedido_items values (v_pedido, r.id, r.ref, r.nombre, r.talla, r.precio);
    v_total := v_total + r.precio;
  end loop;
  if v_total = 0 then raise exception 'Esas prendas ya no existen'; end if;
  update pedidos set total = v_total where id = v_pedido;
  return v_pedido;
end $$;

create function enviar_comprobante(p bigint, ruta text) returns void language plpgsql security definer set search_path = public as
$$ begin
  -- Si la reserva venció, solo se acepta el pago cuando las prendas siguen libres
  perform 1 from prendas where id in (select prenda from pedido_items where pedido = p) order by id for update;
  if exists (select 1 from pedidos o join pedido_items i on i.pedido = o.id join prendas r on r.id = i.prenda
    where o.id = p and o.cliente = auth.uid() and o.estado = 'pendiente_pago'
      and o.creado <= now() - interval '24 hours' and r.stock - reservadas(r.id) < 1) then
    raise exception 'Tu reserva venció y una prenda ya no está disponible. Escríbenos antes de transferir.';
  end if;
  update pedidos set comprobante = ruta, estado = 'comprobante_enviado'
   where id = p and cliente = auth.uid() and estado in ('pendiente_pago','comprobante_enviado')
     and ruta like auth.uid()::text || '/%';
  if not found then raise exception 'No se puede subir el comprobante de este pedido'; end if;
end $$;

-- Datos para el correo a la propietaria; responde una sola vez por comprobante
create function aviso_comprobante(p bigint) returns json language plpgsql security definer set search_path = public as
$$ declare o pedidos;
begin
  update pedidos set avisado = comprobante
   where id = p and cliente = auth.uid() and estado = 'comprobante_enviado' and avisado is distinct from comprobante
   returning * into o;
  if not found then return null; end if;
  return (select json_build_object('total', o.total, 'direccion', o.direccion, 'nombre', f.nombre, 'telefono', f.telefono, 'email', f.email,
    'prendas', (select string_agg(ref || ' ' || nombre || ' (talla ' || talla || ')', E'\n') from pedido_items where pedido = p))
    from perfiles f where f.id = o.cliente);
end $$;

-- PayPal: solo el servidor (service_role) puede usar estas dos funciones
create function paypal_preparar(p bigint, u uuid) returns int language sql stable security definer set search_path = public as
$$ select total from pedidos where id = p and cliente = u and estado = 'pendiente_pago' and creado > now() - interval '24 hours' $$;

create function paypal_pagado(p bigint, orden text) returns void language plpgsql security definer set search_path = public as
$$ declare o pedidos; r record;
begin
  select * into o from pedidos where id = p for update;
  if o.estado is distinct from 'pendiente_pago' or o.paypal_orden is distinct from orden then raise exception 'El pedido no admite este pago'; end if;
  for r in select prenda, nombre from pedido_items where pedido = p order by prenda loop
    update prendas set stock = stock - 1 where id = r.prenda and stock > 0;
    if not found then raise exception 'Sin stock: %', r.nombre; end if;
  end loop;
  update pedidos set estado = 'pagado' where id = p;
  insert into notificaciones(cliente,mensaje) values (o.cliente, 'Recibimos tu pago por PayPal del pedido #' || p || '.');
end $$;
revoke execute on function paypal_preparar(bigint,uuid), paypal_pagado(bigint,text) from public, anon, authenticated;
grant execute on function paypal_preparar(bigint,uuid), paypal_pagado(bigint,text) to service_role;

-- Solo admin: validar pago (descuenta stock), marcar enviado o cancelar
create function cambiar_estado(p bigint, nuevo text, n_guia text default null) returns void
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
    msg := 'Confirmamos el pago de tu pedido #' || p || '.';
  elsif nuevo = 'enviado' and o.estado = 'pagado' then
    msg := 'Tu pedido #' || p || ' fue enviado.' || coalesce(' Guía: ' || nullif(n_guia,''), '');
  elsif nuevo = 'cancelado' and o.estado in ('pendiente_pago','comprobante_enviado') then
    msg := 'Tu pedido #' || p || ' fue cancelado. Escríbenos si tienes dudas.';
  else raise exception 'Cambio no permitido: % -> %', o.estado, nuevo;
  end if;
  update pedidos set estado = nuevo, guia = coalesce(n_guia, guia) where id = p;
  insert into notificaciones(cliente,mensaje) values (o.cliente, msg);
end $$;

-- Seguridad por fila
alter table perfiles enable row level security;
alter table prendas enable row level security;
alter table pedidos enable row level security;
alter table pedido_items enable row level security;
alter table notificaciones enable row level security;
alter table ajustes enable row level security;

create policy ver on perfiles for select using (id = auth.uid() or es_admin());
create policy editar on perfiles for update using (id = auth.uid());
revoke insert, update, delete on perfiles from anon, authenticated;
grant update (nombre, telefono, direccion) on perfiles to authenticated;
create policy admin on prendas for all using (es_admin()) with check (es_admin());
create policy ver on pedidos for select using (cliente = auth.uid() or es_admin());
create policy ver on pedido_items for select using (exists (select 1 from pedidos o where o.id = pedido and (o.cliente = auth.uid() or es_admin())));
create policy ver on notificaciones for select using (cliente = auth.uid());
create policy leer on notificaciones for update using (cliente = auth.uid());
revoke insert, update, delete on notificaciones from anon, authenticated;
grant update (leida) on notificaciones to authenticated;
create policy ver on ajustes for select to authenticated using (true);
create policy admin on ajustes for update using (es_admin());

-- Fotos (públicas) y comprobantes (privados)
insert into storage.buckets(id,name,public) values ('prendas','prendas',true), ('comprobantes','comprobantes',false);
create policy "admin fotos" on storage.objects for all to authenticated
  using (bucket_id = 'prendas' and es_admin()) with check (bucket_id = 'prendas' and es_admin());
create policy "subir comprobante" on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "ver comprobante" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and ((storage.foldername(name))[1] = auth.uid()::text or es_admin()));

-- Mercancía inicial
insert into prendas(nombre,descripcion,talla,precio,foto) values
('White Elegance','Un diseño delicado para brillar con elegancia.','S',1500,'img/white-elegance.jpg'),
('Nude Elegance','Un diseño sofisticado y femenino que no pasa desapercibido.','M',1000,'img/nude.jpg'),
('Timeless Chic','Femenino, delicado y con un encanto especial.','M',700,'img/timeless.jpg'),
('Blue Print Set','Un conjunto que roba miradas. Fresco, moderno y lleno de personalidad.','S',700,'img/blue-set.jpg'),
('White Wide Leg','Elegancia y comodidad en una sola pieza. Un clásico imprescindible.','S',700,'img/wide-leg.jpg'),
('Satin Glow','Un toque de glamour y delicadeza para destacar.','S',550,'img/satin-glow.jpg'),
('Blue Floral','Delicadeza y elegancia en cada detalle.','S',500,'img/blue-floral.jpg'),
('Soft Blue','Un toque de delicadeza y estilo para destacar.','M',400,'img/soft-blue.jpg'),
('Ivory Top','Simple, delicado y elegante. El básico perfecto para elevar tu look.','S',350,'img/ivory.jpg'),
('Black Is Always a Good Idea','Elegante, delicada y con mucho estilo.','M',600,'img/black-top.jpg'),
('Pants Camila','Un clásico que nunca falla. Elegancia y versatilidad en una sola pieza.','US 2',950,'img/black-pants.jpg');

-- Después de registrarte en la tienda, hazte administrador (cambia el correo):
-- update perfiles set es_admin = true where email = 'nicoleramosferreira282@gmail.com';

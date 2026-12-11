-- NUMAX · Base de datos en Supabase (cuentas, pedidos, premios, sorteos, bolsa y actividad)
-- JVSys · diciembre 2026
--
-- Diseño de seguridad:
--   * Las tablas viven en el esquema "numax", que NO se publica en la API. Nadie desde
--     internet puede leerlas ni escribirlas directamente.
--   * La app solo puede llamar a las funciones de "public" de este archivo (RPC). Cada una
--     revisa la sesión (auth.uid()) y las reglas del negocio: 18+, aviso de privacidad,
--     3 solicitudes gratis, paquetes de 5, precio y límite mensual calculados aquí.
--   * RLS activado en todas las tablas sin políticas para la API (defensa extra).
--   * Las contraseñas las maneja Supabase Auth; aquí nunca se guardan.

create schema if not exists numax;
revoke all on schema numax from public, anon, authenticated;

-- ---------- Ajustes del negocio (una sola fila; se cambian desde el Table Editor) ----------
create table numax.ajustes (
  id                   boolean primary key default true check (id),
  gratis               int not null default 3,     -- solicitudes gratis por participante
  gratis_por_solicitud int not null default 1,     -- combinaciones por solicitud gratis
  paquete              int not null default 5,     -- combinaciones por paquete pagado
  precio_paquete       numeric(10,2) not null default 29,  -- MXN
  limite_mensual_default int not null default 300
);
insert into numax.ajustes default values;

create table numax.premios_reglas (
  aciertos   int primary key check (aciertos between 1 and 6),
  solicitudes int not null,
  verificar  boolean not null default false,
  texto      text not null
);
insert into numax.premios_reglas values
  (3, 1,  false, '1 solicitud gratis extra'),
  (4, 5,  false, '5 solicitudes gratis extra'),
  (5, 20, true,  '20 solicitudes gratis extra (con foto del boleto)'),
  (6, 50, true,  '50 solicitudes gratis extra y reconocimiento especial (con foto del boleto)');

-- ---------- Perfiles (uno por cuenta de Supabase Auth) ----------
create table numax.perfiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  creado_en          timestamptz not null default now(),
  nombre             text not null check (char_length(nombre) between 1 and 80),
  correo             text not null,
  fecha_nacimiento   date not null,
  acepta_privacidad_en timestamptz not null,
  acepta_mensajes    boolean not null default false,
  limite_mensual     int not null default 300 check (limite_mensual between 0 and 100000),
  gratis_usadas      int not null default 0 check (gratis_usadas >= 0),
  ilimitado          boolean not null default false,  -- acceso sin cobro (antes: ILIMITADOS)
  es_admin           boolean not null default false,  -- puede ver el panel (antes: ADMINS)
  ingresos           int not null default 0,
  ultimo_ingreso     timestamptz,
  constraint mayor_de_edad check (fecha_nacimiento <= (creado_en at time zone 'America/Mexico_City')::date - interval '18 years')
);
create unique index perfiles_correo_idx on numax.perfiles (lower(correo));

-- ---------- Pedidos (gratis, ilimitados y paquetes pagados) ----------
create table numax.pedidos (
  folio            text primary key,
  creado_en        timestamptz not null default now(),
  user_id          uuid not null references numax.perfiles(id) on delete cascade,
  producto         text not null,
  metodo           text not null default '',
  combinaciones    jsonb not null,           -- [[1,2,3,4,5,6], ...] ya ordenadas
  num_combinaciones int not null,
  total_mxn        numeric(10,2) not null default 0,
  estado           text not null check (estado in ('pendiente de pago','pagado','entregado','cancelado')),
  metodo_pago      text not null default '',  -- gratis | ilimitado | NexoPay | manual
  referencia_pago  text,                      -- id de la operación en NexoPay (siguiente paso)
  pagado_en        timestamptz,
  notas            text not null default ''
);
create index pedidos_user_idx on numax.pedidos (user_id, creado_en desc);

-- ---------- Bitácora de eventos del servidor ----------
create table numax.eventos (
  id        bigint generated always as identity primary key,
  creado_en timestamptz not null default now(),
  user_id   uuid references numax.perfiles(id) on delete set null,
  tipo      text not null,
  detalle   text not null default ''
);
create index eventos_fecha_idx on numax.eventos (creado_en);
create index eventos_user_idx on numax.eventos (user_id);

-- ---------- Resultados oficiales (Melate, Revancha y Revanchita) ----------
create table numax.sorteos (
  juego     text not null default 'melate' check (juego in ('melate','revancha','revanchita')),
  concurso  int  not null check (concurso > 0),
  fecha     date not null,
  n1 smallint not null, n2 smallint not null, n3 smallint not null,
  n4 smallint not null, n5 smallint not null, n6 smallint not null,
  adicional smallint,
  primary key (juego, concurso),
  constraint numeros_validos check (
    least(n1,n2,n3,n4,n5,n6) >= 1 and greatest(n1,n2,n3,n4,n5,n6) <= 56
    and (adicional is null or adicional between 1 and 56)
    and n1 not in (n2,n3,n4,n5,n6) and n2 not in (n3,n4,n5,n6) and n3 not in (n4,n5,n6)
    and n4 not in (n5,n6) and n5 <> n6)
);

-- ---------- Bolsa del próximo sorteo (la escribe Xavier) ----------
create table numax.bolsa (
  juego          text primary key check (juego in ('melate','revancha','revanchita')),
  monto_mxn      bigint check (monto_mxn >= 0),
  concurso       int,
  fecha_sorteo   date,
  actualizado_en timestamptz not null default now()
);
insert into numax.bolsa (juego) values ('melate'), ('revancha'), ('revanchita');

-- ---------- Gratificaciones por aciertos reales ----------
create table numax.gratificaciones (
  id               text primary key,
  creado_en        timestamptz not null default now(),
  user_id          uuid not null references numax.perfiles(id) on delete cascade,
  folio            text not null references numax.pedidos(folio) on delete cascade,
  concurso         int not null,
  fecha_sorteo     date not null,
  combinacion      text not null,
  aciertos         int not null,
  premio           text not null,
  solicitudes_extra int not null default 0,
  estado           text not null check (estado in ('otorgado','por verificar','rechazado')),
  notas            text not null default '',
  unique (folio, concurso, combinacion)
);
create index gratificaciones_user_idx on numax.gratificaciones (user_id);

-- ---------- Actividad para el panel (sin IP, sin ubicación) ----------
create table numax.actividad (
  id          bigint generated always as identity primary key,
  creado_en   timestamptz not null default now(),
  visitante   text not null,
  sesion      text not null,
  user_id     uuid references numax.perfiles(id) on delete set null,
  tipo        text not null,
  detalle     text not null default '',
  dispositivo text not null default '',
  origen      text not null default ''
);
create index actividad_fecha_idx on numax.actividad (creado_en);
create index actividad_sesion_idx on numax.actividad (sesion, creado_en);
create index actividad_user_idx on numax.actividad (user_id);

-- RLS en todo (sin políticas = cerrado para la API, aunque el esquema se publicara por error)
alter table numax.ajustes         enable row level security;
alter table numax.premios_reglas  enable row level security;
alter table numax.perfiles        enable row level security;
alter table numax.pedidos         enable row level security;
alter table numax.eventos         enable row level security;
alter table numax.sorteos         enable row level security;
alter table numax.bolsa           enable row level security;
alter table numax.gratificaciones enable row level security;
alter table numax.actividad       enable row level security;
revoke all on all tables in schema numax from public, anon, authenticated;

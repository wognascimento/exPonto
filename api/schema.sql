create table if not exists users (
    id text primary key,
    nome text not null,
    email text not null unique,
    password_hash text not null,
    email_verified_at timestamptz null,
    remember_token text null,
    must_change_password boolean not null default true,
    ativo boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz null
);

create table if not exists sessions (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    device_id text not null,
    token text not null unique,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
);

create index if not exists ix_sessions_user_device on sessions(user_id, device_id);
create index if not exists ix_sessions_token on sessions(token);

create table if not exists user_devices (
    user_id text not null references users(id) on delete cascade,
    device_id text not null,
    status text not null default 'active',
    blocked_at timestamptz null,
    last_seen_at timestamptz null,
    created_at timestamptz not null default now(),
    updated_at timestamptz null,
    primary key (user_id, device_id)
);

create index if not exists ix_user_devices_user_status on user_devices(user_id, status);

create table if not exists funcoes (
    id text primary key,
    id_usuario text not null references users(id) on delete cascade,
    funcao text not null,
    valor numeric(12,2) not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz null
);

create index if not exists ix_funcoes_usuario on funcoes(id_usuario);

create table if not exists integrantes (
    id text primary key,
    id_usuario text not null references users(id) on delete cascade,
    cpf text not null,
    nome text not null,
    funcao_id text not null references funcoes(id),
    biometria_facial text null,
    face_encoding double precision[] null,
    ativo boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz null
);

create index if not exists ix_integrantes_usuario on integrantes(id_usuario);
create index if not exists ix_integrantes_funcao on integrantes(funcao_id);

create table if not exists clientes (
    id text primary key,
    id_aprovado text not null,
    nome text not null,
    sigla text not null,
    latitude double precision not null,
    longitude double precision not null,
    raio double precision not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz null
);

create unique index if not exists ux_clientes_id_aprovado on clientes(id_aprovado);

create table if not exists user_clientes (
    user_id text not null references users(id) on delete cascade,
    cliente_id text not null references clientes(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, cliente_id)
);

create index if not exists ix_user_clientes_user on user_clientes(user_id);
create index if not exists ix_user_clientes_cliente on user_clientes(cliente_id);

create table if not exists apontamentos (
    id text primary key,
    id_usuario text not null references users(id) on delete cascade,
    cliente_id text not null references clientes(id),
    integrante_id text not null references integrantes(id),
    tipo text not null check (tipo in ('entrada', 'saida')),
    latitude double precision not null,
    longitude double precision not null,
    timestamp timestamptz not null,
    dentro_do_raio boolean not null default false,
    biometria_verificada boolean not null default false,
    liveness_verificado boolean not null default false,
    offline_face_verified boolean not null default false,
    offline_device_biometric_verified boolean not null default false,
    synced_from_offline boolean not null default false,
    localizacao_status text not null default 'aprovado',
    solicitacao_ajuste_id text null,
    created_at timestamptz not null default now()
);

create index if not exists ix_apontamentos_usuario_timestamp on apontamentos(id_usuario, timestamp desc);
create index if not exists ix_apontamentos_cliente_timestamp on apontamentos(cliente_id, timestamp desc);
create index if not exists ix_apontamentos_integrante_timestamp on apontamentos(integrante_id, timestamp desc);

create table if not exists solicitacoes_ajuste (
    id text primary key,
    id_usuario text not null references users(id) on delete cascade,
    cliente_id text not null references clientes(id),
    latitude_atual double precision not null,
    longitude_atual double precision not null,
    nova_latitude double precision not null,
    nova_longitude double precision not null,
    motivo text null,
    status text not null default 'pendente',
    approval_token text null,
    decided_at timestamptz null,
    decided_by text null,
    created_at timestamptz not null default now(),
    updated_at timestamptz null
);

create index if not exists ix_solicitacoes_usuario_status on solicitacoes_ajuste(id_usuario, status);

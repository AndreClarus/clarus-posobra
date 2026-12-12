-- Preferências de tela do usuário (ex.: largura das colunas do Em aberto)
create table if not exists preferencias (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz not null default now()
);
alter table preferencias enable row level security;
drop policy if exists acesso_logado on preferencias;
create policy acesso_logado on preferencias for all to authenticated using (true) with check (true);
grant select, insert, update, delete on preferencias to authenticated;

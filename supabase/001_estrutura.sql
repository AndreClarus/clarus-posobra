-- Sistema de Gestão de Pós-Obra – Clarus Construtora
-- 001: estrutura inicial do banco (fase 1)

create extension if not exists unaccent;

-- ---------- tipos ----------
create type status_chamado as enum ('sem_previsao','proximo_agendar','aguardando_cliente','agendado','terceirizado','concluido');
create type classificacao_chamado as enum ('clarus','fornecedor','cortesia','melhoria','reforma','sem_marcacao');
create type tipo_local as enum ('unidade','area_comum','externo');
create type tipo_equipe as enum ('propria','terceiro');
create type status_visita as enum ('pretendida','confirmada','falta_acabamento','concluida','cancelada');

-- ---------- cadastros ----------
create table empreendimentos (
  id bigint generated always as identity primary key,
  nome text not null unique,
  sigla text not null unique,
  endereco text,
  qtd_unidades int,
  data_entrega date,
  fim_garantia date,
  ordem_entrega int,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table locais (
  id bigint generated always as identity primary key,
  empreendimento_id bigint not null references empreendimentos(id),
  tipo tipo_local not null default 'unidade',
  identificacao text not null,
  proprietario text,
  telefone text,
  unique (empreendimento_id, identificacao)
);

create table equipes (
  id bigint generated always as identity primary key,
  nome text not null unique,
  tipo tipo_equipe not null default 'terceiro',
  apelidos text[] not null default '{}',
  especialidade text,
  telefone text,
  ativo boolean not null default true
);

create table categorias (
  id bigint generated always as identity primary key,
  nome text not null unique
);

-- ---------- relatórios semanais ----------
create table relatorios (
  id bigint generated always as identity primary key,
  revisao int not null unique,
  periodo_inicio date not null,
  periodo_fim date not null,
  gerado_em timestamptz not null default now(),
  enviado boolean not null default false
);

-- ---------- chamados ----------
create sequence chamado_numero;

create table chamados (
  id bigint generated always as identity primary key,
  codigo text not null unique,
  local_id bigint not null references locais(id),
  cliente text,
  telefone text,
  data_recebimento date,
  mes_referencia date,               -- mês do histórico importado (planilhas antigas não têm data de abertura)
  origem text default 'whatsapp',
  descricao text not null,
  categoria_id bigint references categorias(id),
  status status_chamado not null default 'sem_previsao',
  terceiro_id bigint references equipes(id),
  observacao text,
  reincidente boolean not null default false,
  -- conclusão
  solucao text,
  data_conclusao date,
  classificacao classificacao_chamado,
  fornecedor_id bigint references equipes(id),
  relatorio_id bigint references relatorios(id),   -- trava: chamado entra em um único Resumo semanal
  importado_de text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index on chamados (local_id);
create index on chamados (status);
create index on chamados (data_conclusao);

-- código automático PO-AAAA-NNNN para chamados novos
create function gerar_codigo_chamado() returns trigger language plpgsql as $$
begin
  if new.codigo is null or new.codigo = '' then
    new.codigo := 'PO-' || to_char(now() at time zone 'America/Sao_Paulo','YYYY') || '-' || lpad(nextval('chamado_numero')::text, 4, '0');
  end if;
  return new;
end $$;
create trigger chamados_codigo before insert on chamados for each row execute function gerar_codigo_chamado();

create table chamado_responsaveis (
  chamado_id bigint not null references chamados(id) on delete cascade,
  equipe_id bigint not null references equipes(id),
  primary key (chamado_id, equipe_id)
);

-- ---------- visitas (agenda) ----------
create table visitas (
  id bigint generated always as identity primary key,
  chamado_id bigint not null references chamados(id) on delete cascade,
  data date not null,
  hora time,
  turno text,                         -- manhã, tarde, sem horário
  status status_visita not null default 'pretendida',
  senha_fechadura text,               -- nunca exportada para Excel nem dashboard
  observacao text,
  criado_em timestamptz not null default now()
);
create index on visitas (data);

create table visita_equipes (
  visita_id bigint not null references visitas(id) on delete cascade,
  equipe_id bigint not null references equipes(id),
  primary key (visita_id, equipe_id)
);

-- ---------- anexos (arquivos ficam no Google Drive) ----------
create table anexos (
  id bigint generated always as identity primary key,
  chamado_id bigint not null references chamados(id) on delete cascade,
  tipo text not null,                 -- foto, video, documento
  fase text not null default 'abertura', -- abertura, execucao, conclusao
  nome text,
  drive_file_id text,
  tamanho_bytes bigint,
  excluido_em timestamptz,            -- mídia apagada do Drive para liberar espaço
  criado_em timestamptz not null default now()
);

-- ---------- linha do tempo automática ----------
create table historico (
  id bigint generated always as identity primary key,
  chamado_id bigint not null references chamados(id) on delete cascade,
  quando timestamptz not null default now(),
  evento text not null,
  de text,
  para text,
  detalhe text
);
create index on historico (chamado_id, quando);

create function registrar_historico_chamado() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.importado_de is null then
      insert into historico (chamado_id, evento, para) values (new.id, 'criado', new.status::text);
    end if;
  else
    if new.status is distinct from old.status then
      insert into historico (chamado_id, evento, de, para) values (new.id, 'status', old.status::text, new.status::text);
    end if;
    if new.data_conclusao is distinct from old.data_conclusao and new.data_conclusao is not null then
      insert into historico (chamado_id, evento, para, detalhe) values (new.id, 'concluido', new.data_conclusao::text, new.solucao);
    end if;
    new.atualizado_em := now();
  end if;
  return new;
end $$;
create trigger chamados_hist_ins after insert on chamados for each row execute function registrar_historico_chamado();
create trigger chamados_hist_upd before update on chamados for each row execute function registrar_historico_chamado();

create function registrar_historico_visita() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into historico (chamado_id, evento, para, detalhe) values (new.chamado_id, 'visita agendada', new.data::text, new.status::text);
  elsif new.data is distinct from old.data then
    insert into historico (chamado_id, evento, de, para) values (new.chamado_id, 'visita remarcada', old.data::text, new.data::text);
  elsif new.status is distinct from old.status then
    insert into historico (chamado_id, evento, de, para, detalhe) values (new.chamado_id, 'visita', old.status::text, new.status::text, new.data::text);
  end if;
  return new;
end $$;
create trigger visitas_hist after insert or update on visitas for each row execute function registrar_historico_visita();

-- ---------- segurança: só usuários logados acessam ----------
do $$
declare t text;
begin
  foreach t in array array['empreendimentos','locais','equipes','categorias','relatorios','chamados','chamado_responsaveis','visitas','visita_equipes','anexos','historico']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "acesso_logado" on %I for all to authenticated using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
grant usage on sequence chamado_numero to authenticated;

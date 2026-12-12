-- Modo documento: ordem das linhas no dia e linhas em branco antes de cada visita
alter table visitas add column if not exists ordem integer;
alter table visitas add column if not exists espaco_antes smallint not null default 0;
alter table visitas add column if not exists espaco_depois smallint not null default 0;

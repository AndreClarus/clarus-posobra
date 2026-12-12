-- Fotos e vídeos também na visita da agenda (inclusive compromisso sem atendimento)
alter table anexos alter column chamado_id drop not null;
alter table anexos add column if not exists visita_id bigint references visitas(id) on delete set null;
create index if not exists anexos_visita_idx on anexos(visita_id);

-- Agenda com compromissos que não são um atendimento (como no Word da agenda):
-- a visita pode ter só a unidade (local_id) ou um texto livre (local_texto) e a sua própria descrição.
alter table visitas alter column chamado_id drop not null;
alter table visitas add column if not exists local_id bigint references locais(id);
alter table visitas add column if not exists local_texto text;
alter table visitas add column if not exists descricao text;

create or replace function registrar_historico_visita() returns trigger language plpgsql as $$
begin
  if new.chamado_id is null then return new; end if;
  if tg_op = 'INSERT' then
    insert into historico (chamado_id, evento, para, detalhe) values (new.chamado_id, 'visita agendada', new.data::text, new.status::text);
  elsif new.data is distinct from old.data then
    insert into historico (chamado_id, evento, de, para) values (new.chamado_id, 'visita remarcada', old.data::text, new.data::text);
  elsif new.status is distinct from old.status then
    insert into historico (chamado_id, evento, de, para, detalhe) values (new.chamado_id, 'visita', old.status::text, new.status::text, new.data::text);
  end if;
  return new;
end $$;

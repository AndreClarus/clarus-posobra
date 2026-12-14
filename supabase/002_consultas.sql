-- 002: visão consolidada dos chamados para as telas (respeita a segurança das tabelas)
create or replace view v_chamados with (security_invoker = true) as
select
  c.id, c.codigo, c.status, c.classificacao,
  e.id as empreendimento_id, e.nome as empreendimento, e.sigla,
  l.id as local_id, l.identificacao as unidade, l.tipo as tipo_local,
  c.cliente, c.telefone, c.data_recebimento, c.mes_referencia, c.data_conclusao,
  coalesce(c.data_conclusao, c.mes_referencia, c.data_recebimento) as data_ref,
  c.descricao, c.solucao, c.observacao, c.reincidente,
  cat.nome as categoria,
  f.nome as fornecedor,
  t.nome as terceiro,
  (select string_agg(eq.nome, ' / ' order by eq.nome)
     from chamado_responsaveis cr join equipes eq on eq.id = cr.equipe_id
    where cr.chamado_id = c.id) as responsaveis,
  c.importado_de, c.criado_em, c.relatorio_id
from chamados c
join locais l on l.id = c.local_id
join empreendimentos e on e.id = l.empreendimento_id
left join categorias cat on cat.id = c.categoria_id
left join equipes f on f.id = c.fornecedor_id
left join equipes t on t.id = c.terceiro_id;

grant select on v_chamados to authenticated;

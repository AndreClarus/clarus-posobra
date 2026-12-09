# Gera os arquivos SQL de importação a partir de import/dados.json
import json, os
d = json.load(open('import/dados.json'))
os.makedirs('supabase/dados', exist_ok=True)

def q(v):
    if v is None: return 'null'
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return str(v)
    return "'" + str(v).replace("'", "''") + "'"

def arr(a): return "array[" + ",".join(q(x) for x in a) + "]::text[]" if a else "'{}'::text[]"

files = []
# 1. cadastros
s = ["insert into empreendimentos (nome,sigla,qtd_unidades,data_entrega,fim_garantia,ordem_entrega) values"]
s.append(",\n".join(f"({q(e['nome'])},{q(e['sigla'])},{q(e['qtd_unidades'])},{q(e['data_entrega'])},{q(e['fim_garantia'])},{e['ordem_entrega']})" for e in d['empreendimentos']) + ";")
s.append("insert into categorias (nome) values " + ",".join(f"({q(c)})" for c in d['categorias']) + ";")
s.append("insert into equipes (nome,tipo,apelidos) values")
s.append(",\n".join(f"({q(e['nome'])},{q(e['tipo'])},{arr(e['apelidos'])})" for e in d['equipes']) + ";")
s.append("insert into locais (empreendimento_id,tipo,identificacao) select e.id, v.tipo::tipo_local, v.ident from (values")
s.append(",\n".join(f"({q(l['empreendimento'])},{q(l['tipo'])},{q(l['identificacao'])})" for l in d['locais']))
s.append(") v(emp,tipo,ident) join empreendimentos e on e.nome=v.emp;")
files.append(('02_cadastros.sql', "\n".join(s)))

# 2. histórico em blocos
H = d['historico']
B = 900
for i in range(0, len(H), B):
    rows = H[i:i+B]
    s = ["with v(codigo,mes,emp,ident,descricao,solucao,clas,forn,cat) as (values"]
    s.append(",\n".join(f"({q(h['codigo'])},{q(h['mes']+'-01')},{q(h['local'][0])},{q(h['local'][1])},{q(h['descricao'])},{q(h['solucao'])},{q(h['classificacao'])},{q(h['fornecedor'])},{q(h['categoria'])})" for h in rows))
    s.append("""), ins as (
insert into chamados (codigo,local_id,mes_referencia,descricao,solucao,status,classificacao,fornecedor_id,categoria_id,importado_de)
select v.codigo, l.id, v.mes::date, v.descricao, v.solucao, 'concluido', v.clas::classificacao_chamado, f.id, c.id, 'Resumo pós obra.xlsx'
from v join empreendimentos e on e.nome=v.emp join locais l on l.empreendimento_id=e.id and l.identificacao=v.ident
left join equipes f on f.nome=v.forn left join categorias c on c.nome=v.cat
returning id, codigo)
insert into chamado_responsaveis (chamado_id, equipe_id)
select ins.id, eq.id from ins join (values""")
    pares = [(h['codigo'], r) for h in rows for r in h['responsaveis']]
    s.append(",\n".join(f"({q(c)},{q(r)})" for c, r in pares) if pares else "('',''::text)")
    s.append(") p(codigo,equipe) on p.codigo=ins.codigo join equipes eq on eq.nome=p.equipe;")
    files.append((f'03_historico_{i//B+1}.sql', "\n".join(s)))

# 3. abertos
A = d['abertos']
s = ["with v(emp,ident,cliente,telefone,receb,descricao,status,terc,obs,cat,visita) as (values"]
s.append(",\n".join(f"({q(a['local'][0])},{q(a['local'][1])},{q(a['cliente'])},{q(a['telefone'])},{q(a['data_recebimento'])},{q(a['descricao'])},{q(a['status'])},{q(a['terceiro'])},{q(a['observacao'])},{q(a['categoria'])},{q(a['visita_data'])})" for a in A))
s.append("""), ins as (
insert into chamados (local_id,cliente,telefone,data_recebimento,descricao,status,terceiro_id,observacao,categoria_id,importado_de)
select l.id, v.cliente, v.telefone, v.receb::date, v.descricao, v.status::status_chamado, t.id, v.obs, c.id, 'Pós Obra - Em aberto.xlsx'
from v join empreendimentos e on e.nome=v.emp join locais l on l.empreendimento_id=e.id and l.identificacao=v.ident
left join equipes t on t.nome=v.terc left join categorias c on c.nome=v.cat
returning id, descricao, local_id)
insert into visitas (chamado_id, data, status)
select ins.id, v.visita::date, 'confirmada' from ins join locais l on l.id=ins.local_id join empreendimentos e on e.id=l.empreendimento_id
join v on v.emp=e.nome and v.ident=l.identificacao and v.descricao=ins.descricao where v.visita is not null;""")
files.append(('04_abertos.sql', "\n".join(s)))

for n, c in files:
    open('supabase/dados/' + n, 'w').write(c)
    print(n, len(c))

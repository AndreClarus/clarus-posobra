# Gera os dados limpos para importação no Supabase (clarus-posobra)
import openpyxl, json, re, unicodedata, collections, datetime, sys
HIST='/mnt/user-data/uploads/92b67d86-Resumo_p_s_obra.xlsx'
ABERTO='/mnt/user-data/uploads/8a21a826-P_s_Obra_-_Em_aberto.xlsx'
dash=json.load(open('/home/claude/dash.json'))

def norm(s): return re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',str(s).lower()).encode('ascii','ignore').decode())

# ---------- empreendimentos ----------
SIGLAS={'Al Mare':'AMR','Catania':'CTN','Costa Sul':'CS','Essenza':'ESZ','Ile de France':'ILE','Jardim da Tulherias':'JT',
 'La Défense':'LD','Marechiaro':'MRC','Marettimo':'MRT','Monte Solaro':'MSO','Monte Viso':'MVS','Montmartre':'MT',
 'Montparnasse':'MPA','Montpellier':'MPE','Piemonte':'PMT','Pienza':'PZA','Portovenere':'PTV','Vivacità':'VCT','Imóveis terceiro':'TER'}
emps=[]
for i,o in enumerate(dash['obras_info']):
    emps.append(dict(nome=o['obra'],sigla=SIGLAS[o['obra']],qtd_unidades=o['qtd_apartamentos'],data_entrega=o['data_entrega'],fim_garantia=o['fim_garantia'],ordem_entrega=i))
EMP_BY_NORM={norm(e['nome']):e['nome'] for e in emps}
EMP_BY_NORM.update({'vivacita':'Vivacità','imoveisterceiros':'Imóveis terceiro'})
def emp_name(o):
    k=norm(o)
    return EMP_BY_NORM.get(k)

# ---------- equipes ----------
ALIAS={ # variação normalizada -> nome oficial
 'mazaroppi':'Mazaropi','maza':'Mazaropi','smartglass':'Smartglass','smart':'Smartglass','wnil':'Wnill','wnillserrana':'Wnill',
 'hidrobaiano':'Hidrobaiano','hidro':'Hidrobaiano','baiano':'Hidrobaiano','espacodrywall':'Espaço Drywall','casadaschaves':'Casa das Chaves',
 'casadachaves':'Casa das Chaves','oversea':'Over Sea','marazul':'Mar Azul','kruger':'Kruger Calhas','krugercalhas':'Kruger Calhas',
 'calhaskruger':'Kruger Calhas','costasul':'Costa Sul','moser':'Marmoraria Moser','marmorariamoser':'Marmoraria Moser','quality':'Quality Mármores',
 'qualitymarmores':'Quality Mármores','ideal':'Ideal Impermeabilizações','idealimpermabilizacoes':'Ideal Impermeabilizações','graf':'Graf Esquadrias',
 'grafesquadrias':'Graf Esquadrias','lao':'Lao Hidrômetros','laohidrometros':'Lao Hidrômetros','jjpintura':'JJ Pinturas','jjpinturas':'JJ Pinturas',
 'walframe':'Wallframe','wallframe':'Wallframe','ventsol':'Ventisol','ventisol':'Ventisol','fenixpreventivo':'Fenix Preventivo','mcclimatizacao':'MC Climatização',
 'mcclimatizacao':'MC Climatização','mccclimatizacao':'MC Climatização','celesc':'CELESC','weg':'WEG','taschibra':'Taschibra','alexandro':'Alexsandro',
 'alexsandro':'Alexsandro','iuri':'Yuri','yuri':'Yuri','pc':'PC Preventivo','pcpreventivo':'PC Preventivo','leandro':'Leandro Técnico',
 'leandrotecnico':'Leandro Técnico','elianes':'Eliane','eliane':'Eliane','pial':'Pial Legrand','piallegrand':'Pial Legrand','legrand':'Pial Legrand',
 'hidrobaiano':'Hidrobaiano',
}
PROPRIA={'Mazaropi','Gerson','Edinho','Ramon','Joel','Alessandro','Diego','Gabriel','Alex','Valdivino','Vanderlei','Matheus','Rogers','Sidmar','Wagner','Francisco','Antônio'}
IGNORAR={'todos','a','clarus','cortesia','todoposobra','assistencia','manutencoes','vinilico','marcenaria','marmoraria','dedetizadora','fonte'}
equipes={}  # nome -> dict
def equipe(raw):
    if raw is None: return None
    raw=str(raw).strip().strip('.')
    k=norm(raw)
    if not k or k in IGNORAR: return None
    nome=ALIAS.get(k)
    if not nome:
        # mesmo nome com grafia diferente (maiúsculas/acentos)
        for n in equipes:
            if norm(n)==k: nome=n;break
    nome=nome or raw
    e=equipes.setdefault(nome,dict(nome=nome,tipo='propria' if nome in PROPRIA else 'terceiro',apelidos=set(),usos=0))
    if raw!=nome: e['apelidos'].add(raw)
    e['usos']+=1
    return nome
def equipes_de(raw):
    if raw is None: return []
    s=str(raw)
    if norm(s) in ('terramarear',) or 'mar e ar' in s.lower(): return [equipe('Terra, Mar e Ar')]
    out=[]
    for p in re.split(r'\s*(?:/|,|\+| e )\s*',s):
        n=equipe(p)
        if n and n not in out: out.append(n)
    return out

# ---------- categorias (da dashboard) ----------
cats=dash['categorias_def']
cat_exact={};cat_text={}
for r in dash['historico']:
    cat_exact[(r['mes_key'],norm(r['obra']),norm(r['apto']),norm(r['problema']))]=r['categoria']
    cat_text.setdefault(norm(r['problema']),r['categoria'])
for r in dash['aberto']:
    cat_text.setdefault(norm(r['ocorrencia']),r['categoria'])

# ---------- locais ----------
locais={}  # (emp, ident) -> dict
def local(emp,apto):
    if emp=='Imóveis terceiro':
        tipo='externo'; ident=str(apto).strip() if apto not in (None,'') else 'Não informado'
    elif apto is None or str(apto).strip()=='' :
        tipo='area_comum'; ident='Não informado'
    else:
        a=str(apto).strip()
        if isinstance(apto,float) and apto.is_integer(): a=str(int(apto))
        if norm(a) in ('condominio','cond','condominios'): tipo,ident='area_comum','Condomínio'
        else:
            m=re.fullmatch(r'(?i)apto\.?\s*(\d+)',a)
            ident=m.group(1) if m else a
            tipo='unidade' if re.fullmatch(r'[\d/ ]+',ident) else 'area_comum'
    key=(emp,ident)
    locais.setdefault(key,dict(empreendimento=emp,tipo=tipo,identificacao=ident))
    return key

# ---------- histórico ----------
wb=openpyxl.load_workbook(HIST,read_only=True,data_only=True)
MES={'jan':1,'fev':2,'mar':3,'abr':4,'mai':5,'jun':6,'jul':7,'ago':8,'set':9,'out':10,'nov':11,'dez':12}
hist=[];descart=[];ajust=[]
for ws in wb.worksheets:
    t=ws.title.strip(); m=re.match(r'(\w{3})\.(\d{2})',t)
    mes=f"20{m.group(2)}-{MES[m.group(1).lower()]:02d}"
    antigo = t=='Fev.21'
    for rn,r in enumerate(ws.iter_rows(min_row=3,max_col=11,values_only=True),start=3):
        r=list(r)+[None]*(11-len(r))
        if antigo:
            num,_,oa,prob,sol,pc=r[1:7]
            if prob is None or oa is None: continue
            if not isinstance(num,(int,float)): descart.append((t,rn,'sem número',oa));continue
            if ' - ' in str(oa): o,a=str(oa).split(' - ',1)
            else: o,a=str(oa),None
            emp=emp_name(o.strip())
            if not emp: emp='Imóveis terceiro'; a=str(oa)
            a=re.sub(r'(?i)^apto\s*','',a.strip()) if a else a
            pcs=str(pc or '')
            clas,forn='sem_marcacao',None
            if re.match(r'(?i)sim\s*-\s*clarus',pcs): clas='clarus'
            elif re.match(r'(?i)sim\s*-',pcs): clas='fornecedor'; forn=equipe(pcs.split('-',1)[1].strip())
            elif norm(sol) in ('reforma','reformaimoveldeterceiro'): clas='reforma'
            elif 'melhoria' in norm(sol): clas='melhoria'
            resp=[]
        else:
            num,_,o,a,prob,sol,cc,cf,cort,rsp=r[1:11]
            if prob is None or o is None: continue
            if isinstance(o,(datetime.datetime,datetime.date)) or str(o).startswith('=') or not isinstance(num,(int,float)): descart.append((t,rn,'linha fora da tabela de chamados',str(o)[:40]));continue
            emp=emp_name(o)
            if not emp:
                ajust.append((t,rn,f'obra "{o}" lançada em Imóveis terceiro'))
                a=f"{o} {a}".strip() if a not in (None,'') else str(o); emp='Imóveis terceiro'
            forn=None
            if cc and norm(cc)=='clarus': clas='clarus'
            elif cf: clas='fornecedor'; forn=equipe(cf)
            elif cort and norm(cort)=='cortesia': clas='cortesia'
            elif cort and norm(cort).startswith('melhoria'): clas='melhoria'
            elif cort and norm(cort)=='reforma': clas='reforma'
            elif cort: clas='fornecedor'; forn=equipe(cort); ajust.append((t,rn,f'"{cort}" na coluna Cortesia tratado como fornecedor'))
            elif cc: clas='fornecedor'; forn=equipe(cc); ajust.append((t,rn,f'"{cc}" na coluna Clarus tratado como fornecedor'))
            else: clas='sem_marcacao'
            resp=equipes_de(rsp)
        lk=local(emp,a)
        prob_s=str(prob).strip(); sol_s=str(sol).strip() if sol else None
        cat=cat_exact.get((mes,norm(emp),norm(locais[lk]['identificacao']),norm(prob_s))) or cat_text.get(norm(prob_s)) or 'Outros / Não classificado'
        hist.append(dict(codigo=f"H-{mes}-{int(num):03d}",mes=mes,local=lk,descricao=prob_s,solucao=sol_s,classificacao=clas,fornecedor=forn,responsaveis=resp,categoria=cat))
# códigos duplicados (número repetido na mesma aba)
cnt=collections.Counter(h['codigo'] for h in hist); seen=collections.Counter()
for h in hist:
    if cnt[h['codigo']]>1:
        seen[h['codigo']]+=1
        if seen[h['codigo']]>1: ajust.append((h['mes'],'',f"número repetido {h['codigo']} → sufixo -{seen[h['codigo']]}")); h['codigo']+=f"-{seen[h['codigo']]}"

# ---------- abertos ----------
COR={'FF0070C0':'terceirizado','FF00B0F0':'agendado','FFFFC000':'proximo_agendar','FFFFFF00':'aguardando_cliente'}
wb2=openpyxl.load_workbook(ABERTO); ws=wb2.active; abertos=[]
for row in ws.iter_rows(min_row=7,max_row=40,max_col=9):
    v=[c.value for c in row]
    o,a,cli,tel,dt,oc,obs=v[1],v[2],v[3],v[4],v[5],v[6],v[7]
    if not o or not oc: continue
    emp=emp_name(str(o).title()) or emp_name(o)
    if not emp: ajust.append(('Em aberto',row[0].row,f'obra "{o}" não reconhecida'));continue
    c=row[1]; fill=c.fill.fgColor.rgb if c.fill and c.fill.fill_type and c.fill.fgColor.type=='rgb' else None
    st=COR.get(fill,'sem_previsao')
    obs_s=None; terc=None; vis=None
    if isinstance(obs,datetime.datetime): vis=obs.date().isoformat()
    elif obs:
        obs_s=str(obs).strip()
        n=ALIAS.get(norm(obs_s),obs_s)
        if any(norm(x)==norm(n) for x in equipes) or st=='terceirizado': terc=equipe(obs_s); obs_s=None if norm(n)==norm(terc or '') else obs_s
    lk=local(emp,a)
    abertos.append(dict(local=lk,cliente=cli,telefone=tel,data_recebimento=dt.date().isoformat() if dt else None,descricao=str(oc).strip(),status=st,terceiro=terc,observacao=obs_s,visita_data=vis,
        categoria=cat_text.get(norm(oc),'Outros / Não classificado')))

for e in equipes.values(): e['apelidos']=sorted(e['apelidos'])
out=dict(empreendimentos=emps,categorias=cats,equipes=sorted(equipes.values(),key=lambda e:-e['usos']),
 locais=[dict(v,key=list(k)) for k,v in locais.items()],historico=[dict(h,local=list(h['local'])) for h in hist],abertos=[dict(x,local=list(x['local'])) for x in abertos])
json.dump(out,open('import/dados.json','w'),ensure_ascii=False,indent=0,default=str)
json.dump(dict(descartadas=descart,ajustes=ajust),open('import/relatorio.json','w'),ensure_ascii=False,indent=1,default=str)
print('empreendimentos',len(emps),'equipes',len(equipes),'locais',len(locais),'historico',len(hist),'abertos',len(abertos))
print('descartadas',len(descart),'ajustes',len(ajust))
print(collections.Counter(h['classificacao'] for h in hist))
print(collections.Counter(h['categoria'] for h in hist).most_common(5), sum(1 for h in hist if h['categoria']=='Outros / Não classificado'))
print(collections.Counter(x['status'] for x in abertos))
print(collections.Counter(l['tipo'] for l in locais.values()))

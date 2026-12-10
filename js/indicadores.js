// Etapa 6 – indicadores internos (só com login)
import { carregarListas } from './listas.js';
import { buscarTudo, esc, STATUS, CLASSIFICACAO } from './util.js';
import { abrirChamado } from './chamado.js';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const COR = '#257de0';
const num = (n) => Number(n).toLocaleString('pt-BR');
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const dias = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const unid = (u) => (/^cond/i.test(u || '') ? 'Condomínio' : u);

const estado = { periodo: '12m', obra: '' };
let dadosCache = null;

async function carregar() {
  if (dadosCache && Date.now() - dadosCache.em < 120000) return dadosCache;
  const [chamados, visitas] = await Promise.all([
    buscarTudo('v_chamados', 'id,status,empreendimento,sigla,unidade,categoria,classificacao,fornecedor,terceiro,responsaveis,reincidente,data_recebimento,data_conclusao,data_ref,descricao'),
    buscarTudo('visitas', 'id,data,status', (q) => q.gte('data', hojeIso())),
  ]);
  dadosCache = { chamados, visitas, em: Date.now() };
  return dadosCache;
}

function intervalo() {
  const h = new Date();
  const y = h.getFullYear();
  if (estado.periodo === '12m') {
    const de = new Date(y, h.getMonth() - 11, 1);
    return { de: `${de.getFullYear()}-${String(de.getMonth() + 1).padStart(2, '0')}-01`, ate: hojeIso(), nome: 'últimos 12 meses' };
  }
  if (estado.periodo === 'ano') return { de: `${y}-01-01`, ate: `${y}-12-31`, nome: String(y) };
  if (estado.periodo === 'anoant') return { de: `${y - 1}-01-01`, ate: `${y - 1}-12-31`, nome: String(y - 1) };
  return { de: '0000-01-01', ate: '9999-12-31', nome: 'todo o histórico' };
}

// ---------- peças ----------
const tile = (rotulo, valor, sub = '') => `<div class="kpi"><span>${rotulo}</span><b>${valor}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;

// barras horizontais (rótulo, valor) com o número ao lado – leitura de tabela
function barras(itens, { cor = COR, total = null, vazio = 'Sem dados no período.' } = {}) {
  if (!itens.length) return `<p class="vazio">${vazio}</p>`;
  const max = Math.max(...itens.map((i) => i.valor), 1);
  return `<div class="hb">${itens.map((i) => `
    <div class="hb-linha" title="${esc(i.rotulo)}: ${num(i.valor)}${total ? ` (${pct(i.valor, total)})` : ''}">
      <span class="hb-rot">${i.marca ? `<i style="background:${i.marca}"></i>` : ''}${esc(i.rotulo)}</span>
      <span class="hb-trilho"><span class="hb-barra" style="width:${i.valor ? Math.max((i.valor / max) * 100, 0.8) : 0}%;background:${i.cor || cor}"></span></span>
      <span class="hb-val">${num(i.valor)}${total ? ` <small>${pct(i.valor, total)}</small>` : ''}</span>
    </div>`).join('')}</div>`;
}

// colunas por mês/ano em SVG, com dica ao passar o mouse
function colunas(serie) {
  if (!serie.length) return '<p class="vazio">Sem dados no período.</p>';
  const W = 720, H = 220, mt = 14, mb = 28, ml = 34, mr = 8;
  const max = Math.max(...serie.map((s) => s.valor), 1);
  const passo = Math.pow(10, Math.floor(Math.log10(max)));
  const topo = Math.ceil(max / passo) * passo;
  const larg = (W - ml - mr) / serie.length;
  const bw = Math.max(Math.min(larg - 2, 40), 3);
  const y = (v) => mt + (H - mt - mb) * (1 - v / topo);
  const marcas = [0, topo / 2, topo];
  const cadaRot = Math.ceil(serie.length / 14);
  return `<div class="col-caixa"><svg viewBox="0 0 ${W} ${H}" class="col-svg" role="img" aria-label="Concluídos por período">
    ${marcas.map((m) => `<line x1="${ml}" x2="${W - mr}" y1="${y(m)}" y2="${y(m)}" class="grade"/><text x="${ml - 6}" y="${y(m) + 4}" class="eixo" text-anchor="end">${num(Math.round(m))}</text>`).join('')}
    ${serie.map((s, i) => {
      const x = ml + i * larg + (larg - bw) / 2; const yy = y(s.valor); const h = H - mb - yy;
      const r = Math.min(4, bw / 2, h);
      const d = h <= 0 ? '' : `M${x},${H - mb} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${H - mb} Z`;
      return `<g class="col" data-i="${i}"><rect x="${ml + i * larg}" y="${mt}" width="${larg}" height="${H - mt - mb}" fill="transparent"/>
        <path d="${d}" fill="${COR}"/>
        ${i % cadaRot === 0 || i === serie.length - 1 ? `<text x="${x + bw / 2}" y="${H - 10}" class="eixo" text-anchor="middle">${s.rotulo}</text>` : ''}
        ${i === serie.length - 1 && s.valor ? `<text x="${x + bw / 2}" y="${yy - 4}" class="valor" text-anchor="middle">${num(s.valor)}</text>` : ''}</g>`;
    }).join('')}
  </svg><div class="col-dica" hidden></div></div>`;
}

function ligarDicas(el, serie) {
  const caixa = el.querySelector('.col-caixa'); if (!caixa) return;
  const dica = caixa.querySelector('.col-dica');
  caixa.querySelectorAll('.col').forEach((g) => {
    g.addEventListener('mouseenter', () => {
      const s = serie[+g.dataset.i];
      dica.innerHTML = `<b>${s.longo}</b><br>${num(s.valor)} concluído${s.valor === 1 ? '' : 's'}`;
      dica.hidden = false;
      const r = g.getBoundingClientRect(), c = caixa.getBoundingClientRect();
      dica.style.left = `${Math.min(Math.max(r.left - c.left + r.width / 2, 60), c.width - 60)}px`;
      g.classList.add('ativa');
    });
    g.addEventListener('mouseleave', () => { dica.hidden = true; g.classList.remove('ativa'); });
  });
}

const contar = (lista, chave) => {
  const m = new Map();
  lista.forEach((c) => { const k = chave(c); if (k == null || k === '') return; (Array.isArray(k) ? k : [k]).forEach((x) => m.set(x, (m.get(x) || 0) + 1)); });
  return [...m].map(([rotulo, valor]) => ({ rotulo, valor })).sort((a, b) => b.valor - a.valor);
};
// mostra os n maiores; o resto vira uma nota (uma barra "Outros" somada ficaria maior que todas)
const topo = (itens, n) => (itens.length <= n ? itens : Object.assign(itens.slice(0, n), { resto: itens.length - n }));
const nota = (itens) => (itens.resto ? `<p class="dica">E mais ${itens.resto} com menos atendimentos.</p>` : '');

// ---------- tela ----------
export async function telaIndicadores(el) {
  const [{ emps }, { chamados, visitas }] = await Promise.all([carregarListas(), carregar()]);
  const { de, ate, nome } = intervalo();
  const hoje = hojeIso();
  const daObra = chamados.filter((c) => !estado.obra || c.empreendimento === estado.obra);
  const abertos = daObra.filter((c) => c.status !== 'concluido');
  const concl = daObra.filter((c) => c.status === 'concluido' && c.data_ref && c.data_ref >= de && c.data_ref <= ate);

  // tempo até concluir (só quando há as duas datas)
  const tempos = concl.filter((c) => c.data_recebimento && c.data_conclusao && c.data_conclusao >= c.data_recebimento).map((c) => dias(c.data_recebimento, c.data_conclusao)).sort((a, b) => a - b);
  const mediana = tempos.length ? tempos[Math.floor(tempos.length / 2)] : null;
  const idade = (c) => (c.data_recebimento ? dias(c.data_recebimento, hoje) : null);
  const velhos = abertos.filter((c) => idade(c) > 30).length;
  const reinc = concl.filter((c) => c.reincidente).length;
  const prox7 = visitas.filter((v) => v.data <= (() => { const d = new Date(); d.setDate(d.getDate() + 6); return d.toISOString().slice(0, 10); })() && !['cancelada', 'concluida'].includes(v.status)).length;

  // série por mês (ou por ano no histórico todo)
  let serie;
  if (estado.periodo === 'tudo') {
    const anos = contar(concl, (c) => c.data_ref.slice(0, 4)).sort((a, b) => a.rotulo.localeCompare(b.rotulo));
    serie = anos.map((a) => ({ ...a, longo: a.rotulo }));
  } else {
    serie = [];
    const d0 = new Date(`${de}T12:00:00`), d1 = new Date(`${(ate > hoje ? (estado.periodo === 'ano' ? ate : hoje) : ate)}T12:00:00`);
    for (let d = new Date(d0.getFullYear(), d0.getMonth(), 1); d <= d1; d.setMonth(d.getMonth() + 1)) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      serie.push({ rotulo: `${MESES[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`, longo: `${MESES[d.getMonth()]} de ${d.getFullYear()}`, valor: concl.filter((c) => c.data_ref.startsWith(k)).length });
    }
  }
  const mesesComDado = serie.filter((s) => s.valor).length || 1;

  const porStatus = Object.entries(STATUS).filter(([k]) => k !== 'concluido')
    .map(([k, s]) => ({ rotulo: s.nome, valor: abertos.filter((c) => c.status === k).length, cor: s.cor === '#ffffff' ? '#d0d5dd' : s.cor }))
    .filter((i) => i.valor);
  const faixas = [['Até 7 dias', 0, 7], ['8 a 30 dias', 8, 30], ['31 a 90 dias', 31, 90], ['Mais de 90 dias', 91, 1e9]]
    .map(([rotulo, a, b]) => ({ rotulo, valor: abertos.filter((c) => { const i = idade(c); return i != null && i >= a && i <= b; }).length }));
  const semData = abertos.filter((c) => idade(c) == null).length;
  if (semData) faixas.push({ rotulo: 'Sem data de recebimento', valor: semData, cor: '#98a2b3' });

  const posObra = Object.fromEntries(emps.map((e, i) => [e.nome, i]));
  const porObra = contar(concl, (c) => c.empreendimento).sort((a, b) => (posObra[a.rotulo] ?? 99) - (posObra[b.rotulo] ?? 99));
  const porCat = contar(concl, (c) => c.categoria || 'Sem categoria');
  const porClass = contar(concl, (c) => CLASSIFICACAO[c.classificacao] || 'Sem marcação');
  const porEquipe = topo(contar(concl, (c) => (c.responsaveis ? c.responsaveis.split(' / ') : null)), 15);
  const porForn = topo(contar(concl.filter((c) => c.classificacao === 'fornecedor'), (c) => c.fornecedor || 'Sem nome'), 10);
  const maisAntigos = abertos.filter((c) => idade(c) != null).sort((a, b) => idade(b) - idade(a)).slice(0, 5);

  el.innerHTML = `
  <section class="pagina indicadores">
    <div class="ind-topo">
      <h1>Indicadores <small>${esc(estado.obra || 'todas as obras')} · ${nome}</small></h1>
      <div class="filtros">
        <div class="segmentado">${[['12m', '12 meses'], ['ano', 'Este ano'], ['anoant', 'Ano passado'], ['tudo', 'Tudo']].map(([k, n]) => `<button data-p="${k}" class="${estado.periodo === k ? 'ativo' : ''}">${n}</button>`).join('')}</div>
        <select id="i-obra"><option value="">Todas as obras</option>${emps.map((e) => `<option ${estado.obra === e.nome ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
      </div>
    </div>

    <div class="kpis">
      ${tile('Em aberto agora', num(abertos.length), velhos ? `${num(velhos)} há mais de 30 dias` : 'nenhum há mais de 30 dias')}
      ${tile('Concluídos', num(concl.length), nome)}
      ${tile('Média por mês', num(Math.round(concl.length / mesesComDado)), 'meses com atendimento')}
      ${tile('Tempo até concluir', mediana == null ? '–' : `${num(mediana)} dias`, mediana == null ? 'sem datas suficientes' : `mediana de ${num(tempos.length)} atendimentos`)}
      ${tile('Reincidentes', pct(reinc, concl.length), `${num(reinc)} de ${num(concl.length)}`)}
      ${tile('Visitas nos próximos 7 dias', num(prox7), 'na agenda')}
    </div>

    <div class="ind-grade">
      <div class="cartao ind-largo"><h3>Concluídos por ${estado.periodo === 'tudo' ? 'ano' : 'mês'}</h3>${colunas(serie)}</div>
      <div class="cartao"><h3>Em aberto por situação</h3>${barras(porStatus, { total: abertos.length, vazio: 'Nenhum atendimento em aberto.' })}</div>
      <div class="cartao"><h3>Em aberto há quanto tempo</h3>${barras(faixas.filter((f) => f.valor || f.cor === undefined), { total: abertos.length, vazio: 'Nenhum atendimento em aberto.' })}
        ${maisAntigos.length ? `<h4>Mais antigos</h4><ul class="ind-lista">${maisAntigos.map((c) => `<li><a href="javascript:void 0" data-ch="${c.id}"><b>${esc(unid(c.unidade))} ${esc(c.sigla)}</b> · ${num(idade(c))} dias</a><span>${esc(c.descricao)}</span></li>`).join('')}</ul>` : ''}</div>
      <div class="cartao"><h3>Concluídos por empreendimento</h3>${barras(porObra, { total: concl.length })}</div>
      <div class="cartao"><h3>Concluídos por categoria</h3>${barras(porCat, { total: concl.length })}</div>
      <div class="cartao"><h3>Classificação</h3>${barras(porClass, { total: concl.length })}
        ${porForn.length ? `<h4>Fornecedores responsáveis</h4>${barras(porForn)}${nota(porForn)}` : ''}</div>
      <div class="cartao"><h3>Atendimentos por equipe</h3>${barras(porEquipe)}${nota(porEquipe)}<p class="dica">Um atendimento feito por duas equipes conta para as duas.</p></div>
    </div>
  </section>`;

  ligarDicas(el, serie);
  el.querySelectorAll('[data-ch]').forEach((a) => a.addEventListener('click', () => abrirChamado(Number(a.dataset.ch), () => { dadosCache = null; telaIndicadores(el); })));
  el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { estado.periodo = b.dataset.p; telaIndicadores(el); }));
  el.querySelector('#i-obra').addEventListener('change', (ev) => { estado.obra = ev.target.value; telaIndicadores(el); });
}

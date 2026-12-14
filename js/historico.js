import { buscarTudo, emCache, mesAno, esc, semAcento, CLASSIFICACAO, ehCelular } from './util.js';
import { carregarEmpreendimentos } from './listas.js';
import { db } from './config.js';

const COLUNAS = 'id,codigo,status,classificacao,empreendimento,sigla,local_id,unidade,data_ref,mes_referencia,data_conclusao,descricao,solucao,categoria,fornecedor,terceiro,responsaveis,relatorio_id,importado_de';

export const carregarChamados = () => emCache('chamados', () =>
  buscarTudo('v_chamados', COLUNAS, (q) => q.order('data_ref', { ascending: false }).order('codigo', { ascending: false })));

export async function telaHistorico(el) {
  el.innerHTML = `
  <section class="pagina pagina-cheia" id="historico">
    <div class="titulo-linha">
      <h1>Histórico de atendimentos</h1>
      <span id="h-contador" class="contador"></span>
      <span id="h-mes-total" class="h-mes-total"></span>
    </div>
    <div class="filtros">
      <input id="h-busca" type="search" placeholder="Buscar descrição, solução, unidade…">
      <select id="h-obra"><option value="">Todos os empreendimentos</option></select>
      <select id="h-cat"><option value="">Todas as categorias</option></select>
      <select id="h-mes"><option value="">Todos os meses</option></select>
      <button id="h-excel" class="btn">Exportar Excel</button>
      <span class="h-legenda"><i class="h-leg-verde"></i>Vai para o próximo Resumo <i class="h-leg-vermelho"></i>Falta informação</span>
    </div>
    <div id="h-tabela" class="tabela"></div>
  </section>`;

  // só o que já foi concluído; os em andamento ficam na tela Em aberto
  const dados = (await carregarChamados()).filter((d) => d.status === 'concluido');
  const opcoes = (sel, valores) => {
    const s = el.querySelector(sel);
    [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt')).forEach((v) => s.add(new Option(v, v)));
  };
  (await carregarEmpreendimentos()).forEach((e) => el.querySelector('#h-obra').add(new Option(e.nome, e.nome)));
  opcoes('#h-cat', dados.map((d) => d.categoria));
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  [...new Set(dados.map((d) => (d.data_ref || '').slice(0, 7)).filter(Boolean))].sort().reverse()
    .forEach((m) => el.querySelector('#h-mes').add(new Option(`${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`, m)));
  // verde: concluído e ainda não foi em nenhum Resumo; vermelho: concluído no sistema com dado faltando
  const doSistema = (d) => !d.importado_de || d.importado_de === 'Pós Obra - Em aberto.xlsx';
  const falta = (d) => d.status === 'concluido' && doSistema(d) && (!d.solucao || !d.classificacao || d.classificacao === 'sem_marcacao' || !d.responsaveis);
  const noResumo = (d) => d.status === 'concluido' && !d.relatorio_id && doSistema(d);

  const celular = ehCelular();
  let larg = {};
  try { const { data: pref } = await db.from('preferencias').select('valor').eq('chave', 'historico.colunas').maybeSingle(); larg = pref?.valor || {}; } catch { /* sem preferência */ }
  const w = (campo, padrao) => (larg[campo] ? { width: larg[campo] } : padrao);
  const tabela = new Tabulator(el.querySelector('#h-tabela'), {
    data: dados,
    layout: 'fitColumns',
    resizableColumnFit: true,
    height: celular ? 'calc(100vh - 230px)' : 'calc(100vh - 150px)',
    responsiveLayout: celular ? 'collapse' : false,
    placeholder: 'Nenhum atendimento encontrado',
    index: 'id',
    rowFormatter: (row) => {
      const d = row.getData(); const e = row.getElement();
      e.classList.toggle('h-falta', falta(d));
      e.classList.toggle('h-resumo', !falta(d) && noResumo(d));
    },
    columns: [
      { title: 'Mês', field: 'data_ref', hozAlign: 'center', headerHozAlign: 'center', ...w('data_ref', { width: 78 }), formatter: (c) => mesAno(c.getValue()), sorter: 'string' },
      { title: 'Obra', field: 'sigla', hozAlign: 'center', headerHozAlign: 'center', ...w('sigla', { width: 70 }), headerTooltip: 'Empreendimento', tooltip: (e, c) => c.getRow().getData().empreendimento },
      { title: 'Unid.', field: 'unidade', hozAlign: 'center', headerHozAlign: 'center', ...w('unidade', { width: 110 }), tooltip: true },
      { title: 'Descrição do problema', field: 'descricao', ...w('descricao', { minWidth: 220 }), tooltip: true },
      { title: 'Solução', field: 'solucao', ...w('solucao', { minWidth: 200 }), tooltip: true, responsive: 2 },
      { title: 'Classificação', field: 'classificacao', hozAlign: 'center', headerHozAlign: 'center', ...w('classificacao', { width: 140 }), responsive: 3,
        formatter: (c) => { const r = c.getRow().getData(); const v = CLASSIFICACAO[c.getValue()] || ''; return esc(c.getValue() === 'fornecedor' && r.fornecedor ? r.fornecedor : c.getValue() === 'clarus' ? 'Clarus' : v); } },
      { title: 'Responsável', field: 'responsaveis', hozAlign: 'center', headerHozAlign: 'center', ...w('responsaveis', { width: 140 }), responsive: 2, tooltip: true },
      { title: 'Código', field: 'codigo', ...w('codigo', { width: 130 }), responsive: 4, visible: !celular },
      { title: 'Categoria', field: 'categoria', ...w('categoria', { width: 140 }), responsive: 3, tooltip: true },
    ],
  });
  // larguras ajustadas à mão ficam salvas
  let salvarLarg;
  tabela.on('columnResized', () => {
    clearTimeout(salvarLarg);
    salvarLarg = setTimeout(async () => {
      const valor = Object.fromEntries(tabela.getColumns().map((c) => [c.getField(), Math.round(c.getWidth())]));
      await db.from('preferencias').upsert({ chave: 'historico.colunas', valor, atualizado_em: new Date().toISOString() });
    }, 400);
  });
  tabela.on('rowClick', (e, row) => { location.hash = `#/unidade/${row.getData().local_id}`; });

  const filtrar = () => {
    const busca = semAcento(el.querySelector('#h-busca').value).trim();
    const obra = el.querySelector('#h-obra').value;
    const cat = el.querySelector('#h-cat').value;
    const mes = el.querySelector('#h-mes').value;
    tabela.setFilter((d) => {
      if (obra && d.empreendimento !== obra) return false;
      if (cat && d.categoria !== cat) return false;
      if (mes && (d.data_ref || '').slice(0, 7) !== mes) return false;
      if (busca) {
        const texto = semAcento(`${d.descricao} ${d.solucao} ${d.unidade} ${d.sigla} ${d.empreendimento} ${d.codigo} ${d.responsaveis} ${d.fornecedor}`);
        if (!busca.split(/\s+/).every((p) => texto.includes(p))) return false;
      }
      return true;
    });
  };
  const totalMes = () => {
    const hoje = new Date();
    const m = el.querySelector('#h-mes').value || `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
    const n = dados.filter((d) => (d.data_ref || '').slice(0, 7) === m).length;
    const nome = MESES[Number(m.slice(5, 7)) - 1];
    el.querySelector('#h-mes-total').innerHTML = `<b>${n}</b> atendimento${n === 1 ? '' : 's'} em ${nome.charAt(0).toUpperCase() + nome.slice(1)}/${m.slice(2, 4)}`;
  };
  totalMes();
  el.querySelector('#h-mes').addEventListener('change', totalMes);
  const contar = () => { el.querySelector('#h-contador').textContent = `${tabela.getDataCount('active').toLocaleString('pt-BR')} de ${dados.length.toLocaleString('pt-BR')}`; };
  tabela.on('dataFiltered', () => setTimeout(contar));
  tabela.on('tableBuilt', contar);

  let espera;
  el.querySelector('#h-busca').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(filtrar, 200); });
  el.querySelectorAll('.filtros select').forEach((s) => s.addEventListener('change', filtrar));
  el.querySelector('#h-excel').addEventListener('click', () => {
    tabela.download('xlsx', `Historico pos-obra ${new Date().toISOString().slice(0, 10)}.xlsx`, { sheetName: 'Histórico' });
  });
}

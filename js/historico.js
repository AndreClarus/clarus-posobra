import { buscarTudo, emCache, mesAno, esc, semAcento, CLASSIFICACAO, ehCelular } from './util.js';
import { carregarEmpreendimentos } from './listas.js';

const COLUNAS = 'id,codigo,status,classificacao,empreendimento,sigla,local_id,unidade,data_ref,mes_referencia,data_conclusao,descricao,solucao,categoria,fornecedor,terceiro,responsaveis';

export const carregarChamados = () => emCache('chamados', () =>
  buscarTudo('v_chamados', COLUNAS, (q) => q.order('data_ref', { ascending: false }).order('codigo', { ascending: false })));

export async function telaHistorico(el) {
  el.innerHTML = `
  <section class="pagina">
    <div class="titulo-linha">
      <h1>Histórico de atendimentos</h1>
      <span id="h-contador" class="contador"></span>
    </div>
    <div class="filtros">
      <input id="h-busca" type="search" placeholder="Buscar descrição, solução, unidade…">
      <select id="h-obra"><option value="">Todos os empreendimentos</option></select>
      <select id="h-cat"><option value="">Todas as categorias</option></select>
      <select id="h-clas"><option value="">Todas as classificações</option></select>
      <select id="h-resp"><option value="">Todos os responsáveis</option></select>
      <label class="periodo">De <input id="h-de" type="month"></label>
      <label class="periodo">Até <input id="h-ate" type="month"></label>
      <button id="h-limpar" class="btn btn-leve">Limpar</button>
      <button id="h-excel" class="btn">Exportar Excel</button>
    </div>
    <div id="h-tabela" class="tabela"></div>
  </section>`;

  const dados = await carregarChamados();
  const opcoes = (sel, valores) => {
    const s = el.querySelector(sel);
    [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt')).forEach((v) => s.add(new Option(v, v)));
  };
  (await carregarEmpreendimentos()).forEach((e) => el.querySelector('#h-obra').add(new Option(e.nome, e.nome)));
  opcoes('#h-cat', dados.map((d) => d.categoria));
  Object.entries(CLASSIFICACAO).forEach(([k, v]) => el.querySelector('#h-clas').add(new Option(v, k)));
  opcoes('#h-resp', dados.flatMap((d) => [...(d.responsaveis || '').split(' / '), d.fornecedor, d.terceiro]));

  const celular = ehCelular();
  const tabela = new Tabulator(el.querySelector('#h-tabela'), {
    data: dados,
    layout: 'fitColumns',
    height: 'calc(100vh - 230px)',
    responsiveLayout: celular ? 'collapse' : false,
    placeholder: 'Nenhum atendimento encontrado',
    index: 'id',
    columns: [
      { title: 'Mês', field: 'data_ref', width: 78, formatter: (c) => mesAno(c.getValue()), sorter: 'string' },
      { title: 'Obra', field: 'sigla', width: 70, headerTooltip: 'Empreendimento', tooltip: (e, c) => c.getRow().getData().empreendimento },
      { title: 'Unid.', field: 'unidade', width: 90 },
      { title: 'Descrição do problema', field: 'descricao', minWidth: 220, formatter: 'textarea' },
      { title: 'Solução', field: 'solucao', minWidth: 200, formatter: 'textarea', responsive: 2 },
      { title: 'Categoria', field: 'categoria', width: 140, responsive: 3 },
      { title: 'Classificação', field: 'classificacao', width: 140, responsive: 3,
        formatter: (c) => { const r = c.getRow().getData(); const v = CLASSIFICACAO[c.getValue()] || ''; return esc(r.fornecedor && c.getValue() === 'fornecedor' ? `${v}: ${r.fornecedor}` : v); } },
      { title: 'Responsável', field: 'responsaveis', width: 140, responsive: 2 },
      { title: 'Código', field: 'codigo', width: 130, responsive: 4, visible: !celular },
    ],
  });
  tabela.on('rowClick', (e, row) => { location.hash = `#/unidade/${row.getData().local_id}`; });

  const filtrar = () => {
    const busca = semAcento(el.querySelector('#h-busca').value).trim();
    const obra = el.querySelector('#h-obra').value;
    const cat = el.querySelector('#h-cat').value;
    const clas = el.querySelector('#h-clas').value;
    const resp = el.querySelector('#h-resp').value;
    const de = el.querySelector('#h-de').value;
    const ate = el.querySelector('#h-ate').value;
    tabela.setFilter((d) => {
      if (obra && d.empreendimento !== obra) return false;
      if (cat && d.categoria !== cat) return false;
      if (clas && d.classificacao !== clas) return false;
      if (resp && !(d.responsaveis || '').split(' / ').includes(resp) && d.fornecedor !== resp && d.terceiro !== resp) return false;
      const m = (d.data_ref || '').slice(0, 7);
      if (de && m < de) return false;
      if (ate && m > ate) return false;
      if (busca) {
        const texto = semAcento(`${d.descricao} ${d.solucao} ${d.unidade} ${d.sigla} ${d.empreendimento} ${d.codigo} ${d.responsaveis} ${d.fornecedor}`);
        if (!busca.split(/\s+/).every((p) => texto.includes(p))) return false;
      }
      return true;
    });
  };
  const contar = () => { el.querySelector('#h-contador').textContent = `${tabela.getDataCount('active').toLocaleString('pt-BR')} de ${dados.length.toLocaleString('pt-BR')}`; };
  tabela.on('dataFiltered', () => setTimeout(contar));
  tabela.on('tableBuilt', contar);

  let espera;
  el.querySelector('#h-busca').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(filtrar, 200); });
  el.querySelectorAll('.filtros select, .filtros input[type=month]').forEach((s) => s.addEventListener('change', filtrar));
  el.querySelector('#h-limpar').addEventListener('click', () => {
    el.querySelectorAll('.filtros select, .filtros input').forEach((i) => { i.value = ''; });
    filtrar();
  });
  el.querySelector('#h-excel').addEventListener('click', () => {
    tabela.download('xlsx', `Historico pos-obra ${new Date().toISOString().slice(0, 10)}.xlsx`, { sheetName: 'Histórico' });
  });
}

import { db } from './config.js';
import { buscarTudo, limparCache, aviso, ehCelular, ordemObra } from './util.js';

const ABAS = {
  empreendimentos: {
    nome: 'Empreendimentos',
    ordem: 'ordem_entrega',
    colunas: [
      { title: 'Nome', field: 'nome', editor: 'input', minWidth: 160 },
      { title: 'Sigla', field: 'sigla', editor: 'input', width: 80 },
      { title: 'Endereço', field: 'endereco', editor: 'input', minWidth: 200, responsive: 2 },
      { title: 'Unidades', field: 'qtd_unidades', editor: 'number', width: 95, hozAlign: 'right' },
      { title: 'Entrega', field: 'data_entrega', editor: 'date', width: 115, formatter: dataFmt },
      { title: 'Fim da garantia', field: 'fim_garantia', editor: 'date', width: 130, formatter: dataFmt },
      { title: 'Ativo', field: 'ativo', editor: true, formatter: 'tickCross', width: 70, hozAlign: 'center' },
    ],
    novo: () => ({ nome: 'Novo empreendimento', sigla: 'NOVO' + Math.floor(Math.random() * 900 + 100) }),
  },
  equipes: {
    nome: 'Equipes e terceiros',
    ordem: 'nome',
    colunas: [
      { title: 'Nome', field: 'nome', editor: 'input', minWidth: 160 },
      { title: 'Tipo', field: 'tipo', width: 130, editor: 'list',
        editorParams: { values: { propria: 'Equipe própria', terceiro: 'Terceiro / fornecedor' } },
        formatter: (c) => (c.getValue() === 'propria' ? 'Equipe própria' : 'Terceiro / fornecedor') },
      { title: 'Outros nomes usados', field: 'apelidos', minWidth: 160, responsive: 2,
        editor: 'input', formatter: (c) => (c.getValue() || []).join(', '),
        mutatorEdit: (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : v),
        editorParams: { elementAttributes: {} } },
      { title: 'Especialidade', field: 'especialidade', editor: 'input', width: 150, responsive: 2 },
      { title: 'Telefone', field: 'telefone', editor: 'input', width: 130, responsive: 2 },
      { title: 'Ativo', field: 'ativo', editor: true, formatter: 'tickCross', width: 70, hozAlign: 'center' },
    ],
    novo: () => ({ nome: 'Nova equipe', tipo: 'terceiro' }),
  },
};

function dataFmt(c) {
  const v = c.getValue();
  return v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '';
}

export async function telaCadastros(el, [aba = 'empreendimentos']) {
  const conf = ABAS[aba] || ABAS.empreendimentos;
  el.innerHTML = `
  <section class="pagina">
    <h1>Cadastros</h1>
    <div class="abas">
      ${Object.entries(ABAS).map(([k, a]) => `<a href="#/cadastros/${k}" class="${a === conf ? 'ativo' : ''}">${a.nome}</a>`).join('')}
    </div>
    <div class="filtros">
      <input id="c-busca" type="search" placeholder="Buscar…">
      <button id="c-novo" class="btn btn-primario">+ Adicionar</button>
      <span class="dica">Clique numa célula para editar. As alterações são salvas na hora.</span>
    </div>
    <div id="c-tabela" class="tabela"></div>
  </section>`;

  const tabelaNome = aba in ABAS ? aba : 'empreendimentos';
  const dados = await buscarTudo(tabelaNome, '*', (q) => q.order(conf.ordem));
  if (tabelaNome === 'empreendimentos') dados.sort(ordemObra);
  const tabela = new Tabulator(el.querySelector('#c-tabela'), {
    data: dados,
    index: 'id',
    layout: 'fitColumns',
    height: 'calc(100vh - 260px)',
    responsiveLayout: ehCelular() ? 'collapse' : false,
    columns: conf.colunas,
  });

  tabela.on('cellEdited', async (cell) => {
    const row = cell.getRow().getData();
    const campo = cell.getField();
    let valor = cell.getValue();
    if (valor === '') valor = null;
    const { error } = await db.from(tabelaNome).update({ [campo]: valor }).eq('id', row.id);
    if (error) { aviso(`Não salvou: ${error.message}`, 'erro'); cell.restoreOldValue(); return; }
    limparCache();
    aviso('Salvo');
  });

  el.querySelector('#c-novo').addEventListener('click', async () => {
    const { data, error } = await db.from(tabelaNome).insert(conf.novo()).select().single();
    if (error) { aviso(`Não foi possível adicionar: ${error.message}`, 'erro'); return; }
    await tabela.addRow(data, true);
    tabela.scrollToRow(data.id, 'top');
    limparCache();
    aviso('Linha adicionada. Edite o nome.');
  });

  el.querySelector('#c-busca').addEventListener('input', (ev) => {
    const t = ev.target.value.toLowerCase();
    tabela.setFilter((d) => !t || JSON.stringify(d).toLowerCase().includes(t));
  });
}

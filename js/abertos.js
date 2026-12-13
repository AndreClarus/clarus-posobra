// Grade de atendimentos em aberto (substitui a planilha "Pós Obra – Em aberto")
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { abrirChamado, concluir } from './chamado.js';
import { abrirVisita } from './visita.js';
import { buscarTudo, STATUS, seloStatus, esc, dataBR, semAcento, aviso, limparCache, ehCelular, ordemUnidade } from './util.js';

const ORDEM = ['terceirizado', 'aguardando_cliente', 'proximo_agendar', 'agendado', 'sem_previsao'];

export async function telaAbertos(el) {
  el.innerHTML = `
  <section class="pagina pagina-cheia">
    <div class="ab-topo">
      <h1>Em aberto <span id="a-contador" class="contador"></span></h1>
      <div id="a-resumo" class="ab-resumo"></div>
      <div id="a-legenda" class="legenda legenda-2linhas"></div>
      <span class="ab-acoes">
        <button id="a-excel" class="btn btn-compacto" title="Exportar para Excel">Excel</button>
        <button id="a-larguras" class="btn btn-leve btn-compacto" title="Voltar as larguras das colunas ao padrão">↺</button>
        <a href="#/novo" class="btn btn-primario btn-compacto">+ Novo</a>
      </span>
    </div>
    <div id="a-tabela" class="tabela" title=""></div>
    <div id="a-cartoes" class="ab-cartoes"></div>
  </section>`;

  const [{ emps, equipes, categorias }, dados, visitas] = await Promise.all([
    carregarListas(),
    buscarTudo('v_chamados', 'id,codigo,status,empreendimento,sigla,local_id,unidade,cliente,telefone,data_recebimento,descricao,categoria,terceiro,observacao,responsaveis', (q) => q.neq('status', 'concluido')),
    buscarTudo('visitas', 'chamado_id,data,hora,status', (q) => q.neq('status', 'cancelada').order('data')),
  ]);
  const proxVisita = {};
  const hoje = new Date().toISOString().slice(0, 10);
  visitas.forEach((v) => { if (v.data >= hoje && !proxVisita[v.chamado_id]) proxVisita[v.chamado_id] = v.data; });
  dados.forEach((d) => { d.visita = proxVisita[d.id] || null; });
  // última visita de cada atendimento e se há visita futura confirmada
  const ultimaVisita = {}, confirmada = new Set();
  visitas.forEach((v) => {
    if (!v.chamado_id) return;
    ultimaVisita[v.chamado_id] = v.status;
    if (v.data >= hoje && v.status === 'confirmada') confirmada.add(v.chamado_id);
  });
  // classificações do topo
  const lado = (d) => (d.status === 'terceirizado' ? 'terc' : 'clarus');
  const situacao = (d) => {
    if (ultimaVisita[d.id] === 'falta_acabamento') return 'quase';
    if (d.status === 'agendado' || confirmada.has(d.id)) return 'agendado';
    return d.status === 'terceirizado' ? 'falta_terc' : 'falta_clarus';
  };
  const GRUPOS = [
    [['lado', 'clarus', 'Clarus'], ['lado', 'terc', 'Terceirizados'], ['lado', '', 'Total']],
    [['sit', 'quase', 'Quase pronto'], ['sit', 'agendado', 'Agendado'], ['sit', 'falta_clarus', 'Falta agendar Clarus'], ['sit', 'falta_terc', 'Falta agendar terceirizado']],
  ];
  let filtroGrupo = null; // ['lado'|'sit', valor]

  const terceiros = equipes.filter((e) => e.tipo === 'terceiro' && e.ativo);
  const idCategoria = Object.fromEntries(categorias.map((c) => [c.nome, c.id]));
  const idEquipe = Object.fromEntries(equipes.map((e) => [e.nome, e.id]));

  const posObra = Object.fromEntries(emps.map((e, i) => [e.nome, i]));
  dados.sort((a, b) => (posObra[a.empreendimento] ?? 99) - (posObra[b.empreendimento] ?? 99) || ordemUnidade(a.unidade, b.unidade) || (a.data_recebimento || '').localeCompare(b.data_recebimento || ''));

  const celular = ehCelular();
  // largura das colunas na proporção definida pelo usuário (12/12), ajustada à largura da tela
  const PADRAO = [60, 120, 95, 105, 450, 95, 85, 110, 170, 125];
  let PROPORCAO = PADRAO;
  try {
    const { data: pref } = await db.from('preferencias').select('valor').eq('chave', 'abertos.colunas.v2').maybeSingle();
    const v = pref?.valor;
    if (Array.isArray(v) && v.length === PADRAO.length) PROPORCAO = v;
  } catch { /* sem preferência salva */ }
  const totalP = () => PROPORCAO.reduce((a, b) => a + b, 0);
  const largura = (p) => Math.max(44, Math.floor(((el.querySelector('#a-tabela').clientWidth || 1200) - 24) * p / totalP()));
  // a tabela ocupa todo o espaço que sobra na tela
  function alturaTabela() {
    const topo = el.querySelector('#a-tabela').getBoundingClientRect().top + window.scrollY;
    return Math.max(320, window.innerHeight - topo - (celular ? 84 : 14));
  }
  let filtroStatus = '';
  const escondidos = new Set();
  const tabela = new Tabulator(el.querySelector('#a-tabela'), {
    data: dados,
    index: 'id',
    layout: 'fitColumns',
    resizableColumnFit: true,
    height: alturaTabela(),
    responsiveLayout: celular ? 'collapse' : false,
    placeholder: 'Nenhum atendimento em aberto',
    // linha em branco entre uma obra e outra, como na planilha
    groupBy: 'empreendimento',
    groupHeader: () => '',
    groupToggleElement: false,
    groupStartOpen: true,
    rowFormatter: (row) => {
      const st = STATUS[row.getData().status] || STATUS.sem_previsao;
      row.getElement().style.background = st.fundo;
      row.getElement().style.setProperty('--cor', st.cor);
      row.getElement().style.color = st.texto;
    },
    columns: [
      { title: 'Obra', field: 'sigla', width: largura(PROPORCAO[0]), hozAlign: 'center', headerHozAlign: 'center' },
      { title: 'Unid.', field: 'unidade', width: largura(PROPORCAO[1]), hozAlign: 'center', headerHozAlign: 'center' },
      { title: 'Cliente', field: 'cliente', width: largura(PROPORCAO[2]), hozAlign: 'center', headerHozAlign: 'center', editor: 'input', responsive: 2 },
      { title: 'Data', field: 'data_recebimento', width: largura(PROPORCAO[3]), editor: 'date', formatter: (c) => dataBR(c.getValue()), responsive: 3 },
      { title: 'Ocorrência', field: 'descricao', width: largura(PROPORCAO[4]), editor: 'textarea', formatter: 'textarea' },
      { title: 'Visita', field: 'visita', width: largura(PROPORCAO[5]), formatter: (c) => (c.getValue() ? dataBR(c.getValue()) : '<span class="link-celula">agendar</span>'), responsive: 3,
        cellClick: (e, c) => { if (!c.getValue()) abrirVisita({ chamado: c.getRow().getData() }, recarregar); else location.hash = '#/agenda'; } },
      { title: '', field: 'id', width: largura(PROPORCAO[6]), headerSort: false, hozAlign: 'center', formatter: () => '<button class="btn btn-mini">Concluir</button>',
        cellClick: (e, c) => { if (e.target.closest('button')) concluir(c.getRow().getData(), recarregar); } },
      { title: 'Terceiro', field: 'terceiro', width: largura(PROPORCAO[7]), editor: 'list', editorParams: { values: ['', ...terceiros.map((t) => t.nome)], autocomplete: true }, responsive: 2 },
      { title: 'Status', field: 'status', width: largura(PROPORCAO[8]), editor: 'list',
        editorParams: { values: Object.fromEntries(Object.entries(STATUS).filter(([k]) => k !== 'concluido').map(([k, v]) => [k, v.nome])) },
        formatter: (c) => seloStatus(c.getValue()) },
      { title: 'Código', field: 'codigo', width: largura(PROPORCAO[9]), cssClass: 'link-celula', cellClick: (e, c) => abrirChamado(c.getRow().getData().id, recarregar) },
    ],
  });

  // usuário arrastou a borda de uma coluna: guarda a nova proporção (vale em qualquer computador)
  let esperaPref;
  tabela.on('columnResized', () => {
    clearTimeout(esperaPref);
    esperaPref = setTimeout(async () => {
      PROPORCAO = tabela.getColumns().slice(0, PADRAO.length).map((c) => Math.round(c.getWidth()));
      const { error } = await db.from('preferencias').upsert({ chave: 'abertos.colunas.v2', valor: PROPORCAO, atualizado_em: new Date().toISOString() });
      if (error) aviso(`Não salvou as larguras: ${error.message}`, 'erro'); else aviso('Larguras salvas');
    }, 400);
  });
  el.querySelector('#a-larguras').addEventListener('click', async () => {
    PROPORCAO = PADRAO;
    await db.from('preferencias').delete().eq('chave', 'abertos.colunas.v2');
    ajustar(); aviso('Larguras voltaram ao padrão');
  });

  const ajustar = () => {
    tabela.setHeight(alturaTabela());
    tabela.getColumns().forEach((c, i) => { if (PROPORCAO[i]) c.setWidth(largura(PROPORCAO[i])); });
  };
  window.addEventListener('resize', ajustar);
  // recalcula quando a área da tabela muda de largura (ex.: menu lateral recolhido)
  let largAnterior = 0, esperaLarg;
  const obs = new ResizeObserver(() => {
    const w = el.querySelector('#a-tabela')?.clientWidth || 0;
    if (Math.abs(w - largAnterior) < 4) return;
    largAnterior = w; clearTimeout(esperaLarg); esperaLarg = setTimeout(ajustar, 80);
  });
  obs.observe(el.querySelector('#a-tabela'));
  window.addEventListener('hashchange', () => obs.disconnect(), { once: true });
  window.addEventListener('hashchange', () => window.removeEventListener('resize', ajustar), { once: true });

  async function recarregar() { limparCache('chamados'); await telaAbertos(el); }

  tabela.on('cellEdited', async (cell) => {
    const d = cell.getRow().getData();
    const campo = cell.getField();
    let valor = cell.getValue() === '' ? null : cell.getValue();
    let alteracao;
    if (campo === 'categoria') alteracao = { categoria_id: valor ? idCategoria[valor] : null };
    else if (campo === 'terceiro') alteracao = { terceiro_id: valor ? idEquipe[valor] : null, ...(valor && d.status !== 'terceirizado' ? { status: 'terceirizado' } : {}) };
    else alteracao = { [campo]: valor };
    const { error } = await db.from('chamados').update(alteracao).eq('id', d.id);
    if (error) { aviso(`Não salvou: ${error.message}`, 'erro'); cell.restoreOldValue(); return; }
    if (alteracao.status) cell.getRow().update({ status: alteracao.status });
    cell.getRow().reformat();
    limparCache('chamados');
    desenharLegenda();
    aviso('Salvo');
  });

  function desenharResumo() {
    const todos = tabela.getData();
    const n = (tipo, val) => todos.filter((d) => !val || (tipo === 'lado' ? lado(d) : situacao(d)) === val).length;
    el.querySelector('#a-resumo').innerHTML = GRUPOS.map((g) => `<div class="resumo-grupo">${g.map(([tipo, val, nome]) => `
      <button class="resumo-item ${filtroGrupo && filtroGrupo[0] === tipo && filtroGrupo[1] === val ? 'ativo' : ''} ${!val ? 'total' : ''}" data-tipo="${tipo}" data-val="${val}" title="${val ? 'Clique para mostrar só estes' : 'Mostrar todos'}">
        <span>${nome}</span><b>${n(tipo, val)}</b></button>`).join('')}</div>`).join('');
    el.querySelectorAll('.resumo-item').forEach((b) => b.addEventListener('click', () => {
      const { tipo, val } = b.dataset;
      filtroGrupo = !val || (filtroGrupo && filtroGrupo[0] === tipo && filtroGrupo[1] === val) ? null : [tipo, val];
      desenharResumo(); filtrar();
    }));
  }

  function desenharLegenda() {
    desenharResumo();
    const qtd = {};
    tabela.getData().forEach((d) => { qtd[d.status] = (qtd[d.status] || 0) + 1; });
    el.querySelector('#a-legenda').innerHTML = ORDEM.map((k) => `
      <button class="legenda-item ${filtroStatus === k ? 'ativo' : ''} ${escondidos.has(k) ? 'escondido' : ''}" data-status="${k}" title="Toque: mostrar só esta cor · Segurar: esconder esta cor">
        <i style="background:${STATUS[k].cor}"></i>${STATUS[k].nome}<b>${qtd[k] || 0}</b>
      </button>`).join('');
    el.querySelectorAll('.legenda-item').forEach((b) => {
      const k = b.dataset.status;
      let timer = null, segurou = false;
      const esconder = () => {
        segurou = true;
        if (escondidos.has(k)) escondidos.delete(k); else escondidos.add(k);
        if (filtroStatus === k) filtroStatus = '';
        if (navigator.vibrate) navigator.vibrate(30);
        desenharLegenda(); filtrar();
      };
      b.addEventListener('pointerdown', () => { segurou = false; timer = setTimeout(esconder, 550); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((e) => b.addEventListener(e, () => clearTimeout(timer)));
      b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (!segurou) esconder(); });
      b.addEventListener('click', () => {
        if (segurou) { segurou = false; return; }
        escondidos.delete(k);
        filtroStatus = filtroStatus === k ? '' : k;
        desenharLegenda(); filtrar();
      });
    });
  }

  const filtrar = () => {
    const busca = '', obra = '', cat = '', terc = '', de = '', ate = '';
    tabela.setFilter((d) => {
      if (filtroStatus && d.status !== filtroStatus) return false;
      if (filtroGrupo && (filtroGrupo[0] === 'lado' ? lado(d) : situacao(d)) !== filtroGrupo[1]) return false;
      if (escondidos.has(d.status)) return false;
      if (obra && d.empreendimento !== obra) return false;
      if (cat && d.categoria !== cat) return false;
      if (terc && d.terceiro !== terc) return false;
      if (de && (d.data_recebimento || '') < de) return false;
      if (ate && (d.data_recebimento || '9') > ate) return false;
      if (busca) {
        const t = semAcento(`${d.unidade} ${d.sigla} ${d.empreendimento} ${d.cliente} ${d.descricao} ${d.observacao} ${d.codigo} ${d.terceiro}`);
        if (!busca.split(/\s+/).every((p) => t.includes(p))) return false;
      }
      return true;
    });
  };
  // ---------- celular: cartões em vez da tabela (o computador continua com a tabela) ----------
  function desenharCartoes() {
    if (!celular) return;
    const caixa = el.querySelector('#a-cartoes');
    const linhas = tabela.getData('active');
    let obraAtual = null;
    caixa.innerHTML = linhas.map((d) => {
      const st = STATUS[d.status] || STATUS.sem_previsao;
      const cab = d.empreendimento !== obraAtual ? `<div class="ab-obra">${esc(d.empreendimento)}</div>` : '';
      obraAtual = d.empreendimento;
      const unidade = /^cond/i.test(d.unidade || '') ? 'Condomínio' : d.unidade;
      return `${cab}<div class="ab-cartao" data-id="${d.id}" style="--f:${st.fundo};--c:${st.cor};--t:${st.texto}">
        <div class="ab-c-topo"><b>${esc(unidade)} ${esc(d.sigla)}</b>${d.cliente ? `<span>${esc(d.cliente)}</span>` : ''}<small>${dataBR(d.data_recebimento)}</small></div>
        <div class="ab-c-desc">${esc(d.descricao)}</div>
        ${d.observacao ? `<div class="ab-c-obs">${esc(d.observacao)}</div>` : ''}
        <div class="ab-c-rodape">
          ${seloStatus(d.status)}${d.terceiro ? `<span class="ab-c-terc">${esc(d.terceiro)}</span>` : ''}
          <span class="ab-c-acoes">
            <button class="btn btn-compacto" data-visita>${d.visita ? `Visita ${dataBR(d.visita).slice(0, 5)}` : 'Agendar'}</button>
            <button class="btn btn-compacto" data-concluir>Concluir</button>
          </span>
        </div>
      </div>`;
    }).join('') || '<p class="vazio">Nenhum atendimento.</p>';
    caixa.querySelectorAll('.ab-cartao').forEach((c) => {
      const d = linhas.find((x) => x.id === Number(c.dataset.id));
      c.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-concluir]')) concluir(d, recarregar);
        else if (ev.target.closest('[data-visita]')) { if (d.visita) location.hash = '#/agenda'; else abrirVisita({ chamado: d }, recarregar); }
        else abrirChamado(d.id, recarregar);
      });
    });
  }
  const contar = () => { el.querySelector('#a-contador').textContent = `${tabela.getDataCount('active')} de ${tabela.getDataCount()}`; desenharCartoes(); };
  tabela.on('dataFiltered', () => setTimeout(contar));
  tabela.on('dataChanged', () => setTimeout(desenharCartoes));
  tabela.on('tableBuilt', () => { contar(); desenharLegenda(); });

  el.querySelector('#a-excel').addEventListener('click', () => exportarExcel(tabela.getData('active')));
}

// Excel no formato da planilha atual, com a cor da linha em uma coluna de status
function exportarExcel(linhas) {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Código', 'Obra', 'Apto', 'Cliente', 'Telefone', 'Data', 'Ocorrência', 'Categoria', 'Status', 'Terceiro', 'Observação'],
    ...linhas.map((d) => [d.codigo, d.empreendimento, d.unidade, d.cliente, d.telefone, dataBR(d.data_recebimento), d.descricao, d.categoria, STATUS[d.status]?.nome, d.terceiro, d.observacao]),
  ]);
  ws['!cols'] = [12, 16, 8, 14, 14, 11, 60, 18, 22, 14, 30].map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Em aberto');
  XLSX.writeFile(wb, `Pos Obra - Em aberto ${new Date().toISOString().slice(0, 10)}.xlsx`);
}

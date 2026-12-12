// Relatórios: Resumo semanal (Word), relatório por período, agenda do mês (Word), Excel e dashboard
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { buscarTudo, esc, dataBR, aviso, limparCache, ordemUnidade, STATUS, CLASSIFICACAO } from './util.js';

const DOCX = () => import('https://cdn.jsdelivr.net/npm/docx@9.5.1/+esm');
const EXCELJS = () => window.ExcelJS ? Promise.resolve(window.ExcelJS) : new Promise((ok, erro) => {
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
  s.onload = () => ok(window.ExcelJS); s.onerror = () => erro(new Error('Não foi possível carregar o gerador de Excel'));
  document.head.appendChild(s);
});
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const hojeISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nomeUnidade = (u) => (/^cond/i.test(u) ? 'Cond.' : u);

function baixar(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Pendentes de Resumo: registrados no sistema ou vindos da planilha "Em aberto" (o histórico do "Resumo pós obra" já foi relatado)
const NAO_RELATADO = 'importado_de.is.null,importado_de.eq."Pós Obra - Em aberto.xlsx"';
const COLS = 'id,codigo,status,empreendimento,sigla,local_id,unidade,descricao,solucao,responsaveis,data_conclusao,mes_referencia,data_ref,categoria,classificacao,fornecedor,reincidente,importado_de';

// ---------- Word: Resumo (layout da rev.270) ----------
async function wordResumo(chamados, emps, abertosPorLocal, titulo) {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType } = await DOCX();
  const pos = Object.fromEntries(emps.map((e, i) => [e.nome, i]));
  const grupos = {};
  chamados.forEach((c) => { (grupos[c.local_id] = grupos[c.local_id] || []).push(c); });
  const locais = Object.values(grupos).sort((a, b) => (pos[a[0].empreendimento] ?? 99) - (pos[b[0].empreendimento] ?? 99) || ordemUnidade(a[0].unidade, b[0].unidade));
  const vermelho = (t) => new TextRun({ text: t, bold: true, color: 'FF0000' });
  const p = (filhos) => new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: filhos });
  const linhas = locais.map((lista) => {
    const c0 = lista[0];
    const situacao = abertosPorLocal.has(c0.local_id) ? 'Em andamento' : 'Finalizado';
    const filhos = [p([new TextRun({ text: `${nomeUnidade(c0.unidade)} ${c0.sigla} (${situacao})`, bold: true })])];
    lista.forEach((c, i) => {
      const resp = (c.responsaveis || c.fornecedor || '').replace(/ \/ /g, '/');
      filhos.push(p([vermelho(`Problema ${String(i + 1).padStart(2, '0')}${resp ? ` (${resp})` : ''}:`), new TextRun(` ${c.descricao}${c.reincidente ? ' (Problema reincidente)' : ''}`)]));
      filhos.push(p([]));
      filhos.push(p([vermelho('Solução'), new TextRun(`: ${c.solucao || ''}`)]));
      if (i < lista.length - 1) filhos.push(p([]));
    });
    return new TableRow({ children: [new TableCell({ children: filhos, margins: { top: 60, bottom: 60, left: 100, right: 100 } })] });
  });
  const doc = new Document({
    creator: 'Sistema Pós-Obra Clarus', title: titulo,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1417, right: 1701, bottom: 1417, left: 1701 } } },
      children: linhas.length ? [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: linhas })] : [p([new TextRun('Nenhum atendimento no período.')])],
    }],
  });
  return Packer.toBlob(doc);
}

// ---------- Word: Agenda do mês (layout do "Agenda – Pós Obra") ----------
async function wordAgenda(ano, mes, nomeEquipe) {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType } = await DOCX();
  const de = `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
  const ate = `${ano}-${String(mes + 1).padStart(2, '0')}-${new Date(ano, mes + 1, 0).getDate()}`;
  const visitas = await buscarTudo('visitas', '*, visita_equipes(equipe_id)', (q) => q.gte('data', de).lte('data', ate).neq('status', 'cancelada').order('data'));
  const { completarVisitas } = await import('./visita.js');
  await completarVisitas(visitas);
  const ordem = (v) => v.hora || (v.turno === 'Manhã' ? '07:00' : v.turno === 'Tarde' ? '13:00' : '23:59');
  const COR = { concluida: '00B050', pretendida: 'FFC000', confirmada: '000000', falta_acabamento: '000000' };
  const linhas = [];
  for (let d = 1; d <= new Date(ano, mes + 1, 0).getDate(); d++) {
    const dt = new Date(ano, mes, d);
    const iso = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const doDia = visitas.filter((v) => v.data === iso).sort((a, b) => (a.ordem ?? 9999) - (b.ordem ?? 9999) || ordem(a).localeCompare(ordem(b)));
    if ((dt.getDay() === 0 || dt.getDay() === 6) && !doDia.length) continue;
    const filhos = [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${String(d).padStart(2, '0')}/${String(mes + 1).padStart(2, '0')}/${ano} (${DIAS[dt.getDay()]})`, bold: true })] })];
    doDia.forEach((v) => {
      const c = v.chamado; if (!c) return;
      for (let i = 0; i < (v.espaco_antes || 0); i++) filhos.push(new Paragraph({ children: [] }));
      const cor = COR[v.status] || '000000';
      const hora = v.hora ? v.hora.slice(0, 5).replace(':', 'h') : (v.turno && v.turno !== 'Sem horário' ? v.turno : 'Sem horário');
      const eq = (v.visita_equipes || []).map((x) => nomeEquipe[x.equipe_id]).filter(Boolean).join('/');
      const runs = [
        new TextRun({ text: `${hora} – ${c.sigla ? `${nomeUnidade(c.unidade)} ${c.sigla}` : c.unidade}`, bold: true, color: cor }),
        new TextRun({ text: ` – ${c.descricao}${v.senha_fechadura ? ` ${v.senha_fechadura}` : ''}`, color: cor }),
      ];
      if (v.status === 'falta_acabamento') {
        if (eq) runs.push(new TextRun({ text: ` (${eq})`, color: cor }));
        runs.push(new TextRun({ text: ` (${v.observacao || 'falta acabamento'})`, color: '00B050' }));
      } else if (eq) runs.push(new TextRun({ text: ` (${eq})`, color: cor }));
      filhos.push(new Paragraph({ children: runs }));
      for (let i = 0; i < (v.espaco_depois || 0); i++) filhos.push(new Paragraph({ children: [] }));
    });
    linhas.push(new TableRow({ height: { value: 524, rule: 'atLeast' }, children: [new TableCell({ width: { size: 9215, type: WidthType.DXA }, children: filhos })] }));
  }
  const doc = new Document({
    creator: 'Sistema Pós-Obra Clarus',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 567, right: 1701, bottom: 567, left: 1701 } } },
      children: [new Table({ width: { size: 9215, type: WidthType.DXA }, indent: { size: -289, type: WidthType.DXA }, rows: linhas })],
    }],
  });
  return Packer.toBlob(doc);
}

// ---------- Excel ----------
async function excelAbertos(emps) {
  const ExcelJS = await EXCELJS();
  const dados = await buscarTudo('v_chamados', 'codigo,status,empreendimento,unidade,cliente,telefone,data_recebimento,descricao,categoria,terceiro,observacao', (q) => q.neq('status', 'concluido'));
  const pos = Object.fromEntries(emps.map((e, i) => [e.nome, i]));
  dados.sort((a, b) => (pos[a.empreendimento] ?? 99) - (pos[b.empreendimento] ?? 99) || ordemUnidade(a.unidade, b.unidade));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Em aberto', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'OBRA', key: 'obra', width: 18 }, { header: 'APTO', key: 'apto', width: 12 }, { header: 'CLIENTE', key: 'cliente', width: 16 },
    { header: 'TELEFONE', key: 'tel', width: 15 }, { header: 'DATA', key: 'data', width: 12 }, { header: 'OCORRÊNCIA', key: 'oc', width: 70 },
    { header: '', key: 'obs', width: 22 }, { header: 'CATEGORIA', key: 'cat', width: 20 }, { header: 'CÓDIGO', key: 'cod', width: 14 },
  ];
  ws.getRow(1).font = { bold: true };
  dados.forEach((d) => {
    const r = ws.addRow({ obra: d.empreendimento.toUpperCase(), apto: d.unidade, cliente: d.cliente, tel: d.telefone, data: d.data_recebimento ? new Date(`${d.data_recebimento}T12:00:00`) : null, oc: d.descricao, obs: d.terceiro || d.observacao, cat: d.categoria, cod: d.codigo });
    r.getCell('data').numFmt = 'dd/mm/yy';
    r.alignment = { vertical: 'top', wrapText: true };
    const st = STATUS[d.status];
    if (d.status !== 'sem_previsao') r.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + st.excel.slice(1).toUpperCase() } }; c.font = { color: { argb: 'FF' + st.excelTexto.slice(1).toUpperCase() } }; });
  });
  const leg = wb.addWorksheet('Legenda');
  Object.values(STATUS).forEach((s) => { const r = leg.addRow([s.nome]); r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + s.excel.slice(1).toUpperCase() } }; r.getCell(1).font = { color: { argb: 'FF' + s.excelTexto.slice(1).toUpperCase() } }; });
  leg.getColumn(1).width = 30;
  baixar(new Blob([await wb.xlsx.writeBuffer()]), `Pós Obra - Em aberto ${hojeISO()}.xlsx`);
}

async function excelHistorico(ano) {
  const ExcelJS = await EXCELJS();
  const dados = await buscarTudo('v_chamados', 'codigo,empreendimento,unidade,descricao,solucao,classificacao,fornecedor,responsaveis,data_ref,mes_referencia,data_conclusao', (q) => {
    let r = q.eq('status', 'concluido').order('data_ref').order('codigo');
    if (ano) r = r.gte('data_ref', `${ano}-01-01`).lte('data_ref', `${ano}-12-31`);
    return r;
  });
  const wb = new ExcelJS.Workbook();
  const abas = {};
  dados.forEach((d) => {
    const ref = d.mes_referencia || d.data_conclusao || d.data_ref;
    const nome = `${MESES[+ref.slice(5, 7) - 1].slice(0, 3)}.${ref.slice(2, 4)}`;
    if (!abas[nome]) {
      const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 2 }] });
      ws.addRow([]);
      ws.addRow(['', 'Nº', 'Mês', 'Obra', 'Apto', 'Descrição', 'Solução', 'Construtivo Clarus', 'Construtivo Fornecedor', 'Cortesia / Melhoria / Reforma', 'Responsável pelo reparo']).font = { bold: true };
      [3, 6, 12, 16, 10, 60, 60, 12, 18, 16, 22].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      abas[nome] = { ws, n: 0 };
    }
    const a = abas[nome]; a.n += 1;
    const r = a.ws.addRow(['', a.n, nome, d.empreendimento, d.unidade, d.descricao, d.solucao,
      d.classificacao === 'clarus' ? 'Clarus' : '', d.classificacao === 'fornecedor' ? d.fornecedor : '',
      ['cortesia', 'melhoria', 'reforma'].includes(d.classificacao) ? CLASSIFICACAO[d.classificacao] : '', (d.responsaveis || '').replace(/ \/ /g, '/')]);
    r.alignment = { vertical: 'top', wrapText: true };
  });
  baixar(new Blob([await wb.xlsx.writeBuffer()]), `Resumo pós obra${ano ? ' ' + ano : ''} ${hojeISO()}.xlsx`);
}

async function csvCompleto() {
  const dados = await buscarTudo('v_chamados', 'codigo,status,empreendimento,sigla,unidade,data_recebimento,mes_referencia,data_conclusao,descricao,solucao,categoria,classificacao,fornecedor,terceiro,responsaveis,observacao', (q) => q.order('codigo'));
  const cols = Object.keys(dados[0] || {});
  const cel = (v) => (v == null ? '' : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = '﻿' + [cols.join(';'), ...dados.map((d) => cols.map((c) => cel(d[c])).join(';'))].join('\r\n');
  baixar(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `Base pos-obra ${hojeISO()}.csv`);
}

// ---------- tela ----------
export async function telaRelatorios(el) {
  const { emps, equipes } = await carregarListas();
  const nomeEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.nome]));
  const [{ data: relatorios }, pendentes, abertos] = await Promise.all([
    db.from('relatorios').select('*').order('revisao', { ascending: false }),
    buscarTudo('v_chamados', COLS, (q) => q.eq('status', 'concluido').or(NAO_RELATADO).order('data_conclusao')),
    buscarTudo('v_chamados', 'local_id', (q) => q.neq('status', 'concluido')),
  ]);
  const { data: semRel } = await db.from('chamados').select('id').is('relatorio_id', null).eq('status', 'concluido').or(NAO_RELATADO);
  const idsSemRel = new Set((semRel || []).map((x) => x.id));
  const aEnviar = pendentes.filter((c) => idsSemRel.has(c.id));
  const abertosPorLocal = new Set(abertos.map((a) => a.local_id));
  const proxRev = relatorios?.length ? relatorios[0].revisao + 1 : 271;
  const hoje = hojeISO();
  const semanaAtras = (() => { const d = new Date(); d.setDate(d.getDate() - 6); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); })();
  const unidades = new Set(aEnviar.map((c) => c.local_id)).size;
  const agora = new Date();

  el.innerHTML = `
  <section class="pagina pagina-estreita">
    <h1>Relatórios</h1>

    <div class="cartao">
      <h2 class="subtitulo">Resumo semanal (Word)</h2>
      ${aEnviar.length ? `
        <p><b>${aEnviar.length}</b> atendimento(s) concluído(s) em <b>${unidades}</b> unidade(s) ainda não enviados${aEnviar.some((c) => c.data_conclusao < semanaAtras) ? ' (inclui conclusões de antes dos últimos 7 dias que ainda não tinham ido em nenhum Resumo)' : ''}.</p>
        ${aEnviar.some((c) => !c.solucao) ? `<p class="aviso-amarelo">⚠ <b>${aEnviar.filter((c) => !c.solucao).length}</b> sem solução preenchida. Abra a lista, clique em cada um e use <b>Completar conclusão</b>.</p>` : ''}
        <details ${aEnviar.some((c) => !c.solucao) ? 'open' : ''}><summary>Ver a lista</summary><ul class="lista-simples">${aEnviar.map((c) => `<li><button class="link-botao" data-ch="${c.id}"><b>${esc(nomeUnidade(c.unidade))} ${esc(c.sigla)}</b></button> · ${dataBR(c.data_conclusao)} · ${esc(c.descricao)}${c.solucao ? '' : ' <span class="falta">sem solução</span>'}</li>`).join('')}</ul></details>
        <div class="linha-acoes">
          <label>Revisão nº <input id="r-rev" type="number" value="${proxRev}" min="1" style="width:100px"></label>
          <button id="r-gerar" class="btn btn-primario">Gerar Resumo e marcar como enviado</button>
        </div>
        <p class="dica">Depois de gerado, esses atendimentos não entram de novo no próximo Resumo.</p>`
      : '<p class="vazio">Nenhum atendimento concluído pendente de envio.</p>'}
      ${relatorios?.length ? `<h3>Resumos gerados</h3><ul class="lista-simples">${relatorios.slice(0, 12).map((r) => `<li>rev.${r.revisao} · ${dataBR(r.periodo_inicio)} a ${dataBR(r.periodo_fim)} · <button class="link-botao" data-rev="${r.id}">baixar de novo</button> · <button class="link-botao" data-desfazer="${r.id}">desfazer</button></li>`).join('')}</ul>` : ''}
    </div>

    <div class="cartao">
      <h2 class="subtitulo">Relatório por período (Word)</h2>
      <div class="form-grade">
        <label>De<input id="p-de" type="date" value="${semanaAtras}"></label>
        <label>Até<input id="p-ate" type="date" value="${hoje}"></label>
        <label>Empreendimento<select id="p-obra"><option value="">Todos</option>${emps.map((e) => `<option>${esc(e.nome)}</option>`).join('')}</select></label>
        <label>Equipe<select id="p-eq"><option value="">Todas</option>${equipes.filter((e) => e.ativo).map((e) => `<option>${esc(e.nome)}</option>`).join('')}</select></label>
      </div>
      <p class="linha-acoes"><button id="p-gerar" class="btn">Gerar relatório</button><span class="dica">Não marca nada como enviado. Para o histórico antigo, vale o mês de registro.</span></p>
    </div>

    <div class="cartao">
      <h2 class="subtitulo">Agenda do mês (Word)</h2>
      <p class="linha-acoes">
        <select id="a-mes">${Array.from({ length: 6 }, (_, i) => { const d = new Date(agora.getFullYear(), agora.getMonth() - 1 + i, 1); return `<option value="${d.getFullYear()}-${d.getMonth()}" ${i === 1 ? 'selected' : ''}>${MESES[d.getMonth()]} ${d.getFullYear()}</option>`; }).join('')}</select>
        <button id="a-gerar" class="btn">Gerar agenda</button>
      </p>
      <p class="dica">Cores como no arquivo atual: verde concluído, laranja pretendido, preto confirmado, observação em verde quando falta acabamento. Inclui a senha da fechadura.</p>
    </div>

    <div class="cartao">
      <h2 class="subtitulo">Excel e base de dados</h2>
      <p class="linha-acoes"><button id="x-abertos" class="btn">Pós Obra – Em aberto (com cores)</button></p>
      <p class="linha-acoes">
        <select id="x-ano"><option value="">Todos os anos</option>${Array.from({ length: agora.getFullYear() - 2020 }, (_, i) => agora.getFullYear() - i).map((a) => `<option>${a}</option>`).join('')}</select>
        <button id="x-hist" class="btn">Resumo pós obra (uma aba por mês)</button>
      </p>
      <p class="linha-acoes"><button id="x-csv" class="btn">Base completa em CSV</button><span class="dica">Para dashboards e outras ferramentas.</span></p>
    </div>

    <div class="cartao">
      <h2 class="subtitulo">Dashboard pública</h2>
      <p>Os dados da <a href="https://andreclarus.github.io/clarus-dashboard/" target="_blank">dashboard</a> são atualizados sozinhos todo dia às 02:47, sem nome de cliente, telefone ou senha.
      Para atualizar na hora: <a href="https://github.com/AndreClarus/clarus-dashboard/actions/workflows/atualizar.yml" target="_blank">abrir a rotina no GitHub</a> → <b>Run workflow</b>.</p>
    </div>
    <p id="r-status" class="suave"></p>
  </section>`;

  const status = (t) => { el.querySelector('#r-status').textContent = t; };
  const executar = (id, fn) => el.querySelector(id)?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget; b.disabled = true; status('Gerando…');
    try { await fn(); status(''); } catch (e) { console.error(e); status(''); aviso(e.message, 'erro'); } finally { b.disabled = false; }
  });

  el.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', async () => {
    const { abrirChamado } = await import('./chamado.js');
    abrirChamado(Number(b.dataset.ch), () => telaRelatorios(el));
  }));
  executar('#r-gerar', async () => {
    const rev = Number(el.querySelector('#r-rev').value);
    if (relatorios?.some((r) => r.revisao === rev)) throw new Error(`A revisão ${rev} já existe.`);
    const semSol = aEnviar.filter((c) => !c.solucao).length;
    if (semSol && !confirm(`${semSol} atendimento(s) ainda sem solução. Gerar mesmo assim?`)) return;
    const datas = aEnviar.map((c) => c.data_conclusao).sort();
    const { data: rel, error } = await db.from('relatorios').insert({ revisao: rev, periodo_inicio: datas[0], periodo_fim: datas[datas.length - 1] }).select().single();
    if (error) throw error;
    const { error: e2 } = await db.from('chamados').update({ relatorio_id: rel.id }).in('id', aEnviar.map((c) => c.id));
    if (e2) { await db.from('relatorios').delete().eq('id', rel.id); throw e2; }
    baixar(await wordResumo(aEnviar, emps, abertosPorLocal, `Resumo rev.${rev}`), `Resumo rev.${rev}.docx`);
    limparCache('chamados');
    aviso(`Resumo rev.${rev} gerado`);
    telaRelatorios(el);
  });
  el.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', async () => {
    const r = relatorios.find((x) => x.id === Number(b.dataset.rev));
    const { data: ids } = await db.from('chamados').select('id').eq('relatorio_id', r.id);
    const doRel = ids?.length ? (await db.from('v_chamados').select(COLS).in('id', ids.map((x) => x.id))).data : [];
    baixar(await wordResumo(doRel, emps, abertosPorLocal, `Resumo rev.${r.revisao}`), `Resumo rev.${r.revisao}.docx`);
  }));
  el.querySelectorAll('[data-desfazer]').forEach((b) => b.addEventListener('click', async () => {
    const r = relatorios.find((x) => x.id === Number(b.dataset.desfazer));
    if (!confirm(`Desfazer o Resumo rev.${r.revisao}? Os atendimentos dele voltam a ficar pendentes de envio.`)) return;
    await db.from('chamados').update({ relatorio_id: null }).eq('relatorio_id', r.id);
    await db.from('relatorios').delete().eq('id', r.id);
    aviso(`Resumo rev.${r.revisao} desfeito`);
    telaRelatorios(el);
  }));

  executar('#p-gerar', async () => {
    const de = el.querySelector('#p-de').value, ate = el.querySelector('#p-ate').value;
    const obra = el.querySelector('#p-obra').value, eq = el.querySelector('#p-eq').value;
    let lista = await buscarTudo('v_chamados', COLS, (q) => {
      let r = q.eq('status', 'concluido').gte('data_ref', de.slice(0, 7) + '-01').lte('data_ref', ate);
      if (obra) r = r.eq('empreendimento', obra);
      return r;
    });
    lista = lista.filter((c) => (c.data_conclusao ? c.data_conclusao >= de && c.data_conclusao <= ate : true));
    if (eq) lista = lista.filter((c) => (c.responsaveis || '').split(' / ').includes(eq) || c.fornecedor === eq);
    if (!lista.length) throw new Error('Nenhum atendimento concluído com esses filtros.');
    baixar(await wordResumo(lista, emps, abertosPorLocal, 'Relatório'), `Relatório pós-obra ${dataBR(de).replace(/\//g, '-')} a ${dataBR(ate).replace(/\//g, '-')}.docx`);
  });
  executar('#a-gerar', async () => {
    const [ano, mes] = el.querySelector('#a-mes').value.split('-').map(Number);
    baixar(await wordAgenda(ano, mes, nomeEquipe), `${String(mes + 1).padStart(2, '0')}. ${MESES[mes]} - AGENDA pós obra.docx`);
  });
  executar('#x-abertos', () => excelAbertos(emps));
  executar('#x-hist', () => excelHistorico(el.querySelector('#x-ano').value));
  executar('#x-csv', csvCompleto);
}

export { wordResumo, wordAgenda };

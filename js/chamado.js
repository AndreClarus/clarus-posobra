// Painel lateral com o detalhe do chamado, linha do tempo e tela de conclusão
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { carregarChamados } from './historico.js';
import { STATUS, seloStatus, CLASSIFICACAO, esc, dataBR, mesAno, aviso, limparCache, semAcento } from './util.js';
import { driveConectado, conectarDrive, enviarAnexos, urlArquivo, linkDrive } from './drive.js';
import { aceitarColarArrastar } from './recebido.js';
import { abrirVisita } from './visita.js';

const EVENTOS = {
  criado: 'Atendimento cadastrado',
  status: 'Status alterado',
  concluido: 'Atendimento concluído',
  'visita agendada': 'Visita agendada',
  'visita remarcada': 'Visita remarcada',
  visita: 'Visita atualizada',
};
const nomeStatus = (v) => STATUS[v]?.nome || v || '';

export async function abrirChamado(id, aoMudar = () => {}) {
  fecharPainel();
  const painel = document.createElement('aside');
  painel.className = 'painel';
  painel.innerHTML = '<div class="painel-corpo"><p class="carregando">Carregando…</p></div>';
  const fundo = document.createElement('div');
  fundo.className = 'painel-fundo';
  fundo.addEventListener('click', fecharPainel);
  document.body.append(fundo, painel);

  const [{ data: c, error }, { data: hist }, { data: visitas }, { data: anexos }] = await Promise.all([
    db.from('v_chamados').select('*').eq('id', id).single(),
    db.from('historico').select('*').eq('chamado_id', id).order('quando'),
    db.from('visitas').select('*').eq('chamado_id', id).order('data'),
    db.from('anexos').select('*').eq('chamado_id', id).is('excluido_em', null).order('criado_em'),
  ]);
  if (error) { painel.querySelector('.painel-corpo').innerHTML = `<p class="erro">${esc(error.message)}</p>`; return; }
  const st = STATUS[c.status];

  const eventos = [];
  if (c.importado_de) eventos.push({ quando: c.data_recebimento || c.mes_referencia, texto: `Importado da planilha "${c.importado_de}"` });
  else if (c.data_recebimento) eventos.push({ quando: c.data_recebimento, texto: 'Atendimento recebido' });
  (hist || []).forEach((h) => {
    let texto = EVENTOS[h.evento] || h.evento;
    if (h.evento === 'status') texto += `: ${nomeStatus(h.de)} → ${nomeStatus(h.para)}`;
    if (h.evento === 'visita agendada') texto += ` para ${dataBR(h.para)}`;
    if (h.evento === 'visita remarcada') texto += `: ${dataBR(h.de)} → ${dataBR(h.para)}`;
    eventos.push({ quando: h.quando, texto });
  });

  painel.querySelector('.painel-corpo').innerHTML = `
    <button class="painel-fechar btn btn-leve" aria-label="Fechar">✕</button>
    <p class="codigo">${esc(c.codigo)}</p>
    <h2>${esc(c.unidade)} ${esc(c.sigla)} <small>${esc(c.empreendimento)}</small></h2>
    ${seloStatus(c.status)}
    ${c.categoria ? `<span class="chip">${esc(c.categoria)}</span>` : ''}
    <dl class="dados">
      ${c.cliente ? `<dt>Cliente</dt><dd>${esc(c.cliente)}${c.telefone ? ` · <a href="https://wa.me/55${esc(String(c.telefone).replace(/\D/g, ''))}" target="_blank">${esc(c.telefone)}</a>` : ''}</dd>` : ''}
      <dt>Problema</dt><dd>${esc(c.descricao)}</dd>
      ${c.observacao ? `<dt>Observação</dt><dd>${esc(c.observacao)}</dd>` : ''}
      ${c.terceiro ? `<dt>Terceiro</dt><dd>${esc(c.terceiro)}</dd>` : ''}
      ${(visitas || []).length ? `<dt>Visitas</dt><dd>${visitas.map((v) => `${dataBR(v.data)}${v.hora ? ' ' + v.hora.slice(0, 5) : ''}`).join(', ')}</dd>` : ''}
      ${c.solucao ? `<dt>Solução</dt><dd>${esc(c.solucao)}</dd>` : ''}
      ${c.responsaveis ? `<dt>Executado por</dt><dd>${esc(c.responsaveis)}</dd>` : ''}
      ${c.classificacao ? `<dt>Classificação</dt><dd>${esc(CLASSIFICACAO[c.classificacao])}${c.fornecedor ? ': ' + esc(c.fornecedor) : ''}</dd>` : ''}
      ${c.data_conclusao ? `<dt>Concluído em</dt><dd>${dataBR(c.data_conclusao)}</dd>` : ''}
    </dl>
    <div class="painel-acoes">
      ${c.status !== 'concluido' ? '<button class="btn btn-primario" data-acao="concluir">Concluir atendimento</button><button class="btn" data-acao="agendar">Agendar visita</button>'
        : `<button class="btn ${c.solucao ? '' : 'btn-primario'}" data-acao="concluir">${c.solucao ? 'Editar conclusão' : 'Completar conclusão'}</button>`}
      <a class="btn" href="#/unidade/${c.local_id}">Ficha da unidade</a>
    </div>
    <h3>Fotos e vídeos <small class="suave">${(anexos || []).length}</small></h3>
    <div class="anexos" id="p-anexos"></div>
    <div class="painel-acoes">
      ${(anexos || []).length ? '<button class="btn" data-acao="ver" hidden>Mostrar fotos</button>' : ''}
      <label class="btn">+ Adicionar fotos/vídeos<input type="file" accept="image/*,video/*" multiple hidden data-acao="anexar"></label>
      <span class="suave" data-progresso></span>
    </div>
    <h3>Linha do tempo</h3>
    <ol class="eventos">
      ${eventos.map((e) => `<li><span>${e.quando && e.quando.length > 10 ? new Date(e.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : (e.quando?.endsWith('-01') && c.importado_de ? mesAno(e.quando) : dataBR(e.quando))}</span>${esc(e.texto)}</li>`).join('')}
    </ol>
    <div class="painel-acoes painel-excluir"><button class="btn btn-perigo" data-acao="excluir">Excluir atendimento</button></div>`;
  painel.querySelector('.painel-fechar').addEventListener('click', fecharPainel);
  desenharAnexos(painel, anexos || []);
  painel.querySelector('[data-acao=ver]')?.addEventListener('click', async (ev) => {
    try { await conectarDrive(); ev.target.hidden = true; desenharAnexos(painel, anexos || []); } catch (e) { aviso(e.message, 'erro'); }
  });
  const subir = async (arquivos) => {
    const prog = painel.querySelector('[data-progresso]');
    try {
      await enviarAnexos(c, arquivos, c.status === 'concluido' ? 'conclusao' : 'abertura', (t) => { prog.textContent = t; });
      aviso('Arquivos enviados para o Drive');
      abrirChamado(id, aoMudar);
    } catch (e) { prog.textContent = ''; aviso(e.message, 'erro'); }
  };
  painel.querySelector('[data-acao=anexar]').addEventListener('change', (ev) => subir(ev.target.files));
  aceitarColarArrastar(painel, subir);
  painel.querySelector('[data-acao=agendar]')?.addEventListener('click', () => { fecharPainel(); abrirVisita({ chamado: c }, aoMudar); });
  painel.querySelector('[data-acao=concluir]')?.addEventListener('click', () => concluir(c, () => { fecharPainel(); aoMudar(); }));
  painel.querySelector('[data-acao=excluir]').addEventListener('click', async () => {
    if (!confirm(`Excluir o atendimento ${c.codigo} (${c.unidade} ${c.sigla} – ${c.descricao})?\n\nEle some do sistema junto com as visitas da agenda e a linha do tempo. Não dá para desfazer.`)) return;
    const { error } = await db.from('chamados').delete().eq('id', c.id);
    if (error) { aviso(error.message, 'erro'); return; }
    fecharPainel(); limparCache('chamados'); aviso(`Atendimento ${c.codigo} excluído`); aoMudar();
  });
}

function desenharAnexos(painel, anexos) {
  const caixa = painel.querySelector('#p-anexos');
  if (!anexos.length) { caixa.innerHTML = '<p class="suave">Nenhum arquivo anexado.</p>'; return; }
  const botaoVer = painel.querySelector('[data-acao=ver]');
  if (!driveConectado()) {
    if (botaoVer) botaoVer.hidden = false;
    caixa.innerHTML = anexos.map((a) => `<a class="anexo anexo-icone" href="${linkDrive(a.drive_file_id)}" target="_blank">${a.tipo === 'video' ? '▶' : '🖼'}<span>${esc(a.nome)}</span></a>`).join('');
    return;
  }
  caixa.innerHTML = anexos.map((a) => `<a class="anexo" href="${linkDrive(a.drive_file_id)}" target="_blank" data-arquivo="${a.drive_file_id}" data-tipo="${a.tipo}">${a.tipo === 'video' ? '<span class="anexo-video">▶ vídeo</span>' : '<span class="suave">…</span>'}</a>`).join('');
  caixa.querySelectorAll('[data-tipo=foto]').forEach(async (el) => {
    try { el.innerHTML = `<img src="${await urlArquivo(el.dataset.arquivo)}" alt="">`; } catch { el.innerHTML = '<span class="suave">foto</span>'; }
  });
}

export function fecharPainel() {
  document.querySelectorAll('.painel, .painel-fundo').forEach((e) => e.remove());
}

// ---------- tela de conclusão ----------
export async function concluir(c, aoConcluir) {
  const { equipes } = await carregarListas();
  const ativos = equipes.filter((e) => e.ativo);
  const proprias = ativos.filter((e) => e.tipo === 'propria');
  const terceiros = ativos.filter((e) => e.tipo !== 'propria');

  // soluções já usadas para problemas da mesma categoria (sugestões)
  const todos = await carregarChamados();
  const palavras = semAcento(c.descricao).split(/\W+/).filter((p) => p.length > 4);
  const sugestoes = todos
    .filter((h) => h.solucao && h.categoria === c.categoria)
    .map((h) => ({ s: h.solucao, n: palavras.filter((p) => semAcento(h.descricao).includes(p)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.s)
    .filter((s, i, a) => a.indexOf(s) === i)
    .slice(0, 5);

  // edição de um atendimento já concluído: traz o que já foi preenchido
  const editar = c.status === 'concluido';
  let atual = { resp: [], fornecedor_id: null };
  if (editar) {
    const [{ data: r }, { data: ch }] = await Promise.all([
      db.from('chamado_responsaveis').select('equipe_id').eq('chamado_id', c.id),
      db.from('chamados').select('fornecedor_id').eq('id', c.id).single(),
    ]);
    atual = { resp: (r || []).map((x) => x.equipe_id), fornecedor_id: ch?.fornecedor_id };
  }
  const hoje = new Date();
  const hojeISO = new Date(hoje.getTime() - hoje.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const modal = document.createElement('div');
  modal.className = 'modal-fundo';
  modal.innerHTML = `
  <form class="modal">
    <h2>${editar ? 'Conclusão' : 'Concluir'} ${esc(c.unidade)} ${esc(c.sigla)}</h2>
    <p class="suave">${esc(c.descricao)}</p>
    <label>Solução aplicada
      <textarea name="solucao" rows="3" required placeholder="Ex.: Foi realizada a substituição…">${esc(editar ? c.solucao || '' : '')}</textarea>
    </label>
    ${sugestoes.length ? `<div class="sugestoes"><span>Soluções usadas antes em casos parecidos:</span>${sugestoes.map((s) => `<button type="button" class="chip chip-botao">${esc(s)}</button>`).join('')}</div>` : ''}
    <fieldset>
      <legend>Quem executou</legend>
      <div class="opcoes-equipe">
        ${proprias.map((e) => `<label class="opcao"><input type="checkbox" name="resp" value="${e.id}" ${atual.resp.includes(e.id) ? 'checked' : ''}>${esc(e.nome)}</label>`).join('')}
      </div>
      <select name="resp_terceiro"><option value="">+ Terceiro ou fornecedor (opcional)</option>${terceiros.map((e) => `<option value="${e.id}" ${atual.resp.includes(e.id) ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
    </fieldset>
    <fieldset>
      <legend>Classificação</legend>
      <div class="opcoes-clas">
        ${['clarus', 'fornecedor', 'cortesia', 'melhoria', 'reforma'].map((k) => `<label class="opcao"><input type="radio" name="clas" value="${k}" required ${editar && c.classificacao === k ? 'checked' : ''}>${CLASSIFICACAO[k]}</label>`).join('')}
      </div>
      <select name="fornecedor" ${editar && c.classificacao === 'fornecedor' ? '' : 'hidden'}><option value="">Qual fornecedor?</option>${terceiros.map((e) => `<option value="${e.id}" ${atual.fornecedor_id === e.id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
    </fieldset>
    <label>Data da conclusão<input type="date" name="data" value="${(editar && c.data_conclusao) || hojeISO}" required></label>
    <p class="erro" hidden></p>
    <div class="modal-acoes">
      <button type="button" class="btn" data-acao="cancelar">Cancelar</button>
      <button type="submit" class="btn btn-primario">${editar ? 'Salvar' : 'Concluir'}</button>
    </div>
  </form>`;
  document.body.appendChild(modal);
  const f = modal.querySelector('form');
  f.querySelectorAll('.chip-botao').forEach((b) => b.addEventListener('click', () => { f.solucao.value = b.textContent; }));
  f.querySelectorAll('input[name=clas]').forEach((r) => r.addEventListener('change', () => {
    const forn = f.querySelector('select[name=fornecedor]');
    forn.hidden = f.clas.value !== 'fornecedor';
    forn.required = !forn.hidden;
  }));
  modal.querySelector('[data-acao=cancelar]').addEventListener('click', () => modal.remove());

  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const erro = f.querySelector('.erro');
    const resp = [...f.querySelectorAll('input[name=resp]:checked')].map((i) => Number(i.value));
    if (f.resp_terceiro.value) resp.push(Number(f.resp_terceiro.value));
    if (!resp.length) { erro.textContent = 'Informe quem executou o serviço.'; erro.hidden = false; return; }
    f.querySelector('[type=submit]').disabled = true;
    const { error } = await db.from('chamados').update({
      status: 'concluido',
      solucao: f.solucao.value.trim(),
      data_conclusao: f.data.value,
      classificacao: f.clas.value,
      fornecedor_id: f.clas.value === 'fornecedor' ? Number(f.fornecedor.value) : null,
    }).eq('id', c.id);
    if (!error) {
      await db.from('chamado_responsaveis').delete().eq('chamado_id', c.id);
      const r2 = await db.from('chamado_responsaveis').insert(resp.map((equipe_id) => ({ chamado_id: c.id, equipe_id })));
      if (r2.error) { erro.textContent = r2.error.message; erro.hidden = false; f.querySelector('[type=submit]').disabled = false; return; }
    } else { erro.textContent = error.message; erro.hidden = false; f.querySelector('[type=submit]').disabled = false; return; }
    modal.remove();
    limparCache('chamados');
    aviso(editar ? 'Conclusão atualizada' : 'Atendimento concluído. Ele vai entrar no próximo Resumo semanal.');
    aoConcluir();
  });
}

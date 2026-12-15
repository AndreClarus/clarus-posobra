// Janela de visita (agendar, remarcar, confirmar, concluir)
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { concluir } from './chamado.js';
import { esc, aviso, limparCache, CLASSIFICACAO } from './util.js';

export const STATUS_VISITA = {
  pretendida:       { nome: 'Pretendida (sem confirmação)', curto: 'Pretendida', cor: '#f08c2e', fundo: '#fff1e2', texto: '#8a4510' },
  confirmada:       { nome: 'Confirmada',                   curto: 'Confirmada', cor: '#3d5a99', fundo: '#edf1f9', texto: '#1f2f55' },
  falta_acabamento: { nome: 'Executada, falta acabamento',  curto: 'Falta acabamento', cor: '#3d5a99', fundo: '#edf1f9', texto: '#1f2f55', nota: '#2fa864' },
  concluida:        { nome: 'Concluída',                    curto: 'Concluída', cor: '#2fa864', fundo: '#e7f6ed', texto: '#17663a' },
  cancelada:        { nome: 'Cancelada',                    curto: 'Cancelada', cor: '#b8c0cc', fundo: '#f2f4f7', texto: '#667085' },
};
export const TURNOS = ['Manhã', 'Tarde', 'Dia todo', 'Sem horário'];

// Junta a cada visita o que aparece na agenda: unidade/sigla/obra e a descrição.
// Uma visita pode ser de um atendimento (chamado_id) ou um compromisso avulso
// (local_id ou local_texto + descricao), como na agenda do Word.
export async function completarVisitas(visitas) {
  const { emps, locais, equipes } = await carregarListas();
  const empPorId = Object.fromEntries(emps.map((e) => [e.id, e]));
  const localPorId = Object.fromEntries(locais.map((l) => [l.id, l]));
  const ids = [...new Set(visitas.map((v) => v.chamado_id).filter(Boolean))];
  const ch = ids.length ? (await db.from('v_chamados').select('id,codigo,status,empreendimento,sigla,unidade,local_id,descricao,cliente,telefone,terceiro').in('id', ids)).data || [] : [];
  const porId = Object.fromEntries(ch.map((c) => [c.id, c]));
  visitas.forEach((v) => {
    v.equipes = (v.visita_equipes || []).map((x) => x.equipe_id);
    const c = porId[v.chamado_id];
    const l = localPorId[v.local_id];
    const e = l && empPorId[l.empreendimento_id];
    v.chamado = {
      ...(c || { id: null, codigo: '', status: null }),
      ...(l ? { unidade: l.identificacao, sigla: e?.sigla || '', empreendimento: e?.nome || '' } : {}),
      ...(!l && !c ? { unidade: v.local_texto || '', sigla: '', empreendimento: '' } : {}),
      descricao: v.descricao || c?.descricao || '',
    };
  });
  return { emps, locais, equipes };
}

// Status do chamado acompanha a visita (sem mexer nos terceirizados)
// Sem nenhuma visita pendente (excluída ou cancelada), o atendimento volta a "Sem previsão"
export async function voltarSemVisita(chamado) {
  if (!chamado?.id || !['agendado', 'aguardando_cliente'].includes(chamado.status)) return;
  const { data } = await db.from('visitas').select('id').eq('chamado_id', chamado.id).in('status', ['pretendida', 'confirmada', 'falta_acabamento']).limit(1);
  if (!data?.length) await db.from('chamados').update({ status: 'sem_previsao' }).eq('id', chamado.id);
}
export async function acompanharChamado(chamado, statusVisita) {
  if (!chamado || !chamado.id || chamado.status === 'concluido' || chamado.status === 'terceirizado') return;
  const novo = statusVisita === 'pretendida' ? 'aguardando_cliente'
    : ['confirmada', 'falta_acabamento'].includes(statusVisita) ? 'agendado' : null;
  if (novo && novo !== chamado.status) await db.from('chamados').update({ status: novo }).eq('id', chamado.id);
}

/**
 * abrirVisita({ visita, chamado, data }, aoSalvar)
 *  - visita: registro existente (com equipes: [ids]) para editar
 *  - chamado: { id, codigo, unidade, sigla, descricao, status, terceiro }
 *  - data: data sugerida (AAAA-MM-DD) para visita nova
 */
export async function abrirVisita({ visita = null, chamado, data = '' }, aoSalvar = () => {}) {
  const { equipes } = await carregarListas();
  const ativas = equipes.filter((e) => e.ativo);
  const escolhidas = new Set(visita?.equipes || []);
  const v = visita || { data, hora: null, turno: 'Sem horário', status: 'pretendida', senha_fechadura: '', observacao: '' };
  const proprias = ativas.filter((e) => e.tipo === 'propria');
  const terceiros = ativas.filter((e) => e.tipo !== 'propria');

  const localId = visita?.local_id || chamado.local_id || null;
  // conclusão no próprio formulário: atendimento ainda aberto, ou compromisso avulso de uma unidade
  const podeConcluir = (chamado.id && chamado.status !== 'concluido') || !chamado.id;
  const modal = document.createElement('div');
  modal.className = 'modal-fundo';
  modal.innerHTML = `
  <form class="modal">
    <h2>${visita ? 'Visita' : 'Agendar visita'} · ${esc(chamado.unidade)} ${esc(chamado.sigla)}</h2>
    ${chamado.codigo ? `<p class="suave">${esc(chamado.codigo)}</p>` : '<p class="suave">Compromisso da agenda (sem atendimento)</p>'}
    <div class="form-grade">
      <label>Data<input type="date" name="data" value="${v.data || ''}" required></label>
      <label>Horário<input type="time" name="hora" value="${(v.hora || '').slice(0, 5)}"></label>
      <label>Turno (se não tiver horário)
        <select name="turno">${TURNOS.map((t) => `<option ${v.turno === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </label>
      <label>Situação
        <select name="status">${Object.entries(STATUS_VISITA).map(([k, s]) => `<option value="${k}" ${v.status === k ? 'selected' : ''}>${s.nome}</option>`).join('')}</select>
      </label>
      <label>Senha da fechadura<input name="senha" value="${esc(v.senha_fechadura || '')}" autocomplete="off" placeholder="ex.: 190212#"></label>
      <label>Observação<input name="obs" value="${esc(v.observacao || '')}" placeholder="ex.: falta rejunte"></label>
      <label class="largo">Descrição na agenda<input name="desc" value="${esc(v.descricao || chamado.descricao || '')}"></label>
    </div>
    <fieldset>
      <legend>Equipe</legend>
      <div class="opcoes-equipe">
        ${proprias.map((e) => `<label class="opcao"><input type="checkbox" name="eq" value="${e.id}" ${escolhidas.has(e.id) ? 'checked' : ''}>${esc(e.nome)}</label>`).join('')}
      </div>
      <select name="terc"><option value="">+ Terceiro (opcional)</option>${terceiros.map((e) => `<option value="${e.id}" ${escolhidas.has(e.id) ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
    </fieldset>
    ${podeConcluir ? `<fieldset class="visita-conclusao" id="v-conclusao" hidden>
      <legend>Conclusão do atendimento</legend>
      ${chamado.id ? '' : `<p class="suave">${localId ? 'Este compromisso não tem atendimento: ao salvar, ele entra no histórico como um atendimento já concluído.' : 'Este compromisso não está ligado a uma unidade cadastrada, então a conclusão não vai para o histórico.'}</p>`}
      <label>Solução aplicada<textarea name="solucao" rows="3" placeholder="Ex.: Foi realizada a substituição…"></textarea></label>
      <div class="conc-sub">Quem executou</div>
      <div class="opcoes-equipe">${proprias.map((e) => `<label class="opcao"><input type="checkbox" name="resp" value="${e.id}">${esc(e.nome)}</label>`).join('')}</div>
      <select name="resp_terc"><option value="">+ Terceiro ou fornecedor (opcional)</option>${terceiros.map((e) => `<option value="${e.id}">${esc(e.nome)}</option>`).join('')}</select>
      <div class="conc-sub">Classificação</div>
      <div class="opcoes-clas">${['clarus', 'fornecedor', 'cortesia', 'melhoria', 'reforma'].map((k) => `<label class="opcao"><input type="radio" name="clas" value="${k}">${CLASSIFICACAO[k]}</label>`).join('')}</div>
      <select name="fornecedor" hidden><option value="">Qual fornecedor?</option>${terceiros.map((e) => `<option value="${e.id}">${esc(e.nome)}</option>`).join('')}</select>
      <label>Data da conclusão<input type="date" name="data_conc" value="${v.data || ''}"></label>
    </fieldset>` : ''}
    <fieldset class="visita-anexos">
      <legend>Fotos e vídeos</legend>
      <div class="anexos" id="v-anexos"><p class="suave">${visita ? 'Carregando…' : 'Nenhum arquivo.'}</p></div>
      <label class="btn btn-compacto escolher-arquivos">+ Adicionar fotos e vídeos<input type="file" name="arquivos" accept="image/*,video/*" multiple hidden></label>
      <span class="suave" id="v-novos"></span>
    </fieldset>
    <p class="erro" hidden></p>
    <div class="modal-acoes modal-acoes-espalhadas">
      ${visita ? '<button type="button" class="btn" data-acao="excluir">Excluir visita</button>' : '<span></span>'}
      <span>
        <button type="button" class="btn" data-acao="cancelar">Fechar</button>
        ${visita && !['cancelada', 'concluida'].includes(visita.status) ? '<button type="button" class="btn btn-whats" data-acao="mensagem">💬 Mensagem</button>' : ''}
        ${visita && chamado.id && chamado.status !== 'concluido' ? '<button type="button" class="btn" data-acao="concluir">Concluir atendimento</button>' : ''}
        <button type="submit" class="btn btn-primario">Salvar</button>
      </span>
    </div>
  </form>`;
  document.body.appendChild(modal);
  const f = modal.querySelector('form');
  const fechar = () => modal.remove();
  modal.querySelector('[data-acao=cancelar]').addEventListener('click', fechar);
  const conc = f.querySelector('#v-conclusao');
  const usaConclusao = () => conc && !conc.hidden && (chamado.id || localId);
  if (conc) {
    const mostrar = () => {
      const era = conc.hidden;
      conc.hidden = f.status.value !== 'concluida';
      if (era && !conc.hidden) {
        // traz a equipe da visita como quem executou
        const eqs = new Set([...f.querySelectorAll('input[name=eq]:checked')].map((i) => i.value));
        conc.querySelectorAll('input[name=resp]').forEach((i) => { if (eqs.has(i.value)) i.checked = true; });
        if (f.terc.value && !f.resp_terc.value) f.resp_terc.value = f.terc.value;
        if (!f.data_conc.value) f.data_conc.value = f.data.value;
        f.solucao.focus();
      }
    };
    f.status.addEventListener('change', mostrar);
    mostrar();
    conc.querySelectorAll('input[name=clas]').forEach((r) => r.addEventListener('change', () => { f.fornecedor.hidden = f.clas.value !== 'fornecedor'; }));
  }

  // ---------- fotos e vídeos da visita ----------
  let novos = [];
  const mostrarNovos = () => { f.querySelector('#v-novos').textContent = novos.length ? `${novos.length} arquivo(s) para enviar ao salvar` : ''; };
  f.arquivos.addEventListener('change', () => { novos = [...novos, ...f.arquivos.files]; f.arquivos.value = ''; mostrarNovos(); });
  modal.addEventListener('paste', (ev) => {
    const fs = [...(ev.clipboardData?.files || [])].filter((x) => /^(image|video)\//.test(x.type));
    if (fs.length) { ev.preventDefault(); novos = [...novos, ...fs]; mostrarNovos(); }
  });
  if (visita) {
    (async () => {
      const filtro = chamado.id ? `visita_id.eq.${visita.id},chamado_id.eq.${chamado.id}` : `visita_id.eq.${visita.id}`;
      const { data: an } = await db.from('anexos').select('*').or(filtro).is('excluido_em', null).order('criado_em');
      const caixa = f.querySelector('#v-anexos');
      if (!an?.length) { caixa.innerHTML = '<p class="suave">Nenhum arquivo.</p>'; return; }
      const { driveConectado, urlArquivo, linkDrive } = await import('./drive.js');
      caixa.innerHTML = an.map((a) => `<a class="anexo ${driveConectado() ? '' : 'anexo-icone'}" href="${linkDrive(a.drive_file_id)}" target="_blank" data-arquivo="${a.drive_file_id}" data-tipo="${a.tipo}" title="${esc(a.nome)}">${a.tipo === 'video' ? '<span class="anexo-video">▶ vídeo</span>' : '🖼'}</a>`).join('');
      if (driveConectado()) caixa.querySelectorAll('[data-tipo=foto]').forEach(async (el) => { try { el.innerHTML = `<img src="${await urlArquivo(el.dataset.arquivo)}" alt="">`; } catch { /* sem miniatura */ } });
    })();
  }

  modal.querySelector('[data-acao=excluir]')?.addEventListener('click', async () => {
    if (!confirm('Excluir esta visita da agenda?')) return;
    const { error } = await db.from('visitas').delete().eq('id', visita.id);
    if (error) { aviso(error.message, 'erro'); return; }
    await voltarSemVisita(chamado);
    fechar(); limparCache('chamados'); aviso('Visita excluída'); aoSalvar();
  });
  modal.querySelector('[data-acao=mensagem]')?.addEventListener('click', async () => {
    fechar();
    const { abrirMensagem } = await import('./mensagem.js');
    abrirMensagem({ data: visita.data, visitaIds: [visita.id] });
  });
  modal.querySelector('[data-acao=concluir]')?.addEventListener('click', async () => {
    fechar();
    await db.from('visitas').update({ status: 'concluida' }).eq('id', visita.id);
    concluir(chamado, () => aoSalvar());
  });

  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const eqs = [...f.querySelectorAll('input[name=eq]:checked')].map((i) => Number(i.value));
    if (f.terc.value) eqs.push(Number(f.terc.value));
    const erroEl = f.querySelector('.erro');
    let dadosConc = null;
    if (usaConclusao() && f.solucao.value.trim()) {
      const resp = [...f.querySelectorAll('input[name=resp]:checked')].map((i) => Number(i.value));
      if (f.resp_terc.value) resp.push(Number(f.resp_terc.value));
      const falta = !f.solucao.value.trim() ? 'a solução aplicada' : !resp.length ? 'quem executou' : !f.clas.value ? 'a classificação' : f.clas.value === 'fornecedor' && !f.fornecedor.value ? 'qual fornecedor' : !f.data_conc.value ? 'a data da conclusão' : '';
      if (falta) { erroEl.textContent = `Para concluir, informe ${falta}.`; erroEl.hidden = false; return; }
      dadosConc = { resp, campos: { status: 'concluido', solucao: f.solucao.value.trim(), data_conclusao: f.data_conc.value, classificacao: f.clas.value, fornecedor_id: f.clas.value === 'fornecedor' ? Number(f.fornecedor.value) : null } };
    }
    const reg = {
      chamado_id: chamado.id || null,
      ...(visita ? {} : { local_id: chamado.local_id || null }),
      descricao: f.desc.value.trim() || null,
      data: f.data.value,
      hora: f.hora.value || null,
      turno: f.hora.value ? null : f.turno.value,
      status: f.status.value,
      senha_fechadura: f.senha.value.trim() || null,
      observacao: f.obs.value.trim() || null,
    };
    const r = visita
      ? await db.from('visitas').update(reg).eq('id', visita.id).select().single()
      : await db.from('visitas').insert(reg).select().single();
    if (r.error) { const e = f.querySelector('.erro'); e.textContent = r.error.message; e.hidden = false; return; }
    await db.from('visita_equipes').delete().eq('visita_id', r.data.id);
    if (eqs.length) await db.from('visita_equipes').insert(eqs.map((equipe_id) => ({ visita_id: r.data.id, equipe_id })));
    await acompanharChamado(chamado, reg.status);
    if (reg.status === 'cancelada') await voltarSemVisita(chamado);
    if (dadosConc) {
      let cid = chamado.id;
      if (!cid) {
        const novo = await db.from('chamados').insert({ local_id: localId, data_recebimento: reg.data, descricao: reg.descricao || 'Compromisso da agenda', ...dadosConc.campos }).select('id').single();
        if (novo.error) { erroEl.textContent = `Visita salva, mas não concluiu: ${novo.error.message}`; erroEl.hidden = false; return; }
        cid = novo.data.id;
        await db.from('visitas').update({ chamado_id: cid }).eq('id', r.data.id);
        await db.from('anexos').update({ chamado_id: cid }).eq('visita_id', r.data.id).is('chamado_id', null);
        chamado = { ...chamado, id: cid };
      } else {
        const up = await db.from('chamados').update(dadosConc.campos).eq('id', cid);
        if (up.error) { erroEl.textContent = `Visita salva, mas não concluiu: ${up.error.message}`; erroEl.hidden = false; return; }
      }
      await db.from('chamado_responsaveis').delete().eq('chamado_id', cid);
      await db.from('chamado_responsaveis').insert(dadosConc.resp.map((equipe_id) => ({ chamado_id: cid, equipe_id })));
    }
    if (novos.length) {
      const botao = f.querySelector('[type=submit]'); botao.disabled = true;
      try {
        const { enviarAnexos } = await import('./drive.js');
        await enviarAnexos(chamado, novos, chamado.id ? 'execucao' : 'abertura', (t) => { botao.textContent = t || 'Salvar'; }, { visitaId: r.data.id, dataVisita: reg.data });
        aviso(`${novos.length} arquivo(s) enviado(s)`);
      } catch (e) { aviso(`Visita salva, mas os arquivos não foram enviados: ${e.message}`, 'erro'); }
    }
    fechar();
    limparCache('chamados');
    aviso(dadosConc ? 'Visita salva e atendimento concluído. Ele vai entrar no próximo Resumo semanal.' : visita ? 'Visita atualizada' : 'Visita agendada');
    if (!dadosConc && reg.status === 'concluida' && chamado.id && chamado.status !== 'concluido') concluir(chamado, () => aoSalvar());
    else aoSalvar();
  });
}

// Remarcar arrastando: só muda a data
export async function remarcar(visitaId, novaData) {
  const { error } = await db.from('visitas').update({ data: novaData }).eq('id', visitaId);
  if (error) throw error;
}

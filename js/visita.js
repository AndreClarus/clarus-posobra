// Janela de visita (agendar, remarcar, confirmar, concluir)
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { concluir } from './chamado.js';
import { esc, aviso, limparCache } from './util.js';

export const STATUS_VISITA = {
  pretendida:       { nome: 'Pretendida (sem confirmação)', curto: 'Pretendida', cor: '#f08c2e', fundo: '#fff1e2', texto: '#8a4510' },
  confirmada:       { nome: 'Confirmada',                   curto: 'Confirmada', cor: '#3d5a99', fundo: '#edf1f9', texto: '#1f2f55' },
  falta_acabamento: { nome: 'Executada, falta acabamento',  curto: 'Falta acabamento', cor: '#3d5a99', fundo: '#edf1f9', texto: '#1f2f55', nota: '#2fa864' },
  concluida:        { nome: 'Concluída',                    curto: 'Concluída', cor: '#2fa864', fundo: '#e7f6ed', texto: '#17663a' },
  cancelada:        { nome: 'Cancelada',                    curto: 'Cancelada', cor: '#b8c0cc', fundo: '#f2f4f7', texto: '#667085' },
};
export const TURNOS = ['Manhã', 'Tarde', 'Dia todo', 'Sem horário'];

// Status do chamado acompanha a visita (sem mexer nos terceirizados)
async function acompanharChamado(chamado, statusVisita) {
  if (!chamado || chamado.status === 'concluido' || chamado.status === 'terceirizado') return;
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

  const modal = document.createElement('div');
  modal.className = 'modal-fundo';
  modal.innerHTML = `
  <form class="modal">
    <h2>${visita ? 'Visita' : 'Agendar visita'} · ${esc(chamado.unidade)} ${esc(chamado.sigla)}</h2>
    <p class="suave">${esc(chamado.codigo)} · ${esc(chamado.descricao)}</p>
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
    </div>
    <fieldset>
      <legend>Equipe</legend>
      <div class="opcoes-equipe">
        ${proprias.map((e) => `<label class="opcao"><input type="checkbox" name="eq" value="${e.id}" ${escolhidas.has(e.id) ? 'checked' : ''}>${esc(e.nome)}</label>`).join('')}
      </div>
      <select name="terc"><option value="">+ Terceiro (opcional)</option>${terceiros.map((e) => `<option value="${e.id}" ${escolhidas.has(e.id) ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
    </fieldset>
    <p class="erro" hidden></p>
    <div class="modal-acoes modal-acoes-espalhadas">
      ${visita ? '<button type="button" class="btn" data-acao="excluir">Excluir visita</button>' : '<span></span>'}
      <span>
        <button type="button" class="btn" data-acao="cancelar">Fechar</button>
        ${visita && !['cancelada', 'concluida'].includes(visita.status) ? '<button type="button" class="btn btn-whats" data-acao="mensagem">💬 Mensagem</button>' : ''}
        ${visita && chamado.status !== 'concluido' ? '<button type="button" class="btn" data-acao="concluir">Concluir atendimento</button>' : ''}
        <button type="submit" class="btn btn-primario">Salvar</button>
      </span>
    </div>
  </form>`;
  document.body.appendChild(modal);
  const f = modal.querySelector('form');
  const fechar = () => modal.remove();
  modal.querySelector('[data-acao=cancelar]').addEventListener('click', fechar);

  modal.querySelector('[data-acao=excluir]')?.addEventListener('click', async () => {
    if (!confirm('Excluir esta visita da agenda?')) return;
    const { error } = await db.from('visitas').delete().eq('id', visita.id);
    if (error) { aviso(error.message, 'erro'); return; }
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
    const reg = {
      chamado_id: chamado.id,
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
    fechar();
    limparCache('chamados');
    aviso(visita ? 'Visita atualizada' : 'Visita agendada');
    if (reg.status === 'concluida' && chamado.status !== 'concluido') concluir(chamado, () => aoSalvar());
    else aoSalvar();
  });
}

// Remarcar arrastando: só muda a data
export async function remarcar(visitaId, novaData) {
  const { error } = await db.from('visitas').update({ data: novaData }).eq('id', visitaId);
  if (error) throw error;
}

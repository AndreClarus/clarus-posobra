// Agenda em "modo documento": uma folha como o Word "Agenda – Pós Obra",
// com uma linha por visita, que dá para editar digitando.
//   HHhMM – UNID SIGLA – descrição senha# (Equipe/Equipe)
import { db } from './config.js';
import { carregarListas, carregarLocais } from './listas.js';
import { buscarTudo, esc, aviso, limparCache } from './util.js';
import { abrirVisita, acompanharChamado, completarVisitas, STATUS_VISITA } from './visita.js';
import { concluir } from './chamado.js';

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const CICLO = ['pretendida', 'confirmada', 'concluida'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const ordem = (v) => v.hora || (v.turno === 'Manhã' ? '07:00' : v.turno === 'Tarde' ? '13:00' : v.turno === 'Dia todo' ? '06:00' : '23:59');
const semAc = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// ---------- texto <-> visita ----------
function horaTexto(v) { return v.hora ? v.hora.slice(0, 5).replace(':', 'h') : v.turno || 'Sem horário'; }
function localTexto(v) {
  const c = v.chamado;
  if (!c.sigla) return c.unidade || '';
  return /^cond/i.test(c.unidade) ? `Cond. ${c.sigla}` : `${c.unidade} ${c.sigla}`;
}

export function interpretar(texto) {
  let t = texto.replace(/\s+/g, ' ').trim();
  let equipes = [];
  let m = t.match(/\(([^()]*)\)\s*$/);
  if (m) { equipes = m[1].split('/').map((s) => s.trim()).filter(Boolean); t = t.slice(0, m.index).trim(); }
  let senha = null;
  m = t.match(/(\S+#)/);
  if (m) { senha = m[1]; t = (t.slice(0, m.index) + t.slice(m.index + m[1].length)).replace(/\s+/g, ' ').trim(); }
  let partes = t.split(/\s+[–—-]\s+|\s+[–—-](?=\S)|(?<=\S)[–—-]\s+/).map((s) => s.trim()).filter(Boolean);
  let hora = null, turno = 'Sem horário';
  const p0 = partes[0] || '';
  const mh = p0.match(/^(\d{1,2})\s*[h:]\s*(\d{2})?$/i);
  if (mh) { hora = `${mh[1].padStart(2, '0')}:${mh[2] || '00'}`; turno = null; partes = partes.slice(1); }
  else {
    const tn = { 'sem horario': 'Sem horário', manha: 'Manhã', tarde: 'Tarde', 'dia todo': 'Dia todo' }[semAc(p0)];
    if (tn) { turno = tn; partes = partes.slice(1); }
  }
  return { hora, turno, local: partes[0] || '', descricao: partes.slice(1).join(' – '), senha, equipes };
}

// ---------- tela ----------
export async function desenharDoc(caixa, { visitas, de, ate, equipes, recarregar }) {
  const { emps } = await carregarListas();
  let locais = await carregarLocais();
  const abertos = await buscarTudo('v_chamados', 'id,codigo,status,local_id,descricao', (q) => q.neq('status', 'concluido'));
  const nomeEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.nome]));
  const porNome = {};
  equipes.forEach((e) => { porNome[semAc(e.nome)] = e; (e.apelidos || []).forEach((a) => { porNome[semAc(a)] = e; }); });
  const empPorSigla = Object.fromEntries(emps.filter((e) => e.sigla).map((e) => [e.sigla.toUpperCase(), e]));

  const linhaHtml = (v) => {
    const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join('/');
    const s = STATUS_VISITA[v.status] || STATUS_VISITA.confirmada;
    return `<div class="doc-linha st-${v.status}" data-id="${v.id}">
      <button class="doc-ponto" title="${s.curto} – clique para mudar" style="background:${s.cor}"></button>
      <div class="doc-texto" contenteditable="true" spellcheck="false"><b>${esc(horaTexto(v))} – ${esc(localTexto(v))}</b> – ${esc(v.chamado.descricao)}${v.senha_fechadura ? ` ${esc(v.senha_fechadura)}` : ''}${eq ? ` (${esc(eq)})` : ''}</div>
      ${v.observacao ? `<span class="doc-obs">(${esc(v.observacao)})</span>` : ''}
      <button class="doc-mais" title="Mais opções (data, observação, atendimento)">⋯</button>
    </div>`;
  };

  const dias = [];
  for (let d = deIso(de); iso(d) <= ate; d.setDate(d.getDate() + 1)) {
    const k = iso(d); const fds = d.getDay() === 0 || d.getDay() === 6;
    const vs = visitas.filter((v) => v.data === k).sort((a, b) => ordem(a).localeCompare(ordem(b)) || a.id - b.id);
    if (!fds || vs.length) dias.push([k, vs]);
  }

  caixa.innerHTML = `
    <div class="doc-barra">
      <span class="dica">Clique numa linha e digite como no Word: <b>09h00 – 1001 MVS – descrição 1234# (Maza/Ramon)</b>. Enter cria uma linha nova; apagar todo o texto exclui. A bolinha muda a situação.</span>
      <button class="btn btn-compacto" id="doc-word">Baixar Word</button>
    </div>
    <div class="doc-folha">
      ${dias.map(([k, vs]) => { const d = deIso(k); return `
        <div class="doc-dia" data-dia="${k}">
          <div class="doc-data">${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)} (${DIAS[d.getDay()]})</div>
          ${vs.map(linhaHtml).join('')}
          <button class="doc-add" title="Adicionar linha neste dia">+ linha</button>
        </div>`; }).join('')}
    </div>`;

  // ---------- gravação ----------
  async function equipeIds(nomes) {
    const ids = [];
    for (const n of nomes) {
      let e = porNome[semAc(n)];
      if (!e) {
        if (!confirm(`"${n}" não está cadastrada nas equipes. Cadastrar agora?`)) continue;
        const { data, error } = await db.from('equipes').insert({ nome: n, tipo: 'terceiro' }).select().single();
        if (error) { aviso(error.message, 'erro'); continue; }
        e = data; porNome[semAc(n)] = e; nomeEquipe[e.id] = e.nome; limparCache('equipes');
      }
      ids.push(e.id);
    }
    return ids;
  }

  async function acharLocal(texto) {
    const m = texto.match(/^(cond\.?|condom[ií]nio)\s+([a-z]{2,3})$/i) || texto.match(/^(\S+)\s+([A-Za-z]{2,3})$/);
    const emp = m && empPorSigla[m[2].toUpperCase()];
    if (!emp) return { local_id: null, local_texto: texto || null };
    const ident = /^cond/i.test(m[1]) ? 'Condomínio' : m[1];
    let l = locais.find((x) => x.empreendimento_id === emp.id && semAc(x.identificacao) === semAc(ident));
    if (!l && /^\d{2,4}$/.test(ident)) {
      const { data, error } = await db.from('locais').insert({ empreendimento_id: emp.id, identificacao: ident, tipo: 'unidade' }).select().single();
      if (error) { aviso(error.message, 'erro'); return { local_id: null, local_texto: texto }; }
      l = data; limparCache('locais'); locais = [...locais, l];
    }
    return l ? { local_id: l.id, local_texto: null } : { local_id: null, local_texto: texto };
  }

  async function salvar(linha) {
    const el = linha.querySelector('.doc-texto');
    const texto = el.innerText.replace(/\n/g, ' ').trim();
    if (texto === (linha.dataset.original || '')) return;
    const id = Number(linha.dataset.id) || null;
    const v = id ? visitas.find((x) => x.id === id) : null;
    const dia = linha.closest('.doc-dia').dataset.dia;
    if (!texto) {
      if (!v) { linha.remove(); return; }
      if (!confirm('Excluir esta linha da agenda?')) { el.innerText = linha.dataset.original; return; }
      const { error } = await db.from('visitas').delete().eq('id', v.id);
      if (error) { aviso(error.message, 'erro'); return; }
      aviso('Linha excluída'); recarregar(); return;
    }
    const p = interpretar(texto);
    const loc = await acharLocal(p.local);
    const reg = { data: dia, hora: p.hora, turno: p.turno, ...loc, descricao: p.descricao || null, senha_fechadura: p.senha };
    // atendimento ligado: mantém se a unidade não mudou; senão procura um único em aberto na unidade
    let chamadoId = v?.chamado_id || null;
    if (chamadoId && v.local_id !== reg.local_id && !(v.local_id == null && reg.local_id === v.chamado.local_id)) chamadoId = null;
    if (!chamadoId && reg.local_id) {
      const cand = abertos.filter((c) => c.local_id === reg.local_id);
      if (cand.length === 1) chamadoId = cand[0].id;
    }
    reg.chamado_id = chamadoId;
    const eqs = await equipeIds(p.equipes);
    const r = v ? await db.from('visitas').update(reg).eq('id', v.id).select().single()
      : await db.from('visitas').insert({ ...reg, status: 'pretendida' }).select().single();
    if (r.error) { aviso(`Não salvou: ${r.error.message}`, 'erro'); return; }
    await db.from('visita_equipes').delete().eq('visita_id', r.data.id);
    if (eqs.length) await db.from('visita_equipes').insert(eqs.map((equipe_id) => ({ visita_id: r.data.id, equipe_id })));
    if (!v && chamadoId) await acompanharChamado(abertos.find((c) => c.id === chamadoId), 'pretendida');
    limparCache('chamados');
    aviso(v ? 'Salvo' : 'Linha criada');
    // atualiza a linha sem recarregar a folha (para continuar digitando)
    const nv = { ...r.data, visita_equipes: eqs.map((equipe_id) => ({ equipe_id })) };
    await completarVisitas([nv]);
    const i = visitas.findIndex((x) => x.id === nv.id);
    if (i >= 0) visitas[i] = nv; else visitas.push(nv);
    if (!linha.dataset.id) {
      linha.dataset.id = nv.id;
      linha.classList.remove('nova');
      const ponto = document.createElement('button');
      ponto.className = 'doc-ponto'; ponto.style.background = STATUS_VISITA.pretendida.cor; ponto.title = 'Pretendida – clique para mudar';
      linha.querySelector('.doc-ponto').replaceWith(ponto);
      const mais = document.createElement('button'); mais.className = 'doc-mais'; mais.textContent = '⋯'; mais.title = 'Mais opções';
      linha.append(mais);
      ligarBotoes(linha);
    }
    linha.dataset.original = texto;
  }

  // ---------- eventos ----------
  const ligar = (linha) => {
    const el = linha.querySelector('.doc-texto');
    linha.dataset.original = el.innerText.replace(/\n/g, ' ').trim();
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const nova = novaLinha(linha.closest('.doc-dia'), linha);
        el.blur(); nova.querySelector('.doc-texto').focus();
      } else if (ev.key === 'Escape') { el.innerText = linha.dataset.original; el.blur(); }
    });
    el.addEventListener('blur', () => salvar(linha));
    el.addEventListener('paste', (ev) => { ev.preventDefault(); document.execCommand('insertText', false, (ev.clipboardData.getData('text/plain') || '').replace(/\s*\n\s*/g, ' ')); });
    ligarBotoes(linha);
  };
  const ligarBotoes = (linha) => {
    linha.querySelector('button.doc-ponto')?.addEventListener('click', async () => {
      const v = visitas.find((x) => x.id === Number(linha.dataset.id)); if (!v) return;
      const prox = CICLO[(CICLO.indexOf(v.status) + 1) % CICLO.length];
      const { error } = await db.from('visitas').update({ status: prox }).eq('id', v.id);
      if (error) { aviso(error.message, 'erro'); return; }
      await acompanharChamado(v.chamado, prox);
      aviso(STATUS_VISITA[prox].curto);
      if (prox === 'concluida' && v.chamado.id && v.chamado.status !== 'concluido' && confirm(`Concluir também o atendimento ${v.chamado.codigo}?`)) concluir(v.chamado, recarregar);
      else recarregar();
    });
    linha.querySelector('.doc-mais')?.addEventListener('click', () => {
      const v = visitas.find((x) => x.id === Number(linha.dataset.id)); if (!v) return;
      abrirVisita({ visita: v, chamado: v.chamado }, recarregar);
    });
  };
  function novaLinha(dia, depois = null) {
    const d = document.createElement('div');
    d.className = 'doc-linha st-pretendida nova';
    d.innerHTML = '<span class="doc-ponto vazio"></span><div class="doc-texto" contenteditable="true" spellcheck="false"></div>';
    if (depois) depois.after(d); else dia.querySelector('.doc-add').before(d);
    ligar(d);
    return d;
  }
  caixa.querySelectorAll('.doc-linha').forEach(ligar);
  caixa.querySelectorAll('.doc-add').forEach((b) => b.addEventListener('click', () => novaLinha(b.closest('.doc-dia')).querySelector('.doc-texto').focus()));
  caixa.querySelector('#doc-word').addEventListener('click', async (ev) => {
    const botao = ev.currentTarget; botao.disabled = true;
    try {
      const { wordAgenda } = await import('./relatorios.js');
      const d = deIso(de);
      const blob = await wordAgenda(d.getFullYear(), d.getMonth(), nomeEquipe);
      const MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `${String(d.getMonth() + 1).padStart(2, '0')}. ${MES[d.getMonth()]} - AGENDA pós obra.docx`; a.click();
    } catch (e) { aviso(e.message, 'erro'); } finally { botao.disabled = false; }
  });
}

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
  const hojeIso = iso(new Date());
  const [abertos, futuras] = await Promise.all([
    buscarTudo('v_chamados', 'id,codigo,status,local_id,descricao,unidade,sigla,empreendimento', (q) => q.neq('status', 'concluido')),
    buscarTudo('visitas', 'chamado_id', (q) => q.gte('data', hojeIso).neq('status', 'cancelada')),
  ]);
  const comVisita = new Set(futuras.map((x) => x.chamado_id).filter(Boolean));
  const posObra = Object.fromEntries(emps.map((e, i) => [e.nome, i]));
  const aAgendar = () => abertos.filter((c) => !comVisita.has(c.id))
    .sort((a, b) => (posObra[a.empreendimento] ?? 99) - (posObra[b.empreendimento] ?? 99) || String(a.unidade).localeCompare(String(b.unidade), 'pt', { numeric: true }));
  const nomeEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.nome]));
  const porNome = {};
  equipes.forEach((e) => { porNome[semAc(e.nome)] = e; (e.apelidos || []).forEach((a) => { porNome[semAc(a)] = e; }); });
  const empPorSigla = Object.fromEntries(emps.filter((e) => e.sigla).map((e) => [e.sigla.toUpperCase(), e]));

  const linhaHtml = (v) => {
    const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join('/');
    const s = STATUS_VISITA[v.status] || STATUS_VISITA.confirmada;
    return `<div class="doc-linha st-${v.status}" data-id="${v.id}">
      <span class="doc-alca" draggable="true" title="Arraste para mover">⠿</span>
      <button class="doc-ponto" title="${s.curto} – clique para mudar" style="background:${s.cor}"></button>
      <div class="doc-texto" contenteditable="true" spellcheck="false"><b>${esc(horaTexto(v))} – ${esc(localTexto(v))}</b> – ${esc(v.chamado.descricao)}${v.senha_fechadura ? ` ${esc(v.senha_fechadura)}` : ''}${eq ? ` (${esc(eq)})` : ''}</div>
      ${v.observacao ? `<span class="doc-obs">(${esc(v.observacao)})</span>` : ''}
      <button class="doc-mais" title="Mais opções (data, observação, atendimento)">⋯</button>
    </div>`;
  };

  const BRANCA = '<div class="doc-linha doc-branca" tabindex="0" title="Linha em branco – clique para escolher um atendimento em aberto"><span class="doc-alca" draggable="true" title="Arraste para mover">⠿</span><button type="button" class="doc-excluir" title="Excluir esta linha em branco">✕ Excluir</button></div>';
  const dias = [];
  for (let d = deIso(de); iso(d) <= ate; d.setDate(d.getDate() + 1)) {
    const k = iso(d); const fds = d.getDay() === 0 || d.getDay() === 6;
    const vs = visitas.filter((v) => v.data === k).sort((a, b) => (a.ordem ?? 9999) - (b.ordem ?? 9999) || ordem(a).localeCompare(ordem(b)) || a.id - b.id);
    if (!fds || vs.length) dias.push([k, vs]);
  }

  caixa.innerHTML = `
    <div class="doc-barra">
      <span class="dica">Clique numa linha e digite como no Word: <b>09h00 – 1001 MVS – descrição 1234# (Maza/Ramon)</b>. Enter cria uma linha nova (se ficar vazia, vira linha em branco). Clique numa linha em branco para escolher um atendimento em aberto; Delete apaga a linha em branco. A bolinha muda a situação. Arraste pela alça ⠿ (à esquerda) para mudar a ordem ou o dia.</span>
      <button class="btn btn-compacto" id="doc-word">Baixar Word</button>
    </div>
    <div class="doc-folha" id="doc-folha">
      ${dias.map(([k, vs]) => { const d = deIso(k); return `
        <div class="doc-dia" data-dia="${k}">
          <div class="doc-data">${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)} (${DIAS[d.getDay()]})</div>
          ${vs.map((v) => BRANCA.repeat(v.espaco_antes || 0) + linhaHtml(v) + BRANCA.repeat(v.espaco_depois || 0)).join('')}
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
    if (!texto && !linha.dataset.id) { virarBranca(linha); return; }
    if (texto === (linha.dataset.original || '')) return;
    const id = Number(linha.dataset.id) || null;
    const v = id ? visitas.find((x) => x.id === id) : null;
    const dia = linha.closest('.doc-dia').dataset.dia;
    if (!texto) {
      if (!v) { virarBranca(linha); return; }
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
    if (!v) await salvarDia(linha.closest('.doc-dia'));
  }

  // ordem das linhas e linhas em branco do dia: grava ordem e espaco_antes de cada visita
  async function salvarDia(diaEl) {
    let brancas = 0, pos = 0, ultimo = null;
    const mudar = [];
    diaEl.querySelectorAll('.doc-linha').forEach((l) => {
      if (l.classList.contains('doc-branca')) { brancas += 1; return; }
      const id = Number(l.dataset.id);
      if (!id) return;
      const v = visitas.find((x) => x.id === id);
      pos += 1;
      if (v && (v.ordem !== pos || (v.espaco_antes || 0) !== brancas || (v.espaco_depois || 0) !== 0)) { mudar.push([id, { ordem: pos, espaco_antes: brancas, espaco_depois: 0 }]); v.ordem = pos; v.espaco_antes = brancas; v.espaco_depois = 0; }
      brancas = 0;
      ultimo = v;
    });
    // linhas em branco no fim do dia ficam guardadas na última visita
    if (brancas && ultimo) {
      const i = mudar.findIndex(([id]) => id === ultimo.id);
      if (i >= 0) mudar[i][1].espaco_depois = brancas; else mudar.push([ultimo.id, { espaco_depois: brancas }]);
      ultimo.espaco_depois = brancas;
    }
    for (const [id, reg] of mudar) {
      const { error } = await db.from('visitas').update(reg).eq('id', id);
      if (error) { aviso(`Não salvou a formatação: ${error.message}`, 'erro'); return; }
    }
  }

  function virarBranca(linha) {
    const b = document.createElement('div');
    b.innerHTML = BRANCA; const nova = b.firstElementChild;
    linha.replaceWith(nova);
    ligarBranca(nova);
    salvarDia(nova.closest('.doc-dia'));
    return nova;
  }

  // ---------- linha em branco: escolher atendimento em aberto ----------
  function fecharEscolha() { document.querySelector('.doc-escolha')?.remove(); }
  function ligarBranca(b) {
    b.addEventListener('click', (ev) => {
      if (ev.target.closest('.doc-excluir')) { ev.stopPropagation(); const dia = b.closest('.doc-dia'); fecharEscolha(); b.remove(); salvarDia(dia); return; }
      if (!ev.target.closest('.doc-alca')) abrirEscolha(b);
    });
    b.addEventListener('keydown', (ev) => {
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); const dia = b.closest('.doc-dia'); fecharEscolha(); b.remove(); salvarDia(dia); }
      else if (ev.key === 'Enter') { ev.preventDefault(); abrirEscolha(b); }
    });
  }
  function abrirEscolha(b) {
    fecharEscolha();
    const pop = document.createElement('div');
    pop.className = 'doc-escolha';
    pop.innerHTML = `
      <input type="search" placeholder="Buscar atendimento em aberto…">
      <div class="doc-escolha-lista"></div>
      <div class="doc-escolha-acoes"><button class="btn btn-compacto" data-a="escrever">Escrever outra coisa</button><button class="btn btn-compacto" data-a="apagar">Apagar linha</button><button class="btn btn-leve btn-compacto" data-a="fechar">Deixar em branco</button></div>`;
    b.after(pop);
    const lista = pop.querySelector('.doc-escolha-lista');
    const desenhar = () => {
      const q = semAc(pop.querySelector('input').value);
      const itens = aAgendar().filter((c) => !q || q.split(/\s+/).every((p) => semAc(`${c.unidade} ${c.sigla} ${c.empreendimento} ${c.descricao} ${c.codigo}`).includes(p)));
      lista.innerHTML = itens.map((c) => `<button data-c="${c.id}"><b>${esc(/^cond/i.test(c.unidade) ? 'Cond.' : c.unidade)} ${esc(c.sigla)}</b> – ${esc(c.descricao)}</button>`).join('') || '<p class="vazio">Nenhum atendimento em aberto sem agenda.</p>';
      lista.querySelectorAll('[data-c]').forEach((x) => x.addEventListener('click', () => escolher(b, abertos.find((c) => c.id === Number(x.dataset.c)))));
    };
    pop.querySelector('input').addEventListener('input', desenhar);
    pop.querySelector('input').addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { fecharEscolha(); b.focus(); } });
    pop.querySelector('[data-a=fechar]').addEventListener('click', fecharEscolha);
    pop.querySelector('[data-a=apagar]').addEventListener('click', () => { const dia = b.closest('.doc-dia'); fecharEscolha(); b.remove(); salvarDia(dia); });
    pop.querySelector('[data-a=escrever]').addEventListener('click', () => {
      fecharEscolha();
      const d = document.createElement('div');
      d.className = 'doc-linha st-pretendida nova';
      d.innerHTML = '<span class="doc-ponto vazio"></span><div class="doc-texto" contenteditable="true" spellcheck="false"></div>';
      b.replaceWith(d); ligar(d); d.querySelector('.doc-texto').focus();
    });
    desenhar();
    pop.querySelector('input').focus();
  }
  async function escolher(b, c) {
    fecharEscolha();
    const dia = b.closest('.doc-dia');
    const { data, error } = await db.from('visitas').insert({ chamado_id: c.id, local_id: c.local_id, descricao: c.descricao, data: dia.dataset.dia, turno: 'Sem horário', status: 'pretendida' }).select().single();
    if (error) { aviso(`Não salvou: ${error.message}`, 'erro'); return; }
    await acompanharChamado(c, 'pretendida');
    comVisita.add(c.id);
    const nv = { ...data, visita_equipes: [] };
    await completarVisitas([nv]);
    visitas.push(nv);
    const tmp = document.createElement('div'); tmp.innerHTML = linhaHtml(nv);
    const linha = tmp.firstElementChild;
    b.replaceWith(linha); ligar(linha);
    await salvarDia(dia);
    limparCache('chamados');
    aviso(`${c.unidade} ${c.sigla} na agenda. Complete horário e equipe na linha.`);
    const t = linha.querySelector('.doc-texto'); t.focus();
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
  caixa.querySelectorAll('.doc-linha:not(.doc-branca)').forEach(ligar);
  caixa.querySelectorAll('.doc-branca').forEach(ligarBranca);

  // ---------- arrastar linhas (dentro do dia e para outro dia) ----------
  let arrastando = null;
  const limparMarcas = () => caixa.querySelectorAll('.cai-antes, .cai-depois, .cai-fim').forEach((x) => x.classList.remove('cai-antes', 'cai-depois', 'cai-fim'));
  caixa.addEventListener('dragstart', (ev) => {
    const alca = ev.target.closest?.('.doc-alca'); if (!alca) return;
    arrastando = alca.closest('.doc-linha');
    fecharEscolha();
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', arrastando.dataset.id || 'branca');
    try { ev.dataTransfer.setDragImage(arrastando, 20, 10); } catch { /* navegador sem suporte */ }
    setTimeout(() => arrastando?.classList.add('arrastando'));
  });
  caixa.addEventListener('dragend', () => { arrastando?.classList.remove('arrastando'); arrastando = null; limparMarcas(); });
  const alvo = (ev) => {
    const dia = ev.target.closest?.('.doc-dia'); if (!dia) return null;
    const linha = ev.target.closest('.doc-linha');
    if (linha && linha !== arrastando) {
      const r = linha.getBoundingClientRect();
      return { dia, linha, antes: ev.clientY < r.top + r.height / 2 };
    }
    return { dia, linha: null };
  };
  caixa.addEventListener('dragover', (ev) => {
    if (!arrastando) return;
    const a = alvo(ev); if (!a) return;
    ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
    limparMarcas();
    if (a.linha) a.linha.classList.add(a.antes ? 'cai-antes' : 'cai-depois'); else if (!ev.target.closest('.doc-linha')) a.dia.classList.add('cai-fim');
  });
  caixa.addEventListener('drop', async (ev) => {
    if (!arrastando) return;
    const a = alvo(ev); if (!a) return;
    ev.preventDefault(); limparMarcas();
    const linha = arrastando; arrastando = null; linha.classList.remove('arrastando');
    const origem = linha.closest('.doc-dia');
    if (a.linha) a.linha[a.antes ? 'before' : 'after'](linha); else if (!ev.target.closest('.doc-linha')) a.dia.querySelector('.doc-add').before(linha); else return;
    const destino = linha.closest('.doc-dia');
    const id = Number(linha.dataset.id);
    if (id && origem !== destino) {
      const v = visitas.find((x) => x.id === id);
      const { error } = await db.from('visitas').update({ data: destino.dataset.dia }).eq('id', id);
      if (error) { aviso(`Não moveu: ${error.message}`, 'erro'); recarregar(); return; }
      if (v) v.data = destino.dataset.dia;
      aviso(`Movida para ${destino.querySelector('.doc-data').textContent}`);
    }
    await salvarDia(destino);
    if (origem !== destino) await salvarDia(origem);
  });
  if (!window.__docEscolha) { window.__docEscolha = true; document.addEventListener('mousedown', (ev) => { if (!ev.target.closest('.doc-escolha, .doc-branca')) document.querySelector('.doc-escolha')?.remove(); }); }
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

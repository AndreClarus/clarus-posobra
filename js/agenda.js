// Agenda de serviços (substitui o arquivo "Agenda – Pós Obra" do Word)
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { abrirVisita, remarcar, STATUS_VISITA, completarVisitas } from './visita.js';
import { desenharDoc } from './agendaDoc.js';
import { abrirMensagem } from './mensagem.js';
import { buscarTudo, esc, semAcento, aviso, limparCache, ehCelular, ordemUnidade, STATUS } from './util.js';

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const somar = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
const hoje = () => iso(new Date());
const inicioSemana = (s) => { const d = deIso(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
const horaTxt = (v) => (v.hora ? v.hora.slice(0, 5).replace(':', 'h') : v.turno && v.turno !== 'Sem horário' ? v.turno : 'Sem horário');
const ordemHora = (a, b) => (a.hora || (a.turno === 'Tarde' ? '13:00' : a.turno === 'Manhã' ? '07:00' : '23:59')).localeCompare(b.hora || (b.turno === 'Tarde' ? '13:00' : b.turno === 'Manhã' ? '07:00' : '23:59'));

const estado = { modo: null, data: hoje(), obra: '', equipe: '' };

export async function telaAgenda(el) {
  if (!estado.modo) estado.modo = ehCelular() ? 'lista' : 'semana';
  const { emps, equipes } = await carregarListas();
  const nomeEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.nome]));
  const empPorNome = Object.fromEntries(emps.map((e) => [e.nome, e]));

  // período visível
  let de, ate;
  if (estado.modo === 'dia') { de = ate = estado.data; }
  else if (estado.modo === 'semana') { de = inicioSemana(estado.data); ate = somar(de, 6); }
  else if (estado.modo === 'doc') { const d = deIso(estado.data); de = iso(new Date(d.getFullYear(), d.getMonth(), 1)); ate = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
  else if (estado.modo === 'mes') { const d = deIso(estado.data); de = inicioSemana(iso(new Date(d.getFullYear(), d.getMonth(), 1))); ate = somar(inicioSemana(iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))), 6); }
  else { de = somar(estado.data, -1); ate = somar(estado.data, 30); }

  const visitas = await buscarTudo('visitas', '*, visita_equipes(equipe_id)', (q) => q.gte('data', de).lte('data', ate).order('data'));
  await completarVisitas(visitas);

  const filtradas = visitas.filter((v) => v.chamado
    && (!estado.obra || v.chamado.empreendimento === estado.obra)
    && (!estado.equipe || v.equipes.includes(Number(estado.equipe))));

  const titulo = estado.modo === 'dia' ? `${DIAS_LONGOS[deIso(de).getDay()]}, ${deIso(de).getDate()} de ${MESES[deIso(de).getMonth()]}`
    : estado.modo === 'semana' ? `${deIso(de).getDate()}/${deIso(de).getMonth() + 1} a ${deIso(ate).getDate()}/${deIso(ate).getMonth() + 1}`
    : estado.modo === 'mes' || estado.modo === 'doc' ? `${MESES[deIso(estado.data).getMonth()]} de ${deIso(estado.data).getFullYear()}`
    : 'Próximos atendimentos';

  el.innerHTML = `
  <section class="pagina pagina-cheia agenda">
    <div class="agenda-topo">
      <h1>${titulo}</h1>
      <div class="agenda-nav">
        <button class="btn" data-nav="-1" aria-label="Anterior">‹</button>
        <button class="btn" data-nav="0">Hoje</button>
        <button class="btn" data-nav="1" aria-label="Próximo">›</button>
      </div>
      <button class="btn btn-whats btn-compacto" id="ag-msg">💬 Mensagem do dia</button>
      <select id="ag-obra"><option value="">Todos os empreendimentos</option>${emps.map((e) => `<option ${estado.obra === e.nome ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
      <select id="ag-equipe"><option value="">Todas as equipes</option>${equipes.filter((e) => e.ativo && e.tipo === 'propria').concat(equipes.filter((e) => e.ativo && e.tipo !== 'propria')).map((e) => `<option value="${e.id}" ${String(estado.equipe) === String(e.id) ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
      <div class="legenda-agenda" ${estado.modo === 'doc' ? 'hidden' : ''}>${['pretendida', 'confirmada', 'falta_acabamento', 'concluida'].map((k) => `<span><i style="background:${STATUS_VISITA[k].fundo};border-left:4px solid ${STATUS_VISITA[k].cor};${STATUS_VISITA[k].nota ? `box-shadow: inset 0 -3px 0 ${STATUS_VISITA[k].nota}` : ''}"></i>${STATUS_VISITA[k].curto}</span>`).join('')}</div>

      <div class="segmentado">
        ${[['lista', 'Lista'], ['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês'], ['doc', 'Documento']].map(([k, n]) => `<button data-modo="${k}" class="${estado.modo === k ? 'ativo' : ''}">${n}</button>`).join('')}
      </div>
    </div>
    <div class="agenda-corpo ${estado.modo === 'doc' ? 'modo-doc' : ''}">
      <div id="ag-grade" class="agenda-grade agenda-${estado.modo}"></div>
      <aside id="ag-pendentes" class="agenda-pendentes"></aside>
    </div>
  </section>`;

  const recarregar = () => telaAgenda(el);
  let pendentes = [];
  const grade = el.querySelector('#ag-grade');

  // ---------- cartão de visita ----------
  const cartao = (v, compacto = false) => {
    const c = v.chamado; const s = STATUS_VISITA[v.status];
    const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join('/');
    const terceiro = v.equipes.some((id) => equipes.find((e) => e.id === id)?.tipo === 'terceiro');
    return `<div class="visita v-${v.status} ${terceiro ? 'v-terceiro' : ''}" draggable="${ehCelular() ? 'false' : 'true'}" data-visita="${v.id}"
      style="--fundo:${s.fundo};--borda:${s.cor};--texto-v:${s.texto}">
      <span class="v-topo"><b>${horaTxt(v)}</b> · ${esc(c.unidade)} ${esc(c.sigla)}</span>
      ${compacto ? '' : `<span class="v-desc">${esc(c.descricao)}</span>`}
      ${v.senha_fechadura && !compacto ? `<span class="v-senha">🔑 ${esc(v.senha_fechadura)}</span>` : ''}
      ${eq ? `<span class="v-eq">(${esc(eq)}${v.observacao && v.status === 'falta_acabamento' ? ` · <em>${esc(v.observacao)}</em>` : ''})</span>` : (v.observacao && !compacto ? `<span class="v-eq"><em>${esc(v.observacao)}</em></span>` : '')}
    </div>`;
  };

  // mesma ordem do modo documento (ordem manual; sem ordem, pelo horário)
  const doDia = (d) => filtradas.filter((v) => v.data === d).sort((a, b) => (a.ordem ?? 9999) - (b.ordem ?? 9999) || ordemHora(a, b));

  // ---------- modos ----------
  if (estado.modo === 'doc') {
    await desenharDoc(grade, { visitas: filtradas, de, ate, equipes, recarregar });
  } else if (estado.modo === 'semana' || estado.modo === 'mes') {
    const dias = [];
    for (let d = de; d <= ate; d = somar(d, 1)) dias.push(d);
    // semana: só segunda a sexta (sábado/domingo aparecem apenas se tiverem visita)
    if (estado.modo === 'semana') {
      const uteis = dias.filter((d) => { const w = deIso(d).getDay(); return (w !== 0 && w !== 6) || doDia(d).length; });
      dias.splice(0, dias.length, ...uteis);
      grade.style.gridTemplateColumns = `repeat(${dias.length}, minmax(0, 1fr))`;
    } else grade.style.gridTemplateColumns = '';
    const mesAtual = deIso(estado.data).getMonth();
    grade.innerHTML = (estado.modo === 'mes' ? DIAS.slice(1).concat(DIAS[0]).map((n) => `<div class="cab-dia">${n}</div>`).join('') : '') +
      dias.map((d) => {
        const dt = deIso(d);
        const vs = doDia(d);
        return `<div class="dia ${d === hoje() ? 'hoje' : ''} ${estado.modo === 'mes' && dt.getMonth() !== mesAtual ? 'fora' : ''} ${dt.getDay() === 0 || dt.getDay() === 6 ? 'fim-semana' : ''}" data-dia="${d}">
          <button class="dia-cab" data-abrir-dia="${d}">${estado.modo === 'semana' ? `${DIAS[dt.getDay()]} <b>${dt.getDate()}</b>` : `<b>${dt.getDate()}</b>`}</button>
          ${estado.modo === 'mes' && vs.length > 4 ? vs.slice(0, 3).map((v) => cartao(v, true)).join('') + `<button class="mais" data-abrir-dia="${d}">+${vs.length - 3}</button>` : vs.map((v) => cartao(v, estado.modo === 'mes')).join('')}
        </div>`;
      }).join('');
  } else if (estado.modo === 'dia') {
    const vs = doDia(de);
    const grupos = {};
    vs.forEach((v) => { const k = v.equipes.length ? v.equipes.map((id) => nomeEquipe[id]).join(' / ') : 'Sem equipe definida'; (grupos[k] = grupos[k] || []).push(v); });
    grade.innerHTML = Object.keys(grupos).length
      ? Object.entries(grupos).map(([k, lista]) => `<div class="coluna-equipe" data-dia="${de}"><h3>${esc(k)}</h3>${lista.map((v) => cartao(v)).join('')}</div>`).join('')
      : `<div class="dia vazio-dia" data-dia="${de}"><p class="vazio">Nenhuma visita neste dia. Arraste um atendimento da lista ao lado para agendar.</p></div>`;
  } else {
    // lista (celular): estilo Google Agenda
    const dias = [...new Set(filtradas.map((v) => v.data))].filter((d) => d >= hoje()).sort();
    grade.innerHTML = dias.length ? dias.map((d) => {
      const dt = deIso(d);
      return `<div class="lista-dia ${d === hoje() ? 'hoje' : ''}">
        <div class="lista-data"><span>${DIAS[dt.getDay()]}</span><b>${dt.getDate()}</b><small>${MESES[dt.getMonth()].slice(0, 3)}</small></div>
        <div class="lista-itens">${doDia(d).map((v) => {
          const c = v.chamado; const emp = empPorNome[c.empreendimento]; const s = STATUS_VISITA[v.status];
          const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join(' / ');
          const extra = [eq ? esc(eq) : '', c.cliente ? `${esc(c.cliente)}${c.telefone ? ` · <a href="tel:${esc(c.telefone)}" onclick="event.stopPropagation()">${esc(c.telefone)}</a>` : ''}` : '', v.senha_fechadura ? `🔑 ${esc(v.senha_fechadura)}` : ''].filter(Boolean).join(' · ');
          return `${'<div class="ia-espaco"></div>'.repeat(v.espaco_antes || 0)}<div class="item-agenda" data-visita="${v.id}" style="border-left-color:${s.cor}">
            <div class="ia-topo"><b>${horaTxt(v)} · ${esc(/^cond/i.test(c.unidade || '') ? 'Cond.' : c.unidade)} ${esc(c.sigla || '')}</b><span class="ia-st" style="color:${s.texto};background:${s.fundo}">${s.curto}</span></div>
            <div class="ia-desc">${esc(c.descricao)}</div>
            ${extra ? `<div class="ia-linha">${extra}</div>` : ''}
          </div>`;
        }).join('')}</div>
      </div>`;
    }).join('') : '<p class="vazio">Nenhuma visita agendada nos próximos 30 dias.</p>';
  }

  // ---------- abrir / arrastar ----------
  grade.querySelectorAll('[data-visita]').forEach((n) => n.addEventListener('click', () => {
    const v = visitas.find((x) => x.id === Number(n.dataset.visita));
    abrirVisita({ visita: v, chamado: v.chamado }, recarregar);
  }));
  grade.querySelectorAll('[data-abrir-dia]').forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation(); estado.data = b.dataset.abrirDia; estado.modo = 'dia'; recarregar();
  }));
  grade.querySelectorAll('.visita[draggable=true]').forEach((n) => n.addEventListener('dragstart', (ev) => {
    ev.dataTransfer.setData('text/plain', `visita:${n.dataset.visita}`);
  }));
  grade.querySelectorAll('[data-dia]').forEach((alvo) => {
    alvo.addEventListener('dragover', (ev) => { ev.preventDefault(); alvo.classList.add('alvo'); });
    alvo.addEventListener('dragleave', () => alvo.classList.remove('alvo'));
    alvo.addEventListener('drop', async (ev) => {
      ev.preventDefault(); alvo.classList.remove('alvo');
      const [tipo, id] = ev.dataTransfer.getData('text/plain').split(':');
      const dia = alvo.dataset.dia;
      if (tipo === 'visita') {
        try { await remarcar(Number(id), dia); aviso(`Remarcado para ${dia.slice(8, 10)}/${dia.slice(5, 7)}`); limparCache('chamados'); recarregar(); } catch (e) { aviso(e.message, 'erro'); }
      } else if (tipo === 'chamado') {
        const c = pendentes.find((x) => x.id === Number(id));
        abrirVisita({ chamado: c, data: dia }, recarregar);
      }
    });
  });

  // ---------- atendimentos a agendar ----------
  const lado = el.querySelector('#ag-pendentes');
  const [abertos, futuras] = await Promise.all([
    buscarTudo('v_chamados', 'id,codigo,status,empreendimento,sigla,unidade,descricao,terceiro', (q) => q.neq('status', 'concluido')),
    buscarTudo('visitas', 'chamado_id', (q) => q.gte('data', hoje()).neq('status', 'cancelada')),
  ]);
  const comVisita = new Set(futuras.map((v) => v.chamado_id));
  const posObra = Object.fromEntries(emps.map((e, i) => [e.nome, i]));
  pendentes = abertos.filter((c) => !comVisita.has(c.id))
    .sort((a, b) => (posObra[a.empreendimento] ?? 99) - (posObra[b.empreendimento] ?? 99) || ordemUnidade(a.unidade, b.unidade));
  lado.innerHTML = `
    <h3>A agendar <small class="suave">${pendentes.length}</small></h3>
    <input type="search" id="ag-busca" placeholder="Buscar…">
    <p class="dica">${ehCelular() ? 'Toque para agendar.' : 'Arraste para um dia, ou clique para agendar.'}</p>
    <div id="ag-lista-pend"></div>`;
  const desenharPend = () => {
    const b = semAcento(lado.querySelector('#ag-busca').value).trim();
    lado.querySelector('#ag-lista-pend').innerHTML = pendentes
      .filter((c) => !b || b.split(/\s+/).every((p) => semAcento(`${c.unidade} ${c.sigla} ${c.empreendimento} ${c.descricao}`).includes(p)))
      .map((c) => `<div class="pendente" draggable="${ehCelular() ? 'false' : 'true'}" data-chamado="${c.id}">
        <i style="background:${STATUS[c.status].cor}"></i><b>${esc(c.unidade)} ${esc(c.sigla)}</b><span>${esc(c.descricao)}</span>
      </div>`).join('') || '<p class="vazio">Tudo agendado.</p>';
    lado.querySelectorAll('.pendente').forEach((n) => {
      n.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/plain', `chamado:${n.dataset.chamado}`));
      n.addEventListener('click', () => abrirVisita({ chamado: pendentes.find((x) => x.id === Number(n.dataset.chamado)), data: estado.modo === 'dia' ? estado.data : '' }, recarregar));
    });
  };
  lado.querySelector('#ag-busca').addEventListener('input', desenharPend);
  desenharPend();

  // ---------- navegação ----------
  el.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => { estado.modo = b.dataset.modo; recarregar(); }));
  el.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.nav);
    if (n === 0) estado.data = hoje();
    else if (estado.modo === 'dia') estado.data = somar(estado.data, n);
    else if (estado.modo === 'semana' || estado.modo === 'lista') estado.data = somar(estado.data, 7 * n);
    else { const d = deIso(estado.data); estado.data = iso(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
    recarregar();
  }));
  el.querySelector('#ag-msg').addEventListener('click', () => abrirMensagem({
    data: estado.modo === 'dia' ? estado.data : '', equipe: estado.equipe,
  }));
  el.querySelector('#ag-obra').addEventListener('change', (ev) => { estado.obra = ev.target.value; recarregar(); });
  el.querySelector('#ag-equipe').addEventListener('change', (ev) => { estado.equipe = ev.target.value; recarregar(); });
}

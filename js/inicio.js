// Tela inicial: resumo do dia (atendimentos, agenda da semana, recentes, pendências)
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { buscarTudo, esc, dataBR, seloStatus, STATUS } from './util.js';
import { STATUS_VISITA } from './visita.js';
import { abrirChamado } from './chamado.js';
import { abrirVisita } from './visita.js';

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const unid = (u) => (/^cond/i.test(u || '') ? 'Condomínio' : u);
const horaTxt = (v) => (v.hora ? v.hora.slice(0, 5) : v.turno && v.turno !== 'Sem horário' ? v.turno : '—');
const ordemHora = (v) => v.hora || (v.turno === 'Manhã' ? '07:00' : v.turno === 'Tarde' ? '13:00' : '23:59');

const ICONES = {
  abertos: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.5 2.5L16 9.5"/>',
  agenda: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>',
  obra: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
};
const icone = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[k]}</svg>`;

let diaEscolhido = null;

export async function telaInicio(el) {
  const hoje = new Date();
  const hojeIso = iso(hoje);
  const seg = new Date(hoje); seg.setDate(hoje.getDate() - ((hoje.getDay() + 6) % 7));
  const dias = Array.from({ length: 7 }, (_, i) => { const d = new Date(seg); d.setDate(seg.getDate() + i); return iso(d); });
  const inicioMes = `${hojeIso.slice(0, 7)}-01`;

  const [{ equipes }, abertos, visitas, recentes, concluidosMes, semSolucao] = await Promise.all([
    carregarListas(),
    buscarTudo('v_chamados', 'id,codigo,status,empreendimento,sigla,unidade,descricao,data_recebimento', (q) => q.neq('status', 'concluido')),
    buscarTudo('visitas', '*, visita_equipes(equipe_id)', (q) => q.gte('data', dias[0]).lte('data', dias[6]).neq('status', 'cancelada')),
    db.from('v_chamados').select('id,codigo,status,empreendimento,sigla,unidade,descricao,data_recebimento,data_conclusao').order('id', { ascending: false }).limit(6).then((r) => r.data || []),
    db.from('chamados').select('id', { count: 'exact', head: true }).eq('status', 'concluido').gte('data_conclusao', inicioMes).then((r) => r.count || 0),
    db.from('chamados').select('id', { count: 'exact', head: true }).eq('status', 'concluido').is('solucao', null).or('importado_de.is.null,importado_de.eq."Pós Obra - Em aberto.xlsx"').then((r) => r.count || 0),
  ]);
  const nomeEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.nome]));
  const ids = [...new Set(visitas.map((v) => v.chamado_id))];
  const chVis = ids.length ? (await db.from('v_chamados').select('id,codigo,status,empreendimento,sigla,unidade,descricao').in('id', ids)).data || [] : [];
  const porId = Object.fromEntries(chVis.map((c) => [c.id, c]));
  visitas.forEach((v) => { v.chamado = porId[v.chamado_id]; v.equipes = (v.visita_equipes || []).map((x) => x.equipe_id); });

  const pendVisitas = visitas.filter((v) => v.status !== 'concluida').length;
  const obrasAbertas = new Set(abertos.map((c) => c.empreendimento)).size;
  const antigos = abertos.filter((c) => c.data_recebimento && (hoje - deIso(c.data_recebimento)) / 864e5 > 30).length;
  const porStatus = Object.keys(STATUS).filter((k) => k !== 'concluido').map((k) => [k, abertos.filter((c) => c.status === k).length]).filter(([, n]) => n);

  if (!diaEscolhido || !dias.includes(diaEscolhido)) diaEscolhido = dias.includes(hojeIso) ? hojeIso : dias[0];
  const h = hoje.getHours();
  const saudacao = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';

  el.innerHTML = `
  <section class="pagina inicio">
    <div class="inicio-topo">
      <div>
        <h1>${saudacao}, André!</h1>
        <p class="suave">Aqui está o resumo do pós-obra.</p>
      </div>
      <span class="data-hoje">${icone('agenda')} ${DIAS[hoje.getDay()]}, ${hoje.getDate()} de ${MESES[hoje.getMonth()]} de ${hoje.getFullYear()}</span>
    </div>

    <div class="cards-resumo">
      <a class="card-resumo" href="#/abertos"><span class="ic ic-laranja">${icone('abertos')}</span><b>${abertos.length}</b><span>Atendimentos em aberto</span><small>${antigos ? `${antigos} há mais de 30 dias` : 'nenhum há mais de 30 dias'}</small></a>
      <a class="card-resumo" href="#/historico"><span class="ic ic-verde">${icone('ok')}</span><b>${concluidosMes}</b><span>Concluídos em ${MESES[hoje.getMonth()]}</span><small>${semSolucao ? `${semSolucao} sem solução preenchida` : 'todos com solução'}</small></a>
      <a class="card-resumo" href="#/agenda"><span class="ic ic-azul">${icone('agenda')}</span><b>${pendVisitas}</b><span>Visitas esta semana</span><small>${visitas.length - pendVisitas} já concluídas</small></a>
      <a class="card-resumo" href="#/unidade"><span class="ic ic-roxo">${icone('obra')}</span><b>${obrasAbertas}</b><span>Obras com pendência</span><small>com atendimento em aberto</small></a>
    </div>

    <div class="inicio-grade">
      <div class="coluna">
      <div class="cartao">
        <div class="cartao-cab"><h2>Agenda da semana</h2><a href="#/agenda" class="ver">Ver agenda →</a></div>
        <div class="semana-tira">${dias.map((d) => {
          const dt = deIso(d); const n = visitas.filter((v) => v.data === d).length;
          return `<button class="dia-tira ${d === diaEscolhido ? 'escolhido' : ''} ${d === hojeIso ? 'hoje' : ''}" data-dia="${d}"><span>${DIAS[dt.getDay()]}</span><b>${dt.getDate()}</b><i class="${n ? 'tem' : ''}"></i></button>`;
        }).join('')}</div>
        <div id="ini-dia"></div>
      </div>
      <div class="cartao">
        <div class="cartao-cab"><h2>Em aberto por situação</h2><a href="#/abertos" class="ver">Abrir lista →</a></div>
        <div class="situacoes">${porStatus.map(([k, n]) => `<a href="#/abertos" class="situacao" style="--c:${STATUS[k].cor};--f:${STATUS[k].fundo === '#ffffff' ? '#f3f5f8' : STATUS[k].fundo};--t:${STATUS[k].texto}"><b>${n}</b><span>${STATUS[k].nome}</span></a>`).join('') || '<p class="vazio">Nenhum atendimento em aberto.</p>'}</div>
      </div>
      </div>

      <div class="cartao">
        <div class="cartao-cab"><h2>Atendimentos recentes</h2><a href="#/historico" class="ver">Ver todos →</a></div>
        <ul class="recentes">${recentes.map((c) => `
          <li data-ch="${c.id}">
            <span class="rec-cod">${esc(c.codigo.replace(/^PO-\d{4}-0*/, '#'))}</span>
            <span class="rec-txt"><b>${esc(unid(c.unidade))} ${esc(c.sigla)} – ${esc(c.descricao)}</b><small>${esc(c.empreendimento)} · ${dataBR(c.data_conclusao || c.data_recebimento)}</small></span>
            ${seloStatus(c.status)}
          </li>`).join('')}</ul>
      </div>
    </div>
  </section>`;

  const desenharDia = () => {
    const lista = visitas.filter((v) => v.data === diaEscolhido && v.chamado).sort((a, b) => ordemHora(a).localeCompare(ordemHora(b)));
    const dt = deIso(diaEscolhido);
    el.querySelector('#ini-dia').innerHTML = `<p class="dia-titulo">${DIAS_LONGOS[dt.getDay()]}, ${dataBR(diaEscolhido).slice(0, 5)}</p>` + (lista.length ? `<ul class="visitas-dia">${lista.map((v) => {
      const s = STATUS_VISITA[v.status]; const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join(' / ');
      return `<li data-v="${v.id}"><i style="background:${s.cor}"></i><span class="vd-hora">${horaTxt(v)}</span>
        <span class="vd-txt"><b>${esc(unid(v.chamado.unidade))} ${esc(v.chamado.sigla)}</b> – ${esc(v.chamado.descricao)}${eq ? `<small>${esc(eq)}</small>` : ''}</span>
        <span class="selo-visita" style="background:${s.fundo};color:${s.texto}">${s.curto}</span></li>`;
    }).join('')}</ul>` : '<p class="vazio">Nenhuma visita neste dia.</p>');
    el.querySelectorAll('[data-v]').forEach((li) => li.addEventListener('click', () => {
      const v = visitas.find((x) => x.id === Number(li.dataset.v));
      abrirVisita({ visita: v, chamado: v.chamado }, () => telaInicio(el));
    }));
  };
  desenharDia();
  el.querySelectorAll('[data-dia]').forEach((b) => b.addEventListener('click', () => {
    diaEscolhido = b.dataset.dia;
    el.querySelectorAll('[data-dia]').forEach((x) => x.classList.toggle('escolhido', x === b));
    desenharDia();
  }));
  el.querySelectorAll('[data-ch]').forEach((li) => li.addEventListener('click', () => abrirChamado(Number(li.dataset.ch), () => telaInicio(el))));
}

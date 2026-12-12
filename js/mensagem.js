// Etapa 5 – mensagem do dia para o grupo do WhatsApp (sem API: compartilhamento do aparelho)
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { conectarDrive, driveConectado, baixarArquivo } from './drive.js';
import { buscarTudo, esc, aviso, ehCelular } from './util.js';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const ordem = (v) => v.hora || (v.turno === 'Manhã' ? '07:00' : v.turno === 'Tarde' ? '13:00' : '23:59');
const horaTxt = (v) => (v.hora ? v.hora.slice(0, 5).replace(':', 'h') : v.turno && v.turno !== 'Sem horário' ? v.turno : 'Sem horário');
const unid = (u) => (/^cond/i.test(u || '') ? 'Condomínio' : u);
const tamanho = (b) => (!b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.round(b / 1024)} KB`);
const doVisita = (a, v) => a.visita_id === v.id || (a.chamado_id != null && a.chamado_id === v.chamado_id);
const LIMITE_MB = 60; // acima disso o WhatsApp costuma recusar o compartilhamento

/**
 * abrirMensagem({ data, equipe, visitaIds })
 *  - data: AAAA-MM-DD (padrão: amanhã depois das 12h, senão hoje)
 *  - equipe: id da equipe para filtrar (opcional)
 *  - visitaIds: limitar a essas visitas (ex.: aberta pela janela da visita)
 */
export async function abrirMensagem({ data = '', equipe = '', visitaIds = null } = {}) {
  const { equipes } = await carregarListas();
  const nomeEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.nome]));
  if (!data) { const d = new Date(); if (d.getHours() >= 12) d.setDate(d.getDate() + 1); data = iso(d); }

  const est = { data, equipe: String(equipe || ''), cliente: true, telefone: false, marcadas: null, anexosMarcados: new Set(), textoEditado: false };
  let visitas = [], anexos = [];

  const modal = document.createElement('div');
  modal.className = 'modal-fundo';
  modal.innerHTML = `
  <div class="modal modal-largo msg">
    <h2>Mensagem para o WhatsApp</h2>
    <div class="form-grade">
      <label>Dia<input type="date" id="m-data" value="${est.data}"></label>
      <label>Equipe<select id="m-equipe"><option value="">Todas as equipes</option>${
        equipes.filter((e) => e.ativo).sort((a, b) => (a.tipo === 'propria' ? 0 : 1) - (b.tipo === 'propria' ? 0 : 1) || a.nome.localeCompare(b.nome, 'pt'))
          .map((e) => `<option value="${e.id}" ${est.equipe === String(e.id) ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select></label>
    </div>
    <div class="msg-opcoes">
      <label class="opcao"><input type="checkbox" id="m-tel">Telefone do cliente</label>
    </div>
    <div class="msg-colunas">
      <div>
        <h3>Visitas</h3>
        <div id="m-visitas" class="msg-lista"></div>
        <h3>Fotos e vídeos</h3>
        <div id="m-anexos" class="msg-lista"></div>
      </div>
      <div>
        <h3>Texto <small class="suave">(pode editar)</small></h3>
        <textarea id="m-texto" rows="16"></textarea>
      </div>
    </div>
    <p class="suave" id="m-status"></p>
    <div class="modal-acoes modal-acoes-espalhadas">
      <button type="button" class="btn" data-acao="fechar">Fechar</button>
      <span>
        <button type="button" class="btn" data-acao="copiar">Copiar texto</button>
        ${ehCelular() ? '<button type="button" class="btn" data-acao="whats">Só o texto no WhatsApp</button>' : '<button type="button" class="btn" data-acao="web" title="Copia o texto, baixa as fotos/vídeos e abre o WhatsApp Web">WhatsApp Web</button>'}
        <button type="button" class="btn btn-primario" data-acao="compartilhar">Compartilhar</button>
      </span>
    </div>
  </div>`;
  document.body.appendChild(modal);
  const $ = (s) => modal.querySelector(s);
  const status = (t) => { $('#m-status').textContent = t; };
  const fechar = () => modal.remove();
  $('[data-acao=fechar]').addEventListener('click', fechar);
  modal.addEventListener('click', (ev) => { if (ev.target === modal) fechar(); });

  // ---------- dados ----------
  async function carregar() {
    status('Carregando…');
    let vs = await buscarTudo('visitas', '*, visita_equipes(equipe_id)', (q) => q.eq('data', est.data).not('status', 'in', '(cancelada,concluida)'));
    if (visitaIds) vs = vs.filter((v) => visitaIds.includes(v.id));
    vs.forEach((v) => { v.equipes = (v.visita_equipes || []).map((x) => x.equipe_id); });
    if (est.equipe) vs = vs.filter((v) => v.equipes.includes(Number(est.equipe)));
    const { completarVisitas } = await import('./visita.js');
    await completarVisitas(vs);
    const ids = [...new Set(vs.map((v) => v.chamado_id).filter(Boolean))];
    const vids = vs.map((v) => v.id);
    const filtroAn = [ids.length ? `chamado_id.in.(${ids.join(',')})` : '', vids.length ? `visita_id.in.(${vids.join(',')})` : ''].filter(Boolean).join(',');
    const an = filtroAn ? await db.from('anexos').select('id,chamado_id,visita_id,tipo,nome,drive_file_id,tamanho_bytes,fase').or(filtroAn).is('excluido_em', null).neq('fase', 'conclusao').order('criado_em') : { data: [] };
    visitas = vs.filter((v) => v.chamado).sort((a, b) => (a.ordem ?? 9999) - (b.ordem ?? 9999) || ordem(a).localeCompare(ordem(b)));
    anexos = (an.data || []).filter((a) => a.tipo === 'foto' || a.tipo === 'video');
    est.marcadas = new Set(visitas.map((v) => v.id));
    // fotos marcadas por padrão; vídeos só se forem pequenos
    est.anexosMarcados = new Set(anexos.filter((a) => a.tipo === 'foto' || (a.tamanho_bytes || 0) < 16 * 1048576).map((a) => a.id));
    est.textoEditado = false;
    desenhar();
    status('');
  }

  // ---------- texto ----------
  function montarTexto() {
    const dt = deIso(est.data);
    const sel = visitas.filter((v) => est.marcadas.has(v.id));
    const diaNome = DIAS[dt.getDay()].charAt(0).toUpperCase() + DIAS[dt.getDay()].slice(1);
    const titulo = `*${est.data.slice(8, 10)}/${est.data.slice(5, 7)}/${est.data.slice(0, 4)} (${diaNome})*${est.equipe ? ` – ${nomeEquipe[est.equipe]}` : ''}`;
    if (!sel.length) return `${titulo}\n\nSem visitas.`;
    const blocos = sel.map((v) => {
      const c = v.chamado;
      const linhas = [`*${horaTxt(v)} – ${`${unid(c.unidade)} ${c.sigla}`.trim()}*`, c.descricao].filter(Boolean);
      if (v.senha_fechadura) linhas.push(`Senha: ${v.senha_fechadura}`);
      const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join(' / ');
      if (eq && !est.equipe) linhas.push(`Equipe: ${eq}`);
      if (est.telefone && c.telefone) linhas.push(`Tel.: ${c.telefone}${c.cliente ? ` (${c.cliente})` : ''}`);
      if (v.observacao) linhas.push(`Obs.: ${v.observacao}`);
      const n = anexos.filter((a) => doVisita(a, v) && est.anexosMarcados.has(a.id)).length;
      if (n) linhas.push(`Arquivos: ${n} (${`${unid(c.unidade)} ${c.sigla}`.trim()})`);
      return '\n'.repeat(v.espaco_antes || 0) + linhas.join('\n');
    });
    return `${titulo}\n\n${blocos.join('\n\n')}`;
  }

  function desenhar() {
    $('#m-visitas').innerHTML = visitas.length ? visitas.map((v) => `
      <label class="opcao msg-item"><input type="checkbox" data-v="${v.id}" ${est.marcadas.has(v.id) ? 'checked' : ''}>
        <span><b>${horaTxt(v)} · ${esc(unid(v.chamado.unidade))} ${esc(v.chamado.sigla)}</b> ${esc(v.chamado.descricao)}</span></label>`).join('')
      : '<p class="vazio">Nenhuma visita neste dia.</p>';
    const visiveis = anexos.filter((a) => visitas.some((v) => est.marcadas.has(v.id) && doVisita(a, v)));
    $('#m-anexos').innerHTML = visiveis.length ? visiveis.map((a) => {
      const c = visitas.find((v) => doVisita(a, v)).chamado;
      return `<label class="opcao msg-item"><input type="checkbox" data-a="${a.id}" ${est.anexosMarcados.has(a.id) ? 'checked' : ''}>
        <span>${a.tipo === 'video' ? '🎬' : '📷'} ${esc(unid(c.unidade))} ${esc(c.sigla)} · ${esc(a.nome)} <small class="suave">${tamanho(a.tamanho_bytes)}</small></span></label>`;
    }).join('') : '<p class="vazio">Nenhum arquivo nesses atendimentos.</p>';
    if (!est.textoEditado) $('#m-texto').value = montarTexto();
    modal.querySelectorAll('[data-v]').forEach((i) => i.addEventListener('change', () => { i.checked ? est.marcadas.add(+i.dataset.v) : est.marcadas.delete(+i.dataset.v); desenhar(); }));
    modal.querySelectorAll('[data-a]').forEach((i) => i.addEventListener('change', () => { i.checked ? est.anexosMarcados.add(+i.dataset.a) : est.anexosMarcados.delete(+i.dataset.a); desenhar(); }));
  }

  // ---------- arquivos ----------
  async function arquivosEscolhidos() {
    const lista = anexos.filter((a) => est.anexosMarcados.has(a.id) && visitas.some((v) => est.marcadas.has(v.id) && doVisita(a, v)));
    if (!lista.length) return [];
    const total = lista.reduce((s, a) => s + (a.tamanho_bytes || 0), 0);
    if (total > LIMITE_MB * 1048576 && !confirm(`Os arquivos somam ${tamanho(total)}. O WhatsApp pode recusar. Continuar mesmo assim?`)) return null;
    if (!driveConectado()) await conectarDrive();
    const cont = {};
    const files = [];
    for (const [i, a] of lista.entries()) {
      status(`Baixando arquivo ${i + 1} de ${lista.length} do Drive…`);
      const c = visitas.find((v) => doVisita(a, v)).chamado;
      const base = `${unid(c.unidade)} ${c.sigla}`;
      cont[base] = (cont[base] || 0) + 1;
      const blob = await baixarArquivo(a.drive_file_id);
      const ext = (a.nome.match(/\.\w+$/) || [a.tipo === 'video' ? '.mp4' : '.jpg'])[0];
      files.push(new File([blob], `${base} - ${cont[base]}${ext}`, { type: blob.type || (a.tipo === 'video' ? 'video/mp4' : 'image/jpeg') }));
    }
    status('');
    return files;
  }

  // ---------- ações ----------
  $('#m-data').addEventListener('change', (ev) => { if (ev.target.value) { est.data = ev.target.value; carregar(); } });
  $('#m-equipe').addEventListener('change', (ev) => { est.equipe = ev.target.value; carregar(); });
  $('#m-tel').addEventListener('change', (ev) => { est.telefone = ev.target.checked; desenhar(); });
  $('#m-texto').addEventListener('input', () => { est.textoEditado = true; });

  const copiar = async () => {
    try { await navigator.clipboard.writeText($('#m-texto').value); aviso('Texto copiado'); }
    catch { $('#m-texto').select(); document.execCommand('copy'); aviso('Texto copiado'); }
  };
  $('[data-acao=copiar]').addEventListener('click', copiar);
  $('[data-acao=whats]')?.addEventListener('click', () => {
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent($('#m-texto').value)}`, '_blank');
  });
  // PC com WhatsApp Web: o navegador não deixa mandar arquivos direto para o site,
  // então copiamos o texto, baixamos os arquivos e abrimos o WhatsApp Web.
  $('[data-acao=web]')?.addEventListener('click', async () => {
    try {
      const files = await arquivosEscolhidos();
      if (files === null) return;
      await copiar();
      for (const f of files) {
        const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
        await new Promise((r) => setTimeout(r, 400));
      }
      window.open('https://web.whatsapp.com/', 'whatsapp');
      status(files.length
        ? `Texto copiado e ${files.length} arquivo(s) baixado(s). No WhatsApp Web: abra o grupo, arraste os arquivos da pasta Downloads para a conversa e cole o texto (Ctrl+V) na legenda.`
        : 'Texto copiado. No WhatsApp Web, abra o grupo e cole (Ctrl+V).');
    } catch (e) { status(''); aviso(e.message, 'erro'); }
  });
  $('[data-acao=compartilhar]').addEventListener('click', async () => {
    const text = $('#m-texto').value;
    try {
      const files = await arquivosEscolhidos();
      if (files === null) return;
      if (files.length && navigator.canShare?.({ files })) {
        // O WhatsApp usa o texto como legenda; copiamos também, para colar se ele não aparecer.
        try { await navigator.clipboard.writeText(text); } catch { /* sem permissão */ }
        await navigator.share({ text, files });
      } else if (navigator.share && !files.length) {
        await navigator.share({ text });
      } else {
        aviso('Este computador não compartilha arquivos por aqui. Use o botão "WhatsApp Web".', 'erro');
      }
    } catch (e) {
      status('');
      if (e.name !== 'AbortError') aviso(e.message, 'erro');
    }
  });

  await carregar();
}

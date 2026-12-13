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
const LIMITE_MB = 60;
// O tipo do arquivo precisa ser de imagem/vídeo para o celular aceitar compartilhar.
// O Drive às vezes devolve "application/octet-stream"; então o tipo vem da extensão.
const MIMES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', webm: 'video/webm' };
function tipoMime(a, blob) {
  const ext = (a.nome?.match(/\.(\w+)$/)?.[1] || '').toLowerCase();
  if (MIMES[ext]) return MIMES[ext];
  if (/^(image|video)\//.test(blob.type)) return blob.type;
  return a.tipo === 'video' ? 'video/mp4' : 'image/jpeg';
} // acima disso o WhatsApp costuma recusar o compartilhamento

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
      <label class="opcao opcao-branca"><input type="checkbox" id="m-tel">Telefone do cliente</label>
      <label class="opcao opcao-branca"><input type="checkbox" data-lado="propria">Equipe própria</label>
      <label class="opcao opcao-branca"><input type="checkbox" data-lado="terceiro">Equipe terceirizada</label>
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
        <div id="m-texto" class="msg-editor" contenteditable="true" spellcheck="false"></div>
      </div>
    </div>
    <p class="suave" id="m-status"></p>
    <div class="modal-acoes modal-acoes-espalhadas">
      <button type="button" class="btn" data-acao="fechar">Fechar</button>
      <span>
        <button type="button" class="btn" data-acao="copiar">Copiar texto</button>
        ${ehCelular() ? '<button type="button" class="btn" data-acao="whats">Só o texto no WhatsApp</button>' : '<button type="button" class="btn" data-acao="web" title="Copia o texto, baixa as fotos/vídeos e abre o WhatsApp Web">WhatsApp Web</button>'}
        <button type="button" class="btn" data-acao="compartilhar">Compartilhar tudo junto</button>
        <button type="button" class="btn btn-primario" data-acao="passos">Enviar visita por visita</button>
      </span>
    </div>
  </div>`;
  document.body.appendChild(modal);
  const $ = (s) => modal.querySelector(s);
  const status = (t) => { $('#m-status').textContent = t; };
  const tipoEquipe = Object.fromEntries(equipes.map((e) => [e.id, e.tipo]));
  const ladoDe = (v) => (v.equipes.some((id) => tipoEquipe[id] === 'terceiro') ? 'terceiro' : 'propria');
  // Editor do texto: mostra *negrito* e _itálico_ formatados; por dentro continua sendo o texto do WhatsApp
  const paraHtml = (t) => esc(t).split('\n').map((l) => l
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,])/g, '$1<i>$2</i>') || '<br>')
    .map((l) => `<div>${l}</div>`).join('');
  function paraTexto(el) {
    const linhas = [];
    let atual = '';
    const anda = (n, neg, ita) => {
      for (const f of n.childNodes) {
        if (f.nodeType === 3) atual += f.nodeValue.replace(/\u00a0/g, ' ');
        else if (f.nodeName === 'BR') { linhas.push(atual); atual = ''; }
        else if (f.nodeName === 'DIV' || f.nodeName === 'P') {
          if (atual) { linhas.push(atual); atual = ''; }
          anda(f, neg, ita);
          if (f.lastChild?.nodeName !== 'BR') { linhas.push(atual); atual = ''; }
        } else {
          const b = !neg && (f.nodeName === 'B' || f.nodeName === 'STRONG');
          const i = !ita && (f.nodeName === 'I' || f.nodeName === 'EM');
          const ini = atual.length; anda(f, neg || b, ita || i);
          const dentro = atual.slice(ini).trim();
          if (dentro && (b || i)) { const m = b ? '*' : '_'; atual = atual.slice(0, ini) + atual.slice(ini).replace(dentro, m + dentro + m); }
        }
      }
    };
    anda(el, false, false);
    if (atual) linhas.push(atual);
    return linhas.join('\n').replace(/\n+$/, '');
  }
  function prepararEditor() {
    const ed = $('#m-texto');
    if (!ed || ed._pronto) return;
    ed._pronto = true;
    Object.defineProperty(ed, 'value', { get: () => paraTexto(ed), set: (t) => { ed.innerHTML = paraHtml(t); } });
    ed.addEventListener('input', () => { est.textoEditado = true; });
    ed.addEventListener('paste', (ev) => { ev.preventDefault(); document.execCommand('insertText', false, ev.clipboardData.getData('text/plain')); });
  }
  prepararEditor();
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
    restaurarColunas();
    desenhar();
    status('');
  }

  // ---------- texto ----------
  function tituloDia() {
    const dt = deIso(est.data);
    const diaNome = DIAS[dt.getDay()].charAt(0).toUpperCase() + DIAS[dt.getDay()].slice(1);
    return `*${est.data.slice(8, 10)}/${est.data.slice(5, 7)}/${est.data.slice(0, 4)} (${diaNome})*${est.equipe ? ` – ${nomeEquipe[est.equipe]}` : ''}`;
  }
  // Uma linha por visita, como no modo documento: *HHhMM – UNID SIGLA* – descrição senha# (Equipe)
  function blocoVisita(v) {
    const c = v.chamado;
    const eq = v.equipes.map((id) => nomeEquipe[id]).filter(Boolean).join('/');
    let t = `*${horaTxt(v)} – ${`${unid(c.unidade)} ${c.sigla}`.trim()}*`;
    if (c.descricao) t += ` – ${c.descricao}`;
    if (v.senha_fechadura) t += ` ${v.senha_fechadura}`;
    if (eq && !est.equipe) t += ` (${eq})`;
    if (v.observacao) t += ` _${v.observacao}_`;
    if (est.telefone && c.telefone) t += ` – Tel. ${c.telefone}${c.cliente ? ` (${c.cliente})` : ''}`;
    return t;
  }
  const anexosDa = (v) => anexos.filter((a) => doVisita(a, v) && est.anexosMarcados.has(a.id) && visitas.find((x) => doVisita(a, x)) === v);
  function montarTexto() {
    const sel = visitas.filter((v) => est.marcadas.has(v.id));
    const titulo = tituloDia();
    if (!sel.length) return `${titulo}\n\nSem visitas.`;
    const blocos = sel.map((v) => '\n'.repeat(v.espaco_antes || 0) + blocoVisita(v));
    return `${titulo}\n\n${blocos.join('\n')}`;
  }

  const htmlColunas = modal.querySelector('.msg-colunas').innerHTML;
  function restaurarColunas() {
    const c = modal.querySelector('.msg-colunas');
    if (c.classList.contains('msg-passos-ativo')) { c.classList.remove('msg-passos-ativo'); c.innerHTML = htmlColunas; prepararEditor(); }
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
    if (!est.textoEditado && $('#m-texto')) $('#m-texto').value = montarTexto();
    modal.querySelectorAll('[data-lado]').forEach((i) => {
      const doLado = visitas.filter((v) => ladoDe(v) === i.dataset.lado);
      const marc = doLado.filter((v) => est.marcadas.has(v.id)).length;
      i.disabled = !doLado.length;
      i.checked = doLado.length > 0 && marc === doLado.length;
      i.indeterminate = marc > 0 && marc < doLado.length;
      i.onchange = () => { doLado.forEach((v) => (i.checked ? est.marcadas.add(v.id) : est.marcadas.delete(v.id))); desenhar(); };
    });
    modal.querySelectorAll('[data-v]').forEach((i) => i.addEventListener('change', () => { i.checked ? est.marcadas.add(+i.dataset.v) : est.marcadas.delete(+i.dataset.v); desenhar(); }));
    modal.querySelectorAll('[data-a]').forEach((i) => i.addEventListener('change', () => { i.checked ? est.anexosMarcados.add(+i.dataset.a) : est.anexosMarcados.delete(+i.dataset.a); desenhar(); }));
  }

  // ---------- arquivos ----------
  // Os arquivos são baixados do Drive ANTES de compartilhar: o celular só abre o
  // compartilhamento se ele acontecer logo depois do toque.
  const cache = new Map(); // id do anexo -> File
  const nomeDe = (a) => {
    const v = visitas.find((x) => doVisita(a, x));
    const base = `${unid(v.chamado.unidade)} ${v.chamado.sigla}`.trim() || 'Agenda';
    const doMesmo = anexos.filter((x) => visitas.find((y) => doVisita(x, y)) === v);
    const ext = (a.nome?.match(/\.\w+$/) || [a.tipo === 'video' ? '.mp4' : '.jpg'])[0];
    return `${base} - ${doMesmo.indexOf(a) + 1}${ext}`;
  };
  const escolhidos = () => anexos.filter((a) => est.anexosMarcados.has(a.id) && visitas.some((v) => est.marcadas.has(v.id) && doVisita(a, v)));
  async function baixarTodos(lista = escolhidos()) {
    const faltam = lista.filter((a) => !cache.has(a.id));
    if (!faltam.length) return true;
    if (!driveConectado()) await conectarDrive();
    for (const [i, a] of faltam.entries()) {
      status(`Preparando arquivo ${i + 1} de ${faltam.length} (baixando do Drive)…`);
      const blob = await baixarArquivo(a.drive_file_id);
      cache.set(a.id, new File([blob], nomeDe(a), { type: tipoMime(a, blob) }));
    }
    status('');
    return false; // baixou agora: precisa de um novo toque para compartilhar
  }
  const arquivosDe = (lista) => lista.map((a) => cache.get(a.id)).filter(Boolean);
  const podeArquivos = (files) => files.length && navigator.canShare?.({ files });
  async function arquivosEscolhidos() {
    const lista = escolhidos();
    const total = lista.reduce((s2, a) => s2 + (a.tamanho_bytes || 0), 0);
    if (total > LIMITE_MB * 1048576 && !confirm(`Os arquivos somam ${tamanho(total)}. O WhatsApp pode recusar. Continuar mesmo assim?`)) return null;
    await baixarTodos(lista);
    return arquivosDe(lista);
  }

  // ---------- envio visita por visita ----------
  async function abrirPassos() {
    try { await baixarTodos(); } catch (e) { status(''); aviso(e.message, 'erro'); return; }
    const sel = visitas.filter((v) => est.marcadas.has(v.id));
    const podeCompartilhar = podeArquivos(arquivosDe(escolhidos()).slice(0, 1));
    const celularOuApp = ehCelular();
    // 1º: a mensagem inteira (texto do dia); depois, só as visitas com fotos/vídeos, cada uma com a sua legenda
    const passos = [{ id: 'cab', titulo: 'Mensagem do dia (texto completo)', texto: $('#m-texto')?.value || montarTexto(), files: [] },
      ...sel.map((v) => ({ id: v.id, titulo: `${horaTxt(v)} · ${unid(v.chamado.unidade)} ${v.chamado.sigla}`, texto: blocoVisita(v), files: arquivosDe(anexosDa(v)) }))
        .filter((p2) => p2.files.length)];
    let legendaPendente = null;
    const aoVoltar = () => {
      if (!legendaPendente || !document.hasFocus()) return;
      const t = legendaPendente; legendaPendente = null;
      navigator.clipboard.writeText(t).then(() => aviso('Legenda copiada – volte ao WhatsApp e cole (Ctrl+V) no campo da legenda.')).catch(() => {});
    };
    window.addEventListener('focus', aoVoltar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(aoVoltar, 150); });
    const caixa = $('.msg-colunas');
    caixa.classList.add('msg-passos-ativo');
    caixa.innerHTML = `<div class="msg-passos">
      <p class="dica">${celularOuApp
        ? 'Toque em <b>Enviar</b> de cada linha, em ordem: primeiro vai o texto completo do dia; depois as fotos/vídeos de cada visita, com a legenda daquela visita. Escolha o WhatsApp e o grupo e volte aqui para a próxima.'
        : `Com o <b>WhatsApp Web</b> aberto no grupo, faça em ordem: <b>Copiar texto</b> e cole na conversa (Ctrl+V). Em cada visita, <b>arraste</b> a miniatura da foto/vídeo para dentro da conversa (ou clique na foto para copiar e cole com Ctrl+V); a legenda já fica copiada para colar.${podeCompartilhar ? ' Se tiver o <b>WhatsApp para Windows</b> instalado, use <b>Compartilhar</b>, que manda tudo de uma vez como no celular.' : ''}`}</p>
      ${passos.map((p2, i) => `<div class="passo" data-passo="${i}">
        <span class="passo-num">${i === 0 ? '📅' : i}</span>
        <span class="passo-txt"><b>${esc(p2.titulo)}</b><small>${i === 0 ? `${sel.length} visita(s)` : esc(p2.texto.split('\n')[1] || '')}${p2.files.length ? ` · ${p2.files.length} arquivo(s)` : ''}</small></span>
        <span class="passo-acoes">${celularOuApp
          ? '<button class="btn btn-primario btn-compacto" data-enviar>Enviar</button>'
          : `<button class="btn btn-compacto" data-copiar>${i === 0 ? 'Copiar texto' : 'Copiar legenda'}</button>${podeCompartilhar && i > 0 ? '<button class="btn btn-compacto" data-enviar>Compartilhar</button>' : ''}`}</span>
        ${!celularOuApp && p2.files.length ? `<span class="passo-midias">${p2.files.map((f, k) => `<span class="midia" draggable="true" data-arq="${k}" title="${f.type.startsWith('image') ? 'Arraste para a conversa ou clique para copiar' : 'Clique para baixar e arraste do ícone de downloads do Chrome'}">${f.type.startsWith('image') ? `<img src="${URL.createObjectURL(f)}" alt="">` : '<span class="midia-video">▶ vídeo</span>'}</span>`).join('')}</span>` : ''}
      </div>`).join('')}
      <div class="passos-rodape"><button class="btn btn-leve btn-compacto" data-acao="voltar">← Voltar ao texto</button>${celularOuApp ? '' : '<button class="btn btn-compacto" data-acao="abrir-web">Abrir o WhatsApp Web</button>'}</div>
    </div>`;
    caixa.querySelector('[data-acao=voltar]').addEventListener('click', () => { restaurarColunas(); desenhar(); });
    const feito = (el) => el.classList.add('feito');
    caixa.querySelectorAll('.passo').forEach((el) => {
      const p2 = passos[Number(el.dataset.passo)];
      el.querySelector('[data-enviar]')?.addEventListener('click', async () => {
        try {
          if (p2.files.length && podeArquivos(p2.files)) {
            try { await navigator.clipboard.writeText(p2.texto); } catch { /* sem permissão */ }
            await navigator.share({ files: p2.files, text: p2.texto });
          } else if (p2.files.length) {
            aviso(`O aparelho recusou compartilhar estes arquivos (${p2.files.map((f) => f.type || 'sem tipo').join(', ')}). Me avise com esta mensagem.`, 'erro');
            return;
          } else await navigator.share({ text: p2.texto });
          feito(el);
        } catch (e) { if (e.name !== 'AbortError') aviso(e.message, 'erro'); }
      });
      el.querySelector('[data-copiar]')?.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(p2.texto); aviso('Texto copiado – cole na conversa (Ctrl+V)'); } catch (e) { aviso(e.message, 'erro'); }
        if (!p2.files.length) feito(el);
      });
      // arrastar a miniatura direto para o WhatsApp Web (sem baixar para uma pasta)
      el.querySelectorAll('.midia').forEach((m) => {
        const f = p2.files[Number(m.dataset.arq)];
        m.addEventListener('dragstart', (ev) => {
          try { ev.dataTransfer.items.add(f); } catch { /* navegador sem suporte */ }
          ev.dataTransfer.setData('DownloadURL', `${f.type}:${f.name}:${URL.createObjectURL(f)}`);
          ev.dataTransfer.effectAllowed = 'copy';
          navigator.clipboard.writeText(p2.texto).catch(() => {});
        });
        m.addEventListener('dragend', () => { m.classList.add('enviada'); if ([...el.querySelectorAll('.midia')].every((x) => x.classList.contains('enviada'))) feito(el); });
        m.addEventListener('click', async () => {
          if (!f.type.startsWith('image')) {
            // o navegador não deixa entregar vídeo direto ao WhatsApp Web: baixa e você arrasta do ícone de downloads do Chrome
            const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
            m.classList.add('enviada');
            legendaPendente = p2.texto;
            aviso('Vídeo baixado. Clique no ícone de downloads do Chrome (canto superior direito) e arraste o vídeo para a conversa. Ao voltar para esta aba, a legenda fica copiada.');
            return;
          }
          try {
            const bmp = await createImageBitmap(f);
            const cv = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
            cv.getContext('2d').drawImage(bmp, 0, 0);
            const png = await new Promise((r) => cv.toBlob(r, 'image/png'));
            // foto + legenda no mesmo "copiar": se o WhatsApp não usar o texto, a legenda é copiada sozinha quando você voltar para esta aba
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png, 'text/plain': new Blob([p2.texto], { type: 'text/plain' }) })]);
            m.classList.add('enviada');
            legendaPendente = p2.texto;
            aviso('Foto copiada – cole na conversa (Ctrl+V). Ao voltar para esta aba, a legenda já fica copiada.');
          } catch (e) { aviso(`Não copiou a foto: ${e.message}`, 'erro'); }
        });
      });
      el.querySelector('[data-baixar]')?.addEventListener('click', async () => {
        for (const f of p2.files) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); await new Promise((r) => setTimeout(r, 350)); }
        aviso(`${p2.files.length} arquivo(s) em Downloads – arraste para a conversa`); feito(el);
      });
    });
    caixa.querySelector('[data-acao=abrir-web]')?.addEventListener('click', () => window.open('https://web.whatsapp.com/', 'whatsapp'));
  }

  // ---------- ações ----------
  $('#m-data').addEventListener('change', (ev) => { if (ev.target.value) { est.data = ev.target.value; carregar(); } });
  $('#m-equipe').addEventListener('change', (ev) => { est.equipe = ev.target.value; carregar(); });
  $('#m-tel').addEventListener('change', (ev) => { est.telefone = ev.target.checked; desenhar(); });

  const textoAtual = () => $('#m-texto')?.value ?? montarTexto();
  const copiar = async () => {
    try { await navigator.clipboard.writeText(textoAtual()); aviso('Texto copiado'); }
    catch {
      const t = Object.assign(document.createElement('textarea'), { value: textoAtual() });
      document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); aviso('Texto copiado');
    }
  };
  $('[data-acao=copiar]').addEventListener('click', copiar);
  $('[data-acao=passos]').addEventListener('click', abrirPassos);
  $('[data-acao=whats]')?.addEventListener('click', () => {
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(textoAtual())}`, '_blank');
  });
  // PC com WhatsApp Web: o navegador não deixa mandar arquivos direto para o site,
  // então copiamos o texto, baixamos os arquivos e abrimos o WhatsApp Web.
  // PC com WhatsApp Web: copia o texto, abre o WhatsApp Web e mostra as miniaturas para arrastar (sem baixar nada)
  $('[data-acao=web]')?.addEventListener('click', async () => {
    try {
      await copiar();
      window.open('https://web.whatsapp.com/', 'whatsapp');
      if (!$('.msg-colunas')?.classList.contains('msg-passos-ativo')) await abrirPassos();
    } catch (e) { status(''); aviso(e.message, 'erro'); }
  });
  $('[data-acao=compartilhar]').addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    const text = textoAtual();
    try {
      const lista = escolhidos();
      const prontos = await baixarTodos(lista);
      if (!prontos) { botao.textContent = 'Arquivos prontos – toque para compartilhar'; botao.classList.add('btn-primario'); return; }
      const files = arquivosDe(lista);
      if (files.length && podeArquivos(files)) {
        try { await navigator.clipboard.writeText(text); } catch { /* sem permissão */ }
        await navigator.share({ files, text });
      } else if (navigator.share && !files.length) {
        await navigator.share({ text });
      } else {
        aviso(`O aparelho recusou compartilhar os arquivos (${files.map((f) => f.type || 'sem tipo').join(', ')}). Use "Enviar visita por visita".`, 'erro');
      }
    } catch (e) {
      status('');
      if (e.name !== 'AbortError') aviso(e.message, 'erro');
    }
  });

  await carregar();
}

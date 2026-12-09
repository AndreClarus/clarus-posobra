// Arquivos e texto recebidos pelo "Compartilhar" do WhatsApp (Android) ou colados/arrastados no computador
import { buscarTudo, esc, dataBR, semAcento, aviso, STATUS } from './util.js';
import { driveConectado, conectarDrive, enviarAnexos } from './drive.js';

// ---------- caixa de entrada (IndexedDB, a mesma usada pelo service worker) ----------
function abrirBanco() {
  return new Promise((ok, erro) => {
    const req = indexedDB.open('posobra', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('recebidos');
    req.onerror = () => erro(req.error);
    req.onsuccess = () => ok(req.result);
  });
}
export async function lerRecebido() {
  const banco = await abrirBanco();
  return new Promise((ok) => {
    const r = banco.transaction('recebidos').objectStore('recebidos').get('ultimo');
    r.onsuccess = () => ok(r.result || null);
    r.onerror = () => ok(null);
  });
}
export async function limparRecebido() {
  const banco = await abrirBanco();
  banco.transaction('recebidos', 'readwrite').objectStore('recebidos').delete('ultimo');
}

// Pacote pendente para a tela de novo atendimento
let pendente = null;
export const pegarPendente = () => { const p = pendente; pendente = null; return p; };

// ---------- tela "Recebido do WhatsApp" ----------
export async function telaRecebido(el) {
  const item = await lerRecebido();
  if (!item || (!item.texto && !item.arquivos?.length)) {
    el.innerHTML = `<section class="pagina pagina-estreita"><h1>Recebido do WhatsApp</h1>
      <p class="vazio">Nada recebido. No WhatsApp, segure a mensagem ou a foto, toque em <b>Compartilhar</b> e escolha <b>Pós-Obra</b>.</p></section>`;
    return;
  }
  const qtdFotos = item.arquivos.filter((f) => f.type.startsWith('image/')).length;
  const qtdVideos = item.arquivos.length - qtdFotos;
  el.innerHTML = `
  <section class="pagina pagina-estreita">
    <h1>Recebido do WhatsApp</h1>
    <div class="cartao">
      ${item.texto ? `<p class="recebido-texto">${esc(item.texto)}</p>` : ''}
      <div class="anexos" id="r-miniaturas"></div>
      <p class="suave">${qtdFotos} foto(s) · ${qtdVideos} vídeo(s)</p>
    </div>
    <div class="painel-acoes">
      <button class="btn btn-primario" id="r-novo">Criar novo atendimento</button>
      <button class="btn" id="r-descartar">Descartar</button>
    </div>
    <h2 class="subtitulo">Ou anexar a um atendimento em aberto</h2>
    <input id="r-busca" type="search" placeholder="Buscar unidade, obra, problema…" class="campo-largo">
    <div id="r-lista" class="lista-escolha"><p class="carregando">Carregando…</p></div>
    <p id="r-progresso" class="suave"></p>
  </section>`;

  el.querySelector('#r-miniaturas').innerHTML = item.arquivos.map((f) =>
    f.type.startsWith('image/') ? `<span class="anexo"><img src="${URL.createObjectURL(f)}" alt=""></span>` : '<span class="anexo"><span class="anexo-video">▶ vídeo</span></span>').join('');

  el.querySelector('#r-novo').addEventListener('click', () => {
    pendente = { texto: item.texto, arquivos: item.arquivos };
    limparRecebido();
    location.hash = '#/novo';
  });
  el.querySelector('#r-descartar').addEventListener('click', async () => { await limparRecebido(); location.hash = '#/abertos'; });

  const abertos = await buscarTudo('v_chamados', 'id,codigo,status,empreendimento,sigla,unidade,descricao,data_recebimento', (q) => q.neq('status', 'concluido').order('data_recebimento', { ascending: false }));
  const lista = el.querySelector('#r-lista');
  const desenhar = () => {
    const b = semAcento(el.querySelector('#r-busca').value).trim();
    const filtrados = abertos.filter((c) => !b || b.split(/\s+/).every((p) => semAcento(`${c.unidade} ${c.sigla} ${c.empreendimento} ${c.descricao} ${c.codigo}`).includes(p)));
    lista.innerHTML = filtrados.map((c) => `
      <button class="item-escolha" data-id="${c.id}">
        <i style="background:${STATUS[c.status].cor}"></i>
        <b>${esc(c.unidade)} ${esc(c.sigla)}</b><span>${esc(c.descricao)}</span><small>${dataBR(c.data_recebimento)}</small>
      </button>`).join('') || '<p class="vazio">Nenhum atendimento encontrado.</p>';
    lista.querySelectorAll('.item-escolha').forEach((b) => b.addEventListener('click', () => anexar(abertos.find((c) => c.id === Number(b.dataset.id)))));
  };
  el.querySelector('#r-busca').addEventListener('input', desenhar);
  desenhar();

  async function anexar(c) {
    if (!item.arquivos.length) { aviso('Não há arquivos para anexar, só texto.', 'erro'); return; }
    const prog = el.querySelector('#r-progresso');
    try {
      if (!driveConectado()) await conectarDrive();
      await enviarAnexos(c, item.arquivos, 'abertura', (t) => { prog.textContent = t; });
      await limparRecebido();
      aviso(`Arquivos anexados ao ${c.codigo}`);
      location.hash = '#/abertos';
    } catch (e) { prog.textContent = ''; aviso(e.message, 'erro'); }
  }
}

// ---------- colar (Ctrl+V) e arrastar no computador ----------
// Liga numa área: quando o usuário cola ou solta arquivos, chama aoReceber(files)
export function aceitarColarArrastar(area, aoReceber) {
  const pegar = (lista) => [...(lista || [])].filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'));
  const colar = (ev) => {
    if (!document.body.contains(area)) { document.removeEventListener('paste', colar); return; }
    const files = pegar(ev.clipboardData?.files);
    if (files.length) { ev.preventDefault(); aoReceber(files); }
  };
  document.addEventListener('paste', colar);
  area.addEventListener('dragover', (ev) => { ev.preventDefault(); area.classList.add('soltar'); });
  area.addEventListener('dragleave', () => area.classList.remove('soltar'));
  area.addEventListener('drop', (ev) => {
    ev.preventDefault();
    area.classList.remove('soltar');
    const files = pegar(ev.dataTransfer?.files);
    if (files.length) aoReceber(files);
    else aviso('Esse arquivo não pôde ser arrastado. No WhatsApp Web, clique com o botão direito na foto → Copiar imagem, e cole aqui com Ctrl+V.', 'erro');
  });
}

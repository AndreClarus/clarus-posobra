// Cadastro de novo atendimento (com leitura do texto colado do WhatsApp)
import { db } from './config.js';
import { carregarListas } from './listas.js';
import { carregarChamados } from './historico.js';
import { STATUS, esc, dataBR, mesAno, semAcento, aviso, limparCache, ordemUnidade } from './util.js';
import { enviarAnexos } from './drive.js';
import { pegarPendente, aceitarColarArrastar } from './recebido.js';

export async function telaNovo(el) {
  const { emps, locais, equipes, categorias } = await carregarListas();
  const historico = await carregarChamados();
  const hoje = new Date();
  const hojeISO = new Date(hoje.getTime() - hoje.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  el.innerHTML = `
  <section class="pagina pagina-estreita">
    <a href="#/abertos" class="voltar">← Em aberto</a>
    <h1>Novo atendimento</h1>
    <div class="cartao">
      <label>Colar mensagem do WhatsApp <span class="suave">(opcional — o sistema tenta preencher os campos)</span>
        <textarea id="n-colar" rows="4" placeholder="Ex.: Cliente Larissa, Monte Viso apto 1602. Pia da cozinha vazando embaixo da cuba."></textarea>
      </label>
    </div>
    <form id="n-form" class="cartao form-grade">
      <label>Empreendimento
        <select name="emp" required><option value="">Escolha…</option>${emps.filter((e) => e.ativo).map((e) => `<option value="${e.id}">${esc(e.nome)} (${esc(e.sigla)})</option>`).join('')}</select>
      </label>
      <label>Unidade
        <input name="unidade" list="n-unidades" required placeholder="1903, Condomínio…" autocomplete="off">
        <datalist id="n-unidades"></datalist>
      </label>
      <label>Cliente<input name="cliente" autocomplete="off"></label>
      <label>Telefone<input name="telefone" type="tel" autocomplete="off"></label>
      <label>Recebido em<input name="recebido" type="date" value="${hojeISO}" required></label>
      <label>Categoria
        <select name="categoria"><option value="">—</option>${categorias.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select>
      </label>
      <label class="largo">Descrição do problema<textarea name="descricao" rows="3" required></textarea></label>
      <label>Status
        <select name="status">${Object.entries(STATUS).filter(([k]) => k !== 'concluido').map(([k, v]) => `<option value="${k}">${v.nome}</option>`).join('')}</select>
      </label>
      <label>Terceiro responsável
        <select name="terceiro"><option value="">—</option>${equipes.filter((e) => e.tipo === 'terceiro' && e.ativo).map((e) => `<option value="${e.id}">${esc(e.nome)}</option>`).join('')}</select>
      </label>
      <label class="largo">Observação<input name="observacao"></label>
      <label class="largo">Fotos e vídeos <span class="suave">(vão para o Google Drive; fotos são reduzidas automaticamente)</span>
        <input name="arquivos" type="file" accept="image/*,video/*" multiple>
        <span class="suave dica-colar">No computador: arraste as fotos para cá ou copie a imagem no WhatsApp Web e aperte Ctrl+V.</span>
      </label>
      <div id="n-previa" class="largo anexos"></div>
      <p id="n-progresso" class="largo suave"></p>
      <div id="n-alertas" class="largo"></div>
      <div class="largo modal-acoes">
        <a href="#/abertos" class="btn">Cancelar</a>
        <button type="submit" class="btn btn-primario">Cadastrar atendimento</button>
      </div>
    </form>
  </section>`;

  const f = el.querySelector('#n-form');

  // arquivos escolhidos, colados, arrastados ou vindos do "Compartilhar"
  const juntarArquivos = (novos) => {
    const dt = new DataTransfer();
    [...f.arquivos.files, ...novos].forEach((a) => dt.items.add(a));
    f.arquivos.files = dt.files;
    previa();
  };
  const previa = () => {
    el.querySelector('#n-previa').innerHTML = [...f.arquivos.files].map((a) =>
      a.type.startsWith('image/') ? `<span class="anexo"><img src="${URL.createObjectURL(a)}" alt=""></span>` : '<span class="anexo"><span class="anexo-video">▶ vídeo</span></span>').join('');
  };
  f.arquivos.addEventListener('change', previa);
  aceitarColarArrastar(f, juntarArquivos);

  const atualizarUnidades = () => {
    const lista = locais.filter((l) => String(l.empreendimento_id) === f.emp.value).sort((a, b) => ordemUnidade(a.identificacao, b.identificacao));
    el.querySelector('#n-unidades').innerHTML = lista.map((l) => `<option value="${esc(l.identificacao)}">`).join('');
    alertas();
  };
  f.emp.addEventListener('change', atualizarUnidades);
  f.unidade.addEventListener('change', alertas);
  f.unidade.addEventListener('blur', alertas);
  f.terceiro.addEventListener('change', () => { if (f.terceiro.value) f.status.value = 'terceirizado'; });

  // garantia e atendimentos anteriores da mesma unidade
  function alertas() {
    const caixa = el.querySelector('#n-alertas');
    const emp = emps.find((e) => String(e.id) === f.emp.value);
    if (!emp) { caixa.innerHTML = ''; return; }
    let html = '';
    if (emp.fim_garantia) {
      html += emp.fim_garantia >= hojeISO
        ? `<span class="selo selo-ok">Na garantia até ${dataBR(emp.fim_garantia)}</span> `
        : `<span class="selo selo-fora">Garantia encerrada em ${dataBR(emp.fim_garantia)}</span> `;
    }
    const un = f.unidade.value.trim();
    const local = locais.find((l) => String(l.empreendimento_id) === f.emp.value && l.identificacao.toLowerCase() === un.toLowerCase());
    if (local) {
      const ant = historico.filter((c) => c.local_id === local.id);
      if (ant.length) {
        html += `<details class="anteriores"><summary>${ant.length} atendimento(s) anteriores nesta unidade</summary><ul>${ant.slice(0, 8).map((c) => `<li><b>${mesAno(c.data_ref)}</b> ${esc(c.descricao)}${c.categoria ? ` <span class="chip">${esc(c.categoria)}</span>` : ''}</li>`).join('')}</ul></details>`;
      }
    } else if (un) {
      html += '<span class="selo selo-fora">Unidade nova: será cadastrada junto</span>';
    }
    caixa.innerHTML = html;
  }

  // leitura do texto colado
  el.querySelector('#n-colar').addEventListener('input', (ev) => {
    const texto = ev.target.value;
    const t = semAcento(texto);
    if (!f.emp.value) {
      const achado = emps.find((e) => new RegExp(`\\b${semAcento(e.sigla)}\\b`).test(t) || t.includes(semAcento(e.nome)));
      if (achado) { f.emp.value = achado.id; atualizarUnidades(); }
    }
    if (!f.unidade.value) {
      const m = t.match(/(?:apto|apartamento|ap|unidade|un)\.?\s*(\d{2,4})/) || t.match(/\b(\d{3,4})\b/);
      if (m) f.unidade.value = m[1];
      else if (/\bcondominio\b|area comum/.test(t)) f.unidade.value = 'Condomínio';
    }
    if (!f.cliente.value) {
      const m = texto.match(/(?:cliente|nome|propriet[aá]ri[oa])\s*[:\-]?\s*([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wáéíóúâêôãõç]+(?:\s[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wáéíóúâêôãõç]+)?)/i);
      if (m) f.cliente.value = m[1];
    }
    if (!f.telefone.value) {
      const m = texto.match(/(\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4})/);
      if (m) f.telefone.value = m[1];
    }
    if (!f.descricao.value || f.descricao.dataset.auto) { f.descricao.value = texto.trim(); f.descricao.dataset.auto = '1'; }
    alertas();
  });
  f.descricao.addEventListener('input', () => { delete f.descricao.dataset.auto; });

  const compartilhado = pegarPendente();
  if (compartilhado) {
    if (compartilhado.texto) {
      const colar = el.querySelector('#n-colar');
      colar.value = compartilhado.texto;
      colar.dispatchEvent(new Event('input'));
    }
    if (compartilhado.arquivos?.length) juntarArquivos(compartilhado.arquivos);
  }

  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const botao = f.querySelector('[type=submit]');
    botao.disabled = true;
    try {
      const empId = Number(f.emp.value);
      const un = f.unidade.value.trim();
      let local = locais.find((l) => l.empreendimento_id === empId && l.identificacao.toLowerCase() === un.toLowerCase());
      if (!local) {
        const tipo = /^\d+[\d/ ]*$/.test(un) ? 'unidade' : (emps.find((e) => e.id === empId)?.sigla === 'TER' ? 'externo' : 'area_comum');
        const { data, error } = await db.from('locais').insert({ empreendimento_id: empId, identificacao: un, tipo }).select().single();
        if (error) throw error;
        local = data;
        limparCache('locais');
      }
      const { data: novo, error } = await db.from('chamados').insert({
        local_id: local.id,
        cliente: f.cliente.value.trim() || null,
        telefone: f.telefone.value.trim() || null,
        data_recebimento: f.recebido.value,
        descricao: f.descricao.value.trim(),
        categoria_id: f.categoria.value ? Number(f.categoria.value) : null,
        status: f.status.value,
        terceiro_id: f.terceiro.value ? Number(f.terceiro.value) : null,
        observacao: f.observacao.value.trim() || null,
        reincidente: historico.some((c) => c.local_id === local.id && f.categoria.value && c.categoria === categorias.find((k) => String(k.id) === f.categoria.value)?.nome),
      }).select('id,codigo').single();
      if (error) throw error;
      limparCache('chamados');
      if (f.arquivos.files.length) {
        const emp = emps.find((e) => e.id === empId);
        try {
          await enviarAnexos({ id: novo.id, codigo: novo.codigo, empreendimento: emp.nome, unidade: local.identificacao }, f.arquivos.files, 'abertura',
            (t) => { el.querySelector('#n-progresso').textContent = t; });
        } catch (e) {
          aviso(`Atendimento ${novo.codigo} cadastrado, mas os arquivos não subiram: ${e.message}. Anexe de novo pelo painel do chamado.`, 'erro');
          location.hash = '#/abertos';
          return;
        }
      }
      aviso(`Atendimento ${novo.codigo} cadastrado`);
      location.hash = '#/abertos';
    } catch (e) {
      aviso(`Não foi possível cadastrar: ${e.message}`, 'erro');
      botao.disabled = false;
    }
  });
}

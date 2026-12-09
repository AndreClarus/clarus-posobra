import { db } from './config.js';
import { carregarChamados } from './historico.js';
import { buscarTudo, emCache, mesAno, dataBR, esc, STATUS, CLASSIFICACAO } from './util.js';

const carregarEmpreendimentos = () => emCache('empreendimentos', () =>
  buscarTudo('empreendimentos', '*', (q) => q.order('ordem_entrega')));
const carregarLocais = () => emCache('locais', () =>
  buscarTudo('locais', 'id,empreendimento_id,tipo,identificacao', (q) => q.order('identificacao')));

export async function telaUnidade(el, [localId]) {
  if (localId) return ficha(el, Number(localId));
  return escolher(el);
}

async function escolher(el) {
  const [emps, locais, chamados] = await Promise.all([carregarEmpreendimentos(), carregarLocais(), carregarChamados()]);
  const qtd = {};
  chamados.forEach((c) => { qtd[c.local_id] = (qtd[c.local_id] || 0) + 1; });
  const sel = sessionStorage.getItem('obraEscolhida') || '';

  el.innerHTML = `
  <section class="pagina">
    <h1>Ficha da unidade</h1>
    <div class="filtros">
      <select id="u-obra"><option value="">Escolha o empreendimento</option>
        ${emps.map((e) => `<option value="${e.id}" ${String(e.id) === sel ? 'selected' : ''}>${esc(e.nome)} (${esc(e.sigla)})</option>`).join('')}
      </select>
      <input id="u-busca" type="search" placeholder="Número da unidade">
    </div>
    <div id="u-lista" class="grade-unidades"></div>
  </section>`;

  const desenhar = () => {
    const obra = el.querySelector('#u-obra').value;
    const busca = el.querySelector('#u-busca').value.trim().toLowerCase();
    sessionStorage.setItem('obraEscolhida', obra);
    const lista = el.querySelector('#u-lista');
    if (!obra) { lista.innerHTML = '<p class="vazio">Escolha um empreendimento para ver as unidades.</p>'; return; }
    const doEmp = locais.filter((l) => String(l.empreendimento_id) === obra && (!busca || l.identificacao.toLowerCase().includes(busca)));
    doEmp.sort((a, b) => (parseInt(a.identificacao) || 1e9) - (parseInt(b.identificacao) || 1e9) || a.identificacao.localeCompare(b.identificacao));
    lista.innerHTML = doEmp.map((l) => `
      <a class="cartao-unidade ${l.tipo !== 'unidade' ? 'area' : ''}" href="#/unidade/${l.id}">
        <strong>${esc(l.identificacao)}</strong><span>${qtd[l.id] || 0} atend.</span>
      </a>`).join('') || '<p class="vazio">Nenhuma unidade encontrada.</p>';
  };
  el.querySelector('#u-obra').addEventListener('change', desenhar);
  el.querySelector('#u-busca').addEventListener('input', desenhar);
  desenhar();
}

async function ficha(el, localId) {
  const [emps, locais, todos] = await Promise.all([carregarEmpreendimentos(), carregarLocais(), carregarChamados()]);
  const local = locais.find((l) => l.id === localId);
  if (!local) { el.innerHTML = '<section class="pagina"><p class="erro">Unidade não encontrada.</p></section>'; return; }
  const emp = emps.find((e) => e.id === local.empreendimento_id);
  const lista = todos.filter((c) => c.local_id === localId);

  const hoje = new Date().toISOString().slice(0, 10);
  const garantia = emp.fim_garantia
    ? (emp.fim_garantia >= hoje ? `<span class="selo selo-ok">Na garantia até ${dataBR(emp.fim_garantia)}</span>` : `<span class="selo selo-fora">Garantia encerrada em ${dataBR(emp.fim_garantia)}</span>`)
    : '';

  const porCat = {};
  lista.forEach((c) => { const k = c.categoria || 'Sem categoria'; porCat[k] = (porCat[k] || 0) + 1; });
  const reinc = Object.entries(porCat).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
  const abertos = lista.filter((c) => c.status !== 'concluido');

  el.innerHTML = `
  <section class="pagina">
    <a href="#/unidade" class="voltar">← Unidades</a>
    <div class="ficha-topo">
      <div>
        <h1>${esc(local.identificacao)} ${esc(emp.sigla)} <small>${esc(emp.nome)}</small></h1>
        ${garantia}
      </div>
      <div class="numeros">
        <div><b>${lista.length}</b><span>atendimentos</span></div>
        <div><b>${abertos.length}</b><span>em aberto</span></div>
        <div><b>${reinc.length}</b><span>categorias repetidas</span></div>
      </div>
    </div>
    ${reinc.length ? `<p class="reincidencia">Repetições: ${reinc.map(([k, n]) => `<span class="chip">${esc(k)} · ${n}×</span>`).join(' ')}</p>` : ''}
    <ol class="linha-tempo">
      ${lista.map((c) => {
        const st = STATUS[c.status];
        return `
        <li>
          <div class="lt-data">${c.data_conclusao ? dataBR(c.data_conclusao) : mesAno(c.data_ref)}</div>
          <div class="lt-cartao">
            <div class="lt-cabeca">
              <span class="selo-status" style="background:${st.cor};color:${st.texto}">${st.nome}</span>
              ${c.categoria ? `<span class="chip">${esc(c.categoria)}</span>` : ''}
              <span class="codigo">${esc(c.codigo)}</span>
            </div>
            <p class="lt-problema">${esc(c.descricao)}</p>
            ${c.solucao ? `<p class="lt-solucao"><b>Solução:</b> ${esc(c.solucao)}</p>` : ''}
            <p class="lt-rodape">
              ${c.responsaveis ? `Executado por <b>${esc(c.responsaveis)}</b>` : ''}
              ${c.classificacao ? ` · ${esc(CLASSIFICACAO[c.classificacao])}${c.fornecedor ? ': ' + esc(c.fornecedor) : ''}` : ''}
              ${c.terceiro ? ` · Terceiro: ${esc(c.terceiro)}` : ''}
            </p>
          </div>
        </li>`;
      }).join('') || '<p class="vazio">Nenhum atendimento registrado nesta unidade.</p>'}
    </ol>
  </section>`;
}

export { carregarEmpreendimentos };

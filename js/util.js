import { db } from './config.js';

// cor = marcador (bolinha/barra), fundo = linha suave, texto = texto sobre o fundo.
// excel/excelTexto = cores originais da planilha (usadas só na exportação para Excel).
export const STATUS = {
  sem_previsao:       { nome: 'Sem previsão',            cor: '#a0aab8', fundo: '#ffffff', texto: '#3b4555', excel: '#ffffff', excelTexto: '#000000' },
  proximo_agendar:    { nome: 'Próximo a agendar',       cor: '#f08c2e', fundo: '#fff1e2', texto: '#8a4510', excel: '#ffc000', excelTexto: '#000000' },
  aguardando_cliente: { nome: 'Aguardando cliente',      cor: '#e2c118', fundo: '#fffbd9', texto: '#715c00', excel: '#ffff00', excelTexto: '#000000' },
  agendado:           { nome: 'Agendado / em andamento', cor: '#3fb4ea', fundo: '#e7f5fc', texto: '#0b5a80', excel: '#00b0f0', excelTexto: '#000000' },
  terceirizado:       { nome: 'Terceirizado',            cor: '#4a72d1', fundo: '#e9eefb', texto: '#23408a', excel: '#0070c0', excelTexto: '#ffffff' },
  concluido:          { nome: 'Concluído',               cor: '#2fa864', fundo: '#e7f6ed', texto: '#17663a', excel: '#00b050', excelTexto: '#ffffff' },
};
// selo arredondado com bolinha de cor
export const seloStatus = (k) => { const s = STATUS[k] || STATUS.sem_previsao; return `<span class="selo-status" style="background:${s.fundo === '#ffffff' ? '#f3f5f8' : s.fundo};color:${s.texto}"><i style="background:${s.cor}"></i>${s.nome}</span>`; };

export const CLASSIFICACAO = {
  clarus: 'Construtivo Clarus',
  fornecedor: 'Fornecedor',
  cortesia: 'Cortesia',
  melhoria: 'Melhoria',
  reforma: 'Reforma',
  sem_marcacao: 'Sem marcação',
};

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const mesAno = (d) => (d ? `${MESES[+d.slice(5, 7) - 1]}/${d.slice(2, 4)}` : '');
export const dataBR = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Busca todas as linhas de uma tabela/visão, em blocos de 1000 (limite do Supabase)
export async function buscarTudo(tabela, colunas = '*', aplicar = (q) => q) {
  const linhas = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await aplicar(db.from(tabela).select(colunas)).range(de, de + 999);
    if (error) throw error;
    linhas.push(...data);
    if (data.length < 1000) break;
  }
  return linhas;
}

// Cache simples em memória para não recarregar a cada troca de tela
const cache = {};
export async function emCache(chave, carregar) {
  if (!cache[chave]) cache[chave] = carregar().catch((e) => { delete cache[chave]; throw e; });
  return cache[chave];
}
export const limparCache = (chave) => { if (chave) delete cache[chave]; else Object.keys(cache).forEach((k) => delete cache[k]); };

export function aviso(msg, tipo = 'ok') {
  const el = document.createElement('div');
  el.className = `aviso aviso-${tipo}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('sumir'), 2600);
  setTimeout(() => el.remove(), 3200);
}

// Obras: da entrega mais recente para a mais antiga (sem data no fim)
export const ordemObra = (a, b) => (b.data_entrega || '0000').localeCompare(a.data_entrega || '0000') || a.nome.localeCompare(b.nome, 'pt');

// Unidades: Condomínio e áreas comuns primeiro, depois os aptos do menor para o maior
export function ordemUnidade(a, b) {
  const peso = (u) => (/^cond/i.test(u) ? 0 : /^\d/.test(u) ? 2 : 1);
  const ua = String(a ?? ''), ub = String(b ?? '');
  return peso(ua) - peso(ub) || (parseInt(ua) || 0) - (parseInt(ub) || 0) || ua.localeCompare(ub, 'pt', { numeric: true });
}

export const ehCelular = () => window.matchMedia('(max-width: 760px)').matches;

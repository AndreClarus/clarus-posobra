import { db } from './config.js';
import { limparCache } from './util.js';
import { telaHistorico } from './historico.js';
import { telaUnidade } from './unidade.js';
import { telaCadastros } from './cadastros.js';
import { telaAbertos } from './abertos.js';
import { telaNovo } from './novo.js';
import { fecharPainel } from './chamado.js';
import { telaRecebido } from './recebido.js';
import { telaAgenda } from './agenda.js';
import { telaRelatorios } from './relatorios.js';
import { telaIndicadores } from './indicadores.js';
import { telaInicio } from './inicio.js';

const conteudo = document.getElementById('conteudo');
const rotas = {
  inicio: telaInicio,
  historico: telaHistorico,
  unidade: telaUnidade,
  cadastros: telaCadastros,
  abertos: telaAbertos,
  novo: telaNovo,
  recebido: telaRecebido,
  agenda: telaAgenda,
  relatorios: telaRelatorios,
  indicadores: telaIndicadores,
};

function emBreve(titulo, texto) {
  return (el) => { el.innerHTML = `<section class="pagina"><h1>${titulo}</h1><p class="vazio">${texto}</p></section>`; };
}

async function navegar() {
  fecharPainel();
  document.querySelectorAll('.modal-fundo').forEach((m) => m.remove());
  const [, rota = 'inicio', ...params] = (location.hash || '#/inicio').split('/');
  document.querySelectorAll('#menu a, #menu-baixo a').forEach((a) => a.classList.toggle('ativo', a.getAttribute('href') === `#/${rota}`));
  document.body.classList.remove('menu-aberto');
  const tela = rotas[rota] || telaInicio;
  conteudo.innerHTML = '<p class="carregando">Carregando…</p>';
  try {
    await tela(conteudo, params.map(decodeURIComponent));
  } catch (e) {
    console.error(e);
    conteudo.innerHTML = `<section class="pagina"><p class="erro">Não foi possível carregar: ${e.message || e}</p></section>`;
  }
}

function mostrar(logado) {
  document.getElementById('tela-login').hidden = logado;
  document.getElementById('app').hidden = !logado;
  if (logado) navegar();
}

document.getElementById('form-login').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const erro = document.getElementById('login-erro');
  erro.hidden = true;
  const { error } = await db.auth.signInWithPassword({ email: f.get('email'), password: f.get('senha') });
  if (error) { erro.textContent = 'E-mail ou senha incorretos.'; erro.hidden = false; }
});

document.getElementById('sair').addEventListener('click', async () => {
  await db.auth.signOut();
  limparCache();
});

window.addEventListener('hashchange', navegar);
// menu lateral recolhido (fica lembrado neste navegador)
try { if (localStorage.getItem('menuRecolhido') === '1') document.body.classList.add('lateral-recolhida'); } catch { /* sem armazenamento */ }
document.getElementById('recolher').addEventListener('click', () => {
  const r = document.body.classList.toggle('lateral-recolhida');
  try { localStorage.setItem('menuRecolhido', r ? '1' : '0'); } catch { /* sem armazenamento */ }
  setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
});
document.getElementById('abrir-menu').addEventListener('click', () => document.body.classList.toggle('menu-aberto'));
document.getElementById('lateral-fundo').addEventListener('click', () => document.body.classList.remove('menu-aberto'));
// O Supabase avisa "SIGNED_IN" de novo quando a aba volta a ficar visível (minimizar/restaurar).
// Só redesenha a tela quando o estado de login muda de fato, para não fechar janelas abertas.
let logado = null;
db.auth.onAuthStateChange((evento, sessao) => {
  if (evento !== 'INITIAL_SESSION' && evento !== 'SIGNED_IN' && evento !== 'SIGNED_OUT') return;
  const agora = !!sessao;
  if (agora === logado) return;
  logado = agora;
  mostrar(agora);
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

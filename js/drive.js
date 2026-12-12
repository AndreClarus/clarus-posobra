// Fotos e vídeos no Google Drive (conta engenharia.alc@gmail.com)
// Permissão "drive.file": o sistema só enxerga os arquivos que ele mesmo criou.
import { db } from './config.js';

const CLIENT_ID = '594355989702-jd5ef6glqbs7lebl921kmemmfcl2b97t.apps.googleusercontent.com';
const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const PASTA_RAIZ = 'Pós-Obra (sistema)';
const API = 'https://www.googleapis.com/drive/v3';

let token = null;
try { token = JSON.parse(sessionStorage.getItem('driveToken')); } catch { token = null; }

function gisCarregado() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = ok; s.onerror = () => erro(new Error('Não foi possível carregar o login do Google'));
    document.head.appendChild(s);
  });
}

export const driveConectado = () => token && token.expira > Date.now() + 60000;

// Pede autorização ao Google. Precisa ser chamado a partir de um clique.
export async function conectarDrive() {
  if (driveConectado()) return token.valor;
  await gisCarregado();
  return new Promise((ok, erro) => {
    const cliente = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: ESCOPO,
      prompt: '',
      callback: (r) => {
        if (r.error) { erro(new Error(r.error_description || r.error)); return; }
        token = { valor: r.access_token, expira: Date.now() + r.expires_in * 1000 };
        try { sessionStorage.setItem('driveToken', JSON.stringify(token)); } catch {}
        ok(token.valor);
      },
      error_callback: (e) => erro(new Error(e.message || 'Autorização do Google cancelada')),
    });
    cliente.requestAccessToken();
  });
}

async function api(caminho, opcoes = {}) {
  const r = await fetch(caminho.startsWith('http') ? caminho : API + caminho, {
    ...opcoes,
    headers: { Authorization: `Bearer ${token.valor}`, ...(opcoes.headers || {}) },
  });
  if (!r.ok) throw new Error(`Google Drive: ${r.status} ${(await r.text()).slice(0, 160)}`);
  return r;
}

const pastas = {};
async function pasta(nome, pai) {
  const chave = `${pai || 'raiz'}/${nome}`;
  if (pastas[chave]) return pastas[chave];
  const q = [`name = '${nome.replace(/'/g, "\\'")}'`, "mimeType = 'application/vnd.google-apps.folder'", 'trashed = false', pai ? `'${pai}' in parents` : "'root' in parents"].join(' and ');
  const lista = await (await api(`/files?q=${encodeURIComponent(q)}&fields=files(id)`)).json();
  if (lista.files.length) return (pastas[chave] = lista.files[0].id);
  const criada = await (await api('/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder', parents: pai ? [pai] : [] }),
  })).json();
  return (pastas[chave] = criada.id);
}

// Reduz fotos para no máximo 1600 px (JPEG). Vídeos vão como estão:
// os vídeos encaminhados pelo WhatsApp já chegam comprimidos.
async function reduzirFoto(arquivo) {
  if (!arquivo.type.startsWith('image/') || arquivo.type === 'image/gif') return arquivo;
  try {
    const img = await createImageBitmap(arquivo);
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    if (escala === 1 && arquivo.size < 800_000) return arquivo;
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
    return new File([blob], arquivo.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return arquivo; }
}

// Envia os arquivos para Pós-Obra (sistema)/Obra/Unidade/Código e registra no banco
export async function enviarAnexos(chamado, arquivos, fase = 'abertura', progresso = () => {}, { visitaId = null, dataVisita = '' } = {}) {
  await conectarDrive();
  const raiz = await pasta(PASTA_RAIZ);
  const obra = await pasta(chamado.empreendimento || 'Agenda', raiz);
  const unid = await pasta(String(chamado.unidade || 'Outros'), obra);
  // atendimento: pasta com o código; compromisso só da agenda: pasta "Agenda AAAA-MM-DD"
  const destino = await pasta(chamado.codigo || `Agenda ${dataVisita}`, unid);
  const enviados = [];
  for (const [i, original] of [...arquivos].entries()) {
    progresso(`Enviando ${i + 1} de ${arquivos.length}…`);
    const arq = await reduzirFoto(original);
    const inicio = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': arq.type || 'application/octet-stream' },
      body: JSON.stringify({ name: arq.name, parents: [destino] }),
    });
    const r = await (await api(inicio.headers.get('Location'), { method: 'PUT', body: arq })).json();
    const tipo = arq.type.startsWith('video/') ? 'video' : arq.type.startsWith('image/') ? 'foto' : 'documento';
    const { data, error } = await db.from('anexos').insert({
      chamado_id: chamado.id || null, visita_id: visitaId, tipo, fase, nome: arq.name, drive_file_id: r.id, tamanho_bytes: Number(r.size) || arq.size,
    }).select().single();
    if (error) throw error;
    enviados.push(data);
  }
  progresso('');
  return enviados;
}

// Baixa a imagem (com a autorização) para mostrar na tela
const urls = {};
export async function urlArquivo(fileId) {
  if (urls[fileId]) return urls[fileId];
  const blob = await (await api(`/files/${fileId}?alt=media`)).blob();
  return (urls[fileId] = URL.createObjectURL(blob));
}

export async function baixarArquivo(fileId) {
  const blob = await (await api(`/files/${fileId}?alt=media`)).blob();
  return blob;
}

export const linkDrive = (fileId) => `https://drive.google.com/file/d/${fileId}/view`;

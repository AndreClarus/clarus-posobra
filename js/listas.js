// Listas de apoio (empreendimentos, locais, equipes, categorias) com cache
import { buscarTudo, emCache, ordemObra } from './util.js';

export const carregarEmpreendimentos = () => emCache('empreendimentos', () =>
  buscarTudo('empreendimentos', '*').then((l) => l.sort(ordemObra)));
export const carregarLocais = () => emCache('locais', () =>
  buscarTudo('locais', 'id,empreendimento_id,tipo,identificacao', (q) => q.order('identificacao')));
export const carregarEquipes = () => emCache('equipes', () =>
  buscarTudo('equipes', 'id,nome,tipo,apelidos,ativo', (q) => q.order('nome')));
export const carregarCategorias = () => emCache('categorias', () =>
  buscarTudo('categorias', 'id,nome', (q) => q.order('nome')));

export async function carregarListas() {
  const [emps, locais, equipes, categorias] = await Promise.all([carregarEmpreendimentos(), carregarLocais(), carregarEquipes(), carregarCategorias()]);
  return { emps, locais, equipes, categorias };
}

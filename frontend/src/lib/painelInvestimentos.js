/**
 * Regras puras do painel de investimentos: frase de abertura, alocação e rótulos.
 *
 * Mantidas fora do componente para serem testadas sem React — a página só monta a
 * apresentação a partir do que estas funções devolvem.
 */
import { numero } from './dashboard';
import { rotuloMes } from './linhaDoTempoSaldo';

/**
 * Situação da carteira para a frase de abertura.
 *
 * `resultado` é o retorno total (mercado + vendas + proventos − capital), o mesmo do
 * backend; `ganhoCapital` é só a diferença entre valor a mercado e custo.
 *
 * @param {{total_patrimonio, total_investido, total_rentabilidade}} dados
 * @returns {{situacao: 'positivo'|'negativo'|'vazio', resultado: number, ganhoCapital: number}}
 */
export function resumoPatrimonio({ total_patrimonio, total_investido, total_rentabilidade }) {
  const patrimonio = numero(total_patrimonio);
  const investido = numero(total_investido);
  const resultado = numero(total_rentabilidade);
  const situacao = !patrimonio && !investido ? 'vazio' : resultado < 0 ? 'negativo' : 'positivo';
  return { situacao, resultado, ganhoCapital: patrimonio - investido };
}

/**
 * Pares rótulo/valor ordenados do maior para o menor, com participação em %.
 * Acima de `maxFatias`, o excedente vira uma fatia "Outras".
 *
 * @param {string[]} rotulos
 * @param {(number|string)[]} valores
 * @param {number} [maxFatias]
 * @returns {{nome: string, valor: number, pct: number}[]}
 */
export function alocacaoOrdenada(rotulos = [], valores = [], maxFatias = 7) {
  const pares = rotulos
    .map((nome, i) => ({ nome, valor: numero(valores[i]) }))
    .filter((p) => p.valor > 0)
    .sort((a, b) => b.valor - a.valor);
  const total = pares.reduce((t, p) => t + p.valor, 0);
  if (!total) return [];
  const visiveis = pares.length > maxFatias
    ? [...pares.slice(0, maxFatias - 1), { nome: 'Outras', valor: pares.slice(maxFatias - 1).reduce((t, p) => t + p.valor, 0) }]
    : pares;
  return visiveis.map((p) => ({ ...p, pct: (p.valor / total) * 100 }));
}

/**
 * "2026-07-31" → "Jul/26". Texto que não é data ISO volta como veio.
 *
 * @param {string} iso
 * @returns {string}
 */
export function rotuloMesISO(iso) {
  const [ano, mes] = String(iso ?? '').split('-').map(Number);
  if (!ano || !(mes >= 1 && mes <= 12)) return String(iso ?? '');
  const rotulo = rotuloMes(ano, mes);
  return rotulo.charAt(0).toUpperCase() + rotulo.slice(1);
}

/**
 * Nome da carteira para chamadas de tela: "XP" → "Carteira XP", sem repetir a palavra
 * quando o nome já começa com ela ("Carteira Padrão" não vira "Carteira Carteira Padrão").
 *
 * @param {string} nome
 * @returns {string}
 */
export function rotuloCarteira(nome) {
  const texto = String(nome ?? '').trim();
  return /^carteira\b/i.test(texto) ? texto : `Carteira ${texto}`;
}

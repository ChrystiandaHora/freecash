/**
 * Regras puras do painel financeiro (Dashboard): forma do payload e textos derivados.
 *
 * O painel abre com uma frase sobre o mês. A escolha do verbo e o caso do mês vazio
 * ficam aqui, testados sem React, para a página só montar a apresentação.
 */

/** Converte número ou string decimal da API; valor inválido vira zero. */
export const numero = (valor) => Number.parseFloat(valor) || 0;

/**
 * Preenche o payload de `/api/dashboard/` com valores neutros nos campos ausentes.
 *
 * @param {object} [data] Resposta da API.
 * @returns {object} Payload com todas as chaves que o painel lê.
 */
export function normalizarDashboard(data = {}) {
  const base = data ?? {};
  return {
    total_receitas: 0,
    total_despesas: 0,
    saldo_mes: 0,
    receitas_pct: 0,
    despesas_pct: 0,
    saldo_pct: 0,
    media_gasto_dia: 0,
    taxa_poupanca: null,
    breakdown_despesas: [],
    top_categoria: null,
    periodo_label: '',
    gastos_fora_orcamento: null,
    ...base,
    grafico_diario: { labels: [], receitas: [], despesas: [], ...base.grafico_diario },
    grafico_projetado: { labels: [], receitas: [], despesas: [], saldos: [], ...base.grafico_projetado },
  };
}

/**
 * Situação do mês para a frase de abertura.
 *
 * @param {{total_receitas: number|string, total_despesas: number|string, saldo_mes: number|string}} dados
 * @returns {{situacao: 'guardou'|'vermelho'|'vazio', valor: number}} `valor` é o módulo do saldo.
 */
export function resumoDoMes({ total_receitas, total_despesas, saldo_mes }) {
  const saldo = numero(saldo_mes);
  if (!numero(total_receitas) && !numero(total_despesas)) return { situacao: 'vazio', valor: 0 };
  return { situacao: saldo < 0 ? 'vermelho' : 'guardou', valor: Math.abs(saldo) };
}

/**
 * Percentual no formato brasileiro, com sinal de mais opcional nos positivos.
 *
 * @param {number|string|null} valor
 * @param {{sinal?: boolean}} [opcoes]
 * @returns {string} Ex.: "+14,1%".
 */
export function formatarPercentual(valor, { sinal = true } = {}) {
  const num = numero(valor);
  const texto = `${num.toFixed(1).replace('.', ',')}%`;
  return sinal && num > 0 ? `+${texto}` : texto;
}

/**
 * Largura (em % da trilha inteira) da barra de um valor numa escala divergente.
 * O maior módulo da série ocupa metade da trilha, a partir do centro.
 *
 * @param {number|string} valor
 * @param {(number|string)[]} serie Todos os valores exibidos na mesma escala.
 * @returns {number} Entre 0 e 50.
 */
export function larguraDivergente(valor, serie) {
  const maior = Math.max(0, ...serie.map((v) => Math.abs(numero(v))));
  return maior ? (Math.abs(numero(valor)) / maior) * 50 : 0;
}

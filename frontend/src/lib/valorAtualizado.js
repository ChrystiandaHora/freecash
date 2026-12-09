/**
 * Regras puras do «Informar valor atualizado» de renda fixa (ver docs/cotacoes-e-preco-medio.md).
 *
 * CDB e Tesouro não têm cotação de mercado: o valor que o usuário informa vira a cotação
 * por título no backend, e é só assim que o rendimento entra no patrimônio.
 */
import { numero } from './dashboard';
import { compararISO, paraISO } from './datas';

const ERRO_GENERICO = 'Não foi possível salvar o valor. Tente novamente.';

/**
 * Se a lista oferece a ação: o backend aceita valor manual e ainda há posição.
 *
 * @param {{aceita_valor_manual?: boolean, quantidade?: string|number}} ativo
 * @returns {boolean}
 */
export function podeInformarValor(ativo) {
  return Boolean(ativo?.aceita_valor_manual) && numero(ativo.quantidade) > 0;
}

/**
 * Contexto mostrado no diálogo, para o usuário comparar antes de informar.
 *
 * @param {{valor_total?: string, valor_total_atual?: string, historico_cotacoes?: {data: string}[]}} ativo
 * @returns {{custo: number, valorConsiderado: number, ultimaData: string|null}}
 */
export function resumoValorAtualizado(ativo) {
  const pontos = ativo?.historico_cotacoes ?? [];
  return {
    custo: numero(ativo?.valor_total),
    valorConsiderado: numero(ativo?.valor_total_atual),
    ultimaData: pontos.length ? pontos[pontos.length - 1].data : null,
  };
}

/**
 * Data AAAA-MM-DD depois de hoje, no fuso local (o backend recusa valor futuro).
 *
 * @param {string} iso
 * @param {string} [hoje]
 * @returns {boolean}
 */
export function dataNoFuturo(iso, hoje = paraISO(new Date())) {
  return compararISO(iso, hoje) > 0;
}

/**
 * Mensagem para o usuário a partir do erro do POST: regra de negócio, erro de campo ou genérica.
 *
 * @param {unknown} erro
 * @returns {string}
 */
export function mensagemDeErroValor(erro) {
  const dados = erro?.response?.data;
  if (!dados) return ERRO_GENERICO;
  if (typeof dados.error === 'string') return dados.error;
  const deCampo = dados.valor?.[0] ?? dados.data?.[0];
  return deCampo ?? ERRO_GENERICO;
}

/**
 * Regras do lançamento de receita já recebida. Espelham a validação do backend
 * (`_aplicar_recebimento_na_criacao`), que continua sendo a palavra final.
 */
import { compararISO } from './datas';

/**
 * A opção "Já recebida" só existe na criação de receita única: a recorrente gera
 * ocorrências futuras, e na edição o recebimento é pelo botão da lista.
 *
 * @param {{ isEdit: boolean, tipo: 'unica'|'recorrente' }} contexto
 * @returns {boolean}
 */
export function podeLancarComoRecebida({ isEdit, tipo }) {
  return !isEdit && tipo === 'unica';
}

/**
 * Receita futura não pode nascer recebida: poria no saldo dinheiro que não entrou.
 *
 * @param {{ realizada?: boolean, data_recebimento?: string }} valores
 * @param {string} hojeISO Data de hoje em AAAA-MM-DD, no fuso local.
 * @returns {string|null} Mensagem de erro, ou null se válido.
 */
export function erroDeRecebimento({ realizada, data_recebimento }, hojeISO) {
  if (!realizada || !data_recebimento) return null;
  return compararISO(data_recebimento, hojeISO) > 0
    ? 'Receita com data futura não pode ser lançada como recebida.'
    : null;
}

/**
 * Monta o corpo enviado à API sem `realizada` quando a opção não se aplica.
 *
 * @param {Record<string, unknown>} valores Valores do formulário.
 * @param {{ isEdit: boolean }} contexto
 * @returns {Record<string, unknown>} Novo objeto; `valores` não é alterado.
 */
export function montarPayloadReceita(valores, { isEdit }) {
  if (podeLancarComoRecebida({ isEdit, tipo: valores.tipo })) return { ...valores };
  return Object.fromEntries(Object.entries(valores).filter(([chave]) => chave !== 'realizada'));
}

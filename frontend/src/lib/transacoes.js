/**
 * Regras puras da tela de Transações (extrato mensal).
 *
 * A tela guarda o mês consultado como `{mes, ano}` absoluto, mas usa o seletor de
 * período do Dashboard, que fala em deslocamentos relativos a hoje (0 atual,
 * 1 anterior, 2 próximo, -1 personalizado). As duas conversões ficam aqui, junto da
 * soma de entradas e saídas que alimenta a frase de abertura.
 */
import { NOMES_DOS_MESES } from './datas';

/** Código do seletor para um mês que não é o anterior, o atual nem o próximo. */
export const PERIODO_PERSONALIZADO = -1;

// Código do seletor do Dashboard → deslocamento em meses a partir de hoje
const DESLOCAMENTO_DO_PERIODO = { 0: 0, 1: -1, 2: 1 };

/** Mês de `hoje` deslocado em `meses`, virando o ano quando preciso. */
function deslocarMes(hoje, meses) {
  const data = new Date(hoje.getFullYear(), hoje.getMonth() + meses, 1);
  return { mes: data.getMonth() + 1, ano: data.getFullYear() };
}

/**
 * Converte o código do seletor no mês absoluto.
 *
 * @param {number} periodo 0 atual, 1 anterior, 2 próximo.
 * @param {Date} [hoje]
 * @returns {{mes: number, ano: number} | null} `null` para o personalizado, que já chega como mês.
 */
export function mesDoPeriodo(periodo, hoje = new Date()) {
  const deslocamento = DESLOCAMENTO_DO_PERIODO[periodo];
  return deslocamento === undefined ? null : deslocarMes(hoje, deslocamento);
}

/**
 * Converte o mês absoluto no código do seletor: o anterior, o atual e o próximo
 * acendem o botão próprio, mesmo quando escolhidos pelo "Personalizado…".
 *
 * @param {{mes: number, ano: number}} alvo
 * @param {Date} [hoje]
 * @returns {number}
 */
export function periodoDoMes(alvo, hoje = new Date()) {
  const encontrado = Object.entries(DESLOCAMENTO_DO_PERIODO).find(([, meses]) => {
    const { mes, ano } = deslocarMes(hoje, meses);
    return mes === alvo.mes && ano === alvo.ano;
  });
  return encontrado ? Number(encontrado[0]) : PERIODO_PERSONALIZADO;
}

/** Nome do mês em minúsculas ("novembro"); vazio para mês inválido. */
export function nomeDoMes(mes) {
  return NOMES_DOS_MESES[Number(mes) - 1] ?? '';
}

/**
 * Soma entradas e saídas pelo valor absoluto — o sinal vem do `tipo`, não do número.
 *
 * @param {{tipo: string, valor: number|string}[]} [lista]
 * @returns {{entradas: number, saidas: number, saldo: number, quantidade: number}}
 */
export function totaisDoExtrato(lista = []) {
  const somar = (tipo) => lista
    .filter((tx) => tx?.tipo === tipo)
    .reduce((soma, tx) => soma + Math.abs(Number(tx.valor ?? 0)), 0);
  const entradas = somar('entrada');
  const saidas = somar('saida');
  return { entradas, saidas, saldo: entradas - saidas, quantidade: lista.length };
}

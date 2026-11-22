/**
 * Regras puras da tela de Contas a Pagar: o resumo do conjunto filtrado, a frase de
 * abertura do cabeçalho e o recolhimento das colunas vazias do quadro.
 *
 * Fica fora do componente porque as bordas são de data e de plural — erram em
 * silêncio ("1 contas", "atrasada" contada como "esta semana") — e merecem teste.
 * A moeda entra como função (`formatarMoeda` de `useMoeda`) para respeitar o modo
 * privado sem que a lib conheça o contexto.
 */
import { COLUMNS } from './contasKanban';

const MS_DIA = 24 * 60 * 60 * 1000;

/** Janela da frase "vence nos próximos dias": hoje e os 6 dias seguintes. */
export const DIAS_JANELA = 7;

/** Colunas de prazo curto que, vazias, viram uma única linha no quadro. */
const COLUNAS_URGENTES = ['atrasadas', 'hoje', 'amanha', 'vence_2_dias', 'vence_3_dias'];

/** Colunas que existem mesmo vazias: são alvo de soltar (arrastar para pagar). */
export const COLUNAS_ALVO = ['pagas'];

/**
 * Dias entre hoje e o vencimento (negativo = vencida); `null` sem data válida.
 *
 * @param {{data_vencimento?: string}} conta
 * @param {Date} [hoje]
 * @returns {number|null}
 */
export function diasAteVencimento(conta, hoje = new Date()) {
  const data = conta?.data_vencimento;
  if (!data || typeof data !== 'string') return null;
  const partes = data.split('-');
  if (partes.length < 3) return null;
  const [ano, mes, dia] = partes.map(Number);
  const vencimento = new Date(ano, mes - 1, dia);
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((vencimento - base) / MS_DIA);
}

const somar = (contas) => ({
  quantidade: contas.length,
  total: contas.reduce((acc, c) => acc + Number(c.valor ?? 0), 0),
});

/**
 * Totais do conjunto à vista (o mesmo recorte do filtro, no quadro e na tabela).
 *
 * `pendentes` inclui as atrasadas, como os antigos cartões de KPI; `semana` são as
 * pendentes que vencem de hoje até `DIAS_JANELA - 1` dias.
 *
 * @param {Array<Object>} contas
 * @param {Date} [hoje]
 * @returns {{total: number, pendentes: {quantidade: number, total: number}, atrasadas: {quantidade: number, total: number}, semana: {quantidade: number, total: number}, pagas: {quantidade: number, total: number}}}
 */
export function resumirContas(contas = [], hoje = new Date()) {
  const lista = (contas ?? []).filter(Boolean);
  const abertas = lista.filter((c) => !c.pago);
  const dias = (c) => diasAteVencimento(c, hoje);
  return {
    total: lista.length,
    pendentes: somar(abertas),
    atrasadas: somar(abertas.filter((c) => dias(c) !== null && dias(c) < 0)),
    semana: somar(abertas.filter((c) => dias(c) !== null && dias(c) >= 0 && dias(c) < DIAS_JANELA)),
    pagas: somar(lista.filter((c) => c.pago)),
  };
}

const contas = (n) => `${n} ${n === 1 ? 'conta' : 'contas'}`;

/**
 * Frase do título: prioriza o que exige ação (atrasadas, depois o que vence logo) e
 * completa com o que já foi pago.
 *
 * @param {ReturnType<typeof resumirContas>} resumo
 * @param {(valor: number) => string} formatarMoeda
 * @returns {{destaque: string, complemento: string|null, tom: 'negativo'|'aviso'|'neutro'}}
 *   `destaque` abre a frase (o `tom` pinta só ele); `complemento` segue em texto normal.
 */
export function fraseAbertura(resumo, formatarMoeda) {
  const { total, pendentes, atrasadas, semana, pagas } = resumo;
  const complemento = pagas.quantidade > 0 && pendentes.quantidade > 0
    ? `Você já pagou ${formatarMoeda(pagas.total)} em ${contas(pagas.quantidade)}.`
    : null;

  if (total === 0) return { destaque: 'Nenhuma conta neste filtro.', complemento: null, tom: 'neutro' };
  if (atrasadas.quantidade > 0) {
    const verbo = atrasadas.quantidade === 1 ? 'atrasada soma' : 'atrasadas somam';
    return {
      destaque: `${contas(atrasadas.quantidade)} ${verbo} ${formatarMoeda(atrasadas.total)}.`,
      complemento,
      tom: 'negativo',
    };
  }
  if (semana.quantidade > 0) {
    const verbo = semana.quantidade === 1 ? 'vence' : 'vencem';
    return {
      destaque: `${contas(semana.quantidade)} ${verbo} nos próximos ${DIAS_JANELA} dias: ${formatarMoeda(semana.total)}.`,
      complemento,
      tom: 'aviso',
    };
  }
  if (pendentes.quantidade > 0) {
    return { destaque: `Nada vence nos próximos ${DIAS_JANELA} dias.`, complemento, tom: 'neutro' };
  }
  return {
    destaque: `Tudo pago: ${formatarMoeda(pagas.total)} em ${contas(pagas.quantidade)}.`,
    complemento: null,
    tom: 'neutro',
  };
}

/**
 * Colunas do quadro que aparecem: as que têm contas e as que são alvo de soltar.
 *
 * @param {Record<string, Array<Object>>} porColuna Saída de `agruparPorColuna`.
 * @returns {typeof COLUMNS}
 */
export function colunasVisiveis(porColuna) {
  return COLUMNS.filter((col) => COLUNAS_ALVO.includes(col.id) || (porColuna[col.id]?.length ?? 0) > 0);
}

/**
 * Linha que substitui as colunas recolhidas. Fala das de prazo curto, que são as que
 * o usuário procura; `null` quando nenhuma delas está vazia.
 *
 * @param {Record<string, Array<Object>>} porColuna
 * @returns {string|null}
 */
export function fraseColunasVazias(porColuna) {
  const vazia = (id) => (porColuna[id]?.length ?? 0) === 0;
  const atrasadasVazia = vazia('atrasadas');
  const proximas = COLUNAS_URGENTES.slice(1);
  const proximasVazias = proximas.filter(vazia);

  if (atrasadasVazia && proximasVazias.length === proximas.length) {
    return 'Nada atrasado nem vencendo nos próximos 3 dias.';
  }
  const rotulos = [
    ...(atrasadasVazia ? ['Atrasadas'] : []),
    ...COLUMNS.filter((c) => proximasVazias.includes(c.id)).map((c) => c.label),
  ];
  if (rotulos.length === 0) return null;
  return `Sem contas em: ${rotulos.join(', ')}.`;
}

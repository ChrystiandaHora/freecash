/**
 * Regras puras da tela "Copiar mês" (ver docs/contas.md, "Copiar mês").
 *
 * Meses circulam como "AAAA-MM". Um item da cópia tem a forma
 * `{ conta_id, selecionado, modo_valor, valor_manual, fontes, substituicoes, recriar }`, onde
 * `fontes` mapeia mês anterior → id da conta usada na média, `substituicoes` mapeia
 * mês de destino → id da conta existente a atualizar ('' = criar nova) e `recriar`
 * mapeia mês de destino → true quando essa conta deve ser excluída e recriada.
 *
 * O backend revalida tudo; estas funções existem para a prévia mostrar exatamente
 * o que será gravado, com o mesmo arredondamento (meio centavo para cima).
 */
import { NOMES_DOS_MESES, deslocarMes } from './datas';

export const MAX_MESES = 12;
export const MESES_ANTERIORES = { media2: 1, media3: 2 };
export const MODOS_VALOR = [
  { valor: 'origem', rotulo: 'Origem' },
  { valor: 'media2', rotulo: 'Média 2' },
  { valor: 'media3', rotulo: 'Média 3' },
  { valor: 'manual', rotulo: 'Manual' },
];

/** @param {string} dataIso @returns {string} */
export const mesDe = (dataIso) => String(dataIso ?? '').slice(0, 7);

/**
 * @param {string} mes "AAAA-MM"
 * @param {number} n Meses a somar (pode ser negativo).
 * @returns {string}
 */
export function somarMeses(mes, n) {
  const [ano, m] = mes.split('-').map(Number);
  const destino = deslocarMes(ano, m, n);
  return `${destino.ano}-${String(destino.mes).padStart(2, '0')}`;
}

/** "2026-12" → "dezembro de 2026". */
export function rotuloMes(mes) {
  const [ano, m] = mes.split('-').map(Number);
  return `${NOMES_DOS_MESES[m - 1]} de ${ano}`;
}

/**
 * Vencimento que a cópia terá no mês de destino: mesmo dia, ou o último dia do mês
 * quando ele for mais curto (mesma regra do `add_months` do backend).
 *
 * @param {string} dataOrigem "AAAA-MM-DD"
 * @param {string} mes "AAAA-MM"
 * @returns {string} "AAAA-MM-DD"
 */
export function vencimentoNoMes(dataOrigem, mes) {
  const [ano, m] = mes.split('-').map(Number);
  const ultimoDia = new Date(ano, m, 0).getDate();
  const dia = Math.min(Number(dataOrigem.slice(8, 10)), ultimoDia);
  return `${mes}-${String(dia).padStart(2, '0')}`;
}

/** Meses depois da origem até o final, inclusive. @returns {string[]} */
export function mesesDestino(origem, final) {
  const meses = [];
  for (let mes = somarMeses(origem, 1); mes <= final; mes = somarMeses(mes, 1)) meses.push(mes);
  return meses;
}

/** Meses anteriores à origem que a média escolhida pode usar, do mais antigo ao mais recente. */
export function mesesDaMedia(origem, modo) {
  const quantidade = MESES_ANTERIORES[modo] ?? 0;
  return Array.from({ length: quantidade }, (_, i) => somarMeses(origem, i - quantidade));
}

const semCartaoNemEvento = (c) => !c.cartao && !c.eh_fatura_cartao && !c.evento;

/** Despesa avulsa que pode ser origem da cópia. */
export const ehCopiavel = (c) => semCartaoNemEvento(c) && !c.recorrencia;

/** Lançamento de mês anterior que pode entrar na média; pago ou não, como no backend. */
export const ehFonteDeMedia = semCartaoNemEvento;

/** Despesa que pode receber o valor novo no destino. */
export const ehSubstituivel = (c) => semCartaoNemEvento(c) && !c.pago;

/** @param {{id: number}} conta @returns {object} Item com os padrões do passo 1. */
export const novoItem = (conta) => ({
  conta_id: conta.id,
  selecionado: true,
  modo_valor: 'origem',
  valor_manual: '',
  fontes: {},
  substituicoes: {},
  recriar: {},
});

// Maior valor que cabe em Conta.valor no backend (12 dígitos, 2 decimais)
const MAX_CENTAVOS = 999999999999;
// Pontos como milhar ("1.500", "1.234.567") quando não há vírgula
const SO_MILHAR = /^\d{1,3}(\.\d{3})+$/;

/** Converte "1.234,56", "1.500" ou "1234.56" em notação com ponto decimal; '' se não for número. */
export function normalizarValor(texto) {
  const bruto = String(texto ?? '').trim();
  let limpo = bruto;
  if (bruto.includes(',')) limpo = bruto.replace(/\./g, '').replace(',', '.');
  else if (SO_MILHAR.test(bruto)) limpo = bruto.replace(/\./g, '');
  return /^\d+(\.\d+)?$/.test(limpo) ? limpo : '';
}

/**
 * Centavos de um decimal em texto, com meio centavo para cima — o mesmo
 * ROUND_HALF_UP do backend, sem o erro binário de `Number(x) * 100`.
 */
function emCentavos(texto) {
  const [inteiro, fracao = ''] = String(texto).split('.');
  const casas = `${fracao}000`;
  const centavos = Number(inteiro) * 100 + Number(casas.slice(0, 2));
  return Number(casas[2]) >= 5 ? centavos + 1 : centavos;
}

/**
 * Valor que as cópias do item vão receber.
 *
 * @returns {number|null} null quando o valor manual é inválido.
 */
export function calcularValor(item, origem, contasPorId) {
  if (item.modo_valor === 'manual') {
    const normalizado = normalizarValor(item.valor_manual);
    const centavos = normalizado ? emCentavos(normalizado) : 0;
    return centavos > 0 && centavos <= MAX_CENTAVOS ? centavos / 100 : null;
  }
  const fontes = mesesDaMedia(mesDe(origem.data_vencimento), item.modo_valor)
    .map((mes) => contasPorId.get(Number(item.fontes[mes])))
    .filter(Boolean);
  const centavos = [origem, ...fontes].map((c) => emCentavos(c.valor));
  const media = centavos.reduce((a, b) => a + b, 0) / centavos.length;
  return Math.floor(media + 0.5) / 100;
}

/**
 * Contas do mês que o item pode substituir: sem as já escolhidas por outro item marcado
 * e sem as marcadas para excluir (`excluir` mapeia id → true).
 */
export function opcoesDeSubstituicao(mes, contaId, itens, contas, excluir = {}) {
  const usadas = new Set(
    itens
      .filter((i) => i.selecionado && i.conta_id !== contaId && i.substituicoes[mes])
      .map((i) => Number(i.substituicoes[mes])),
  );
  return contas.filter(
    (c) => mesDe(c.data_vencimento) === mes && ehSubstituivel(c) && !usadas.has(c.id) && !excluir[c.id],
  );
}

const porVencimento = (a, b) => a.data_vencimento.localeCompare(b.data_vencimento) || a.id - b.id;

/**
 * Contas já lançadas no mês que podem ser excluídas: pendentes, avulsas, não recorrentes
 * e não escolhidas em "Substitui" por um item marcado. Ordenadas por vencimento.
 */
export function excluiveisDoMes(mes, itens, contas) {
  const escolhidas = new Set(
    itens.filter((i) => i.selecionado && i.substituicoes[mes]).map((i) => Number(i.substituicoes[mes])),
  );
  return contas
    .filter((c) => mesDe(c.data_vencimento) === mes && ehSubstituivel(c) && !c.recorrencia && !escolhidas.has(c.id))
    .sort(porVencimento);
}

/** Ids marcados para excluir que ainda são excluíveis em algum mês de destino. @returns {number[]} */
export function idsAExcluir(excluir, meses, itens, contas) {
  return meses.flatMap((mes) => excluiveisDoMes(mes, itens, contas).filter((c) => excluir[c.id]).map((c) => c.id));
}

/** Mensagens que impedem avançar do passo 1. @returns {string[]} */
export function problemasDoPasso1(itens, contasPorId) {
  const marcados = itens.filter((i) => i.selecionado);
  if (marcados.length === 0) return ['Marque ao menos uma conta para copiar.'];
  return marcados
    .filter((i) => i.modo_valor === 'manual' && calcularValor(i, contasPorId.get(i.conta_id), contasPorId) === null)
    .map((i) => `${contasPorId.get(i.conta_id).descricao}: informe um valor maior que zero.`);
}

/** Ocorrência de recorrência só pode ter o valor atualizado, nunca ser excluída aqui. */
export const podeRecriar = (conta) => Boolean(conta) && !conta.recorrencia;

/** Se a conta escolhida no mês será excluída e substituída por uma cópia nova. */
export function recriaNoMes(item, mes, contasPorId) {
  const alvoId = item.substituicoes[mes];
  return Boolean(alvoId && item.recriar?.[mes] && podeRecriar(contasPorId.get(Number(alvoId))));
}

/**
 * Quantas contas serão criadas, atualizadas e excluídas.
 *
 * @param {number[]} [excluir] Ids de `idsAExcluir`.
 */
export function resumirCopia(itens, meses, contasPorId, excluir = []) {
  const marcados = itens.filter((i) => i.selecionado);
  const contar = (teste) => marcados.reduce((soma, item) => soma + meses.filter((mes) => teste(item, mes)).length, 0);
  const recriadas = contar((item, mes) => recriaNoMes(item, mes, contasPorId));
  const substituidas = contar((item, mes) => item.substituicoes[mes]) - recriadas;
  return {
    criadas: marcados.length * meses.length - substituidas,
    substituidas,
    excluidas: recriadas + excluir.length,
  };
}

/** Corpo de `POST /contas-pagar/copiar/`; `excluir` vem de `idsAExcluir`. */
export function montarPayload({ origem, mesFinal, meses, itens, contasPorId, excluir = [] }) {
  return {
    origem,
    mes_final: mesFinal,
    excluir,
    itens: itens.filter((i) => i.selecionado).map((i) => ({
      conta_id: i.conta_id,
      modo_valor: i.modo_valor,
      valor_manual: i.modo_valor === 'manual' ? normalizarValor(i.valor_manual) : null,
      fontes_media: mesesDaMedia(origem, i.modo_valor).map((mes) => i.fontes[mes]).filter(Boolean).map(Number),
      substituicoes: Object.fromEntries(
        meses.filter((mes) => i.substituicoes[mes]).map((mes) => [mes, Number(i.substituicoes[mes])]),
      ),
      recriar: meses.filter((mes) => recriaNoMes(i, mes, contasPorId)),
    })),
  };
}

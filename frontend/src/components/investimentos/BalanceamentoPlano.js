/**
 * Conta do "Aporte Mágico" da tela de Balanceamento, sem DOM nem React.
 *
 * Saiu da página como estava, para que a tela possa ser dividida em componentes sem
 * tocar no algoritmo. A ordem das etapas importa:
 *
 * 1. Cada ativo incluído acima da meta do patrimônio futuro (atual + aporte) gera uma
 *    venda em cotas inteiras do excesso; o caixa dessas vendas soma-se ao aporte.
 * 2. O orçamento é gasto uma cota por vez, sempre no ativo com maior déficit
 *    (meta − peso simulado) cuja cota ainda caiba no que sobra. Para quando nenhuma
 *    cota cabe ou ao atingir o teto de iterações.
 *
 * Ativos desmarcados pelo usuário, ou com queda relevante ainda não confirmada, ficam
 * fora das duas etapas (ver docs/proposta-sinais-realizacao.md).
 */
import { suspendeAporte } from '../../lib/sinais';

// Trava de segurança do laço guloso, mantida do cálculo original
const MAX_ITERACOES = 10000;
const CENTAVO = 0.01;

/** Porcentagem com duas casas e vírgula, como a tela sempre mostrou. */
export function formatPct(value) {
  const num = parseFloat(value) || 0;
  return num.toFixed(2).replace('.', ',') + '%';
}

/**
 * @param {object} params
 * @param {Array<object>} params.ativos Ativos de todas as classes da carteira em foco.
 * @param {number} params.totalPatrimonio
 * @param {number} params.aporte Valor que o usuário quer aportar.
 * @param {Record<number, number>|null} params.metasEmEdicao Metas da edição em curso; null usa as salvas.
 * @param {Set<number>} params.excluidos Ativos desmarcados em "Aplicar".
 * @param {Set<number>} params.quedasConfirmadas Ativos com queda relevante que o usuário incluiu mesmo assim.
 * @returns {{alocacao: Array<object>, totalCompras: number, totalVendas: number,
 *   aporteLiquido: number, futuroPatrimonio: number, saldoRestante: number}}
 */
export function calcularPlanoDeAporte({
  ativos,
  totalPatrimonio,
  aporte,
  metasEmEdicao,
  excluidos,
  quedasConfirmadas,
}) {
  const estado = ativos.map((at) => {
    const meta = (metasEmEdicao ? metasEmEdicao[at.id] : at.meta_porcentagem) ?? 0;
    const aporteSuspenso = suspendeAporte(at.sinal) && !quedasConfirmadas.has(at.id);
    return {
      ...at,
      meta,
      qtdComprar: 0,
      aporte: 0,
      isExcluded: excluidos.has(at.id) || aporteSuspenso,
      aporteSuspenso,
      cotacao: at.preco_atual ?? 0,
    };
  });

  const finalPatrimonio = totalPatrimonio + aporte;

  // Etapa 1: vendas do excesso, em cotas inteiras
  let caixaVendas = 0;
  estado.forEach((at) => {
    if (at.isExcluded) return;
    const diferencaIdeal = (at.meta / 100) * finalPatrimonio - at.valor_atual;
    if (diferencaIdeal < -CENTAVO) {
      const qtdVender = at.cotacao > 0 ? Math.floor(-diferencaIdeal / at.cotacao) : 0;
      const venda = qtdVender * at.cotacao;
      at.qtdComprar = -qtdVender;
      at.aporte = -venda;
      caixaVendas += venda;
    }
  });

  // Etapa 2: uma cota por vez no maior déficit que ainda cabe no orçamento
  let saldoRestante = aporte + caixaVendas;
  let iteracoes = 0;
  while (saldoRestante > 0 && iteracoes < MAX_ITERACOES) {
    iteracoes++;
    let melhor = -1;
    let maiorDeficit = -Infinity;
    for (let i = 0; i < estado.length; i++) {
      const at = estado[i];
      if (at.isExcluded) continue;
      if (at.cotacao <= 0 || at.cotacao > saldoRestante) continue;
      const pesoAtual = finalPatrimonio > 0 ? ((at.valor_atual + at.aporte) / finalPatrimonio) * 100 : 0;
      const deficit = at.meta - pesoAtual;
      if (deficit > maiorDeficit) {
        maiorDeficit = deficit;
        melhor = i;
      }
    }
    if (melhor === -1) break;
    const escolhido = estado[melhor];
    escolhido.qtdComprar += 1;
    escolhido.aporte = escolhido.qtdComprar * escolhido.cotacao;
    saldoRestante -= escolhido.cotacao;
  }

  const alocacao = estado.map((at) => {
    const valorIdeal = (at.meta / 100) * finalPatrimonio;
    const diferencaIdeal = valorIdeal - at.valor_atual;
    const isOverAllocated = at.aporte < -CENTAVO;
    return {
      ...at,
      valorIdeal,
      diferencaIdeal,
      isOverAllocated,
      excesso: isOverAllocated ? -at.aporte : 0,
      qtdIdealVender: isOverAllocated ? -at.qtdComprar : 0,
      qtdIdealComprar: !isOverAllocated && at.cotacao > 0 ? Math.floor(diferencaIdeal / at.cotacao) : 0,
      aporteIdeal: Math.max(0, diferencaIdeal),
    };
  });

  const totalCompras = alocacao.reduce((s, a) => s + (a.aporte > 0 ? a.aporte : 0), 0);
  const totalVendas = alocacao.reduce((s, a) => s + (a.aporte < 0 ? -a.aporte : 0), 0);
  const aporteLiquido = totalCompras - totalVendas;
  return {
    alocacao,
    totalCompras,
    totalVendas,
    aporteLiquido,
    futuroPatrimonio: totalPatrimonio + aporteLiquido,
    saldoRestante,
  };
}

/**
 * Ordens do plano em forma de lista legível: vendas primeiro (elas financiam as
 * compras), cada grupo do maior valor para o menor.
 *
 * @param {Array<object>} alocacao Saída de `calcularPlanoDeAporte`.
 * @returns {{id: number, tipo: 'compra'|'venda', ticker: string, quantidade: number, valor: number}[]}
 */
export function ordensDoPlano(alocacao) {
  const vendas = alocacao
    .filter((at) => at.isOverAllocated)
    .map((at) => ({ id: at.id, tipo: 'venda', ticker: at.ticker, quantidade: at.qtdIdealVender, valor: at.excesso }));
  const compras = alocacao
    .filter((at) => !at.isOverAllocated && at.qtdComprar > 0 && at.aporte > CENTAVO)
    .map((at) => ({ id: at.id, tipo: 'compra', ticker: at.ticker, quantidade: at.qtdComprar, valor: at.aporte }));
  const porValor = (a, b) => b.valor - a.valor;
  return [...vendas.sort(porValor), ...compras.sort(porValor)];
}

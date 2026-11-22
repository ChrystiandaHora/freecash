import { describe, expect, it } from 'vitest';

import { calcularPlanoDeAporte, formatPct, ordensDoPlano } from './BalanceamentoPlano';

const ativo = (id, ticker, valor_atual, preco_atual, meta_porcentagem, extra = {}) => ({
  id, ticker, valor_atual, preco_atual, meta_porcentagem, ...extra,
});

const base = {
  totalPatrimonio: 1000,
  metasEmEdicao: null,
  excluidos: new Set(),
  quedasConfirmadas: new Set(),
};

describe('calcularPlanoDeAporte', () => {
  it('compra cota a cota no maior déficit e devolve o que não coube', () => {
    const ativos = [ativo(1, 'AAA', 500, 10, 50), ativo(2, 'BBB', 500, 30, 50)];

    const plano = calcularPlanoDeAporte({ ...base, ativos, aporte: 100 });

    const [a, b] = plano.alocacao;
    expect(a.qtdComprar * 10 + b.qtdComprar * 30).toBe(plano.totalCompras);
    expect(plano.totalCompras + plano.saldoRestante).toBeCloseTo(100);
    expect(plano.saldoRestante).toBeLessThan(10);
    expect(plano.totalVendas).toBe(0);
  });

  it('vende o excesso em cotas inteiras e usa o caixa nas compras', () => {
    const ativos = [ativo(1, 'AAA', 800, 10, 50), ativo(2, 'BBB', 200, 10, 50)];

    const plano = calcularPlanoDeAporte({ ...base, ativos, aporte: 0 });

    expect(plano.alocacao[0]).toMatchObject({ isOverAllocated: true, qtdIdealVender: 30, excesso: 300 });
    expect(plano.alocacao[1].qtdComprar).toBe(30);
    expect(plano.aporteLiquido).toBe(0);
  });

  it('deixa de fora o ativo desmarcado e o com queda relevante não confirmada', () => {
    const ativos = [
      ativo(1, 'AAA', 0, 10, 50),
      ativo(2, 'BBB', 0, 10, 50, { sinal: { queda_relevante: true } }),
    ];

    const suspenso = calcularPlanoDeAporte({ ...base, totalPatrimonio: 0, ativos, aporte: 100, excluidos: new Set([1]) });
    expect(suspenso.alocacao.every((a) => a.isExcluded)).toBe(true);
    expect(suspenso.alocacao[1].aporteSuspenso).toBe(true);
    expect(suspenso.totalCompras).toBe(0);

    const confirmado = calcularPlanoDeAporte({
      ...base, totalPatrimonio: 0, ativos, aporte: 100, quedasConfirmadas: new Set([2]),
    });
    expect(confirmado.alocacao[1].isExcluded).toBe(false);
  });

  it('usa as metas em edição quando há edição em curso', () => {
    const ativos = [ativo(1, 'AAA', 500, 10, 50), ativo(2, 'BBB', 500, 10, 50)];

    const plano = calcularPlanoDeAporte({ ...base, ativos, aporte: 0, metasEmEdicao: { 1: 100, 2: 0 } });

    expect(plano.alocacao[1].isOverAllocated).toBe(true);
    expect(plano.alocacao[0].qtdComprar).toBe(50);
  });
});

describe('ordensDoPlano', () => {
  it('lista vendas antes das compras, do maior valor para o menor', () => {
    const alocacao = [
      { id: 1, ticker: 'AAA', isOverAllocated: false, qtdComprar: 2, aporte: 20 },
      { id: 2, ticker: 'BBB', isOverAllocated: true, qtdIdealVender: 1, excesso: 5, qtdComprar: -1, aporte: -5 },
      { id: 3, ticker: 'CCC', isOverAllocated: false, qtdComprar: 5, aporte: 50 },
      { id: 4, ticker: 'DDD', isOverAllocated: false, qtdComprar: 0, aporte: 0 },
    ];

    expect(ordensDoPlano(alocacao).map((o) => `${o.tipo} ${o.ticker}`)).toEqual([
      'venda BBB', 'compra CCC', 'compra AAA',
    ]);
  });
});

describe('formatPct', () => {
  it('formata com duas casas e vírgula, tratando vazio como zero', () => {
    expect(formatPct(12.5)).toBe('12,50%');
    expect(formatPct(undefined)).toBe('0,00%');
  });
});

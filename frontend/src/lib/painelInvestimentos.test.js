/**
 * Testes das regras puras do painel de investimentos.
 *
 * A abertura do painel é uma frase sobre o patrimônio; ela precisa tratar a carteira
 * vazia, e a alocação precisa juntar o excedente em "Outras" sem perder valor.
 */
import { describe, expect, it } from 'vitest';

import { alocacaoOrdenada, resumoPatrimonio, rotuloCarteira, rotuloMesISO } from './painelInvestimentos';

describe('resumoPatrimonio', () => {
  it('classifica resultado positivo e negativo pelo sinal da rentabilidade', () => {
    expect(resumoPatrimonio({ total_patrimonio: 110, total_investido: 100, total_rentabilidade: 10 }).situacao).toBe('positivo');
    expect(resumoPatrimonio({ total_patrimonio: 90, total_investido: 100, total_rentabilidade: '-10' }).situacao).toBe('negativo');
  });

  it('reconhece carteira sem nada investido', () => {
    expect(resumoPatrimonio({ total_patrimonio: 0, total_investido: 0, total_rentabilidade: 0 }).situacao).toBe('vazio');
  });

  it('separa o ganho de capital (mercado menos custo) do resultado total', () => {
    const r = resumoPatrimonio({ total_patrimonio: 90, total_investido: 100, total_rentabilidade: -5, total_dividendos: 5 });
    expect(r.ganhoCapital).toBe(-10);
    expect(r.resultado).toBe(-5);
  });
});

describe('alocacaoOrdenada', () => {
  it('ordena por valor e calcula a participação', () => {
    expect(alocacaoOrdenada(['A', 'B'], [25, 75])).toEqual([
      { nome: 'B', valor: 75, pct: 75 },
      { nome: 'A', valor: 25, pct: 25 },
    ]);
  });

  it('junta o excedente em "Outras" sem perder o total', () => {
    const itens = alocacaoOrdenada(['A', 'B', 'C', 'D'], [40, 30, 20, 10], 3);
    expect(itens.map((i) => i.nome)).toEqual(['A', 'B', 'Outras']);
    expect(itens[2].valor).toBe(30);
    expect(itens.reduce((t, i) => t + i.pct, 0)).toBeCloseTo(100);
  });

  it('devolve vazio sem valores', () => {
    expect(alocacaoOrdenada([], [])).toEqual([]);
    expect(alocacaoOrdenada(['A'], [0])).toEqual([]);
  });
});

describe('rotuloMesISO', () => {
  it('abrevia o mês e o ano de uma data ISO', () => {
    expect(rotuloMesISO('2026-07-31')).toBe('Jul/26');
  });

  it('devolve o texto original quando não reconhece', () => {
    expect(rotuloMesISO('julho')).toBe('julho');
    expect(rotuloMesISO('')).toBe('');
  });
});

describe('rotuloCarteira', () => {
  it('prefixa "Carteira" ao nome da corretora', () => {
    expect(rotuloCarteira('XP')).toBe('Carteira XP');
  });

  it('não repete a palavra quando o nome já começa com ela', () => {
    expect(rotuloCarteira('Carteira Padrão')).toBe('Carteira Padrão');
    expect(rotuloCarteira('carteira de dividendos')).toBe('carteira de dividendos');
  });
});

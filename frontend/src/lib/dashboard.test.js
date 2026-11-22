/**
 * Testes das regras puras do painel financeiro (Dashboard).
 *
 * O painel abre com uma frase sobre o mês — "você recebeu, gastou e guardou". A frase
 * muda de verbo quando o mês fecha no vermelho e some quando não há lançamento, para
 * não afirmar "você guardou R$ 0,00" num mês vazio.
 */
import { describe, expect, it } from 'vitest';

import { formatarPercentual, larguraDivergente, normalizarDashboard, resumoDoMes } from './dashboard';

describe('normalizarDashboard', () => {
  it('preenche os campos ausentes sem perder os presentes', () => {
    const dados = normalizarDashboard({ total_receitas: 10, grafico_diario: { labels: ['01'] } });

    expect(dados.total_receitas).toBe(10);
    expect(dados.breakdown_despesas).toEqual([]);
    expect(dados.grafico_diario).toEqual({ labels: ['01'], receitas: [], despesas: [] });
    expect(dados.grafico_projetado.saldos).toEqual([]);
  });

  it('aceita payload ausente', () => {
    expect(normalizarDashboard(undefined).saldo_mes).toBe(0);
  });
});

describe('resumoDoMes', () => {
  it('diz que guardou quando o saldo é positivo', () => {
    expect(resumoDoMes({ total_receitas: 100, total_despesas: 60, saldo_mes: 40 })).toEqual({
      situacao: 'guardou', valor: 40,
    });
  });

  it('diz que fechou no vermelho com o valor absoluto', () => {
    expect(resumoDoMes({ total_receitas: '50.00', total_despesas: '80.00', saldo_mes: '-30.00' })).toEqual({
      situacao: 'vermelho', valor: 30,
    });
  });

  it('reconhece o mês sem nenhum lançamento', () => {
    expect(resumoDoMes({ total_receitas: 0, total_despesas: 0, saldo_mes: 0 }).situacao).toBe('vazio');
  });

  it('trata saldo zero com movimento como guardou zero, não como vazio', () => {
    expect(resumoDoMes({ total_receitas: 50, total_despesas: 50, saldo_mes: 0 }).situacao).toBe('guardou');
  });
});

describe('formatarPercentual', () => {
  it('usa vírgula e sinal de mais nos positivos', () => {
    expect(formatarPercentual(14.06)).toBe('+14,1%');
    expect(formatarPercentual(-9.1)).toBe('-9,1%');
  });

  it('omite o sinal quando pedido', () => {
    expect(formatarPercentual(45.5, { sinal: false })).toBe('45,5%');
  });

  it('trata ausência como zero', () => {
    expect(formatarPercentual(null)).toBe('0,0%');
  });
});

describe('larguraDivergente', () => {
  it('ocupa metade da trilha no maior valor', () => {
    expect(larguraDivergente(200, [200, -100])).toBe(50);
  });

  it('usa o módulo para negativos', () => {
    expect(larguraDivergente(-100, [200, -100])).toBe(25);
  });

  it('não divide por zero quando tudo é zero', () => {
    expect(larguraDivergente(0, [0, 0])).toBe(0);
  });
});

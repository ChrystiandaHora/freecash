/**
 * Testes das regras puras da tela de Transações.
 *
 * O seletor de período é o do Dashboard (códigos relativos a hoje), mas o extrato
 * consulta um mês absoluto; as conversões precisam virar o ano nos dois sentidos e
 * reconhecer o mês vizinho escolhido pelo "Personalizado…".
 */
import { describe, expect, it } from 'vitest';

import { PERIODO_PERSONALIZADO, mesDoPeriodo, nomeDoMes, periodoDoMes, totaisDoExtrato } from './transacoes';

const NOVEMBRO = new Date(2026, 10, 22);
const JANEIRO = new Date(2027, 0, 5);
const DEZEMBRO = new Date(2026, 11, 31);

describe('mesDoPeriodo', () => {
  it('converte atual, anterior e próximo no mês absoluto', () => {
    expect(mesDoPeriodo(0, NOVEMBRO)).toEqual({ mes: 11, ano: 2026 });
    expect(mesDoPeriodo(1, NOVEMBRO)).toEqual({ mes: 10, ano: 2026 });
    expect(mesDoPeriodo(2, NOVEMBRO)).toEqual({ mes: 12, ano: 2026 });
  });

  it('vira o ano para trás e para frente', () => {
    expect(mesDoPeriodo(1, JANEIRO)).toEqual({ mes: 12, ano: 2026 });
    expect(mesDoPeriodo(2, DEZEMBRO)).toEqual({ mes: 1, ano: 2027 });
  });

  it('devolve null para o personalizado', () => {
    expect(mesDoPeriodo(PERIODO_PERSONALIZADO, NOVEMBRO)).toBeNull();
  });
});

describe('periodoDoMes', () => {
  it('reconhece os meses vizinhos de hoje', () => {
    expect(periodoDoMes({ mes: 11, ano: 2026 }, NOVEMBRO)).toBe(0);
    expect(periodoDoMes({ mes: 10, ano: 2026 }, NOVEMBRO)).toBe(1);
    expect(periodoDoMes({ mes: 1, ano: 2027 }, DEZEMBRO)).toBe(2);
  });

  it('trata o mesmo mês de outro ano como personalizado', () => {
    expect(periodoDoMes({ mes: 11, ano: 2025 }, NOVEMBRO)).toBe(PERIODO_PERSONALIZADO);
  });
});

describe('nomeDoMes', () => {
  it('aceita número ou texto com zero à esquerda', () => {
    expect(nomeDoMes(3)).toBe('março');
    expect(nomeDoMes('03')).toBe('março');
  });

  it('devolve vazio para mês inválido', () => {
    expect(nomeDoMes(13)).toBe('');
  });
});

describe('totaisDoExtrato', () => {
  it('soma pelo valor absoluto e separa pelo tipo', () => {
    const lista = [
      { tipo: 'entrada', valor: '9700.00' },
      { tipo: 'saida', valor: '-7000.00' },
      { tipo: 'saida', valor: 122.25 },
    ];

    expect(totaisDoExtrato(lista)).toEqual({ entradas: 9700, saidas: 7122.25, saldo: 2577.75, quantidade: 3 });
  });

  it('fecha negativo quando sai mais do que entra', () => {
    expect(totaisDoExtrato([{ tipo: 'saida', valor: 50 }]).saldo).toBe(-50);
  });

  it('aceita lista vazia ou ausente', () => {
    expect(totaisDoExtrato()).toEqual({ entradas: 0, saidas: 0, saldo: 0, quantidade: 0 });
  });
});

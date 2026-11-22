/**
 * Testes do tema dos gráficos ApexCharts.
 *
 * O tema vem de `resolvedTheme` (useTheme), e não de `document.documentElement` lido
 * no render: lido do DOM, o gráfico não reagia à troca de tema até o próximo
 * remount. As cores seguem os tokens semânticos de `index.css`.
 */
import { describe, expect, it } from 'vitest';

import { opcoesBaseGrafico, paletaGrafico } from './chartTheme';

describe('paletaGrafico', () => {
  it('usa cores diferentes para receita e despesa nos dois temas', () => {
    for (const tema of ['light', 'dark']) {
      const paleta = paletaGrafico(tema);
      expect(paleta.positivo).not.toBe(paleta.negativo);
      expect(paleta.categorias).toHaveLength(7);
    }
  });

  it('clareia o texto dos eixos no escuro', () => {
    expect(paletaGrafico('dark').texto).not.toBe(paletaGrafico('light').texto);
  });

  it('cai no claro para um tema desconhecido', () => {
    expect(paletaGrafico('sepia')).toEqual(paletaGrafico('light'));
  });
});

describe('opcoesBaseGrafico', () => {
  it('liga o modo e o tooltip ao tema pedido', () => {
    const opcoes = opcoesBaseGrafico('dark');
    expect(opcoes.theme.mode).toBe('dark');
    expect(opcoes.tooltip.theme).toBe('dark');
    expect(opcoes.chart.background).toBe('transparent');
  });

  it('mescla as opções específicas sem perder as da base', () => {
    const opcoes = opcoesBaseGrafico('light', {
      chart: { type: 'area' },
      xaxis: { categories: ['1', '2'] },
    });

    expect(opcoes.chart.type).toBe('area');
    expect(opcoes.chart.toolbar.show).toBe(false);
    expect(opcoes.xaxis.categories).toEqual(['1', '2']);
    expect(opcoes.xaxis.labels.style.colors).toBe(paletaGrafico('light').texto);
  });

  it('substitui arrays em vez de mesclar posição a posição', () => {
    const opcoes = opcoesBaseGrafico('light', { colors: ['#000'] });
    expect(opcoes.colors).toEqual(['#000']);
  });

  it('não altera a base entre chamadas', () => {
    opcoesBaseGrafico('light', { chart: { type: 'bar' } });
    expect(opcoesBaseGrafico('light').chart.type).toBeUndefined();
  });
});

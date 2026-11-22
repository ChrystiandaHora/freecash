/**
 * Tema dos gráficos ApexCharts: paleta e opções base por tema (claro/escuro).
 *
 * Cada página montava o seu objeto `options` com hex fixos e lia o tema de
 * `document.documentElement` no render — o gráfico não reagia à troca de tema e as
 * cores divergiam entre telas. Aqui o tema entra como argumento (`resolvedTheme` de
 * `useTheme`) e as cores espelham os tokens semânticos de `index.css`.
 *
 * O ApexCharts não lê variáveis CSS em todas as propriedades (gradiente, tooltip,
 * labels do donut), por isso as cores ficam em hex aqui, ao lado dos tokens.
 */

const PALETAS = Object.freeze({
  light: Object.freeze({
    primaria: '#007acc',
    positivo: '#047857', // --positive
    negativo: '#b91c1c', // --negative
    aviso: '#b45309', // --warning
    texto: '#666666', // --muted-foreground
    grade: '#d9d9d9', // --border
    fatiaBorda: '#ffffff', // --card
    // Categóricas: até 6 categorias + "Outros" (CATEGORIAS_NO_RANKING no backend)
    categorias: Object.freeze(['#0284c7', '#0d9488', '#d97706', '#db2777', '#7c3aed', '#65a30d', '#64748b']),
  }),
  dark: Object.freeze({
    primaria: '#3d9be9',
    positivo: '#34d399',
    negativo: '#f87171',
    aviso: '#fbbf24',
    texto: '#8c8c8c',
    grade: '#2e2e2e',
    fatiaBorda: '#171717',
    categorias: Object.freeze(['#38bdf8', '#2dd4bf', '#fbbf24', '#f472b6', '#a78bfa', '#a3e635', '#94a3b8']),
  }),
});

/**
 * Paleta do tema pedido; tema desconhecido cai no claro.
 *
 * @param {'light'|'dark'|string} tema - Normalmente `resolvedTheme` de `useTheme`.
 * @returns {{primaria: string, positivo: string, negativo: string, aviso: string, texto: string, grade: string, fatiaBorda: string, categorias: string[]}}
 */
export function paletaGrafico(tema) {
  return PALETAS[tema] ?? PALETAS.light;
}

const ehObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

/** Mescla profunda e imutável: arrays e valores do `extra` substituem os da base. */
function mesclar(base, extra) {
  if (!ehObjeto(base) || !ehObjeto(extra)) return extra === undefined ? base : extra;
  const chaves = new Set([...Object.keys(base), ...Object.keys(extra)]);
  return Object.fromEntries([...chaves].map((chave) => [chave, mesclar(base[chave], extra[chave])]));
}

/**
 * Opções base de qualquer gráfico do app, com o específico mesclado por cima.
 *
 * @param {'light'|'dark'|string} tema - Normalmente `resolvedTheme` de `useTheme`.
 * @param {object} [especificas] - Opções do gráfico (tipo, séries, formatadores…).
 * @returns {object} Novo objeto de opções; a base não é alterada.
 */
export function opcoesBaseGrafico(tema, especificas = {}) {
  const modo = tema === 'dark' ? 'dark' : 'light';
  const paleta = paletaGrafico(modo);
  const eixo = { style: { colors: paleta.texto, fontSize: '12px' } };

  const base = {
    chart: {
      toolbar: { show: false },
      fontFamily: 'inherit',
      background: 'transparent',
      animations: { enabled: false },
    },
    dataLabels: { enabled: false },
    xaxis: { labels: eixo, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: eixo },
    grid: { borderColor: paleta.grade, strokeDashArray: 4 },
    legend: { labels: { colors: paleta.texto } },
    theme: { mode: modo },
    tooltip: { theme: modo },
  };
  return mesclar(base, especificas);
}

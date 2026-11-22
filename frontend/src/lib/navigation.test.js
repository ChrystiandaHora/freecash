/**
 * Teste tabelado do matcher de navegação.
 *
 * Um caso por rota real declarada em `src/App.jsx`. É o seguro contra "perdi uma
 * tela": se um caminho deixar de resolver para o grupo/título certo, isto falha.
 *
 * Não precisa de jsdom nem de @testing-library — `lib/navigation.js` é puro.
 */
import { describe, expect, it } from 'vitest';
import { filtrarGruposVisiveis, navGroups, navIndex } from '../config/navigation';
import { buscarItens, findActiveNav, getRouteTitle } from './navigation';
import { helpContent } from '../config/helpContent';

/** [rota, grupo esperado, caminho de menu esperado, título esperado] */
const ROUTES = [
  // Itens que existem no menu ou como link direto.
  ['/', 'acompanhar', '/dashboard', 'Painel'],
  ['/dashboard', 'acompanhar', '/dashboard', 'Painel'],
  ['/eventos', 'planejar', '/eventos', 'Eventos'],
  ['/relatorios', 'acompanhar', '/relatorios', 'Relatórios'],
  ['/contas-pagar', 'lancar', '/contas-pagar', 'Contas a Pagar'],
  ['/contas-kanban', 'planejar', '/contas-kanban', 'Kanban de Contas'],
  ['/cartoes', 'lancar', '/cartoes', 'Meus Cartões'],
  ['/receitas', 'lancar', '/receitas', 'Receitas'],
  ['/transacoes', 'lancar', '/transacoes', 'Transações'],
  ['/simulador', 'planejar', '/simulador', 'Simulador de Gastos'],
  ['/metas', 'planejar', '/metas', 'Metas'],
  ['/investimentos', 'investir', '/investimentos', 'Investimentos'],
  ['/investimentos/ativos', 'investir', '/investimentos/ativos', 'Meus Ativos'],
  ['/investimentos/balanceamento', 'investir', '/investimentos/balanceamento', 'Balanceamento'],
  ['/investimentos/historico', 'investir', '/investimentos/historico', 'Histórico de Ordens'],
  ['/investimentos/classes', 'investir', '/investimentos/classes', 'Classes de Ativos'],
  ['/importar', 'ferramentas', '/importar', 'Importar'],
  ['/compras-cartao', 'lancar', '/compras-cartao', 'Compras no Cartão'],
  ['/backup', 'ferramentas', '/backup', 'Backup'],
  ['/pagamentos', 'lancar', '/pagamentos', 'Formas de Pagamento'],

  // Sub-rotas de formulário que NÃO estão no menu: devem acender o item pai.
  ['/contas-pagar/lote', 'lancar', '/contas-pagar/lote', 'Lançamento em Lote'],
  ['/contas-pagar/novo', 'lancar', '/contas-pagar', 'Contas a Pagar'],
  ['/contas-pagar/editar/42', 'lancar', '/contas-pagar', 'Contas a Pagar'],
  ['/receitas/novo', 'lancar', '/receitas', 'Receitas'],
  ['/receitas/editar/42', 'lancar', '/receitas', 'Receitas'],
  ['/compras-cartao/novo', 'lancar', '/compras-cartao', 'Compras no Cartão'],
  ['/compras-cartao/editar/42', 'lancar', '/compras-cartao', 'Compras no Cartão'],
  ['/eventos/42', 'planejar', '/eventos', 'Eventos'],
  ['/pagamentos/novo', 'lancar', '/pagamentos', 'Formas de Pagamento'],
  ['/pagamentos/editar/42', 'lancar', '/pagamentos', 'Formas de Pagamento'],
  ['/investimentos/ativos/42', 'investir', '/investimentos/ativos', 'Meus Ativos'],
  ['/investimentos/ativos/novo', 'investir', '/investimentos/ativos', 'Meus Ativos'],
  ['/investimentos/ativos/editar/42', 'investir', '/investimentos/ativos', 'Meus Ativos'],
  ['/investimentos/classes/formulario', 'investir', '/investimentos/classes', 'Classes de Ativos'],
  ['/investimentos/historico/novo', 'investir', '/investimentos/historico', 'Histórico de Ordens'],
  ['/investimentos/historico/editar/42', 'investir', '/investimentos/historico', 'Histórico de Ordens'],
];

describe('findActiveNav', () => {
  it.each(ROUTES)('%s → grupo %s, item %s', (pathname, groupId, activePath) => {
    const hit = findActiveNav(pathname, navIndex);
    expect(hit, `nenhum item de menu casou ${pathname}`).not.toBeNull();
    expect(hit.groupId).toBe(groupId);
    expect(hit.item.path).toBe(activePath);
  });

  it('não casa caminho que só compartilha prefixo textual (fronteira de segmento)', () => {
    // O matcher antigo, com startsWith(item.path) sem barra, casava estes.
    expect(findActiveNav('/contas-pagarolho', navIndex)).toBeNull();
    expect(findActiveNav('/metasx', navIndex)).toBeNull();
    expect(findActiveNav('/investimentos/ativos-antigos', navIndex)?.item.path).not.toBe(
      '/investimentos/ativos'
    );
  });

  it('/investimentos é exato: não rouba o realce das suas subtelas', () => {
    const entry = navIndex.find((e) => e.item.path === '/investimentos');
    expect(entry.exact).toBe(true);
    expect(findActiveNav('/investimentos/ativos', navIndex).item.path).toBe('/investimentos/ativos');
  });

  it('rota desconhecida não casa nada', () => {
    expect(findActiveNav('/rota-inexistente', navIndex)).toBeNull();
  });
});

describe('getRouteTitle', () => {
  it.each(ROUTES)('%s → "%s"', (pathname, _groupId, _activePath, title) => {
    expect(getRouteTitle(pathname, navIndex)).toBe(title);
  });

  it('cai em FreeCash quando a rota é desconhecida', () => {
    expect(getRouteTitle('/rota-inexistente', navIndex)).toBe('FreeCash');
  });
});

describe('integridade da config', () => {
  const items = navGroups.flatMap((g) => g.items);

  it('tem os 6 grupos e os 26 itens esperados em navGroups', () => {
    // Cinco grupos por tarefa e Administração, marcado com `adminOnly`.
    expect(navGroups).toHaveLength(6);
    expect(items).toHaveLength(26);
  });

  it('esconde o grupo administrativo de quem não é administrador', () => {
    expect(filtrarGruposVisiveis(true)).toHaveLength(6);

    const semAdmin = filtrarGruposVisiveis(false);
    expect(semAdmin).toHaveLength(5);
    expect(semAdmin.some((g) => g.adminOnly)).toBe(false);
  });

  it('mantém os itens de cada grupo em ordem alfabética pt-BR', () => {
    for (const grupo of navGroups) {
      const nomes = grupo.items.map((i) => i.name);
      const ordenados = [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      expect(nomes, `grupo ${grupo.id}`).toEqual(ordenados);
    }
  });

  it('não repete caminhos dentro de navGroups', () => {
    const paths = items.map((i) => i.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('todo item tem entrada de ajuda contextual em helpContent', () => {
    const allItems = items;
    const missing = allItems.filter((i) => !(i.path in helpContent)).map((i) => i.path);
    expect(missing).toEqual([]);
  });
});

describe('buscarItens', () => {
  const itens = [
    { name: 'Meus Cartões', descricao: 'Limites e faturas', grupo: 'Lançar' },
    { name: 'Metas', descricao: 'Reserva e objetivos', grupo: 'Planejar' },
  ];

  it('acha pelo nome sem acento nem caixa', () => {
    expect(buscarItens('CARTOES', itens).map((i) => i.name)).toEqual(['Meus Cartões']);
  });

  it('acha pela descrição e pelo grupo', () => {
    expect(buscarItens('faturas', itens)).toHaveLength(1);
    expect(buscarItens('planejar', itens).map((i) => i.name)).toEqual(['Metas']);
  });

  it('devolve tudo com termo vazio', () => {
    expect(buscarItens('   ', itens)).toHaveLength(2);
  });
});

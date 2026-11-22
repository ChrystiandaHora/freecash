/**
 * Fonte única de verdade da navegação autenticada.
 *
 * Absorveu a tabela `routeTitles` que antes vivia duplicada no DashboardLayout:
 * as duas cobriam exatamente os mesmos 18 caminhos, e o matcher que o título da
 * aba precisa é o mesmo que o estado ativo precisa. Só 6 itens divergiam do
 * rótulo do menu, e esses carregam `docTitle`.
 *
 * O campo `icon` aparece nos links diretos da barra, no painel "Mais" e na busca.
 */
import {
  LayoutDashboard,
  FileText,
  FileSpreadsheet,
  KanbanSquare,
  CreditCard,
  Coins,
  List,
  Clock as ClockIcon,
  Target,
  Activity,
  Gem,
  Wallet,
  Scale,
  History,
  Layers,
  UploadCloud,
  Inbox,
  CheckSquare,
  DownloadCloud,
  Settings,
  Users,
  BarChart3,
  CalendarClock,
  TrendingUp,
  Rows3,
  Sparkles,
} from 'lucide-react';
import { buildNavIndex } from '../lib/navigation';

/**
 * Grupos de navegação, por tarefa: acompanhar, lançar, planejar, investir e ferramentas.
 *
 * No desktop, as telas de `PRINCIPAIS` viram links diretos na barra e o resto fica no
 * painel "Mais", agrupado por estes grupos; no celular, os grupos viram o acordeão.
 * O agrupamento por tarefa (e não por área) saiu do protótipo da navbar — ver branch
 * `prototype/navbar-redesign`.
 *
 * - `descricao`: linha curta exibida no painel "Mais" e na busca rápida.
 * - `docTitle`: sobrescreve `name` no `document.title` (WCAG 2.4.2).
 * - `aliases`: caminhos extras que ativam o item.
 * - `exact`: escape hatch; por padrão é derivado em `buildNavIndex`.
 * - `adminOnly`: o grupo só é renderizado para quem tem `is_staff`.
 *
 * Os itens de cada grupo ficam em ordem alfabética (pt-BR, acento ignorado) — é a
 * ordem em que o painel os desenha, e `navigation.test.js` a trava. A ordem daqui
 * não influencia o casamento de rota: `buildNavIndex` reordena por especificidade.
 */
export const navGroups = [
  {
    id: 'acompanhar',
    label: 'Acompanhar',
    items: [
      { name: 'Calendário', path: '/calendario', icon: CalendarClock, docTitle: 'Calendário de Pagamentos', descricao: 'Vencimentos dia a dia' },
      { name: 'Horizonte de Saldos', path: '/horizonte-saldos', icon: TrendingUp, descricao: 'Como o saldo evolui nos próximos meses' },
      { name: 'Painel', path: '/dashboard', icon: LayoutDashboard, aliases: ['/'], descricao: 'O mês em uma frase' },
      { name: 'Relatórios', path: '/relatorios', icon: FileText, descricao: 'DRE, fluxo de caixa e sazonalidade' },
    ],
  },
  {
    id: 'lancar',
    label: 'Lançar',
    items: [
      { name: 'Compras no Cartão', path: '/compras-cartao', icon: CheckSquare, descricao: 'Compras que compõem a fatura' },
      // `exact: false` explícito: com a rota de lote no índice, a derivação
      // automática marcaria este item como exato e os formulários filhos
      // (`/novo`, `/editar/:id`) ficariam sem título e sem estado ativo.
      { name: 'Contas a Pagar', path: '/contas-pagar', icon: FileSpreadsheet, exact: false, descricao: 'O que vence e o que já foi pago' },
      { name: 'Formas de Pagamento', path: '/pagamentos', icon: Settings, descricao: 'Ajustes de pagamento' },
      { name: 'Lançamento em Lote', path: '/contas-pagar/lote', icon: Rows3, descricao: 'Várias contas de uma vez' },
      { name: 'Meus Cartões', path: '/cartoes', icon: CreditCard, descricao: 'Limites e faturas' },
      { name: 'Receitas', path: '/receitas', icon: Coins, descricao: 'Salário, freelas e recorrências' },
      { name: 'Transações', path: '/transacoes', icon: List, descricao: 'Extrato de entradas e saídas' },
    ],
  },
  {
    id: 'planejar',
    label: 'Planejar',
    items: [
      { name: 'Eventos', path: '/eventos', icon: Sparkles, exact: false, descricao: 'Viagens e gastos fora do orçamento' },
      { name: 'Kanban de Contas', path: '/contas-kanban', icon: KanbanSquare, descricao: 'Contas como quadro de tarefas' },
      { name: 'Metas', path: '/metas', icon: Target, descricao: 'Reserva, aposentadoria e objetivos' },
      { name: 'Simulador de Gastos', path: '/simulador', icon: ClockIcon, descricao: 'E se eu gastar isso?' },
    ],
  },
  {
    id: 'investir',
    label: 'Investir',
    items: [
      { name: 'Balanceamento', path: '/investimentos/balanceamento', icon: Scale, descricao: 'Onde aportar agora' },
      { name: 'Carteiras', path: '/investimentos/carteiras', icon: Wallet, descricao: 'Corretoras e custódias' },
      { name: 'Classes de Ativos', path: '/investimentos/classes', icon: Layers, descricao: 'Como os ativos se classificam' },
      { name: 'Histórico de Ordens', path: '/investimentos/historico', icon: History, descricao: 'Compras, vendas e proventos' },
      { name: 'Investimentos', path: '/investimentos', icon: Activity, descricao: 'Patrimônio e rentabilidade' },
      { name: 'Meus Ativos', path: '/investimentos/ativos', icon: Gem, descricao: 'Posição por papel' },
    ],
  },
  {
    id: 'ferramentas',
    label: 'Ferramentas',
    items: [
      { name: 'Backup', path: '/backup', icon: DownloadCloud, descricao: 'Exportar e restaurar dados' },
      { name: 'Conciliação', path: '/conciliacao', icon: Inbox, docTitle: 'Conciliação de Extratos', descricao: 'Bater extrato com lançamentos' },
      { name: 'Importar', path: '/importar', icon: UploadCloud, descricao: 'Extratos e faturas em PDF' },
    ],
  },
  {
    id: 'administracao',
    label: 'Administração',
    adminOnly: true,
    items: [
      { name: 'Contas de Usuário', path: '/admin/usuarios', icon: Users, descricao: 'Gestão de usuários' },
      { name: 'Métricas', path: '/admin/metricas', icon: BarChart3, docTitle: 'Métricas da Plataforma', descricao: 'Uso da plataforma' },
    ],
  },
];

/** Telas de uso diário: links diretos na barra do desktop, nesta ordem. */
export const PRINCIPAIS = ['/dashboard', '/transacoes', '/contas-pagar', '/investimentos', '/relatorios'];

/** Índice pré-computado (singleton de módulo) consumido por `findActiveNav`. */
export const navIndex = buildNavIndex(navGroups);

/**
 * Filtra os grupos de navegação conforme o papel de quem está navegando.
 *
 * @param {boolean} isAdmin - Se quem navega tem papel administrativo.
 * @returns {Array} Grupos que devem ser renderizados.
 */
export function filtrarGruposVisiveis(isAdmin) {
  return isAdmin ? navGroups : navGroups.filter((grupo) => !grupo.adminOnly);
}

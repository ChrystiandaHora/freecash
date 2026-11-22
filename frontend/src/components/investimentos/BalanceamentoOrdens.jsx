/**
 * Passos 2 e 3 do Balanceamento: quanto aportar e as ordens que saem disso.
 *
 * As ordens aparecem duas vezes de propósito: como frases ("Comprar 20 PETR4 por
 * R$ 741,00"), que é o que se executa na corretora, e na tabela ativo a ativo, que
 * mostra de onde cada número vem e onde se tira um ativo do aporte ("Aplicar").
 * Componentes de apresentação: a conta vem pronta de `calcularPlanoDeAporte`.
 */
import { AlertCircle } from 'lucide-react';

import { Alert } from '../ui/Alert';
import { FaixaNumeros } from '../ui/FaixaNumeros';
import { Input } from '../ui/Input';
import { formatPct } from './BalanceamentoPlano';

const CENTAVO = 0.01;

/**
 * Passo 2: valor do aporte e o patrimônio que resulta dele.
 *
 * @param {object} props
 * @param {string} props.valor Texto do campo, como digitado.
 * @param {(texto: string) => void} props.onChange
 * @param {boolean} props.semMetasDefinidas Todas as metas em 0%: o plano viraria venda de tudo.
 * @param {number|null} props.futuroPatrimonio Null enquanto não há aporte nem venda.
 * @param {(v: number) => string} props.formatarMoeda
 */
export function BalanceamentoAporte({ valor, onChange, semMetasDefinidas, futuroPatrimonio, formatarMoeda }) {
  return (
    <div className="space-y-4">
      {semMetasDefinidas && (
        <Alert variant="warning" icon={AlertCircle} title="Defina as metas antes de simular" className="p-3.5 text-xs">
          Todas as metas desta carteira estão em 0%. Sem um alvo por ativo não há déficit
          a perseguir, e o plano viraria uma ordem de venda de tudo em vez de um aporte.
          Use <strong>Ajustar Metas</strong> para distribuir 100% entre os ativos e então simule o aporte.
        </Alert>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="aporte-valor" className="mb-1.5 block text-sm font-medium">
            Quanto você quer aportar hoje?
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground" aria-hidden="true">R$</span>
            <Input
              id="aporte-valor"
              type="number"
              inputMode="decimal"
              placeholder="0,00"
              value={valor}
              onChange={(e) => onChange(e.target.value)}
              className="font-display h-12 rounded-xl pl-10 text-lg font-semibold tabular-nums"
              min="0"
              step="100"
            />
          </div>
        </div>
        {futuroPatrimonio !== null && (
          <div className="shrink-0 sm:text-right">
            <p className="text-xs text-muted-foreground">Investido depois das ordens</p>
            <p className="font-display text-xl font-semibold tabular-nums">{formatarMoeda(futuroPatrimonio)}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const plural = (n, palavra) => `${n} ${palavra}${n !== 1 ? 's' : ''}`;

/**
 * Passo 3: as ordens em frases, os totais e o que sobrou do aporte.
 *
 * @param {object} props
 * @param {{id: number, tipo: 'compra'|'venda', ticker: string, quantidade: number, valor: number}[]} props.ordens
 * @param {{totalCompras: number, totalVendas: number, aporteLiquido: number, saldoRestante: number}} props.plano
 * @param {boolean} props.temAporte Usuário já digitou um valor.
 * @param {(v: number) => string} props.formatarMoeda
 */
export function BalanceamentoFrases({ ordens, plano, temAporte, formatarMoeda }) {
  const { totalCompras, totalVendas, aporteLiquido, saldoRestante } = plano;
  const temOrdens = totalCompras > CENTAVO || totalVendas > CENTAVO;

  if (!temOrdens) {
    return (
      <p className="text-muted-foreground" aria-live="polite">
        {temAporte
          ? 'Nenhuma ordem: o valor não compra uma cota de quem está abaixo da meta.'
          : 'Informe um valor no passo 2 para ver as ordens.'}
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <p className="sr-only" aria-live="polite">
        {plural(ordens.length, 'ordem')}: {formatarMoeda(totalCompras)} em compras e {formatarMoeda(totalVendas)} em vendas.
      </p>
      <ol className="divide-y divide-border border-y border-border">
        {ordens.map((o) => (
          <li key={o.id} className="flex items-baseline gap-3 py-2.5">
            <span
              className={`w-16 shrink-0 text-xs font-semibold uppercase tracking-wider ${o.tipo === 'venda' ? 'text-negative' : 'text-positive'}`}
            >
              {o.tipo === 'venda' ? 'Vender' : 'Comprar'}
            </span>{' '}
            <span className="flex-1">
              <span className="font-semibold tabular-nums">{o.quantidade}</span> {o.ticker}
            </span>{' '}
            <span className="font-semibold tabular-nums">por {formatarMoeda(o.valor)}</span>
          </li>
        ))}
      </ol>
      <FaixaNumeros itens={[
        { rotulo: 'Em compras', valor: formatarMoeda(totalCompras), tom: 'positivo' },
        { rotulo: 'Em vendas', valor: formatarMoeda(totalVendas), tom: totalVendas > CENTAVO ? 'negativo' : undefined },
        { rotulo: 'Aporte líquido', valor: formatarMoeda(Math.max(0, aporteLiquido)) },
      ]} />
      {saldoRestante > CENTAVO && (
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Sobra sem alocar (as cotas não fecham o valor)</span>
          <span className="font-semibold text-warning tabular-nums">{formatarMoeda(saldoRestante)}</span>
        </p>
      )}
    </div>
  );
}

function CelulaAjuste({ at, children, venda }) {
  if (at.isOverAllocated) return <span className="text-negative">− {venda}</span>;
  if (children) return <span className="text-positive">+ {children}</span>;
  return <span className="text-muted-foreground">—</span>;
}

/**
 * Tabela ativo a ativo do plano, com o "Aplicar" que inclui ou tira o ativo do aporte.
 *
 * @param {object} props
 * @param {Array<object>} props.alocacao Itens de `calcularPlanoDeAporte`.
 * @param {(at: object) => void} props.onAlternar Inclui/exclui (e confirma queda relevante).
 * @param {(v: number) => string} props.formatarMoeda
 */
export function BalanceamentoTabela({ alocacao, onAlternar, formatarMoeda }) {
  const th = 'py-3 px-4 font-medium text-right';
  return (
    <div
      className="tabela-moldura focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      role="region"
      aria-label="Plano de aporte por ativo"
      // Rolagem própria precisa de foco para rolar pelo teclado (SC 2.1.1)
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className="tabela text-left">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="w-12 px-4 py-3 text-center font-medium">Aplicar</th>
            <th scope="col" className="px-4 py-3 font-medium">Ativo</th>
            <th scope="col" className={th}>Meta</th>
            <th scope="col" className={th}>Preço médio</th>
            <th scope="col" className={th}>Cotação</th>
            <th scope="col" className={th}>Valor investido</th>
            <th scope="col" className={th}>Saldo ideal</th>
            <th scope="col" className={th}>Qtd. ajuste</th>
            <th scope="col" className={th}>Valor ajuste</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {alocacao.map((at) => (
            // Suspensa não fica opaca: o aviso precisa manter o contraste para ser lido
            <tr
              key={at.id}
              className={`transition-colors hover:bg-muted/50 ${at.aporteSuspenso ? 'bg-negative/5' : at.isExcluded ? 'opacity-50' : ''}`}
            >
              <td className="px-4 py-3 text-center">
                {/* Área de clique estendida para ≥24px sem alterar o tamanho visual da caixa */}
                <label className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={!at.isExcluded}
                    onChange={() => onAlternar(at)}
                    className="h-4 w-4 cursor-pointer rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    aria-label={`Incluir ${at.ticker} no aporte mágico`}
                  />
                </label>
              </td>
              <td className="px-4 py-3">
                <p className="font-semibold">{at.ticker}</p>
                <p className="max-w-[10rem] truncate text-xs text-muted-foreground">{at.nome}</p>
                {at.aporteSuspenso && (
                  <p className="text-xs font-semibold text-negative">Aporte suspenso: queda relevante</p>
                )}
              </td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatPct(at.meta)}</td>
              <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{formatarMoeda(at.preco_medio ?? 0)}</td>
              <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{formatarMoeda(at.cotacao)}</td>
              <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{formatarMoeda(at.valor_atual)}</td>
              <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{formatarMoeda(at.valorIdeal)}</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">
                <CelulaAjuste at={at} venda={`${at.qtdIdealVender} un.`}>
                  {at.qtdComprar > 0 && `${at.qtdComprar} un.`}
                </CelulaAjuste>
              </td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">
                <CelulaAjuste at={at} venda={formatarMoeda(at.excesso)}>
                  {at.aporte > CENTAVO && formatarMoeda(at.aporte)}
                </CelulaAjuste>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

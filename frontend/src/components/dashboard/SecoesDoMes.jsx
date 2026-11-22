/**
 * Seções numeradas do painel: o ritmo do mês, para onde foi o dinheiro e os próximos
 * meses. Componentes de apresentação — recebem o payload já normalizado
 * (`normalizarDashboard`) e não consultam nada.
 */
import Chart from 'react-apexcharts';

import { opcoesBaseGrafico, paletaGrafico } from '../../lib/chartTheme';
import { larguraDivergente, numero } from '../../lib/dashboard';
import { cn } from '../../lib/utils';

/**
 * Seção com índice "01", "02"… na mesma linha do título, e o conteúdo na largura toda.
 *
 * @param {{indice: number, titulo: string, children: React.ReactNode}} props Demais atributos (ex.: `data-tour`) vão para a `<section>`.
 */
export function SecaoNumerada({ indice, titulo, children, className, ...resto }) {
  const id = `secao-painel-${indice}`;
  return (
    <section {...resto} aria-labelledby={id} className={cn('min-w-0 space-y-4 border-t border-border pt-6', className)}>
      <h2 id={id} className="font-display flex items-baseline gap-3 text-xl font-semibold tracking-tight">
        <span className="text-sm font-semibold text-muted-foreground tabular-nums" aria-hidden="true">
          {String(indice).padStart(2, '0')}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** Linha de receitas e despesas por dia de competência. */
export function RitmoDoMes({ grafico, tema, formatarMoeda, chave }) {
  const paleta = paletaGrafico(tema);
  const opcoes = opcoesBaseGrafico(tema, {
    chart: { type: 'line' },
    colors: [paleta.positivo, paleta.negativo],
    stroke: { curve: 'straight', width: 2 },
    grid: { show: false },
    xaxis: { categories: grafico.labels, tickAmount: 8 },
    yaxis: { show: false },
    legend: { position: 'top', horizontalAlign: 'left' },
    tooltip: { y: { formatter: formatarMoeda } },
  });

  if (!grafico.labels.length) {
    return <p className="text-muted-foreground">Sem lançamentos para desenhar o mês.</p>;
  }
  return (
    <figure aria-label="Linha de receitas e despesas por dia do mês">
      <Chart key={chave} options={opcoes} series={[
        { name: 'Receitas', data: grafico.receitas },
        { name: 'Despesas', data: grafico.despesas },
      ]} type="line" height={230} />
    </figure>
  );
}

/** Barra empilhada de 100% com a participação das categorias, e a legenda com valores. */
export function ParaOndeFoi({ categorias, tema, formatarMoeda }) {
  const cores = paletaGrafico(tema).categorias;
  if (!categorias.length) {
    return <p className="text-muted-foreground">Nenhum gasto registrado no período.</p>;
  }
  return (
    <>
      <div className="flex h-4 overflow-hidden rounded-full" role="img" aria-label="Participação de cada categoria nas despesas">
        {categorias.map((item, i) => (
          <div key={item.nome} style={{ width: `${numero(item.pct)}%`, background: cores[i % cores.length] }} />
        ))}
      </div>
      <ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
        {categorias.map((item, i) => (
          <li key={item.nome} className="flex items-baseline gap-3 text-sm">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: cores[i % cores.length] }} aria-hidden="true" />
            <span className="flex-1 truncate">{item.nome}</span>
            <span className="font-semibold tabular-nums">{formatarMoeda(item.valor)}</span>
            <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{numero(item.pct).toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Os seis meses da projeção. Abaixo de `lg`, tabela com barra divergente horizontal;
 * no desktop, faixa de seis colunas com a barra na vertical, para caber numa linha.
 */
export function ProximosMeses({ projetado, formatarMoeda }) {
  if (!projetado.labels.length) {
    return <p className="text-muted-foreground">Sem projeção para o período.</p>;
  }
  return (
    <>
      <TabelaMeses projetado={projetado} formatarMoeda={formatarMoeda} />
      <FaixaMeses projetado={projetado} formatarMoeda={formatarMoeda} />
    </>
  );
}

function FaixaMeses({ projetado, formatarMoeda }) {
  return (
    <ol className="hidden gap-3 lg:grid lg:grid-cols-3 xl:grid-cols-6" aria-label="Saldo previsto por mês">
      {projetado.labels.map((mes, i) => {
        const saldo = numero(projetado.saldos[i]);
        const positivo = saldo >= 0;
        return (
          <li key={mes} className="grid grid-cols-[1fr_auto] items-end gap-x-3 rounded-xl border border-border bg-card px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{mes}</p>
              <p className={`font-display mt-1 truncate text-lg font-semibold tabular-nums ${positivo ? 'text-positive' : 'text-negative'}`}>
                {formatarMoeda(saldo)}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                {formatarMoeda(projetado.receitas[i])} − {formatarMoeda(projetado.despesas[i])}
              </p>
            </div>
            <div className="relative h-16 w-2 rounded-full bg-muted" aria-hidden="true">
              <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
              <span
                className={`absolute inset-x-0 rounded-full ${positivo ? 'bottom-1/2 bg-positive' : 'top-1/2 bg-negative'}`}
                style={{ height: `${larguraDivergente(saldo, projetado.saldos)}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function TabelaMeses({ projetado, formatarMoeda }) {
  return (
    <table className="w-full text-sm lg:hidden">
      <caption className="sr-only">Receitas, despesas e saldo por mês</caption>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th scope="col" className="pb-2 font-medium">Mês</th>
          <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">Entra</th>
          <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">Sai</th>
          <th scope="col" className="pb-2 pl-4 font-medium sm:w-2/5">Saldo</th>
        </tr>
      </thead>
      <tbody>
        {projetado.labels.map((mes, i) => {
          const saldo = numero(projetado.saldos[i]);
          const positivo = saldo >= 0;
          return (
            <tr key={mes} className="border-t border-border">
              <th scope="row" className="py-2.5 text-left font-medium">{mes}</th>
              <td className="hidden py-2.5 text-right tabular-nums sm:table-cell">{formatarMoeda(projetado.receitas[i])}</td>
              <td className="hidden py-2.5 text-right tabular-nums sm:table-cell">{formatarMoeda(projetado.despesas[i])}</td>
              <td className="py-2.5 pl-4">
                <div className="flex items-center gap-3">
                  <span className={`w-24 shrink-0 text-right text-xs font-semibold tabular-nums ${positivo ? 'text-positive' : 'text-negative'}`}>
                    {formatarMoeda(saldo)}
                  </span>
                  <div className="relative h-4 flex-1" aria-hidden="true">
                    <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
                    <span
                      className={`absolute inset-y-0.5 rounded-sm ${positivo ? 'left-1/2 bg-positive' : 'right-1/2 bg-negative'}`}
                      style={{ width: `${larguraDivergente(saldo, projetado.saldos)}%` }}
                    />
                  </div>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

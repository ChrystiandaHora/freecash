/**
 * Seções do painel de investimentos: evolução do patrimônio, rentabilidade mês a mês
 * e proventos. Componentes de apresentação — recebem o payload de
 * `/api/investimentos/dashboard/` e não consultam nada.
 */
import Chart from 'react-apexcharts';

import { opcoesBaseGrafico, paletaGrafico } from '../../lib/chartTheme';
import { numero } from '../../lib/dashboard';
import { rotuloMesISO } from '../../lib/painelInvestimentos';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Patrimônio a mercado contra o custo investido, mês a mês. */
export function EvolucaoPatrimonio({ meses, tema, formatarMoeda, chave }) {
  const paleta = paletaGrafico(tema);
  if (!meses.length) {
    return <p className="text-muted-foreground">Sem histórico suficiente para desenhar a evolução.</p>;
  }
  const opcoes = opcoesBaseGrafico(tema, {
    chart: { type: 'area' },
    colors: [paleta.positivo, paleta.texto],
    stroke: { curve: 'smooth', width: [2.5, 1.5], dashArray: [0, 5] },
    fill: { type: 'gradient', gradient: { opacityFrom: [0.3, 0], opacityTo: [0, 0], stops: [0, 95] } },
    xaxis: { categories: meses.map((m) => rotuloMesISO(m.data)) },
    yaxis: { labels: { formatter: formatarMoeda } },
    legend: { position: 'top', horizontalAlign: 'left' },
    tooltip: { shared: true, y: { formatter: formatarMoeda } },
  });
  return (
    <figure aria-label="Área do patrimônio a mercado e linha do valor investido, por mês">
      <Chart key={chave} options={opcoes} series={[
        { name: 'Patrimônio', data: meses.map((m) => numero(m.patrimonio)) },
        { name: 'Investido', data: meses.map((m) => numero(m.investido)) },
      ]} type="area" height={260} />
    </figure>
  );
}

/** Matriz ano × mês com o retorno de cada mês; cor pelo sinal, intensidade fixa. */
export function RentabilidadeMensal({ porAno }) {
  const anos = Object.keys(porAno ?? {}).sort((a, b) => b - a);
  if (!anos.length) {
    return <p className="text-muted-foreground">Nenhum mês fechado com rentabilidade ainda.</p>;
  }
  return (
    <div className="tabela-moldura">
      <table className="tabela min-w-[720px] table-fixed text-center text-xs tabular-nums">
        <caption className="sr-only">Rentabilidade percentual de cada mês, por ano</caption>
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="pb-2 text-left font-medium">Ano</th>
            {MESES.map((m) => <th key={m} scope="col" className="pb-2 font-medium">{m}</th>)}
          </tr>
        </thead>
        <tbody>
          {anos.map((ano) => (
            <tr key={ano} className="border-t border-border">
              <th scope="row" className="py-2 text-left text-sm font-semibold">{ano}</th>
              {MESES.map((_, i) => {
                const valor = porAno[ano]?.[i + 1];
                if (valor === undefined || valor === null) {
                  return <td key={i} className="py-2 text-muted-foreground/50">–</td>;
                }
                const cor = valor > 0 ? 'bg-positive/12 text-positive' : valor < 0 ? 'bg-negative/12 text-negative' : 'text-muted-foreground';
                return (
                  <td key={i} className="px-0.5 py-1.5">
                    <span className={`block rounded-md py-1.5 font-semibold ${cor}`}>
                      {valor > 0 ? '+' : ''}{valor.toFixed(2).replace('.', ',')}%
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Barras dos proventos recebidos em cada mês. */
export function ProventosMensais({ meses, tema, formatarMoeda, chave }) {
  const paleta = paletaGrafico(tema);
  const opcoes = opcoesBaseGrafico(tema, {
    chart: { type: 'bar' },
    colors: [paleta.primaria],
    plotOptions: { bar: { borderRadius: 4, borderRadiusApplication: 'end', columnWidth: '50%' } },
    xaxis: { categories: meses.map((m) => rotuloMesISO(m.data)) },
    yaxis: { labels: { formatter: formatarMoeda } },
    tooltip: { y: { formatter: formatarMoeda } },
  });
  return (
    <figure aria-label="Barras dos proventos recebidos por mês">
      <Chart key={chave} options={opcoes} series={[
        { name: 'Proventos', data: meses.map((m) => numero(m.total_dividendos_mes ?? m.total_dividendos)) },
      ]} type="bar" height={220} />
    </figure>
  );
}

/**
 * Painel financeiro (Dashboard): o mês contado em uma frase, e o detalhe em seções.
 *
 * Layout editorial, escolhido entre três protótipos (variante "Narrativa", branch
 * `prototype/dashboard-redesign`). No celular é uma coluna só. A partir de `lg` o
 * painel é desenhado para caber numa tela 16:9 sem rolar: a frase abre em faixa, com
 * período e números rápidos à direita; o ritmo e as categorias dividem a linha do
 * meio; e os próximos meses fecham numa faixa horizontal.
 *
 * @returns {React.JSX.Element} Painel do período selecionado.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, RefreshCw } from 'lucide-react';

import api from '../services/api';
import { Button } from '../components/ui/Button';
import SeletorPeriodo from '../components/dashboard/SeletorPeriodo';
import { ParaOndeFoi, ProximosMeses, RitmoDoMes, SecaoNumerada } from '../components/dashboard/SecoesDoMes';
import { useMoeda } from '../hooks/useMoeda';
import { useTheme } from '../context/ThemeProvider';
import { formatarPercentual, normalizarDashboard, resumoDoMes } from '../lib/dashboard';

const PERSONALIZADO = -1;

const mesDeHoje = () => {
  const hoje = new Date();
  return { mes: hoje.getMonth() + 1, ano: hoje.getFullYear() };
};

function FraseDoMes({ dados, formatarMoeda }) {
  const { situacao, valor } = resumoDoMes(dados);
  if (situacao === 'vazio') {
    return <>Ainda não há lançamentos em {dados.periodo_label || 'neste mês'}.</>;
  }
  return (
    <>
      Você recebeu <span className="text-positive">{formatarMoeda(dados.total_receitas)}</span>, gastou{' '}
      <span className="text-negative">{formatarMoeda(dados.total_despesas)}</span> e{' '}
      {situacao === 'guardou' ? (
        <>guardou <span className="underline decoration-primary decoration-4 underline-offset-8">{formatarMoeda(valor)}</span>.</>
      ) : (
        <>fechou <span className="text-negative underline decoration-4 underline-offset-8">{formatarMoeda(valor)}</span> no vermelho.</>
      )}
    </>
  );
}

function NumerosRapidos({ dados, formatarMoeda }) {
  const itens = [
    ['Taxa de poupança', typeof dados.taxa_poupanca === 'number' ? formatarPercentual(dados.taxa_poupanca, { sinal: false }) : '—'],
    ['Média por dia', formatarMoeda(dados.media_gasto_dia)],
    ['Maior foco', dados.top_categoria?.nome ?? '—'],
  ];
  return (
    <dl className="grid grid-cols-3 gap-4 border-y border-border py-4">
      {itens.map(([rotulo, valor]) => (
        <div key={rotulo} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{rotulo}</dt>
          <dd className="font-display mt-1 truncate text-base font-semibold tabular-nums">{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { formatarMoeda, valoresOcultos } = useMoeda();
  const { resolvedTheme } = useTheme();
  const [periodo, setPeriodo] = useState(0); // 0 atual, 1 anterior, 2 próximo, -1 personalizado
  const [mesPersonalizado, setMesPersonalizado] = useState(mesDeHoje);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard', periodo, periodo === PERSONALIZADO ? mesPersonalizado : null],
    queryFn: async () => {
      const params = periodo === PERSONALIZADO ? { ...mesPersonalizado } : { periodo };
      const response = await api.get('/api/dashboard/', { params });
      return response.data;
    },
  });

  if (isLoading) {
    return (
      <div role="status" className="flex min-h-[70vh] flex-col items-center justify-center gap-4">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm font-semibold text-muted-foreground">Carregando o seu mês...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 text-center">
        <AlertTriangle className="h-12 w-12 text-negative" aria-hidden="true" />
        <h1 className="text-xl font-bold">Erro ao carregar dados</h1>
        <p className="text-sm text-muted-foreground">
          Não conseguimos nos comunicar com o servidor. Verifique se os serviços estão no ar e tente de novo.
        </p>
        <Button onClick={() => refetch()} className="mt-2">Tentar novamente</Button>
      </div>
    );
  }

  const dados = normalizarDashboard(data);
  const fora = dados.gastos_fora_orcamento;
  const vazio = resumoDoMes(dados).situacao === 'vazio';
  const chaveGrafico = `${periodo}-${mesPersonalizado.mes}-${mesPersonalizado.ano}-${resolvedTheme}-${valoresOcultos}`;

  // No desktop (lg+) o painel cabe numa tela 16:9: abertura em faixa, 01 e 02 lado a lado, 03 em linha
  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <header className="grid gap-6 lg:grid-cols-12 lg:items-start lg:gap-x-12">
        <div data-tour="dashboard-resumo" className="space-y-3 lg:col-span-7 xl:col-span-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{dados.periodo_label}</p>
          <h1 className="font-display max-w-4xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl xl:text-[2.6rem]">
            <FraseDoMes dados={dados} formatarMoeda={formatarMoeda} />
          </h1>
          {!vazio && (
            <p className="max-w-2xl text-base text-muted-foreground">
              Em relação ao mês anterior, as receitas variaram {formatarPercentual(dados.receitas_pct)} e as
              despesas, {formatarPercentual(dados.despesas_pct)}.
            </p>
          )}
        </div>

        <div className="space-y-5 lg:col-span-5 xl:col-span-4">
          <SeletorPeriodo
            periodo={periodo}
            mesPersonalizado={mesPersonalizado}
            onPeriodo={setPeriodo}
            onMesPersonalizado={setMesPersonalizado}
          />

          <NumerosRapidos dados={dados} formatarMoeda={formatarMoeda} />

          {fora?.total > 0 && (
            <aside data-tour="dashboard-fora-orcamento" className="border-l-4 border-warning pl-4 text-sm">
              <p>
                <strong>{formatarMoeda(fora.total)}</strong> saíram por eventos fora do orçamento (
                {fora.eventos?.map((e) => e.evento_nome).join(', ')}) e não entram nas médias acima.{' '}
                <button type="button" onClick={() => navigate('/eventos')} className="font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
                  Ver eventos
                </button>
              </p>
            </aside>
          )}
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-6">
        <SecaoNumerada indice={1} titulo="O ritmo do mês" data-tour="dashboard-fluxo-diario" className="lg:col-span-7">
          <RitmoDoMes grafico={dados.grafico_diario} tema={resolvedTheme} formatarMoeda={formatarMoeda} chave={`ritmo-${chaveGrafico}`} />
        </SecaoNumerada>

        <SecaoNumerada indice={2} titulo="Para onde foi o dinheiro" data-tour="dashboard-maiores-gastos" className="lg:col-span-5">
          <ParaOndeFoi categorias={dados.breakdown_despesas} tema={resolvedTheme} formatarMoeda={formatarMoeda} />
        </SecaoNumerada>

        <SecaoNumerada indice={3} titulo="Os próximos meses" data-tour="dashboard-projecao" className="lg:col-span-12">
          <ProximosMeses projetado={dados.grafico_projetado} formatarMoeda={formatarMoeda} />
        </SecaoNumerada>
      </div>
    </div>
  );
}

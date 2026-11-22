/**
 * Painel de investimentos: o patrimônio contado em uma frase, e o detalhe em seções.
 *
 * Mesma linguagem do painel financeiro (Dashboard): abertura em faixa com os números
 * rápidos à direita, seções com filete em vez de cartões, cores pelos tokens
 * semânticos e gráficos pelo `chartTheme`. No desktop, evolução e alocação dividem a
 * linha; rentabilidade mês a mês e proventos vêm abaixo, na largura toda.
 *
 * @returns {React.JSX.Element} Painel da carteira selecionada (ou do consolidado).
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertCircle, MonitorPlay, RefreshCw } from 'lucide-react';

import api from '../services/api';
import { Button } from '../components/ui/Button';
import { BarraParticipacao } from '../components/ui/BarraParticipacao';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Secao } from '../components/ui/Secao';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import SeletorCarteira from '../components/SeletorCarteira';
import { EvolucaoPatrimonio, ProventosMensais, RentabilidadeMensal } from '../components/investimentos/SecoesDoPainel';
import { useToast } from '../context/ToastContext';
import { useCarteira } from '../context/CarteiraProvider';
import { useTheme } from '../context/ThemeProvider';
import { useMoeda } from '../hooks/useMoeda';
import { useTelaCheia } from '../hooks/useTelaCheia';
import { formatarPercentual, numero } from '../lib/dashboard';
import { alocacaoOrdenada, resumoPatrimonio, rotuloCarteira } from '../lib/painelInvestimentos';

const JANELAS = [
  { valor: 6, rotulo: '6M' },
  { valor: 12, rotulo: '12M' },
  { valor: 24, rotulo: '24M' },
  { valor: 0, rotulo: 'Tudo' },
];

function FrasePatrimonio({ dados, formatarMoeda }) {
  const { situacao, resultado } = resumoPatrimonio(dados);
  if (situacao === 'vazio') return <>Você ainda não tem investimentos nesta carteira.</>;
  const cor = situacao === 'negativo' ? 'text-negative' : 'text-positive';
  return (
    <>
      Seu patrimônio é de{' '}
      <span className="underline decoration-primary decoration-4 underline-offset-8">{formatarMoeda(dados.total_patrimonio)}</span>
      , com resultado de <span className={cor}>{formatarMoeda(resultado)}</span> sobre o que você investiu.
    </>
  );
}

export default function Investimentos() {
  const { addToast } = useToast();
  const { carteiraId, carteiraSelecionada } = useCarteira();
  const { formatarMoeda, valoresOcultos } = useMoeda();
  const { resolvedTheme } = useTheme();
  const navigate = useNavigate();
  const { entrar: entrarTelaCheia } = useTelaCheia();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [janela, setJanela] = useState(12);
  const [alocacaoPor, setAlocacaoPor] = useState(null); // null = escolha automática

  const { data, isLoading, isError, refetch } = useQuery({
    // A carteira entra na chave, senão trocar de filtro serve o cache da anterior
    queryKey: ['investimentosDashboard', carteiraId],
    queryFn: async () => {
      const params = carteiraId ? { carteira: carteiraId } : {};
      const response = await api.get('/api/investimentos/dashboard/', { params });
      return response.data;
    },
    placeholderData: keepPreviousData,
  });

  // A tela cheia precisa ser pedida dentro do próprio clique, antes de navegar
  const abrirTelao = () => {
    entrarTelaCheia();
    navigate('/investimentos/telao');
  };

  const atualizarCotacoes = async () => {
    setIsRefreshing(true);
    addToast('Atualizando cotações em tempo real...', 'info', 3000);
    try {
      const response = await api.post('/api/investimentos/ativos/atualizar-cotacoes/');
      addToast(`${response.data?.count || 0} cotações de ativos atualizadas com sucesso!`, 'success');
    } catch (err) {
      console.error('Erro ao atualizar cotações:', err);
      addToast('Falha ao comunicar com o servidor de cotações.', 'error');
    } finally {
      refetch();
      setIsRefreshing(false);
    }
  };

  if (isLoading) {
    return (
      <div role="status" className="flex min-h-[70vh] flex-col items-center justify-center gap-4">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm font-semibold text-muted-foreground">Analisando carteira e rentabilidades...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 text-center">
        <AlertCircle className="h-12 w-12 text-negative" aria-hidden="true" />
        <h1 className="text-xl font-bold">Erro ao carregar carteira</h1>
        <p className="text-sm text-muted-foreground">
          Não foi possível carregar os dados de investimentos. Verifique sua conexão com o servidor.
        </p>
        <Button onClick={() => refetch()} className="mt-2">Tentar novamente</Button>
      </div>
    );
  }

  const dados = data ?? {};
  const { ganhoCapital } = resumoPatrimonio(dados);
  const mensal = dados.performance_monthly ?? [];
  const mesesEvolucao = janela ? mensal.slice(-janela) : mensal;
  const temProventos = mensal.some((m) => numero(m.total_dividendos_mes) > 0);

  const porClasse = alocacaoOrdenada(dados.alocacao_categorias?.labels, dados.alocacao_categorias?.valores);
  const porCarteira = alocacaoOrdenada(dados.alocacao_carteiras?.labels, dados.alocacao_carteiras?.valores, 6);
  // Uma única classe ("Sem Categoria" 100%) não informa nada: o padrão passa a ser por carteira
  const classeInforma = porClasse.length > 1;
  const visaoAlocacao = alocacaoPor ?? (classeInforma || porCarteira.length < 2 ? 'classe' : 'carteira');
  const itensAlocacao = visaoAlocacao === 'carteira' ? porCarteira : porClasse;
  const chaveGrafico = `${carteiraId}-${resolvedTheme}-${valoresOcultos}`;

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        data-tour="investimentos-resumo"
        tituloGrande
        chamada={carteiraSelecionada ? rotuloCarteira(carteiraSelecionada.nome) : 'Todas as carteiras'}
        titulo={<FrasePatrimonio dados={dados} formatarMoeda={formatarMoeda} />}
        descricao={resumoPatrimonio(dados).situacao !== 'vazio' && (
          <>
            Rentabilidade de {formatarPercentual(dados.total_rentabilidade_percentual)}, somando ganho de capital
            e {formatarMoeda(dados.total_dividendos)} em proventos.
          </>
        )}
        lateral={(
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SeletorCarteira id="investimentos-filtro-carteira" className="sm:w-auto sm:flex-1" />
              <Button
                data-tour="investimentos-atualizar"
                variant="outline"
                size="icon"
                onClick={atualizarCotacoes}
                disabled={isRefreshing}
                aria-label="Atualizar cotações"
                title="Atualizar cotações"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              </Button>
              <Button onClick={abrirTelao} className="gap-2">
                <MonitorPlay className="h-4 w-4" aria-hidden="true" /> Telão
              </Button>
            </div>
            <FaixaNumeros itens={[
              { rotulo: 'Investido', valor: formatarMoeda(dados.total_investido) },
              { rotulo: 'Ganho de capital', valor: formatarMoeda(ganhoCapital), tom: ganhoCapital < 0 ? 'negativo' : 'positivo' },
              { rotulo: 'Proventos recebidos', valor: formatarMoeda(dados.total_dividendos) },
            ]} />
          </>
        )}
      />

      <div className="grid gap-8 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-6">
        <Secao
          indice={1}
          titulo="Evolução do patrimônio"
          data-tour="investimentos-evolucao"
          className="lg:col-span-7"
          acoes={<SegmentedControl rotulo="Período do gráfico" opcoes={JANELAS} valor={janela} onChange={setJanela} />}
        >
          <EvolucaoPatrimonio meses={mesesEvolucao} tema={resolvedTheme} formatarMoeda={formatarMoeda} chave={`evolucao-${janela}-${chaveGrafico}`} />
        </Secao>

        <Secao
          indice={2}
          titulo="Onde está o patrimônio"
          data-tour="investimentos-alocacao"
          className="lg:col-span-5"
          acoes={porCarteira.length > 1 && (
            <SegmentedControl
              rotulo="Agrupar alocação por"
              opcoes={[{ valor: 'classe', rotulo: 'Classe' }, { valor: 'carteira', rotulo: 'Carteira' }]}
              valor={visaoAlocacao}
              onChange={setAlocacaoPor}
            />
          )}
        >
          <BarraParticipacao
            itens={itensAlocacao}
            tema={resolvedTheme}
            formatarMoeda={formatarMoeda}
            rotulo={visaoAlocacao === 'carteira' ? 'Participação de cada carteira no patrimônio' : 'Participação de cada classe no patrimônio'}
            textoVazio="Sem posições para distribuir."
          />
          {visaoAlocacao === 'classe' && !classeInforma && porClasse.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Classifique os ativos em <button type="button" onClick={() => navigate('/investimentos/classes')} className="font-semibold text-foreground underline underline-offset-4">Classes</button> para ver a alocação por tipo de investimento.
            </p>
          )}
        </Secao>

        <Secao
          indice={3}
          titulo="Rentabilidade mês a mês"
          descricao="Variação do resultado sobre o capital do começo de cada mês"
          data-tour="investimentos-rentabilidade-mensal"
          className="lg:col-span-12"
        >
          <RentabilidadeMensal porAno={dados.rentabilidade_mensal} />
        </Secao>

        {temProventos && (
          <Secao indice={4} titulo="Proventos por mês" className="lg:col-span-12">
            <ProventosMensais meses={mensal} tema={resolvedTheme} formatarMoeda={formatarMoeda} chave={`proventos-${chaveGrafico}`} />
          </Secao>
        )}
      </div>
    </div>
  );
}

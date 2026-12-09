/**
 * Meus Ativos: cadastro e listagem dos ativos custodiados (ações, FIIs, renda fixa…).
 *
 * Mesma linguagem do painel de investimentos: abertura com o total da carteira em uma
 * frase e os números rápidos à direita (que seguem os filtros da lista), o gráfico de
 * cotações na largura toda e a lista em seção com filete, sem cartão em volta. Daqui
 * se cria, edita, exclui e transfere a custódia de cada ativo.
 *
 * @returns {React.JSX.Element} Lista dos ativos da carteira em foco, com gráfico e modais.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Eye,
  ArrowRightLeft,
  Banknote
} from 'lucide-react';

import { 
  fetchAtivos, 
  deleteAtivo, 
  fetchSubcategoriasAtivos,
  atualizarCotacoes,
  fetchHistoricoCotacoes
} from '../services/investimentos';

import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { DataTable } from '../components/ui/DataTable';
import { Alert } from '../components/ui/Alert';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Secao } from '../components/ui/Secao';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import GraficoCotacoesAtivos from '../components/GraficoCotacoesAtivos';
import SeletorCarteira from '../components/SeletorCarteira';
import TransferenciaCarteiraModal from '../components/TransferenciaCarteiraModal';
import ValorAtualizadoModal from '../components/investimentos/ValorAtualizadoModal';
import { useCarteira } from '../context/CarteiraProvider';
import { useMoeda } from '../hooks/useMoeda';
import { useSinais } from '../hooks/useSinais';
import { sinaisPorAtivo } from '../lib/sinais';
import { SinaisBadges } from '../components/investimentos/SinalBadge';
import { rotuloCarteira } from '../lib/painelInvestimentos';
import { podeInformarValor } from '../lib/valorAtualizado';

// Helper de formatação de porcentagens
const formatPercentage = (value) => {
  if (value === undefined || value === null) return '0,00%';
  const num = parseFloat(value);
  const formatted = num.toFixed(2).replace('.', ',');
  return num >= 0 ? `+${formatted}%` : `${formatted}%`;
};

/**
 * Título-frase do cabeçalho: quantos ativos estão em carteira e quanto valem.
 *
 * Usa todos os ativos não arquivados da carteira em foco, e não a lista filtrada —
 * o título não pode mudar a cada tecla da busca. Os números que seguem os filtros
 * ficam na `FaixaNumeros` ao lado.
 */
function FraseAtivos({ quantidade, valor, formatarMoeda }) {
  if (quantidade === 0) return <>Você ainda não tem ativos em carteira aqui.</>;
  return (
    <>
      {quantidade === 1 ? 'Seu ativo vale ' : `Seus ${quantidade} ativos valem `}
      <span className="underline decoration-primary decoration-4 underline-offset-8">{formatarMoeda(valor)}</span>
    </>
  );
}

export default function MeusAtivos() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { formatarMoeda } = useMoeda();

  const columns = [
    {
      key: 'ticker',
      header: 'Ticker',
      className: 'px-5 py-3.5',
      cellClassName: 'px-5 py-3.5 font-bold text-foreground',
      render: (val, row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span>{val}</span>
          <SinaisBadges sinais={sinaisDoAtivo.get(row.id)} />
        </div>
      ),
    },
    {
      key: 'quantidade',
      header: 'Quantidade',
      className: 'px-5 py-3.5 text-left',
      cellClassName: 'px-5 py-3.5 text-left font-bold text-foreground/80',
      render: (val) => parseFloat(val || 0).toString().replace('.', ','),
    },
    {
      key: 'preco_medio',
      header: 'P. Médio',
      className: 'px-5 py-3.5 text-left',
      cellClassName: 'px-5 py-3.5 text-left text-muted-foreground',
      render: (val) => formatarMoeda(val),
    },
    {
      key: 'cotacao_atual',
      header: 'Cotação',
      className: 'px-5 py-3.5 text-left',
      cellClassName: 'px-5 py-3.5 text-left text-muted-foreground font-semibold',
      // Sem cotação (renda fixa ainda sem valor informado), "R$ 0,00" sugeria que o título não vale nada
      render: (val) => (val == null ? '—' : formatarMoeda(val)),
    },
    {
      key: 'valor_total_atual',
      header: 'Valor Atual',
      className: 'px-5 py-3.5 text-left',
      cellClassName: 'px-5 py-3.5 text-left font-extrabold text-foreground',
      render: (val) => formatarMoeda(parseFloat(val || 0)),
    },
    {
      key: 'rentabilidade_percentual',
      header: 'Retorno',
      className: 'px-5 py-3.5 text-left',
      cellClassName: 'px-5 py-3.5 text-left font-bold',
      render: (val) => {
        const rentabilidadePerc = parseFloat(val || 0);
        return (
          <span className={rentabilidadePerc >= 0 ? 'text-positive' : 'text-negative'}>
            {formatPercentage(rentabilidadePerc)}
          </span>
        );
      },
    },
    {
      key: 'acoes',
      header: 'Ações',
      sortable: false,
      className: 'px-5 py-3.5 text-center',
      cellClassName: 'px-5 py-3.5 text-center',
      render: (_, row) => (
        <div className="flex items-center justify-center gap-1.5">
          {carteirasAtivas.length > 1 && parseFloat(row.quantidade || 0) > 0 && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setTransferenciaAtivo(row);
                setTransferenciaAberta(true);
              }}
              className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-primary"
              title="Transferir Custódia"
              aria-label={`Transferir custódia de ${row.ticker}`}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          {podeInformarValor(row) && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setValorAtualizadoAtivo(row)}
              className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-primary"
              title="Informar valor atualizado"
              aria-label={`Informar valor atualizado de ${row.ticker}`}
            >
              <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          <Button
            variant="ghost" 
            size="icon"
            onClick={() => navigate(`/investimentos/ativos/${row.id}`)}
            className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
            title="Visualizar Detalhes"
            aria-label={`Visualizar detalhes de ${row.ticker}`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => openEditModal(row)}
            className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
            title="Editar Ativo"
            aria-label={`Editar ${row.ticker}`}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => openDeleteModal(row)}
            className="h-8 w-8 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
            title="Excluir Ativo"
            aria-label={`Excluir ${row.ticker}`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];
  
  // Estados de Filtros e Abas
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSubcategoria, setFilterSubcategoria] = useState('');
  const [activeTab, setActiveTab] = useState('ativos'); // 'ativos' | 'arquivados'
  
  // Estados de Modais
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [activeAtivo, setActiveAtivo] = useState(null);
  
  // Estado de Mensagens e Erros locais
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [globalError, setGlobalError] = useState('');
  const { carteiraId, carteiraSelecionada, carteirasAtivas = [] } = useCarteira();

  /* ── Queries ── */
  const {
    data: ativos = [],
    isLoading: loadingAtivos,
    isError: errorAtivos,
    isPlaceholderData: ativosDesatualizados,
  } = useQuery({
    // Sob filtro, a API devolve os mesmos campos com os números da carteira em
    // foco. `keepPreviousData` evita que a tabela pisque a cada troca de filtro.
    queryKey: ['ativos', carteiraId],
    queryFn: () => fetchAtivos(carteiraId),
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });
  
  // Segue o filtro de carteira da tabela; no consolidado, um badge por tipo de sinal
  const { data: sinaisData } = useSinais(carteiraId);
  const sinaisDoAtivo = sinaisPorAtivo(sinaisData?.sinais ?? []);

  const { data: subcategorias = [], isLoading: loadingSubs } = useQuery({
    queryKey: ['subcategoriasAtivos'],
    queryFn: () => fetchSubcategoriasAtivos()
  });

  // Série de cotações do gráfico. Query própria, e não um campo da listagem: a tabela
  // re-renderiza a cada tecla no filtro, e carregar ~40 pregões por ativo junto dela
  // pesaria em toda renderização.
  const [janelaDias, setJanelaDias] = useState(60);
  const [escalaGrafico, setEscalaGrafico] = useState('retorno');
  const {
    data: historico,
    isLoading: loadingHistorico,
    isError: errorHistorico,
    isPlaceholderData: historicoDesatualizado,
  } = useQuery({
    queryKey: ['historicoCotacoes', carteiraId, janelaDias],
    queryFn: () => fetchHistoricoCotacoes({ carteiraId, dias: janelaDias }),
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });

  /* ── Mutations ── */
  const handleShowSuccess = (msg) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(''), 4000);
  };



  const deleteMutation = useMutation({
    mutationFn: (id) => deleteAtivo(id),
    onSuccess: () => {
      queryClient.invalidateQueries(['ativos']);
      queryClient.invalidateQueries({ queryKey: ['investimentosSinais'] });
      setIsDeleteOpen(false);
      setActiveAtivo(null);
      handleShowSuccess('Ativo removido com sucesso!');
    },
    onError: () => {
      setErrorMessage('Erro ao remover ativo. Verifique se existem transações vinculadas.');
    }
  });

  const updateQuotesMutation = useMutation({
    mutationFn: () => atualizarCotacoes(),
    onMutate: () => {
      setGlobalError('');
      setSuccessMessage('');
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries(['ativos']);
      queryClient.invalidateQueries(['investimentosDashboard']);
      queryClient.invalidateQueries(['historicoCotacoes']);
      queryClient.invalidateQueries({ queryKey: ['investimentosSinais'] });
      
      const count = data?.count || 0;
      const errors = data?.errors || [];
      // O completamento de histórico tem teto por rodada: o que sobrou volta aqui,
      // e clicar de novo continua de onde parou (ver `completar_historico`).
      const pendentes = data?.historico_pendente || 0;
      const restam = pendentes > 0
        ? ` Ainda faltam ${pendentes} ${pendentes === 1 ? 'ativo' : 'ativos'} com histórico incompleto — clique de novo para continuar.`
        : '';
      
      if (count > 0 && errors.length === 0) {
        handleShowSuccess(`${count} cotações atualizadas com sucesso!${restam}`);
      } else if (count > 0 && errors.length > 0) {
        handleShowSuccess(`${count} cotações atualizadas com sucesso!${restam}`);
        setGlobalError(`Falha em alguns ativos: ${errors.slice(0, 3).join(' | ')}${errors.length > 3 ? '...' : ''}`);
      } else if (errors.length > 0) {
        setGlobalError(`Falha ao atualizar cotações: ${errors.slice(0, 3).join(' | ')}${errors.length > 3 ? '...' : ''}`);
      } else {
        handleShowSuccess(`Nenhuma cotação nova encontrada ou nenhum ativo com ticker.${restam}`);
      }
    },
    onError: () => {
      setGlobalError('Erro ao comunicar com o servidor de cotações.');
    }
  });

  /* ── Handlers de Modais ── */
  const openCreateModal = () => {
    navigate('/investimentos/ativos/novo');
  };

  const openEditModal = (ativo) => {
    navigate(`/investimentos/ativos/editar/${ativo.id}`);
  };

  const [transferenciaAberta, setTransferenciaAberta] = useState(false);
  const [transferenciaAtivo, setTransferenciaAtivo] = useState(null);
  const [valorAtualizadoAtivo, setValorAtualizadoAtivo] = useState(null);

  const openDeleteModal = (ativo) => {
    setActiveAtivo(ativo);
    setErrorMessage('');
    setGlobalError('');
    setSuccessMessage('');
    setIsDeleteOpen(true);
  };



  const handleDeleteConfirm = () => {
    if (activeAtivo) {
      deleteMutation.mutate(activeAtivo.id);
    }
  };

  const [tableFilteredAtivos, setTableFilteredAtivos] = useState(null);

  // Universo da aba (Ativos x Arquivados). Fica separado dos demais filtros porque é
  // o escopo que o gráfico também usa — ele não segue busca nem classe.
  const ativosDaAba = useMemo(
    () => ativos.filter((ativo) => (activeTab === 'ativos' ? ativo.ativo : !ativo.ativo)),
    [ativos, activeTab]
  );

  // Lista Filtrada por Busca e Subcategoria
  const filteredAtivos = ativosDaAba.filter(ativo => {
    // Busca por Texto (Ticker ou Nome)
    const matchesSearch =
      ativo.ticker.toLowerCase().includes(searchTerm.toLowerCase()) ||
      ativo.nome.toLowerCase().includes(searchTerm.toLowerCase());

    // Filtro por Subcategoria
    const matchesSub = filterSubcategoria === '' || ativo.subcategoria === parseInt(filterSubcategoria);

    return matchesSearch && matchesSub;
  });

  /* ── Cálculos de Métricas (dinâmicos com base nos filtros) ── */
  const ativosParaKpis = tableFilteredAtivos ?? filteredAtivos;
  const totalPatrimonio = ativosParaKpis.reduce((sum, item) => sum + parseFloat(item.valor_total_atual || 0), 0);
  const totalMeta = ativosParaKpis.reduce((sum, item) => sum + parseFloat(item.meta_porcentagem || 0), 0);
  const totalInvestido = ativosParaKpis.reduce((sum, item) => sum + (parseFloat(item.quantidade || 0) * parseFloat(item.preco_medio || 0)), 0);

  // O universo do gráfico é a aba e a carteira — deliberadamente NÃO a busca nem o
  // filtro de classe: ele tem seleção própria, e reagir ao filtro repintaria as linhas
  // a cada tecla. Quem escolhe o que aparece é o seletor dentro do gráfico.
  const seriesDoUniverso = useMemo(() => {
    const idsDaAba = new Set(ativosDaAba.map((a) => a.id));
    return (historico?.series ?? []).filter((s) => idsDaAba.has(s.id));
  }, [historico, ativosDaAba]);

  // Da listagem, e não recalculado: sob filtro de carteira o serializador já
  // sobrescreve preço médio e retorno com os daquela custódia, e o gráfico precisa
  // mostrar o mesmo número que a coluna «Retorno» ao lado.
  // Memoizado porque é dependência de `useMemo` no gráfico: um Map novo a cada
  // render invalidaria o cálculo das séries a cada tecla digitada no filtro.
  const ativosPorId = useMemo(() => new Map(ativos.map((a) => [a.id, a])), [ativos]);

  // Trocar de carteira ou de aba troca a identidade do universo, e a seleção do
  // gráfico tem de ser semeada de novo. Remontar é o mecanismo do React para isso —
  // e, ao contrário de um efeito de reset, é incapaz de pisar na edição do usuário.
  const universoGrafico = `${carteiraId ?? 'consolidado'}:${activeTab}`;

  if (loadingAtivos || loadingSubs) {
    return (
      <div role="status" className="flex flex-col items-center justify-center min-h-[70vh] gap-4">
        <RefreshCw className="h-8 w-8 text-primary animate-spin" aria-hidden="true" />
        <p className="text-sm font-semibold text-muted-foreground">
          Carregando inventário de ativos...
        </p>
      </div>
    );
  }

  if (errorAtivos) {
    return (
      <div role="alert" className="flex flex-col items-center justify-center min-h-[70vh] gap-4 text-center max-w-md mx-auto">
        <AlertCircle className="h-12 w-12 text-negative" aria-hidden="true" />
        <h1 className="text-xl font-bold text-foreground">Falha ao ler ativos</h1>
        <p className="text-sm text-muted-foreground">
          Não conseguimos obter comunicação com o servidor de carteiras.
        </p>
        <Button onClick={() => queryClient.invalidateQueries(['ativos'])} className="mt-2">
          Tentar Novamente
        </Button>
      </div>
    );
  }

  const emCarteira = ativos.filter((a) => a.ativo);
  const qtdArquivados = ativos.length - emCarteira.length;
  const valorEmCarteira = emCarteira.reduce((sum, item) => sum + parseFloat(item.valor_total_atual || 0), 0);
  const metasFechadas = Math.abs(totalMeta - 100) <= 0.01;

  // Sob filtro de carteira, o terceiro número é a soma das metas; no consolidado, quantas carteiras há
  const terceiroNumero = carteiraId
    ? { rotulo: `Metas (${carteiraSelecionada?.nome || 'Carteira'})`, valor: `${totalMeta.toFixed(1).replace('.', ',')}%` }
    : { rotulo: 'Custódia', valor: `${carteirasAtivas.length} ${carteirasAtivas.length === 1 ? 'carteira' : 'carteiras'}` };

  const trocarAba = (aba) => {
    setActiveTab(aba);
    setSearchTerm('');
  };

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        tituloGrande
        chamada={carteiraSelecionada ? rotuloCarteira(carteiraSelecionada.nome) : 'Todas as carteiras'}
        titulo={<FraseAtivos quantidade={emCarteira.length} valor={valorEmCarteira} formatarMoeda={formatarMoeda} />}
        descricao={(
          <>
            {qtdArquivados > 0 && `${qtdArquivados} ${qtdArquivados === 1 ? 'ativo arquivado ou liquidado' : 'ativos arquivados ou liquidados'}. `}
            Cadastre, edite e acompanhe cada ativo; os números ao lado seguem os filtros da lista.
          </>
        )}
        lateral={(
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SeletorCarteira id="ativos-filtro-carteira" className="sm:w-auto sm:flex-1" />
              <Button
                data-tour="ativos-atualizar"
                variant="outline"
                onClick={() => updateQuotesMutation.mutate()}
                disabled={updateQuotesMutation.isPending}
                className="gap-2"
              >
                <RefreshCw className={`h-4 w-4 ${updateQuotesMutation.isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
                {updateQuotesMutation.isPending ? 'Atualizando...' : 'Atualizar cotações'}
              </Button>
              <Button data-tour="ativos-cadastrar" onClick={openCreateModal} className="gap-2">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Cadastrar ativo
              </Button>
            </div>
            <div data-tour="ativos-resumo" className="space-y-2">
              <FaixaNumeros itens={[
                { rotulo: 'Patrimônio alocado', valor: formatarMoeda(totalPatrimonio) },
                { rotulo: 'Total investido', valor: formatarMoeda(totalInvestido) },
                terceiroNumero,
              ]} />
              {carteiraId ? (
                <p className={`inline-flex items-center gap-1.5 text-xs font-semibold ${metasFechadas ? 'text-positive' : 'text-warning'}`}>
                  {metasFechadas
                    ? <><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Distribuição ideal alinhada (100%)</>
                    : <><AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> A soma ideal das metas é 100%</>}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Filtre por carteira para acompanhar e balancear metas.</p>
              )}
            </div>
          </>
        )}
      />

      {successMessage && (
        <Alert variant="success" icon={CheckCircle2} className="animate-in fade-in duration-300">
          <span className="text-sm font-semibold">{successMessage}</span>
        </Alert>
      )}

      {globalError && (
        <Alert variant="error" icon={AlertCircle} className="animate-in fade-in duration-300">
          <span className="text-sm font-semibold">{globalError}</span>
        </Alert>
      )}

      <GraficoCotacoesAtivos
        key={universoGrafico}
        series={seriesDoUniverso}
        ativosPorId={ativosPorId}
        escala={escalaGrafico}
        onEscalaChange={setEscalaGrafico}
        dias={janelaDias}
        onDiasChange={setJanelaDias}
        // Placeholder vira carregamento: linhas da carteira anterior sob o nome da nova seriam número errado
        isLoading={loadingHistorico || historicoDesatualizado || ativosDesatualizados}
        isError={errorHistorico}
      />

      <Secao titulo="Lista de ativos" data-tour="ativos-lista">
        <div data-tour="ativos-filtros" className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Filtro de lista (seleção única), não troca de região da página */}
          <SegmentedControl
            rotulo="Filtrar por situação do ativo"
            opcoes={[
              { valor: 'ativos', rotulo: `Ativos (${emCarteira.length})` },
              { valor: 'arquivados', rotulo: `Arquivados (${qtdArquivados})` },
            ]}
            valor={activeTab}
            onChange={trocarAba}
            className="self-start"
          />

          <div className="flex flex-1 flex-col gap-3 sm:flex-row lg:max-w-xl">
            <div className="relative flex-1">
              <label htmlFor="ativos-busca" className="sr-only">Buscar por ticker ou nome</label>
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="ativos-busca"
                type="search"
                placeholder="Buscar por ticker ou nome..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-10 rounded-xl pl-9 text-xs"
              />
            </div>

            <div className="w-full sm:w-56">
              <label htmlFor="ativos-filtro-classe" className="sr-only">Filtrar por classe de ativo</label>
              <Select
                id="ativos-filtro-classe"
                value={filterSubcategoria}
                onChange={(e) => setFilterSubcategoria(e.target.value)}
                className="h-10 rounded-xl text-xs"
              >
                <option value="">Todas as Classes</option>
                {subcategorias.map(sc => (
                  <option key={sc.id} value={sc.id}>
                    {sc.categoria_detalhe?.classe_detalhe?.nome} — {sc.nome}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredAtivos}
          pageSize={20}
          emptyMessage="Nenhum ativo encontrado nesta aba."
          onFilteredDataChange={setTableFilteredAtivos}
        />
      </Secao>

      {/* MODAL 3: CONFIRMAR EXCLUSÃO */}
      <Modal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        title="Confirmar Exclusão"
        description=""
        size="sm"
      >
        <div className="flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <Trash2 className="h-6 w-6 text-destructive" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Remover Ativo Permanente</h3>
            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
              Tem certeza que deseja excluir o ativo <span className="font-bold text-foreground">{activeAtivo?.ticker}</span>? 
              Se houver transações (compras, vendas ou proventos) vinculadas no histórico, o banco bloqueará a ação para manter a integridade dos seus relatórios.
            </p>
          </div>

          {errorMessage && (
            <Alert variant="error" icon={AlertCircle} className="w-full text-xs">
              <span className="font-semibold leading-relaxed">{errorMessage}</span>
            </Alert>
          )}

          <div className="flex gap-3 w-full pt-2">
            <Button 
              variant="outline" 
              onClick={() => setIsDeleteOpen(false)} 
              className="flex-1 rounded-xl h-10 text-xs"
            >
              Cancelar
            </Button>
            <Button 
              onClick={handleDeleteConfirm} 
              disabled={deleteMutation.isPending} 
              className="flex-1 rounded-xl h-10 text-xs bg-destructive hover:bg-destructive/95 text-destructive-foreground border-0 font-bold"
            >
              {deleteMutation.isPending ? <><RefreshCw className="h-4 w-4 animate-spin mx-auto" aria-hidden="true" /><span className="sr-only">Removendo</span></> : 'Remover'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL 4: TRANSFERÊNCIA DE CUSTÓDIA */}
      <TransferenciaCarteiraModal
        isOpen={transferenciaAberta}
        onClose={() => {
          setTransferenciaAberta(false);
          setTransferenciaAtivo(null);
        }}
        ativoInicial={transferenciaAtivo?.id}
        origemInicial={carteiraId || ''}
        onSaved={() => {
          queryClient.invalidateQueries(['ativos']);
          queryClient.invalidateQueries(['investimentosDashboard']);
          setSuccessMessage('Transferência de custódia realizada com sucesso!');
          setTimeout(() => setSuccessMessage(''), 3000);
        }}
      />

      {/* MODAL 5: VALOR ATUALIZADO DE RENDA FIXA */}
      <ValorAtualizadoModal
        ativo={valorAtualizadoAtivo}
        onClose={() => setValorAtualizadoAtivo(null)}
        onSaved={(ativo) => handleShowSuccess(`Valor atualizado de ${ativo.ticker} salvo.`)}
      />
    </div>
  );
}

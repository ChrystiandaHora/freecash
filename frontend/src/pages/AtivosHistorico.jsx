/**
 * Histórico de Ordens: o livro-razão de compras, vendas, proventos e transferências.
 *
 * Mesma linguagem do painel de investimentos: abertura com a contagem e o aportado em
 * uma frase, números rápidos em `FaixaNumeros` (que acompanham os filtros da tabela) e
 * o livro-razão numa `Secao`, sem cartão em volta. A tabela segue no `DataTable`, que
 * é quem dá filtro por coluna, ordenação e paginação — por isso não há agrupamento por
 * mês: ele brigaria com a ordenação escolhida pelo usuário.
 *
 * @returns {React.JSX.Element}
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import {
  RefreshCw,
  AlertCircle,
  Plus,
  TrendingUp,
  TrendingDown,
  Gift,
  ArrowRightLeft,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { DataTable } from '../components/ui/DataTable';
import { Alert } from '../components/ui/Alert';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Secao } from '../components/ui/Secao';
import { useToast } from '../context/ToastContext';
import { useCarteira } from '../context/CarteiraProvider';
import { useMoeda } from '../hooks/useMoeda';
import SeletorCarteira from '../components/SeletorCarteira';
import TransferenciaCarteiraModal from '../components/TransferenciaCarteiraModal';
import {
  HistoricoAcoesLinha,
  HistoricoConfirmarExclusao,
  HistoricoTipoOrdem,
} from '../components/investimentos/HistoricoOrdens';
import { rotuloCarteira } from '../lib/painelInvestimentos';

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  return new Intl.DateTimeFormat('pt-BR').format(new Date(dateStr + 'T00:00:00'));
};

const TIPO_CONFIG = {
  C:  { label: 'Compra',   icon: TrendingUp,   color: 'text-positive', bg: 'bg-positive/12' },
  V:  { label: 'Venda',    icon: TrendingDown, color: 'text-negative', bg: 'bg-negative/12' },
  D:  { label: 'Provento', icon: Gift,         color: 'text-warning',  bg: 'bg-warning/12' },
  // As duas pernas da portabilidade: explicam por que a posição mudou de lugar sem compra nem venda
  TS: { label: 'Transf. saída',   icon: ArrowRightLeft, color: 'text-muted-foreground', bg: 'bg-muted' },
  TE: { label: 'Transf. entrada', icon: ArrowRightLeft, color: 'text-muted-foreground', bg: 'bg-muted' },
};

const ehTransferencia = (t) => t.tipo === 'TS' || t.tipo === 'TE' || Boolean(t.grupo_transferencia);

/** Contagem e soma do `valor_total` das ordens de um tipo. */
const totaisDoTipo = (lista, tipo) => {
  const doTipo = (lista ?? []).filter((t) => t.tipo === tipo);
  return { quantidade: doTipo.length, total: doTipo.reduce((s, t) => s + parseFloat(t.valor_total || 0), 0) };
};

export default function AtivosHistorico() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [deletingTransacao, setDeletingTransacao] = useState(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [filteredTransacoes, setFilteredTransacoes] = useState(null);
  const [transferenciaAberta, setTransferenciaAberta] = useState(false);
  const { carteiraId, carteiraSelecionada, carteirasAtivas } = useCarteira();
  const { formatarMoeda } = useMoeda();

  const handleEdit = (transacao) => {
    navigate(`/investimentos/historico/editar/${transacao.id}`);
  };

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      await api.delete(`/api/investimentos/transacoes/${id}/`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['ativos']);
      queryClient.invalidateQueries(['investimentosDashboard']);
      queryClient.invalidateQueries(['transacoesInvestimento']);
      setDeletingTransacao(null);
      setSuccessMsg('Ordem excluída com sucesso!');
      setTimeout(() => setSuccessMsg(''), 3000);
      refetchT();
    },
    onError: () => {
      setDeletingTransacao(null);
      setErrorMsg('Erro ao excluir ordem. Tente novamente.');
      setTimeout(() => setErrorMsg(''), 5000);
    }
  });

  const getDeleteLabel = (t) => {
    if (!t) return '';
    const tipoLabel = TIPO_CONFIG[t.tipo]?.label || '';
    const ticker = t.ativo_detalhe?.ticker || '';
    const dataFormatted = formatDate(t.data);
    return `${tipoLabel} de ${ticker} em ${dataFormatted}`;
  };

  const columns = [
    {
      key: 'tipo',
      header: 'Tipo',
      filterType: 'select',
      filterOptions: Object.entries(TIPO_CONFIG).map(([value, cfg]) => ({
        value,
        label: cfg.label,
      })),
      render: (val) => <HistoricoTipoOrdem config={TIPO_CONFIG[val] ?? TIPO_CONFIG['C']} />,
    },
    {
      key: 'data',
      header: 'Data',
      cellClassName: 'whitespace-nowrap tabular-nums text-muted-foreground',
      render: (val) => formatDate(val),
    },
    {
      key: 'ativo',
      header: 'Ativo',
      filterType: 'text',
      filterPlaceholder: 'Ticker ou nome...',
      // O valor bruto é o ID do ativo; filtra-se pelo texto efetivamente exibido
      filterAccessor: (row) =>
        `${row.ativo_detalhe?.ticker ?? ''} ${row.ativo_detalhe?.nome ?? ''}`,
      render: (_, row) => (
        <>
          <p className="font-semibold text-foreground">{row.ativo_detalhe?.ticker ?? '—'}</p>
          <p className="max-w-[220px] truncate text-xs text-muted-foreground">{row.ativo_detalhe?.nome}</p>
        </>
      ),
    },
    {
      key: 'carteira',
      header: 'Carteira',
      filterType: 'text',
      filterPlaceholder: 'Corretora...',
      filterAccessor: (row) => row.carteira_detalhe?.nome ?? '',
      render: (_, row) => (
        <span className="text-sm text-muted-foreground">
          {row.carteira_detalhe?.nome ?? '—'}
        </span>
      ),
    },
    {
      key: 'quantidade',
      header: 'Qtd',
      className: 'text-left',
      cellClassName: 'text-left tabular-nums text-foreground',
      render: (val, row) => row.tipo === 'D' ? '—' : parseFloat(val).toLocaleString('pt-BR'),
    },
    {
      key: 'preco_unitario',
      header: 'Preço Unit.',
      className: 'text-left',
      cellClassName: 'text-left tabular-nums text-muted-foreground',
      render: (val, row) => row.tipo === 'D' ? '—' : formatarMoeda(val),
    },
    {
      key: 'taxas',
      header: 'Taxas',
      className: 'text-left',
      cellClassName: 'text-left tabular-nums text-muted-foreground',
      render: (val) => parseFloat(val ?? 0) > 0 ? formatarMoeda(val) : '—',
    },
    {
      key: 'valor_total',
      header: 'Valor Total',
      className: 'text-left',
      cellClassName: 'text-left font-display font-semibold tabular-nums whitespace-nowrap',
      render: (val, row) => (
        <span className={(TIPO_CONFIG[row.tipo] ?? TIPO_CONFIG['C']).color}>{formatarMoeda(val)}</span>
      ),
    },
    {
      key: 'acoes',
      header: 'Ações',
      className: 'w-[112px]',
      cellClassName: 'py-1',
      sortable: false,
      render: (_, row) => (
        <HistoricoAcoesLinha
          transferencia={ehTransferencia(row)}
          descricao={getDeleteLabel(row)}
          onEditar={() => handleEdit(row)}
          onExcluir={() => setDeletingTransacao(row)}
        />
      ),
    },
  ];

  const {
    data: transacoes,
    isLoading: isLoadingT,
    isError: isErrorT,
    isFetching: isFetchingT,
    refetch: refetchT,
  } = useQuery({
    queryKey: ['transacoesInvestimento', carteiraId],
    queryFn: async () => {
      const params = carteiraId ? { carteira: carteiraId } : {};
      const res = await api.get('/api/investimentos/transacoes/', { params });
      return res.data;
    },
    placeholderData: keepPreviousData,
  });

  const isLoading = isLoadingT;

  const handleAtualizar = async () => {
    try {
      await refetchT();
      addToast('Dados atualizados.', 'success');
    } catch {
      addToast('Não foi possível atualizar os dados.', 'error');
    }
  };

  if (isLoading) return (
    <div role="status" className="flex min-h-[70vh] flex-col items-center justify-center gap-4">
      <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm font-semibold text-muted-foreground">Carregando histórico...</p>
    </div>
  );

  if (isErrorT) return (
    <div role="alert" className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 text-center">
      <AlertCircle className="h-12 w-12 text-negative" aria-hidden="true" />
      <h1 className="text-xl font-bold">Erro ao carregar histórico</h1>
      <Button onClick={() => refetchT()}>Tentar novamente</Button>
    </div>
  );

  const lista = transacoes ?? [];
  // Os números da faixa acompanham os filtros da tabela; o título conta o livro inteiro
  const listaFiltrada = filteredTransacoes ?? lista;
  const compras = totaisDoTipo(lista, 'C');
  const resumo = { C: totaisDoTipo(listaFiltrada, 'C'), V: totaisDoTipo(listaFiltrada, 'V'), D: totaisDoTipo(listaFiltrada, 'D') };
  const rotuloResumo = (tipo, plural) => `${plural} · ${resumo[tipo].quantidade}`;

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        tituloGrande
        chamada={carteiraSelecionada ? rotuloCarteira(carteiraSelecionada.nome) : 'Todas as carteiras'}
        titulo={lista.length === 0 ? 'Nenhuma ordem registrada ainda' : (
          <>
            {lista.length} {lista.length === 1 ? 'ordem' : 'ordens'},{' '}
            <span className="underline decoration-primary decoration-4 underline-offset-8">{formatarMoeda(compras.total)}</span>{' '}
            aportados
          </>
        )}
        descricao="O livro-razão de compras, vendas, proventos e transferências entre carteiras. É dele que saem o preço médio e a rentabilidade."
        lateral={(
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                data-tour="historico-nova-ordem"
                onClick={() => navigate('/investimentos/historico/novo')}
                className="gap-2"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nova ordem
              </Button>
              {carteirasAtivas.length > 1 && (
                <Button
                  data-tour="historico-transferir"
                  variant="outline"
                  onClick={() => setTransferenciaAberta(true)}
                  className="gap-2"
                >
                  <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                  Transferir
                </Button>
              )}
              <Button
                variant="outline"
                size="icon"
                onClick={handleAtualizar}
                disabled={isFetchingT}
                aria-label="Atualizar histórico"
                title="Atualizar histórico"
              >
                <RefreshCw className={`h-4 w-4 ${isFetchingT ? 'animate-spin' : ''}`} aria-hidden="true" />
              </Button>
              <SeletorCarteira id="historico-filtro-carteira" className="sm:w-auto sm:flex-1" />
            </div>
            <FaixaNumeros
              data-tour="historico-resumo"
              itens={[
                { rotulo: rotuloResumo('C', 'Compras'), valor: formatarMoeda(resumo.C.total), tom: 'positivo' },
                { rotulo: rotuloResumo('V', 'Vendas'), valor: formatarMoeda(resumo.V.total), tom: 'negativo' },
                { rotulo: rotuloResumo('D', 'Proventos'), valor: formatarMoeda(resumo.D.total) },
              ]}
            />
          </>
        )}
      />

      {successMsg && (
        <Alert variant="success" icon={CheckCircle2} className="text-xs">
          <span className="font-semibold">{successMsg}</span>
        </Alert>
      )}
      {errorMsg && (
        <Alert variant="error" icon={AlertCircle} className="text-xs">
          <span className="font-semibold">{errorMsg}</span>
        </Alert>
      )}

      <Secao
        titulo="Livro-razão de ordens"
        descricao="Filtre pelo ícone de cada coluna e ordene clicando no cabeçalho. Transferência não se edita, só se exclui."
        data-tour="historico-lista"
      >
        <DataTable
          columns={columns}
          data={lista}
          pageSize={10}
          caption="Ordens de investimento registradas"
          emptyMessage="Nenhuma ordem encontrada no histórico."
          onFilteredDataChange={setFilteredTransacoes}
        />
      </Secao>

      <TransferenciaCarteiraModal
        isOpen={transferenciaAberta}
        onClose={() => setTransferenciaAberta(false)}
        onSaved={() => addToast('Transferência registrada. O preço médio não mudou.', 'success')}
      />

      {deletingTransacao && (
        <HistoricoConfirmarExclusao
          label={getDeleteLabel(deletingTransacao)}
          isTransferencia={ehTransferencia(deletingTransacao)}
          onConfirm={() => deleteMutation.mutate(deletingTransacao.id)}
          onClose={() => setDeletingTransacao(null)}
          isPending={deleteMutation.isPending}
        />
      )}
    </div>
  );
}

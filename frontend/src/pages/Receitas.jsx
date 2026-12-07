/**
 * Tela de Gestão de Receitas e Entradas Financeiras.
 * 
 * Permite listar, filtrar por coluna (data, status, categoria) e cadastrar novas
 * receitas ou fluxos recorrentes de caixa. Renderiza cartões informativos contendo o
 * previsto do mês atual e o consolidado realizado/restante de todo o histórico.
 *
 * @returns {React.JSX.Element} Dashboard analítico e listagem de receitas.
 */
import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus, CheckCircle2, Clock,
  Loader2, RefreshCw, Repeat, Trash2
} from 'lucide-react';

import { fetchReceitas, deleteReceita } from '../services/financeiro';
import { desfazerLiquidacao, liquidarLancamento } from '../services/planejamento';
import { TransacoesAcoesLinha } from '../components/transacoes/TransacoesLinha';
import { DataTable } from '../components/ui/DataTable';
import { Badge } from '../components/ui/Badge';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { getCurrentMonthDateRange } from '../lib/utils';
import { useToast } from '../context/ToastContext';
import { useMoeda } from '../hooks/useMoeda';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const formatDate = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return '—'
  const parts = dateStr.split('-')
  if (parts.length < 3) return dateStr
  const [year, month, day] = parts
  return `${day}/${month}/${year}`
}

// ─── Componente Principal ─────────────────────────────────────────────────────

export default function Receitas() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { addToast } = useToast()
  const { formatarMoeda } = useMoeda()
  const [deleteId, setDeleteId] = useState(null)
  const [fadingIds, setFadingIds] = useState(new Set())
  const [filteredReceitas, setFilteredReceitas] = useState(null)
  const [actionError, setActionError] = useState('')

  const { data: receitas = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['receitas'],
    queryFn: () => fetchReceitas(),
  })

  const handleAtualizar = async () => {
    try {
      await refetch()
      addToast('Dados atualizados.', 'success')
    } catch {
      addToast('Não foi possível atualizar os dados.', 'error')
    }
  }

  const deleteMutation = useMutation({
    mutationFn: deleteReceita,
    onMutate: (id) => {
      // Limpa o erro anterior: sem isso o banner role="alert" ficaria na tela
      // permanentemente, inclusive após um retry bem-sucedido.
      setActionError('')
      setFadingIds((prev) => new Set(prev).add(id))
    },
    onSuccess: () => {
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['receitas'] })
        setFadingIds(new Set())
        setDeleteId(null)
      }, 500)
    },
    // Sem isto, uma falha de API deixaria a linha com fade otimista aplicado
    // permanentemente, sem qualquer aviso ao usuário.
    onError: () => {
      setFadingIds(new Set())
      setDeleteId(null)
      setActionError('Não foi possível excluir a receita. Tente novamente.')
    },
  })

  const recebimentoMutation = useMutation({
    mutationFn: (receita) =>
      receita.realizada ? desfazerLiquidacao(receita.id) : liquidarLancamento(receita.id),
    onMutate: () => setActionError(''),
    onSuccess: (_, receita) => {
      // Recebimento muda saldo e projeção, não só esta lista
      ['receitas', 'transacoes', 'dashboard', 'saldoAtual', 'planejamento'].forEach((chave) =>
        queryClient.invalidateQueries({ queryKey: [chave] })
      )
      addToast(
        receita.realizada ? 'Receita voltou para prevista.' : 'Receita marcada como recebida.',
        'success'
      )
    },
    onError: () => setActionError('Não foi possível atualizar o recebimento. Tente novamente.'),
  })

  const handleEdit = (conta) => {
    navigate(`/receitas/editar/${conta.id}`)
  }

  // ─── KPIs (calculados dinamicamente com base nos filtros da tabela) ────────
  const receitasParaKpis = filteredReceitas ?? receitas
  const realizadas = (receitasParaKpis || []).filter((r) => r.realizada)
  const previstas = (receitasParaKpis || []).filter((r) => !r.realizada)

  const totalRealizado = realizadas.reduce((a, r) => a + Number(r.valor ?? 0), 0)

  // Terceiro indicador: o que ainda está PREVISTO dentro do período filtrado.
  //
  // Antes ele somava "o mês atual" — mas calculado sobre o conjunto já filtrado, o
  // que o tornava a interseção entre o período escolhido e o mês corrente. Filtrando
  // qualquer outro mês, essa interseção é vazia e o card exibia R$ 0,00 com a tabela
  // cheia. Agora os três indicadores descrevem o MESMO conjunto: o que está na
  // tabela.
  const totalPrevisto = previstas.reduce((a, r) => a + Number(r.valor ?? 0), 0)

  // ─── Dados da Tabela Memoizados ───────────────────────────────────────────
  const tableData = useMemo(() => {
    return (receitas || []).map((r) => ({
      ...r,
      _fading: fadingIds.has(r.id),
    }))
  }, [receitas, fadingIds])

  // ─── Colunas ───────────────────────────────────────────────────────────────
  const columns = [
    {
      key: 'data_recebimento',
      header: 'Data',
      render: (val) => (
        <span className="font-mono text-xs text-muted-foreground">{formatDate(val)}</span>
      ),
    },
    {
      key: 'descricao',
      header: 'Descrição',
      render: (val, row) => (
        <div className="flex items-center gap-2">
          {row.tipo === 'recorrente' && (
            <Repeat className="h-3.5 w-3.5 shrink-0 text-primary" title="Recorrente" />
          )}
          <span className="font-medium text-foreground">{val}</span>
        </div>
      ),
    },
    {
      key: 'categoria',
      header: 'Categoria',
      filterType: 'select',
      render: (val) => <span className="text-muted-foreground">{val || '—'}</span>,
    },
    {
      key: 'valor',
      header: 'Valor',
      render: (val) => (
        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
          + {formatarMoeda(val)}
        </span>
      ),
    },
    {
      key: 'realizada',
      header: 'Status',
      filterType: 'boolean',
      filterTrueLabel: 'Recebida',
      filterFalseLabel: 'Prevista',
      render: (val) =>
        val ? (
          <Badge variant="success">
            <CheckCircle2 className="h-3 w-3" />
            Recebida
          </Badge>
        ) : (
          <Badge variant="secondary">
            <Clock className="h-3 w-3" />
            Prevista
          </Badge>
        ),
    },
    {
      key: 'acoes',
      header: 'Ação',
      sortable: false,
      render: (_, row) => (
        <TransacoesAcoesLinha
          descricao={row.descricao || 'receita'}
          concluido={Boolean(row.realizada)}
          entrada
          liquidando={recebimentoMutation.isPending && recebimentoMutation.variables?.id === row.id}
          onLiquidar={() => recebimentoMutation.mutate(row)}
          onEditar={() => handleEdit(row)}
          onExcluir={() => setDeleteId(row.id)}
        />
      ),
    },
  ]

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
            Receitas
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            Acompanhe suas entradas financeiras
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleAtualizar} disabled={isFetching}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button data-tour="receitas-nova" size="sm" onClick={() => navigate('/receitas/novo')}>
            <Plus className="mr-1.5 h-4 w-4" />
            Nova Receita
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div data-tour="receitas-resumo" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="bg-card border border-border/40 shadow-sm text-card-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
              Previsto no Período
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-foreground">{formatarMoeda(totalPrevisto)}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {previstas.length} receita(s) a receber
            </p>
          </CardContent>
        </Card>
 
        <Card className="bg-card border border-emerald-500/30 shadow-sm text-card-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
              Receitas Realizadas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{formatarMoeda(totalRealizado)}</p>
            <p className="text-xs text-muted-foreground mt-1">{realizadas.length} recebida(s)</p>
          </CardContent>
        </Card>
 
        <Card className="bg-card border border-border/40 shadow-sm text-card-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
              Ainda Previstas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              {formatarMoeda(previstas.reduce((a, r) => a + Number(r.valor ?? 0), 0))}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{previstas.length} a receber</p>
          </CardContent>
        </Card>
      </div>

      {/* Error */}
      {isError && (
        <Alert variant="error">
          Não foi possível carregar as receitas. Verifique a conexão com a API.
        </Alert>
      )}

      {/* Erro de exclusão */}
      {actionError && (
        <Alert variant="error">
          {actionError}
        </Alert>
      )}

      {/* Tabela */}
      <div data-tour="receitas-tabela">
        <DataTable
          columns={columns}
          data={tableData}
          isLoading={isLoading}
          pageSize={10}
          defaultFilters={{ data_recebimento: getCurrentMonthDateRange() }}
          emptyMessage="Nenhuma receita cadastrada."
          onFilteredDataChange={setFilteredReceitas}
          rowClassName={(row) =>
            row._fading ? 'opacity-0 scale-95 transition-all duration-500' : ''
          }
        />
      </div>

      {/* ─── Modal: Cadastro / Edição ─────────────────────────────────────────── */}


      {/* ─── Modal: Confirmar Exclusão ─────────────────────────────────────────── */}
      <Modal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        title="Confirmar Exclusão"
        description="Esta ação excluirá permanentemente a receita. Deseja continuar?"
      >
        <div className="flex gap-3 justify-end">
          <Button variant="outline" onClick={() => setDeleteId(null)}>
            Cancelar
          </Button>
          <Button
            onClick={() => deleteMutation.mutate(deleteId)}
            disabled={deleteMutation.isPending}
            className="bg-rose-600 hover:bg-rose-700 text-white border-0"
          >
            {deleteMutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Confirmar Exclusão
          </Button>
        </div>
      </Modal>
    </div>
  )
}

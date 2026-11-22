/**
 * Transações: o extrato do mês — entradas e saídas em ordem de data, num só lugar.
 *
 * Mesma linguagem do Dashboard: abertura com o mês contado em uma frase ("Em novembro
 * entraram… e saíram…"), o seletor de período do painel e os números rápidos em
 * `FaixaNumeros`, que somam o que a tabela está mostrando (acompanham os filtros). O
 * título e a descrição contam o mês inteiro.
 *
 * O seletor é o `SeletorPeriodo` do Dashboard, que fala em códigos relativos a hoje;
 * a página guarda o mês absoluto e converte nos dois sentidos (ver `lib/transacoes.js`),
 * então a consulta segue com `mes`/`ano` como antes.
 *
 * O extrato fica no `DataTable`, que dá filtro por coluna, ordenação e paginação. Por
 * isso não há agrupamento por dia com saldo diário: os grupos brigariam com a ordenação
 * escolhida pelo usuário (por valor, o mesmo dia se espalharia) e com a paginação.
 *
 * Cada linha carrega liquidação, edição e exclusão; o verbo da liquidação muda
 * conforme o tipo, a mesma regra do Calendário de Pagamentos.
 *
 * @returns {React.JSX.Element}
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Sparkles } from 'lucide-react';

import { deleteContaPagar, deleteReceita, fetchTransacoes } from '../services/financeiro';
import { desfazerLiquidacao, liquidarLancamento } from '../services/planejamento';
import { Button } from '../components/ui/Button';
import { Alert } from '../components/ui/Alert';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { DataTable } from '../components/ui/DataTable';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Secao } from '../components/ui/Secao';
import SeletorPeriodo from '../components/dashboard/SeletorPeriodo';
import {
  TransacoesAcoesLinha,
  TransacoesConfirmarExclusao,
  TransacoesSituacao,
  TransacoesTipo,
} from '../components/transacoes/TransacoesLinha';
import { useToast } from '../context/ToastContext';
import { useMoeda } from '../hooks/useMoeda';
import { mesDoPeriodo, nomeDoMes, periodoDoMes, totaisDoExtrato } from '../lib/transacoes';

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  const [year, month, day] = dateStr.split('-');
  return `${day}/${month}/${year}`;
};

const ehEntrada = (tx) => tx?.tipo === 'entrada';

/** A fatura é gerada por signal a partir das compras; editá-la à mão desalinharia as duas. */
const ehFaturaConsolidada = (tx) => Boolean(tx?.eh_fatura_cartao);

const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Título-frase do mês: carregando, erro, vazio ou o quanto entrou e saiu.
 *
 * @param {object} props
 * @param {string} props.nome Mês por extenso, em minúsculas.
 * @param {{entradas: number, saidas: number, quantidade: number}} props.totais
 * @param {boolean} props.carregando
 * @param {boolean} props.erro
 * @param {(valor: number) => string} props.formatarMoeda
 * @returns {React.JSX.Element}
 */
function FraseDoMes({ nome, totais, carregando, erro, formatarMoeda }) {
  if (carregando) return <>Carregando o extrato de {nome}…</>;
  if (erro) return <>O extrato de {nome} não carregou</>;
  if (totais.quantidade === 0) return <>Nada entrou nem saiu em {nome}</>;
  return (
    <>
      Em {nome} entraram <span className="text-positive">{formatarMoeda(totais.entradas)}</span> e
      saíram <span className="text-negative">{formatarMoeda(totais.saidas)}</span>
    </>
  );
}

/**
 * Descrição sob o título: o saldo do mês (pelo token de sinal) e o lembrete de que
 * despesas só entram no extrato depois de pagas.
 *
 * @param {object} props
 * @param {{saldo: number, quantidade: number}} props.totais
 * @param {boolean} props.mostrarSaldo
 * @param {(valor: number) => string} props.formatarMoeda
 * @returns {React.JSX.Element}
 */
function DescricaoDoMes({ totais, mostrarSaldo, formatarMoeda }) {
  const lembrete = 'Despesas só aparecem aqui depois de pagas; as pendentes ficam em Contas a Pagar.';
  if (!mostrarSaldo) return <>{lembrete}</>;
  const positivo = totais.saldo >= 0;
  return (
    <>
      {positivo ? 'O mês fecha com saldo de ' : 'O mês fecha no vermelho em '}
      <strong className={`font-semibold ${positivo ? 'text-positive' : 'text-negative'}`}>
        {positivo ? '+' : ''}{formatarMoeda(totais.saldo)}
      </strong>
      . {lembrete}
    </>
  );
}

export default function Transacoes() {
  const [alvo, setAlvo] = useState(() => mesDoPeriodo(0));
  const [filteredTransacoes, setFilteredTransacoes] = useState(null);
  const [paraExcluir, setParaExcluir] = useState(null);
  const { addToast } = useToast();
  const { formatarMoeda } = useMoeda();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // A API e a chave de cache recebem mês com zero à esquerda e ano em texto
  const mes = String(alvo.mes).padStart(2, '0');
  const ano = String(alvo.ano);

  const { data: transacoes = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['transacoes', mes, ano],
    queryFn: () => fetchTransacoes({ mes, ano }),
  });

  /** Invalida tudo que depende de um lançamento ter mudado de estado. */
  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: ['transacoes'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['saldoAtual'] });
  };

  const handleAtualizar = async () => {
    try {
      await refetch();
      addToast('Dados atualizados.', 'success');
    } catch {
      addToast('Não foi possível atualizar os dados.', 'error');
    }
  };

  /** Anterior/Atual/Próximo viram mês absoluto; o personalizado já chega por `setAlvo`. */
  const handlePeriodo = (periodo) => {
    const escolhido = mesDoPeriodo(periodo);
    if (escolhido) setAlvo(escolhido);
  };

  const liquidarMutation = useMutation({
    mutationFn: (tx) =>
      tx.transacao_realizada ? desfazerLiquidacao(tx.id) : liquidarLancamento(tx.id),
    onSuccess: (_, tx) => {
      invalidar();
      if (tx.transacao_realizada) {
        // O extrato só lista despesas pagas, então desfazer tira a linha da tela
        addToast(
          ehEntrada(tx)
            ? 'Receita voltou para pendente.'
            : 'Despesa voltou para pendente e saiu do extrato — ela está em Contas a Pagar.',
          'success'
        );
      } else {
        addToast(
          ehEntrada(tx) ? 'Receita marcada como recebida.' : 'Despesa marcada como paga.',
          'success'
        );
      }
    },
    onError: () => addToast('Não foi possível atualizar o lançamento.', 'error'),
  });

  const excluirMutation = useMutation({
    mutationFn: (tx) => (ehEntrada(tx) ? deleteReceita(tx.id) : deleteContaPagar(tx.id)),
    onSuccess: () => {
      invalidar();
      setParaExcluir(null);
      addToast('Lançamento excluído.', 'success');
    },
    onError: (erro) => {
      setParaExcluir(null);
      addToast(
        erro?.response?.data?.detail ?? 'Não foi possível excluir o lançamento.',
        'error'
      );
    },
  });

  const handleEditar = (tx) => {
    if (tx.cartao) navigate(`/compras-cartao/editar/${tx.id}`);
    else if (ehEntrada(tx)) navigate(`/receitas/editar/${tx.id}`);
    else navigate(`/contas-pagar/editar/${tx.id}`);
  };

  const nome = nomeDoMes(alvo.mes);
  const mesPorExtenso = `${nome} de ${ano}`;
  // O título conta o mês inteiro; a faixa acompanha os filtros da tabela
  const totaisDoMes = totaisDoExtrato(transacoes);
  const totaisFiltrados = totaisDoExtrato(filteredTransacoes ?? transacoes);
  const temMovimento = !isLoading && !isError && totaisDoMes.quantidade > 0;

  const columns = [
    {
      key: 'data',
      header: 'Data',
      cellClassName: 'whitespace-nowrap tabular-nums text-muted-foreground',
      render: (val) => formatDate(val),
    },
    {
      key: 'descricao',
      header: 'Descrição',
      render: (val, row) => (
        <span className="flex items-center gap-2">
          {row.evento_nome && (
            <span
              title={`Evento: ${row.evento_nome} (fora do orçamento mensal)`}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/12 px-2 py-0.5 text-xs font-semibold text-warning"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {row.evento_nome}
            </span>
          )}
          <span className="font-medium text-foreground">{val || 'Sem descrição'}</span>
        </span>
      ),
    },
    {
      key: 'categoria',
      header: 'Categoria',
      filterType: 'select',
      render: (val) => <span className="text-muted-foreground">{val || '—'}</span>,
    },
    {
      key: 'tipo',
      header: 'Tipo',
      filterType: 'select',
      filterOptions: [
        { value: 'entrada', label: 'Entrada' },
        { value: 'saida', label: 'Saída' },
      ],
      render: (val) => <TransacoesTipo entrada={val === 'entrada'} />,
    },
    {
      key: 'transacao_realizada',
      header: 'Situação',
      filterType: 'select',
      filterOptions: [
        { value: 'true', label: 'Concluído' },
        { value: 'false', label: 'Pendente' },
      ],
      filterAccessor: (row) => String(Boolean(row.transacao_realizada)),
      render: (val, row) => <TransacoesSituacao concluido={Boolean(val)} entrada={ehEntrada(row)} />,
    },
    {
      key: 'valor',
      header: 'Valor',
      cellClassName: 'font-display font-semibold tabular-nums whitespace-nowrap',
      render: (val, row) => {
        const entrada = ehEntrada(row);
        return (
          <span className={entrada ? 'text-positive' : 'text-negative'}>
            {entrada ? '+' : '-'} {formatarMoeda(Math.abs(Number(val ?? 0)))}
          </span>
        );
      },
    },
    {
      key: 'acoes',
      header: 'Ações',
      className: 'w-[156px]',
      cellClassName: 'py-1',
      sortable: false,
      render: (_, row) => {
        if (ehFaturaConsolidada(row)) {
          return (
            <span
              className="text-xs text-muted-foreground"
              title="A fatura é gerada a partir das compras do período — edite as compras, não a fatura."
            >
              Fatura consolidada
            </span>
          );
        }
        return (
          <TransacoesAcoesLinha
            descricao={row.descricao || 'lançamento'}
            concluido={Boolean(row.transacao_realizada)}
            entrada={ehEntrada(row)}
            liquidando={liquidarMutation.isPending && liquidarMutation.variables?.id === row.id}
            onLiquidar={() => liquidarMutation.mutate(row)}
            onEditar={() => handleEditar(row)}
            onExcluir={() => setParaExcluir(row)}
          />
        );
      },
    },
  ];

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        tituloGrande
        chamada={capitalizar(mesPorExtenso)}
        titulo={(
          <FraseDoMes
            nome={nome}
            totais={totaisDoMes}
            carregando={isLoading}
            erro={isError}
            formatarMoeda={formatarMoeda}
          />
        )}
        descricao={<DescricaoDoMes totais={totaisDoMes} mostrarSaldo={temMovimento} formatarMoeda={formatarMoeda} />}
        lateral={(
          <>
            <div className="flex flex-wrap items-center gap-2">
              {/* O seletor do Dashboard traz o próprio data-tour; este é o alvo do tour de Transações */}
              <div data-tour="transacoes-periodo">
                <SeletorPeriodo
                  periodo={periodoDoMes(alvo)}
                  mesPersonalizado={alvo}
                  onPeriodo={handlePeriodo}
                  onMesPersonalizado={setAlvo}
                />
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleAtualizar}
                disabled={isFetching}
                className="rounded-full text-muted-foreground hover:text-foreground"
                aria-label="Atualizar extrato"
                title="Atualizar extrato"
              >
                <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
              </Button>
            </div>
            <FaixaNumeros
              data-tour="transacoes-resumo"
              itens={[
                { rotulo: 'Entradas', valor: formatarMoeda(totaisFiltrados.entradas), tom: 'positivo' },
                { rotulo: 'Saídas', valor: formatarMoeda(totaisFiltrados.saidas), tom: 'negativo' },
                {
                  rotulo: 'Saldo',
                  valor: `${totaisFiltrados.saldo >= 0 ? '+' : ''}${formatarMoeda(totaisFiltrados.saldo)}`,
                  tom: totaisFiltrados.saldo >= 0 ? 'positivo' : 'negativo',
                },
              ]}
            />
          </>
        )}
      />

      {isError && (
        <Alert variant="error">
          Não foi possível carregar as transações. Verifique a conexão com a API.
        </Alert>
      )}

      <Secao
        titulo="O extrato do mês"
        descricao="Filtre pelo ícone de cada coluna e ordene clicando no cabeçalho. Os números do topo acompanham os filtros."
        data-tour="transacoes-tabela"
      >
        <DataTable
          columns={columns}
          data={transacoes}
          isLoading={isLoading}
          pageSize={15}
          caption={`Lançamentos de ${mesPorExtenso}`}
          emptyMessage={`Nenhuma transação em ${mesPorExtenso}.`}
          onFilteredDataChange={setFilteredTransacoes}
        />
      </Secao>

      {paraExcluir && (
        <TransacoesConfirmarExclusao
          transacao={paraExcluir}
          isPending={excluirMutation.isPending}
          onClose={() => setParaExcluir(null)}
          onConfirm={() => excluirMutation.mutate(paraExcluir)}
        />
      )}
    </div>
  );
}

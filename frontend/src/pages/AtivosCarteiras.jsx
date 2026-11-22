/**
 * Gerenciamento das carteiras de investimento (custódia por corretora ou banco).
 *
 * Mesma linguagem do painel de investimentos: a abertura conta o valor e em quantas
 * carteiras ele está, com os números rápidos à direita; abaixo, a distribuição do
 * valor entre carteiras e as seções de carteiras ativas e arquivadas. Cada carteira
 * segue como cartão porque é um objeto com ações próprias.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';

import { Button } from '../components/ui/Button';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Modal } from '../components/ui/Modal';
import { Secao } from '../components/ui/Secao';
import CarteiraFormModal from '../components/CarteiraFormModal';
import { CarteirasCartao } from '../components/investimentos/CarteirasCartao';
import { CarteirasDistribuicao } from '../components/investimentos/CarteirasDistribuicao';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeProvider';
import { useMoeda } from '../hooks/useMoeda';
import { numero } from '../lib/dashboard';
import {
  deleteCarteira,
  fetchCarteiras,
  updateCarteira,
} from '../services/investimentos';

const DESCRICAO =
  'Uma carteira por corretora ou banco. Os ativos continuam únicos — o que muda é onde cada posição está custodiada.';

/**
 * Confirmação de exclusão. Só aparece para carteira sem ordens — o backend recusa
 * as demais com 409, e o caminho delas é arquivar.
 */
function ExcluirCarteiraModal({ carteira, onConfirm, onClose, isPending }) {
  return (
    <Modal isOpen title="Confirmar exclusão" onClose={onClose} size="sm">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-negative/12">
          <Trash2 className="h-6 w-6 text-negative" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground">
          Excluir a carteira <span className="font-semibold text-foreground">"{carteira.nome}"</span>?
          Esta ação não pode ser desfeita.
        </p>
        <div className="flex w-full gap-3">
          <Button variant="outline" onClick={onClose} className="h-10 flex-1 rounded-xl text-xs">
            Cancelar
          </Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={isPending}
            className="h-10 flex-1 rounded-xl text-xs"
          >
            {isPending ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Excluir'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Números da abertura, derivados da lista: total investido, fatias por carteira
 * (maior primeiro) e contagens. A ordem da lista em si não muda — vem da API.
 *
 * @param {object[]} carteiras
 */
function resumoCarteiras(carteiras) {
  const comValor = carteiras
    .map((c) => ({ id: c.id, nome: c.nome, cor: c.cor, valor: numero(c.valor_investido) }))
    .filter((c) => c.valor > 0)
    .sort((a, b) => b.valor - a.valor);
  const total = comValor.reduce((soma, c) => soma + c.valor, 0);
  const fatias = comValor.map((c) => ({ ...c, pct: total ? (c.valor / total) * 100 : 0 }));
  const noHorizonte = carteiras
    .filter((c) => c.considerar_no_saldo)
    .reduce((soma, c) => soma + numero(c.valor_investido), 0);
  return {
    total,
    fatias,
    noHorizonte,
    ativas: carteiras.filter((c) => c.ativa),
    arquivadas: carteiras.filter((c) => !c.ativa),
  };
}

function TituloCarteiras({ total, quantidade, formatarMoeda }) {
  if (!quantidade) return <>Carteiras</>;
  return (
    <>
      <span className="underline decoration-primary decoration-4 underline-offset-8">{formatarMoeda(total)}</span>
      {' '}distribuídos em {quantidade} {quantidade === 1 ? 'carteira' : 'carteiras'}
    </>
  );
}

export default function AtivosCarteiras() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const { formatarMoeda } = useMoeda();
  const { resolvedTheme } = useTheme();

  const [formAberto, setFormAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState(null);
  const [paraExcluir, setParaExcluir] = useState(null);

  const {
    data: carteiras = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({ queryKey: ['carteiras'], queryFn: fetchCarteiras });

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: ['carteiras'] });
    queryClient.invalidateQueries({ queryKey: ['investimentosDashboard'] });
  };

  const arquivarMutation = useMutation({
    mutationFn: ({ id, ativa }) => updateCarteira({ id, ativa }),
    onSuccess: (_, variaveis) => {
      invalidar();
      addToast(
        variaveis.ativa ? 'Carteira reativada.' : 'Carteira arquivada. O histórico foi preservado.',
        'success'
      );
    },
    onError: () => addToast('Não foi possível alterar a carteira.', 'error'),
  });

  const excluirMutation = useMutation({
    mutationFn: (id) => deleteCarteira(id),
    onSuccess: () => {
      invalidar();
      setParaExcluir(null);
      addToast('Carteira excluída.', 'success');
    },
    onError: (erro) => {
      setParaExcluir(null);
      addToast(
        erro?.response?.data?.detail ??
          'Não foi possível excluir a carteira. Arquive-a para tirá-la dos filtros.',
        'error'
      );
    },
  });

  const abrirCriacao = () => {
    setEmEdicao(null);
    setFormAberto(true);
  };

  const abrirEdicao = (carteira) => {
    setEmEdicao(carteira);
    setFormAberto(true);
  };

  const { total, fatias, noHorizonte, ativas, arquivadas } = resumoCarteiras(carteiras);
  const participacaoPorId = new Map(fatias.map((f) => [f.id, f.pct]));

  const renderCartao = (carteira) => (
    <CarteirasCartao
      key={carteira.id}
      carteira={carteira}
      participacao={participacaoPorId.get(carteira.id) ?? null}
      formatarMoeda={formatarMoeda}
      onEditar={() => abrirEdicao(carteira)}
      onAlternarArquivo={() => arquivarMutation.mutate({ id: carteira.id, ativa: !carteira.ativa })}
      alternandoArquivo={arquivarMutation.isPending && arquivarMutation.variables?.id === carteira.id}
      onExcluir={() => setParaExcluir(carteira)}
    />
  );

  const temDados = !isLoading && !isError;
  const grade = 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4';

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        chamada="Investimentos · Carteiras"
        tituloGrande={fatias.length > 0}
        titulo={<TituloCarteiras total={total} quantidade={fatias.length} formatarMoeda={formatarMoeda} />}
        descricao={DESCRICAO}
        lateral={(
          <>
            <div className="flex justify-start lg:justify-end">
              <Button data-tour="carteiras-nova" onClick={abrirCriacao} className="gap-1.5 rounded-xl">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nova carteira
              </Button>
            </div>
            {temDados && carteiras.length > 0 && (
              <FaixaNumeros itens={[
                { rotulo: 'Ativas', valor: ativas.length },
                { rotulo: 'Arquivadas', valor: arquivadas.length },
                { rotulo: 'No saldo do Horizonte', valor: formatarMoeda(noHorizonte) },
              ]} />
            )}
          </>
        )}
      />

      {isError && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-negative/30 bg-negative/5 p-4 text-sm text-negative">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Não foi possível carregar as carteiras.{' '}
            <button
              type="button"
              onClick={() => refetch()}
              className="rounded font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Tentar de novo
            </button>
          </span>
        </div>
      )}

      {isLoading && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
          Carregando carteiras…
        </p>
      )}

      {temDados && carteiras.length === 0 && (
        <Secao titulo="Nenhuma carteira ainda">
          <p className="max-w-2xl text-sm text-muted-foreground">
            Crie uma carteira para cada corretora ou banco onde seus investimentos estão custodiados.
          </p>
        </Secao>
      )}

      {temDados && fatias.length > 1 && (
        <Secao indice={1} titulo="Distribuição do valor" descricao="Quanto do valor investido está em cada carteira">
          <CarteirasDistribuicao itens={fatias} tema={resolvedTheme} formatarMoeda={formatarMoeda} />
        </Secao>
      )}

      {temDados && ativas.length > 0 && (
        <Secao indice={fatias.length > 1 ? 2 : 1} titulo="Carteiras ativas">
          <div className={grade}>{ativas.map(renderCartao)}</div>
        </Secao>
      )}

      {temDados && arquivadas.length > 0 && (
        <Secao
          indice={(fatias.length > 1 ? 2 : 1) + (ativas.length > 0 ? 1 : 0)}
          titulo="Arquivadas"
          descricao="Saem dos filtros, mas o histórico continua preservado"
        >
          <div className={grade}>{arquivadas.map(renderCartao)}</div>
        </Secao>
      )}

      <CarteiraFormModal
        isOpen={formAberto}
        carteira={emEdicao}
        onClose={() => setFormAberto(false)}
        onSaved={() =>
          addToast(emEdicao ? 'Carteira atualizada.' : 'Carteira criada.', 'success')
        }
      />

      {paraExcluir && (
        <ExcluirCarteiraModal
          carteira={paraExcluir}
          isPending={excluirMutation.isPending}
          onClose={() => setParaExcluir(null)}
          onConfirm={() => excluirMutation.mutate(paraExcluir.id)}
        />
      )}
    </div>
  );
}

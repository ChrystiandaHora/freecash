/**
 * Quadro Kanban das contas a pagar, com arrastar-e-soltar.
 *
 * Sete colunas derivadas do vencimento — Atrasadas, Vence Hoje, Vence amanhã, Vence 2
 * dias, Vence 3 dias, Pendentes e Pagas. A classificação é sempre calculada a partir
 * de `data_vencimento`: o backend não guarda "em que coluna a conta está", e não
 * deveria — a coluna é uma leitura do prazo, que muda sozinha com a passagem do dia.
 *
 * Só aparecem as colunas com contas e as que são alvo de soltar (`COLUNAS_ALVO`, hoje
 * só Pagas): cinco colunas vazias ocupavam a primeira dobra dizendo "Nenhuma conta
 * aqui". As de prazo curto recolhidas viram uma linha (`fraseColunasVazias`).
 *
 * Arrastar um card para **Pagas** dispara `pagarConta`; mover entre as outras colunas
 * não faz nada, porque mudar de coluna significaria reescrever o vencimento e não
 * é isso que o gesto promete. Clicar no corpo do card abre `ContaPagarEditModal`.
 * O teclado segue o padrão do @hello-pangea/dnd: foco na alça, Espaço para pegar,
 * setas para mover, Espaço para soltar, Esc para cancelar.
 *
 * Vive em `components/` porque tem dois consumidores: a tela de Contas a Pagar, onde é
 * uma das duas visões, e a rota dedicada `/contas-kanban`. Recebe as contas já
 * filtradas por quem o usa — o recorte de período é decisão da tela, não do quadro.
 *
 * Os `ref`/props do dnd são aplicados dentro das funções de render de `Droppable` e
 * `Draggable`, e não repassados como objeto `provided` a um componente: a regra
 * `react-hooks/refs` trata esse objeto (que carrega `innerRef`) como ref lida no render.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { AlertCircle, CalendarDays, CheckCircle2, GripVertical } from 'lucide-react';

import { pagarConta } from '../../services/financeiro';
import { useToast } from '../../context/ToastContext';
import ContaPagarEditModal from '../ContaPagarEditModal';
import { agruparPorColuna } from '../../lib/contasKanban';
import { colunasVisiveis, fraseColunasVazias } from '../../lib/contasPagar';
import { useMoeda } from '../../hooks/useMoeda';

// Cor do ícone da coluna pelos tokens semânticos (as de `contasKanban` são fixas)
const TOM_COLUNA = {
  atrasadas: 'text-negative',
  hoje: 'text-warning',
  amanha: 'text-warning',
  vence_2_dias: 'text-warning',
  vence_3_dias: 'text-warning',
  pendentes: 'text-muted-foreground',
  pagas: 'text-positive',
};

const formatDueDate = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return 'Sem data'
  const parts = dateStr.split('-')
  if (parts.length < 3) return dateStr
  const [, month, day] = parts
  return `${day}/${month}`
}

// ─── Card de Conta (conteúdo; o contêiner arrastável fica no render do Draggable) ──

const ConteudoCard = ({ conta, colId, alcaProps, onEdit }) => {
  const { formatarMoeda } = useMoeda()
  const isAtrasada = colId === 'atrasadas'
  const isPaga = colId === 'pagas'

  return (
    <>
      <div className="mb-2 flex items-start justify-between gap-2">
        <span
          {...alcaProps}
          className="-ml-1 -mt-0.5 flex min-h-6 min-w-6 cursor-grab items-center justify-center rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
          aria-label={`Arrastar ${conta.descricao}`}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </span>
        {isPaga && (
          <span className="inline-flex items-center gap-1 rounded-full bg-positive/12 px-2 py-0.5 text-xs font-semibold text-positive">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            Paga
          </span>
        )}
        {isAtrasada && (
          <span className="inline-flex items-center gap-1 rounded-full bg-negative/12 px-2 py-0.5 text-xs font-semibold text-negative">
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
            Atrasada
          </span>
        )}
      </div>

      {/* <button> nativo só no corpo: não engloba a alça, e cada controle tem seu foco */}
      <button
        type="button"
        onClick={() => onEdit(conta)}
        className="block w-full cursor-pointer rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        aria-label={`Editar ${conta.descricao}`}
      >
        <p className="mb-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
          {conta.descricao}
        </p>
        {conta.categoria && (
          <p className="text-xs text-muted-foreground">{conta.categoria}</p>
        )}
        <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarDays className="h-3 w-3" aria-hidden="true" />
            {formatDueDate(conta.data_vencimento)}
          </span>
          <span className={`font-display text-sm font-semibold tabular-nums ${isAtrasada ? 'text-negative' : 'text-foreground'}`}>
            {formatarMoeda(conta.valor)}
          </span>
        </div>
      </button>
    </>
  )
}

// ─── Cabeçalho e vazio da coluna ──────────────────────────────────────────────

const CabecalhoColuna = ({ col, contas }) => {
  const { formatarMoeda } = useMoeda()
  const Icon = col.icon
  const total = contas.reduce((a, c) => a + Number(c.valor ?? 0), 0)

  return (
    <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Icon className={`h-4 w-4 ${TOM_COLUNA[col.id] ?? 'text-muted-foreground'}`} aria-hidden="true" />
        {col.label}
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-border bg-card px-1 text-xs font-semibold text-muted-foreground tabular-nums">
          {contas.length}
        </span>
      </h3>
      {contas.length > 0 && (
        <span className="text-xs font-medium text-muted-foreground tabular-nums">{formatarMoeda(total)}</span>
      )}
    </div>
  )
}

const DicaSoltar = ({ col }) => (
  <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-border px-4 text-center">
    <p className="text-xs text-muted-foreground">
      {col.id === 'pagas' ? 'Solte um card aqui para registrar o pagamento' : 'Nenhuma conta aqui'}
    </p>
  </div>
)

/**
 * @param {{contas: Array<Object>}} props
 * @returns {React.JSX.Element} Quadro com as colunas e os cards arrastáveis.
 */
export default function QuadroContasPagar({ contas = [] }) {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [editingConta, setEditingConta] = useState(null);

  // Toast em vez de Alert local: se auto-dispensa e não fica preso na tela
  const pagarMutation = useMutation({
    mutationFn: pagarConta,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contasPagar'] });
      addToast('Pagamento registrado com sucesso.', 'success');
    },
    onError: () => {
      // O card volta à coluna de origem na revalidação; o toast explica por quê
      queryClient.invalidateQueries({ queryKey: ['contasPagar'] });
      addToast('Não foi possível registrar o pagamento. Tente novamente.', 'error');
    },
  });

  const columnData = useMemo(() => agruparPorColuna(contas), [contas]);
  const colunas = colunasVisiveis(columnData);
  const linhaRecolhidas = fraseColunasVazias(columnData);

  const onDragEnd = (result) => {
    const { source, destination, draggableId } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId) return;

    if (destination.droppableId === 'pagas') {
      pagarMutation.mutate(Number(draggableId));
    }
  };

  return (
    <>
      {linhaRecolhidas && (
        <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-positive" aria-hidden="true" />
          {linhaRecolhidas}
        </p>
      )}
      <DragDropContext onDragEnd={onDragEnd}>
        <div className="-mx-1 flex gap-4 overflow-x-auto px-1 pb-4">
          {colunas.map((col) => {
            const contasColuna = columnData[col.id] ?? [];
            return (
              <div
                key={col.id}
                className="flex min-h-[260px] min-w-[16rem] max-w-[24rem] flex-1 shrink-0 flex-col rounded-2xl border border-border bg-muted/40"
              >
                <CabecalhoColuna col={col} contas={contasColuna} />
                <Droppable droppableId={col.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={`max-h-[calc(100vh-380px)] min-h-[160px] flex-1 space-y-3 overflow-y-auto rounded-b-2xl p-3 pt-1 transition-colors duration-200 ${
                        snapshot.isDraggingOver ? 'bg-primary/5 ring-1 ring-inset ring-primary/30' : ''
                      }`}
                    >
                      {contasColuna.length === 0 && !snapshot.isDraggingOver && <DicaSoltar col={col} />}
                      {contasColuna.map((conta, index) => (
                        <Draggable key={String(conta.id)} draggableId={String(conta.id)} index={index}>
                          {(arrastavel, estado) => (
                            <div
                              ref={arrastavel.innerRef}
                              {...arrastavel.draggableProps}
                              className={`select-none rounded-xl border border-border bg-card p-4 transition-shadow duration-200 ${
                                estado.isDragging ? 'shadow-xl ring-2 ring-primary/30' : 'hover:shadow-md'
                              }`}
                            >
                              <ConteudoCard
                                conta={conta}
                                colId={col.id}
                                alcaProps={arrastavel.dragHandleProps}
                                onEdit={setEditingConta}
                              />
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </div>
            );
          })}
        </div>
      </DragDropContext>

      <ContaPagarEditModal
        conta={editingConta}
        onClose={() => setEditingConta(null)}
        onSaved={() => addToast('Conta atualizada com sucesso.', 'success')}
        onError={() => addToast('Não foi possível salvar a conta. Tente novamente.', 'error')}
        onPaid={() => addToast('Pagamento registrado com sucesso.', 'success')}
        onPayError={() => addToast('Não foi possível registrar o pagamento. Tente novamente.', 'error')}
      />
    </>
  );
}

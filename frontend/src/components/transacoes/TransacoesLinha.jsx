/**
 * Peças de apresentação do extrato de Transações: selo do tipo, situação, ações da
 * linha e confirmação de exclusão. Não consultam nada — a página decide o que fazer.
 */
import { ArrowDown, ArrowUp, CheckCircle2, Circle, Pencil, RefreshCw, Trash2, Undo2 } from 'lucide-react';

import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useMoeda } from '../../hooks/useMoeda';

/**
 * Selo de entrada ou saída: cor e ícone de seta juntos, com a palavra ao lado.
 *
 * @param {object} props
 * @param {boolean} props.entrada
 * @returns {React.JSX.Element}
 */
export function TransacoesTipo({ entrada }) {
  const Icone = entrada ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
      entrada ? 'bg-positive/12 text-positive' : 'bg-negative/12 text-negative'
    }`}>
      <Icone className="h-3 w-3" aria-hidden="true" />
      {entrada ? 'Entrada' : 'Saída'}
    </span>
  );
}

/**
 * Situação do lançamento. Nunca só por cor: o ícone muda de forma (círculo cheio x
 * vazio) e o texto diz a palavra.
 *
 * @param {object} props
 * @param {boolean} props.concluido
 * @param {boolean} props.entrada Decide entre "Recebido" e "Pago".
 * @returns {React.JSX.Element}
 */
export function TransacoesSituacao({ concluido, entrada }) {
  if (!concluido) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <Circle className="h-3.5 w-3.5" aria-hidden="true" />
        Pendente
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-positive">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      {entrada ? 'Recebido' : 'Pago'}
    </span>
  );
}

/**
 * Ações da linha em botões fantasma de 44px: presentes sempre (teclado e toque não
 * têm hover), mas sem borda, para não competir com os valores. O verbo da liquidação
 * muda conforme o tipo e a situação, a mesma regra do Calendário de Pagamentos.
 *
 * @param {object} props
 * @param {string} props.descricao Nome da linha, para os nomes acessíveis.
 * @param {boolean} props.concluido
 * @param {boolean} props.entrada
 * @param {boolean} props.liquidando Desabilita a liquidação enquanto a desta linha está em curso.
 * @param {() => void} props.onLiquidar
 * @param {() => void} props.onEditar
 * @param {() => void} props.onExcluir
 * @returns {React.JSX.Element}
 */
export function TransacoesAcoesLinha({ descricao, concluido, entrada, liquidando, onLiquidar, onEditar, onExcluir }) {
  const verbo = concluido ? 'Voltar para pendente' : entrada ? 'Marcar como recebido' : 'Marcar como pago';
  const IconeLiquidar = concluido ? Undo2 : CheckCircle2;
  const fantasma = 'rounded-full text-muted-foreground';

  return (
    <div className="-ml-3 flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        onClick={onLiquidar}
        disabled={liquidando}
        className={`${fantasma} hover:bg-positive/12 hover:text-positive`}
        title={verbo}
        aria-label={`${verbo}: ${descricao}`}
      >
        <IconeLiquidar className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={onEditar}
        className={`${fantasma} hover:text-foreground`}
        title="Editar"
        aria-label={`Editar ${descricao}`}
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={onExcluir}
        className={`${fantasma} hover:bg-negative/12 hover:text-negative`}
        title="Excluir"
        aria-label={`Excluir ${descricao}`}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * Confirmação de exclusão de um lançamento do extrato.
 *
 * @param {object} props
 * @param {{descricao?: string, valor?: number|string}} props.transacao
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onClose
 * @param {boolean} props.isPending
 * @returns {React.JSX.Element}
 */
export function TransacoesConfirmarExclusao({ transacao, onConfirm, onClose, isPending }) {
  const { formatarMoeda } = useMoeda();

  return (
    <Modal isOpen title="Confirmar exclusão" onClose={onClose} size="sm">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
          <Trash2 className="h-6 w-6 text-destructive" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground">
          Excluir{' '}
          <span className="font-semibold text-foreground">
            &ldquo;{transacao.descricao || 'este lançamento'}&rdquo;
          </span>{' '}
          de {formatarMoeda(Math.abs(Number(transacao.valor ?? 0)))}? Esta ação não pode
          ser desfeita.
        </p>
        <div className="flex w-full gap-3">
          <Button variant="outline" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button variant="destructive" onClick={onConfirm} disabled={isPending} className="flex-1 font-semibold">
            {isPending ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Excluir'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

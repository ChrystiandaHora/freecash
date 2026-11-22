/**
 * Peças de apresentação do Histórico de Ordens: selo do tipo da ordem, ações da linha
 * e confirmação de exclusão. Não consultam nada — a página decide o que fazer.
 */
import { Pencil, RefreshCw, Trash2 } from 'lucide-react';

import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

/**
 * Selo do tipo da ordem (compra, venda, provento, transferência).
 *
 * @param {object} props
 * @param {{label: string, icon: React.ComponentType, color: string, bg: string}} props.config
 * @returns {React.JSX.Element}
 */
export function HistoricoTipoOrdem({ config }) {
  const Icon = config.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${config.bg} ${config.color}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {config.label}
    </span>
  );
}

/**
 * Ações da linha em botões fantasma: presentes sempre (teclado e toque não têm hover),
 * mas sem borda, para não competir com os números.
 *
 * Transferência não se edita — as duas pernas precisam mudar juntas —, então o lápis
 * aparece apagado, com a explicação no nome acessível e no `title`.
 *
 * @param {object} props
 * @param {boolean} props.transferencia
 * @param {string} props.descricao Ordem por extenso, para os nomes acessíveis ("Compra de PETR4 em 01/02/2026").
 * @param {() => void} props.onEditar
 * @param {() => void} props.onExcluir
 * @returns {React.JSX.Element}
 */
export function HistoricoAcoesLinha({ transferencia, descricao, onEditar, onExcluir }) {
  return (
    <div className="-ml-3 flex items-center gap-1">
      {transferencia ? (
        <span
          role="img"
          className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground/50"
          title="Transferências não podem ser editadas diretamente — exclua e refaça a transferência."
          aria-label="Edição desabilitada para transferências"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </span>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          onClick={onEditar}
          className="rounded-full text-muted-foreground hover:text-foreground"
          title="Editar"
          aria-label={`Editar ordem: ${descricao}`}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        onClick={onExcluir}
        className="rounded-full text-muted-foreground hover:bg-negative/12 hover:text-negative"
        title="Excluir"
        aria-label={`Excluir ordem: ${descricao}`}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * Confirmação de exclusão; para transferência, avisa que as duas pernas somem juntas.
 *
 * @param {object} props
 * @param {string} props.label Ordem por extenso.
 * @param {boolean} props.isTransferencia
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onClose
 * @param {boolean} props.isPending
 * @returns {React.JSX.Element}
 */
export function HistoricoConfirmarExclusao({ label, isTransferencia, onConfirm, onClose, isPending }) {
  return (
    <Modal isOpen title="Confirmar exclusão" onClose={onClose} size="sm">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
          <Trash2 className="h-6 w-6 text-destructive" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground">
          Tem certeza que deseja excluir a ordem de <span className="font-semibold text-foreground">{label}</span>?
          {isTransferencia ? (
            <span className="mt-2 block text-xs font-semibold text-warning">
              Esta é uma transferência. A exclusão removerá tanto a saída quanto a entrada correspondente, desfazendo a transferência por completo.
            </span>
          ) : (
            <span className="mt-1 block">Esta ação não pode ser desfeita.</span>
          )}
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

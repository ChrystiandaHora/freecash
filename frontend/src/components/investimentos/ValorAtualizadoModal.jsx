/**
 * Diálogo «Informar valor atualizado» de um ativo de renda fixa (CDB, Tesouro, LCI…).
 *
 * Sem cotação de mercado, a posição aparecia pelo valor aplicado e o rendimento nunca
 * entrava no patrimônio. O valor da posição inteira, como a corretora ou a B3 mostram,
 * vira no backend a cotação por título daquela data (ver docs/cotacoes-e-preco-medio.md).
 *
 * @param {Object} props
 * @param {Object|null} props.ativo - Ativo de renda fixa; `null` mantém o diálogo fechado.
 * @param {Function} props.onClose - Fecha o diálogo.
 * @param {Function} [props.onSaved] - Recebe o ativo depois de salvar.
 * @returns {React.JSX.Element}
 */
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banknote, Loader2 } from 'lucide-react';

import { informarValorAtualizado } from '../../services/investimentos';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { useMoeda } from '../../hooks/useMoeda';
import { formatarData, paraISO } from '../../lib/datas';
import { dataNoFuturo, mensagemDeErroValor, resumoValorAtualizado } from '../../lib/valorAtualizado';

const schema = z.object({
  valor: z.coerce.number().positive('Informe um valor maior que zero'),
  data: z
    .string()
    .min(1, 'Data obrigatória')
    .refine((iso) => !dataNoFuturo(iso), 'A data não pode estar no futuro'),
});

// Tudo o que lê a cotação do ativo; os sinais entram porque o valor muda o total a mercado da carteira
const CONSULTAS_AFETADAS = [
  ['ativos'], ['ativoDetalhe'], ['investimentosDashboard'], ['historicoCotacoes'], ['telao'], ['investimentosSinais'],
];

const formatarQuantidade = (valor) =>
  Number(valor || 0).toLocaleString('pt-BR', { maximumFractionDigits: 8 });

export default function ValorAtualizadoModal({ ativo, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const { formatarMoeda } = useMoeda();
  const isOpen = !!ativo;
  const hoje = paraISO(new Date());

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema) });

  const { mutate, isPending, isError, error, reset: limparEnvio } = useMutation({
    mutationFn: (valores) => informarValorAtualizado({ id: ativo.id, ...valores }),
    onSuccess: () => {
      CONSULTAS_AFETADAS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
      onSaved?.(ativo);
      onClose();
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    reset({ valor: '', data: hoje });
    limparEnvio();
  }, [isOpen, ativo?.id, hoje, reset, limparEnvio]);

  const { custo, valorConsiderado, ultimaData } = resumoValorAtualizado(ativo);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Informar valor atualizado"
      description={
        ativo
          ? `Quanto vale a posição inteira de ${ativo.ticker}, como mostra a corretora ou a B3. O rendimento passa a contar no patrimônio e no ganho de capital.`
          : undefined
      }
    >
      <form onSubmit={handleSubmit((valores) => mutate(valores))} className="space-y-6" noValidate>
        <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border/60 bg-muted/30 p-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Quantidade</dt>
            <dd className="font-semibold tabular-nums">{formatarQuantidade(ativo?.quantidade)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Valor aplicado</dt>
            <dd className="font-semibold tabular-nums">{formatarMoeda(custo)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Considerado hoje</dt>
            <dd className="font-semibold tabular-nums">{formatarMoeda(valorConsiderado)}</dd>
            <dd className="text-xs text-muted-foreground">
              {ultimaData ? `informado em ${formatarData(ultimaData)}` : 'pelo valor aplicado'}
            </dd>
          </div>
        </dl>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="valor-atualizado-valor" className="text-sm font-medium text-foreground">
              Valor atualizado (R$) <span className="text-red-500">*</span>
            </label>
            <Input
              id="valor-atualizado-valor"
              {...register('valor')}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              placeholder="0,00"
              aria-invalid={!!errors.valor}
              aria-describedby={errors.valor ? 'valor-atualizado-valor-erro' : 'valor-atualizado-valor-dica'}
            />
            {errors.valor ? (
              <p id="valor-atualizado-valor-erro" role="alert" className="text-xs text-red-500">
                {errors.valor.message}
              </p>
            ) : (
              <p id="valor-atualizado-valor-dica" className="text-xs text-muted-foreground">
                Na posição de renda fixa da B3, é a coluna «Valor Atualizado CURVA».
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="valor-atualizado-data" className="text-sm font-medium text-foreground">
              Data do valor <span className="text-red-500">*</span>
            </label>
            <Input
              id="valor-atualizado-data"
              {...register('data')}
              type="date"
              max={hoje}
              aria-invalid={!!errors.data}
              aria-describedby={errors.data ? 'valor-atualizado-data-erro' : undefined}
            />
            {errors.data && (
              <p id="valor-atualizado-data-erro" role="alert" className="text-xs text-red-500">
                {errors.data.message}
              </p>
            )}
          </div>
        </div>

        {isError && (
          <p role="alert" className="text-sm text-red-500">
            {mensagemDeErroValor(error)}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-border/60 pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending} className="rounded-xl">
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={isPending}
            className="rounded-xl border-0 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Banknote className="mr-1.5 h-4 w-4" aria-hidden="true" />
            )}
            Salvar valor
          </Button>
        </div>
      </form>
    </Modal>
  );
}

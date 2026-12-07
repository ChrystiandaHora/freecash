import { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Save, Repeat, ArrowUpCircle } from 'lucide-react';

import { fetchReceita, createReceita, updateReceita } from '../../services/financeiro';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { CampoCategoria } from '../../components/CampoCategoria';
import { extrairErros } from '../../lib/apiErros';
import { paraISO } from '../../lib/datas';
import { erroDeRecebimento, montarPayloadReceita, podeLancarComoRecebida } from '../../lib/receitas';

const schema = z.object({
  descricao: z.string().min(3, 'Descrição obrigatória (mín. 3 caracteres)'),
  categoria: z.string().min(1, 'Informe a categoria'),
  valor: z.coerce.number().positive('Valor deve ser positivo'),
  data_recebimento: z.string().min(1, 'Data obrigatória'),
  tipo: z.enum(['unica', 'recorrente']),
  recorrencia: z.string().optional(),
  data_fim: z.string().optional(),
  realizada: z.boolean().optional(),
}).superRefine((valores, ctx) => {
  // Na recorrente a caixa fica oculta e o payload descarta `realizada`; não há o que travar
  const erro = valores.tipo === 'unica' ? erroDeRecebimento(valores, paraISO(new Date())) : null;
  if (erro) ctx.addIssue({ code: 'custom', path: ['data_recebimento'], message: erro });
});

export default function ReceitaForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const { register, control, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { tipo: 'unica', categoria: '', realizada: false },
  });

  const watchTipo = watch('tipo');
  const mostrarRecebida = podeLancarComoRecebida({ isEdit, tipo: watchTipo });

  // Query to fetch single record when in edit mode
  const { data: receita, isLoading: isFetching } = useQuery({
    queryKey: ['receita', id],
    queryFn: () => fetchReceita(id),
    enabled: isEdit,
  });

  useEffect(() => {
    if (receita) {
      reset({
        descricao: receita.descricao,
        categoria: receita.categoria || '',
        valor: receita.valor,
        data_recebimento: receita.data_recebimento,
        tipo: receita.tipo === 'recorrente' ? 'recorrente' : 'unica',
        recorrencia: receita.recorrencia || '',
        data_fim: receita.data_fim || '',
      });
    }
  }, [receita, reset]);

  const createMutation = useMutation({
    mutationFn: createReceita,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['receitas'] });
      queryClient.invalidateQueries({ queryKey: ['categorias'] });
      navigate('/receitas');
    },
  });

  const updateMutation = useMutation({
    mutationFn: updateReceita,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['receitas'] });
      queryClient.invalidateQueries({ queryKey: ['categorias'] });
      navigate('/receitas');
    },
  });

  const onSubmit = (values) => {
    const payload = montarPayloadReceita(values, { isEdit });
    if (isEdit) {
      updateMutation.mutate({ id, ...payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const erroSalvar = createMutation.error || updateMutation.error;
  const mensagemErroSalvar = erroSalvar
    ? (extrairErros(erroSalvar).porCampo.realizada || 'Erro ao salvar receita. Tente novamente.')
    : '';

  if (isEdit && isFetching) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <button
          onClick={() => navigate('/receitas')}
          className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          title="Voltar"
          aria-label="Voltar"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">
            {isEdit ? 'Editar Receita' : 'Nova Receita'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isEdit ? 'Altere os dados da entrada financeira' : 'Cadastre uma entrada financeira única ou recorrente'}
          </p>
        </div>
      </div>

      {/* Card Form Container */}
      <Card className="border-border/60 shadow-lg">
        <CardHeader className="bg-muted/10 pb-4">
          <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Dados da Receita
          </CardTitle>
        </CardHeader>
        <CardContent className="p-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            {/* Tipo: Única ou Recorrente */}
            <div className="space-y-2" data-tour="receita-form-tipo">
              <span id="tipo-receita-label" className="text-sm font-medium text-foreground">
                Tipo de Receita
              </span>
              <div role="radiogroup" aria-labelledby="tipo-receita-label" className="flex gap-4">
                {[
                  { value: 'unica', label: 'Receita Única', Icon: ArrowUpCircle },
                  { value: 'recorrente', label: 'Recorrente', Icon: Repeat },
                ].map(({ value, label, Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={watchTipo === value}
                    onClick={() => {
                      setValue('tipo', value);
                    }}
                    className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium transition-all duration-200 ${
                      watchTipo === value
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:border-primary/40'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="receita-descricao" className="text-sm font-medium text-foreground">
                  Descrição <span className="text-red-500">*</span>
                </label>
                <Input
                  id="receita-descricao"
                  {...register('descricao')}
                  placeholder="Ex: Salário, Freelance React..."
                  aria-invalid={!!errors.descricao}
                  aria-describedby={errors.descricao ? "receita-descricao-error" : undefined}
                />
                {errors.descricao && (
                  <p id="receita-descricao-error" role="alert" className="text-xs text-red-500">{errors.descricao.message}</p>
                )}
              </div>

              <div className="space-y-1.5" data-tour="receita-form-categoria">
                <label htmlFor="receita-categoria" className="text-sm font-medium text-foreground">
                  Categoria <span className="text-red-500">*</span>
                </label>
                <Controller
                  name="categoria"
                  control={control}
                  render={({ field }) => (
                    <CampoCategoria
                      id="receita-categoria"
                      tipo="R"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      invalid={!!errors.categoria}
                      describedBy={errors.categoria ? "receita-categoria-dica receita-categoria-error" : "receita-categoria-dica"}
                    />
                  )}
                />
                <p id="receita-categoria-dica" className="text-xs text-muted-foreground">
                  Não achou? Escolha “+ Nova categoria…” no fim da lista.
                </p>
                {errors.categoria && (
                  <p id="receita-categoria-error" role="alert" className="text-xs text-red-500">{errors.categoria.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="receita-valor" className="text-sm font-medium text-foreground">
                  Valor (R$) <span className="text-red-500">*</span>
                </label>
                <Input
                  id="receita-valor"
                  {...register('valor')}
                  type="number"
                  step="0.01"
                  placeholder="0,00"
                  aria-invalid={!!errors.valor}
                  aria-describedby={errors.valor ? "receita-valor-error" : undefined}
                />
                {errors.valor && (
                  <p id="receita-valor-error" role="alert" className="text-xs text-red-500">{errors.valor.message}</p>
                )}
              </div>

              <div className={`space-y-1.5 ${watchTipo === 'recorrente' ? '' : 'sm:col-span-2'}`} data-tour="receita-form-data">
                <label htmlFor="receita-data-recebimento" className="text-sm font-medium text-foreground">
                  Data de Recebimento <span className="text-red-500">*</span>
                </label>
                <Input
                  id="receita-data-recebimento"
                  {...register('data_recebimento')}
                  type="date"
                  aria-invalid={!!errors.data_recebimento}
                  aria-describedby={errors.data_recebimento ? "receita-data-recebimento-error" : undefined}
                />
                {errors.data_recebimento && (
                  <p id="receita-data-recebimento-error" role="alert" className="text-xs text-red-500">{errors.data_recebimento.message}</p>
                )}
              </div>

              {watchTipo === 'recorrente' && (
                <div className="space-y-1.5" data-tour="receita-form-frequencia">
                  <label htmlFor="receita-frequencia" className="text-sm font-medium text-foreground">
                    Frequência
                  </label>
                  <Select id="receita-frequencia" {...register('recorrencia')}>
                    <option value="">Selecione...</option>
                    <option value="mensal">Mensal</option>
                    <option value="quinzenal">Quinzenal</option>
                    <option value="semanal">Semanal</option>
                    <option value="anual">Anual</option>
                  </Select>
                </div>
              )}

              {mostrarRecebida && (
                <div className="sm:col-span-2 rounded-lg border border-border/60 bg-muted/30 p-3.5">
                  <label htmlFor="receita-realizada" className="flex items-start gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      id="receita-realizada"
                      {...register('realizada')}
                      aria-describedby="receita-realizada-dica"
                      className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary focus:ring-offset-background"
                    />
                    <span className="space-y-1">
                      <span className="block text-sm font-medium text-foreground">Já recebida</span>
                      <span id="receita-realizada-dica" className="block text-xs text-muted-foreground">
                        Lança a receita como recebida na data acima, que não pode ser futura.
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {watchTipo === 'recorrente' && (
                <div className="space-y-1.5">
                  <label htmlFor="receita-data-fim" className="text-sm font-medium text-foreground">
                    Repetir Até (opcional)
                  </label>
                  <Input id="receita-data-fim" {...register('data_fim')} type="date" />
                  <p className="text-xs text-muted-foreground">Deixe em branco para recorrência indefinida.</p>
                </div>
              )}
            </div>

            {mensagemErroSalvar && (
              <p role="alert" className="text-sm text-red-500">{mensagemErroSalvar}</p>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-border/60">
              <Button
                variant="outline"
                type="button"
                onClick={() => navigate('/receitas')}
                disabled={isSubmitting}
                className="rounded-xl"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || createMutation.isPending || updateMutation.isPending}
                className="bg-primary hover:bg-primary/90 text-primary-foreground border-0 rounded-xl"
              >
                {(isSubmitting || createMutation.isPending || updateMutation.isPending) ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-4 w-4" />
                )}
                Salvar Receita
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

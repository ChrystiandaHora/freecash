/**
 * Seletor de período do painel: mês anterior, atual, próximo ou um mês escolhido.
 *
 * "Personalizado…" abre um diálogo com ano e mês. O ano e o mês em edição ficam aqui
 * dentro; só a confirmação sobe para a página, que é quem refaz a consulta.
 */
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { SegmentedControl } from '../ui/SegmentedControl';
import { NOMES_DOS_MESES } from '../../lib/datas';

const PERSONALIZADO = -1;

const abreviar = (mes) => {
  const nome = NOMES_DOS_MESES[mes - 1] ?? '';
  return nome.charAt(0).toUpperCase() + nome.slice(1, 3);
};

const mesDeHoje = () => {
  const hoje = new Date();
  return { mes: hoje.getMonth() + 1, ano: hoje.getFullYear() };
};

const botaoAno = 'grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring';

/**
 * @param {object} props
 * @param {number} props.periodo 0 atual, 1 anterior, 2 próximo, -1 personalizado.
 * @param {{mes: number, ano: number}} props.mesPersonalizado
 * @param {(periodo: number) => void} props.onPeriodo
 * @param {(data: {mes: number, ano: number}) => void} props.onMesPersonalizado
 * @returns {React.JSX.Element}
 */
export default function SeletorPeriodo({ periodo, mesPersonalizado, onPeriodo, onMesPersonalizado }) {
  const [aberto, setAberto] = useState(false);
  const [rascunho, setRascunho] = useState(mesPersonalizado);

  // Escape fecha o diálogo, equivalente ao clique fora (WCAG 2.1.1)
  useEffect(() => {
    if (!aberto) return undefined;
    const aoTeclar = (e) => e.key === 'Escape' && setAberto(false);
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [aberto]);

  const escolher = (valor) => {
    if (valor !== PERSONALIZADO) {
      setAberto(false);
      onPeriodo(valor);
      return;
    }
    setRascunho(periodo === PERSONALIZADO ? mesPersonalizado : mesDeHoje());
    setAberto((atual) => !atual);
  };

  const confirmar = () => {
    onMesPersonalizado(rascunho);
    onPeriodo(PERSONALIZADO);
    setAberto(false);
  };

  const rotuloPersonalizado = periodo === PERSONALIZADO
    ? `${abreviar(mesPersonalizado.mes)}/${mesPersonalizado.ano}`
    : 'Personalizado…';

  return (
    <div className="relative" data-tour="dashboard-periodo">
      <SegmentedControl
        rotulo="Período"
        valor={periodo}
        onChange={escolher}
        opcoes={[
          // Rótulos curtos: o mês por extenso já está acima da frase, e o grupo cabe numa linha
          { valor: 1, rotulo: 'Anterior', props: { 'aria-label': 'Mês anterior' } },
          { valor: 0, rotulo: 'Atual', props: { 'aria-label': 'Mês atual' } },
          { valor: 2, rotulo: 'Próximo', props: { 'aria-label': 'Próximo mês' } },
          { valor: PERSONALIZADO, rotulo: rotuloPersonalizado, props: { 'aria-haspopup': 'dialog', 'aria-expanded': aberto } },
        ]}
      />

      {aberto && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-10" onClick={() => setAberto(false)} />
          <div
            role="dialog"
            aria-label="Selecione o mês"
            className="absolute left-0 top-full z-20 mt-2 w-72 rounded-2xl border border-border bg-card p-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-xs font-semibold">Selecione o mês</span>
              <div className="flex items-center gap-1">
                <button type="button" className={botaoAno} aria-label="Ano anterior" onClick={() => setRascunho((r) => ({ ...r, ano: r.ano - 1 }))}>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="w-10 text-center text-xs font-semibold tabular-nums" aria-live="polite">{rascunho.ano}</span>
                <button type="button" className={botaoAno} aria-label="Próximo ano" onClick={() => setRascunho((r) => ({ ...r, ano: r.ano + 1 }))}>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {NOMES_DOS_MESES.map((nome, i) => {
                const mes = i + 1;
                const selecionado = rascunho.mes === mes;
                return (
                  <button
                    key={nome}
                    type="button"
                    aria-pressed={selecionado}
                    aria-label={nome}
                    onClick={() => setRascunho((r) => ({ ...r, mes }))}
                    className={`min-h-9 rounded-lg text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring ${
                      selecionado ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {abreviar(mes)}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex gap-2 border-t border-border pt-3">
              <button type="button" onClick={() => setAberto(false)} className="min-h-9 flex-1 rounded-lg border border-border text-xs font-semibold text-muted-foreground hover:bg-muted">
                Cancelar
              </button>
              <button type="button" onClick={confirmar} className="min-h-9 flex-1 rounded-lg bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90">
                Confirmar
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

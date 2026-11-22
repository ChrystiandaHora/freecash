/**
 * Grupo de botões de alternância em pílula — escolhe uma opção entre poucas.
 *
 * Botões com `aria-pressed`, e não `radiogroup`: uma opção pode abrir um diálogo (o
 * "Personalizado…" do período), o que não cabe na semântica de rádio. Cada botão
 * segue alcançável por Tab.
 *
 * @param {object} props
 * @param {string} props.rotulo Nome acessível do grupo.
 * @param {{valor: string|number, rotulo: string, props?: object}[]} props.opcoes
 *   `props` vai para o botão (ex.: `aria-haspopup`).
 * @param {string|number} props.valor Opção ativa.
 * @param {(valor: string|number) => void} props.onChange
 * @param {string} [props.className]
 * @returns {React.JSX.Element}
 */
export function SegmentedControl({ rotulo, opcoes, valor, onChange, className = '', ...resto }) {
  return (
    <div role="group" aria-label={rotulo} className={`inline-flex flex-wrap gap-1 rounded-full bg-muted p-1 ${className}`} {...resto}>
      {opcoes.map((opcao) => {
        const ativo = opcao.valor === valor;
        return (
          <button
            key={opcao.valor}
            type="button"
            aria-pressed={ativo}
            onClick={() => onChange(opcao.valor)}
            className={`min-h-9 rounded-full px-3 text-xs sm:px-4 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              ativo ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
            {...opcao.props}
          >
            {opcao.rotulo}
          </button>
        );
      })}
    </div>
  );
}

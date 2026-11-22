/**
 * Banner de mensagem contextual (erro, sucesso, aviso ou informação).
 *
 * Padroniza as caixas coloridas de todas as telas, reutilizando a paleta semântica do
 * componente Badge.
 *
 * @param {"error" | "success" | "warning" | "info"} [props.variant="info"] - Estilo da mensagem.
 * @param {React.ComponentType} [props.icon] - Ícone (lucide-react) exibido à esquerda.
 * @param {string} [props.title] - Título curto em destaque.
 * @param {React.ReactNode} props.children - Conteúdo da mensagem.
 *
 * Acessibilidade: erro, sucesso e aviso usam os tokens `negative`, `positive` e
 * `warning`, validados em >= 4.5:1 sobre o card nos dois temas (ver index.css), com o
 * fundo tingido a 5% para não derrubar o contraste. O `role` deriva da variante (WCAG 4.1.3): `alert` para erro e aviso,
 * `status` para sucesso e informação — sem `aria-live` explícito, já implícito no role.
 */
import { cn } from "../../lib/utils"

const roleByVariant = {
  error: "alert",
  warning: "alert",
  success: "status",
  info: "status",
}

// Erro, sucesso e aviso seguem os tokens semânticos de index.css (contraste AA nos dois temas)
const variantStyles = {
  error: "border-negative/25 bg-negative/5 text-negative",
  success: "border-positive/25 bg-positive/5 text-positive",
  warning: "border-warning/25 bg-warning/5 text-warning",
  info: "border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400",
}

const titleStyles = {
  error: "text-negative",
  success: "text-positive",
  warning: "text-warning",
  info: "text-blue-800 dark:text-blue-300",
}

export function Alert({ variant = "info", icon: Icon, title, className, children, ...props }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl border p-4 text-sm",
        variantStyles[variant],
        className
      )}
      {...props}
      role={roleByVariant[variant]}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />}
      <div className="flex-1 min-w-0 space-y-1">
        {title && <h4 className={cn("text-xs font-bold", titleStyles[variant])}>{title}</h4>}
        <div className={title ? "text-xs opacity-80" : undefined}>{children}</div>
      </div>
    </div>
  )
}

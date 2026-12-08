import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'

export { default as Badge } from './Badge.vue'

export const badgeVariants = cva(
  'inline-flex h-[18px] w-fit min-w-[18px] shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border px-1.5 text-2xs font-medium tabular-nums whitespace-nowrap select-none [&>svg]:size-3 [&>svg]:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] aria-invalid:border-[var(--danger)] transition-colors',
  {
    variants: {
      variant: {
        // 状态语义：前景色 + 同色 soft 底成对使用（4.3），不用状态色做纯描边
        default: 'border-transparent bg-[var(--accent-soft)] text-[var(--accent-ink)]',
        secondary: 'border-transparent bg-[var(--surface-3)] text-[var(--text-2)]',
        destructive: 'border-transparent bg-[var(--danger-soft)] text-[var(--danger)]',
        outline: 'border-[var(--line)] bg-transparent text-[var(--text-2)] [a&]:hover:bg-[var(--hover)] [a&]:hover:text-[var(--text-1)]'
      }
    },
    defaultVariants: {
      variant: 'default'
    }
  }
)
export type BadgeVariants = VariantProps<typeof badgeVariants>

import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'

export { default as Button } from './Button.vue'

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--r-ctl)] text-xs font-medium outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:pointer-events-none disabled:border-transparent disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-ink)] disabled:opacity-100 aria-invalid:border-[var(--danger)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]',
        destructive: 'bg-[var(--danger)] text-[var(--on-danger)] hover:bg-[color-mix(in_srgb,var(--danger)_88%,black)]',
        outline:
          'border border-[var(--line)] bg-[var(--surface-solid)] text-[var(--text-1)] hover:border-[var(--line-strong)] hover:bg-[var(--hover)]',
        secondary: 'bg-[var(--surface-3)] text-[var(--text-1)] hover:bg-[var(--active)]',
        ghost: 'text-[var(--text-2)] hover:bg-[var(--hover)] hover:text-[var(--text-1)]',
        link: 'text-primary underline-offset-4 hover:underline'
      },
      size: {
        // 内容区三档：行内 24 / 紧凑 28 / 默认 32；lg 仅登录页等展示级场景使用。
        default: 'h-8 px-3 py-1.5 has-[>svg]:px-2.5',
        sm: 'h-7 rounded-md gap-1.5 px-2.5 has-[>svg]:px-2',
        lg: 'h-9 rounded-md px-5 has-[>svg]:px-3.5',
        icon: 'size-8',
        'icon-sm': 'size-7',
        'icon-lg': 'size-9'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)
export type ButtonVariants = VariantProps<typeof buttonVariants>

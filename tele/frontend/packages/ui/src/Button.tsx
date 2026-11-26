import * as React from 'react';
import { Button as PrimeButton } from 'primereact/button';
import { Ripple } from 'primereact/ripple';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from './DentAiIcons';
import { cn } from './utils';

const buttonVariants = cva('tele-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius)] text-sm font-medium disabled:opacity-50', {
  variants: {
    variant: {
      primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
      outline: 'border border-border bg-card text-foreground hover:bg-muted',
      ghost: 'border-transparent bg-transparent text-foreground hover:bg-muted',
      danger: 'tele-button-danger border-danger/25 bg-danger/10 hover:bg-danger/15',
      link: 'border-transparent bg-transparent p-0 text-primary underline-offset-4 hover:underline',
      soft: 'border-transparent bg-primary-soft text-primary hover:bg-primary-soft/80',
    },
    size: { sm: 'h-8 px-3 text-xs', default: 'h-9 px-4 py-2', lg: 'h-10 px-6', icon: 'h-9 w-9 p-0', 'icon-sm': 'h-8 w-8 p-0' },
  },
  defaultVariants: { variant: 'primary', size: 'default' },
});
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean; loading?: boolean;
}
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant, size, asChild, loading, children, disabled, type, ...props }, ref) {
  const blocked = Boolean(disabled || loading);
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    // Link giữ ngữ nghĩa điều hướng (D4), có Ripple; không lồng button vào thẻ a.
    const child = React.Children.only(children) as React.ReactElement<{ children?: React.ReactNode }>;
    return <Slot {...props} ref={ref} className={cn('p-button p-component relative overflow-hidden', classes)}
      aria-disabled={blocked || undefined} aria-busy={loading || undefined} tabIndex={blocked ? -1 : props.tabIndex}
      onClick={event => { if (blocked) { event.preventDefault(); event.stopPropagation(); } else props.onClick?.(event as React.MouseEvent<HTMLButtonElement>); }}>
      {React.cloneElement(child, undefined, loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />, child.props.children, <Ripple />)}
    </Slot>;
  }
  // PrimeReact 10 khai báo class ref, nhưng runtime Button forward DOM ref.
  return <PrimeButton {...props} ref={ref as unknown as React.Ref<PrimeButton>} type={type ?? 'submit'} className={classes} disabled={blocked} loading={loading}
    loadingIcon={<Loader2 className="size-4 animate-spin" aria-hidden="true" />} aria-busy={loading || undefined}>{children}</PrimeButton>;
});
export { Button, buttonVariants };

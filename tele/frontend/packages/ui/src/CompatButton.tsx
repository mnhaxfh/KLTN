import * as React from 'react';
import { Button, buttonVariants, type ButtonProps } from './Button';

type Variant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
const variants = { default: 'primary', destructive: 'danger', outline: 'outline', secondary: 'soft', ghost: 'ghost', link: 'link' } as const;
export interface CompatButtonProps extends Omit<ButtonProps, 'variant'> { variant?: Variant | null }
export const CompatButton = React.forwardRef<HTMLButtonElement, CompatButtonProps>(function CompatButton({ variant, ...props }, ref) {
  return <Button {...props} ref={ref} variant={variants[variant ?? 'default']} />;
});
export const compatButtonVariants = ({ variant, size, className }: { variant?: Variant | null; size?: ButtonProps['size']; className?: string } = {}) => buttonVariants({ size, className: className ?? '', variant: variants[variant ?? 'default'] });

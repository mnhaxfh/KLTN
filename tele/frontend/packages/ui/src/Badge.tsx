import * as React from 'react';
import { Tag } from 'primereact/tag';
import { cn } from './utils';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'primary' | 'muted' | 'outline';
const variants: Record<BadgeVariant, string> = {
  success: 'tele-tag-success', warning: 'tele-tag-warning', danger: 'tele-tag-danger',
  info: 'tele-tag-info', primary: 'bg-primary-soft text-primary', muted: 'bg-muted text-muted-foreground', outline: 'border border-border bg-transparent text-foreground',
};
export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> { variant?: BadgeVariant; dot?: boolean }
const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(function Badge({ className, variant = 'muted', dot, children, ...props }, ref) {
  const prime = React.useRef<Tag>(null);
  React.useImperativeHandle(ref, () => prime.current!.getElement()!, []);
  return <Tag {...props} ref={prime} rounded className={cn('tele-badge inline-flex whitespace-nowrap', variants[variant], className)}
    value={<span className="inline-flex items-center gap-1">{dot && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />}{children}</span>} />;
});
export const badgeVariants = () => '';
export { Badge };

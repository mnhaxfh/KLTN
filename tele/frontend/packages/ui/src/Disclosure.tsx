import { useId, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { ChevronDown, ChevronUp } from './DentAiIcons';
import { cn } from './utils';

export interface DisclosureProps {
  label: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Presentation-only disclosure. Hidden fields stay mounted and keep their values. */
export function Disclosure({ label, children, defaultOpen = false, disabled, className }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const Icon = open ? ChevronUp : ChevronDown;
  return <div className={cn('min-w-0', className)}>
    <Button type="button" variant="ghost" disabled={disabled}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}
      className="h-auto min-h-11 max-w-full justify-start whitespace-normal px-0 py-2 text-left text-sm text-[var(--text-color-secondary)] focus-visible:shadow-[var(--focus-ring)]">
      <Icon size={16} className="shrink-0" aria-hidden />{label}
    </Button>
    <div id={id} hidden={!open}>{children}</div>
  </div>;
}

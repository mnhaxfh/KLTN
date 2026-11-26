import * as React from 'react';
import { InputText } from 'primereact/inputtext';
import { InputTextarea } from 'primereact/inputtextarea';
import { cn } from './utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string; error?: string; leftIcon?: React.ReactNode; rightIcon?: React.ReactNode;
}
const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ className, label, error, leftIcon, rightIcon, id, style, 'aria-describedby': describedBy, ...props }, ref) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  return <div className="flex flex-col gap-1.5">
    {label && <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">{label}</label>}
    <div className="relative flex items-center">
      {leftIcon && <span className="pointer-events-none absolute left-3 z-10 flex size-5 items-center justify-center text-muted-foreground">{leftIcon}</span>}
      <InputText {...props} value={props.value === undefined ? undefined : String(props.value)} ref={ref} id={inputId} invalid={Boolean(error)} className={cn('h-10 w-full', className)}
        style={{ paddingLeft: leftIcon ? '2.5rem' : undefined, paddingRight: rightIcon ? '2.5rem' : undefined, ...style }}
        aria-invalid={Boolean(error) || props['aria-invalid']} aria-describedby={[describedBy, error && `${inputId}-error`].filter(Boolean).join(' ') || undefined} />
      {rightIcon && <span className="absolute right-3 flex size-5 items-center justify-center text-muted-foreground">{rightIcon}</span>}
    </div>
    {error && <p id={`${inputId}-error`} role="alert" className="text-xs text-danger">{error}</p>}
  </div>;
});
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> { label?: string; error?: string }
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ className, label, error, id, 'aria-describedby': describedBy, ...props }, ref) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  return <div className="flex flex-col gap-1.5">
    {label && <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">{label}</label>}
    <InputTextarea {...props} value={props.value === undefined ? undefined : String(props.value)} ref={ref} id={inputId} invalid={Boolean(error)} className={cn('min-h-20 w-full resize-y', className)}
      aria-invalid={Boolean(error) || props['aria-invalid']} aria-describedby={[describedBy, error && `${inputId}-error`].filter(Boolean).join(' ') || undefined} />
    {error && <p id={`${inputId}-error`} role="alert" className="text-xs text-danger">{error}</p>}
  </div>;
});
export { Input, Textarea };

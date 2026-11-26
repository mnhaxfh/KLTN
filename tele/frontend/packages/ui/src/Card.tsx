// packages/ui/src/Card.tsx
// DESIGN.md §5 — nền trắng, viền 1px --border, bo --radius, padding 16–20px,
//                shadow gần như không có.
import * as React from "react";
import { Card as PrimeCard } from "primereact/card";
import { cn } from "./utils";

// ── Card root ──────────────────────────────────────────────────────────────
const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <PrimeCard
    ref={ref as unknown as React.Ref<PrimeCard>}
    className={cn(
      "tele-card rounded-[var(--radius)] border border-border bg-card text-card-foreground",
      "shadow-[0_1px_3px_0_rgb(0_0_0/0.06)]",
      className
    )}
    {...props}
  />
));
Card.displayName = "Card";

// ── Card Header — padding 16–20px, title 16px semibold ────────────────────
const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col gap-1 p-4 pb-0 md:p-5 md:pb-0", className)}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

// ── Card Title — 16px semibold ─────────────────────────────────────────────
const CardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, children, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn("text-base font-semibold leading-tight text-foreground", className)}
    {...props}
  >
    {children}
  </h3>
));
CardTitle.displayName = "CardTitle";

// ── Card Description — 12px muted ─────────────────────────────────────────
const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-xs text-muted-foreground", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

// ── Card Content — padding 16–20px ────────────────────────────────────────
const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("p-4 pt-3 md:p-5 md:pt-3", className)}
    {...props}
  />
));
CardContent.displayName = "CardContent";

// ── Card Footer — border-top, padding ─────────────────────────────────────
const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex items-center gap-2 border-t border-border p-4 pt-3 md:p-5 md:pt-3",
      className
    )}
    {...props}
  />
));
CardFooter.displayName = "CardFooter";

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter };

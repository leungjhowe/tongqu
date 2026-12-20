import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/utils';

const nodeCardVariants = cva(
  'relative flex flex-col gap-2 rounded-xl border bg-card text-card-foreground transition-colors duration-base min-w-[140px]',
  {
    variants: {
      type: {
        data: 'border-primary/40',
        transform: 'border-border',
        output: 'border-border-strong',
      },
      selected: {
        true: 'border-primary ring-1 ring-primary/30',
        false: '',
      },
    },
    defaultVariants: {
      type: 'transform',
      selected: false,
    },
  }
);

export interface NodeCardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof nodeCardVariants> {
  title: string;
  inputs?: number;
  outputs?: number;
  subtitle?: string;
}

const Port = ({ side }: { side: 'left' | 'right' }) => (
  <span
    className={cn(
      'absolute top-2 h-2 w-2 rounded-full bg-muted-foreground',
      side === 'left' ? '-left-1' : '-right-1'
    )}
  />
);

export const NodeCard = React.forwardRef<HTMLDivElement, NodeCardProps>(
  ({ className, title, type, selected, inputs = 0, outputs = 0, subtitle, ...props }, ref) => {
    const inputPorts = Array.from({ length: inputs }, (_, i) => <Port key={`i${i}`} side="left" />);
    const outputPorts = Array.from({ length: outputs }, (_, i) => <Port key={`o${i}`} side="right" />);

    return (
      <div
        ref={ref}
        className={cn(nodeCardVariants({ type, selected, className }), 'p-3')}
        {...props}
      >
        {inputPorts}
        {outputPorts}
        <div className="text-caption font-medium text-muted-foreground">
          {type}
        </div>
        <div className="text-h3 text-foreground">{title}</div>
        {subtitle && <div className="text-caption text-muted-foreground">{subtitle}</div>}
      </div>
    );
  }
);
NodeCard.displayName = 'NodeCard';
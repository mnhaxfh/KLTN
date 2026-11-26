import * as React from 'react';
import { TabPanel, TabView } from 'primereact/tabview';
import { cn } from './utils';

interface TriggerProps extends React.HTMLAttributes<HTMLDivElement> { value: string; disabled?: boolean }
interface ContentProps extends React.HTMLAttributes<HTMLDivElement> { value: string; forceMount?: boolean }
export interface TabsProps extends React.HTMLAttributes<HTMLDivElement> { value?: string; defaultValue?: string; onValueChange?: (value: string) => void }
const TabsList = ({ children }: React.HTMLAttributes<HTMLDivElement>) => <>{children}</>;
const TabsTrigger = (_props: TriggerProps) => null;
const TabsContent = ({ children }: ContentProps) => <>{children}</>;
function descendants(children: React.ReactNode): React.ReactElement[] {
  return React.Children.toArray(children).flatMap(child => React.isValidElement<{ children?: React.ReactNode }>(child)
    ? child.type === React.Fragment ? descendants(child.props.children) : [child] : []);
}
const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(function Tabs({ value, defaultValue, onValueChange, children, className, ...props }, ref) {
  const nodes = descendants(children);
  const list = nodes.find(node => node.type === TabsList) as React.ReactElement<React.HTMLAttributes<HTMLDivElement>> | undefined;
  const triggers = descendants(list?.props.children).filter(node => node.type === TabsTrigger) as React.ReactElement<TriggerProps>[];
  const panels = nodes.filter(node => node.type === TabsContent) as React.ReactElement<ContentProps>[];
  const [internal, setInternal] = React.useState(defaultValue ?? triggers[0]?.props.value);
  const prime = React.useRef<TabView>(null);
  React.useImperativeHandle(ref, () => prime.current!.getElement()!, []);
  // TabView không có navClassName; giữ API TabsList qua DOM ref chuẩn.
  React.useLayoutEffect(() => {
    const nav = prime.current?.getElement()?.querySelector('.p-tabview-nav');
    const classes = (list?.props.className ?? '').split(/\s+/).filter(name => name && !nav?.classList.contains(name));
    if (!nav || !classes.length) return;
    nav.classList.add(...classes);
    return () => nav.classList.remove(...classes);
  }, [list?.props.className]);
  const selected = value ?? internal;
  const index = triggers.findIndex(trigger => trigger.props.value === selected);
  return <TabView {...props} ref={prime} activeIndex={index < 0 ? 0 : index}
    onTabChange={event => { const next = triggers[event.index]?.props.value; if (next !== undefined) { if (value === undefined) setInternal(next); onValueChange?.(next); } }}
    renderActiveOnly={!panels.some(panel => panel.props.forceMount)} className={cn('tele-tabs', className)}>
    {triggers.map(trigger => {
      const panel = panels.find(item => item.props.value === trigger.props.value);
      return <TabPanel key={trigger.props.value} header={trigger.props.children} disabled={trigger.props.disabled}
        headerClassName={trigger.props.className} contentClassName={panel?.props.className}>{panel?.props.children}</TabPanel>;
    })}
  </TabView>;
});
export { Tabs, TabsList, TabsTrigger, TabsContent };

import * as React from "react";
import { cn } from "@/lib/utils";

interface TabsContextValue {
  value: string;
  onValueChange: (value: string) => void;
  /** Which way the last change went along the row of tabs: 1 right, -1 left, 0 not yet. */
  dir: number;
  setDir: (d: number) => void;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

function useTabsContext() {
  const context = React.useContext(TabsContext);
  if (!context) {
    throw new Error("Tabs compound components must be rendered within a <Tabs> parent");
  }
  return context;
}

export interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
}

const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(
  (
    { defaultValue = "", value: controlledValue, onValueChange, className, children, ...props },
    ref,
  ) => {
    const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
    const [dir, setDir] = React.useState(0);
    const isControlled = controlledValue !== undefined;
    const activeValue = isControlled ? controlledValue : uncontrolledValue;

    const handleValueChange = React.useCallback(
      (val: string) => {
        if (!isControlled) {
          setUncontrolledValue(val);
        }
        onValueChange?.(val);
      },
      [isControlled, onValueChange],
    );

    return (
      <TabsContext.Provider
        value={{ value: activeValue, onValueChange: handleValueChange, dir, setDir }}
      >
        <div ref={ref} className={cn("w-full", className)} {...props}>
          {children}
        </div>
      </TabsContext.Provider>
    );
  },
);
Tabs.displayName = "Tabs";

export type TabsListProps = React.HTMLAttributes<HTMLDivElement>;

/** The chosen tab's highlight is one piece that slides, position and width together, to the tab picked. */
const TabsList = React.forwardRef<HTMLDivElement, TabsListProps>(
  ({ className, children, ...props }, ref) => {
    const { value } = useTabsContext();
    const own = React.useRef<HTMLDivElement>(null);
    React.useImperativeHandle(ref, () => own.current!);
    const [pill, setPill] = React.useState<React.CSSProperties | null>(null);
    React.useLayoutEffect(() => {
      const measure = () => {
        const b = own.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
        setPill(
          b
            ? { left: b.offsetLeft, top: b.offsetTop, width: b.offsetWidth, height: b.offsetHeight }
            : null,
        );
      };
      measure();
      const ro = new ResizeObserver(measure);
      if (own.current) ro.observe(own.current);
      return () => ro.disconnect();
    }, [value]);
    return (
      <div
        ref={own}
        role="tablist"
        className={cn(
          "relative inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground",
          className,
        )}
        {...props}
      >
        {pill && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-md bg-background shadow transition-[left,top,width,height] duration-[450ms] ease-[var(--ease-spring)]"
            style={pill}
          />
        )}
        {children}
      </div>
    );
  },
);
TabsList.displayName = "TabsList";

export interface TabsTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
}

const TabsTrigger = React.forwardRef<HTMLButtonElement, TabsTriggerProps>(
  ({ className, value, onClick, type = "button", ...props }, ref) => {
    const { value: activeValue, onValueChange, setDir } = useTabsContext();
    const isActive = activeValue === value;

    return (
      <button
        ref={ref}
        type={type}
        role="tab"
        aria-selected={isActive}
        data-state={isActive ? "active" : "inactive"}
        onClick={(e) => {
          onClick?.(e);
          if (!e.defaultPrevented) {
            const tabs = Array.from(
              e.currentTarget.parentElement?.querySelectorAll('[role="tab"]') ?? [],
            );
            const from = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
            const to = tabs.indexOf(e.currentTarget);
            if (from !== to) setDir(to > from ? 1 : -1);
            onValueChange(value);
          }
        }}
        className={cn(
          "relative inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed data-[state=active]:text-foreground",
          className,
        )}
        {...props}
      />
    );
  },
);
TabsTrigger.displayName = "TabsTrigger";

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
}

const TabsContent = React.forwardRef<HTMLDivElement, TabsContentProps>(
  ({ className, value, children, ...props }, ref) => {
    const { value: activeValue, dir } = useTabsContext();
    const isActive = activeValue === value;

    if (!isActive) return null;

    return (
      <div
        ref={ref}
        role="tabpanel"
        data-state={isActive ? "active" : "inactive"}
        // Comes in from the side of the tab it is: the one to the right from the right.
        data-slide={dir || undefined}
        tabIndex={0}
        className={cn(
          "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    );
  },
);
TabsContent.displayName = "TabsContent";

export { Tabs, TabsList, TabsTrigger, TabsContent };

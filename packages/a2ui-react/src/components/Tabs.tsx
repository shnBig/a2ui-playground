import { Children, useState, type ReactNode } from 'react';

export type TabsTitleValue = {
  literalString?: string;
  path?: string;
};

export type TabsItem = {
  title?: TabsTitleValue;
  child?: string;
};

export interface TabsProps {
  /** 与 children 顺序一一对应；title 经 core resolve 后可读 literalString */
  tabItems?: TabsItem[];
  children?: ReactNode;
  componentId?: string;
}

/**
 * A2UI Tabs：tabItems 定义标题与面板 child；子 vnode 按 getChildIds 顺序注入。
 */
export function Tabs({ tabItems = [], children, componentId }: TabsProps) {
  const panels = Children.toArray(children);
  const count = Math.max(tabItems.length, panels.length);
  const [active, setActive] = useState(0);
  const safeActive = count === 0 ? 0 : Math.min(active, count - 1);

  return (
    <div id={componentId} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        role="tablist"
        style={{
          display: 'flex',
          gap: 4,
          borderBottom: '1px solid #e5e7eb',
          flexWrap: 'wrap',
        }}
      >
        {Array.from({ length: count }, (_, index) => {
          const title =
            tabItems[index]?.title?.literalString?.trim() || `Tab ${index + 1}`;
          const selected = index === safeActive;
          return (
            <button
              key={`tab-${index}`}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActive(index)}
              style={{
                border: 'none',
                background: 'transparent',
                padding: '8px 12px',
                marginBottom: -1,
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: selected ? 650 : 500,
                color: selected ? '#111827' : '#6b7280',
                borderBottom: selected ? '2px solid #111827' : '2px solid transparent',
              }}
            >
              {title}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" style={{ minHeight: 24 }}>
        {panels[safeActive] ?? null}
      </div>
    </div>
  );
}

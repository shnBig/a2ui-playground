import { Children, useEffect, useState, type ReactNode } from 'react';

export interface ModalProps {
  /** 协议字段，便于调试；实际子节点顺序为 [entryPoint, content] */
  entryPointChild?: string;
  contentChild?: string;
  children?: ReactNode;
  componentId?: string;
}

/**
 * A2UI Modal：点击入口子节点打开遮罩，展示 contentChild 对应内容。
 */
export function Modal({ children, componentId }: ModalProps) {
  const [open, setOpen] = useState(false);
  const kids = Children.toArray(children);
  const entry = kids[0] ?? null;
  const content = kids[1] ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div id={componentId} style={{ display: 'inline-block' }}>
      <div
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        role="button"
        tabIndex={0}
        style={{ display: 'inline-block', cursor: 'pointer' }}
      >
        {entry}
      </div>

      {open ? (
        <div
          role="presentation"
          onClick={() => setOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            padding: 16,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
            style={{
              position: 'relative',
              width: 'min(480px, 100%)',
              maxHeight: '80vh',
              overflow: 'auto',
              background: '#fff',
              borderRadius: 12,
              padding: 20,
              boxShadow: '0 16px 40px rgba(0,0,0,0.18)',
            }}
          >
            <button
              type="button"
              aria-label="关闭"
              onClick={() => setOpen(false)}
              style={{
                position: 'absolute',
                top: 10,
                right: 10,
                border: 'none',
                background: 'transparent',
                fontSize: 20,
                lineHeight: 1,
                cursor: 'pointer',
                color: '#6b7280',
              }}
            >
              ×
            </button>
            {content}
          </div>
        </div>
      ) : null}
    </div>
  );
}

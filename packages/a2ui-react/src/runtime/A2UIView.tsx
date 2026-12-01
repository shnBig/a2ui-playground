import type { CSSProperties, ReactNode, Ref } from 'react';
import type { SurfaceTree } from '@a2ui/core';
import { ensureA2uiInit } from './ensureInit.js';
import '../a2ui.css';

export interface A2UIViewProps {
  trees: SurfaceTree[];
  className?: string;
  style?: CSSProperties;
  /** 便于读取预览文案或做 DOM 测量 */
  containerRef?: Ref<HTMLDivElement>;
}

/**
 * 把 treeBuild 结果渲染进当前 React 树。
 * 无需再手动 createRoot / attachChildren。
 */
export function A2UIView({ trees, className, style, containerRef }: A2UIViewProps) {
  ensureA2uiInit();
  return (
    <div ref={containerRef} className={className} style={style}>
      {trees.map((tree) =>
        tree.rootVnode ? (
          <div key={tree.surfaceId} id={`surface-${tree.surfaceId}`} className="a2ui-surface">
            {tree.rootVnode as ReactNode}
          </div>
        ) : null,
      )}
    </div>
  );
}

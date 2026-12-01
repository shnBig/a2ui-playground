import type { CSSProperties, ReactNode } from 'react';

export interface RowProps {
  /** start / center / end / spaceAround / spaceBetween / spaceEvenly */
  distribution?: string;
  /** start / center / end / stretch */
  alignment?: string;
  children?: ReactNode;
  componentId?: string;
}

const JUSTIFY_BY_DISTRIBUTION: Record<string, CSSProperties['justifyContent']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  spaceBetween: 'space-between',
  spaceAround: 'space-around',
  spaceEvenly: 'space-evenly',
};

const ALIGN_BY_ALIGNMENT: Record<string, CSSProperties['alignItems']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
};

/**
 * A2UI Row：横向排列子组件（与 Column 对称）。
 */
export function Row({ distribution, alignment, children, componentId }: RowProps) {
  return (
    <div
      id={componentId}
      className="a2ui-row"
      style={{
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        justifyContent: distribution ? JUSTIFY_BY_DISTRIBUTION[distribution] : undefined,
        alignItems: alignment ? ALIGN_BY_ALIGNMENT[alignment] : 'center',
      }}
    >
      {children}
    </div>
  );
}

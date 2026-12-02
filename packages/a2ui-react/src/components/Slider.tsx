import type { A2uiNumberValue, A2uiStringValue } from './types.js';

export interface SliderProps {
  label?: A2uiStringValue;
  value?: A2uiNumberValue;
  minValue?: number;
  maxValue?: number;
  /** 组件在协议中的 id，渲染到根元素上便于定位 */
  componentId?: string;
}

/** A2UI Slider 组件 */
export function Slider({
  label,
  value,
  minValue = 0,
  maxValue = 100,
  componentId,
}: SliderProps) {
  return (
    <label
      id={componentId}
      style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 320 }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, color: '#555' }}>
        <span>{label?.literalString ?? ''}</span>
        {value?.literalNumber !== undefined ? <span>当前 {value.literalNumber}</span> : null}
      </span>
      <input
        key={value?.literalNumber ?? 'empty'}
        type="range"
        min={minValue}
        max={maxValue}
        defaultValue={value?.literalNumber ?? minValue}
      />
      <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#888' }}>
        <span>{minValue}</span>
        <span>{maxValue}</span>
      </span>
    </label>
  );
}

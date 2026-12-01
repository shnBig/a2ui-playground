import { getStore } from '@a2ui/core';
import type { A2uiStringValue } from './types.js';

export interface TextFieldProps {
  label?: A2uiStringValue;
  text?: A2uiStringValue;
  /** date / longText / number / shortText / obscured */
  textFieldType?: string;
  validationRegexp?: string;
  /** 组件在协议中的 id，渲染到根元素上便于定位 */
  componentId?: string;
  surfaceId?: string;
}

const INPUT_TYPE_BY_FIELD: Record<string, string> = {
  date: 'date',
  number: 'number',
  obscured: 'password',
  shortText: 'text',
};

/** A2UI TextField：绑定了 path 时，输入写回数据模型 */
export function TextField({
  label,
  text,
  textFieldType,
  validationRegexp,
  componentId,
  surfaceId,
}: TextFieldProps) {
  const labelText = label?.literalString ?? '';
  const value = text?.literalString ?? '';
  const boundPath = text?.path;

  const onChange = (next: string) => {
    if (!surfaceId || !boundPath) return;
    getStore().getState().setDataValue(surfaceId, boundPath, next);
  };

  const controlStyle = {
    boxSizing: 'border-box' as const,
    width: '100%',
    minHeight: 36,
    padding: '6px 10px',
    border: '1px solid #d9d9d9',
    borderRadius: 8,
    font: 'inherit',
  };

  return (
    <label
      id={componentId}
      className="a2ui-field"
      style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}
    >
      {labelText ? <span style={{ fontSize: 13, color: '#555', lineHeight: '18px' }}>{labelText}</span> : null}
      {textFieldType === 'longText' ? (
        <textarea
          rows={3}
          value={boundPath ? value : undefined}
          defaultValue={boundPath ? undefined : value}
          onChange={boundPath ? (event) => onChange(event.target.value) : undefined}
          style={controlStyle}
        />
      ) : (
        <input
          type={INPUT_TYPE_BY_FIELD[textFieldType ?? 'shortText'] ?? 'text'}
          value={boundPath ? value : undefined}
          defaultValue={boundPath ? undefined : value}
          onChange={boundPath ? (event) => onChange(event.target.value) : undefined}
          pattern={validationRegexp}
          style={controlStyle}
        />
      )}
    </label>
  );
}

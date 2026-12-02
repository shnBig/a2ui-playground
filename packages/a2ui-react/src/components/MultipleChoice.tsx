import type { A2uiArrayValue, A2uiStringValue } from './types.js';

export interface MultipleChoiceOption {
  label?: A2uiStringValue;
  value: string;
}

export interface MultipleChoiceProps {
  /** 协议里是数组；模型有时把单选绑成一个字符串 */
  selections?: A2uiArrayValue & { literalString?: string };
  options?: MultipleChoiceOption[];
  maxAllowedSelections?: number;
  /** checkbox | chips | mutuallyExclusive */
  variant?: string;
  filterable?: boolean;
  /** 组件在协议中的 id，渲染到根元素上便于定位 */
  componentId?: string;
}

/** A2UI MultipleChoice 组件：checkbox / chips 两种展示形态 */
export function MultipleChoice({
  selections,
  options = [],
  maxAllowedSelections,
  variant = 'checkbox',
  componentId,
}: MultipleChoiceProps) {
  const selected = selections?.literalArray
    ?? (selections?.literalString ? [selections.literalString] : []);
  const checkedCount = options.filter((option) => selected.includes(option.value)).length;
  const single = maxAllowedSelections === 1 || variant === 'mutuallyExclusive';

  return (
    <div id={componentId} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {maxAllowedSelections !== undefined ? (
        <span style={{ fontSize: 12, color: '#888' }}>最多选 {maxAllowedSelections} 项</span>
      ) : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {options.map((option) => {
        const isChecked = selected.includes(option.value);
        // 已达上限时禁止继续勾选未选中的项
        const disabled = !isChecked && maxAllowedSelections !== undefined && checkedCount >= maxAllowedSelections;

        if (single && variant !== 'chips') {
          return (
            <label
              key={option.value}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
            >
              <input
                key={`${option.value}-${isChecked}`}
                type="radio"
                name={componentId ?? 'a2ui-choice'}
                defaultChecked={isChecked}
              />
              <span>{option.label?.literalString ?? option.value}</span>
            </label>
          );
        }

        if (variant === 'chips') {
          return (
            <label
              key={option.value}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '2px 10px',
                borderRadius: 12,
                border: `1px solid ${isChecked ? '#1677ff' : '#d9d9d9'}`,
                color: isChecked ? '#1677ff' : undefined,
                background: isChecked ? '#e6f4ff' : undefined,
                cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.5 : 1,
              }}
            >
              <input type="checkbox" defaultChecked={isChecked} disabled={disabled} hidden />
              {option.label?.literalString ?? option.value}
            </label>
          );
        }

        return (
          <label
            key={option.value}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.5 : 1,
            }}
          >
            <input type="checkbox" defaultChecked={isChecked} disabled={disabled} />
            <span>{option.label?.literalString ?? option.value}</span>
          </label>
        );
      })}
      </div>
    </div>
  );
}

import type { IconType } from 'react-icons';
import * as MdIcons from 'react-icons/md';
import type { A2uiStringValue } from './types.js';

export interface IconProps {
  /** 协议对象 { literalString }，或模型常写出的裸字符串 */
  name?: A2uiStringValue | string;
  /** 组件在协议中的 id，渲染到根元素上便于定位 */
  componentId?: string;
}

const MATERIAL_ICONS = MdIcons as Record<string, IconType | undefined>;

/** 目录里的名字和 Material 常用别名，收成 react-icons/md 的导出名 */
const ALIASES: Record<string, string> = {
  starOff: 'MdStarBorder',
  star_off: 'MdStarBorder',
  star_border: 'MdStarBorder',
  star_outline: 'MdStarOutline',
  favoriteOff: 'MdFavoriteBorder',
  favorite_border: 'MdFavoriteBorder',
  notificationsOff: 'MdNotificationsOff',
  accountCircle: 'MdAccountCircle',
  arrowBack: 'MdArrowBack',
  arrowForward: 'MdArrowForward',
  attachFile: 'MdAttachFile',
  calendarToday: 'MdCalendarToday',
  locationOn: 'MdLocationOn',
  lockOpen: 'MdLockOpen',
  moreVert: 'MdMoreVert',
  moreHoriz: 'MdMoreHoriz',
  shoppingCart: 'MdShoppingCart',
  visibilityOff: 'MdVisibilityOff',
};

function iconLiteral(name: IconProps['name']): string | undefined {
  if (typeof name === 'string') return name.trim();
  if (typeof name?.literalString === 'string') return name.literalString.trim();
  return undefined;
}

function materialExportName(raw: string): string {
  const alias = ALIASES[raw];
  if (alias) return alias;
  const camel = raw.replace(/[_-]([a-zA-Z])/g, (_, char: string) => char.toUpperCase());
  const pascal = camel.charAt(0).toUpperCase() + camel.slice(1);
  return `Md${pascal}`;
}

function iconColor(raw: string): string {
  const key = raw.toLowerCase().replace(/[_-]/g, '');
  if (key.startsWith('star') || key.startsWith('favorite')) {
    if (key.includes('off') || key.includes('border') || key.includes('outline')) return '#d1d5db';
    return '#f5a623';
  }
  return '#374151';
}

/** A2UI Icon：Material 图标。驼峰、下划线、连字符都能查到；未知名字不占位。 */
export function Icon({ name, componentId }: IconProps) {
  const literal = iconLiteral(name);
  if (!literal) return null;
  const Glyph = MATERIAL_ICONS[materialExportName(literal)];
  if (!Glyph) return null;

  return (
    <span
      id={componentId}
      role="img"
      aria-label={literal}
      title={literal}
      style={{ display: 'inline-flex', lineHeight: 0, color: iconColor(literal) }}
    >
      <Glyph size={20} />
    </span>
  );
}

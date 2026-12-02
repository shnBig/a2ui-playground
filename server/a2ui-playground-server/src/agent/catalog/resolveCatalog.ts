import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const REACT_CATALOG_ID =
  'https://a2ui.org/specification/v0_8/catalogs/react/react_catalog.json';

/** monorepo: src/agent/catalog → packages/a2ui-core/.../react_catalog.json */
const REACT_CATALOG_PATH = path.resolve(
  __dirname,
  '../../../../../packages/a2ui-core/specification/v0_8/json/catalogs/react/react_catalog.json',
);

export type CatalogDefinition = {
  catalogId: string;
  components: Record<string, unknown>;
  styles?: Record<string, unknown>;
};

export type A2uiClientCapabilities = {
  supportedCatalogIds: string[];
  inlineCatalogs?: CatalogDefinition[];
};

export type ResolvedCatalog = {
  catalogId: string;
  componentNames: string[];
  /** 组件名 → 一行说明，喂给 prompt */
  summaries: string[];
  /** Icon.name.literalString 的枚举。模型通过 list_icons 获取，不写进提示词。 */
  iconNames: string[];
};

const registry = new Map<string, CatalogDefinition>();

function loadReactCatalog(): CatalogDefinition {
  const raw = fs.readFileSync(REACT_CATALOG_PATH, 'utf8');
  return JSON.parse(raw) as CatalogDefinition;
}

function knownCatalog(id: string): CatalogDefinition | undefined {
  if (registry.has(id)) return registry.get(id);
  if (id === REACT_CATALOG_ID) {
    const catalog = loadReactCatalog();
    registry.set(id, catalog);
    return catalog;
  }
  return undefined;
}

function isCatalog(value: unknown): value is CatalogDefinition {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.catalogId === 'string' &&
    record.catalogId.length > 0 &&
    record.components !== null &&
    typeof record.components === 'object' &&
    !Array.isArray(record.components)
  );
}

export function parseClientCapabilities(value: unknown): A2uiClientCapabilities | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const ids = Array.isArray(record.supportedCatalogIds)
    ? record.supportedCatalogIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const inline = Array.isArray(record.inlineCatalogs)
    ? record.inlineCatalogs.filter(isCatalog)
    : [];
  if (ids.length === 0 && inline.length === 0) return undefined;
  return { supportedCatalogIds: ids, inlineCatalogs: inline };
}

function readStringEnum(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

/** 从组件 schema 取出 Icon.name.literalString.enum */
export function iconNamesFromComponent(schema: unknown): string[] {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return [];
  const name = (schema as { properties?: { name?: { properties?: { literalString?: { enum?: unknown } } } } })
    .properties?.name;
  return readStringEnum(name?.properties?.literalString?.enum);
}

function summarizeComponent(name: string, schema: unknown): string {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    return name;
  }
  const record = schema as Record<string, unknown>;
  const description = typeof record.description === 'string' ? record.description : '';
  const props =
    record.properties && typeof record.properties === 'object' && !Array.isArray(record.properties)
      ? Object.keys(record.properties as object).slice(0, 8)
      : [];
  const propText = props.length > 0 ? ` 属性: ${props.join(', ')}` : '';
  const desc = description.replace(/\s+/g, ' ').slice(0, 140);
  return desc ? `${name}: ${desc}${propText}` : `${name}${propText}`;
}

export function toResolvedCatalog(catalog: CatalogDefinition): ResolvedCatalog {
  const componentNames = Object.keys(catalog.components);
  return {
    catalogId: catalog.catalogId,
    componentNames,
    summaries: componentNames.map((name) => summarizeComponent(name, catalog.components[name])),
    iconNames: iconNamesFromComponent(catalog.components.Icon),
  };
}

/**
 * 按本次请求选择 catalog。
 * 优先 inlineCatalogs（对接方自定义渲染器），否则用服务端已注册的 supportedCatalogIds。
 * 未传 capabilities 时回退 react catalog，兼容现有 Playground。
 */
export function resolveCatalog(
  capabilities: A2uiClientCapabilities | undefined,
): { ok: true; catalog: ResolvedCatalog } | { ok: false; error: string } {
  if (!capabilities) {
    const fallback = knownCatalog(REACT_CATALOG_ID);
    if (!fallback) return { ok: false, error: 'react catalog is not available on the server' };
    return { ok: true, catalog: toResolvedCatalog(fallback) };
  }

  const inline = capabilities.inlineCatalogs ?? [];
  if (inline.length > 0) {
    const preferred = capabilities.supportedCatalogIds.find((id) =>
      inline.some((catalog) => catalog.catalogId === id),
    );
    const chosen = inline.find((catalog) => catalog.catalogId === preferred) ?? inline[0]!;
    return { ok: true, catalog: toResolvedCatalog(chosen) };
  }

  for (const id of capabilities.supportedCatalogIds) {
    const known = knownCatalog(id);
    if (known) return { ok: true, catalog: toResolvedCatalog(known) };
  }

  const ids = capabilities.supportedCatalogIds.join(', ') || '(empty)';
  return {
    ok: false,
    error: `unsupported catalogId: ${ids}. Register it on the server or send inlineCatalogs.`,
  };
}

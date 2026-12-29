export interface TemplateScope {
  input: unknown;
  $json: unknown;
  $trigger: unknown;
  $node: Record<string, unknown>;
}

/**
 * Resolve a dot/bracket path safely against an object/array.
 * Supports dot syntax (`user.profile.email`) and bracket keys (`$node['node-1'].data`).
 */
export function getValueByPath(root: unknown, rawPath: string): unknown {
  if (!rawPath) return undefined;
  const normalized = rawPath
    .replace(/\\(['"])/g, '$1')
    .replace(/\[['"]([^'"]+)['"]\]/g, '.$1')
    .replace(/\[(\d+)\]/g, '.$1')
    .replace(/^\./, '');

  const parts = normalized.split('.').filter(Boolean);
  let current: unknown = root;
  for (const key of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function buildTemplateScope(
  inputs: Record<string, unknown[]>,
  allResults: Map<string, unknown> = new Map()
): TemplateScope {
  const flatInputs = Object.values(inputs).flat();
  const primaryInput = flatInputs[0] ?? {};
  const triggerData = allResults.get('__trigger__') ?? inputs['__trigger__']?.[0] ?? {};

  const nodeMap: Record<string, unknown> = {};
  for (const [k, v] of allResults.entries()) {
    if (k !== '__trigger__') nodeMap[k] = v;
  }

  return {
    input: primaryInput,
    $json: primaryInput,
    $trigger: triggerData,
    $node: nodeMap,
  };
}

export function resolveTemplateExpression(expr: string, scope: TemplateScope): unknown {
  const trimmed = expr.trim();
  if (!trimmed) return undefined;

  if (trimmed === 'input' || trimmed === '$json') return scope.input;
  if (trimmed === '$trigger') return scope.$trigger;

  if (trimmed.startsWith('input.')) {
    return getValueByPath(scope.input, trimmed.slice('input.'.length));
  }
  if (trimmed.startsWith('$json.')) {
    return getValueByPath(scope.$json, trimmed.slice('$json.'.length));
  }
  if (trimmed.startsWith('$trigger.')) {
    return getValueByPath(scope.$trigger, trimmed.slice('$trigger.'.length));
  }
  if (trimmed.startsWith('$node')) {
    return getValueByPath(scope.$node, trimmed.slice('$node'.length));
  }

  // Direct fallback on primary input object
  return getValueByPath(scope.input, trimmed);
}

export function interpolateTemplateString(template: string, scope: TemplateScope): string {
  if (!template.includes('{{')) return template;
  return template.replace(/\{\{([^}]+)\}\}/g, (_match, expr) => {
    const val = resolveTemplateExpression(String(expr), scope);
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') {
      try {
        return JSON.stringify(val);
      } catch {
        return String(val);
      }
    }
    return String(val);
  });
}

function resolveAny(value: unknown, scope: TemplateScope): unknown {
  if (typeof value === 'string') {
    return interpolateTemplateString(value, scope);
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveAny(item, scope));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveAny(v, scope);
    }
    return out;
  }
  return value;
}

const DEFAULT_SKIP_KEYS = new Set(['code', 'mapping', '_credentialId']);

export function resolveNodeParameters(
  parameters: Record<string, unknown>,
  inputs: Record<string, unknown[]>,
  allResults: Map<string, unknown> = new Map(),
  skipKeys: Set<string> = DEFAULT_SKIP_KEYS
): Record<string, unknown> {
  const scope = buildTemplateScope(inputs, allResults);
  const resolved: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(parameters || {})) {
    if (skipKeys.has(key)) {
      resolved[key] = val;
    } else {
      resolved[key] = resolveAny(val, scope);
    }
  }

  return resolved;
}

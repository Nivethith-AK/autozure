import { describe, it, expect } from 'vitest';
import { resolveNodeParameters } from './template';

describe('Template Expression Interpolation Engine', () => {
  it('interpolates {{input.*}}, {{$json.*}}, {{$trigger.*}}, and {{$node[...]}} placeholders', () => {
    const results = new Map<string, unknown>([
      ['__trigger__', { event: 'signup', source: 'web' }],
      ['node-enrich', { plan: 'pro', seats: 5 }],
    ]);

    const resolved = resolveNodeParameters(
      {
        url: 'https://api.example.com/users/{{input.user.id}}?plan={{$node["node-enrich"].plan}}',
        greeting: 'Hello {{$json.user.name}}, trigger={{$trigger.event}}',
        headers: {
          'X-Source': '{{$trigger.source}}',
        },
        code: 'return { untouched: "{{input.user.id}}" };',
      },
      {
        prev: [{ user: { id: 42, name: 'Nive' } }],
      },
      results
    );

    expect(resolved.url).toBe('https://api.example.com/users/42?plan=pro');
    expect(resolved.greeting).toBe('Hello Nive, trigger=signup');
    expect((resolved.headers as Record<string, string>)['X-Source']).toBe('web');
    // Code parameter must remain untouched so JS source isn't mutated
    expect(resolved.code).toBe('return { untouched: "{{input.user.id}}" };');
  });

  it('handles missing keys gracefully as empty string', () => {
    const resolved = resolveNodeParameters(
      { msg: 'Val={{input.nonExistent.deep}}' },
      { prev: [{}] }
    );
    expect(resolved.msg).toBe('Val=');
  });
});

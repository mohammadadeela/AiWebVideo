import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_DECLARATIONS } from '../src/linklest/tools.js';

/**
 * The provider checks the tool list on every chat turn and refuses the whole request when one field is wrong
 * (live, 8 Dec 2026: "Invalid value at tools[0].function_declarations[3].parameters.properties[2].value.enum[0]
 * (TYPE_STRING), 8", and no message got an answer). These rules are the provider's, checked here before a deploy.
 */
type Node = { type?: string; enum?: unknown[]; properties?: Record<string, Node>; items?: Node; required?: string[]; description?: string };

function walk(node: Node, where: string, problems: string[]): void {
  const types = ['OBJECT', 'ARRAY', 'STRING', 'INTEGER', 'NUMBER', 'BOOLEAN'];
  if (!node.type || !types.includes(node.type)) problems.push(`${where}: unknown type ${String(node.type)}`);
  if (node.enum) {
    if (node.type !== 'STRING') problems.push(`${where}: enum on ${node.type} (only STRING may have one)`);
    if (!node.enum.every((value) => typeof value === 'string' && value.length > 0)) problems.push(`${where}: enum values must be non-empty strings`);
  }
  if (node.type === 'ARRAY' && !node.items) problems.push(`${where}: array without items`);
  if (node.type === 'OBJECT') {
    const properties = node.properties ?? {};
    for (const name of node.required ?? []) if (!(name in properties)) problems.push(`${where}: required "${name}" is not a property`);
    for (const [name, child] of Object.entries(properties)) walk(child, `${where}.${name}`, problems);
  }
  if (node.items) walk(node.items, `${where}[]`, problems);
}

test('every tool the assistant is given is a declaration the provider accepts', () => {
  const problems: string[] = [];
  const names = new Set<string>();
  for (const tool of TOOL_DECLARATIONS) {
    assert.match(tool.name, /^[a-z][a-z0-9_]{1,62}$/, tool.name);
    assert.ok(!names.has(tool.name), `${tool.name} is declared twice`);
    names.add(tool.name);
    assert.ok(tool.description.length > 10, tool.name);
    walk(tool.parameters as Node, tool.name, problems);
  }
  assert.deepEqual(problems, []);
  assert.ok(names.has('build_storyboard') && names.has('remember') && names.has('my_account'));
});

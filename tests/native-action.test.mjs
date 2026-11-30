import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNativeToolArguments } from '../src/native-action-utils.mjs';

test('omits untouched optional values instead of silently sending defaults', () => {
  const fields = [
    { name: 'enabled', type: 'boolean', required: false },
    { name: 'count', type: 'integer', required: false },
    { name: 'options', type: 'object', required: false },
    { name: 'tags', type: 'array', required: false },
  ];
  assert.deepEqual(buildNativeToolArguments(fields, {}), {});
});

test('preserves explicitly selected false and valid typed values', () => {
  const fields = [
    { name: 'enabled', type: 'boolean', required: true },
    { name: 'count', type: 'integer', required: true },
    { name: 'settings', type: 'object', required: true },
    { name: 'tags', type: 'array', required: true },
  ];
  assert.deepEqual(buildNativeToolArguments(fields, { enabled: 'false', count: '4', settings: '{"mode":"safe"}', tags: '["a"]' }), {
    enabled: false, count: 4, settings: { mode: 'safe' }, tags: ['a'],
  });
});

test('rejects missing required values, fractional integers, mismatched JSON, and invalid enums', () => {
  assert.throws(() => buildNativeToolArguments([{ name: 'name', type: 'string', required: true }], {}), /name is required/);
  assert.throws(() => buildNativeToolArguments([{ name: 'count', type: 'integer', required: true }], { count: '1.5' }), /whole number/);
  assert.throws(() => buildNativeToolArguments([{ name: 'items', type: 'array', required: true }], { items: '{}' }), /JSON array/);
  assert.throws(() => buildNativeToolArguments([{ name: 'mode', type: 'string', required: true, enum: ['safe', 'fast'] }], { mode: 'unsafe' }), /listed options/);
});

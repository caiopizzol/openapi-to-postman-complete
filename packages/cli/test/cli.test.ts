import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('..', import.meta.url));

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'openapi-to-postman-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(inputName: string, content: string) {
  const input = join(dir, inputName);
  const config = join(dir, 'config.yaml');
  const output = join(dir, 'output.json');
  writeFileSync(input, content);
  writeFileSync(config, 'tests:\n  auto: true\n');

  const { status, stderr } = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'src/index.ts', input, config, '-o', output],
    { cwd: packageDir, encoding: 'utf8' }
  );

  return {
    status,
    stderr,
    output: existsSync(output)
      ? JSON.parse(readFileSync(output, 'utf8'))
      : undefined,
  };
}

const info = { title: 'Pets', version: '1.0.0' };
const paths = {
  '/pets': {
    get: { summary: 'List pets', responses: { 200: { description: 'OK' } } },
  },
};

function assertConverted(result: ReturnType<typeof run>) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.info.name, 'Pets');
  assert.match(JSON.stringify(result.output.item), /"method":"GET"/);
  assert.equal(result.output.paths, undefined);
}

test('converts an OpenAPI 3 JSON spec', () => {
  assertConverted(
    run('api.json', JSON.stringify({ openapi: '3.0.0', info, paths }))
  );
});

test('converts a Swagger 2 JSON spec', () => {
  assertConverted(
    run(
      'api.json',
      JSON.stringify({ swagger: '2.0', info, host: 'example.com', paths })
    )
  );
});

test('converts an OpenAPI YAML spec', () => {
  assertConverted(
    run(
      'api.yaml',
      `openapi: 3.0.0
info:
  title: Pets
  version: 1.0.0
paths:
  /pets:
    get:
      summary: List pets
      responses:
        '200':
          description: OK
`
    )
  );
});

test('enriches an existing Postman collection', () => {
  const collection = {
    info: {
      name: 'Existing',
      schema:
        'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [
      {
        name: 'List pets',
        request: { method: 'GET', url: { raw: 'https://example.com/pets' } },
      },
    ],
  };
  const { status, stderr, output } = run(
    'collection.json',
    JSON.stringify(collection)
  );

  assert.equal(status, 0, stderr);
  assert.deepEqual(output.info, collection.info);
  assert.equal(output.item[0].name, 'List pets');
});

for (const content of [
  '{"name":"something else"}',
  '{"collection":{"info":{"name":"Wrapped"},"item":[]}}',
  '{"info":[],"item":[]}',
  '[]',
  'null',
]) {
  test(`rejects JSON that is neither a spec nor a collection: ${content}`, () => {
    const { status, stderr, output } = run('input.json', content);

    assert.equal(status, 1);
    assert.match(stderr, /not an OpenAPI spec or a Postman collection/);
    assert.equal(output, undefined);
  });
}

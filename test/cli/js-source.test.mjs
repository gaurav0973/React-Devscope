import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addImport, firstCodeLine, matchClose, prependLine } from '../../src/cli/lib/js-source.mjs';

test('matchClose skips strings, templates and comments', () => {
  const src = 'f(a, ")", `${g(")")}`, /* ) */ b) // )';
  assert.equal(matchClose(src, 1), src.lastIndexOf('b)') + 1);
});

test('prependLine goes after header comments and "use client"', () => {
  const out = prependLine("// header\n'use client';\nimport x from 'x';\n", 'LINE');
  assert.equal(out, "// header\n'use client';\nLINE\nimport x from 'x';\n");
  assert.equal(firstCodeLine(out), 'LINE');
});

test('addImport goes after the last import', () => {
  const out = addImport("import a from 'a';\nimport {\n  b,\n} from 'b';\nconst c = 1;\n", "import z from 'z';");
  assert.equal(out, "import a from 'a';\nimport {\n  b,\n} from 'b';\nimport z from 'z';\nconst c = 1;\n");
});

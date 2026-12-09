// node:test reporter for GitHub Actions: each failing test becomes an error annotation on its
// file and line, readable on the run page and through the public API without the full log.
// Used in CI next to the normal spec reporter (see .github/workflows/ci.yml).
import path from 'node:path';

const esc = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = s => esc(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

export default async function* githubReporter(source) {
  for await (const event of source) {
    if (event.type !== 'test:fail') continue;
    const { name, file, line, details } = event.data;
    const err = details?.error?.cause ?? details?.error;
    if (!file || err?.code === 'ERR_TEST_FAILURE' && err?.failureType === 'subtestsFailed') continue;
    const rel = path.relative(process.cwd(), file).split(path.sep).join('/');
    const msg = (err?.stack || err?.message || String(err)).split('\n').slice(0, 12).join('\n');
    yield `::error file=${escProp(rel)},line=${line || 1},title=${escProp(name)}::${esc(`${process.platform} Node ${process.version}\n${msg}`)}\n`;
  }
}

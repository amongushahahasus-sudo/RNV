import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { currentNationalStatus, currentStatus, nationalAreas } from '../server.mjs';

const outputDirectory = process.argv[2];
if (!outputDirectory) {
  console.error('Usage: node scripts/export-status.mjs <deployment-directory>');
  process.exit(2);
}

const statusDirectory = join(resolve(outputDirectory), 'status');
await mkdir(statusDirectory, { recursive: true });

async function priorRoster(path) {
  try {
    const data = JSON.parse(await readFile(path, 'utf8'));
    return Array.isArray(data.lines) ? data.lines : [];
  } catch {
    return [];
  }
}

async function writeSnapshot(file, load) {
  const path = join(statusDirectory, file);
  let payload = await load();
  if (payload.lines?.length === 0) {
    const lines = await priorRoster(path);
    const results = Object.fromEntries(lines.map((line) => [line.id, {
      status: 'unknown',
      label: '確認できません',
      sourceUrl: line.statusUrl,
      sourceName: 'Yahoo!路線情報',
    }]));
    payload = { ...payload, lines, results };
  }
  const known = Object.values(payload.results).filter((record) => record.status !== 'unknown').length;
  const snapshot = {
    ...payload,
    fetchedAt: known ? payload.fetchedAt : null,
    generatedAt: new Date().toISOString(),
  };

  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(snapshot)}\n`);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`${file}: ${known}/${Object.keys(snapshot.results).length} status records confirmed`);
}

const jobs = [
  ['local.json', currentStatus],
  ...Object.keys(nationalAreas).map((area) => [`area-${area}.json`, () => currentNationalStatus(area)]),
];
const parallelAreas = 3;
for (let start = 0; start < jobs.length; start += parallelAreas) {
  await Promise.all(jobs.slice(start, start + parallelAreas).map(([file, load]) => writeSnapshot(file, load)));
}

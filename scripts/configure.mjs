import { readFile, writeFile } from 'node:fs/promises';
const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
if (config.projectId !== 'focus-9a1c3' || !/^AIza[\w-]{24,}$/.test(config.apiKey || '')) {
  throw new Error('Expected the Focus Firebase Web app configuration for focus-9a1c3.');
}
await writeFile(new URL('../app/ui/firebase-config.mjs', import.meta.url),
  'export const firebaseConfig = Object.freeze(' + JSON.stringify({ projectId: config.projectId, apiKey: config.apiKey }) + ');\n');

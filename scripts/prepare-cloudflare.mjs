import { cpSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const output = join(root, 'public');
const publicFiles = ['index.html', 'ai-studio.html', 'chat.html', 'manifest.webmanifest', '_headers'];

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const file of publicFiles) copyFileSync(join(root, file), join(output, file));
cpSync(join(root, 'assets'), join(output, 'assets'), { recursive: true });
console.log('Prepared Cloudflare static assets.');

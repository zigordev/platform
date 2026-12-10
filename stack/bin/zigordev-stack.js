#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const source = new URL('../src/cli.ts', import.meta.url);
const entry = existsSync(fileURLToPath(source))
  ? source
  : new URL('../dist/cli.js', import.meta.url);
const { main } = await import(entry.href);

process.exitCode = main(process.argv.slice(2), {
  folder: fileURLToPath(new URL('../', import.meta.url)),
  home: homedir(),
  env: process.env,
  interact: (command, args, cwd, env) =>
    spawnSync(command, args, {
      cwd,
      stdio: 'inherit',
      env: env === undefined ? process.env : { ...process.env, ...env },
    }).status ?? 1,
  has: (path) => existsSync(path),
  read: (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  },
  write: (text) => {
    process.stdout.write(text);
  },
});

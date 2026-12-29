#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { render, themes } from './src/index.js';

const help = `Usage: chootrace [diagram.mmd | -] [-o route.svg] [options]

Read a sequence or directed path. Default input is stdin, output is stdout.
  -o, --output FILE    Write to FILE (overwrites it)
  -t, --theme NAME     ${themes.join(', ')}
  -s, --seconds N      Seconds per step (0.5–20, default 2.6)
      --still N        Freeze at message N (numbered from 1)
  -h, --help           Show this guide

  chootrace examples/agent.mmd -o agent.svg
  echo 'UI->>API: Search' | chootrace -t midnight > search.svg`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals:true,
    options: {
      help: { type:'boolean', short:'h' },
      theme: { type:'string', short:'t' },
      seconds: { type:'string', short:'s' },
      output: { type:'string', short:'o' },
      still: { type:'string' }
    }
  });
  const [file] = positionals;
  if (values.help || (!file && process.stdin.isTTY)) {
    console.log(help);
  } else {
    if (positionals.length>1) throw new Error('Pass a single diagram file.');
    const source = readFileSync(!file || file === '-' ? 0 : file,'utf8');
    const svg = render(source, {
      theme: values.theme,
      seconds: Number(values.seconds ?? 2.6),
      still: values.still !== undefined,
      step: Number(values.still ?? 1)-1
    });
    if (!values.output || values.output==='-') process.stdout.write(svg);
    else writeFileSync(values.output,svg);
  }
} catch (e) {
  console.error('chootrace: ' + e.message);
  process.exitCode = 1;
}

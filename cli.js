#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readChoices } from './src/report.js';
import { render, themes, compile, resolve, scenarios, markdown, verdict } from './src/index.js';

const help = `Usage: chootrace [diagram.mmd | -] [-o route.svg] [options]

Read a sequence or directed path. Default input is stdin, output is stdout.
  -o, --output FILE    Write to FILE (overwrites it)
  -t, --theme NAME     ${themes.join(', ')}
  -s, --seconds N      Seconds per step (0.5–20, default 2.6)
      --still N        Freeze at message N (numbered from 1)
      --choices LIST   In source order. alt starts at 0, opt 0/1, loop 0–10
      --check          Check the selected path and print a Markdown report
      --all            Check all alt/opt paths at the chosen loop counts
      --json           With --check or --all, print JSON instead of Markdown
      --replay         Import a trace, HAR or agent recording (file or stdin)
      --code           Scan a JS/TS directory or public GitHub URL
      --entry NAME     Entry function name or ID for --code
      --list           List available entry IDs or recording numbers
      --record N       Choose a recording, starting at 1
      --scene N        Select a scene of up to 40 events and 8 stations
      --format TYPE    svg, mermaid, report or json for an import
      --fail-on-error  Exit 2 if the selected recording contains an error
  -h, --help           Show this guide

  chootrace --replay examples/checkout.json --format report
  chootrace --code ./src --entry render -o source.svg
  chootrace examples/retry.mmd --choices 3,1 --check
  chootrace examples/approval.mmd --all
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
      still: { type:'string' },
      choices: { type:'string' },
      check: { type:'boolean' },
      all: { type:'boolean' },
      json: { type:'boolean' },
      replay: {type:'boolean'}, code: {type:'boolean'}, entry: {type:'string'},
      record: {type:'string'}, list: {type:'boolean'}, scene: {type:'string'},
      format: {type:'string'}, 'fail-on-error': {type:'boolean'}
    }
  });
  const [file] = positionals;
  if (values.help || (!file && process.stdin.isTTY)) {
    console.log(help);
  } else {
    if (positionals.length>1) throw new Error('Pass a single diagram file.');
    if (values.code || values.replay) {
      const {runImport}=await import('./src/import-cli.js');
      const result=await runImport(file,values);
      if (!values.output || values.output==='-') process.stdout.write(result);
      else writeFileSync(values.output,result);
    } else {
      if (['entry','record','list','scene','format','fail-on-error'].some(k=>values[k]!==undefined))
        throw new Error('Choose --replay or --code for import options.');
      const source = readFileSync(!file || file === '-' ? 0 : file,'utf8');
      const choices = readChoices(values.choices);
      let result;
      if (values.check || values.all) {
        if (values.still !== undefined || values.theme !== undefined || values.seconds !== undefined)
          throw new Error('Image options cannot be used with a report.');
        const model = compile(source);
        const runs = values.all ? scenarios(model, choices) : [resolve(model, choices)];
        result = values.json ? JSON.stringify(runs, null, 2) + '\n' : markdown(runs);
        // A path without a check must never silently turn a CI build green.
        if (runs.some(run => verdict(run) !== 'pass')) process.exitCode = 1;
      } else {
        if (values.json) throw new Error('Use --json with --check or --all.');
        result = render(source, {
          theme: values.theme, choices,
          seconds: Number(values.seconds ?? 2.6),
          still: values.still !== undefined,
          step: Number(values.still ?? 1)-1
        });
      }
      if (!values.output || values.output === '-') process.stdout.write(result);
      else writeFileSync(values.output, result);
    }
  }
} catch (e) {
  console.error('chootrace: ' + e.message);
  process.exitCode = 1;
}

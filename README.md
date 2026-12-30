# ChooTrace

**Run a Mermaid sequence diagram, check what happens on each path, and export a tiny railway for your README.**

[**Try it in your browser**](https://mingtat.github.io/chootrace/?v=1.1.1) · [中文说明](README.zh-CN.md) · [CLI](#command-line) · [Agent skill](#give-it-to-a-coding-agent)

You order one bowl of ramen. The kitchen gets the order, but your phone times out and retries. How many bowls will they make?

[![A phone retries after the kitchen has already received order 41. A second order reaches the kitchen at step 9.](./examples/retry.svg)](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry&lang=en&choices=1,0&step=9)

| Same request, one retry | Messages to the kitchen | Check |
| --- | ---: | --- |
| [Create another order](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry&lang=en&choices=1,0&step=9) | 2 | Fails at step 9 |
| [Reuse the key](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry&lang=en&choices=1,1) | 1 | Passes |

Both paths come from [one Mermaid file](examples/retry.mmd). Change the retry count, switch paths, or click a failed check to jump to the first extra message. The animation above is one SVG with no scripts or external assets.

## Check your own diagram

Open **Mermaid** in the [editor](https://mingtat.github.io/chootrace/?v=1.1.1), paste a sequence, then choose **Add check**. ChooTrace adds a comment that travels with the diagram.

```mermaid
sequenceDiagram
  %% expect API->>Kitchen <= 1
  App->>API: Place order
  API->>Kitchen: Cook
  opt Retry
    App->>API: Try again
    API->>Kitchen: Cook again
  end
```

- **Follow a decision.** Use `alt` / `else`, `opt` and `loop`. The controls select a path without editing the source. Labels describe decisions. ChooTrace doesn't evaluate expressions.
- **Count a message.** Use participant IDs and `->>` for solid arrows or `-->>` for dashed arrows. Checks support `<=`, `==` and `>=`. They count the matching arrow across the entire run, regardless of its caption. A check placed inside a branch applies only to runs entering it. [Try email approval](https://mingtat.github.io/chootrace/?v=1.1.1#example=approval&lang=en&choices=1) to compare one send with zero sends.
- **Review the change.** Copy a Markdown report for a pull request. Results describe the messages in your diagram. They cannot tell you what a live service actually did.
- **Revisit a path.** Save named copies under **My routes** in this browser. Clearing site data removes them. Download the Mermaid file for a portable copy. Pause and share to open the same step, choices, speed and theme.

## Put one in your README

1. [Paste a sequence](https://mingtat.github.io/chootrace/?v=1.1.1) or open a file. Use **←** / **→** to inspect a single hop.
2. Choose a landscape and download the SVG. Place it next to your README.
3. Add an image with a useful description of your route.

```md
![The agent plans a patch, edits a file and checks the tests](./chootrace.svg)
```

The playground renders locally in your browser. **Share** puts the full source, including inactive branches, in the URL fragment. Anyone with that link can read the diagram. Keep secrets out of shared links and exported images.

## Try another route

| [Cache miss at midnight](https://mingtat.github.io/chootrace/#example=cache) | [A spring deployment](https://mingtat.github.io/chootrace/#example=deploy) |
| --- | --- |
| [![A browser request misses the cache, fetches a record and fills the cache.](examples/cache.svg)](https://mingtat.github.io/chootrace/#example=cache) | [![A push runs the build and tests before the deployment goes live.](examples/deploy.svg)](https://mingtat.github.io/chootrace/#example=deploy) |
| [Source](examples/cache.mmd) · [Edit](https://mingtat.github.io/chootrace/#example=cache) | [Source](examples/deploy.mmd) · [Edit](https://mingtat.github.io/chootrace/#example=deploy) |

Also try [an AI coding agent](https://mingtat.github.io/chootrace/#example=agent), [retrieval-augmented generation](https://mingtat.github.io/chootrace/#example=rag) or [外卖配送](https://mingtat.github.io/chootrace/#example=delivery).

## Command line

Node.js 18+ with no runtime dependencies. Run from GitHub with npm and Git installed.

```sh
npx --package=github:MingTAT/chootrace -- chootrace route.mmd -o route.svg
```

Or work offline after cloning. No install or build step.

```sh
git clone https://github.com/MingTAT/chootrace.git
cd chootrace
node cli.js examples/cache.mmd --theme midnight -o cache.svg
node cli.js examples/agent.mmd --still 4 -o slide.svg
echo 'Browser->>API: GET /cats' | node cli.js --seconds 2 > cats.svg
```

Use `--theme alpine|sakura|midnight`, `--seconds 0.5` to `20` per step, or `--still N` for a 1-based snapshot. The browser can also export a 2× PNG. Existing output files are overwritten.

### Test a path in CI

```sh
# Three retries, second branch. Exit 0 if every active rule passes.
node cli.js examples/retry.mmd --choices 3,1 --check

# Review every reachable decision at the selected loop counts.
node cli.js examples/approval.mmd --all
node cli.js examples/approval.mmd --all --json -o review.json

# Export one outcome.
node cli.js examples/retry.mmd --choices 1,1 -o fixed.svg
```

`--choices` takes one integer per block in opening order, including nested blocks. An `alt` starts at 0. An `opt` uses 0 for off and 1 for on. A `loop` takes 0–10 iterations. Defaults are the first alternative, on and one iteration. Each iteration uses the same nested choices.

`--check` examines one selection. `--all` enumerates reachable alternatives and optional blocks at the supplied loop counts. Both print Markdown or, with `--json`, structured results with zero-based step indices. A failed rule, a path with no active rules, an invalid diagram or an exceeded limit exits nonzero. Try `node cli.js examples/retry.mmd --all` to see a deliberate failure.

## Give it to a coding agent

Install the optional [skill](skills/chootrace/SKILL.md) in a compatible client or copy its instructions.

```sh
npx skills add MingTAT/chootrace --skill chootrace
```

> Use ChooTrace to show one real request through this repo. Trace the handler to storage and back. Cite each hop in your reply. Save the editable sequence and the animated SVG under docs/.

## What it understands

ChooTrace parses a small, **ordered** subset of [Mermaid](https://mermaid.js.org/syntax/sequenceDiagram.html). It has its own layout and artwork.

| Input | Behavior |
| --- | --- |
| `sequenceDiagram` | Messages play from top to bottom. Solid arrows such as `->>` run in gold. Dashed arrows such as `-->>` run in mint. Self-messages stay at the platform. |
| `participant A as API`, `actor`, `%%` | Aliases, implicit stations, line comments and a single fenced Mermaid block work. Activation marks and `autonumber` do not affect the animation. |
| `flowchart LR` or `graph TD` | Use `A[Client] -->|GET| B(API) --> C`. Directed edges play **in written order**, including chains. Node shapes and direction do not set the layout. |
| `alt`, `else`, `opt`, `loop`, `end` | Nest choices and repeats in sequences. An `alt` without an `else` also has a skip option. |
| Parallel calls, notes, styling | Unsupported lines produce a line-numbered error. |

Use up to **8 stations and 40 source messages**, one statement per line, 36 characters per station name and 160 per message. Use short labels for legibility. Long captions are shortened on the map and retained in the SVG description. Use at most 24 blocks, 16 checks, 120 expanded steps and 64 paths per comparison. The scene shows message order. Travel times are illustrative.

For viewers without SVG animation or with reduced motion enabled, the export includes a still frame. For documents that strip SVG features, use a PNG or `--still`.

## JavaScript API

```js
import { parse, render, compile, scenarios, markdown } from './src/index.js';

const source = 'Reader->>Library: Borrow a book';
const { stops, trips } = parse(source);
const svg = render(source, { theme: 'sakura', seconds: 3 });
const poster = render(source, { still: true, step: 0 }); // zero-based in JS
const report = markdown(scenarios(compile(source)));
```

Use the SVG as an image. Each file has its own internal IDs, so use separate `<img>` elements for multiple diagrams on a page.

## Contributing

Run `node --test` and regenerate the gallery with `node scripts/examples.js` after changing the renderer. To run the editor locally, serve the repository with `python3 -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/).

Have a sequence that would make a great railway? [Share a small, anonymized example](https://github.com/MingTAT/chootrace/issues/new). If ChooTrace helped explain your project, a star helps others find it.

[MIT](LICENSE) · Independent project, unaffiliated with Mermaid.

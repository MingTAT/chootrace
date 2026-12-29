# ChooTrace

**Turn a Mermaid diagram into a tiny working railway.** Each service is a station. Each message sends a train.

[**Open the playground →**](https://mingtat.github.io/chootrace/) · [中文说明](README.zh-CN.md) · [CLI](#command-line) · [Agent skill](#give-it-to-a-coding-agent)

[![An AI agent receives a request, asks a model for a plan, edits a file, runs the tests and reports back. Click to edit the route.](./examples/agent.svg)](https://mingtat.github.io/chootrace/#example=agent)

That animation is [one SVG](examples/agent.svg), generated from the [nine lines below](examples/agent.mmd). No video, JavaScript or external assets in the export.

```mermaid
sequenceDiagram
  You->>Agent: Fix the failing test
  Agent->>Model: Plan a small change
  Model-->>Agent: Patch one file
  Agent->>Editor: Apply the patch
  Editor-->>Agent: Saved
  Agent->>Tests: Run the suite
  Tests-->>Agent: 42 passed
  Agent-->>You: Ready for review
```

## Put one in your README

1. [Paste a sequence](https://mingtat.github.io/chootrace/) or open a file. Use **←** / **→** to inspect a single hop.
2. Choose a landscape and download the SVG. Place it next to your README.
3. Add an image with a useful description of your route.

```md
![The agent plans a patch, edits a file and checks the tests](./chootrace.svg)
```

The playground renders locally in your browser. **Share route** puts the source in the URL fragment. Anyone with that link can read the diagram. Keep secrets out of shared links and exported images.

## Try another route

| [Cache miss at midnight](https://mingtat.github.io/chootrace/#example=cache) | [A spring deployment](https://mingtat.github.io/chootrace/#example=deploy) |
| --- | --- |
| [![A browser request misses the cache, fetches a record and fills the cache.](examples/cache.svg)](https://mingtat.github.io/chootrace/#example=cache) | [![A push runs the build and tests before the deployment goes live.](examples/deploy.svg)](https://mingtat.github.io/chootrace/#example=deploy) |
| [Source](examples/cache.mmd) · [Edit](https://mingtat.github.io/chootrace/#example=cache) | [Source](examples/deploy.mmd) · [Edit](https://mingtat.github.io/chootrace/#example=deploy) |

Also try [retrieval-augmented generation](https://mingtat.github.io/chootrace/#example=rag) or [外卖配送](https://mingtat.github.io/chootrace/#example=delivery).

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
| Branches, loops, parallel calls, notes, styling | Pick a single concrete run first. Write out each retry. Unsupported lines produce a line-numbered error. |

Use up to **8 stations and 40 messages**, one statement per line, 36 characters per station name and 160 per message. Use short labels for legibility. Long captions are shortened on the map and retained in the SVG description. The scene shows message order. Travel times are illustrative.

For viewers without SVG animation or with reduced motion enabled, the export includes a still frame. For documents that strip SVG features, use a PNG or `--still`.

## JavaScript API

```js
import { parse, render } from './src/index.js';

const source = 'Reader->>Library: Borrow a book';
const { stops, trips } = parse(source);
const svg = render(source, { theme: 'sakura', seconds: 3 });
const poster = render(source, { still: true, step: 0 }); // zero-based in JS
```

Use the SVG as an image. Each file has its own internal IDs, so use separate `<img>` elements for multiple diagrams on a page.

## Contributing

Run `node --test` and regenerate the gallery with `node scripts/examples.js` after changing the renderer. To run the editor locally, serve the repository with `python3 -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/).

Have a sequence that would make a great railway? [Share a small, anonymized example](https://github.com/MingTAT/chootrace/issues/new). If ChooTrace helped explain your project, a star helps others find it.

[MIT](LICENSE) · Independent project, unaffiliated with Mermaid.

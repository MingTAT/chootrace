---
name: chootrace
description: Trace one real execution path in a codebase and turn it into an editable Mermaid sequence and a tiny animated railway SVG for documentation. Use when asked for ChooTrace, an animated architecture diagram, or a request walkthrough.
---

# ChooTrace

Choose one observable event, such as a cache miss or a successful checkout. If a diagram was supplied, preserve the direction and order of its messages. Otherwise read the relevant handler, calls, and tests before drawing. Keep a source file and symbol for each hop. Report uncertain hops separately and leave them out of the picture.

1. Follow one concrete branch. Use short service names and specific verbs. Keep the output in the requested language. Never include credentials, personal data, private hostnames or real payloads.
2. Write a `.mmd` file in the requested docs directory, using up to 8 participants and 40 messages. Prefer 3–6 stations. Use one statement per line. A participant alias is optional. For a path comparison, encode observed alternatives with alt / else / end and optional calls with opt / end. A loop repeats the same choices each time. Leave out notes, styling and parallel groups.
3. Render to a new SVG beside the source. Use a local checkout of ChooTrace when available. If external packages are permitted, the GitHub package also works with Node 18+, npm and Git. If neither is available, provide the source and explain how to render it. Avoid overwriting unrelated files.
4. Check the exit code, image and message order against the source. If a renderer rejects a line, simplify that statement without dropping a hop. For an existing README, add a relative image link with meaningful alt text only when requested. Summarize the files created and give the source references for the flow. Never publish a diagram or share link on the user's behalf without permission.

## Optional diagram checks

When a requirement or a test establishes an expected message count, record it as a separate Mermaid comment such as `%% expect API->>Kitchen <= 1`. Count the whole selected path. Place a conditional check inside its branch. Use `node cli.js route.mmd --all` to report every reachable alternative at the chosen loop counts. A failure or unchecked path exits nonzero. Describe any gaps. These results apply only to the diagram.

## Example input

```mermaid
sequenceDiagram
  participant C as Client
  C->>API: Read article
  API->>Cache: Look up article
  Cache-->>API: Hit
  API-->>C: Return article
```

## Render

From a checkout, replace the paths as needed.

```sh
node path/to/chootrace/cli.js docs/request.mmd -o docs/request.svg
```

From GitHub, if allowed by the project.

```sh
npx --package=github:MingTAT/chootrace -- chootrace docs/request.mmd -o docs/request.svg
```

Themes are `alpine`, `sakura`, and `midnight`. Use `--still 2` for the second hop as a static diagram. Do not present animation speed as measured latency.

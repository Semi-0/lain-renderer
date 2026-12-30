# Lain Renderer

Lain Renderer draws directed graphs in the terminal using the customized
Vijual layouts developed for Lain. It accepts plain EDN and runs as an
independent command. The source checkout uses a locally installed Clojure CLI
and Java 17 or newer. [Clojure installation](https://clojure.org/guides/install_clojure)

```bash
bin/lain-renderer test/fixtures/example.edn
printf '%s\n' '{:nodes [{:id "a" :label "start"} {:id "b" :label "done"}] :edges [["a" "b"]]}' | bin/lain-renderer
```

Run the command by absolute path or add this checkout's `bin` to `PATH` to use
`lain-renderer` from other directories. It accepts a file path relative to the
invoking directory, or standard input when no path is given or the argument
is `-`.

## Graph format

Send one UTF-8 EDN map of up to 1 MiB. A minimal request looks like this:

```clojure
{:nodes [{:id "a" :label "start"}
         {:id "b" :label "done"}]
 :edges [["a" "b"]]
 :options {:layout :stress}}
```

- `:nodes` is a vector of maps with unique string `:id` fields and string
  `:label` fields. Write the nodes in a stable order for repeatable output.
- `:edges` is a vector of directed `[from to]` pairs. Each endpoint refers to
  an ID in `:nodes`.
- `:options` is an optional map. `:layout` accepts `:stress`, `:force`, or
  `:sugiyama`. The defaults match the previous Lain terminal renderer.

| Option | Default |
| --- | --- |
| `:layout` | `:stress` |
| `:stress-node-spacing` | `1.7` |
| `:stress-iterations` | `200` |
| `:stress-refine-iterations` | `200` |
| `:routing` | `:shortest-path` |
| `:arrow-position` | `:end` |

The command writes the drawing and its final newline to stdout. Invalid
requests exit nonzero and report the error on stderr. Empty graphs print
`(empty graph)`.

## Browser renderer

The `web/` package renders live Lain view snapshots using a local Vega bundle
for charts and browser controls for topology, upstream trees, timelines, event
streams, recorded dependencies, and expandable observed values. The Lain
program supplies the panels and row layout in `dashboard-layout`. Numeric
fields in an observed compound value are available to the chart.

```bash
cd web/charts
npm ci
npm run build
```

Serve `web/live.html` as the page, `web/style.css` and `web/live.js` alongside
it, and `web/charts/dist/vega.js` at the relative URL `vega.js`. Provide
schema 1 JSON snapshots over Server-Sent Events at `live/events` relative to
the page URL. Observatory's `serve-views` command provides these routes.

## Verification

```bash
clojure -Srepro -M:test
```

The tests compare each layout against a reference drawing from the previous
Lain terminal and verify the command with file and stdin input.

## License

The renderer source is GPLv3 and credits Conrad Barski's Vijual. This source
package uses the user's own Clojure and Java installations. See the [license
text](LICENSE) and [source provenance](NOTICE.md).

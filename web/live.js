(function () {
  "use strict";

  const root = document.getElementById("live");
  const svgNamespace = "http://www.w3.org/2000/svg";

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function svgElement(tag, attributes = {}) {
    const node = document.createElementNS(svgNamespace, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  }

  function panel(title, id) {
    const section = element("section", undefined, "panel");
    const bar = element("div", undefined, "bar");
    const heading = element("h2", title);
    heading.id = id;
    bar.append(heading);
    section.setAttribute("aria-labelledby", id);
    const contents = element("div", undefined, "detail");
    section.append(bar, contents);
    return {section, contents};
  }

  const heading = element("header");
  const headingText = element("div");
  const status = element("p", "Connecting to the live network…", "pill running");
  status.id = "live-status";
  status.setAttribute("role", "status");
  const progress = element("p", "Waiting for a view snapshot");
  progress.id = "live-revision";
  headingText.append(element("h1", "Lain live views"), progress);
  heading.append(headingText, status);
  const workspace = element("div");
  workspace.id = "workspace";
  const follow = element("button", "Follow live");
  follow.type = "button";
  follow.id = "follow-live";
  heading.append(follow);
  root.replaceChildren(heading, workspace);

  function sectionGraph(graph, selectedId) {
    const nodes = graph.nodes.filter(node =>
      node && typeof node.id === "string" && Array.isArray(node.position)
      && node.position.length === 2
      && node.position.every(value => Number.isFinite(value) && Math.abs(value) <= 1e6));
    if (!nodes.length) return element("p", "No topology in this snapshot.", "empty");

    const byId = new Map(nodes.map(node => [node.id, node.position]));
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const {position: [x, y]} of nodes) {
      left = Math.min(left, x - 74);
      right = Math.max(right, x + 74);
      top = Math.min(top, y - 38);
      bottom = Math.max(bottom, y + 38);
    }
    const svg = svgElement("svg", {
      viewBox: `${left} ${top} ${right - left} ${bottom - top}`,
      width: "100%", height: 340, role: "img", "aria-label": "Live semantic network"
    });

    const defs = svgElement("defs");
    const marker = svgElement("marker", {
      id: "live-edge-arrow", viewBox: "0 0 8 8", refX: 8, refY: 4,
      markerWidth: 7, markerHeight: 7, orient: "auto"
    });
    marker.append(svgElement("path", {d: "M0 0 L8 4 L0 8 Z", fill: "#627d95"}));
    defs.append(marker);
    svg.append(defs);

    for (const edge of graph.edges) {
      if (!Array.isArray(edge) || edge.length !== 2) continue;
      const start = byId.get(edge[0]);
      const end = byId.get(edge[1]);
      if (!start || !end) continue;
      const [x, y] = start;
      const [u, v] = end;
      if (x === u && y === v) {
        svg.append(svgElement("path", {
          d: `M${x + 48} ${y - 20} c0 -22 -64 -22 -64 0`,
          class: "edge", "marker-end": "url(#live-edge-arrow)"
        }));
        continue;
      }
      const horizontal = u - x;
      const vertical = v - y;
      const offset = Math.min(60 / Math.abs(horizontal), 20 / Math.abs(vertical), 0.45);
      svg.append(svgElement("line", {
        x1: x + offset * horizontal, y1: y + offset * vertical,
        x2: u - offset * horizontal, y2: v - offset * vertical,
        class: "edge", "marker-end": "url(#live-edge-arrow)"
      }));
    }

    for (const node of nodes) {
      const [x, y] = node.position;
      const selected = node.id === selectedId;
      const propagator = node.kind === "propagator";
      const label = String(node.label ?? node.id);
      const group = svgElement("g", {
        transform: `translate(${x} ${y})`,
        "data-node-id": node.id, "data-selected": String(selected)
      });
      const title = svgElement("title");
      title.textContent = selected ? `Selected cell: ${label}` : label;
      const box = svgElement("rect", {
        x: -60, y: -20, width: 120, height: 40, rx: propagator ? 6 : 20,
        fill: selected ? "#e2f6ef" : propagator ? "#e8f0ff" : "#ffffff",
        stroke: selected ? "#087f71" : "#97adc0", "stroke-width": selected ? 3 : 1
      });
      const text = svgElement("text", {
        x: 0, y: 1, fill: "#192438", "font-size": 13,
        "text-anchor": "middle", "dominant-baseline": "middle"
      });
      text.textContent = label.length > 16 ? `${label.slice(0, 15)}…` : label;
      group.append(title, box, text);
      svg.append(group);
    }
    return svg;
  }

  const titles = {
    chart: "Value chart", stream: "Time stream", timeline: "Block timeline",
    dependency: "Recorded dependencies", topology: "Network topology", tree: "Upstream tree"
  };
  const defaultLayout = [["chart", "stream"], ["timeline", "dependency"], ["topology", "tree"]];
  const panels = new Map();
  let snapshot, previousLayout, selectedSample, chart;

  const when = millis => Number.isFinite(millis) ? new Date(millis).toLocaleTimeString() : "—";
  const tick = frame => frame["logical-time"] == null ? "Unknown tick" : "Tick " + frame["logical-time"];
  const keyOf = (frame, i) => frame["sample-id"] ?? frame["logical-time"] ?? i;

  function layoutRows(requested) {
    const seen = new Set();
    if (!Array.isArray(requested)) return defaultLayout;
    const rows = requested.filter(Array.isArray).map(row => row.filter(kind => {
      if (!Object.hasOwn(titles, kind) || seen.has(kind)) return false;
      seen.add(kind);
      return true;
    })).filter(row => row.length);
    return rows.length ? rows : defaultLayout;
  }

  function arrange(requested) {
    const rows = layoutRows(requested);
    const signature = JSON.stringify(rows);
    if (signature === previousLayout) return;
    previousLayout = signature;
    if (chart) chart.dispose();
    chart = undefined;
    panels.clear();
    workspace.replaceChildren();
    for (const row of rows) {
      const rowNode = element("div", undefined, "live-row");
      for (const kind of row) {
        const view = panel(titles[kind], "live-" + kind);
        panels.set(kind, view.contents);
        rowNode.append(view.section);
      }
      workspace.append(rowNode);
    }
  }

  function pin(key) {
    selectedSample = key;
    render();
  }

  follow.addEventListener("click", () => pin(undefined));

  function renderBlocks(container, frames, current, stream) {
    const entries = stream ? frames.slice(-8).reverse() : frames.slice(-24);
    const list = element("ol", undefined, stream ? "observations" : "blocks");
    for (const {key, frame} of entries) {
      const li = element("li");
      const button = element("button", undefined, "observation");
      button.type = "button";
      button.dataset.sampleId = String(key);
      button.setAttribute("aria-pressed", String(key === current));
      button.append(element("strong", tick(frame)), element("span", stream ? String(frame.value) : when(frame.observedAt)));
      if (stream) button.append(element("time", when(frame.observedAt)));
      button.addEventListener("click", () => pin(key));
      li.append(button);
      list.append(li);
    }
    const focused = container.contains(document.activeElement) && document.activeElement.dataset.sampleId;
    container.replaceChildren(list);
    if (focused !== false && focused != null) {
      Array.from(container.querySelectorAll("button")).find(el => el.dataset.sampleId === focused)?.focus();
    }
  }

  function renderSupport(container, frame) {
    const cell = element("div", undefined, "support-cell");
    cell.append(element("strong", frame.label || frame.id), element("span", tick(frame) + " · " + frame.value));
    const list = element("ul", undefined, "support");
    for (const record of frame.support || []) {
      const line = element("li");
      const source = record.premises?.length ? record.premises.join(", ") : (record.source || "Unknown source");
      line.append(element("strong", source), element("span", record.timestamp == null ? "" : "Source tick " + record.timestamp));
      if (record.source && record.source !== source) {
        const details = element("details");
        details.append(element("summary", "Source reference"), element("code", record.source));
        line.append(details);
      }
      list.append(line);
    }
    container.replaceChildren(cell, list.childElementCount ? list : element("p", "Unknown support"));
  }

  function renderTree(container, graph, selected) {
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const upstream = new Map();
    for (const [from, to] of graph.edges) {
      if (!upstream.has(to)) upstream.set(to, []);
      upstream.get(to).push(from);
    }
    const seen = new Set();
    let remaining = 128;
    function branch(id, depth) {
      const item = element("li");
      const node = nodes.get(id);
      item.append(element("span", node?.label ?? id));
      if (seen.has(id)) item.append(element("small", " Already shown"));
      else if (depth < 8 && remaining > 0) {
        seen.add(id);
        const parents = upstream.get(id) || [];
        if (parents.length) {
          const children = element("ul");
          for (const parent of parents) {
            if (--remaining < 0) break;
            children.append(branch(parent, depth + 1));
          }
          item.append(children);
        }
      } else item.append(element("small", " More upstream nodes"));
      return item;
    }
    if (!nodes.has(selected)) {
      container.replaceChildren(element("p", "Selected cell is outside this trace."));
      return;
    }
    const tree = element("ul", undefined, "dependency-tree");
    tree.append(branch(selected, 0));
    container.replaceChildren(tree);
  }

  const chartSpec = {
    width: 440, height: 190,
    autosize: {type: "none", contains: "padding"},
    padding: {left: 76, right: 22, top: 16, bottom: 40},
    data: [{name: "samples"}],
    scales: [
      {name: "x", type: "linear", domain: {data: "samples", field: "tick"}, range: "width", zero: false, nice: true},
      {name: "y", type: "linear", domain: {data: "samples", field: "value"}, range: "height", zero: false, nice: true}
    ],
    axes: [
      {orient: "bottom", scale: "x", title: "Logical tick", tickCount: 6, format: "d"},
      {orient: "left", scale: "y", title: "Change from first visible value", tickCount: 4, grid: true}
    ],
    marks: [
      {type: "line", from: {data: "samples"}, encode: {update: {
        x: {scale: "x", field: "tick"}, y: {scale: "y", field: "value"},
        stroke: {value: "#197468"}, strokeWidth: {value: 2}
      }}},
      {type: "symbol", from: {data: "samples"}, encode: {update: {
        x: {scale: "x", field: "tick"}, y: {scale: "y", field: "value"},
        fill: [{test: "datum.selected", value: "#c3672a"}, {value: "#197468"}],
        size: [{test: "datum.selected", value: 110}, {value: 35}],
        tooltip: {field: "label"}, cursor: {value: "pointer"}
      }}}
    ]
  };

  function chartController(container) {
    const surface = element("div", undefined, "chart-surface");
    const caption = element("p", undefined, "chart-note");
    container.replaceChildren(surface, caption);
    if (!window.lainCharts) {
      caption.textContent = "The Vega chart bundle is unavailable.";
      return {update() {}, dispose() {}};
    }
    const view = window.lainCharts.mount(surface, chartSpec);
    view.addEventListener("click", (_, item) => {
      if (item?.datum?.key != null) pin(item.datum.key);
    });
    let disposed = false, drawing = false, pending;
    async function draw() {
      if (drawing || disposed || !pending) return;
      drawing = true;
      const rows = pending;
      pending = undefined;
      try {
        surface.hidden = rows.length === 0;
        caption.textContent = rows.length ? "Numeric observations · delta from the first visible sample" : "No numeric observations yet.";
        if (rows.length) {
          view.width(Math.max(180, surface.clientWidth));
          const update = window.lainCharts.changeset().remove(() => true).insert(rows);
          await view.change("samples", update).runAsync();
        }
      } catch {
        caption.textContent = "Could not render the Vega chart.";
      } finally {
        drawing = false;
        if (disposed) view.finalize();
        else if (pending) void draw();
      }
    }
    return {
      update(frames, current) {
        const numeric = frames.filter(({frame}) =>
          Number.isFinite(frame["numeric-value"]) && Number.isFinite(frame["logical-time"]));
        const firstValue = numeric[0]?.frame["numeric-value"];
        pending = numeric.map(({frame, key}) => ({
          key, tick: frame["logical-time"], value: frame["numeric-value"] - firstValue,
          label: tick(frame) + " · " + frame.value, selected: key === current
        }));
        void draw();
      },
      dispose() {
        disposed = true;
        if (!drawing) view.finalize();
      }
    };
  }

  function render() {
    arrange(snapshot.layout);
    const graph = snapshot.views.topology;
    const frames = snapshot.views.timeline.filter(frame => frame?.id === snapshot.cell.id)
      .map((frame, i) => ({frame, key: keyOf(frame, i)}));
    const pinned = frames.find(item => item.key === selectedSample);
    if (!pinned) selectedSample = undefined;
    const current = pinned || frames.at(-1) || {frame: snapshot.cell};
    follow.hidden = !pinned;
    const selected = graph.selected ?? snapshot.cell.id;
    for (const [kind, container] of panels) {
      switch (kind) {
        case "topology": container.replaceChildren(sectionGraph(graph, selected)); break;
        case "tree": renderTree(container, graph, selected); break;
        case "dependency": renderSupport(container, current.frame); break;
        case "chart":
          if (!chart) chart = chartController(container);
          chart.update(frames, current.key);
          break;
        case "stream":
        case "timeline": renderBlocks(container, frames, current.key, kind === "stream"); break;
      }
    }
    progress.textContent = snapshot.cell.label + " · Revision " + snapshot.revision + " · " + when(snapshot.observedAt);
    root.dataset.revision = String(snapshot.revision);
    root.dataset.session = snapshot.session;
    root.dataset.observedAt = String(snapshot.observedAt);
  }

  const stream = new EventSource(new URL("live/events", document.baseURI));
  stream.onmessage = ({ data }) => {
    let next;
    try { next = JSON.parse(data); }
    catch {
      status.textContent = "Invalid view snapshot";
      return;
    }
    if (next === null) {
      status.textContent = "Waiting for the publisher";
      return;
    }
    if (next.schema !== 1 || typeof next.session !== "string" ||
        !Number.isSafeInteger(next.revision) || typeof next.cell?.id !== "string" ||
        !Array.isArray(next.views?.topology?.nodes) || !Array.isArray(next.views.topology.edges) ||
        !Array.isArray(next.views.timeline)) {
      status.textContent = "Invalid view snapshot";
      return;
    }
    status.textContent = "Connected";
    if (snapshot?.session === next.session && next.revision <= snapshot.revision) return;
    if (snapshot && snapshot.session !== next.session) selectedSample = undefined;
    snapshot = next;
    render();
  };
  stream.onopen = () => { status.textContent = "Connected"; };
  stream.onerror = () => { status.textContent = "Reconnecting…"; };
  window.addEventListener("resize", () => { if (chart && snapshot) render(); });
})();

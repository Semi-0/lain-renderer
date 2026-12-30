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
    chart: "Value chart", stream: "Time stream", timeline: "Cell timeline",
    dependency: "Recorded dependencies", topology: "Network topology", tree: "Upstream tree",
    value: "Observed value"
  };
  const defaultLayout = [["chart", "stream"], ["timeline", "dependency"], ["topology", "tree"], ["value"]];
  const panels = new Map();
  let snapshot, previousLayout, selectedSample, chart;

  const when = millis => Number.isFinite(millis) ? new Date(millis).toLocaleTimeString() : "—";
  const timelineTime = new Intl.DateTimeFormat(undefined, {
    hour: "numeric", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3
  });
  const tick = frame => frame["logical-time"] == null
    ? (frame["sample-id"] == null ? "Unknown tick" : "Sample " + frame["sample-id"])
    : "Tick " + frame["logical-time"];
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

  function renderTimeline(container, frames, current, lanes) {
    const timeKey = frame => frame["observation-id"] ?? keyOf(frame, 0);
    const latest = new Map(frames.map(({frame}) => [timeKey(frame), frame.observedAt]));
    const columns = Array.from(latest).slice(-16);
    const changed = new Map(frames.map(entry => [JSON.stringify([entry.frame.id, timeKey(entry.frame)]), entry]));
    const previous = container.querySelector(".timeline-scroll");
    const followEnd = !previous || previous.scrollWidth - previous.clientWidth - previous.scrollLeft < 12;
    const focus = container.contains(document.activeElement) && document.activeElement.dataset.sampleId;
    const scroller = element("div", undefined, "timeline-scroll");
    scroller.tabIndex = 0;
    scroller.setAttribute("aria-label", "Shared observation times");
    const table = element("table", undefined, "cell-timeline");
    table.createCaption().textContent = "Cells observed in the same snapshot share a column.";
    const header = table.createTHead().insertRow();
    const cellLabel = element("th", "Cell");
    cellLabel.scope = "col";
    header.append(cellLabel);
    for (const [id, at] of columns) {
      const heading = element("th", Number.isFinite(at) ? timelineTime.format(at) : "—");
      heading.scope = "col";
      heading.title = `Observation ${id}`;
      header.append(heading);
    }
    const body = table.createTBody();
    for (const lane of lanes) {
      const row = body.insertRow();
      row.dataset.cellId = lane.id;
      const label = element("th", lane.label);
      label.scope = "row";
      row.append(label);
      for (const [id] of columns) {
        const item = row.insertCell();
        const change = changed.get(JSON.stringify([lane.id, id]));
        if (!change) {
          item.textContent = "—";
          continue;
        }
        const {key, frame} = change;
        const value = Array.isArray(frame["value-tree"]?.entries) ? frame["value-tree"].kind : frame.value;
        const button = element("button", undefined, "observation");
        button.type = "button";
        button.dataset.sampleId = String(key);
        button.setAttribute("aria-pressed", String(key === current));
        button.append(element("strong", tick(frame)), element("span", String(value)));
        button.addEventListener("click", () => pin(key));
        item.append(button);
      }
    }
    scroller.append(table);
    const snapshotLeft = previous?.scrollLeft ?? 0;
    container.replaceChildren(scroller);
    scroller.scrollLeft = followEnd ? scroller.scrollWidth : snapshotLeft;
    if (focus) Array.from(scroller.querySelectorAll("button")).find(button => button.dataset.sampleId === focus)?.focus({preventScroll: true});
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

  function renderValue(container, frame) {
    const collapsed = new Set(Array.from(container.querySelectorAll("details:not([open])"),
      detail => detail.dataset.path));
    function branch(node, path, key) {
      if (!Array.isArray(node?.entries)) {
        const row = element("div", undefined, "value-leaf");
        if (key !== undefined) row.append(element("strong", key));
        row.append(element("code", node?.text ?? frame.value));
        if (node?.["logical-time"] != null) row.append(element("small", tick(node)));
        const premises = [...new Set((node?.support || []).flatMap(record => record.premises || []))];
        if (premises.length) row.append(element("small", premises.join(", ")));
        return row;
      }
      const details = element("details");
      details.dataset.path = JSON.stringify(path);
      details.open = !collapsed.has(details.dataset.path);
      const count = node.entries.length + (node.truncated ? "+" : "");
      details.append(element("summary", `${key === undefined ? "" : key + " · "}${node.kind} (${count})`));
      const list = element("ul");
      for (const [index, entry] of node.entries.entries()) {
        const item = element("li");
        item.append(branch(entry.value, [...path, [entry.key, index]], entry.key));
        list.append(item);
      }
      if (node.truncated) list.append(element("li", "Additional values omitted"));
      details.append(list);
      return details;
    }
    container.replaceChildren(branch(frame["value-tree"], []));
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
      {orient: "bottom", scale: "x", title: "Logical tick or sample", tickCount: 6, format: "d"},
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

  function numericFields(node, path = [], fields = new Map()) {
    if (Number.isFinite(node?.["numeric-value"])) {
      fields.set(JSON.stringify(path), {label: path.join(" › ") || "Observed value",
        value: node["numeric-value"], tick: node["logical-time"]});
    }
    for (const entry of node?.entries || []) numericFields(entry.value, [...path, entry.key], fields);
    return fields;
  }

  function chartController(container) {
    const field = element("select");
    const picker = element("label", "Numeric field ");
    picker.append(field);
    const surface = element("div", undefined, "chart-surface");
    const caption = element("p", undefined, "chart-note");
    container.replaceChildren(picker, surface, caption);
    if (!window.lainCharts) {
      caption.textContent = "The Vega chart bundle is unavailable.";
      return {update() {}, dispose() {}};
    }
    const view = window.lainCharts.mount(surface, chartSpec);
    view.addEventListener("click", (_, item) => {
      if (item?.datum?.key != null) pin(item.datum.key);
    });
    let disposed = false, drawing = false, pending, series = [], current, fieldsSignature;
    picker.hidden = true;
    function selectSeries() {
      const selectedField = field.value;
      const numeric = series.flatMap(sample => {
        const entry = sample.fields.get(selectedField);
        const observedTick = entry?.tick ?? sample.tick;
        if (!entry || !Number.isFinite(observedTick)) return [];
        return [{key: sample.key, tick: observedTick, value: entry.value,
          label: `${sample.label} · ${entry.label}: ${entry.value}`, selected: sample.key === current}];
      });
      const firstValue = numeric[0]?.value;
      pending = numeric.map(sample => ({...sample, value: sample.value - firstValue}));
      void draw();
    }
    field.addEventListener("change", selectSeries);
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
      update(frames, selected) {
        current = selected;
        const names = new Map();
        series = frames.map(({frame, key}) => {
          const fields = numericFields(frame["value-tree"] ?? frame);
          for (const [id, {label}] of fields) names.set(id, label);
          return {key, tick: frame["logical-time"] ?? frame["sample-id"], fields, label: tick(frame)};
        });
        const signature = JSON.stringify(Array.from(names));
        if (signature !== fieldsSignature) {
          const previous = field.value;
          fieldsSignature = signature;
          field.replaceChildren(...Array.from(names, ([id, label]) => {
            const option = element("option", label);
            option.value = id;
            return option;
          }));
          if (names.has(previous)) field.value = previous;
        }
        picker.hidden = names.size <= 1;
        selectSeries();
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
    const observations = snapshot.views.timeline.filter(frame => typeof frame?.id === "string")
      .map((frame, i) => ({frame, key: keyOf(frame, i)}));
    const pinned = observations.find(item => item.key === selectedSample);
    if (!pinned) selectedSample = undefined;
    const frames = observations.filter(({frame}) => frame.id === (pinned?.frame.id ?? snapshot.cell.id));
    const current = pinned || frames.at(-1) || {frame: snapshot.cell};
    follow.hidden = !pinned;
    const selected = graph.nodes.some(node => node?.id === current.frame.id)
      ? current.frame.id : (graph.selected ?? snapshot.cell.id);
    for (const [kind, container] of panels) {
      switch (kind) {
        case "topology": container.replaceChildren(sectionGraph(graph, selected)); break;
        case "tree": renderTree(container, graph, selected); break;
        case "dependency": renderSupport(container, current.frame); break;
        case "value": renderValue(container, current.frame); break;
        case "chart":
          if (!chart) chart = chartController(container);
          chart.update(frames, current.key);
          break;
        case "stream": renderBlocks(container, frames, current.key, true); break;
        case "timeline": renderTimeline(container, observations, current.key,
          snapshot.views["timeline-lanes"] ?? [snapshot.cell]); break;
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

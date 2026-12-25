import { useEffect, useRef, useState } from "react";
import { backend } from "../native/backend";
import { getState, open, useStore } from "../workspace/store";
import { allDocuments, openWiki } from "./documents";
import { buildGraph, type Graph } from "./links";

interface Point { x: number; y: number; vx: number; vy: number }
const LIMIT = 500;
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

type View = { x: number; y: number; zoom: number };
/** Zoom while the spot under (px, py), measured from the centre, stays put. */
export function zoomAt(v: View, factor: number, px = 0, py = 0): View {
  const zoom = clampZoom(v.zoom * factor);
  const k = zoom / v.zoom;
  return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}

/** One step of a small force layout: nodes repel, links pull, everything drifts to the middle. */
function step(points: Point[], edges: Graph["edges"], degree: number[], heat: number, held: number | null) {
  // Repulsion adds up over every pair, so each pair pushes less in a big graph.
  const repel = 2600 * Math.min(1, 40 / points.length);
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    for (let j = i + 1; j < points.length; j++) {
      const b = points[j];
      const dx = a.x - b.x || 0.1;
      const dy = a.y - b.y || 0.1;
      const force = repel / Math.max(400, dx * dx + dy * dy);
      a.vx += dx * force * 0.05; a.vy += dy * force * 0.05;
      b.vx -= dx * force * 0.05; b.vy -= dy * force * 0.05;
      // Keep dots from sitting on top of each other.
      const near = dx * dx + dy * dy;
      if (near < 576) {
        const push = 0.04 * (1 - near / 576);
        a.vx += dx * push; a.vy += dy * push;
        b.vx -= dx * push; b.vy -= dy * push;
      }
    }
    a.vx -= a.x * 0.004;
    a.vy -= a.y * 0.004;
  }
  for (const [from, to] of edges) {
    const a = points[from];
    const b = points[to];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const pull = (((d - 90) / d) * 0.012) / Math.sqrt(Math.max(1, Math.min(degree[from], degree[to])));
    a.vx += dx * pull; a.vy += dy * pull;
    b.vx -= dx * pull; b.vy -= dy * pull;
  }
  points.forEach((p, i) => {
    if (i !== held) {
      p.x += p.vx * heat;
      p.y += p.vy * heat;
    }
    p.vx *= 0.82;
    p.vy *= 0.82;
  });
}

export function GraphView() {
  const active = useStore((s) => s.active);
  const [graph, setGraph] = useState<(Graph & { hidden: number }) | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const [hover, setHover] = useState<number | null>(null);
  const [, redraw] = useState(0);
  const points = useRef<Point[]>([]);
  const heat = useRef(1);
  const svg = useRef<SVGSVGElement>(null);
  /** Keep the whole graph in frame until the reader pans or zooms. */
  const touched = useRef(false);
  const drag = useRef<{ node: number | null; x: number; y: number; moved: boolean } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  const fit = () => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !points.current.length) return;
    const xs = points.current.map((p) => p.x);
    const ys = points.current.map((p) => p.y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const zoom = clampZoom(Math.min(1.4, (box.width - 80) / (right - left || 1), (box.height - 70) / (bottom - top || 1)));
    setView({ zoom, x: (-(left + right) / 2) * zoom, y: (-(top + bottom) / 2) * zoom });
  };
  /** Screen position relative to the middle of the drawing. */
  const fromCentre = (x: number, y: number) => {
    const box = svg.current!.getBoundingClientRect();
    return [x - box.left - box.width / 2, y - box.top - box.height / 2] as const;
  };
  const zoomBy = (factor: number, x = 0, y = 0) => {
    touched.current = true;
    setView((v) => zoomAt(v, factor, x, y));
  };

  useEffect(() => {
    let live = true;
    (async () => {
      const paths = allDocuments();
      const docs = await Promise.all(
        paths.slice(0, LIMIT).map(async (path) => ({
          path,
          // Open documents may hold text that is not on disk yet.
          text: getState().docs[path]?.text ?? (await backend.readFile(path).then((f) => f.content, () => "")),
        })),
      );
      if (!live) return;
      const built = buildGraph(docs);
      points.current = built.nodes.map((_, i) => {
        const angle = i * 2.4;
        const r = 26 * Math.sqrt(i + 1);
        return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, vx: 0, vy: 0 };
      });
      // Big graphs are settled before they are drawn; animating them would stutter.
      if (built.nodes.length > 120) {
        const degree = built.nodes.map((n) => n.degree);
        for (let i = 0, heat = 1; i < 260; i++, heat *= 0.988) step(points.current, built.edges, degree, heat, null);
      }
      setGraph({ ...built, hidden: Math.max(0, paths.length - LIMIT) });
    })();
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!graph) return;
    let frame = 0;
    const degree = graph.nodes.map((n) => n.degree);
    heat.current = graph.nodes.length > 120 ? 0.03 : 1;
    const tick = () => {
      if (heat.current > 0.02) {
        step(points.current, graph.edges, degree, heat.current, drag.current?.node ?? null);
        heat.current *= 0.99;
        if (!touched.current) fit();
        redraw((n) => n + 1);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [graph]);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // A touchpad pinch arrives as ctrl+wheel with tiny deltas; a mouse notch is about 100.
      const delta = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.012 : 0.0025));
      zoomBy(factor, ...fromCentre(e.clientX, e.clientY));
    };
    // macOS reports a trackpad pinch as gesture events with a running scale.
    let scale = 1;
    const gesture = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      if (e.type === "gesturechange") zoomBy(g.scale / scale, ...fromCentre(g.clientX, g.clientY));
      scale = e.type === "gesturestart" ? 1 : g.scale;
    };
    const keys = (e: Event) => {
      const factor = (e as CustomEvent<number>).detail;
      if (factor) return zoomBy(factor);
      touched.current = false;
      fit();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gesture);
    el.addEventListener("gesturechange", gesture);
    addEventListener("lembar:zoom", keys);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gesture);
      el.removeEventListener("gesturechange", gesture);
      removeEventListener("lembar:zoom", keys);
    };
  }, [graph]);

  const down = (e: React.PointerEvent, node: number | null) => {
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { node, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const before = fingers.current.get(e.pointerId);
    if (before && fingers.current.size === 2) {
      // Two fingers on a touch screen: pinch to zoom.
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)![1];
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag.current) drag.current.moved = true;
      if (was > 0) zoomBy(now / was, ...fromCentre((e.clientX + other.x) / 2, (e.clientY + other.y) / 2));
      return;
    }
    if (before) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    touched.current = true;
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.node === null) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    else {
      const p = points.current[d.node];
      p.x += dx / view.zoom;
      p.y += dy / view.zoom;
      heat.current = Math.max(heat.current, 0.25);
      redraw((n) => n + 1);
    }
  };
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.node === null || !graph) return;
    const node = graph.nodes[d.node];
    if (node.path) void open(node.path);
    else void openWiki(node.label, active ?? "");
  };

  const near = new Set<number>();
  if (hover !== null && graph) {
    near.add(hover);
    for (const [a, b] of graph.edges) {
      if (a === hover) near.add(b);
      if (b === hover) near.add(a);
    }
  }
  const small = (graph?.nodes.length ?? 0) <= 80;
  // Dots and labels keep a readable size on screen however far out the view is.
  // Zooming spreads the dots apart; their own size on screen grows only gently.
  const unit = Math.min(1.8, Math.max(0.65, Math.sqrt(view.zoom))) / view.zoom;
  const textUnit = 1 / view.zoom;
  const box = svg.current?.getBoundingClientRect();
  const onScreen = (p: Point) => !box || (Math.abs(p.x * view.zoom + view.x) < box.width / 2 && Math.abs(p.y * view.zoom + view.y) < box.height / 2);
  const keys = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "+" || e.key === "=") zoomBy(1.3);
    else if (e.key === "-") zoomBy(1 / 1.3);
    else if (e.key === "0") {
      touched.current = false;
      fit();
    }
  };

  return (
    <section className="graph-page" aria-label="Graph">
      {!graph ? (
        <div className="empty">Reading your documents…</div>
      ) : (
        <div className="graph-wrap" onKeyDown={keys}>
        <div className="graph-zoom" role="group" aria-label="Zoom">
          <button className="icon-btn" aria-label="Zoom in" title="Zoom in (Ctrl +)" onClick={() => zoomBy(1.4)}>+</button>
          <button className="icon-btn" aria-label="Zoom out" title="Zoom out (Ctrl -)" onClick={() => zoomBy(1 / 1.4)}>−</button>
          <button className="icon-btn" aria-label="Fit to window" title="Fit to window (Ctrl 0)" onClick={() => { touched.current = false; fit(); }}>⤢</button>
          <output>{Math.round(view.zoom * 100)}%</output>
        </div>
        <svg ref={svg} className={`graph ${small ? "" : "big"}`} tabIndex={0} onPointerDown={(e) => down(e, null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={(e) => zoomBy(1.8, ...fromCentre(e.clientX, e.clientY))} role="img" aria-label="Links between documents">
          <svg x="50%" y="50%" overflow="visible">
            <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
              {graph.edges.map(([a, b]) => (
                <line key={`${a}-${b}`} x1={points.current[a].x} y1={points.current[a].y} x2={points.current[b].x} y2={points.current[b].y}
                  className={hover === a || hover === b ? "lit" : ""} />
              ))}
              {graph.nodes.map((n, i) => {
                const r = (small ? 5 + Math.min(9, n.degree * 1.4) : 3 + Math.min(11, Math.sqrt(n.degree) * 1.6)) * unit;
                // In big graphs, name the hubs first and everything once zoomed in.
                const named = near.has(i) || n.path === active || ((small ? view.zoom > 0.6 : view.zoom > 1.1 || n.degree >= 12) && onScreen(points.current[i]));
                return (
                  <g key={n.id} transform={`translate(${points.current[i].x} ${points.current[i].y})`}
                    className={`node ${n.path ? "" : "missing"} ${n.path === active ? "here" : ""} ${hover !== null && !near.has(i) ? "faded" : ""}`}
                    onPointerDown={(e) => down(e, i)} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                    {/* A generous invisible target: small dots stay easy to click. */}
                    <circle className="hit-area" r={Math.max(r, 11 / view.zoom < 40 ? 11 / view.zoom : 40)} />
                    <circle r={r} />
                    {named && <text y={r + 13 * textUnit} style={{ fontSize: 11.5 * textUnit }}>{n.label}</text>}
                    <title>{n.path ?? `${n.label} (not written yet)`}</title>
                  </g>
                );
              })}
            </g>
          </svg>
        </svg>
        </div>
      )}
      {graph && (
        <div className="graph-note">
          {graph.nodes.filter((n) => n.path).length} documents · {graph.edges.length} links
          {graph.hidden > 0 && ` · ${graph.hidden} more not shown`}
          <span>{graph.edges.length ? "Drag to move, scroll or pinch to zoom, click to open" : "Type [[ in a document to link it to another"}</span>
        </div>
      )}
    </section>
  );
}

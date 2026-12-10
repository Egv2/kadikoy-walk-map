import "@fontsource-variable/anybody/wdth.css";
import { createSliderController, Slider, SliderControl, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import * as React from "react";
import { STOPS, VIEW } from "./stops";
import ink from "./ink.jpg";
import paper from "./paper.jpg";
import "./style.css";

const MIN = 3;
const MAX = 20;
const PACE = 80;
const C = 270;
const ZOOM = 1.45;
const PX = PACE * VIEW.scale * ZOOM;
const RIM_MIN = 74;
const GAP = 9;
const CAP = 15;
const SMALL = 9;
const EDGE = 5;
const KNOB = 23;
const START = -0.36;
const HERE = "KADIKÖY İSKELE";
const up = (s: string) => s.toLocaleUpperCase("tr-TR");

type Stop = (typeof STOPS)[number] & {
    sx: number;
    sy: number;
    r: number;
    phi: number;
    id: string;
};
const SHEET: Stop[] = STOPS.map((s) => {
    const sx = C + (s.x - VIEW.cx) * ZOOM;
    const sy = C + (s.y - VIEW.cy) * ZOOM;
    return { ...s, sx, sy, r: s.d * VIEW.scale * ZOOM, phi: Math.atan2(sx - C, C - sy), id: `${s.name}-${s.d}` };
}).filter((s) => s.sx > -8 && s.sx < 548 && s.sy > -8 && s.sy < 548);

type MapPaths = {
    WATER: string;
    PARKS: string;
    SQUARES: string;
    MINOR: string;
    TERTIARY: string;
    SECONDARY: string;
    PRIMARY: string;
    RAIL: string;
    TRAMWAY: string;
    METRO: string;
    FERRY: string;
};
let mapData: MapPaths | null = null;
let mapRequest: Promise<MapPaths> | null = null;
function useMapPaths() {
    const [paths, setPaths] = React.useState<MapPaths | null>(mapData);
    React.useEffect(() => {
        if (mapData)
            return;
        mapRequest ??= import("./maps/kadikoy.json").then((m) => m.default as MapPaths);
        let live = true;
        mapRequest.then((data) => { mapData = data; if (live)
            setPaths(data); });
        return () => { live = false; };
    }, []);
    return paths;
}

const TAU = Math.PI * 2;
const turn = (a: number) => a - TAU * Math.round(a / TAU);
const at = (r: number, phi: number) => [C + r * Math.sin(phi), C - r * Math.cos(phi)] as const;
const f = (n: number) => n.toFixed(2);
function arc(r: number, from: number, to: number, clockwise: boolean) {
    const [x1, y1] = at(r, from);
    const [x2, y2] = at(r, to);
    const span = clockwise ? to - from : from - to;
    return `M${f(x1)} ${f(y1)}A${f(r)} ${f(r)} 0 ${span > Math.PI ? 1 : 0} ${clockwise ? 1 : 0} ${f(x2)} ${f(y2)}`;
}

const Plate = React.memo(function Plate({ id, paths }: {
    id: string;
    paths: MapPaths | null;
}) {
    return (<svg className={`wc-plate wc-${id}`} viewBox="0 0 540 540" aria-hidden="true">
      <defs>
        <pattern id={`wc-dots-${id}`} width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle cx="1.3" cy="1.3" r="0.72" className="wc-line-fill"/>
        </pattern>
        <pattern id={`wc-rules-${id}`} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
          <rect width="2.4" height="1.05" className="wc-line-fill"/>
        </pattern>
      </defs>
      <rect width="540" height="540" className="wc-ground"/>
      <g transform={`translate(${C} ${C}) scale(${ZOOM}) translate(${-VIEW.cx} ${-VIEW.cy})`}>
        <path d={paths?.WATER ?? ""} fill={`url(#wc-rules-${id})`} fillRule="evenodd"/>
        <path d={paths?.PARKS ?? ""} fill={`url(#wc-dots-${id})`} fillRule="evenodd"/>
        <path d={paths?.SQUARES ?? ""} className="wc-line-fill" fillRule="evenodd"/>
        <path d={paths?.MINOR ?? ""} className="wc-st" strokeWidth={0.75}/>
        <path d={paths?.TERTIARY ?? ""} className="wc-st" strokeWidth={1.7}/>
        <path d={paths?.SECONDARY ?? ""} className="wc-st" strokeWidth={2.9}/>
        <path d={paths?.PRIMARY ?? ""} className="wc-st" strokeWidth={4.6}/>
      </g>
    </svg>);
});

const Lines = React.memo(function Lines({ paths }: {
    paths: MapPaths | null;
}) {
    return (<g transform={`translate(${C} ${C}) scale(${ZOOM}) translate(${-VIEW.cx} ${-VIEW.cy})`}>
      <path d={paths?.FERRY ?? ""} className="wc-ferry"/>
      <path d={paths?.RAIL ?? ""} className="wc-rail"/>
      <path d={paths?.TRAMWAY ?? ""} className="wc-tram-line"/>
      <path d={paths?.METRO ?? ""} className="wc-metro-line"/>
    </g>);
});

function Screen() {
    const paths = useMapPaths();
    const [minutes, setMinutes] = React.useState(12);
    const [controller] = React.useState(() => createSliderController<number>());
    const [dragging, setDragging] = React.useState(false);
    const [fresh, setFresh] = React.useState(false);
    const [near, setNear] = React.useState(false);
    const [widths, setWidths] = React.useState<Record<string, number>>({});
    const [, redraw] = React.useReducer((n: number) => n + 1, 0);
    const root = React.useRef<HTMLDivElement>(null);
    const ruler = React.useRef<SVGGElement>(null);
    const drawn = React.useRef({ r: 12 * PX, phi: START });
    const aim = React.useRef({ r: 12 * PX, phi: START });
    const grip = React.useRef<{
        dr: number;
        dphi: number;
    } | null>(null);
    const loop = React.useRef(0);
    const reach = minutes * PACE;
    const inside = SHEET.filter((s) => s.d <= reach);
    const rail = inside.filter((s) => s.kind === "rail").length;
    const bus = inside.length - rail;
    const farthest = inside[inside.length - 1];
    const reduced = React.useMemo(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches, []);
    const run = React.useCallback(() => {
        if (loop.current)
            return;
        let last = performance.now();
        const step = (now: number) => {
            const k = reduced ? 1 : 1 - Math.exp(-Math.min(now - last, 50) / 42);
            last = now;
            const d = drawn.current;
            const a = aim.current;
            d.r += (a.r - d.r) * k;
            d.phi += turn(a.phi - d.phi) * k;
            const settled = Math.abs(a.r - d.r) < 0.04 && Math.abs(turn(a.phi - d.phi)) < 0.0004;
            if (settled) {
                d.r = a.r;
                d.phi = a.phi;
            }
            redraw();
            loop.current = settled ? 0 : requestAnimationFrame(step);
        };
        loop.current = requestAnimationFrame(step);
    }, [reduced]);
    React.useEffect(() => () => cancelAnimationFrame(loop.current), []);
    React.useEffect(() => {
        aim.current.r = minutes * PX;
        run();
    }, [minutes, run]);
    const first = React.useRef(true);
    React.useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        setFresh(true);
        const t = setTimeout(() => setFresh(false), 1800);
        return () => clearTimeout(t);
    }, [minutes]);
    const strings = { walk: "MAKS. YÜRÜYÜŞ", dist: `DK · ${reach} M`, rail: `${rail} RAYLI`, bus: `${bus} OTOBÜS`, tag: farthest ? `${up(farthest.name)} · ${farthest.d} M` : "" };
    const sizes = { walk: "wc-big", dist: "wc-big", rail: "wc-small", bus: "wc-small", tag: "wc-tag" } as const;
    const key = Object.values(strings).join("|");
    React.useLayoutEffect(() => {
        let live = true;
        const measure = () => {
            if (!live || !ruler.current)
                return;
            const next: Record<string, number> = {};
            for (const t of ruler.current.querySelectorAll("text"))
                next[t.textContent ?? ""] = t.getComputedTextLength();
            setWidths((w) => (Object.keys(next).every((k) => Math.abs((w[k] ?? -1) - next[k]) < 0.01) ? w : { ...w, ...next }));
        };
        measure();
        document.fonts.ready.then(measure);
        return () => {
            live = false;
        };
    }, [key]);
    const where = (e: React.PointerEvent) => {
        const box = root.current!.getBoundingClientRect();
        const x = ((e.clientX - box.left) / box.width) * 540 - C;
        const y = ((e.clientY - box.top) / box.height) * 540 - C;
        return { d: Math.hypot(x, y), phi: Math.atan2(x, -y) };
    };
    const pull = (e: React.PointerEvent) => {
        const g = grip.current;
        const p = where(e);
        if (!g) {
            setNear(Math.abs(p.d - drawn.current.r) <= 12);
            return;
        }
        if (p.d > 8)
            aim.current.phi = turn(p.phi - g.dphi);
        const next = Math.min(MAX, Math.max(MIN, Math.round((p.d - g.dr) / PX)));
        controller.setValue(next, { reason: "drag", event: e.nativeEvent });
        run();
    };
    const press = (e: React.PointerEvent) => {
        if (e.button !== 0)
            return;
        e.preventDefault();
        e.stopPropagation();
        const p = where(e);
        const d = drawn.current;
        const [tx, ty] = at(d.r, d.phi);
        const [px, py] = at(p.d, p.phi);
        const onThumb = Math.hypot(px - tx, py - ty) <= KNOB + 4;
        const onRim = Math.abs(p.d - d.r) <= 14;
        grip.current = { dr: onThumb || onRim ? p.d - d.r : 0, dphi: onThumb ? turn(p.phi - d.phi) : 0 };
        root.current!.setPointerCapture(e.pointerId);
        setDragging(true);
        controller.focus();
        pull(e);
    };
    const release = () => {
        grip.current = null;
        setDragging(false);
    };
    const { r, phi } = drawn.current;
    const upright = Math.cos(phi) >= 0;
    const curve = Math.max(r, RIM_MIN);
    const base = upright ? curve + GAP : curve + GAP + CAP;
    const lead = (KNOB + 8) / base;
    const leadDist = (KNOB + 15) / base;
    const half = Math.PI * 0.94;
    const path = upright ? arc(base, phi - half, phi + half, true) : arc(base, phi + half, phi - half, false);
    const mid = base * half;
    const wWalk = widths[strings.walk] ?? 0;
    const wDist = widths[strings.dist] ?? 0;
    const before = lead + (wWalk + 7) / base;
    const after = leadDist + (wDist + 7) / base;
    const from = upright ? before : after;
    const to = upright ? after : before;
    const clear = arc(curve + (GAP + CAP) / 2 + EDGE, phi - from, phi + to, true);
    const far = phi + Math.PI;
    const farBase = upright ? curve + GAP + SMALL : curve + GAP;
    const wRail = widths[strings.rail] ?? 0;
    const wBus = widths[strings.bus] ?? 0;
    const KEY = 9;
    const SPLIT = 14;
    const total = KEY + 5 + wRail + SPLIT + KEY + 5 + wBus;
    const farPath = upright ? arc(farBase, far + half, far - half, false) : arc(farBase, far - half, far + half, true);
    const s0 = farBase * half - total / 2;
    const along = (s: number) => {
        const a = upright ? far + half - s / farBase : far - half + s / farBase;
        const [x, y] = at(curve + GAP + SMALL / 2, a);
        return { x, y, deg: (a * 180) / Math.PI };
    };
    const k1 = along(s0 + KEY / 2);
    const k2 = along(s0 + KEY + 5 + wRail + SPLIT + KEY / 2);
    const farSpan = (total / 2 + 7) / farBase;
    const farClear = arc(curve + (GAP + SMALL) / 2 + EDGE, far - farSpan, far + farSpan, true);
    const under = (s: Stop) => {
        const m = s.kind === "rail" ? 5.5 : 5.4;
        if (s.r + m <= curve + EDGE)
            return false;
        const slack = m / s.r;
        const a = turn(s.phi - phi);
        if (s.r - m < curve + GAP + CAP + EDGE && a > -from - slack && a < to + slack)
            return true;
        return s.r - m < curve + GAP + SMALL + EDGE && Math.abs(turn(s.phi - far)) < farSpan + slack;
    };
    const tagged = (dragging || fresh) && farthest;
    let tag: React.ReactNode = null;
    if (tagged) {
        const s = farthest;
        const text = `${up(s.name)} · ${s.d} M`;
        const w = widths[text] ?? text.length * 6.6;
        const [tx, ty] = at(r, phi);
        const lettered = (x: number, y: number) => {
            const d = Math.hypot(x - C, y - C);
            const a = Math.atan2(x - C, C - y);
            if (d < curve + EDGE - 3)
                return false;
            if (d < curve + GAP + CAP + EDGE + 3 && turn(a - phi) > -from - 0.03 && turn(a - phi) < to + 0.03)
                return true;
            return d < curve + GAP + SMALL + EDGE + 3 && Math.abs(turn(a - far)) < farSpan + 0.03;
        };
        const cost = ([x0, y0, x1, y1]: number[]) => {
            if (x0 < 7 || x1 > 533 || y0 < 7 || y1 > 533)
                return Infinity;
            const nx = Math.max(x0, Math.min(tx, x1));
            const ny = Math.max(y0, Math.min(ty, y1));
            if (Math.hypot(nx - tx, ny - ty) < KNOB + 8)
                return Infinity;
            let near = Infinity;
            let wide = 0;
            for (let i = 0; i <= 10; i++) {
                for (const y of [y0, y1]) {
                    const x = x0 + ((x1 - x0) * i) / 10;
                    if (lettered(x, y))
                        return Infinity;
                    const d = Math.hypot(x - C, y - C);
                    near = Math.min(near, d);
                    wide = Math.max(wide, d);
                }
            }
            const gapX = Math.max(x0 - s.sx, s.sx - x1, 0);
            const gapY = Math.max(y0 - s.sy, s.sy - y1, 0);
            return Math.hypot(gapX, gapY) + (near < r + 4 && wide > r - 4 ? 60 : 0);
        };
        const side = s.sx < C ? -1 : 1;
        const places: number[][] = [
            side < 0 ? [s.sx - 13 - w, s.sy - 6, s.sx - 13, s.sy + 6] : [s.sx + 13, s.sy - 6, s.sx + 13 + w, s.sy + 6],
            side < 0 ? [s.sx + 13.5, s.sy - 6, s.sx + 13.5 + w, s.sy + 6] : [s.sx - 13.5 - w, s.sy - 6, s.sx - 13.5, s.sy + 6],
        ];
        for (const dy of [18, -18, 32, -32, 46, -46, 60, -60, 74, -74])
            for (const x0 of [s.sx - w / 2, s.sx + 8, s.sx - 8 - w])
                places.push([x0, s.sy + dy - 6, x0 + w, s.sy + dy + 6]);
        let box: number[] | null = null;
        let best = Infinity;
        for (const b of places) {
            const c = cost(b);
            if (c < best) {
                best = c;
                box = b;
            }
        }
        if (box)
            tag = (<text className="wc-tag" x={f(box[0])} y={f(box[1] + 9.7)}>
          {text}
        </text>);
    }
    const vars = { "--r": `${f(r)}px`, "--snap": `${f(minutes * PX)}px` } as React.CSSProperties;
    return (<div ref={root} className="wc" data-screen-ready={paths ? undefined : "false"} data-feed-gesture="" style={vars} data-dragging={dragging || undefined} data-near={near || undefined} onPointerDownCapture={press} onPointerMove={pull} onPointerUp={release} onPointerCancel={release} onPointerLeave={() => setNear(false)}>
      <Plate id="out" paths={paths}/>
      <div className="wc-reach">
        <Plate id="in" paths={paths}/>
      </div>

      <svg className="wc-black" viewBox="0 0 540 540" role="img" aria-label={`Kadıköy İskele'ye ${reach} metre yürüme mesafesinde ${inside.length} durak: ${rail} raylı, ${bus} otobüs`}>
        <Lines paths={paths}/>
        {SHEET.map((s) => under(s) ? null : s.kind === "rail" ? (<rect key={s.id} className="wc-stop" data-in={s.r <= r + 0.5 || undefined} x={s.sx - 5.5} y={s.sy - 5.5} width={11} height={11}/>) : (<circle key={s.id} className="wc-stop" data-in={s.r <= r + 0.5 || undefined} cx={s.sx} cy={s.sy} r={4.4}/>))}
        <circle className="wc-here" cx={C} cy={C} r={5}/>
        <text className="wc-here-name" x={C - 11} y={C + 3.1} data-out={r < 44 || undefined}>
          {HERE}
        </text>

        <g className="wc-north" transform="translate(507 33)">
          <g transform="rotate(-26.5)">
            <path className="wc-north-clear" d="M0 -25 L7.5 -9.5 A12 12 0 1 1 -7.5 -9.5 Z"/>
            <path d="M0 -25 L7.5 -9.5 A12 12 0 1 1 -7.5 -9.5 Z"/>
          </g>
          <text y="4.4">K</text>
        </g>

        <path className="wc-clear" d={clear} style={{ strokeWidth: GAP + CAP }}/>
        <path className="wc-clear" d={farClear} style={{ strokeWidth: GAP + SMALL }}/>
        <circle className="wc-rim" cx={C} cy={C} r={r}/>

        <path id="wc-curve" d={path} fill="none"/>
        <text className="wc-big">
          <textPath href="#wc-curve" startOffset={f(mid - lead * base)} textAnchor="end">
            {strings.walk}
          </textPath>
        </text>
        <text className="wc-big">
          <textPath href="#wc-curve" startOffset={f(mid + leadDist * base)}>
            {strings.dist}
          </textPath>
        </text>

        <path id="wc-far" d={farPath} fill="none"/>
        <rect className="wc-key" x={-4.2} y={-4.2} width={8.4} height={8.4} transform={`translate(${f(k1.x)} ${f(k1.y)}) rotate(${f(k1.deg)})`}/>
        <text className="wc-small">
          <textPath href="#wc-far" startOffset={f(s0 + KEY + 5)}>
            {strings.rail}
          </textPath>
        </text>
        <circle className="wc-key" cx={k2.x} cy={k2.y} r={4.2}/>
        <text className="wc-small">
          <textPath href="#wc-far" startOffset={f(s0 + KEY + 5 + wRail + SPLIT + KEY + 5)}>
            {strings.bus}
          </textPath>
        </text>

        {tag}

        <g ref={ruler} className="wc-ruler" aria-hidden="true">
          {(Object.keys(strings) as (keyof typeof strings)[]).map((k) => (<text key={k} className={sizes[k]}>
              {strings[k]}
            </text>))}
        </g>
      </svg>

      <Slider className="wc-slider" value={minutes} onValueChange={(v) => setMinutes(v as number)} controller={controller} min={MIN} max={MAX} step={1} largeStep={5} format={(v) => `${v} dakika, ${v * PACE} metre`}>
        <SliderControl className="wc-control" style={{ rotate: `${f((phi * 180) / Math.PI - 90)}deg` }}>
          <SliderTrack className="wc-track">
            <SliderThumb className="wc-thumb" aria-label="Durağa en fazla yürüme süresi">
              <span className="wc-knob" style={{ rotate: `${f(90 - (phi * 180) / Math.PI)}deg` }}>
                {minutes}
              </span>
            </SliderThumb>
          </SliderTrack>
        </SliderControl>
      </Slider>

      <img className="wc-thin" src={ink} alt="" draggable={false}/>
      <img className="wc-paper" src={paper} alt="" draggable={false}/>
    </div>);
}

export default Screen;

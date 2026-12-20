import { useId, useRef, useState } from "react";
import { ArrowUpRight, ChartNoAxesCombined, GitBranch, MapPin, Route } from "lucide-react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

type Scene = "flow" | "coverage" | "network";
const SCENES: { id: Scene; label: string; description: string; icon: typeof Route }[] = [
  { id: "flow", label: "出行流向", description: "连接起讫点，读懂片区之间的出行关系。", icon: GitBranch },
  { id: "coverage", label: "站点覆盖", description: "把站点与片区放在一起，查看服务的空间范围。", icon: MapPin },
  { id: "network", label: "路网对比", description: "沿路段展开对比，让交通差异落到具体位置。", icon: ChartNoAxesCombined },
];

// A small, deterministic city model. This is an illustration, never a live result.
const BLOCKS = Array.from({ length: 8 }, (_, col) => Array.from({ length: 6 }, (_, row) => ({
  x: 62 + col * 65, y: 48 + row * 62, w: 38 + (row % 2) * 5, d: 32 + (col % 2) * 9,
  h: 6 + ((col * 7 + row * 11) % 5) * 7,
}))).flat().filter((b) => !(b.x > 255 && b.x < 390 && b.y > 190 && b.y < 310));
const pt = (x: number, y: number, z = 0) => `${(x - y) * .84 + 376},${(x + y) * .34 + 38 - z}`;
const face = (coords: number[][]) => coords.map(([x, y, z]) => pt(x, y, z)).join(" ");
const ROUTES = [
  { x: 89, y: 70, tx: 354, ty: 237, height: 135 },
  { x: 155, y: 312, tx: 354, ty: 237, height: 100 },
  { x: 481, y: 80, tx: 354, ty: 237, height: 150 },
  { x: 543, y: 324, tx: 354, ty: 237, height: 112 },
  { x: 88, y: 373, tx: 354, ty: 237, height: 178 },
];

export default function SpatialScene({ onTemplates }: { onTemplates: () => void }) {
  const [scene, setScene] = useState<Scene>("flow");
  const root = useRef<HTMLElement>(null);
  const instance = useId().replace(/:/g, "");
  const current = SCENES.find((item) => item.id === scene)!;
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(".spatial-scene__model", { opacity: 0, y: 12, duration: .45, ease: "power3.out", clearProps: "all" });
    });
    return () => mm.revert();
  }, { scope: root });

  return (
    <section className="spatial-scene" ref={root} aria-labelledby={`${instance}-title`} data-scene={scene}>
      <div className="spatial-scene__copy">
        <p className="spatial-scene__eyebrow"><span aria-hidden />空间分析，从容展开</p>
        <h1 id={`${instance}-title`}>看见流动，<br />理解城市。</h1>
        <p className="spatial-scene__intro">导入出行数据，在一条工作流中<br className="spatial-scene__break" />完成空间分析、制图与汇报。</p>
        <button type="button" className="spatial-scene__link" onClick={onTemplates}>选择分析模板<ArrowUpRight size={15} aria-hidden /></button>
      </div>
      <figure className="spatial-scene__figure" aria-label={`${current.label}场景示意`}>
        <svg className="spatial-scene__model" viewBox="0 0 790 470" role="img" aria-labelledby={`${instance}-map-title ${instance}-map-desc`}>
          <title id={`${instance}-map-title`}>城市{current.label}示意</title>
          <desc id={`${instance}-map-desc`}>{current.description}图中建筑与分析图形为示意数据。</desc>
          <polygon className="city-model__base-side" points={face([[20, 10, -9], [620, 10, -9], [620, 430, -9], [20, 430, -9]])} />
          <polygon className="city-model__base" points={face([[20, 10, 0], [620, 10, 0], [620, 430, 0], [20, 430, 0]])} />
          <path className="city-model__river" d={`M${pt(35, 278)} C${pt(180, 278)} ${pt(165, 195)} ${pt(313, 201)} S${pt(439, 328)} ${pt(620, 273)}`} />
          <g className="city-model__streets" fill="none">
            {[47, 112, 177, 242, 307, 372, 437, 502, 567].map((x) => <path key={`x${x}`} d={`M${pt(x, 20)} L${pt(x, 420)}`} />)}
            {[35, 97, 159, 221, 283, 345, 407].map((y) => <path key={`y${y}`} d={`M${pt(30, y)} L${pt(610, y)}`} />)}
          </g>
          <g className="city-model__buildings">
            {BLOCKS.map(({ x, y, w, d, h }) => <g key={`${x}-${y}`}>
              <polygon className="city-model__wall-left" points={face([[x, y + d, 0], [x + w, y + d, 0], [x + w, y + d, h], [x, y + d, h]])} />
              <polygon className="city-model__wall-right" points={face([[x + w, y, 0], [x + w, y + d, 0], [x + w, y + d, h], [x + w, y, h]])} />
              <polygon className="city-model__roof" points={face([[x, y, h], [x + w, y, h], [x + w, y + d, h], [x, y + d, h]])} />
            </g>)}
          </g>
          {scene === "flow" && <g className="city-model__analysis city-model__flows" fill="none">
            {ROUTES.map(({ x, y, tx, ty, height }, i) => <g key={i}>
              <path className="city-model__route-under" d={`M${pt(x, y, 3)} Q${pt((x + tx) / 2, (y + ty) / 2, height)} ${pt(tx, ty, 4)}`} />
              <path className="city-model__route" d={`M${pt(x, y, 3)} Q${pt((x + tx) / 2, (y + ty) / 2, height)} ${pt(tx, ty, 4)}`} strokeOpacity={.4 + i * .13} />
              <circle className="city-model__origin" cx={pt(x, y).split(",")[0]} cy={pt(x, y).split(",")[1]} r="3.5" />
            </g>)}
          </g>}
          {scene === "coverage" && <g className="city-model__analysis city-model__coverage">
            {[[155, 132], [354, 237], [501, 346]].map(([x, y]) => <g key={x}>
              <ellipse cx={pt(x, y).split(",")[0]} cy={pt(x, y).split(",")[1]} rx="87" ry="36" />
              <ellipse cx={pt(x, y).split(",")[0]} cy={pt(x, y).split(",")[1]} rx="57" ry="24" />
              <path d={`M${pt(x, y)} v-32`} /><circle cx={pt(x, y, 32).split(",")[0]} cy={pt(x, y, 32).split(",")[1]} r="4" />
            </g>)}
          </g>}
          {scene === "network" && <g className="city-model__analysis city-model__network" fill="none">
            {[112, 242, 372, 502].map((x, i) => <path key={x} d={`M${pt(x, 35, 2)} L${pt(x, 407, 2)}`} strokeOpacity={.4 + i * .2} />)}
            {[97, 221, 345].map((y) => <path key={y} d={`M${pt(47, y, 3)} L${pt(567, y, 3)}`} />)}
          </g>}
          <g className="city-model__hub"><ellipse cx={pt(354, 237).split(",")[0]} cy={pt(354, 237).split(",")[1]} rx="18" ry="7" /><circle cx={pt(354, 237, 5).split(",")[0]} cy={pt(354, 237, 5).split(",")[1]} r="4" /></g>
        </svg>
        <figcaption><span className="spatial-scene__legend"><i aria-hidden />{current.label}</span><span>场景预览 · 示意数据</span></figcaption>
      </figure>
      <div className="spatial-scene__footer">
        <div className="spatial-scene__tabs" role="tablist" aria-label="分析场景" onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const index = SCENES.findIndex((item) => item.id === scene);
          const next = event.key === "Home" ? 0 : event.key === "End" ? SCENES.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + SCENES.length) % SCENES.length;
          setScene(SCENES[next].id);
          event.currentTarget.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
        }}>
          {SCENES.map(({ id, label, icon: Icon }) => <button key={id} id={`${instance}-${id}`} type="button" role="tab" aria-selected={scene === id} aria-controls={`${instance}-description`} tabIndex={scene === id ? 0 : -1} onClick={() => setScene(id)}><Icon size={15} aria-hidden />{label}</button>)}
        </div>
        <p id={`${instance}-description`} role="tabpanel" aria-labelledby={`${instance}-${scene}`}>{current.description}</p>
      </div>
    </section>
  );
}

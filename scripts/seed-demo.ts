import { fileURLToPath } from "node:url";
import path from "node:path";
import type { AnalysisRunDetails } from "../src/shared/contracts.js";
import { createAnalysisTool, type AnalysisRuntimeState } from "../src/server/analysisTool.js";

const workspace = fileURLToPath(new URL("../examples/demo-workspace", import.meta.url));
const runtime: AnalysisRuntimeState = {
  workspace,
  outputRoot: path.join(workspace, ".pi-analysis", "runs"),
  environments: [{ id: "system", name: "Sistema WSL", kind: "system", available: true }],
  selectedEnvironment: "system",
  setSelectedEnvironment() {},
};

const code = String.raw`import csv
import html
import json
import os
import pathlib
import statistics

project = pathlib.Path(os.environ["PI_ANALYSIS_PROJECT_DIR"])
output = pathlib.Path(os.environ["PI_ANALYSIS_OUTPUT_DIR"])
with (project / "data" / "customer_signals.csv").open(newline="", encoding="utf-8") as handle:
    rows = list(csv.DictReader(handle))

for row in rows:
    row["signal_x"] = float(row["signal_x"])
    row["signal_y"] = float(row["signal_y"])
    row["quality"] = float(row["quality"])

cohorts = sorted({row["cohort"] for row in rows})
with (output / "summary.csv").open("w", newline="", encoding="utf-8") as handle:
    writer = csv.DictWriter(handle, fieldnames=["cohort", "samples", "mean_x", "mean_y", "mean_quality"])
    writer.writeheader()
    for cohort in cohorts:
        group = [row for row in rows if row["cohort"] == cohort]
        writer.writerow({
            "cohort": cohort,
            "samples": len(group),
            "mean_x": round(statistics.mean(row["signal_x"] for row in group), 3),
            "mean_y": round(statistics.mean(row["signal_y"] for row in group), 3),
            "mean_quality": round(statistics.mean(row["quality"] for row in group), 3),
        })

colors = {"North": "#8d7cff", "East": "#66d6a4", "West": "#67a6ff"}
width, height = 760, 430
left, right, top, bottom = 70, 30, 38, 64
xmin, xmax, ymin, ymax = 0.8, 6.0, 0.7, 5.9
sx = lambda value: left + (value - xmin) / (xmax - xmin) * (width - left - right)
sy = lambda value: height - bottom - (value - ymin) / (ymax - ymin) * (height - top - bottom)
svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">']
svg += ['<rect width="100%" height="100%" fill="#101218"/>', '<style>text{font-family:Segoe UI,sans-serif;fill:#aab1be}.title{fill:#f1f3f7;font-size:18px;font-weight:700}.axis{stroke:#566071}.grid{stroke:#272d37}.label{font-size:11px}</style>']
svg += ['<text x="24" y="27" class="title">Cohort signal map</text>']
for tick in range(1, 6):
    x, y = sx(tick), sy(tick)
    svg += [f'<line x1="{x:.1f}" y1="{top}" x2="{x:.1f}" y2="{height-bottom}" class="grid"/>', f'<text x="{x:.1f}" y="{height-bottom+22}" text-anchor="middle" class="label">{tick}</text>']
    svg += [f'<line x1="{left}" y1="{y:.1f}" x2="{width-right}" y2="{y:.1f}" class="grid"/>', f'<text x="{left-13}" y="{y+4:.1f}" text-anchor="end" class="label">{tick}</text>']
svg += [f'<line x1="{left}" y1="{height-bottom}" x2="{width-right}" y2="{height-bottom}" class="axis"/>', f'<line x1="{left}" y1="{top}" x2="{left}" y2="{height-bottom}" class="axis"/>']
for row in rows:
    svg.append(f'<circle cx="{sx(row["signal_x"]):.1f}" cy="{sy(row["signal_y"]):.1f}" r="7" fill="{colors[row["cohort"]]}" fill-opacity="0.88" stroke="#f5f6fa" stroke-width="1"><title>{html.escape(row["sample_id"])} · {html.escape(row["cohort"])} · q={row["quality"]:.2f}</title></circle>')
for index, cohort in enumerate(cohorts):
    lx = 510 + index * 78
    svg += [f'<circle cx="{lx}" cy="23" r="5" fill="{colors[cohort]}"/>', f'<text x="{lx+9}" y="27" class="label">{cohort}</text>']
svg += [f'<text x="{(left+width-right)/2}" y="{height-18}" text-anchor="middle" class="label">signal_x</text>', f'<text transform="translate(19 {(top+height-bottom)/2}) rotate(-90)" text-anchor="middle" class="label">signal_y</text>', '</svg>']
(output / "cohort_scatter.svg").write_text("".join(svg), encoding="utf-8")

payload = json.dumps(rows)
interactive = f'''<!doctype html><html><head><meta charset="utf-8"><style>
body{{margin:0;background:#101218;color:#e8ebf1;font-family:Segoe UI,sans-serif}}header{{padding:15px 18px 6px}}h1{{margin:0;font-size:18px}}p{{margin:4px 0;color:#8f97a6;font-size:11px}}canvas{{display:block;width:100%;height:390px}}#tip{{position:fixed;display:none;padding:7px 9px;background:#202530;border:1px solid #596273;font-size:11px;pointer-events:none}}
</style></head><body><header><h1>Interactive cohort signal map</h1><p>Passa sui punti per vedere campione, coorte e qualità.</p></header><canvas id="chart"></canvas><div id="tip"></div><script>
const points={payload}; const colors={{North:'#8d7cff',East:'#66d6a4',West:'#67a6ff'}}; const c=document.querySelector('#chart'),ctx=c.getContext('2d'),tip=document.querySelector('#tip'); let plotted=[];
function draw(){{const d=devicePixelRatio||1;c.width=c.clientWidth*d;c.height=c.clientHeight*d;ctx.scale(d,d);const w=c.clientWidth,h=c.clientHeight,L=58,R=24,T=22,B=46;ctx.strokeStyle='#2b313c';ctx.fillStyle='#8f97a6';ctx.font='11px Segoe UI';for(let i=1;i<=5;i++){{let x=L+(i-.8)/5.2*(w-L-R),y=h-B-(i-.7)/5.2*(h-T-B);ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,h-B);ctx.stroke();ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(w-R,y);ctx.stroke();ctx.fillText(i,x-3,h-B+20);ctx.fillText(i,L-18,y+4)}}plotted=points.map(p=>{{const x=L+(p.signal_x-.8)/5.2*(w-L-R),y=h-B-(p.signal_y-.7)/5.2*(h-T-B);ctx.beginPath();ctx.arc(x,y,7,0,Math.PI*2);ctx.fillStyle=colors[p.cohort];ctx.fill();ctx.strokeStyle='#f5f6fa';ctx.stroke();return{{...p,x,y}}}})}}
c.onmousemove=e=>{{const r=c.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,p=plotted.find(p=>Math.hypot(p.x-x,p.y-y)<11);if(!p){{tip.style.display='none';return}}tip.style.display='block';tip.style.left=e.clientX+12+'px';tip.style.top=e.clientY+12+'px';tip.textContent=p.sample_id+' · '+p.cohort+' · quality '+p.quality}};c.onmouseleave=()=>tip.style.display='none';addEventListener('resize',draw);draw();
</script></body></html>'''
(output / "interactive_scatter.html").write_text(interactive, encoding="utf-8")

{"samples": len(rows), "cohorts": cohorts, "mean_quality": statistics.mean(row["quality"] for row in rows)}
`;

const tool = createAnalysisTool(runtime);
const result = await tool.execute(
  "seed-demo",
  { language: "python", code, title: "Customer signal overview", environment: "system", timeout_seconds: 60 },
  undefined,
  undefined,
  {} as never,
);
const details = result.details as AnalysisRunDetails;
console.log(`Created ${details.artifacts.length} demo artifacts in ${details.runId}`);
for (const artifact of details.artifacts) console.log(`- ${artifact.name}`);

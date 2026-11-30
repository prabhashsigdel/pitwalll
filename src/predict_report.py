"""HTML chart report for src/predict.py: one self-contained file per race.

No external libraries or fonts are required (Titillium Web is used if it is installed or
reachable), so the file opens offline by double-clicking. Light/dark follows the system.
"""

import json
import re
import unicodedata
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

import queries


def _slug(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", ascii_text.lower()).strip("_")


def _team_colours(teams: dict) -> dict[str, str]:
    names = tuple(sorted({t for t in teams.values() if isinstance(t, str)}))
    return queries.team_colors(names, queries.fastf1_team_colors(names))


def _payload(event, sessions, drivers, teams, quali_pos, grid, finish, q, r, q_gap, r_gap,
             p_sc, penalties, sims, rain_quali, rain_race) -> dict:
    colours = _team_colours(teams)
    idx = {d: i for i, d in enumerate(drivers)}

    def dist(arr: np.ndarray, i: int, n: int) -> list[float]:
        return [round(float((arr[:, i] == k).mean()) * 100, 1) for k in range(1, n + 1)]

    n = len(drivers)
    fin_order = list(pd.Series(np.where(finish == 0, n + 1, finish).mean(axis=0), index=drivers)
                     .sort_values().index)
    rows = lambda df, cols: [{c: (round(float(v), 4) if isinstance(v, (float, np.floating)) else v)
                              for c, v in zip(cols, row)} for row in df[cols].itertuples(index=False)]
    return {
        "event": event, "sessions": sessions, "sims": sims, "sc": round(p_sc, 3),
        "rainQ": round(rain_quali, 2), "rainR": round(rain_race, 2),
        "made": datetime.now().strftime("%d %b %Y %H:%M"),
        "penalties": {d: ("back of grid" if v == "back" else f"+{v} places") for d, v in penalties.items()},
        "colours": {d: colours.get(teams.get(d), colours["UNKNOWN"]) for d in drivers},
        "teams": teams,
        "quali": rows(q, ["driver", "gap_s", "pole", "top3", "q3", "exp_grid"]),
        "race": rows(r, ["driver", "pace_gap", "win", "podium", "points", "dnf", "exp_start", "median_pos"]),
        "heat": [{"driver": d, "p": dist(finish, idx[d], n) + [round(float((finish[:, idx[d]] == 0).mean()) * 100, 1)],
                  "start": round(float(grid[:, idx[d]].mean()), 1)} for d in fin_order],
        "pace": [{"driver": d, "q": round(float(q_gap[d]), 3), "r": round(float(r_gap[d]), 3)}
                 for d in r_gap.sort_values().index],
    }


def write_report(out_dir: Path, rnd: int, event: str, sessions: list[str], drivers: list[str], teams: dict,
                 quali_pos: np.ndarray, grid: np.ndarray, finish: np.ndarray, q: pd.DataFrame,
                 r: pd.DataFrame, q_gap: pd.Series, r_gap: pd.Series, p_sc: float, penalties: dict,
                 sims: int, rain_quali: float = 0.0, rain_race: float = 0.0) -> Path:
    """Write outputs/predictions/R<round>_<event>.html and return its path."""
    data = _payload(event, sessions, drivers, teams, quali_pos, grid, finish, q, r, q_gap, r_gap,
                    p_sc, penalties, sims, rain_quali, rain_race)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"R{rnd:02d}_{_slug(event)}.html"
    blob = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    path.write_text(TEMPLATE.replace("__DATA__", blob).replace("__TITLE__", f"{event} prediction"),
                    encoding="utf-8")
    return path


TEMPLATE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Titillium+Web:wght@400;600;700;900&display=swap">
<style>
:root{--bg:#0b0b0f;--surface:#15151e;--inner:#0f0f16;--line:#2a2a35;--text:#f2f2f2;--muted:#9a9aa5;
--accent:#e10600;--accent-text:#ff4a40;--blue:#3987e5;--blue-soft:rgba(57,135,229,.35);--orange:#eb6834;--bad:#ff6b66}
@media (prefers-color-scheme:light){:root{--bg:#f3f3f6;--surface:#fff;--inner:#eeeef2;--line:#d6d6de;--text:#15151e;
--muted:#5e5e6b;--accent-text:#c80500;--blue:#2a78d6;--blue-soft:rgba(42,120,214,.3);--orange:#d95926;--bad:#c42b26}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:"Titillium Web",system-ui,sans-serif;
font-variant-numeric:tabular-nums;line-height:1.45}
main{max-width:1180px;margin:0 auto;padding:32px 16px 64px}
.kick{color:var(--accent-text);font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;margin:40px 0 2px}
h1{font-size:40px;font-weight:900;line-height:1.05;margin:4px 0 8px}h2{font-size:24px;margin:0 0 6px}
.sub{color:var(--muted);font-size:14px;margin:0 0 14px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:20px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:14px 16px}
.lab{color:var(--muted);font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
.big{font-size:28px;font-weight:700;margin-top:4px}.big small{font-size:15px;color:var(--muted);font-weight:600}
.badges{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.badge{border:1px solid var(--line);border-radius:4px;padding:2px 9px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.badge.pen{border-color:var(--accent);color:var(--accent-text)}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:12px 16px;overflow-x:auto}
.legend{display:flex;flex-wrap:wrap;gap:16px;font-size:13px;color:var(--muted);margin:0 0 8px}
.legend span{display:flex;align-items:center;gap:6px}.sw{width:12px;height:12px;border-radius:2px;display:inline-block}
table{border-collapse:collapse;width:100%;min-width:640px}
th{color:var(--muted);font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
td{padding:5px 8px;border-bottom:1px solid var(--line);font-size:14px;vertical-align:middle}
tr:last-child td{border-bottom:none}.r{text-align:right}.mut{color:var(--muted)}
.drv{display:flex;align-items:center;gap:8px;font-weight:700;white-space:nowrap}.strip{width:4px;height:20px;border-radius:2px}
.bar{position:relative;height:16px;background:var(--inner);border-radius:3px;min-width:160px}
.bar i{position:absolute;left:0;top:0;bottom:0;border-radius:3px}
.p1{color:var(--accent-text)}
.hm{display:grid;grid-template-columns:70px repeat(23,minmax(26px,1fr));gap:2px;font-size:11px;min-width:760px}
.hm div{height:24px;border-radius:3px;display:flex;align-items:center;justify-content:center}
.hm .h{color:var(--muted);height:20px}.hm .n{justify-content:flex-start;gap:6px;font-size:13px;font-weight:700}
#tip{min-height:22px;font-size:14px;color:var(--muted);margin-top:10px}
footer{color:var(--muted);font-size:13px;margin-top:40px;border-top:1px solid var(--line);padding-top:14px}
</style></head><body><main>
<p class="kick" id="k"></p><h1 id="t"></h1><p class="sub" id="s"></p><div class="badges" id="b"></div>
<div class="cards" id="cards"></div>

<p class="kick">Qualifying</p><h2>Who takes pole</h2>
<p class="sub">One-lap pace from practice (best soft lap, corrected for track evolution) blended with season form.</p>
<div class="legend"><span><i class="sw" style="background:var(--blue)"></i>Pole</span><span><i class="sw" style="background:var(--blue-soft)"></i>Top 3</span></div>
<div class="panel"><table id="qt"></table></div>

<p class="kick">Race</p><h2>Who wins on Sunday</h2>
<p class="sub">Long-run pace, grid after penalties, safety car chance and each team's retirement rate.</p>
<div class="legend"><span><i class="sw" style="background:var(--blue)"></i>Win</span><span><i class="sw" style="background:var(--blue-soft)"></i>Podium</span></div>
<div class="panel"><table id="rt"></table></div>

<p class="kick">Race</p><h2>Where each driver finishes</h2>
<p class="sub">Share of all simulated races. Darker = more likely. Hover a cell. Sorted by average finish, a retirement counting as last.</p>
<div class="panel"><div class="hm" id="hm"></div><p id="tip">Hover a cell</p></div>

<p class="kick">Pace</p><h2>One lap vs race pace</h2>
<p class="sub">Seconds per lap to the fastest. A square left of the circle = stronger on Sunday than on Saturday.</p>
<div class="legend"><span><svg width="12" height="12"><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--blue)" stroke-width="2"/></svg>Qualifying gap</span>
<span><svg width="12" height="12"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="var(--orange)"/></svg>Race pace gap</span></div>
<div class="panel" id="db"></div>

<footer id="f"></footer>
</main>
<script>
const D=__DATA__;
const $=id=>document.getElementById(id);
const pc=v=>v>0&&v<0.005?'<1%':Math.round(v*100)+'%';
const drv=d=>'<span class="drv"><i class="strip" style="background:'+D.colours[d]+'"></i>'+d+' <span class="mut" style="font-weight:400">'+(D.teams[d]||'')+'</span></span>';
const bars=(a,b)=>'<div class="bar"><i style="width:'+(b*100)+'%;background:var(--blue-soft)"></i><i style="width:'+(a*100)+'%;background:var(--blue)"></i></div>';
$('k').textContent='Prediction · '+D.sessions.join(', ');
$('t').textContent=D.event;
$('s').textContent=D.sims.toLocaleString()+' simulated weekends · made '+D.made;
$('b').innerHTML=Object.entries(D.penalties).map(([d,v])=>'<span class="badge pen">'+d+' '+v+'</span>').join('')
  +'<span class="badge">Rain in qualifying '+Math.round(D.rainQ*100)+'%</span>'
  +'<span class="badge">Rain in the race '+Math.round(D.rainR*100)+'%</span>'
  +'<span class="badge">Safety car chance '+Math.round(D.sc*100)+'%</span>';
const qf=D.quali[0],rf=[...D.race].sort((a,b)=>b.win-a.win)[0];
$('cards').innerHTML=[['Pole favourite',qf.driver,pc(qf.pole)],['Win favourite',rf.driver,pc(rf.win)],
  ['Rain in the race',Math.round(D.rainR*100)+'%','chance it is wet'],['Penalties',Object.keys(D.penalties).length||'None',Object.keys(D.penalties).join(', ')||'grid as qualified']]
  .map(([l,v,s])=>'<div class="card"><div class="lab">'+l+'</div><div class="big">'+v+' <small>'+s+'</small></div></div>').join('');
$('qt').innerHTML='<tr><th>#</th><th>Driver</th><th class="r">Gap</th><th>Pole / top 3</th><th class="r">Pole</th><th class="r">Top 3</th><th class="r">Q3</th></tr>'+
  D.quali.map((x,i)=>'<tr><td class="'+(i?'mut':'p1')+'">'+(i+1)+'</td><td>'+drv(x.driver)+'</td><td class="r">+'+x.gap_s.toFixed(3)+'s</td><td>'+bars(x.pole,x.top3)+
  '</td><td class="r">'+pc(x.pole)+'</td><td class="r">'+pc(x.top3)+'</td><td class="r">'+pc(x.q3)+'</td></tr>').join('');
$('rt').innerHTML='<tr><th>#</th><th>Driver</th><th class="r">Starts</th><th class="r">Pace</th><th>Win / podium</th><th class="r">Win</th><th class="r">Podium</th><th class="r">Points</th><th class="r">DNF</th></tr>'+
  D.race.map((x,i)=>'<tr><td class="'+(i?'mut':'p1')+'">'+(i+1)+'</td><td>'+drv(x.driver)+(D.penalties[x.driver]?' <span class="badge pen" style="margin-left:6px">'+D.penalties[x.driver]+'</span>':'')+
  '</td><td class="r">~P'+Math.round(x.exp_start)+'</td><td class="r">+'+x.pace_gap.toFixed(3)+'s</td><td>'+bars(x.win,x.podium)+'</td><td class="r">'+pc(x.win)+'</td><td class="r">'+pc(x.podium)+
  '</td><td class="r">'+pc(x.points)+'</td><td class="r" style="color:var(--bad)">'+pc(x.dnf)+'</td></tr>').join('');
const n=D.heat.length;let h='<div class="h"></div>';
for(let k=1;k<=n;k++)h+='<div class="h">'+k+'</div>';h+='<div class="h">DNF</div>';
D.heat.forEach((row,i)=>{h+='<div class="n"><i class="strip" style="background:'+D.colours[row.driver]+'"></i>'+row.driver+'</div>';
  row.p.forEach((p,k)=>{const a=Math.min(1,p/45),dnf=k===n;
    const bg=p<0.5?'var(--inner)':(dnf?'rgba(227,73,72,'+(0.15+a*0.7).toFixed(2)+')':'rgba(57,135,229,'+(0.12+a*0.88).toFixed(2)+')');
    h+='<div data-i="'+i+'" data-k="'+k+'" style="background:'+bg+';color:'+(a>0.5?'#fff':'var(--text)')+'">'+(p>=10?Math.round(p):'')+'</div>';});});
$('hm').innerHTML=h;
$('hm').addEventListener('mouseover',e=>{const c=e.target.closest('[data-i]');if(!c)return;const row=D.heat[+c.dataset.i],k=+c.dataset.k,p=row.p[k];
  $('tip').textContent=row.driver+' '+(k===n?'retires':'finishes P'+(k+1))+': '+(p>0&&p<0.5?'<1':Math.round(p))+'%  ·  starts around P'+Math.round(row.start)+(D.penalties[row.driver]?' ('+D.penalties[row.driver]+')':'');});
const W=900,rowH=24,T0=26,L=150,R=20,H=T0+D.pace.length*rowH+8,max=Math.ceil(Math.max(...D.pace.map(x=>Math.max(x.q,x.r)))*2)/2+0.5;
const X=v=>L+(v/max)*(W-L-R);
let s='<svg viewBox="0 0 '+W+' '+H+'" width="100%" style="min-width:600px" role="img" aria-label="Qualifying and race pace gaps per driver">';
for(let t=0;t<=max+1e-9;t+=0.5)s+='<line x1="'+X(t)+'" x2="'+X(t)+'" y1="'+(T0-8)+'" y2="'+(H-4)+'" stroke="var(--line)"/><text x="'+X(t)+'" y="13" text-anchor="middle" font-size="12" fill="var(--muted)">+'+t.toFixed(1)+'s</text>';
D.pace.forEach((x,i)=>{const y=T0+i*rowH+rowH/2;
  s+='<rect x="8" y="'+(y-8)+'" width="4" height="16" rx="1" fill="'+D.colours[x.driver]+'"/><text x="20" y="'+(y+5)+'" font-size="13" font-weight="700" fill="var(--text)">'+x.driver+'</text>'+
  '<text x="60" y="'+(y+5)+'" font-size="12" fill="var(--muted)">'+(D.teams[x.driver]||'').slice(0,13)+'</text>'+
  '<line x1="'+X(Math.min(x.q,x.r))+'" x2="'+X(Math.max(x.q,x.r))+'" y1="'+y+'" y2="'+y+'" stroke="var(--muted)" stroke-width="2" opacity=".6"/>'+
  '<circle cx="'+X(x.q)+'" cy="'+y+'" r="5.5" fill="var(--surface)" stroke="var(--blue)" stroke-width="2"><title>'+x.driver+' qualifying +'+x.q.toFixed(3)+'s</title></circle>'+
  '<rect x="'+(X(x.r)-5.5)+'" y="'+(y-5.5)+'" width="11" height="11" rx="1.5" fill="var(--orange)"><title>'+x.driver+' race pace +'+x.r.toFixed(3)+'s/lap</title></rect>';});
$('db').innerHTML=s+'</svg>';
$('f').textContent='Made by src/predict.py from FastF1 practice data and the 2026 season database. Practice fuel loads and engine modes are unknown; '+
  'a wet session is modelled as far less predictable, with more safety cars and retirements (no per-driver wet skill: too few 2026 wet laps); no strategy or first-lap incidents are modelled. Grid penalties are applied after qualifying.';
</script></body></html>
"""

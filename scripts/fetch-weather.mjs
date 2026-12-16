// 인천 2호선 지상구간 날씨 수집 → site/weather.json (GitHub Pages 배포용), data/weather.json (변경 기록용)
// 자료: 기상청 단기예보 조회서비스(초단기실황·초단기예보·단기예보), 기상청 지상(ASOS) 시간자료, 에어코리아 대기오염정보(시도별 실시간)
import { mkdir, writeFile } from "node:fs/promises";

const RAW_KEY = (process.env.DATA_GO_KR_KEY || "").trim();
if (!RAW_KEY) { console.error("KEY 시크릿이 비어 있습니다."); process.exit(1); }
// 공공데이터포털은 인코딩 키(%포함)와 디코딩 키를 함께 준다. 어느 쪽을 넣어도 동작하게 한다.
const KEY = RAW_KEY.includes("%") ? RAW_KEY : encodeURIComponent(RAW_KEY);
console.log("::add-mask::" + KEY);
const PAGES_URL = process.env.PAGES_URL || "";

// 지상구간 역 좌표: 참고자료/06_노선/선형과소리/공개자료/역위치와높이_검수근거.csv
// 측정소: 에어코리아 측정소 정보(도시대기) 주소를 지도 좌표로 바꿔 구간 중심과의 거리가 가까운 순서
const ZONES = [
  { id: "north", name: "검단오류~왕길", ends: [[37.5949865, 126.6279299], [37.5951775, 126.6423769]], air: ["검단", "원당"] },
  { id: "middle", name: "검암~검바위", ends: [[37.568749, 126.6755711], [37.5612482, 126.6775102]], air: ["연희", "원당", "검단"] },
  { id: "south", name: "인천대공원~운연", ends: [[37.4485494, 126.7528149], [37.4396565, 126.7596323]], air: ["서창", "구월동"] },
];

// 기상청 격자 변환(Lambert 정각원추, 5km 격자) — 기상청 동네예보 활용 안내의 기준값
function toGrid(lat, lon) {
  const RE = 6371.00877, GRID = 5.0, SLAT1 = 30.0, SLAT2 = 60.0, OLON = 126.0, OLAT = 38.0, XO = 43, YO = 136;
  const D = Math.PI / 180, re = RE / GRID;
  const s1 = SLAT1 * D, s2 = SLAT2 * D, olon = OLON * D, olat = OLAT * D;
  let sn = Math.tan(Math.PI * 0.25 + s2 * 0.5) / Math.tan(Math.PI * 0.25 + s1 * 0.5);
  sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + s1 * 0.5);
  sf = (Math.pow(sf, sn) * Math.cos(s1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / Math.pow(ro, sn);
  let ra = Math.tan(Math.PI * 0.25 + lat * D * 0.5);
  ra = (re * sf) / Math.pow(ra, sn);
  let th = lon * D - olon;
  if (th > Math.PI) th -= 2 * Math.PI;
  if (th < -Math.PI) th += 2 * Math.PI;
  th *= sn;
  return { nx: Math.floor(ra * Math.sin(th) + XO + 0.5), ny: Math.floor(ro - ra * Math.cos(th) + YO + 0.5) };
}

const p2 = (n) => String(n).padStart(2, "0");
const KST = (ms = Date.now()) => new Date(ms + 9 * 3600e3); // getUTC* 로 읽으면 한국 시각
const ymd = (d) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}`;
const iso = (date, time) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}+09:00`;

// 발표 시각 후보(최신 → 과거). 아직 자료가 없으면(NO_DATA) 다음 후보로 넘어간다.
function ncstBases() { const out = []; for (let h = 0; h < 3; h++) { const d = KST(Date.now() - h * 3600e3); out.push({ date: ymd(d), time: p2(d.getUTCHours()) + "00" }); } return out; }
function fcstBases() {
  const out = []; let d = KST();
  if (d.getUTCMinutes() < 30) d = KST(Date.now() - 3600e3);
  for (let h = 0; h < 3; h++) { const x = new Date(d.getTime() - h * 3600e3); out.push({ date: ymd(x), time: p2(x.getUTCHours()) + "30" }); }
  return out;
}
function vilageBases() {
  const out = []; const now = KST();
  for (let h = 0; out.length < 3 && h < 30; h++) {
    const x = new Date(now.getTime() - h * 3600e3); const hh = x.getUTCHours();
    if ([2, 5, 8, 11, 14, 17, 20, 23].includes(hh)) out.push({ date: ymd(x), time: p2(hh) + "00" });
  }
  return out;
}

async function getText(url) {
  let last;
  const op = url.match(/\/(\w+)\?/)?.[1] || "weather.json"; // 기록에는 오퍼레이션 이름만 남긴다(키가 든 주소는 남기지 않음)
  for (let i = 0; i < 2; i++) {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
      const t = await r.text();
      console.log(`  ${op} ${r.status} ${((Date.now() - t0) / 1000).toFixed(1)}초 ${t.length}B`);
      if (!r.ok) {
        const why = [...t.matchAll(/"?(errMsg|returnAuthMsg|returnReasonCode)"?\s*[:>]\s*"?([^"<,}]+)/g)].map((m) => m[2].trim()).join(" / ");
        const e = new Error(`HTTP ${r.status} ${why || t.slice(0, 120).replace(/\s+/g, " ")}`);
        if (r.status < 500) { e.final = true; throw e; } // 키·권한 오류는 다시 시도해도 같다
        throw e;
      }
      return t;
    } catch (e) {
      last = e; if (e.final) break;
      const cause = e.cause?.code || e.cause?.message || "";
      if (cause) e.message = `${e.message} (${cause})`;
      console.log(`  ${op} 실패 ${((Date.now() - t0) / 1000).toFixed(1)}초 ${e.name === "TimeoutError" ? "시간 초과" : e.message.slice(0, 120)}`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error(last?.name === "TimeoutError" ? "응답 시간 초과" : last?.message || String(last));
}

function parseGov(text) {
  const s = text.trim();
  if (s.startsWith("<")) {
    const msg = s.match(/<(returnAuthMsg|errMsg|resultMsg)>([^<]*)</)?.[2];
    const code = s.match(/<(returnReasonCode|resultCode)>([^<]*)</)?.[2];
    const e = new Error(`${code || "?"} ${msg || s.slice(0, 120)}`); e.code = code; throw e;
  }
  const j = JSON.parse(s);
  const h = j.response?.header;
  if (!h) throw new Error("응답 형식 이상: " + s.slice(0, 120));
  if (h.resultCode !== "00") { const e = new Error(`${h.resultCode} ${h.resultMsg}`); e.code = h.resultCode; throw e; }
  const items = j.response.body?.items;
  return Array.isArray(items) ? items : items?.item || [];
}

async function kma(op, g, bases, rows) {
  let lastErr;
  for (const b of bases) {
    const u = `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/${op}?serviceKey=${KEY}&pageNo=1&numOfRows=${rows}&dataType=JSON&base_date=${b.date}&base_time=${b.time}&nx=${g.nx}&ny=${g.ny}`;
    try { const items = parseGov(await getText(u)); if (items.length) return { base: b, items }; lastErr = new Error("자료 없음"); }
    catch (e) { lastErr = e; if (e.code !== "03") break; } // 03 = NO_DATA 일 때만 이전 발표분으로
  }
  throw lastErr;
}

const num = (v) => { const n = Number(v); return v === "" || v == null || Number.isNaN(n) ? null : n; };
const PTY = { 0: "없음", 1: "비", 2: "비/눈", 3: "눈", 4: "소나기", 5: "빗방울", 6: "빗방울눈날림", 7: "눈날림" };
const SKY = { 1: "맑음", 3: "구름많음", 4: "흐림" };
// "강수없음" "1mm 미만" "1.0mm" "30.0~50.0mm" "50.0mm 이상" "적설없음" "0.5cm 미만" 등 → 최소·최대
function range(t) {
  if (t == null) return { min: null, max: null, text: null };
  const s = String(t).trim(); const n = (s.match(/\d+(\.\d+)?/g) || []).map(Number);
  if (/없음/.test(s) || s === "0") return { min: 0, max: 0, text: s };
  if (/미만/.test(s) && n.length) return { min: 0, max: n[0], text: s };
  if (/이상/.test(s) && n.length) return { min: n[0], max: null, text: s };
  if (n.length >= 2) return { min: n[0], max: n[1], text: s };
  if (n.length === 1) return { min: n[0], max: n[0], text: s };
  return { min: null, max: null, text: s };
}
// 같은 예보 시각끼리 묶어, 지금 시각 이후 가장 이른 묶음
function earliestSlot(items, fromKey) {
  const slots = {};
  for (const it of items) { const k = it.fcstDate + it.fcstTime; (slots[k] ||= {})[it.category] = it.fcstValue; }
  const keys = Object.keys(slots).sort(); const k = keys.find((x) => x >= fromKey) || keys[0];
  return k ? { key: k, v: slots[k] } : null;
}

async function zoneWeather(z, g) {
  const out = {}; const errs = [];
  const nowHourKey = (() => { const d = KST(); return ymd(d) + p2(d.getUTCHours()) + "00"; })();
  try {
    const { base, items } = await kma("getUltraSrtNcst", g, ncstBases(), 20);
    const v = Object.fromEntries(items.map((i) => [i.category, i.obsrValue]));
    const pty = num(v.PTY);
    out.obs = { time: iso(base.date, base.time), tempC: num(v.T1H), rain1hMm: num(v.RN1), humidity: num(v.REH), windMs: num(v.WSD), windDeg: num(v.VEC), pty, ptyText: PTY[pty] ?? null };
  } catch (e) { errs.push(["obs", "초단기실황: " + e.message]); }
  try {
    const { items } = await kma("getUltraSrtFcst", g, fcstBases(), 60);
    const s = earliestSlot(items, nowHourKey);
    const sky = num(s.v.SKY); const rn = range(s.v.RN1);
    out.sky = { time: iso(s.key.slice(0, 8), s.key.slice(8)), sky, skyText: SKY[sky] ?? null, lightning: num(s.v.LGT), rainMinMm: rn.min, rainMaxMm: rn.max, rainText: rn.text };
  } catch (e) { errs.push(["sky", "초단기예보: " + e.message]); }
  try {
    const { items } = await kma("getVilageFcst", g, vilageBases(), 1000);
    const s = earliestSlot(items, nowHourKey);
    const sn = range(s.v.SNO); const pc = range(s.v.PCP); const pty = num(s.v.PTY);
    out.forecast = { time: iso(s.key.slice(0, 8), s.key.slice(8)), snowMinCm: sn.min, snowMaxCm: sn.max, snowText: sn.text, rainMinMm: pc.min, rainMaxMm: pc.max, rainText: pc.text, pop: num(s.v.POP), pty, ptyText: PTY[pty] ?? null, sky: num(s.v.SKY), tempC: num(s.v.TMP) };
  } catch (e) { errs.push(["forecast", "단기예보: " + e.message]); }
  return { out, errs };
}

async function airAll() {
  const u = `https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getCtprvnRltmMesureDnsty?serviceKey=${KEY}&returnType=json&numOfRows=100&pageNo=1&sidoName=${encodeURIComponent("인천")}&ver=1.3`;
  const items = parseGov(await getText(u));
  return Object.fromEntries(items.map((i) => [i.stationName, i]));
}
function zoneAir(z, all) {
  const pick = (field) => { for (const st of z.air) { const v = num(all[st]?.[field]); if (v != null) return { st, v, t: all[st].dataTime }; } return null; };
  const a = pick("pm10Value"), b = pick("pm25Value");
  if (!a && !b) throw new Error(`측정소 ${z.air.join("·")} 모두 값 없음`);
  return {
    time: (a || b).t ? (a || b).t.replace(" ", "T") + "+09:00" : null,
    pm10: a?.v ?? null, pm10Station: a?.st ?? null, pm10Grade: num(all[a?.st]?.pm10Grade1h),
    pm25: b?.v ?? null, pm25Station: b?.st ?? null, pm25Grade: num(all[b?.st]?.pm25Grade1h),
  };
}

// 기상청 지상(종관, ASOS) 시간자료 — 인천 관측소(112)의 운량·적설·시정 실측
async function asos() {
  let lastErr;
  for (let h = 1; h <= 3; h++) {
    const d = KST(Date.now() - h * 3600e3); const day = ymd(d), hh = p2(d.getUTCHours());
    const u = `https://apis.data.go.kr/1360000/AsosHourlyInfoService/getWthrDataList?serviceKey=${KEY}&pageNo=1&numOfRows=10&dataType=JSON&dataCd=ASOS&dateCd=HR&startDt=${day}&startHh=${hh}&endDt=${day}&endHh=${hh}&stnIds=112`;
    try {
      const items = parseGov(await getText(u)); const it = items[items.length - 1];
      if (!it) { lastErr = new Error("자료 없음"); continue; }
      return {
        station: "인천(112)", time: String(it.tm).replace(" ", "T") + "+09:00",
        cloudTotal: num(it.dc10Tca), cloudLowMid: num(it.dc10LmcsCa), cloudForm: it.clfmAbbrCd || null,
        snowDepthCm: num(it.dsnw), snow3hCm: num(it.hr3Fhsc), visibilityM: num(it.vs) == null ? null : num(it.vs) * 10,
        tempC: num(it.ta), rain1hMm: num(it.rn), humidity: num(it.hm),
      };
    } catch (e) { lastErr = e; if (e.code !== "03") break; }
  }
  throw lastErr;
}

let prev = null;
if (PAGES_URL) { try { prev = JSON.parse(await getText(PAGES_URL)); } catch { /* 첫 배포 전에는 없다 */ } }

const errors = []; let fresh = 0;
// 자료원마다 동시에 요청해 한쪽이 느려도 전체가 길어지지 않게 한다
const grids = ZONES.map((z) => { const mid = [(z.ends[0][0] + z.ends[1][0]) / 2, (z.ends[0][1] + z.ends[1][1]) / 2]; return { mid, g: toGrid(mid[0], mid[1]) }; });
const [airR, asosR, ...zoneR] = await Promise.allSettled([airAll(), asos(), ...ZONES.map((z, i) => zoneWeather(z, grids[i].g))]);
let air = null;
if (airR.status === "fulfilled") air = airR.value; else errors.push({ zone: "*", part: "air", msg: "에어코리아: " + airR.reason.message });
let station = null;
if (asosR.status === "fulfilled") { station = { ...asosR.value, stale: false }; fresh++; }
else { errors.push({ zone: "*", part: "station", msg: "ASOS 시간자료: " + asosR.reason.message }); if (prev?.station) station = { ...prev.station, stale: true }; }

const zones = [];
for (const [i, z] of ZONES.entries()) {
  const { mid, g } = grids[i];
  const { out, errs } = zoneR[i].value;
  for (const [part, msg] of errs) errors.push({ zone: z.id, part, msg });
  if (air) { try { out.air = zoneAir(z, air); } catch (e) { errors.push({ zone: z.id, part: "air", msg: e.message }); } }
  const old = prev?.zones?.find((x) => x.id === z.id);
  for (const part of ["obs", "sky", "forecast", "air"]) {
    if (out[part]) { fresh++; out[part].stale = false; }
    else if (old?.[part]) out[part] = { ...old[part], stale: true }; // 실패하면 직전 값 유지
    else out[part] = null;
  }
  zones.push({ id: z.id, name: z.name, lat: +mid[0].toFixed(5), lon: +mid[1].toFixed(5), nx: g.nx, ny: g.ny, ...out });
}

if (!fresh) { console.error("모든 자료 수집 실패 — 배포하지 않습니다."); for (const e of errors) console.error(`[${e.zone}/${e.part}] ${e.msg}`); process.exit(1); }

const now = KST();
const fetchedAt = `${now.getUTCFullYear()}-${p2(now.getUTCMonth() + 1)}-${p2(now.getUTCDate())}T${p2(now.getUTCHours())}:${p2(now.getUTCMinutes())}:${p2(now.getUTCSeconds())}+09:00`;
const body = { v: 1, source: "기상청 단기예보 조회서비스, 기상청 지상(종관, ASOS) 시간자료, 한국환경공단 에어코리아", station, zones, errors };
await mkdir("site", { recursive: true }); await mkdir("data", { recursive: true });
await writeFile("site/weather.json", JSON.stringify({ fetchedAt, fetchedUnix: Math.floor(Date.now() / 1000), ...body }));
await writeFile("data/weather.json", JSON.stringify(body, null, 1) + "\n"); // 수집 시각을 빼서 값이 바뀔 때만 커밋되게

// 실행 기록·요약
const f = (v, u = "") => (v == null ? "-" : v + u);
const lines = ["| 구간 | 격자 | 실황 시각 | 기온 | 1시간 강수 | 강수형태 | 하늘 | 적설(예보) | PM10 | PM2.5 |", "|---|---|---|---|---|---|---|---|---|---|"];
for (const z of zones) {
  lines.push(`| ${z.name} | ${z.nx},${z.ny} | ${z.obs?.time?.slice(11, 16) ?? "-"}${z.obs?.stale ? " (이전)" : ""} | ${f(z.obs?.tempC, "℃")} | ${f(z.obs?.rain1hMm, "mm")} | ${z.obs?.ptyText ?? "-"} | ${z.sky?.skyText ?? "-"} | ${z.forecast?.snowText ?? "-"} | ${f(z.air?.pm10)} (${z.air?.pm10Station ?? "-"}) | ${f(z.air?.pm25)} (${z.air?.pm25Station ?? "-"}) |`);
}
lines.push("", station ? `인천 관측소 ${station.time?.slice(11, 16) ?? "-"}${station.stale ? " (이전)" : ""}: 전운량 ${f(station.cloudTotal, "/10")}, 중하층운량 ${f(station.cloudLowMid, "/10")}, 적설 ${f(station.snowDepthCm, "cm")}, 시정 ${f(station.visibilityM, "m")}` : "인천 관측소: -");
if (errors.length) { lines.push("", "**오류**"); for (const e of errors) lines.push(`- [${e.zone}/${e.part}] ${e.msg}`); }
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `### 지상구간 날씨 ${fetchedAt}\n\n` + lines.join("\n") + "\n", { flag: "a" });

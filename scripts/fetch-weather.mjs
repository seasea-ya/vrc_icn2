// 인천 2호선 지상구간 날씨 수집 → site/weather.json (GitHub Pages 배포용), data/weather.json (변경 기록용)
// 자료: 기상청 단기예보 조회서비스(초단기실황·초단기예보·단기예보), 에어코리아 대기오염정보(시도별 실시간)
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
  const list = Array.isArray(items) ? items : items?.item || [];
  list.totalCount = num(j.response.body?.totalCount);
  return list;
}

async function kma(op, g, bases, rows) {
  let lastErr;
  for (const b of bases) {
    const u = (page) => `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/${op}?serviceKey=${KEY}&pageNo=${page}&numOfRows=${rows}&dataType=JSON&base_date=${b.date}&base_time=${b.time}&nx=${g.nx}&ny=${g.ny}`;
    try {
      const items = parseGov(await getText(u(1)));
      if (!items.length) { lastErr = new Error("자료 없음"); continue; }
      // 한 쪽에 다 안 들어오면 나머지 쪽도 받는다
      for (let page = 2; items.totalCount > items.length && page <= 5; page++) items.push(...parseGov(await getText(u(page))));
      return { base: b, items };
    }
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
// 같은 예보 시각끼리 모아, 지금 시각 이후 가장 이른 시각의 값들
function earliestSlot(items, fromKey) {
  const slots = {};
  for (const it of items) { const k = it.fcstDate + it.fcstTime; (slots[k] ||= {})[it.category] = it.fcstValue; }
  const keys = Object.keys(slots).sort(); const k = keys.find((x) => x >= fromKey) || keys[0];
  return k ? { key: k, v: slots[k] } : null;
}

// 예보 항목을 예보 시각별로 묶는다: { "202612172100": { TMP: "4", SKY: "3", ... } }
function slotsOf(items) {
  const slots = {};
  for (const it of items) { const k = it.fcstDate + it.fcstTime; (slots[k] ||= {})[it.category] = it.fcstValue; }
  return slots;
}
const unixOf = (date, time) => Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +time.slice(0, 2), +time.slice(2, 4)) / 1000 - 9 * 3600;

async function zoneWeather(z, g) {
  const out = {}; const errs = []; const raw = {};
  const nowHourKey = (() => { const d = KST(); return ymd(d) + p2(d.getUTCHours()) + "00"; })();
  try {
    const { base, items } = await kma("getUltraSrtNcst", g, ncstBases(), 20);
    const v = Object.fromEntries(items.map((i) => [i.category, i.obsrValue]));
    const pty = num(v.PTY);
    out.obs = { time: iso(base.date, base.time), tempC: num(v.T1H), rain1hMm: num(v.RN1), humidity: num(v.REH), windMs: num(v.WSD), windDeg: num(v.VEC), pty, ptyText: PTY[pty] ?? null };
    raw.obs = { key: base.date + base.time, v };
  } catch (e) { errs.push(["obs", "초단기실황: " + e.message]); }
  try {
    const { base, items } = await kma("getUltraSrtFcst", g, fcstBases(), 60);
    const s = earliestSlot(items, nowHourKey);
    const sky = num(s.v.SKY); const rn = range(s.v.RN1);
    out.sky = { time: iso(s.key.slice(0, 8), s.key.slice(8)), sky, skyText: SKY[sky] ?? null, lightning: num(s.v.LGT), rainMinMm: rn.min, rainMaxMm: rn.max, rainText: rn.text };
    raw.ultra = { issued: iso(base.date, base.time), slots: slotsOf(items) };
  } catch (e) { errs.push(["sky", "초단기예보: " + e.message]); }
  try {
    const { base, items } = await kma("getVilageFcst", g, vilageBases(), 1000);
    const s = earliestSlot(items, nowHourKey);
    const sn = range(s.v.SNO); const pc = range(s.v.PCP); const pty = num(s.v.PTY);
    out.forecast = { time: iso(s.key.slice(0, 8), s.key.slice(8)), snowMinCm: sn.min, snowMaxCm: sn.max, snowText: sn.text, rainMinMm: pc.min, rainMaxMm: pc.max, rainText: pc.text, pop: num(s.v.POP), pty, ptyText: PTY[pty] ?? null, sky: num(s.v.SKY), tempC: num(s.v.TMP) };
    raw.vilage = { issued: iso(base.date, base.time), slots: slotsOf(items) };
    console.log(`  ${z.id} 단기예보 ${base.date} ${base.time} 발표, ${items.length}항목 / 예보 시각 ${Object.keys(raw.vilage.slots).length}개`);
  } catch (e) { errs.push(["forecast", "단기예보: " + e.message]); }
  return { out, errs, raw };
}

// 시간별 예보 쌓기 — 직전 배포본의 hourly 위에 이번에 받은 것을 덮어쓴다.
// 덮어쓰는 순서: 단기예보(최대 4일, 3시간마다 발표) → 초단기예보(6시간, 매시) → 초단기실황(지금 시각 관측값)
// 이미 지난 시각은 새 예보에 다시 나오지 않으므로 마지막으로 받은 값(대개 실황)이 남는다.
const KEEP_PAST_H = 24;
function mergeHourly(prevHourly, raw) {
  const map = new Map((prevHourly || []).map((h) => [h.t, h]));
  const put = (key, fields, src, issued, fresh) => {
    const t = iso(key.slice(0, 8), key.slice(8)); const base = fresh ? {} : map.get(t) || {};
    const h = { ...base, t, unix: unixOf(key.slice(0, 8), key.slice(8)) };
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) h[k] = v;
    h.src = src; h.issued = issued;
    map.set(t, h);
  };
  if (raw.vilage) for (const [key, v] of Object.entries(raw.vilage.slots)) {
    if (v.TMP === undefined && v.SKY === undefined) continue; // TMN·TMX만 있는 칸은 일별로 간다
    const pc = range(v.PCP), sn = range(v.SNO);
    const old = map.get(iso(key.slice(0, 8), key.slice(8)));
    if (old && old.src !== "vilage" && old.issued >= raw.vilage.issued) {
      // 이 시각은 더 나중에 나온 초단기예보·실황이 이미 있다. 단기예보에만 있는 값만 채운다.
      old.pop = num(v.POP); old.snowMinCm = sn.min; old.snowMaxCm = sn.max;
      continue;
    }
    put(key, { tempC: num(v.TMP), sky: num(v.SKY), pty: num(v.PTY), pop: num(v.POP), rainMinMm: pc.min, rainMaxMm: pc.max, snowMinCm: sn.min, snowMaxCm: sn.max, humidity: num(v.REH), windMs: num(v.WSD), windDeg: num(v.VEC), lightning: null }, "vilage", raw.vilage.issued, true);
  }
  if (raw.ultra) for (const [key, v] of Object.entries(raw.ultra.slots)) {
    const rn = range(v.RN1);
    put(key, { tempC: num(v.T1H), sky: num(v.SKY), pty: num(v.PTY), rainMinMm: rn.min, rainMaxMm: rn.max, humidity: num(v.REH), windMs: num(v.WSD), windDeg: num(v.VEC), lightning: num(v.LGT) }, "ultra", raw.ultra.issued, false);
  }
  if (raw.obs) {
    const v = raw.obs.v; const rn = num(v.RN1);
    put(raw.obs.key, { tempC: num(v.T1H), pty: num(v.PTY), rainMinMm: rn, rainMaxMm: rn, humidity: num(v.REH), windMs: num(v.WSD), windDeg: num(v.VEC) }, "obs", iso(raw.obs.key.slice(0, 8), raw.obs.key.slice(8)), false);
  }
  const from = Date.now() / 1000 - KEEP_PAST_H * 3600;
  return [...map.values()].filter((h) => h.unix >= from).sort((a, b) => a.unix - b.unix);
}

// 일별: 최저·최고기온(단기예보 TMN·TMX), 미세먼지 예보 등급(에어코리아 대기질 예보통보)
function mergeDaily(prevDaily, raw, airFc) {
  const map = new Map((prevDaily || []).map((d) => [d.date, d]));
  const get = (date) => { if (!map.has(date)) map.set(date, { date }); return map.get(date); };
  if (raw.vilage) for (const [key, v] of Object.entries(raw.vilage.slots)) {
    const date = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
    if (v.TMN !== undefined) { get(date).tminC = num(v.TMN); get(date).tempIssued = raw.vilage.issued; }
    if (v.TMX !== undefined) { get(date).tmaxC = num(v.TMX); get(date).tempIssued = raw.vilage.issued; }
  }
  for (const [date, a] of Object.entries(airFc || {})) Object.assign(get(date), a);
  const today = (() => { const d = KST(Date.now() - 24 * 3600e3); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; })();
  return [...map.values()].filter((d) => d.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function airAll() {
  const u = `https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getCtprvnRltmMesureDnsty?serviceKey=${KEY}&returnType=json&numOfRows=100&pageNo=1&sidoName=${encodeURIComponent("인천")}&ver=1.3`;
  const items = parseGov(await getText(u));
  return Object.fromEntries(items.map((i) => [i.stationName, i]));
}
// 대기질 예보통보(같은 대기오염정보 서비스 안의 오퍼레이션) — 오늘 발표분에서 인천 등급만 뽑는다
const GRADE = { "좋음": 1, "보통": 2, "나쁨": 3, "매우나쁨": 4 };
async function airForecast() {
  const d = KST(); const today = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
  const out = {};
  for (const code of ["PM10", "PM25"]) {
    const u = `https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getMinuDustFrcstDspth?serviceKey=${KEY}&returnType=json&numOfRows=100&pageNo=1&searchDate=${today}&InformCode=${code}`;
    const items = parseGov(await getText(u));
    const latest = {}; // 예보 날짜별 가장 늦은 발표
    for (const it of items) {
      if (it.informCode && it.informCode !== code) continue;
      const g = String(it.informGrade || "").match(/인천\s*:\s*(좋음|보통|나쁨|매우나쁨)/)?.[1];
      if (!g || !it.informData) continue;
      if (!latest[it.informData] || String(it.dataTime) > latest[it.informData].issued) latest[it.informData] = { grade: GRADE[g], issued: String(it.dataTime) };
    }
    console.log(`  예보통보 ${code}: ${items.length}건, 인천 ${Object.entries(latest).map(([k, v]) => `${k}=${v.grade}(${v.issued})`).join(" ") || "없음"}`);
    const key = code === "PM10" ? "pm10" : "pm25";
    for (const [date, v] of Object.entries(latest)) Object.assign(out[date] ||= {}, { [key + "Grade"]: v.grade, [key + "Issued"]: v.issued });
  }
  return out;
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

// 참고: 기상청 지상(종관, ASOS) 시간자료 조회서비스는 "전날 자료까지 제공"(응답 코드 99)이라 실시간 운량에 쓰지 않는다.

let prev = null;
// 캐시를 건너뛰려고 쿼리를 붙인다(Pages는 최대 10분 저장해 두고 내준다)
if (PAGES_URL) { try { prev = JSON.parse(await getText(PAGES_URL + "?t=" + Date.now())); } catch { /* 첫 배포 전에는 없다 */ } }

const errors = []; let fresh = 0;
// 자료원마다 동시에 요청해 한쪽이 느려도 전체가 길어지지 않게 한다
const grids = ZONES.map((z) => { const mid = [(z.ends[0][0] + z.ends[1][0]) / 2, (z.ends[0][1] + z.ends[1][1]) / 2]; return { mid, g: toGrid(mid[0], mid[1]) }; });
const [airR, airFcR, ...zoneR] = await Promise.allSettled([airAll(), airForecast(), ...ZONES.map((z, i) => zoneWeather(z, grids[i].g))]);
let air = null;
if (airR.status === "fulfilled") air = airR.value; else errors.push({ zone: "*", part: "air", msg: "에어코리아: " + airR.reason.message });
let airFc = null;
if (airFcR.status === "fulfilled") { airFc = airFcR.value; fresh++; } else errors.push({ zone: "*", part: "daily", msg: "대기질 예보통보: " + airFcR.reason.message });

const zones = [];
for (const [i, z] of ZONES.entries()) {
  const { mid, g } = grids[i];
  const { out, errs, raw } = zoneR[i].value;
  for (const [part, msg] of errs) errors.push({ zone: z.id, part, msg });
  if (air) { try { out.air = zoneAir(z, air); } catch (e) { errors.push({ zone: z.id, part: "air", msg: e.message }); } }
  const old = prev?.zones?.find((x) => x.id === z.id);
  for (const part of ["obs", "sky", "forecast", "air"]) {
    if (out[part]) { fresh++; out[part].stale = false; }
    else if (old?.[part]) out[part] = { ...old[part], stale: true }; // 실패하면 직전 값 유지
    else out[part] = null;
  }
  const hourly = mergeHourly(old?.hourly, raw);
  const daily = mergeDaily(old?.daily, raw, airFc);
  zones.push({ id: z.id, name: z.name, lat: +mid[0].toFixed(5), lon: +mid[1].toFixed(5), nx: g.nx, ny: g.ny, ...out, hourly, daily });
}

if (!fresh) {
  console.error("모든 자료 수집 실패 — 이번 회차는 배포하지 않고 직전 배포본을 그대로 둡니다.");
  for (const e of errors) console.error(`[${e.zone}/${e.part}] ${e.msg}`);
  // 일시적인 접속 장애로 매번 실패 알림이 가지 않게, 직전 배포본이 3시간 안쪽이면 실패로 표시하지 않는다
  const ageH = prev?.fetchedUnix ? (Date.now() / 1000 - prev.fetchedUnix) / 3600 : Infinity;
  if (ageH < 3 && process.env.GITHUB_OUTPUT) { await writeFile(process.env.GITHUB_OUTPUT, "skip=true\n", { flag: "a" }); process.exit(0); }
  process.exit(1);
}

const now = KST();
const fetchedAt = `${now.getUTCFullYear()}-${p2(now.getUTCMonth() + 1)}-${p2(now.getUTCDate())}T${p2(now.getUTCHours())}:${p2(now.getUTCMinutes())}:${p2(now.getUTCSeconds())}+09:00`;
const body = { v: 2, source: "기상청 단기예보 조회서비스, 한국환경공단 에어코리아", zones, errors };
await mkdir("site", { recursive: true }); await mkdir("data", { recursive: true });
await writeFile("site/weather.json", JSON.stringify({ fetchedAt, fetchedUnix: Math.floor(Date.now() / 1000), ...body }));
// 기록용에는 시간별·일별을 빼서(예보는 자주 바뀜) 현재값이 바뀔 때만 커밋되게
const slim = { ...body, zones: zones.map(({ hourly, daily, ...z }) => z) };
await writeFile("data/weather.json", JSON.stringify(slim, null, 1) + "\n");

// 실행 기록·요약
const f = (v, u = "") => (v == null ? "-" : v + u);
const lines = ["| 구간 | 격자 | 실황 시각 | 기온 | 1시간 강수 | 강수형태 | 하늘 | 적설(예보) | PM10 | PM2.5 |", "|---|---|---|---|---|---|---|---|---|---|"];
for (const z of zones) {
  lines.push(`| ${z.name} | ${z.nx},${z.ny} | ${z.obs?.time?.slice(11, 16) ?? "-"}${z.obs?.stale ? " (이전)" : ""} | ${f(z.obs?.tempC, "℃")} | ${f(z.obs?.rain1hMm, "mm")} | ${z.obs?.ptyText ?? "-"} | ${z.sky?.skyText ?? "-"} | ${z.forecast?.snowText ?? "-"} | ${f(z.air?.pm10)} (${z.air?.pm10Station ?? "-"}) | ${f(z.air?.pm25)} (${z.air?.pm25Station ?? "-"}) |`);
}
for (const z of zones) {
  const h = z.hourly; const n = (s) => h.filter((x) => x.src === s).length;
  lines.push("", `${z.name}: 시간별 ${h.length}칸 (${h[0]?.t.slice(5, 16) ?? "-"} ~ ${h.at(-1)?.t.slice(5, 16) ?? "-"}; 실황 ${n("obs")}·초단기 ${n("ultra")}·단기 ${n("vilage")}), 일별 ${z.daily.map((d) => `${d.date.slice(5)} ${d.tminC ?? "-"}/${d.tmaxC ?? "-"}℃ 먼지${d.pm10Grade ?? "-"}·${d.pm25Grade ?? "-"}`).join(", ")}`);
}
if (errors.length) { lines.push("", "**오류**"); for (const e of errors) lines.push(`- [${e.zone}/${e.part}] ${e.msg}`); }
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `### 지상구간 날씨 ${fetchedAt}\n\n` + lines.join("\n") + "\n", { flag: "a" });

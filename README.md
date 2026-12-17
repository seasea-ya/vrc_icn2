# 인천 2호선 지상구간 날씨 자료 — 읽는 법

VRChat 월드에서 지상구간 날씨를 보여 주기 위한 자료입니다. 10분마다 새로 받아서 아래 주소에 올립니다.

```
https://seasea-ya.github.io/vrc_icn2/weather.json
```

- `*.github.io`는 VRChat이 처음부터 믿는 주소 목록에 들어 있어서, 플레이어가 "Allow Untrusted URLs"를 켜지 않아도 받을 수 있습니다.
- 자료 출처: 기상청 단기예보 조회서비스(초단기실황·초단기예보·단기예보), 한국환경공단 에어코리아(시도별 실시간 측정, 대기질 예보통보).

---

## 1. 언제 바뀌나

| 항목 | 새로 나오는 때 | 이 자료에 들어오는 때 |
|---|---|---|
| 실황(지금 관측값) | 매시 정각 관측, 10분쯤 뒤 공개 | 매시 7·17·27…분 실행 때 |
| 초단기예보(앞으로 6시간) | 매시 30분 발표, 45분쯤 공개 | 같음 |
| 단기예보(앞으로 약 4일) | 02·05·08·11·14·17·20·23시 발표, 10분쯤 뒤 공개 | 같음 |
| 미세먼지 측정값 | 매시 | 같음 |
| 미세먼지 예보 등급 | 하루 몇 차례 발표 | 같음 |

- 페이지는 GitHub가 최대 10분 동안 저장해 두었다가 내주므로, 월드에서 받는 값은 실행 시각보다 최대 10분쯤 늦을 수 있습니다.
- 자료를 받지 못한 항목은 직전 값을 그대로 두고 `stale: true`로 표시합니다.
- 수집이 아예 멈춰도 `hourly`(시간별)에 앞으로 며칠 치 예보가 들어 있습니다. 월드는 지금 시각에 맞는 칸을 골라 쓰면 됩니다(4장).

---

## 2. 전체 모양

```jsonc
{
  "fetchedAt": "2026-12-17T21:26:48+09:00", // 받아 온 시각(한국 시각)
  "fetchedUnix": 1797510408,                // 같은 시각, 1970-01-01 UTC부터 초
  "v": 2,                                    // 자료 모양 판번호
  "source": "기상청 단기예보 조회서비스, 한국환경공단 에어코리아",
  "zones": [ { ... }, { ... }, { ... } ],    // 구간 3개
  "errors": [ { "zone": "north", "part": "air", "msg": "..." } ] // 이번에 못 받은 것. 비어 있으면 모두 정상
}
```

### 구간(`zones[]`)

| `id` | `name` | 기상청 격자 `nx,ny` | 미세먼지 측정소(앞쪽부터 씀) |
|---|---|---|---|
| `north` | 검단오류~왕길 | 54,127 | 검단 → 원당 |
| `middle` | 검암~검바위 | 55,127 | 연희 → 원당 → 검단 |
| `south` | 인천대공원~운연 | 56,124 | 서창 → 구월동 |

`lat`, `lon`은 구간 양 끝 역의 가운데 좌표입니다. 기상청 격자 한 칸은 5km라서 `north`·`middle`은 이웃 칸이고, 실황 값이 같게 나오는 때가 많습니다.

구간 하나의 모양:

```jsonc
{
  "id": "middle", "name": "검암~검바위", "lat": 37.565, "lon": 126.67654, "nx": 55, "ny": 127,
  "obs":      { ... },  // 지금 관측값
  "sky":      { ... },  // 지금 하늘 상태(초단기예보 첫 칸)
  "forecast": { ... },  // 단기예보 첫 칸(적설·강수확률은 여기만 있음)
  "air":      { ... },  // 미세먼지 측정값
  "hourly":   [ ... ],  // 시간별: 지난 24시간 + 앞으로 약 4일
  "daily":    [ ... ]   // 일별: 최저·최고기온, 미세먼지 예보 등급
}
```

---

## 3. 항목 설명

값이 없을 때는 `null`입니다. 숫자는 모두 JSON 숫자(VRChat에서 읽으면 `Double`)입니다.

### `obs` — 지금 관측값(초단기실황)

| 키 | 뜻 | 단위 |
|---|---|---|
| `time` | 관측 시각 | 한국 시각 문자열 |
| `tempC` | 기온 | ℃ |
| `rain1hMm` | 지난 1시간 강수량 | mm |
| `humidity` | 습도 | % |
| `windMs` | 풍속 | m/s |
| `windDeg` | 바람이 불어오는 방향(0=북, 90=동) | 도 |
| `pty`, `ptyText` | 강수 형태(아래 표) | 번호, 글 |
| `stale` | 이번에 못 받아 직전 값을 둔 것이면 `true` | |

### `sky` — 지금 하늘(초단기예보 가장 가까운 시각)

| 키 | 뜻 |
|---|---|
| `time` | 예보 시각 |
| `sky`, `skyText` | 하늘 상태(아래 표) |
| `lightning` | 낙뢰. 0이면 없음, 0보다 크면 있음(기상청 값 그대로) |
| `rainMinMm`, `rainMaxMm`, `rainText` | 그 1시간 예상 강수량 범위(5장) |

### `forecast` — 단기예보 가장 가까운 시각

| 키 | 뜻 |
|---|---|
| `time` | 예보 시각 |
| `tempC` | 기온 ℃ |
| `sky`, `pty`, `ptyText` | 하늘, 강수 형태 |
| `pop` | 강수확률 % |
| `rainMinMm`, `rainMaxMm`, `rainText` | 1시간 강수량 범위 |
| `snowMinCm`, `snowMaxCm`, `snowText` | 1시간 신적설 범위 |

### `air` — 미세먼지 측정값

| 키 | 뜻 |
|---|---|
| `time` | 측정 시각 |
| `pm10`, `pm25` | 미세먼지, 초미세먼지 농도(㎍/㎥) |
| `pm10Station`, `pm25Station` | 값을 가져온 측정소 |
| `pm10Grade`, `pm25Grade` | 1시간 등급(아래 표) |

### 번호표

| `sky` | 뜻 |
|---|---|
| 1 | 맑음 |
| 3 | 구름많음 |
| 4 | 흐림 |

| `pty` | 뜻 |
|---|---|
| 0 | 없음 |
| 1 | 비 |
| 2 | 비/눈 |
| 3 | 눈 |
| 4 | 소나기 (단기예보에만) |
| 5 | 빗방울 (실황·초단기에만) |
| 6 | 빗방울눈날림 (실황·초단기에만) |
| 7 | 눈날림 (실황·초단기에만) |

| 미세먼지 등급 | 뜻 |
|---|---|
| 1 | 좋음 |
| 2 | 보통 |
| 3 | 나쁨 |
| 4 | 매우나쁨 |

### `hourly[]` — 시간별(예보를 미리 받아 쌓아 둔 것)

한 칸이 1시간입니다. 시각 순서로 정렬되어 있습니다.

| 키 | 뜻 |
|---|---|
| `t` | 그 시각(한국 시각 문자열, 정각) |
| `unix` | 같은 시각, 1970-01-01 UTC부터 초. **월드에서는 이것으로 고르는 것이 편합니다** |
| `tempC`, `sky`, `pty`, `humidity`, `windMs`, `windDeg` | 위와 같음 |
| `pop` | 강수확률 % (단기예보 값) |
| `rainMinMm`, `rainMaxMm` | 1시간 강수량 범위 |
| `snowMinCm`, `snowMaxCm` | 1시간 신적설 범위 (단기예보 값) |
| `lightning` | 낙뢰 (초단기예보 범위 안에서만, 그 밖은 `null`) |
| `src` | 이 칸 값이 어디서 왔는지: `obs` 실황 / `ultra` 초단기예보 / `vilage` 단기예보 |
| `issued` | 그 값이 발표·관측된 시각 |

**미리 받아 두고 나중에 바꾸는 방식**

1. 실행할 때마다 직전에 올린 `hourly`를 먼저 불러옵니다.
2. 새로 받은 단기예보로 앞으로 약 4일 칸을 덮어씁니다.
3. 그 위에 초단기예보로 앞으로 6시간 칸을 덮어씁니다(더 정확함).
4. 그 위에 실황으로 지금 시각 칸을 덮어씁니다.
5. 이미 지난 시각은 새 예보에 다시 나오지 않으므로, 마지막으로 받은 값(대개 실황)이 그대로 남습니다.
6. 24시간보다 오래된 칸은 지웁니다.

어떤 시각의 값이 더 늦게 나온 초단기예보나 실황으로 이미 바뀌어 있으면, 그보다 이른 단기예보로 되돌리지 않습니다. 이때는 단기예보에만 있는 강수확률과 적설만 채웁니다.

### `daily[]` — 일별

| 키 | 뜻 |
|---|---|
| `date` | 날짜 `YYYY-MM-DD` |
| `tminC`, `tmaxC` | 최저·최고기온 ℃ (단기예보). 그날 발표분이 지나가면 직전 값이 남거나 비어 있을 수 있음 |
| `tempIssued` | 기온 발표 시각 |
| `pm10Grade`, `pm25Grade` | 인천 미세먼지·초미세먼지 예보 등급(1~4) |
| `pm10Issued`, `pm25Issued` | 예보 발표 시각(에어코리아 글 그대로, 예: `2026-12-17 17시 발표`) |

어제 날짜부터 남깁니다.

---

## 4. 월드에서 고르는 순서(추천)

1. 받은 뒤 `fetchedUnix`와 지금 시각의 차이를 봅니다.
2. **30분 안쪽이면** 지금 값을 씁니다.
   - 기온·강수 형태·습도·바람: `obs`
   - 하늘: `sky.sky` (없으면 `forecast.sky`)
   - 비가 오는지: `obs.pty`가 1 이상이거나 `obs.rain1hMm` > 0
   - 눈 쌓임: `forecast.snowMaxCm`
   - 미세먼지: `air.pm10`, `air.pm25`
3. **30분보다 오래됐으면**(수집이 멈췄거나 받기에 실패) `hourly`에서 `unix <= 지금 < unix + 3600`인 칸을 씁니다.
4. 그 칸도 없으면(4일 넘게 멈춤) 마지막 값을 그대로 두거나 맑음 같은 기본 날씨로 둡니다.
5. 다음 시간과 자연스럽게 섞고 싶으면, 지금 칸과 다음 칸 값을 `(지금 - unix) / 3600` 비율로 섞습니다.

월드 안에서 받기에 실패해도(인터넷 끊김 등), 처음 한 번 받아 둔 `hourly`로 시간이 가는 대로 날씨를 바꿀 수 있습니다.

---

## 5. 강수·적설 범위

기상청은 강수량·적설을 "1mm 미만", "30.0~50.0mm", "50.0mm 이상"처럼 범위 글로 줍니다. 이 자료는 그 글을 숫자 둘로 바꿔 넣습니다.

| 기상청 글 | `Min` | `Max` |
|---|---|---|
| 강수없음 / 적설없음 | 0 | 0 |
| 1mm 미만 | 0 | 1 |
| 1.0mm | 1 | 1 |
| 30.0~50.0mm | 30 | 50 |
| 50.0mm 이상 | 50 | `null` |

비 세기를 하나로 정해야 하면 `Max`(없으면 `Min`)를 쓰면 됩니다. 기상청 글 그대로가 필요하면 `obs`가 아닌 `sky.rainText`, `forecast.rainText`, `forecast.snowText`에 있습니다.

---

## 6. UdonSharp 예시

> 이 예시는 설치된 SDK의 함수 이름(`VRCStringDownloader.LoadUrl`, `OnStringLoadSuccess`, `VRCJson.TryDeserializeFromJson`, `Networking.GetNetworkDateTime`)만 확인했고, ClientSim에서 컴파일·실행해 보지는 않았습니다.

```csharp
using System;
using UdonSharp;
using UnityEngine;
using VRC.SDK3.Data;
using VRC.SDK3.StringLoading;
using VRC.SDKBase;
using VRC.Udon.Common.Interfaces;

public class Line2Weather : UdonSharpBehaviour
{
    // VRCUrl은 실행 중에 만들 수 없어서 인스펙터에 넣어 둔다
    [SerializeField] VRCUrl url; // https://seasea-ya.github.io/vrc_icn2/weather.json
    [SerializeField] string zoneId = "middle"; // north / middle / south

    // 다른 스크립트가 읽어 갈 값
    [NonSerialized] public float tempC, rainMm, snowCm, humidity, windMs, windDeg, pm10, pm25;
    [NonSerialized] public int sky = 1, pty;
    [NonSerialized] public bool usingForecast; // true면 시간별 예보 칸을 쓰는 중

    DataDictionary zone;   // 마지막으로 받은 구간 자료
    double fetchedUnix;

    void Start() { Load(); }

    public void Load()
    {
        VRCStringDownloader.LoadUrl(url, (IUdonEventReceiver)this); // 5초에 한 번까지만 허용
        SendCustomEventDelayedSeconds(nameof(Load), 600f);         // 10분마다 다시
    }

    public override void OnStringLoadSuccess(IVRCStringDownload result)
    {
        if (!VRCJson.TryDeserializeFromJson(result.Result, out DataToken root)) return;
        DataDictionary d = root.DataDictionary;
        fetchedUnix = Num(d, "fetchedUnix", 0);
        DataList zones = d["zones"].DataList;
        for (int i = 0; i < zones.Count; i++)
        {
            DataDictionary z = zones[i].DataDictionary;
            if (z["id"].String == zoneId) { zone = z; break; }
        }
        Apply();
    }

    public override void OnStringLoadError(IVRCStringDownload result)
    {
        Debug.Log($"[날씨] 받기 실패 {result.ErrorCode} {result.Error}");
        Apply(); // 받아 둔 시간별 예보로 계속 진행
    }

    void Apply()
    {
        if (zone == null) return;
        double now = (Networking.GetNetworkDateTime() - new DateTime(1970, 1, 1)).TotalSeconds;

        if (now - fetchedUnix < 1800)
        {
            usingForecast = false;
            DataDictionary obs = Dict(zone, "obs"), sk = Dict(zone, "sky"), fc = Dict(zone, "forecast"), air = Dict(zone, "air");
            tempC = Num(obs, "tempC", tempC);
            rainMm = Num(obs, "rain1hMm", 0);
            humidity = Num(obs, "humidity", humidity);
            windMs = Num(obs, "windMs", windMs);
            windDeg = Num(obs, "windDeg", windDeg);
            pty = (int)Num(obs, "pty", 0);
            sky = (int)Num(sk, "sky", Num(fc, "sky", sky));
            snowCm = Num(fc, "snowMaxCm", 0);
            pm10 = Num(air, "pm10", pm10);
            pm25 = Num(air, "pm25", pm25);
            return;
        }

        // 30분 넘게 새 자료가 없으면 시간별 예보에서 지금 칸을 고른다
        if (!zone.TryGetValue("hourly", TokenType.DataList, out DataToken hv)) return;
        DataList hourly = hv.DataList;
        for (int i = 0; i < hourly.Count; i++)
        {
            DataDictionary h = hourly[i].DataDictionary;
            double t = Num(h, "unix", 0);
            if (now >= t && now < t + 3600)
            {
                usingForecast = true;
                tempC = Num(h, "tempC", tempC);
                rainMm = Num(h, "rainMaxMm", Num(h, "rainMinMm", 0));
                snowCm = Num(h, "snowMaxCm", 0);
                humidity = Num(h, "humidity", humidity);
                windMs = Num(h, "windMs", windMs);
                windDeg = Num(h, "windDeg", windDeg);
                pty = (int)Num(h, "pty", 0);
                sky = (int)Num(h, "sky", sky);
                return;
            }
        }
    }

    static DataDictionary Dict(DataDictionary d, string key)
    {
        if (d != null && d.TryGetValue(key, TokenType.DataDictionary, out DataToken v)) return v.DataDictionary;
        return null;
    }

    // 값이 없거나 null이면 기본값
    static float Num(DataDictionary d, string key, float fallback)
    {
        if (d != null && d.TryGetValue(key, TokenType.Double, out DataToken v)) return (float)v.Double;
        return fallback;
    }
}
```

주의할 점:

- `VRCStringDownloader.LoadUrl`은 월드 전체에서 5초에 한 번까지만 됩니다. 날씨는 10분 간격이면 충분합니다.
- 자료가 약 65KB라서 받는 시간과 읽는 시간은 짧지만, 월드에 들어오는 사람마다 따로 받습니다. 모두가 같은 날씨를 보게 하려면 소유자 한 명이 받은 값을 동기화 변수로 나누는 방법도 있습니다.
- `fetchedUnix`·`unix`는 UTC 기준이라 시간대 변환 없이 `Networking.GetNetworkDateTime()`과 바로 비교하면 됩니다.

---

## 7. 수집기 관리

| 파일 | 하는 일 |
|---|---|
| `scripts/fetch-weather.mjs` | 기상청·에어코리아에서 받아 `site/weather.json`(배포용)과 `data/weather.json`(기록용, 시간별·일별 제외)을 만듦 |
| `.github/workflows/weather.yml` | 수집 → 기록 커밋 → Pages 배포, 그리고 다음 10분 자리에 자기 자신을 다시 실행 |

- 저장소 시크릿 `KEY`: 공공데이터포털 인증키(일반 인증키). 기상청 단기예보 조회서비스와 에어코리아 대기오염정보 두 가지 활용신청이 모두 승인된 키여야 합니다.
- GitHub 예약 실행(cron)이 이 저장소에서 오지 않아서, 실행이 끝날 때마다 다음 실행을 스스로 부르는 방식으로 이어 갑니다.
  - **멈추기:** Actions 화면에서 지금 돌고 있는 실행을 취소합니다.
  - **다시 시작:** Actions → 지상구간 날씨 갱신 → Run workflow.
  - GitHub 쪽 장애로 이어지던 실행이 끊기면 저절로 다시 시작되지 않습니다. `fetchedAt`이 30분 넘게 멈춰 있으면 위처럼 다시 시작해 주세요.
- 페이지 올리기는 가끔 GitHub 쪽에서 "방금 올린 페이지 파일을 못 찾음"으로 실패합니다. 이때는 30초 기다렸다가 한 번 더 올립니다.

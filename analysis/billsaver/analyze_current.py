#!/usr/bin/env python3
"""빌세이버 전류 데이터 분석.

iot_current_readings(전류 A, 측정 시각)를 읽어 측정 현황, 전류 통계, 추정 전력량·요금,
사용/대기 시간, 시간대별 패턴, 이상값, 데이터 끊김을 보고한다.

- 표준 라이브러리만 쓴다. DB는 서버에 설치된 mariadb 클라이언트로 읽기 전용으로 읽는다.
- DB 접속 정보는 backend/.env 에서 읽고, 화면이나 로그에 출력하지 않는다.
- 전압과 역률은 측정하지 않으므로 전력량·요금은 --voltage, --pf, --rate 가정값으로 계산한 추정치다.

사용 예:
  python3 analysis/billsaver/analyze_current.py               # 최근 30일
  python3 analysis/billsaver/analyze_current.py --days 7 --rate 180
  python3 analysis/billsaver/analyze_current.py --json         # 기계가 읽을 JSON
  python3 analysis/billsaver/analyze_current.py --csv out.csv  # 읽은 데이터를 CSV로 저장
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import statistics
import subprocess
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
HERE = Path(__file__).resolve().parent
DEFAULT_ENV = HERE.parent.parent / "backend" / ".env"
SERVER_KEEP_DAYS = 90  # backend/src/iotCurrent.js: 서버가 보관하는 기간 (IOT_HISTORY_DAYS 기본값)


@dataclass(frozen=True)
class Reading:
    ts: datetime  # timezone-aware UTC
    amps: float


@dataclass
class Config:
    voltage: float = 220.0
    pf: float = 1.0
    rate: float = 150.0  # 원/kWh, 가정값
    idle_a: float = 0.5
    z: float = 3.5
    max_a: float = 16.0
    gap_factor: float = 5.0
    min_gap_s: float = 120.0
    stale_hours: float = 1.0


# ---------------------------------------------------------------- DB

def load_env(path: Path) -> dict[str, str]:
    """KEY=VALUE 형식의 .env 를 읽는다. 주석과 빈 줄은 건너뛴다."""
    env: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        env[key.strip()] = value
    return env


def sql_datetime(dt: datetime) -> str:
    """UTC 'YYYY-MM-DD HH:MM:SS' 문자열. 프로그램이 만든 datetime 만 SQL에 들어간다."""
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def fetch_readings(env: dict[str, str], start: datetime, end: datetime) -> list[Reading]:
    """measured_at 이 [start, end) 인 측정값을 읽기 전용 트랜잭션으로 읽는다."""
    sql = (
        "START TRANSACTION READ ONLY; "
        "SELECT DATE_FORMAT(measured_at, '%Y-%m-%d %H:%i:%s.%f'), current_a FROM iot_current_readings "
        f"WHERE measured_at >= '{sql_datetime(start)}' AND measured_at < '{sql_datetime(end)}' "
        "ORDER BY measured_at, id; COMMIT;"
    )
    cmd = [
        "mariadb",
        "--batch",
        "--raw",
        "--skip-column-names",
        "-h", env.get("DB_HOST", "127.0.0.1"),
        "-P", env.get("DB_PORT", "3306"),
        "-u", env.get("DB_USER", ""),
        env.get("DB_NAME", ""),
        "-e", sql,
    ]
    # 비밀번호는 명령줄이 아니라 환경변수로 넘겨 ps 등에 보이지 않게 한다.
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        env={**os.environ, "MYSQL_PWD": env.get("DB_PASSWORD", "")},
        timeout=60,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"DB 조회 실패: {proc.stderr.strip()[:300]}")
    return parse_rows(proc.stdout)


def parse_rows(text: str) -> list[Reading]:
    readings = []
    for line in text.splitlines():
        parts = line.split("\t")
        if len(parts) != 2:
            continue
        ts = datetime.strptime(parts[0], "%Y-%m-%d %H:%M:%S.%f").replace(tzinfo=timezone.utc)
        readings.append(Reading(ts, float(parts[1])))
    return readings


# ---------------------------------------------------------------- 분석

def percentile(values: list[float], p: float) -> float:
    """선형 보간 백분위수 (p: 0~100)."""
    s = sorted(values)
    if len(s) == 1:
        return s[0]
    k = (len(s) - 1) * p / 100
    lo = int(k)
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


def kst(dt: datetime) -> datetime:
    return dt.astimezone(KST)


def segments(readings: list[Reading], cfg: Config) -> tuple[list[tuple[Reading, Reading]], list[dict], float]:
    """이웃한 두 측정값 쌍을 '이어진 구간'과 '끊긴 구간'으로 나눈다.

    측정 간격의 중앙값 × gap_factor (최소 min_gap_s) 보다 길게 비면 끊긴 것으로 보고,
    그 사이는 전력량 계산에 넣지 않는다.
    """
    if len(readings) < 2:
        return [], [], 0.0
    deltas = [(b.ts - a.ts).total_seconds() for a, b in zip(readings, readings[1:])]
    positive = [d for d in deltas if d > 0]
    median_dt = statistics.median(positive) if positive else 0.0
    limit = max(median_dt * cfg.gap_factor, cfg.min_gap_s)
    linked, gaps = [], []
    for (a, b), d in zip(zip(readings, readings[1:]), deltas):
        if d <= 0:
            continue
        if d > limit:
            gaps.append({"start": a.ts, "end": b.ts, "seconds": d})
        else:
            linked.append((a, b))
    return linked, gaps, median_dt


def split_by_hour(a: Reading, b: Reading) -> list[tuple[datetime, float, float]]:
    """a~b 구간을 한국 시간 정시 경계로 잘라 (구간 시작, 초, 평균 전류) 목록으로 돌려준다.

    구간 안의 전류는 a와 b 사이를 직선으로 이은 것으로 본다(사다리꼴).
    """
    total = (b.ts - a.ts).total_seconds()
    out = []
    t = a.ts
    while t < b.ts:
        hour_end = kst(t).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        nxt = min(b.ts, hour_end.astimezone(timezone.utc))
        f0 = (t - a.ts).total_seconds() / total
        f1 = (nxt - a.ts).total_seconds() / total
        amps0 = a.amps + (b.amps - a.amps) * f0
        amps1 = a.amps + (b.amps - a.amps) * f1
        out.append((t, (nxt - t).total_seconds(), (amps0 + amps1) / 2))
        t = nxt
    return out


def analyze(readings: list[Reading], cfg: Config, now: datetime | None = None, range_days: float | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    result: dict = {"count": len(readings), "assumptions": {
        "voltage_v": cfg.voltage, "power_factor": cfg.pf, "rate_won_per_kwh": cfg.rate, "idle_threshold_a": cfg.idle_a,
    }, "warnings": []}
    if range_days and range_days > SERVER_KEEP_DAYS:
        result["warnings"].append(f"서버는 최근 {SERVER_KEEP_DAYS}일치만 보관하므로 그 이전 데이터는 없습니다.")
    if not readings:
        result["warnings"].append("이 기간에 측정값이 없습니다.")
        return result

    amps = [r.amps for r in readings]
    first, last = readings[0].ts, readings[-1].ts
    result["first"] = kst(first).isoformat(timespec="seconds")
    result["last"] = kst(last).isoformat(timespec="seconds")
    result["span_hours"] = round((last - first).total_seconds() / 3600, 3)
    result["stats"] = {
        "min_a": round(min(amps), 3),
        "mean_a": round(statistics.fmean(amps), 3),
        "median_a": round(statistics.median(amps), 3),
        "p95_a": round(percentile(amps, 95), 3),
        "max_a": round(max(amps), 3),
    }

    stale_h = (now - last).total_seconds() / 3600
    result["hours_since_last"] = round(stale_h, 1)
    if stale_h > cfg.stale_hours:
        days = stale_h / 24
        result["warnings"].append(
            f"마지막 측정이 {days:.1f}일 전입니다. 라즈베리파이 전송이나 IoT Rule을 확인하세요."
            if days >= 1 else f"마지막 측정이 {stale_h:.1f}시간 전입니다."
        )

    linked, gaps, median_dt = segments(readings, cfg)
    result["median_interval_s"] = round(median_dt, 1)
    result["gaps"] = [
        {"start": kst(g["start"]).isoformat(timespec="seconds"), "end": kst(g["end"]).isoformat(timespec="seconds"),
         "minutes": round(g["seconds"] / 60, 1)}
        for g in sorted(gaps, key=lambda g: -g["seconds"])[:10]
    ]
    result["gap_count"] = len(gaps)

    # 이어진 구간만 시간 가중으로 적분한다.
    measured_s = 0.0
    amp_seconds = 0.0
    active_s = 0.0
    hourly: dict[int, list[float]] = {}
    daily: dict[str, list[float]] = {}
    for a, b in linked:
        for start, seconds, mean_amps in split_by_hour(a, b):
            measured_s += seconds
            amp_seconds += mean_amps * seconds
            if mean_amps >= cfg.idle_a:
                active_s += seconds
            local = kst(start)
            h = hourly.setdefault(local.hour, [0.0, 0.0])
            h[0] += seconds
            h[1] += mean_amps * seconds
            d = daily.setdefault(local.date().isoformat(), [0.0, 0.0])
            d[0] += seconds
            d[1] += mean_amps * seconds

    kw_per_amp = cfg.voltage * cfg.pf / 1000
    kwh = amp_seconds / 3600 * kw_per_amp
    measured_h = measured_s / 3600
    span_s = (last - first).total_seconds()
    result["measured_hours"] = round(measured_h, 3)
    result["coverage_pct"] = round(measured_s / span_s * 100, 1) if span_s > 0 else None
    result["energy"] = {
        "kwh": round(kwh, 4),
        "cost_won": round(kwh * cfg.rate, 1),
        "time_weighted_mean_a": round(amp_seconds / measured_s, 3) if measured_s else None,
        "mean_kw": round(amp_seconds / measured_s * kw_per_amp, 3) if measured_s else None,
    }
    if measured_h > 0:
        per_day = kwh / measured_h * 24
        result["projection"] = {
            "kwh_per_day": round(per_day, 3),
            "kwh_per_month": round(per_day * 30, 1),
            "won_per_month": round(per_day * 30 * cfg.rate),
            "basis_hours": round(measured_h, 2),
        }
        if measured_h < 24:
            result["warnings"].append(
                f"측정된 시간이 {measured_h:.1f}시간뿐이라 하루·한 달 환산은 참고용입니다."
            )
    result["usage"] = {
        "active_hours": round(active_s / 3600, 3),
        "idle_hours": round((measured_s - active_s) / 3600, 3),
        "active_pct": round(active_s / measured_s * 100, 1) if measured_s else None,
        "switches": sum(
            1 for a, b in zip(readings, readings[1:]) if (a.amps >= cfg.idle_a) != (b.amps >= cfg.idle_a)
        ),
    }
    result["hourly"] = [
        {"hour": h, "minutes": round(v[0] / 60, 1), "mean_a": round(v[1] / v[0], 3)}
        for h, v in sorted(hourly.items()) if v[0] > 0
    ]
    result["daily"] = [
        {"date": d, "hours": round(v[0] / 3600, 2), "kwh": round(v[1] / 3600 * kw_per_amp, 4)}
        for d, v in sorted(daily.items()) if v[0] > 0
    ]

    # 이상값: 중앙값에서 MAD 기준으로 크게 벗어난 값, 그리고 정격 전류 초과.
    med = statistics.median(amps)
    mad = statistics.median([abs(x - med) for x in amps])
    anomalies = []
    for r in readings:
        reasons = []
        if mad > 0:
            score = abs(r.amps - med) / (1.4826 * mad)
            if score > cfg.z:
                reasons.append(f"평소보다 크게 벗어남 (점수 {score:.1f})")
        if r.amps > cfg.max_a:
            reasons.append(f"{cfg.max_a:g}A 초과")
        if reasons:
            anomalies.append({"time": kst(r.ts).isoformat(timespec="seconds"), "amps": r.amps, "reason": ", ".join(reasons)})
    result["anomalies"] = anomalies[:20]
    result["anomaly_count"] = len(anomalies)
    return result


# ---------------------------------------------------------------- 출력

def fmt_time(iso: str) -> str:
    return datetime.fromisoformat(iso).strftime("%Y-%m-%d %H:%M:%S")


def bar(value: float, top: float, width: int = 24) -> str:
    n = 0 if top <= 0 else round(value / top * width)
    return "█" * n


def format_report(r: dict) -> str:
    a = r["assumptions"]
    lines = ["빌세이버 전류 분석", "=" * 40]
    if not r["count"]:
        lines += [*r["warnings"]]
        return "\n".join(lines)

    s = r["stats"]
    lines += [
        f"기간      {fmt_time(r['first'])} ~ {fmt_time(r['last'])} (한국 시간)",
        f"측정      {r['count']}건, 보통 {r['median_interval_s']}초 간격, 끊김 {r['gap_count']}번"
        + (f", 기간 대비 측정 {r['coverage_pct']}%" if r.get("coverage_pct") is not None else ""),
        "",
        "전류 (A)",
        f"  최소 {s['min_a']}  평균 {s['mean_a']}  중앙값 {s['median_a']}  상위 5% {s['p95_a']}  최대 {s['max_a']}",
    ]
    e = r.get("energy")
    if e and r.get("measured_hours"):
        lines += [
            "",
            f"전력량 추정 (가정: {a['voltage_v']:g}V, 역률 {a['power_factor']:g}, {a['rate_won_per_kwh']:g}원/kWh)",
            f"  측정된 {r['measured_hours']:.2f}시간 동안 {e['kwh']:.3f} kWh, 약 {e['cost_won']:,.0f}원",
            f"  평균 {e['time_weighted_mean_a']} A = 약 {e['mean_kw']} kW",
        ]
        p = r.get("projection")
        if p:
            lines.append(
                f"  이대로 하루 종일 쓰면 하루 {p['kwh_per_day']} kWh, 한 달 {p['kwh_per_month']} kWh, 약 {p['won_per_month']:,}원"
            )
        u = r["usage"]
        lines += [
            "",
            f"사용/대기 ({a['idle_threshold_a']:g}A 이상을 사용 중으로 봄)",
            f"  사용 {u['active_hours']:.2f}시간 ({u['active_pct']}%), 대기 {u['idle_hours']:.2f}시간, 켜짐/꺼짐 전환 {u['switches']}번",
        ]
    if r.get("hourly"):
        top = max(h["mean_a"] for h in r["hourly"])
        lines += ["", "시간대별 평균 전류 (한국 시간)"]
        for h in r["hourly"]:
            lines.append(f"  {h['hour']:02d}시  {h['mean_a']:6.2f} A  {bar(h['mean_a'], top)}  ({h['minutes']:.0f}분 측정)")
    if len(r.get("daily", [])) > 1:
        lines += ["", "날짜별"]
        for d in r["daily"]:
            lines.append(f"  {d['date']}  {d['kwh']:.3f} kWh  ({d['hours']:.1f}시간 측정)")
    if r.get("gaps"):
        lines += ["", "긴 끊김 (상위 10개)"]
        for g in r["gaps"]:
            lines.append(f"  {fmt_time(g['start'])} ~ {fmt_time(g['end'])}  {g['minutes']:.0f}분")
    lines += ["", f"이상값 {r.get('anomaly_count', 0)}건"]
    for an in r.get("anomalies", [])[:10]:
        lines.append(f"  {fmt_time(an['time'])}  {an['amps']} A  {an['reason']}")
    if r["warnings"]:
        lines += ["", "주의"] + [f"  - {w}" for w in r["warnings"]]
    return "\n".join(lines)


def write_csv(path: Path, readings: list[Reading]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["measured_at_kst", "current_a"])
        for r in readings:
            w.writerow([kst(r.ts).isoformat(timespec="milliseconds"), r.amps])


# ---------------------------------------------------------------- CLI

def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="빌세이버 전류 데이터 분석 (DB 읽기 전용)")
    p.add_argument("--env", type=Path, default=DEFAULT_ENV, help="DB 접속 정보가 있는 .env 경로")
    p.add_argument("--days", type=float, default=30, help="최근 며칠을 볼지 (기본 30)")
    p.add_argument("--from", dest="date_from", type=date.fromisoformat, help="시작 날짜 YYYY-MM-DD (한국 시간)")
    p.add_argument("--to", dest="date_to", type=date.fromisoformat, help="끝 날짜 YYYY-MM-DD, 그날 포함 (한국 시간)")
    p.add_argument("--voltage", type=float, default=220.0, help="전압 가정값 V (기본 220)")
    p.add_argument("--pf", type=float, default=1.0, help="역률 가정값 0~1 (기본 1.0)")
    p.add_argument("--rate", type=float, default=150.0, help="전기요금 단가 가정값 원/kWh (기본 150)")
    p.add_argument("--idle-a", type=float, default=0.5, help="이 값 미만이면 대기로 봄 A (기본 0.5)")
    p.add_argument("--max-a", type=float, default=16.0, help="이 값을 넘으면 경고 A (기본 16)")
    p.add_argument("--json", action="store_true", help="JSON으로 출력")
    p.add_argument("--csv", type=Path, help="읽은 측정값을 CSV로 저장")
    args = p.parse_args(argv)
    if not 0 < args.pf <= 1:
        p.error("--pf 는 0보다 크고 1 이하여야 합니다.")
    return args


def time_range(args: argparse.Namespace, now: datetime) -> tuple[datetime, datetime]:
    if args.date_from or args.date_to:
        start_d = args.date_from or date(2000, 1, 1)
        end_d = (args.date_to or now.astimezone(KST).date()) + timedelta(days=1)
        start = datetime.combine(start_d, datetime.min.time(), KST)
        end = datetime.combine(end_d, datetime.min.time(), KST)
        return start, end
    return now - timedelta(days=args.days), now + timedelta(minutes=1)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    if not args.env.is_file():
        print(f".env 를 찾을 수 없습니다: {args.env}", file=sys.stderr)
        return 2
    now = datetime.now(timezone.utc)
    start, end = time_range(args, now)
    try:
        readings = fetch_readings(load_env(args.env), start, end)
    except (RuntimeError, subprocess.TimeoutExpired, FileNotFoundError) as err:
        print(str(err), file=sys.stderr)
        return 1
    if args.csv:
        write_csv(args.csv, readings)
    cfg = Config(voltage=args.voltage, pf=args.pf, rate=args.rate, idle_a=args.idle_a, max_a=args.max_a)
    result = analyze(readings, cfg, now, range_days=(end - start).total_seconds() / 86400)
    result["range"] = {"from": start.astimezone(KST).isoformat(timespec="seconds"), "to": end.astimezone(KST).isoformat(timespec="seconds")}
    print(json.dumps(result, ensure_ascii=False, indent=2) if args.json else format_report(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())

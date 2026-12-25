"""python3 -m unittest discover -s analysis/billsaver/tests  (DB 없이 도는 단위 테스트)"""

import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import analyze_current as ac  # noqa: E402

T0 = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)  # 한국 시간 09:00


def series(values, step_s=60, start=T0):
    return [ac.Reading(start + timedelta(seconds=i * step_s), float(v)) for i, v in enumerate(values)]


class EnergyTest(unittest.TestCase):
    def test_constant_one_amp_for_one_hour(self):
        readings = series([1.0] * 61)  # 0~60분, 1분 간격
        r = ac.analyze(readings, ac.Config(voltage=220, pf=1.0, rate=100), now=readings[-1].ts)
        self.assertAlmostEqual(r["measured_hours"], 1.0, places=3)
        self.assertAlmostEqual(r["energy"]["kwh"], 0.22, places=4)
        self.assertAlmostEqual(r["energy"]["cost_won"], 22.0, places=1)
        self.assertAlmostEqual(r["projection"]["kwh_per_day"], 5.28, places=3)

    def test_trapezoid_between_two_readings(self):
        readings = series([0.0, 2.0], step_s=3600)  # 직선으로 0A→2A, 평균 1A
        r = ac.analyze(readings, ac.Config(voltage=200, pf=0.5, min_gap_s=7200), now=readings[-1].ts)
        self.assertAlmostEqual(r["energy"]["kwh"], 0.1, places=4)  # 1A × 200V × 0.5 × 1h

    def test_gap_is_not_integrated(self):
        first = series([2.0] * 31)  # 30분
        second = series([2.0] * 31, start=T0 + timedelta(hours=5))  # 4.5시간 비고 다시 30분
        r = ac.analyze(first + second, ac.Config(voltage=100), now=second[-1].ts)
        self.assertEqual(r["gap_count"], 1)
        self.assertAlmostEqual(r["measured_hours"], 1.0, places=3)
        self.assertAlmostEqual(r["energy"]["kwh"], 0.2, places=4)
        self.assertLess(r["coverage_pct"], 25)
        self.assertEqual(r["gaps"][0]["minutes"], 270.0)  # 0:30 → 5:00


class PatternTest(unittest.TestCase):
    def test_hourly_buckets_use_korea_time_and_split_at_the_hour(self):
        start = T0 + timedelta(minutes=30)  # 한국 시간 09:30
        readings = series([1.0] * 61, start=start)  # 09:30~10:30
        r = ac.analyze(readings, ac.Config(), now=readings[-1].ts)
        hours = {h["hour"]: h for h in r["hourly"]}
        self.assertEqual(sorted(hours), [9, 10])
        self.assertAlmostEqual(hours[9]["minutes"], 30.0)
        self.assertAlmostEqual(hours[10]["minutes"], 30.0)
        self.assertEqual(r["first"][:16], "2026-12-01T09:30")

    def test_daily_split_at_korean_midnight(self):
        start = datetime(2026, 12, 1, 14, 30, tzinfo=timezone.utc)  # 한국 23:30
        readings = series([1.0] * 61, start=start)
        r = ac.analyze(readings, ac.Config(), now=readings[-1].ts)
        self.assertEqual([d["date"] for d in r["daily"]], ["2026-12-01", "2026-12-02"])

    def test_active_and_idle_time(self):
        readings = series([0.1] * 31 + [3.0] * 30)
        r = ac.analyze(readings, ac.Config(idle_a=0.5), now=readings[-1].ts)
        self.assertAlmostEqual(r["usage"]["active_hours"] + r["usage"]["idle_hours"], 1.0, places=3)
        self.assertEqual(r["usage"]["switches"], 1)
        self.assertGreater(r["usage"]["active_pct"], 45)


class WarningTest(unittest.TestCase):
    def test_spike_and_over_rating_are_flagged(self):
        values = [2.0, 2.1, 1.9, 2.0, 2.2, 1.8, 2.0, 18.0, 2.1, 2.0]
        r = ac.analyze(series(values), ac.Config(max_a=16), now=T0 + timedelta(minutes=10))
        self.assertEqual(r["anomaly_count"], 1)
        self.assertIn("16A 초과", r["anomalies"][0]["reason"])
        self.assertIn("벗어남", r["anomalies"][0]["reason"])

    def test_stale_data_warning(self):
        readings = series([1.0] * 5)
        r = ac.analyze(readings, ac.Config(), now=readings[-1].ts + timedelta(days=3))
        self.assertTrue(any("3.0일 전" in w for w in r["warnings"]))

    def test_server_retention_warning(self):
        readings = series([1.0] * 200)
        long = ac.analyze(readings, ac.Config(), now=readings[-1].ts, range_days=120)
        self.assertTrue(any("90일" in w for w in long["warnings"]))
        short = ac.analyze(readings, ac.Config(), now=readings[-1].ts, range_days=30)
        self.assertFalse(any("90일" in w for w in short["warnings"]))

    def test_empty_and_single_reading(self):
        self.assertEqual(ac.analyze([], ac.Config())["count"], 0)
        one = ac.analyze(series([1.5]), ac.Config(), now=T0)
        self.assertEqual(one["stats"]["max_a"], 1.5)
        self.assertEqual(one["measured_hours"], 0.0)
        self.assertNotIn("projection", one)
        ac.format_report(one)  # does not crash


class IoTest(unittest.TestCase):
    def test_parse_rows_from_mariadb_batch_output(self):
        rows = ac.parse_rows("2026-11-21 08:24:59.722000\t0.550\n2026-11-21 08:25:16.000000\t5.440\nbad line\n")
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0].ts.tzinfo, timezone.utc)
        self.assertEqual(ac.kst(rows[0].ts).hour, 17)
        self.assertEqual(rows[1].amps, 5.44)

    def test_load_env(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / ".env"
            p.write_text('# comment\nDB_USER=macbear\nDB_PASSWORD="p=a#ss"\n\nBAD LINE\n', encoding="utf-8")
            env = ac.load_env(p)
        self.assertEqual(env, {"DB_USER": "macbear", "DB_PASSWORD": "p=a#ss"})

    def test_sql_datetime_is_utc(self):
        kst_time = datetime(2026, 12, 1, 9, 0, tzinfo=ac.KST)
        self.assertEqual(ac.sql_datetime(kst_time), "2026-12-01 00:00:00")

    def test_report_and_json_render(self):
        readings = series([1.0, 2.0, 3.0, 0.2] * 10)
        r = ac.analyze(readings, ac.Config(), now=readings[-1].ts)
        text = ac.format_report(r)
        self.assertIn("전력량 추정", text)
        self.assertIn("시간대별 평균 전류", text)
        json.dumps(r, ensure_ascii=False)


if __name__ == "__main__":
    unittest.main()

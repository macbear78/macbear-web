# 빌세이버 전류 분석

`iot_current_readings`를 읽어 전류 통계, 추정 전력량·요금, 사용/대기 시간, 시간대별 패턴, 이상값, 데이터 끊김을 보여 준다.

- 파이썬 표준 라이브러리만 쓴다. 설치할 패키지가 없다.
- DB는 서버의 `mariadb` 클라이언트로 **읽기 전용**으로 읽는다. 접속 정보는 `backend/.env`에서 읽고 출력하지 않는다.
- 전압·역률은 측정하지 않으므로 전력량과 요금은 가정값(`--voltage`, `--pf`, `--rate`)으로 계산한 추정치다. 실제 요금제 단가로 `--rate`를 바꿔 쓴다.

```bash
python3 analysis/billsaver/analyze_current.py                 # 최근 30일
python3 analysis/billsaver/analyze_current.py --days 7 --rate 180
python3 analysis/billsaver/analyze_current.py --from 2026-11-01 --to 2026-11-30
python3 analysis/billsaver/analyze_current.py --json          # JSON 출력
python3 analysis/billsaver/analyze_current.py --csv out.csv   # 측정값 CSV 저장
python3 -m unittest discover -s analysis/billsaver/tests      # 단위 테스트 (DB 없음)
```

계산 방식
- 이웃한 두 측정 사이는 직선으로 이어 시간 가중 평균을 낸다(사다리꼴). 보통 간격의 5배(최소 2분)보다 길게 비면 끊긴 것으로 보고 계산에서 뺀다.
- 하루·한 달 환산은 "측정된 시간 동안의 평균으로 하루 종일 썼다면"이다. 측정 시간이 짧으면 참고용이다.
- 이상값은 중앙값에서 MAD 기준으로 크게 벗어난 값(기본 점수 3.5 초과)과 `--max-a`(기본 16A) 초과 값이다.

보관 기간: 서버(`backend/src/iotCurrent.js`)가 최근 90일치를 보관한다(`IOT_HISTORY_DAYS`). 그보다 긴 기간을 고르면 경고를 낸다. 2026-12-25 이전에는 최근 200건만 남았으므로 그 이전 기록은 거의 없다.

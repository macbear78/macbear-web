# Macbear Web

맥베어 홈페이지: **Vue 3 (Vite)** + **Node (Express)** + **MariaDB**. 이후 **AWS Lightsail / Ubuntu 24** 배포를 염두에 둔 구조입니다.

`macbearnet-iot-mes-dashboard`와 같이 **한 저장소 = `frontend` + `backend` + `deploy`(+ `sql`)** 로 두어 Lightsail에서 관리 습관을 맞출 수 있게 합니다. 한국어 전용 안내는 `설명.md`를 참고하세요.

## 구성

- `frontend/` — Vue 3, TypeScript, Vue Router, Vite 개발 서버(프록시로 `/api` → 백엔드)
- `backend/` — Express REST API, `mysql2` 풀
- `sql/schema.sql` — 예시 테이블·시드
- `docker-compose.yml` — 로컬 MariaDB 전용 (선택)
- `deploy/` — Nginx·systemd 샘플·배포 요약 `deploy/README.md`
- `package.json` (루트) — `npm run dev`로 API+Vite 동시 기동, `npm run build`로 프론트 프로덕션 빌드

## 요구 사항

- **Node.js 18+** (권장: 20 LTS) — `engines` 필드 참고
- **Docker** — 로컬 DB만 쓸 때
- **MariaDB** — 서버/클라우드에 직접 둘 때 `sql/schema.sql`만 실행

## 로컬 실행

1. **MariaDB** (둘 중 하나)

   ```bash
   cd macbear-web
   docker compose up -d
   mysql -h 127.0.0.1 -P 3306 -u macbear -p macbear < sql/schema.sql
   ```
   (비밀번호: `macbear_dev` — `docker-compose.yml`과 동일)

2. **백엔드**

   ```bash
   cd macbear-web/backend
   cp .env.example .env   # 이미 .env가 있으면 생략
   npm install
   npm run dev
   ```

3. **프론트엔드** (다른 터미널)

   ```bash
   cd macbear-web/frontend
   npm install
   npm run dev
   ```

   한 터미널에서 API+프론트를 동시에 켤 때(루트 `package.json`): `cd macbear-web && npm install && npm run dev`

- 프론트: http://127.0.0.1:5173  
- API: http://127.0.0.1:3000 (헬스: `/api/health`, 예시: `/api/hello`)

## 빌세이버 전류 수신 (AWS IoT Rule)

발행 쪽은 바꾸지 않는다. 라즈베리파이 사물 `bill_saver_raspberrypi`가 서울 리전 `ap-northeast-2`의 토픽 `billsaver/gateway/current`로 `{"current_a": 1.25}`만 보낸다. 이 웹서버는 MQTT에 접속하지 않고, 파이 인증서와 개인 키를 Lightsail에 두지 않는다.

IoT 데이터 엔드포인트 `ai0cqrlhip6d-ats.iot.ap-northeast-2.amazonaws.com` 은 파이가 붙는 주소다. 웹서버는 그 주소로 접속하지 않는다.

### Rule에 넣을 값

- 이름: `billsaver_current_to_web`
- 리전: `ap-northeast-2`
- SQL: `SELECT current_a, timestamp() AS measured_at FROM 'billsaver/gateway/current'`
- 동작: HTTPS POST
- URL: `https://macbear.co.kr/api/iot/current`
- confirmationUrl: `https://macbear.co.kr/api/iot/current` (URL의 접두어. 목적지 확인 요청도 이 주소로 온다)
- 헤더 이름: `X-Billsaver-Iot-Secret`
- 헤더 값: 서버 환경 변수 `IOT_INGEST_SECRET` 과 같은 문자열. 값은 `backend/.env`에만 두고 저장소에 넣지 않는다.

서버는 `current_a`가 0 이상 100 이하인 숫자일 때만 저장한다. `iot_current_readings`에 최근 90일치를 남긴다(서버가 받은 시각 기준, `IOT_HISTORY_DAYS`로 변경, 오래된 건 1시간에 한 번 정리). 로그인한 화면 `/billsaver`가 `GET /api/iot/current`로 최신 암페어와 측정 시각을 보여 준다. 전압, 전력, 요금, 제어 명령은 없다.

목적지 확인 요청(`x-amz-rules-engine-message-type: DestinationConfirmation`)은 전류로 저장하지 않는다. `enableUrl`이 `https://iot.ap-northeast-2.amazonaws.com/confirmdestination/` 일 때만 서버가 그 주소를 연다. 확인 뒤에는 콘솔 또는 `UpdateTopicRuleDestination`으로 그 목적지 상태를 `ENABLED`로 바꾼다.

### IAM

역할 이름: `billsaver_current_to_web_role`

신뢰 정책: `iot.amazonaws.com` 이 `sts:AssumeRole` 할 수 있어야 한다.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Service": "iot.amazonaws.com" },
      "Action": "sts:AssumeRole"
    }
  ]
}
```

이 동작은 다른 AWS 서비스 API를 호출하지 않고 위 HTTPS 주소로만 POST 한다. DynamoDB, S3, IoT 데이터 권한은 이 역할에 넣지 않는다. 규칙을 만드는 IAM 사용자에게는 이 역할에 대한 `iam:PassRole` 이 필요하다.

## Lightsail (Ubuntu 24) 배포 시 메모

- 서버에 clone (`~/macbear-web` 등) 후 **`deploy/README.md`** 순서가 기본
- Nginx(또는 Caddy)로 정적 `frontend/dist` + `/api` 리버스 프록시
- `systemd`로 Node API 서비스
- MariaDB는 패키지 설치 후 `sql/schema.sql`·DB 유저/비밀번호·`.env`를 서버에 맞게 조정
- `CORS_ORIGIN`에 실제 IP 도메인·HTTPS URL 설정 (브라우저 주소와 동일)

## 시장조사 자동화 (조사 엔진)

웹 서버와 분리된 1회 실행 스크립트 `backend/scripts/mr-run.js`가 한 회차를 돌고 끝난다: 발굴 → 거르기 → 검증(상위 3개) → 반대 심문 → 판정 → 추가 질문 대기열 → 보고. cron이 이 스크립트를 부른다.

- 코드: `backend/src/mr/`. 매일 쓰는 AI 프롬프트는 `backend/src/mr/prompts/*.md`
- 테이블: `sql/migrations/20261225_mr_auto.up.sql` (되돌리기: `.down.sql`)
- 설정: `backend/.env.example`의 `MODEL_*`, `MR_*`. `MR_DAILY_TOKEN_CAP`이 없으면 실행하지 않는다. 상한은 한국 날짜 기준이고, 도달하면 정상 종료한 뒤 다음 실행에서 이어 간다.
- 중복 실행은 MariaDB `GET_LOCK`으로 막는다. 출처 URL이 이번 검색 결과나 인용에 없는 사실은 저장하지 않는다(`mr_facts`에 http/https CHECK 제약도 있다).

```bash
cd backend
npm run mr:dry          # API 호출 없음, 메모리 저장소
npm run test:mr         # 단위 테스트 (API·DB 변경 없음)
MR_TEST_DB=1 npm run test:mr   # + MariaDB 임시 테이블 테스트 (DB_* 필요, 영구 변경 없음)
npm run mr:run          # 실제 실행: 마이그레이션과 MR_DAILY_TOKEN_CAP 필요
```

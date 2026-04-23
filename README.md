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

## Lightsail (Ubuntu 24) 배포 시 메모

- 서버에 clone (`~/macbear-web` 등) 후 **`deploy/README.md`** 순서가 기본
- Nginx(또는 Caddy)로 정적 `frontend/dist` + `/api` 리버스 프록시
- `systemd`로 Node API 서비스
- MariaDB는 패키지 설치 후 `sql/schema.sql`·DB 유저/비밀번호·`.env`를 서버에 맞게 조정
- `CORS_ORIGIN`에 실제 IP 도메인·HTTPS URL 설정 (브라우저 주소와 동일)

# deploy — Lightsail / Ubuntu 배포

**macbearnet-iot-mes-dashboard**처럼 `deploy/`에 서버용 **샘플 설정만** 두고, 실제 경로는 서버의 clone 위치에 맞게 고칩니다.

## 포함 파일

| 파일 | 용도 |
|------|------|
| `nginx-macbear.conf.example` | 정적 `frontend/dist` + `/api` → Node(3000) |
| `macbear-api.service.example` | `systemd`로 API 자동 기동 |

## 권장 서버 경로 (macbearnet과 동일한 습관)

- 홈 디렉터리에 clone: 예) `/home/ubuntu/macbear-web`  
- 예시 설정의 `root`, `WorkingDirectory`는 **이 경로**를 가정합니다.  
- `/var/www/...`에 두고 싶다면 Nginx `root`와 `systemd`의 경로를 그에 맞게 바꾸면 됩니다.

## 배포 시 순서 (요약)

1. `backend/.env` — `DB_*`, `CORS_ORIGIN=(브라우저에서 쓰는 http(s)://호스트)`  
2. `sql/schema.sql` — MariaDB에 적용  
3. `cd backend && npm ci --omit=dev` / `cd frontend && npm ci && npm run build` (또는 루트 `npm run build`)  
4. 이 폴더의 예시를 복사해 Nginx·`systemd`에 등록 후 `nginx -t` → `reload`, `enable --now` API 서비스  

루트 `README.md`의 "Lightsail" 절도 함께 보세요.

전류 수신은 MQTT 접속 없이 IoT Rule `billsaver_current_to_web` 이 `POST /api/iot/current` 로 보낸다. URL, 헤더 이름 `X-Billsaver-Iot-Secret`, 환경 변수 이름 `IOT_INGEST_SECRET`, IAM 역할 `billsaver_current_to_web_role` 은 루트 `README.md`에 있다. 비밀 값은 `backend/.env`에만 둔다.

## 시장조사 자동화 (조사 엔진 + 관리자 화면)

화면: `/research/auto` (로그인·PIN 필요). API: `/api/mr/*`. 엔진은 웹 서버 밖에서 `backend/scripts/mr-run.js`로 돈다.

배포
1. 백업: Lightsail 스냅샷, `mysqldump macbear > ~/backups/macbear-YYYYMMDD.sql` 후 서버 밖으로 복사
2. 코드 반영 후 `cd backend && npm ci --omit=dev` (zod 추가)
3. `mariadb macbear < sql/migrations/20261225_mr_auto.up.sql`
4. `backend/.env`에 `MODEL_LIGHT`, `MODEL_MAIN`, `MR_DAILY_TOKEN_CAP` 추가 (`.env.example` 참고)
5. 프론트: `npx vue-tsc && npx vite build --outDir dist-new` → `mv dist dist-old && mv dist-new dist` (빌드 중에도 화면이 깨지지 않게)
6. `sudo systemctl restart macbear-api`

cron (매일 오전 5시 한국 시간 = 20:00 UTC, 서버는 UTC). 화면의 "자동 실행"이 켜져 있을 때만 실제로 돈다.

```
0 20 * * * cd /home/ubuntu/macbear-web/backend && nice -n 10 /usr/bin/node scripts/mr-run.js >> logs/mr-run.log 2>&1
```

되돌리기
- cron 줄 삭제 (`crontab -e`), 화면에서 자동 실행 끄기
- 코드: 이전 커밋으로 되돌린 뒤 `npm ci --omit=dev`, `mv dist dist-mr && mv dist-old dist`, API 재시작
- DB: `mysqldump macbear mr_runs mr_items mr_facts mr_inferences mr_questions mr_reports mr_feedback mr_settings > mr_backup.sql` 후 `mariadb macbear < sql/migrations/20261225_mr_auto.down.sql`
- `.env`에서 `MODEL_*`, `MR_*` 줄 삭제

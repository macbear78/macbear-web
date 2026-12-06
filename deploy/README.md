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

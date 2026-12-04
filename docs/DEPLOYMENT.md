# RKM DTS Backend — Deployment Guide (MongoDB Atlas + GitHub + Render)

## 1. Architecture Overview
- **Backend Repository:** `Backend/` (`https://github.com/rajeshbd99/rkm-dts-backend.git`)
- **Frontend Repository:** `Frontend/` (`https://github.com/rajeshbd99/rkm-dts-frontend.git`)
- **Database:** MongoDB Atlas Replica Set (database name: `rkm_dts`, the only database)
- **Hosting:** Render Web Service (Node.js >= 20)
- **Files & Receipts:** No external object storage or GridFS is used. Receipts and exports are generated dynamically on demand for printing/downloading.

Flutter clients never connect directly to MongoDB Atlas. All requests go through the authenticated Backend REST API (`/api/v1/*`).

---

## 2. MongoDB Atlas Setup
1. Log in to MongoDB Atlas and select your cluster (Replica Set required for multi-document financial transactions).
2. **Database Access:**
   - Ensure user `rajesh99bd_db_user` exists with `readWrite` permissions on database `rkm_dts` (or `readWriteAnyDatabase`).
   - Store the password securely; never commit it to GitHub.
3. **Network Access (IP Allowlisting):**
   - Add Render's published outbound IPs (or `0.0.0.0/0` temporarily if on a dynamic-IP tier, then restrict to Render outbound IPs where supported).
4. **Connection String (`MONGODB_URI`):**
   - Copy the Driver connection string (`mongodb+srv://...`) from Atlas and include the database name `rkm_dts`:
   ```text
   mongodb+srv://rajesh99bd_db_user:<YOUR_PASSWORD>@<YOUR_CLUSTER_HOST>/rkm_dts?retryWrites=true&w=majority
   ```
   - URL-encode special characters in `<YOUR_PASSWORD>` if any (`@`, `:`, `/`, `#`, `%`).

---

## 3. Required Environment Variables (`Backend/src/config/env.ts`)

Set these exact keys in the Render Web Service **Environment** tab:

| Variable | Required | Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | Managed | Automatically injected by Render; app binds `0.0.0.0:process.env.PORT` |
| `MONGODB_URI` | Yes | Full MongoDB Atlas `mongodb+srv://...` URI targeting `/rkm_dts` |
| `JWT_ACCESS_SECRET` | Yes | Strong random secret (min 32 characters) |
| `JWT_REFRESH_SECRET` | Yes | Separate strong random secret (min 32 characters) |
| `JWT_ACCESS_EXPIRES_IN` | Optional | `15m` (default) |
| `JWT_REFRESH_EXPIRES_IN` | Optional | `7d` (default) |
| `FRONTEND_ORIGIN` | Yes (for Web) | Comma-separated allowed Flutter Web origin(s), e.g. `https://rkm-dts.onrender.com` |
| `LOG_LEVEL` | Optional | `info` (default) |

---

## 4. Render Web Service Configuration
- **Repository:** `rajeshbd99/rkm-dts-backend`
- **Branch:** `main`
- **Root Directory:** *(leave blank — repo root is `Backend/`)*
- **Runtime:** `Node` (Node >= 20)
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/health`

### Health & Readiness Verification
- `GET /health` — Liveness probe (`200 OK` when Express process is running).
- `GET /ready` — Readiness probe (`200 OK` with `database.connected: true` and `database.replicaSetSupported: true`; returns `503 Service Unavailable` when MongoDB is disconnected).

---

## 5. Flutter Production API Configuration
`Frontend/rkm_dts_app/lib/config/app_config.dart` reads `API_BASE_URL` via `--dart-define`:

```bash
# Android Release APK
flutter build apk --release --dart-define=API_BASE_URL=https://<your-render-service>.onrender.com/api/v1

# Android App Bundle (Play Store)
flutter build appbundle --release --dart-define=API_BASE_URL=https://<your-render-service>.onrender.com/api/v1

# Flutter Web (Static Site)
flutter build web --release --dart-define=API_BASE_URL=https://<your-render-service>.onrender.com/api/v1
```

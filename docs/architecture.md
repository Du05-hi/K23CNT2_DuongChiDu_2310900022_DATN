# Kiến trúc Hệ thống TaskFlow AI

## 1. Kiến trúc Tổng thể (Client – Server – Database – AI)

```mermaid
flowchart TB
    subgraph ClientLayer["Frontend (React 18 + Vite + Tailwind)"]
        UI["UI Pages (Kanban, Gantt, EVM, KPI, Payroll, Approvals)"]
        RQ["TanStack Query + Axios Interceptor (Auto Refresh JWT)"]
        SC["Socket.IO Client"]
    end

    subgraph ProxyLayer["Reverse Proxy (Nginx - Production)"]
        NGX["Nginx (/ -> SPA, /api -> Server, /socket.io -> WS)"]
    end

    subgraph ServerLayer["Backend (Node.js + Express + TypeScript)"]
        MW["Security Middlewares (Helmet, CORS, RateLimiter, Auth JWT, Zod)"]
        CTRL["Controllers (Auth, Project, Task, Approval, KPI, Report, AI)"]
        SVC["Domain Services (schedulingService, riskScoreService, evmService, kpiEngine, payrollEngine)"]
        AI["AI Service (geminiService + Cache + Retry + Fallback)"]
        CRON["Cron Jobs (deadlineReminderJob)"]
        SIO["Socket.IO Server (Rooms theo User & Project)"]
        DOCS["Swagger UI (/api/docs -> openapi.yaml)"]
    end

    subgraph DataLayer["Data & External Services"]
        DB[("MySQL 8.0 + Prisma ORM")]
        FS[("Local Storage (/uploads)")]
        GEM["Google Gemini API"]
        SMTP["Gmail SMTP (OTP / Thông báo)"]
    end

    UI --> RQ
    UI --> SC
    RQ --> NGX
    SC --> NGX
    NGX --> MW
    NGX --> SIO
    MW --> CTRL
    CTRL --> SVC
    CTRL --> AI
    SVC --> DB
    CTRL --> DB
    CTRL --> FS
    CTRL --> SMTP
    CRON --> DB
    CRON --> SIO
    AI --> GEM
```

---

## 2. Luồng cập nhật Realtime (Socket.IO)

Hệ thống sử dụng Socket.IO xác thực qua JWT khi kết nối, tự động đưa socket vào room cá nhân (`user:{userId}`) và room dự án (`project:{projectId}`):

```mermaid
sequenceDiagram
    participant U1 as Nhân viên (Client A)
    participant S as Express + Socket.IO Server
    participant DB as MySQL (Prisma)
    participant U2 as Quản lý (Client B)

    U1->>S: Kết nối WS kèm JWT Access Token
    S->>S: Xác thực JWT -> Join room user:{id} & project:{projectId}
    U1->>S: PATCH /api/tasks/:id/status (chuyển REVIEW)
    S->>DB: Kiểm tra phụ thuộc & cập nhật Task
    S->>DB: Ghi ActivityLog & Notification
    S-->>U1: HTTP 200 OK
    S-->>U2: Emit 'task_updated' / 'notification' tới room project & user
    U2->>U2: Invalidate TanStack Query cache & cập nhật UI tức thời
```

---

## 3. Luồng AI (Cache, Retry, Multi-model Fallback & Local Fallback)

Tất cả yêu cầu AI đi qua `geminiService.ts` kèm theo `AsyncLocalStorage` (`runWithAiMetaTracking`) để gắn header `X-AI-Source: gemini | fallback`:

```mermaid
flowchart TD
    REQ["Request tới /api/ai/*"] --> RL["aiRateLimiter + Auth JWT"]
    RL --> CACHE{"Có trong In-Memory Cache\n(TTL 5 phút)?"}
    CACHE -- "Có" --> HIT["Trả về kết quả Cache"]
    CACHE -- "Không" --> KEY{"Có GEMINI_API_KEY\nhợp lệ?"}
    KEY -- "Không" --> LOCAL["Local Fallback (Regex / Heuristic)"]
    KEY -- "Có" --> LOOP["Thử lần lượt danh sách GEMINI_MODELS\n(mỗi model tối đa 3 lần retry, timeout 20s)"]
    LOOP -- "Thành công" --> SAVE["Lưu Cache + markAiGemini()"]
    SAVE --> RESP["Trả JSON + Header X-AI-Source: gemini"]
    LOOP -- "Lỗi 404 / 429 / 503 / Timeout" --> LOCAL
    LOCAL --> MARK["markAiFallback()"]
    MARK --> RESP2["Trả JSON dự phòng + Header X-AI-Source: fallback"]
```

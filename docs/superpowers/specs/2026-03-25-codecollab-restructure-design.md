# CodeCollab — Restructure & Enhancement Design Spec

**Date:** 2026-03-25
**Status:** Approved
**Scope:** Full-stack restructure, UI overhaul, tech stack migration

---

## 1. Overview

CodeCollab is a real-time collaborative coding platform for communities. This spec covers a comprehensive restructure: folder reorganization for scalability (200+ concurrent users), tech stack migration, and UI/UX improvements while preserving the existing visual identity (colors, themes, glassmorphism aesthetic).

### What Changes
- Folder structure → hybrid monorepo with feature isolation
- Auth → Clerk with custom modal UI + dev access bypass
- Editor → Monaco replaced by CodeMirror 6
- Whiteboard → Custom canvas replaced by tldraw
- Real-time → Socket.IO raw events replaced by Hocuspocus + Yjs (CRDT)
- Database → Supabase for persistence
- Redis → Upstash Redis for real-time presence/pub-sub
- Settings page → Modal with left sidebar navigation
- Landing page → Polished scroll layout with carousel, feature cards, pricing
- Workspace → FAB panel controller (two modes) + workspace settings via user dropdown

### What Does NOT Change
- Color palette and theme system (6 dashboard themes, 6 workspace themes)
- Core features (Playground, Collab, Interview room types)
- Dashboard grid layout, quick action cards, and session management components
- General UI aesthetic and design language

### Notes
- Dashboard settings navigation changes from page route to modal — this is a UX change, not a layout change
- Socket.IO is retained for non-collaboration events (terminal output sync, notifications, kick/join events). Hocuspocus + Yjs handles document collaboration only. SocketContext.tsx is renamed to reflect this scoped role.

---

## 2. Folder Structure

Hybrid monorepo — shared components at the top level, complex features in isolation.

```
src/
  components/                  # Shared UI primitives
    ui/
      Modal.tsx                # Reusable modal wrapper
      FAB.tsx                  # Floating action button component
      Button.tsx               # Shared button
      Layout.tsx               # MarketingLayout, AppLayout
  features/
    auth/
      AuthModal.tsx            # Custom Clerk-powered auth modal
      ClerkProvider.tsx        # Clerk wrapper with dev bypass
      DevAccessButton.tsx      # Dev mode login (visible when VITE_DEV_MODE=true)
      hooks/
        useAuth.ts             # Auth hook wrapping Clerk
    workspace/
      WorkspaceLayout.tsx      # Main workspace container
      FABController.tsx        # FAB logic (FAB mode + Classic mode)
      panels/
        FileExplorer.tsx       # File tree panel
        TerminalPanel.tsx      # Terminal panel
        AIChatPanel.tsx        # AI assistant panel
      editor/
        CodeMirrorEditor.tsx   # CodeMirror 6 setup
        extensions/            # CM6 themes, keymaps, language support
      whiteboard/
        TldrawBoard.tsx        # tldraw integration
      settings/
        WorkspaceSettings.tsx  # Workspace settings container
        ThemeTab.tsx            # Theme selection
        LayoutTab.tsx           # Layout mode (connected/separated)
        EditorTab.tsx           # Editor & console preferences
        AccessoriesTab.tsx      # FAB toggle, FAB color, toast sounds
      participants/
        ParticipantsPanel.tsx
        InviteModal.tsx
    dashboard/
      Dashboard.tsx
      components/              # QuickAction, GlassCard, StatBadge
      SessionSetupModal.tsx
      CollabChoiceModal.tsx
      JoinSessionModal.tsx
    landing/
      LandingPage.tsx
      sections/
        Hero.tsx               # Hero with CTAs + carousel
        Features.tsx           # 4 horizontal feature cards
        Pricing.tsx            # 3-tier pricing grid
        CTA.tsx                # Bottom CTA banner
        Footer.tsx
    settings/
      SettingsModal.tsx        # Dashboard settings modal
      tabs/
        ProfileTab.tsx
        AnalyticsTab.tsx
        AppearanceTab.tsx
        SecurityTab.tsx
        BillingTab.tsx
        SupportTab.tsx
  hooks/
    useMediaQuery.ts
    useKeyboardShortcut.ts
    useLocalStorage.ts
  lib/
    supabase.ts               # Supabase client init
    upstash.ts                 # Upstash Redis client
    clerk.ts                   # Clerk publishable key config
    hocuspocus.ts              # HocuspocusProvider setup
    piston.ts                  # Code execution API client
    workers/
      yjs-sync.worker.ts      # Yjs CRDT operations off main thread
  types/
    index.ts                   # All shared TypeScript types
  constants/
    themes.ts                  # Dashboard + workspace theme configs
    languages.ts               # Language map (extensions, defaults)
  stores/
    EventSocketContext.tsx     # Socket.IO provider (non-collaboration events only)

server/
  index.ts                     # Express + Socket.IO + Hocuspocus
  services/
    redis.ts                   # Upstash Redis connection
    supabase.ts                # Supabase server client
    piston.ts                  # Code execution handler
  workers/
    piston-runner.ts           # Worker thread for isolated code exec

.env.local                     # All API keys
```

---

## 3. Environment Variables

```env
# Dev Mode
VITE_DEV_MODE=true

# Clerk Authentication
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...

# Supabase Database
VITE_SUPABASE_URL=https://xxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...

# Upstash Redis
UPSTASH_REDIS_REST_URL=https://xxx.upstash.io
UPSTASH_REDIS_REST_TOKEN=AXxx...

# Hocuspocus (Collaboration)
HOCUSPOCUS_SECRET=your-secret-here

# Piston (Code Execution)
VITE_PISTON_API_URL=https://emkc.org/api/v2/piston

# Gemini AI (existing)
GEMINI_API_KEY=your-key-here
```

All services have mock/local fallbacks so the app runs without keys configured.

---

## 4. Tech Stack Migration

### Removing
| Component | Current | Reason for removal |
|---|---|---|
| Editor | Monaco (~2-3MB) | Heavy bundle, no mobile support |
| Whiteboard | Custom canvas | Limited features, maintenance burden |
| Auth | Custom localStorage | No real security, no OAuth |
| Redis | Redis Cloud (hardcoded creds) | Credentials in source, no REST API |
| Collaboration | Raw Socket.IO events | No CRDT, conflict-prone |
| Settings | Full page (`/settings`) | Unnecessary navigation |
| Auth UI | Slide-in panel | Feels generic |

### Adding
| Component | Technology | Purpose |
|---|---|---|
| Editor | CodeMirror 6 (~150KB) | Light, mobile-ready, CSS theming |
| Whiteboard | tldraw | Production-grade infinite canvas |
| Auth | Clerk (custom modal UI) | Real OAuth + custom-styled modal |
| Database | Supabase | User data, room metadata, persistence |
| Redis | Upstash Redis | Real-time presence, pub/sub, REST API |
| Collaboration | Hocuspocus + Yjs | CRDT-based conflict-free sync |
| Yjs sync | Web Worker | Off main thread CRDT operations |
| Code execution | Worker threads | Isolated Piston calls on server |

---

## 5. Authentication

### Auth Modal (replaces slide-in panel)
- Centered overlay modal with backdrop blur
- Social login buttons at top (Google, GitHub — via Clerk)
- Divider: "Or with email"
- Email + password fields
- Submit button: "Log In" / "Create Account"
- Toggle link at bottom to switch between login/signup
- Only the submit button text and a confirm password field change between modes

### Dev Access
- When `VITE_DEV_MODE=true`, a "Dev Access" button appears at the bottom of the auth modal
- Clicking it shows a username input — type any name, instant login without Clerk
- A small "Dev Mode" indicator appears in the app when using dev auth
- When `VITE_DEV_MODE` is not set or false, the button is hidden entirely
- Dev users get a unique ID based on `dev-{username}-{timestamp}` to avoid identity collisions
- Dev users are stored in localStorage only (not Supabase) — they exist only on that browser session
- Dev users have access to all features (Free tier restrictions are bypassed in dev mode)
- Production safety: `VITE_DEV_MODE` is a build-time variable — it must be explicitly set in `.env.local` and is never set in production builds

### Clerk Integration
- Clerk handles OAuth flows (Google, GitHub) and email/password
- Custom UI — not Clerk's prebuilt components
- `useAuth` hook wraps Clerk's `useUser`/`useClerk` with the same interface the app currently expects
- Fallback: when Clerk keys are not configured and dev mode is on, auth works with local mock

---

## 6. Landing Page

### Layout (top to bottom)
1. **Navbar** — Sticky, glassmorphism, logo + Features/Pricing links + Log In + Get Started CTA
2. **Hero** — Side-by-side: text left (badge, "Code Together. Build Faster.", subtitle, two CTA buttons), carousel right
3. **Features section** — "Everything you need to build together" header, subtitle, 4 horizontal cards
4. **Pricing** — 3-tier grid (Free / Pro highlighted / Team)
5. **CTA banner** — "Ready to code together?" with Get Started button
6. **Footer** — Copyright

### Design Principles
- Glassmorphism throughout (glass panels, borders, backdrop blur)
- Geometric grid overlay on the background
- Background glow blobs for depth
- SVG icons (not emojis) with adaptive coloring
- Well-calculated spacing and alignment — geometric, centered, precise
- Reference image to be provided by user for final pixel-matching

### Carousel (4 slides, auto-rotate 4s, click indicators)
Each slide is a unique visual — NO repetition with the feature card descriptions.

**Behavior:**
- Auto-rotate pauses on hover and when the browser tab is not visible
- Clicking an indicator navigates to that slide and resets the 4s timer
- Transitions use a scale+opacity animation (0.6s cubic-bezier)

1. **Collaboration** — Full code editor mock with syntax highlighting, two live cursors (Alex/yellow, Sarah/green) with glowing cursor lines and name tags
2. **Whiteboard** — White canvas with dot grid, geometric shapes (Client rect, Cache ellipse, API diamond, Database rect) connected by arrows, animated pencil with drawing streak
3. **AI Review** — Split view: left side shows code with red-highlighted inefficiency, right side shows AI chat with "Optimization Found" suggestion and Apply Fix / Dismiss buttons
4. **Mock Interview** — Two user avatars (You/blue left, Interviewer/purple right) flanking a center code card with "Reverse a Linked List" problem, blinking cursor, floating timer (23:45) top-right, floating terminal badge bottom-left

### Feature Cards (4 horizontal, centered grid)
Compact glass cards with colored accent, SVG icon, title, short description.

| Feature | Icon | Color |
|---|---|---|
| Real-Time Collaboration | Two people (Users) | Blue (#60a5fa) |
| Interactive Whiteboard | Pencil with streak | Purple (#a78bfa) |
| AI-Powered Reviews | Bot | Green (#4ade80) |
| Mock Interviews | Screen with clock | Amber (#fbbf24) |

---

## 7. Dashboard Settings Modal

### Trigger
- Click user avatar icon in dashboard navbar → opens settings modal
- Replaces navigation to `/settings` route
- The `/settings` route is removed from the router

### Layout
- Left sidebar: navigation items with icons
- Right side: content area for the active tab
- Modal header with title + close button (X)
- Sign Out button at the bottom of the left sidebar

### Tabs (same content as current Settings page)
1. Profile — Avatar, display name, email, socials
2. Usage & Analytics — Charts, stats, language breakdown
3. Appearance — Dashboard theme selection
4. Account & Security — 2FA, password, sessions
5. Billing — Plan info, payment method, invoice history
6. Support — Help center, contact, feedback

### Theming
The modal respects the active dashboard theme (colors, backgrounds, borders).

---

## 8. Workspace FAB Panel Controller

### Two Modes

#### FAB Mode (activated in Accessories settings)
- **FAB button** — Fixed position, bottom-right of workspace
- **Closed state** — Shows layer icon
- **Open state** — Layer icon becomes X, 3 buttons appear stacked vertically above:
  1. File Explorer (top)
  2. Terminal (middle)
  3. AI Chat (bottom)
- **Button states** — Active (panel expanded) = fully colored. Collapsed = faded/translucent
- **Click X** — Closes the FAB menu (hides 3 buttons), panels stay in their current state
- **Panel toggle** — Clicking a button fully removes or restores the panel. Editor fills freed space.
- **FAB color** — Configurable: "Colorful" (gradient) or "Follow theme" (matches workspace theme accent)

#### Classic Mode (FAB deactivated)
- **No FAB visible**
- **File Explorer** — Thin icon strip on left edge with expand button
- **Terminal** — Floating circular button (bottom-right area), click to expand terminal panel
- **AI Chat** — Bottom bar/pill with label, click to expand chat panel upward

### Keyboard Shortcuts
| Shortcut | Action |
|---|---|
| `Ctrl+B` | Toggle file explorer |
| `` Ctrl+` `` | Toggle terminal |
| `Ctrl+L` | Toggle AI chat |
| `Ctrl+Shift+F` | Toggle FAB mode on/off |

---

## 9. Workspace Settings

### Trigger
- Click user avatar in workspace header → dropdown with two options:
  1. **Settings** — Opens workspace settings modal (centered overlay, same pattern as dashboard settings)
  2. **Leave Room** — Exits room, navigates to dashboard

### Replaces
- Current gear icon in workspace header
- AI icon next to user icon (removed)

### Settings Tabs
1. **Theme** — Workspace theme selection (6 themes, same as current)
2. **Layout** — Connected mode (panels share borders, single unified container) vs Separated mode (panels float with gaps between them, rounded corners, shadow separation). This matches the existing `LayoutMode` type in the codebase.
3. **Editor & Console** — Editor preferences, font size, keybindings
4. **Accessories** — FAB activation toggle, FAB color style (Colorful / Follow Theme), toast notification sounds on/off

---

## 10. Room Types

All three room types use Hocuspocus + Yjs for document collaboration. Behavioral differences:

| Aspect | Playground | Collab | Interview |
|---|---|---|---|
| Max participants | 1 (solo) | Unlimited | 2 |
| Collaboration | No (single-user sandbox) | Full (Yjs sync, cursors) | Full (Yjs sync, cursors) |
| Whiteboard | Available | Available | Hidden |
| AI Chat | Available (tier-gated) | Available (tier-gated) | Available (tier-gated) |
| Timer | No | No | Yes (configurable) |
| Host controls | N/A | Kick, invite, end session | Kick, end session |
| File tree | Full | Full | Single file (question-focused) |

---

## 11. Database Schema (Supabase)

```sql
-- Users (synced from Clerk on first login)
users (
  id          text primary key,     -- Clerk user ID
  username    text unique not null,
  email       text unique not null,
  avatar_url  text,
  tier        text default 'Free',  -- Free | Pro | Team
  preferences jsonb default '{}',   -- Editor theme, cursor colors, notifications
  socials     jsonb default '{}',   -- GitHub, Twitter, etc.
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
)

-- Rooms
rooms (
  id          text primary key,     -- room-{timestamp}-{random}
  name        text not null,
  type        text not null,        -- Playground | Collab | Interview
  language    text default 'javascript',
  host_id     text references users(id),
  created_at  timestamptz default now(),
  last_active timestamptz default now()
)

-- Room membership (historical)
room_members (
  room_id     text references rooms(id) on delete cascade,
  user_id     text references users(id),
  joined_at   timestamptz default now(),
  role        text default 'participant', -- host | participant
  primary key (room_id, user_id)
)

-- Billing (mirrors Clerk/Stripe state)
billing (
  user_id         text primary key references users(id),
  plan            text default 'Free',
  stripe_customer text,
  current_period  timestamptz,
  payment_method  jsonb default '{}'
)
```

**Notes:**
- Yjs document state is NOT stored in Supabase — it lives in Hocuspocus persistence (backed by Upstash Redis or filesystem)
- Supabase stores metadata only — room existence, membership history, user profiles
- Preferences use JSONB for flexibility — no migrations needed when adding new preferences

---

## 12. Service Fallback Strategy

When API keys are not configured, each service falls back gracefully:

| Service | Fallback | Behavior |
|---|---|---|
| Clerk | Dev mode auth (localStorage) | Only works when `VITE_DEV_MODE=true`. Without both Clerk keys and dev mode, auth is blocked with a setup message. |
| Supabase | In-memory + localStorage | User profile stored in localStorage. Room list is session-only. No persistence across browsers. |
| Upstash Redis | Local Map in server memory | Presence and room state stored in a JS Map. Works for single-instance dev. No cross-instance sync. |
| Hocuspocus | Local Yjs provider | Yjs documents sync in-browser only (no server persistence). Collaboration works within same browser tab but not across clients. |
| Piston | Mock output | Returns a simulated "Hello CodeCollab!" output for any code execution. Console shows "[Mock] Code execution simulated." |

Each service client checks for its required env vars on init and logs a warning if missing, then activates its fallback.

---

## 13. Collaboration Architecture

### Hocuspocus + Yjs (document collaboration)
- Each room gets a Yjs document managed by Hocuspocus server
- Document contains: file tree (Y.Map), file contents (Y.Text per file), whiteboard state (Y.Array)
- `y-codemirror.next` binds Yjs to CodeMirror for real-time text sync
- tldraw has native Yjs support for whiteboard sync
- Awareness protocol handles cursors, selections, and presence
- Hocuspocus runs as Express middleware on the same server, mounted at `/collaboration` WebSocket path
- For horizontal scaling: multiple server instances, each running Hocuspocus, with Upstash Redis as the pub/sub bridge between instances

### Socket.IO (non-collaboration events)
Socket.IO is retained for events that are not document-related:
- Terminal output sync between participants
- Room join/leave/kick notifications
- User presence updates (status: active/away)
- Code execution requests and results
- Toast notifications

### Upstash Redis
- Room presence (who is in which room)
- Pub/sub for cross-instance Hocuspocus sync (horizontal scaling)
- Session metadata caching
- Rate limiting for code execution

### Supabase
- User profiles and preferences (persistent)
- Room metadata and history
- Billing/subscription state
- Analytics data

### Web Workers
- **Client:** `yjs-sync.worker.ts` — Yjs CRDT merge operations off main thread
- **Server:** `piston-runner.ts` — Isolated code execution in worker threads

---

## 14. Implementation Phases

### Phase 1: Folder Restructure + Env Setup
- Reorganize files into new structure
- Create `.env.local` template with all API key placeholders
- Set up service client files with mock fallbacks
- Update imports and verify app still runs

### Phase 2: Auth (Clerk) + Landing Page
- Implement custom auth modal with Clerk underneath
- Add dev access bypass
- Remove auth slider and `/settings` route redirect
- Build landing page with hero, carousel, features, pricing
- Use frontend-design skill + user reference for final polish

### Phase 3: Settings Modal + FAB + Workspace UI
- Convert settings page to modal with left nav
- Build FAB component with two modes (FAB + Classic)
- Add keyboard shortcut system
- Build workspace settings (Theme, Layout, Editor, Accessories)
- Replace workspace header gear icon with user dropdown
- Remove AI icon from workspace header

### Phase 4: CodeMirror + tldraw + Hocuspocus
- Replace Monaco with CodeMirror 6 + extensions
- Replace custom whiteboard with tldraw
- Set up Hocuspocus server + Yjs documents
- Wire y-codemirror.next and tldraw Yjs bindings
- Migrate document collaboration events (file:update, cursor:move, whiteboard:draw) from Socket.IO to Hocuspocus awareness
- Retain Socket.IO for non-collaboration events (terminal sync, notifications, presence)

### Phase 5: Workers + UI Polish + Simplify
- Add Web Worker for Yjs sync
- Add worker threads for Piston execution
- Run /simplify for code quality
- Clean up border artifacts, backdrop issues
- Final UI polish with frontend-design skill

---

## 15. Scalability Considerations

- **200+ concurrent users** target
- Hocuspocus supports multiple instances behind load balancer
- Upstash Redis provides cross-instance pub/sub
- CodeMirror 6's ~150KB bundle = faster room joins at scale
- Yjs CRDTs in Web Workers = no main thread blocking during heavy collaboration
- Server worker threads for code execution = event loop stays responsive
- Supabase connection pooling for database operations
- Lazy-loaded feature bundles (workspace, dashboard, landing are separate chunks)

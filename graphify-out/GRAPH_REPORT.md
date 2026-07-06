# Graph Report - .  (2026-07-04)

## Corpus Check
- 127 files · ~76,209 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 534 nodes · 868 edges · 35 communities (26 shown, 9 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 12 edges (avg confidence: 0.85)
- Token cost: 220,096 input · 0 output

## Community Hubs (Navigation)
- [[_COMMUNITY_Server Auth & Identity|Server Auth & Identity]]
- [[_COMMUNITY_OpenRouter AI Provider|OpenRouter AI Provider]]
- [[_COMMUNITY_App Routing & Pages|App Routing & Pages]]
- [[_COMMUNITY_Plans, Specs & Infra Docs|Plans, Specs & Infra Docs]]
- [[_COMMUNITY_Theming & Profile UI|Theming & Profile UI]]
- [[_COMMUNITY_Code Execution (Piston)|Code Execution (Piston)]]
- [[_COMMUNITY_Runtime Dependencies|Runtime Dependencies]]
- [[_COMMUNITY_Build Tooling & Dev Deps|Build Tooling & Dev Deps]]
- [[_COMMUNITY_Dashboard Constants & Cards|Dashboard Constants & Cards]]
- [[_COMMUNITY_Modals & Landing Auth UI|Modals & Landing Auth UI]]
- [[_COMMUNITY_Collaboration & File Tree|Collaboration & File Tree]]
- [[_COMMUNITY_TypeScript Config|TypeScript Config]]
- [[_COMMUNITY_InMemory Store|InMemory Store]]
- [[_COMMUNITY_Redis Store|Redis Store]]
- [[_COMMUNITY_Upstash Store|Upstash Store]]
- [[_COMMUNITY_Store Interface|Store Interface]]
- [[_COMMUNITY_Whiteboard & Participants|Whiteboard & Participants]]
- [[_COMMUNITY_Room Smoke Test|Room Smoke Test]]
- [[_COMMUNITY_Room Page & User Types|Room Page & User Types]]
- [[_COMMUNITY_Store Factory & Tests|Store Factory & Tests]]
- [[_COMMUNITY_FAB Controls|FAB Controls]]
- [[_COMMUNITY_File Explorer|File Explorer]]
- [[_COMMUNITY_Socket Smoke Test|Socket Smoke Test]]
- [[_COMMUNITY_CodeMirror Editor|CodeMirror Editor]]
- [[_COMMUNITY_Toast Notifications|Toast Notifications]]
- [[_COMMUNITY_Terminal Panel|Terminal Panel]]
- [[_COMMUNITY_Tldraw Board|Tldraw Board]]
- [[_COMMUNITY_AI Chat Panel|AI Chat Panel]]
- [[_COMMUNITY_Install Script|Install Script]]

## God Nodes (most connected - your core abstractions)
1. `Store` - 22 edges
2. `InMemoryStore` - 18 edges
3. `RedisStore` - 18 edges
4. `useAuth()` - 18 edges
5. `compilerOptions` - 17 edges
6. `UpstashStore` - 16 edges
7. `logger` - 14 edges
8. `scripts` - 12 edges
9. `CodeCollab Restructure & Enhancement Design Spec` - 10 edges
10. `OpenRouterProvider` - 9 edges

## Surprising Connections (you probably didn't know these)
- `CodeCollab HTML App Shell` --conceptually_related_to--> `Phase 4: CodeMirror + tldraw + Hocuspocus Plan`  [AMBIGUOUS]
  index.html → docs/superpowers/plans/2026-03-26-phase4-codemirror-tldraw-hocuspocus.md
- `Piston Execution Engine Container` --conceptually_related_to--> `CodeExecutor Abstraction`  [INFERRED]
  docker/piston/docker-compose.yml → docs/superpowers/specs/2026-06-12-judge0-execution-design.md
- `Self-Hosted Redis for Room State` --shares_data_with--> `Per-User Daily Execution Quota`  [INFERRED]
  docker/redis/docker-compose.yml → docs/superpowers/specs/2026-06-12-judge0-execution-design.md
- `StatBadge()` --references--> `react`  [EXTRACTED]
  src/features/dashboard/components/StatBadge.tsx → package.json
- `connect()` --calls--> `io`  [INFERRED]
  scripts/room-smoke.mjs → server/index.ts

## Import Cycles
- 1-file cycle: `server/services/redis.ts -> server/services/redis.ts`

## Hyperedges (group relationships)
- **Five-Phase Restructure Program** — docs_superpowers_specs_2026_03_25_codecollab_restructure_design_spec, docs_superpowers_plans_2026_03_25_phase1_folder_restructure_plan, docs_superpowers_plans_2026_03_26_phase2_auth_landing_plan, docs_superpowers_plans_2026_03_26_phase3_settings_fab_workspace_plan, docs_superpowers_plans_2026_03_26_phase4_codemirror_tldraw_hocuspocus_plan, docs_superpowers_plans_2026_03_27_phase5_workers_polish_simplify_plan [EXTRACTED 1.00]
- **Modernization Roadmap Phase Family** — docs_superpowers_specs_2026_06_11_roadmap_modernization_roadmap, docs_superpowers_specs_2026_06_11_security_stability_hardening_design_spec, docs_superpowers_specs_2026_06_12_judge0_execution_design_spec, docs_superpowers_specs_2026_06_12_openrouter_ai_proxy_design_spec [EXTRACTED 1.00]
- **Sandboxed Code Execution Pipeline** — docs_superpowers_specs_2026_06_12_judge0_execution_design_codeexecutor_interface, docker_judge0_docker_compose_judge0_ce_stack, docker_judge0_cloud_init_judge0_vps_cloud_init, docker_piston_docker_compose_piston_engine, docs_superpowers_specs_2026_06_12_judge0_execution_design_daily_quota, docs_superpowers_plans_2026_06_11_security_stability_hardening_token_bucket [INFERRED 0.90]

## Communities (35 total, 9 thin omitted)

### Community 0 - "Server Auth & Identity"
Cohesion: 0.08
Nodes (35): createAIRouter(), authenticateRequest(), authenticateSocket(), AuthInput, Identity, isDevMode(), parseHocuspocusDevToken(), resolveDevIdentity() (+27 more)

### Community 1 - "OpenRouter AI Provider"
Cohesion: 0.10
Nodes (19): OpenRouterConfig, OpenRouterProvider, parseSSELine(), actionMessages(), chatMessages(), completionMessages(), errorMessages(), AIProvider (+11 more)

### Community 2 - "App Routing & Pages"
Cohesion: 0.08
Nodes (28): App(), AppRoutes(), Dashboard, LandingPage, ProtectedRoute(), RoomPage, AppLayout(), MarketingLayout() (+20 more)

### Community 3 - "Plans, Specs & Infra Docs"
Cohesion: 0.09
Nodes (39): Judge0 VPS Cloud-Init Setup, Judge0 CE Docker Compose Stack, Piston Execution Engine Container, Self-Hosted Redis for Room State, Phase 1: Folder Restructure + Env Setup Plan, Phase 2: Auth (Clerk) + Landing Page Plan, FAB Panel Controller (FAB/Classic Modes), Phase 3: Settings Modal + FAB + Workspace UI Plan (+31 more)

### Community 4 - "Theming & Profile UI"
Cohesion: 0.08
Nodes (21): WORKSPACE_THEME_CONFIG, AVATAR_COLORS, AvatarCustomizer(), PRESET_AVATARS, DoubleBarChart(), EditorThemePreview(), HeatmapGrid(), RoleCursorPicker() (+13 more)

### Community 5 - "Code Execution (Piston)"
Cohesion: 0.11
Nodes (22): cases, ex, CodeExecutor, createExecutor(), ExecRequest, ExecResult, MockExecutor, fromB64() (+14 more)

### Community 6 - "Runtime Dependencies"
Cohesion: 0.06
Nodes (31): dependencies, @clerk/backend, @clerk/clerk-react, codemirror, @codemirror/lang-cpp, @codemirror/lang-java, @codemirror/lang-javascript, @codemirror/lang-python (+23 more)

### Community 7 - "Build Tooling & Dev Deps"
Cohesion: 0.07
Nodes (27): devDependencies, autoprefixer, @babel/runtime, postcss, tailwindcss, tsx, @types/node, typescript (+19 more)

### Community 8 - "Dashboard Constants & Cards"
Cohesion: 0.11
Nodes (17): COLORS, INITIAL_FILES, MOCK_NEWS, MOCK_USER, RECENT_ROOMS, GlassCard(), GlassCardProps, QuickAction() (+9 more)

### Community 9 - "Modals & Landing Auth UI"
Cohesion: 0.11
Nodes (16): react, Modal(), ModalProps, AuthModalContent(), AuthModalContentProps, LandingPage(), AuthModal(), AuthModalProps (+8 more)

### Community 10 - "Collaboration & File Tree"
Cohesion: 0.16
Nodes (15): useCollaboration(), StatusBar(), StatusBarProps, addNodeToTree(), findNode(), removeNodeFromTree(), updateNodeInTree(), InviteModal() (+7 more)

### Community 11 - "TypeScript Config"
Cohesion: 0.10
Nodes (19): compilerOptions, allowImportingTsExtensions, allowJs, baseUrl, experimentalDecorators, isolatedModules, jsx, lib (+11 more)

### Community 16 - "Whiteboard & Participants"
Cohesion: 0.25
Nodes (7): ToolType, WBElement, Whiteboard(), WhiteboardProps, getUserColor(), ParticipantsPanelProps, User

### Community 17 - "Room Smoke Test"
Cohesion: 0.20
Nodes (7): alice, aliceSeesBob, bob, bobFile, connect(), names, io

### Community 18 - "Room Page & User Types"
Cohesion: 0.22
Nodes (7): BillingInfo, EditorTheme, RemoteCursor, RoomType, Socials, UsageMetrics, UserPreferences

### Community 20 - "FAB Controls"
Cohesion: 0.33
Nodes (5): FAB(), FABProps, PANEL_BUTTONS, FABController(), FABControllerProps

### Community 21 - "File Explorer"
Cohesion: 0.33
Nodes (4): FileContextMenu(), FileContextMenuProps, FileTreeItem(), FileTreeItemProps

### Community 22 - "Socket Smoke Test"
Cohesion: 0.40
Nodes (3): anon, attacker, dev

### Community 23 - "CodeMirror Editor"
Cohesion: 0.50
Nodes (3): LANGUAGE_MAP, CodeMirrorEditor(), CodeMirrorEditorProps

### Community 24 - "Toast Notifications"
Cohesion: 0.50
Nodes (3): Toast, ToastContainer(), ToastContainerProps

## Ambiguous Edges - Review These
- `CodeCollab HTML App Shell` → `Phase 4: CodeMirror + tldraw + Hocuspocus Plan`  [AMBIGUOUS]
  index.html · relation: conceptually_related_to

## Knowledge Gaps
- **161 isolated node(s):** `install-packages.sh script`, `name`, `private`, `version`, `type` (+156 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What is the exact relationship between `CodeCollab HTML App Shell` and `Phase 4: CodeMirror + tldraw + Hocuspocus Plan`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **Why does `useAuth()` connect `App Routing & Pages` to `Dashboard Constants & Cards`, `Modals & Landing Auth UI`, `Collaboration & File Tree`, `Theming & Profile UI`?**
  _High betweenness centrality (0.205) - this node is a cross-community bridge._
- **Why does `dependencies` connect `Runtime Dependencies` to `Modals & Landing Auth UI`, `Build Tooling & Dev Deps`?**
  _High betweenness centrality (0.173) - this node is a cross-community bridge._
- **Why does `react` connect `Modals & Landing Auth UI` to `Dashboard Constants & Cards`, `Runtime Dependencies`?**
  _High betweenness centrality (0.167) - this node is a cross-community bridge._
- **What connects `install-packages.sh script`, `name`, `private` to the rest of the system?**
  _163 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Server Auth & Identity` be split into smaller, more focused modules?**
  _Cohesion score 0.07536231884057971 - nodes in this community are weakly interconnected._
- **Should `OpenRouter AI Provider` be split into smaller, more focused modules?**
  _Cohesion score 0.10256410256410256 - nodes in this community are weakly interconnected._
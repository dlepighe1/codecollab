
export type UserTier = 'Free' | 'Pro' | 'Team';

export type DashboardTheme = 'Light' | 'Dark';
export type EditorTheme = 'vs-dark' | 'light' | 'hc-black' | 'night-owl' | 'dracula';

export interface Socials {
  github?: string;
  twitter?: string;
  linkedin?: string;
  website?: string;
}

export interface UserPreferences {
  editorTheme: EditorTheme;
  cursorColor: string; // Deprecated in favor of mapping, kept for backward compat if needed
  cursorMapping: {
    host: string;
    participant1: string;
    participant2: string;
    participant3: string;
  };
  notifications: {
    joinRoom: boolean;
    runCode: boolean;
    typingIndicators: boolean;
    hostAccept: boolean;
  };
  showStatusBar: boolean;
}

export interface UsageMetrics {
  monthlyHours: number;
  executions: number;
  aiPrompts: number;
  interviewsCompleted: number;
  challengesSolved: number;
  weeklyGoalProgress: number; // 0-100
  languages: { name: string; percentage: number }[];
}

export interface BillingInfo {
  currentPlan: UserTier;
  amount: number;
  nextBillingDate: string;
  paymentMethod: {
    brand: string;
    last4: string;
    expiry: string;
  };
  history: { id: string; date: string; amount: number; status: 'Paid' | 'Pending' }[];
}

export interface User {
  id: string;
  name: string;
  username: string;
  email: string;
  avatar: string;
  tier: UserTier;
  socials?: Socials;
  dashboardTheme?: DashboardTheme;
  status?: 'active' | 'paused' | 'away';
  activeTab?: 'editor' | 'whiteboard';
  // Server-assigned room palette color (Task 3): host = palette.hostColor, joiners = slot colors.
  color?: string;
  // New detailed fields
  preferences?: UserPreferences;
  usage?: UsageMetrics;
  billing?: BillingInfo;
  twoFactorEnabled?: boolean;
}

export type RoomType = 'Playground' | 'Collab' | 'Interview' | 'Challenge';

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  language: string;
  lastActive: string;
  participants: number;
}

export interface FileNode {
  id: string;
  name: string;
  type: 'file' | 'folder';
  language?: string;
  content?: string;
  children?: FileNode[];
  isOpen?: boolean;
}

export interface RemoteCursor {
  userId: string;
  userName: string;
  color: string;
  fileId: string;
  position: { lineNumber: number; column: number };
  activeTab?: 'editor' | 'whiteboard';
}


export type WorkspaceTheme = 'Default' | 'Obsidian Black' | 'Snow White' | 'Cyberpunk' | 'Nebula' | 'Ocean';

// Mirrors server ExecAck (server/rooms/config.ts): `kind` distinguishes a clean run
// from compile/runtime failures and the various "we didn't even try" denial reasons.
export interface ExecAck {
  stdout: string;
  stderr: string;
  exitCode: number;
  phase?: 'compile' | 'run';
  kind: 'success' | 'compile-error' | 'runtime-error' | 'not-runnable' | 'forbidden' | 'rate-limited' | 'quota' | 'busy' | 'executor-down';
}

export interface Challenge {
    id: string; version: number; title: string; language: string; difficulty: string;
    description: string; contract: string; starterCode: string; tests: number;
    example: { input: { nums: number[]; target: number }; output: number[] };
}
export interface ChallengeResult { passed: number; total: number; score: number; completed: boolean; submittedAt: string }

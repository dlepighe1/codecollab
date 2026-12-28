// Public problem data is explicitly separated from server-only checks.
export const twoSum = {
    id: 'two-sum', version: 1, title: 'Two Sum', language: 'javascript', difficulty: 'Easy',
    description: 'Return the indices of two distinct elements whose sum equals the target. Exactly one pair exists; either index order is accepted.',
    contract: 'Read one JSON object {nums, target} from standard input. Print only a JSON array of two integer indices to standard output. Input has 2–1000 integers between -1000000 and 1000000.',
    example: { input: { nums: [2, 7, 11, 15], target: 9 }, output: [0, 1] },
    starterCode: `const fs = require('fs');
const { nums, target } = JSON.parse(fs.readFileSync(0, 'utf8'));

function twoSum(nums, target) {
    // Return two distinct indices.
    return [];
}

console.log(JSON.stringify(twoSum(nums, target)));
`,
    tests: 8,
};

export const hiddenCases = [
    twoSum.example.input,
    { nums: [3, 2, 4], target: 6 },
    { nums: [3, 3], target: 6 },
    { nums: [-3, 4, 3, 90], target: 0 },
    { nums: [0, 4, 3, 0], target: 0 },
    { nums: [-1000000, 1000000, 2], target: 0 },
    { nums: [8, 1, 6, 3], target: 9 - 2 },
    { nums: Array.from({ length: 1000 }, (_, i) => i * 2), target: 3994 },
];

export function acceptsAnswer(input: { nums: number[]; target: number }, stdout: string): boolean {
    try {
        const indices: unknown = JSON.parse(stdout.trim());
        if (!Array.isArray(indices) || indices.length !== 2) return false;
        const [a, b] = indices;
        return Number.isInteger(a) && Number.isInteger(b) && a !== b
            && a >= 0 && b >= 0 && a < input.nums.length && b < input.nums.length
            && input.nums[a] + input.nums[b] === input.target;
    } catch { return false; }
}

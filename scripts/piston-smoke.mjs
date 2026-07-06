import { PistonExecutor } from '../server/services/piston.ts';

const ex = new PistonExecutor({ apiUrl: process.env.PISTON_API_URL || 'http://localhost:2000/api/v2' });
const cases = [
  ['python', 'print("hello from python", 6*7)'],
  ['javascript', 'console.log("node says", 1+2)'],
  ['c++', '#include <iostream>\nint main(){std::cout<<"cpp "<<21*2<<"\\n";}'],
];
for (const [language, code] of cases) {
  const r = await ex.execute({ language, code });
  console.log(`--- ${language} ---`, JSON.stringify(r));
}

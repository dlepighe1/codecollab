import { FileNode } from '../types';

export const INITIAL_FILES: FileNode[] = [
  {
    id: 'root',
    name: 'root',
    type: 'folder',
    isOpen: true,
    children: [
      { id: 'f1', name: 'index.ts', type: 'file', language: 'typescript', content: '// Welcome to CodeCollab\nconsole.log("Hello World");' },
      { id: 'f2', name: 'utils.ts', type: 'file', language: 'typescript', content: 'export const add = (a: number, b: number) => a + b;' },
      {
        id: 'd1',
        name: 'components',
        type: 'folder',
        children: [
          { id: 'f3', name: 'Button.tsx', type: 'file', language: 'typescript', content: 'export const Button = () => <button>Click me</button>;' }
        ]
      },
      { id: 'f4', name: 'styles.css', type: 'file', language: 'css', content: 'body { background: #000; }' },
    ]
  }
];

export const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b']; // Blue, Red, Green, Amber

export * from './themes';
export * from './languages';

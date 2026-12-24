import type { Extension } from '@codemirror/state';

export const LANGUAGE_MAP: Record<string, {
    ext: string;
    // Runtime-neutral language name the server maps to a Judge0 language ID.
    runtime: string;
    codemirror: () => Promise<Extension[]>;
    defaultContent: string;
}> = {
    'javascript': {
        ext: 'js', runtime: 'javascript',
        codemirror: async () => [(await import('@codemirror/lang-javascript')).javascript()],
        defaultContent: 'console.log("Hello CodeCollab!");'
    },
    'typescript': {
        ext: 'ts', runtime: 'typescript',
        codemirror: async () => [(await import('@codemirror/lang-javascript')).javascript({ typescript: true })],
        defaultContent: 'const msg: string = "Hello CodeCollab!";\nconsole.log(msg);'
    },
    'python': {
        ext: 'py', runtime: 'python',
        codemirror: async () => [(await import('@codemirror/lang-python')).python()],
        defaultContent: 'print("Hello CodeCollab!")'
    },
    'java': {
        ext: 'java', runtime: 'java',
        codemirror: async () => [(await import('@codemirror/lang-java')).java()],
        defaultContent: 'public class Main {\n\tpublic static void main(String[] args) {\n\t\tSystem.out.println("Hello CodeCollab!");\n\t}\n}'
    },
    'cpp': {
        ext: 'cpp', runtime: 'c++',
        codemirror: async () => [(await import('@codemirror/lang-cpp')).cpp()],
        defaultContent: '#include <iostream>\n\nint main() {\n\tstd::cout << "Hello CodeCollab!" << std::endl;\n\treturn 0;\n}'
    },
    'go': {
        ext: 'go', runtime: 'go',
        codemirror: async () => [],
        defaultContent: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello CodeCollab!")\n}'
    }
};

export const LANGUAGE_TEMPLATES: Record<string, { ext: string; content: string }> = {
    'javascript': { ext: 'js', content: 'console.log("Hello CodeCollab!");' },
    'typescript': { ext: 'ts', content: 'const msg: string = "Hello CodeCollab!";\nconsole.log(msg);' },
    'python': { ext: 'py', content: 'print("Hello CodeCollab!")' },
    'java': { ext: 'java', content: 'public class Main {\n\tpublic static void main(String[] args) {\n\t\tSystem.out.println("Hello CodeCollab!");\n\t}\n}' },
    'cpp': { ext: 'cpp', content: '#include <iostream>\n\nint main() {\n\tstd::cout << "Hello CodeCollab!" << std::endl;\n\treturn 0;\n}' },
    'go': { ext: 'go', content: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello CodeCollab!")\n}' }
};

// Maps a room language to a template key ('c++' alias normalized)
export const templateKeyFor = (language: string | undefined): string => {
    const lang = language === 'c++' ? 'cpp' : (language || 'javascript');
    return LANGUAGE_TEMPLATES[lang] ? lang : 'javascript';
};

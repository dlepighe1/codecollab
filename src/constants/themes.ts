import { WorkspaceTheme } from '../types';
import { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';

export const WORKSPACE_THEME_CONFIG: Record<WorkspaceTheme, {
    name: string;
    monaco: any;
    codemirror: Extension[];
    ui: {
        bg: string,
        sidebar: string,
        header: string,
        border: string,
        text: string,
        accent: string,
        secondaryAccent: string,
        glass: string,
        menuBg: string,
        panelBg: string
    }
}> = {
    'Default': {
        name: 'Focus Fusion',
        monaco: 'vs-dark',
        codemirror: [
            oneDark,
            EditorView.theme({
                '&': { backgroundColor: '#0b1424', color: '#f3f6ff' },
                '.cm-content': { caretColor: '#8aa2ff' },
                '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#8aa2ff' },
                '.cm-gutters': { backgroundColor: '#0b1424', color: '#8495aa', borderRight: '1px solid #33425a' },
                '.cm-activeLine': { backgroundColor: '#1b2d48' },
                '.cm-activeLineGutter': { backgroundColor: '#1b2d48', color: '#aab6cc' },
                '.cm-selectionBackground, ::selection': { backgroundColor: '#30456266 !important' },
            }, { dark: true }),
        ],
        ui: {
            bg: 'radial-gradient(circle at 18% -12%, #1763ee 0%, #101d31 42%, #0b1424 72%, #101b34 100%)',
            sidebar: '#eef5fc',
            header: 'rgba(248, 251, 255, 0.84)',
            border: '#33425a',
            text: '#f3f6ff',
            accent: '#1763ee',
            secondaryAccent: '#12a99f',
            glass: 'rgba(248, 251, 255, 0.82)',
            menuBg: '#f8fbff',
            panelBg: '#0b1424'
        }
    },
    'Ocean': {
        name: 'Ocean Depth',
        monaco: 'vs-dark',
        codemirror: [oneDark],
        ui: {
            bg: '#071525',
            sidebar: '#0b1d31',
            header: '#0b1d31',
            border: '#234666',
            text: '#eff6ff',
            accent: '#3b82f6',
            secondaryAccent: '#06b6d4',
            glass: '#0b1d31',
            menuBg: '#102a46',
            panelBg: '#071525'
        }
    },
    'Obsidian Black': {
        name: 'Obsidian Black',
        monaco: {
            base: 'vs-dark',
            inherit: true,
            rules: [],
            colors: { 'editor.background': '#000000' }
        },
        codemirror: [
            oneDark,
            EditorView.theme({
                '&': { backgroundColor: '#000000' },
                '.cm-gutters': { backgroundColor: '#000000', borderRight: '1px solid #262626' },
            }, { dark: true }),
        ],
        ui: {
            bg: '#000000',
            sidebar: '#000000',
            header: '#000000',
            border: '#262626',
            text: '#a3a3a3',
            accent: '#ffffff',
            secondaryAccent: '#6366f1',
            glass: '#171717',
            menuBg: '#0a0a0a',
            panelBg: '#000000'
        }
    },
    'Snow White': {
        name: 'Snow White',
        monaco: 'light',
        codemirror: [],
        ui: {
            bg: '#f3f4f6',
            sidebar: '#ffffff',
            header: '#ffffff',
            border: '#e5e7eb',
            text: '#000000',
            accent: '#4b5563',
            secondaryAccent: '#ef4444',
            glass: '#ffffff',
            menuBg: '#ffffff',
            panelBg: '#ffffff'
        }
    },
    'Cyberpunk': {
        name: 'Cyberpunk',
        monaco: {
            base: 'vs-dark',
            inherit: true,
            rules: [
                { token: 'comment', foreground: '6272a4' },
                { token: 'keyword', foreground: 'ff79c6' },
                { token: 'identifier', foreground: '8be9fd' },
                { token: 'string', foreground: 'f1fa8c' },
            ],
            colors: {
                'editor.background': '#0b0c15',
                'editorCursor.foreground': '#ff79c6',
                'editor.lineHighlightBackground': '#1f2130'
            }
        },
        codemirror: [
            oneDark,
            EditorView.theme({
                '&': { backgroundColor: '#0b0c15' },
                '.cm-gutters': { backgroundColor: '#0b0c15', borderRight: '1px solid #2a2c3f' },
                '.cm-cursor': { borderLeftColor: '#ff79c6' },
                '.cm-activeLine': { backgroundColor: '#1f2130' },
            }, { dark: true }),
        ],
        ui: {
            bg: 'linear-gradient(to bottom right, #0b0c15, #131426)',
            sidebar: '#0b0c15',
            header: '#0b0c15',
            border: '#2a2c3f',
            text: '#e2e8f0',
            accent: '#ff79c6',
            secondaryAccent: '#06b6d4',
            glass: '#131426',
            menuBg: '#161829',
            panelBg: '#0b0c15'
        }
    },
    'Nebula': {
        name: 'Cosmic Nebula',
        monaco: {
            base: 'vs-dark',
            inherit: true,
            rules: [],
            colors: { 'editor.background': '#0f0c29' }
        },
        codemirror: [
            oneDark,
            EditorView.theme({
                '&': { backgroundColor: '#0f0c29' },
                '.cm-gutters': { backgroundColor: '#0f0c29', borderRight: '1px solid #4c1d95' },
            }, { dark: true }),
        ],
        ui: {
            bg: 'linear-gradient(to right, #0f0c29, #302b63, #24243e)',
            sidebar: '#0f0c29',
            header: '#0f0c29',
            border: '#4c1d95',
            text: '#e9d5ff',
            accent: '#d8b4fe',
            secondaryAccent: '#f472b6',
            glass: '#2e1065',
            menuBg: '#2e1065',
            panelBg: '#0f0c29'
        }
    }
};

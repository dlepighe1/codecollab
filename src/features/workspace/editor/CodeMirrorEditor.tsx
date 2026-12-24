import React, { useRef, useEffect } from 'react';
import { EditorState, Extension, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, indentOnInput, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import type { Text as YText } from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { LANGUAGE_MAP } from '../../../constants/languages';

interface CodeMirrorEditorProps {
    language: string;
    content: string;
    onChange: (value: string) => void;
    onCursorChange?: (pos: { lineNumber: number; column: number }) => void;
    fontSize?: number;
    themeExtensions?: Extension[];
    extraExtensions?: Extension[];
    ytext?: YText;
    awareness?: Awareness;
}

const CodeMirrorEditor: React.FC<CodeMirrorEditorProps> = ({
    language,
    content,
    onChange,
    onCursorChange,
    fontSize = 14,
    themeExtensions = [],
    extraExtensions = [],
    ytext,
    awareness,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onCursorChangeRef = useRef(onCursorChange);
    const fontCompartment = useRef(new Compartment());
    const themeCompartment = useRef(new Compartment());
    const languageCompartment = useRef(new Compartment());

    // Keep refs in sync
    useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
    useEffect(() => { onCursorChangeRef.current = onCursorChange; }, [onCursorChange]);

    const makeFontTheme = (size: number) => EditorView.theme({
        '.cm-content': { fontFamily: "'Fira Code', monospace", fontSize: `${size}px` },
        '.cm-gutters': { fontFamily: "'Fira Code', monospace", fontSize: `${size}px` },
        '&': { height: '100%' },
        '.cm-scroller': { overflow: 'auto' },
    });

    // Create editor on mount or when language changes
    useEffect(() => {
        if (!containerRef.current) return;

        const langConfig = LANGUAGE_MAP[language];
        let disposed = false;

        const updateListener = EditorView.updateListener.of((update) => {
            if (update.docChanged) {
                onChangeRef.current(update.state.doc.toString());
            }
            if (update.selectionSet && onCursorChangeRef.current) {
                const pos = update.state.selection.main.head;
                const line = update.state.doc.lineAt(pos);
                onCursorChangeRef.current({
                    lineNumber: line.number,
                    column: pos - line.from + 1,
                });
            }
        });

        const extensions: Extension[] = [
            lineNumbers(),
            highlightActiveLine(),
            highlightActiveLineGutter(),
            ...(ytext ? [] : [history()]),
            bracketMatching(),
            closeBrackets(),
            indentOnInput(),
            syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
            keymap.of([...defaultKeymap, ...(ytext ? yUndoManagerKeymap : historyKeymap), ...closeBracketsKeymap]),
            languageCompartment.current.of([]),
            themeCompartment.current.of(themeExtensions),
            fontCompartment.current.of(makeFontTheme(fontSize)),
            ...extraExtensions,
            // Keep the workspace's derived file state (AI context, local recovery,
            // dirty tracking) current for BOTH standalone and Yjs-managed edits.
            updateListener,
        ];

        if (ytext) {
            // Yjs-managed document: yCollab handles content sync + remote cursors
            extensions.push(yCollab(ytext, awareness || null));
        }

        const state = EditorState.create({
            // yCollab observes subsequent changes; it does not hydrate EditorState.
            // Both documents must start with identical text or positions diverge.
            doc: ytext ? ytext.toString() : content,
            extensions,
        });

        const view = new EditorView({ state, parent: containerRef.current });
        viewRef.current = view;
        void langConfig?.codemirror().then(extensions => {
            if (!disposed) view.dispatch({ effects: languageCompartment.current.reconfigure(extensions) });
        }).catch(() => { /* Editing remains available if highlighting cannot load. */ });

        return () => { disposed = true; view.destroy(); viewRef.current = null; };
        // `ytext`/`awareness` belong here: they are baked into the yCollab extension at
        // EditorState.create time, so a new Y.Text (switching the active file, or the doc
        // being replaced on a room change) needs a fresh view. Keying only on `language`
        // left the view bound to the previous document — edits went somewhere nothing
        // else was reading, and switching files showed stale content.
    }, [language, ytext, awareness]);

    // Sync content from external updates (e.g., switching active file)
    useEffect(() => {
        if (ytext) return; // Yjs manages content
        const view = viewRef.current;
        if (!view) return;
        const currentContent = view.state.doc.toString();
        if (currentContent !== content) {
            view.dispatch({
                changes: { from: 0, to: currentContent.length, insert: content },
            });
        }
    }, [content, ytext]);

    // Update font size dynamically via compartment
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({
            effects: fontCompartment.current.reconfigure(makeFontTheme(fontSize)),
        });
    }, [fontSize]);

    // Update theme dynamically via compartment
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({
            effects: themeCompartment.current.reconfigure(themeExtensions),
        });
    }, [themeExtensions]);

    return (
        <div ref={containerRef} className="h-full w-full overflow-hidden" />
    );
};

export default CodeMirrorEditor;

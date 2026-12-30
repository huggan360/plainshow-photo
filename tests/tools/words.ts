// Every text the interface can show, read from the code, so no translation is forgotten.
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
const skip = new Set(['PlainShow Photo', 'RGB', 'RAW', 'Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Nothing here.', 'Exif', 'Delete', 'Alt', 'Left, Right', 'Cloud']);
const isText = (s: string) => s.length < 400 && (s === 'just now' || s === 'inverted' || /^1 [a-z]+ ago$/.test(s) || !s.startsWith('Ctrl ') && /^[A-Z][a-z]|^A |^\{n\} |^AI /.test(s) && !/^[A-Z][a-z]+-[A-Z]|^[A-Z][a-z]+[A-Z]\w+$/.test(s) && !skip.has(s));
export function words(root: string): string[] {
    const found = new Set<string>();
    for (const folder of ['core', 'ui', 'app', 'cloud']) for (const name of readdirSync(`${root}/src/${folder}`).filter((f) => /\.tsx?$/.test(f))) {
        const visit = (node: ts.Node) => { if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && isText(node.text)) found.add(node.text); ts.forEachChild(node, visit); };
        const text = readFileSync(`${root}/src/${folder}/${name}`, 'utf8'); visit(ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    }
    for (const color of ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta']) found.add(color);
    for (const file of ['desktop/segment.cpp', 'desktop/cloud.h', 'desktop/main.cpp']) for (const [, text] of readFileSync(`${root}/${file}`, 'utf8').matchAll(/(?:fail\(|problem = |Problem\{|progress\([^"\n]*, |"message", |\? QString\(\) : |isEmpty\(\)\) return )"([^"]+)"/g)) found.add(text);
    for (const file of ['Edits', 'Pictures'].map((f) => `Service/${f}`).concat('Controller/EditsController')) for (const [, text] of readFileSync(`${root}/cloud/lib/${file}.php`, 'utf8').matchAll(/RuntimeException\('([^']+)'/g)) found.add(text);
    return [...found].sort();
}
if (process.argv[1]?.endsWith('words.ts')) console.log(words(process.cwd()).join('\n'));

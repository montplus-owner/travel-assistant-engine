import {readFileSync} from 'node:fs';
export const load=n=>JSON.parse(readFileSync(new URL('../contract/'+n,import.meta.url),'utf8'));
export const clone=o=>JSON.parse(JSON.stringify(o));

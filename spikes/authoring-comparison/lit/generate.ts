import { generateApproval } from '../../lit-frontend/approval.ts';

const source = await Deno.readTextFile(new URL('./view.jessie', import.meta.url));
await Deno.writeTextFile(new URL('./approval.json', import.meta.url), JSON.stringify(await generateApproval(source), null, 2) + '\n');

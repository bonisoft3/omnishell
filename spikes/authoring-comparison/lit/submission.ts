export const route = {
  path: '/', screen: 'players', nav: { label: 'Players' },
  files: { html: 'players.html', css: 'players.css', handlers: [] },
};

export const files: Record<string, string> = {
  'players.html': await Deno.readTextFile(new URL('./players.html', import.meta.url)),
  'players.css': '',
};

export async function presentation(server: boolean) {
  const { templateBoundary } = await import('../../lit-frontend/boundary.ts');
  const { presentation: attach } = await import('../../lit-frontend/adapter.ts');
  const source = await Deno.readTextFile(new URL('./view.jessie', import.meta.url));
  const approval = JSON.parse(await Deno.readTextFile(new URL('./approval.json', import.meta.url)));
  return attach(await templateBoundary(source, approval), server);
}

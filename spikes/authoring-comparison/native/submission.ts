export const route = {
  path: '/', screen: 'players', nav: { label: 'Players' },
  files: {
    html: 'players.html', css: 'players.css', handlers: [],
    renderers: ['uppercase.js', 'goal-count.js', 'leader.js'],
  },
};

export const files: Record<string, string> = { 'players.css': '' };
for (const name of [route.files.html, ...route.files.renderers]) {
  files[name] = await Deno.readTextFile(new URL(name, import.meta.url));
}

export async function presentation(_server: boolean) { return undefined; }

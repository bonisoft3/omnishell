// A compiled Mecha reducer stepped here as PLV8 steps it: the compiler's
// source evaluates once, in a hardened compartment, to a factory, and each
// command makes its step from it under a fresh fuel budget. An app's tests
// take the source pronto emitted (.pronto/mecha-reducers.json) and never the
// compiler.
import { evaluateCaged } from "../interpreter/jessie.js";
import { METER } from "../instrument.ts";

type Runner = {
  reset: (limit: number) => void;
  run: (json: string) => string;
};
const runners = new Map<string, Promise<Runner>>();

// Each command starts with a fresh rules closure and budget, just like PLV8,
// while reusing the compartment and hardened spec across invocations.
export async function mechaExecutor(source: string, fuel: number): Promise<(input: unknown) => unknown> {
  let cached = runners.get(source);
  if (!cached) {
    let spent = 0;
    let limit = fuel;
    const reset = (n: number) => {
      spent = 0;
      limit = n;
    };
    cached = evaluateCaged(source, {
      [METER]: () => {
        spent++;
        if (spent > limit) throw new RangeError(`Jessie fuel limit exceeded (${limit} steps)`);
      },
    }).then((make) => ({ reset, run: (json: string) => (make as () => (json: string) => string)()(json) }));
    runners.set(source, cached);
    // Eviction releases the cache's reference; live sessions retain their runner.
    if (runners.size > 32) runners.delete(runners.keys().next().value!);
  }
  const runner = await cached;
  return input => {
    runner.reset(fuel);
    return JSON.parse(runner.run(JSON.stringify(input)));
  };
}

export async function executeMecha(source: string, fuel: number, input: unknown): Promise<unknown> {
  return (await mechaExecutor(source, fuel))(input);
}

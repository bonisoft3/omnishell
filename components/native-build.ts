import { join } from "node:path";

type Control = { kind: string; screen: string; dom: unknown };

// One static entry lets the serving graph stay independent of private DOM IDs.
export async function bundleNativeControls(scratch: string, screens: string[], controls: Record<string, Control>) {
	const imports: string[] = [];
	const ownership = Object.fromEntries(screens.map(screen => [screen, Object.create(null)]));
	const bindings: string[] = [];
	for (const [key, spec] of Object.entries(controls)) {
		if (!/^[a-z][a-z0-9_]*$/.test(key)) throw Error("Invalid component key: " + key);
		const name = "interaction_" + key;
		imports.push("import * as " + name + " from './shell/hatches/" + name + ".js';");
		if (!Object.hasOwn(ownership, spec.screen)) throw Error("Missing screen for " + name + ": " + spec.screen);
		ownership[spec.screen][name] = { dom: spec.dom };
		bindings.push("nativeScreens[" + JSON.stringify(spec.screen) + "]." + name + ".module=" + name + ";");
	}
	const data = JSON.stringify(ownership);
	await Deno.writeTextFile(join(scratch, "output/ownership.json"), data);
	await Deno.writeTextFile(
		join(scratch, "registry.js"),
		[...imports, "export const nativeScreens=" + data + ";", ...bindings].join("\n"),
	);
	const bundle = await new Deno.Command("deno", {
		cwd: scratch,
		args: [
			"bundle",
			"--no-config",
			"--no-remote",
			"--no-npm",
			"--platform=browser",
			"--minify",
			"registry.js",
			"-o",
			"output/components.js",
		],
	}).output();
	if (!bundle.success) throw Error(new TextDecoder().decode(bundle.stderr));
	if (Object.values(controls).some(spec => spec.kind !== "basecoat-control")) {
		const license = await Deno.readTextFile(new URL("./ui-sdk/THIRD_PARTY_LICENSES.txt", import.meta.url));
		const file = join(scratch, "output/components.js");
		await Deno.writeTextFile(file, "/*!\n" + license.replaceAll("*/", "* /") + "\n*/\n" + await Deno.readTextFile(file));
	}
}

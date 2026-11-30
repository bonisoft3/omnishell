import assert from "node:assert/strict";
import {
	HandoffViolation,
	type History,
	replayBrowser,
	replayRecorder,
} from "./handoff-history.ts";
import histories from "./fixtures/handoff-histories.json" with { type: "json" };

for (const variant of ["browser", "recorder", "interleaved"] as const) {
	const kind = variant === "interleaved" ? "browser" : variant;
	Deno.test({
		name: `generated ${variant} histories preserve handoff ownership`,
		sanitizeOps: false,
		sanitizeResources: false,
		async fn() {
			const cases = (histories as History[]).filter((history) =>
				history.kind === kind
			);
			assert.equal(cases.length, kind === "browser" ? 343 : 20);
			for (const history of cases) {
				try {
					if (kind === "browser") {
						await replayBrowser(
							history.events,
							undefined,
							variant === "interleaved",
						);
					} else await replayRecorder(history.events);
				} catch (error) {
					if (!(error instanceof HandoffViolation)) throw error;
					throw new Error(`${JSON.stringify(history)}: ${error.message}`, {
						cause: error,
					});
				}
			}
		},
	});
}

/// <reference lib="dom" />
import type { Page } from "npm:playwright@1.65.1";

const navigated = (error: unknown) =>
	error instanceof Error &&
	/Execution context was destroyed|Cannot find context with specified id/.test(error.message);

// Subscribe before reading. A change during the Playwright round trip belongs
// to the next read, even when no further events arrive.
export async function until<T>(
	page: Page,
	read: () => Promise<T | false>,
	{ timeout = 30_000, label = "browser condition", attributes }: {
		timeout?: number;
		label?: string;
		attributes?: string[];
	} = {},
): Promise<T> {
	const deadline = performance.now() + timeout;
	do {
		try {
			const result = await watchDocument(page, read, attributes, deadline - performance.now());
			if (result !== false) return result;
			break;
		} catch (error) {
			if (!navigated(error) || page.isClosed()) throw error;
		}
	} while (performance.now() < deadline);
	throw Error(`Timed out after ${timeout}ms waiting for ${label}`);
}

async function watchDocument<T>(
	page: Page,
	read: () => Promise<T | false>,
	attributes: string[] | undefined,
	remaining: number,
): Promise<T | false> {
	const changes = await page.evaluateHandle(({ timeout, attributes }) => {
		let dirty = false;
		let resume: (() => void) | undefined;
		let expired = false;
		const notify = () => {
			if (expired) return;
			dirty = true;
			resume?.();
		};
		const observer = new MutationObserver(notify);
		observer.observe(document, {
			subtree: true,
			childList: true,
			characterData: true,
			attributes: true,
			attributeFilter: attributes,
		});
		const controller = new AbortController();
		const { signal } = controller;
		const runtime = globalThis as typeof globalThis & { __prontoProgress?: EventTarget; navigation?: EventTarget };
		const progress = runtime.__prontoProgress ??= new EventTarget();
		progress.addEventListener("change", notify, { signal });
		// Element load events stop at document, even during capture.
		document.addEventListener("load", notify, { capture: true, signal });
		for (
			const name of [
				"afterprint",
				"input",
				"focusin",
				"focusout",
				"toggle",
				"change",
				"load",
				"resize",
				"transitionend",
				"animationend",
				"animationcancel",
				"transitioncancel",
				"error",
				"hashchange",
				"popstate",
			]
		) {
			globalThis.addEventListener(name, notify, { capture: true, signal });
		}
		document.fonts.addEventListener("loadingdone", notify, { signal });
		document.fonts.addEventListener("loadingerror", notify, { signal });
		runtime.navigation?.addEventListener("currententrychange", notify, { signal });
		const timer = setTimeout(() => {
			expired = true;
			resume?.();
		}, timeout);
		return {
			async next() {
				if (!dirty && !expired) await new Promise<void>((resolve) => resume = resolve);
				resume = undefined;
				const changed = dirty;
				dirty = false;
				return changed;
			},
			close() {
				clearTimeout(timer);
				observer.disconnect();
				controller.abort();
			},
		};
	}, { timeout: remaining, attributes });
	try {
		do {
			const result = await read();
			if (result !== false) return result;
		} while (await changes.evaluate((watch) => watch.next()));
		return false;
	} finally {
		try {
			await changes.evaluate((watch) => watch.close());
		} catch (error) {
			// Destroying the document already released its observer and listeners.
			if (!navigated(error) && !page.isClosed()) throw error;
		} finally {
			await changes.dispose();
		}
	}
}

// Runs inside until(). Web Animations can finish without a CSS event.
export function visualAssetsReady() {
	if (document.fonts.status !== "loaded" || Array.from(document.images).some((image) => !image.complete)) {
		return false;
	}
	const running = document.getAnimations().find((animation) =>
		animation.playState === "running" && animation.effect?.getTiming().iterations !== Infinity
	);
	if (!running) return true;
	const { __prontoProgress: progress } = globalThis as typeof globalThis & {
		__prontoProgress: EventTarget & { animations?: WeakSet<Promise<Animation>> };
	};
	const pending = progress.animations ??= new WeakSet();
	const finished = running.finished;
	if (!pending.has(finished)) {
		pending.add(finished);
		const notify = () => progress.dispatchEvent(new Event("change"));
		finished.then(notify, notify);
	}
	return false;
}

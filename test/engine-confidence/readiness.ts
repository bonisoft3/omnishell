/// <reference lib="dom" />
export function navigationTransport(): string {
	return (performance.getEntriesByType("navigation")[0] as
		| PerformanceNavigationTiming
		| undefined)?.nextHopProtocol ?? "";
}

export function prontoReady(): boolean {
	if (
		!document.querySelector(".shell-screen:not([hidden]):not([inert]) .screen")
	) return false;
	if (document.querySelector("[data-served]")) return false;
	if (
		Array.from(document.querySelectorAll('[data-pending="true"]')).some((el) =>
			!el.closest(".shell-screen[hidden]")
		)
	) return false;
	const busyFn = (globalThis as unknown as {
		__prontoBusy?: () => { regions: number; waits: number };
	}).__prontoBusy;
	const busy = busyFn?.();
	return Boolean(busy && busy.regions === 0 && busy.waits === 0);
}

export function presented(): boolean {
	const screen = document.querySelector(
		".shell-screen:not([hidden]):not([inert])",
	);
	if (!screen || screen.getBoundingClientRect().height === 0) return false;
	for (let node: Element | null = screen; node; node = node.parentElement) {
		const style = getComputedStyle(node);
		if (
			style.opacity !== "1" || style.display === "none" ||
			style.visibility !== "visible"
		) return false;
	}
	return true;
}

export function localOrigin(value: string): string {
	const url = new URL(value);
	if (!["localhost", "127.0.0.1", "caddy"].includes(url.hostname)) {
		throw Error("Pass an isolated local test origin");
	}
	return url.origin;
}

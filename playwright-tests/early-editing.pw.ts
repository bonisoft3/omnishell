import assert from "node:assert/strict";
import { chromium } from "npm:playwright@1.65.1";

Deno.test("early contenteditable edits survive adoption without repeating editing keys", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent('<div id="editor" contenteditable="true"></div>');
		await page.addScriptTag({
			content: await Deno.readTextFile(
				new URL("../interpreter/early-gestures.js", import.meta.url),
			),
		});
		await page.addScriptTag({
			type: "module",
			content: (await Deno.readTextFile(
				new URL("../interpreter/early-replay.js", import.meta.url),
			)) + "\nglobalThis.replay = replayEarlyGestures;",
		});
		await page.evaluate(() => {
			const editor = document.getElementById("editor")!;
			(globalThis as any).heard = [];
			for (const type of ["beforeinput", "input", "keydown"]) {
				editor.addEventListener(type, (event) => {
					(globalThis as any).heard.push({
						type,
						text: editor.textContent,
						prevented: event.defaultPrevented,
						...(event instanceof InputEvent
							? {
								inputType: event.inputType,
								data: event.data,
								isComposing: event.isComposing,
							}
							: {}),
					});
				});
			}
		});
		const editor = page.locator("#editor");
		await editor.click();
		await editor.pressSequentially("ab");
		await editor.press("ArrowLeft");
		await editor.press("Backspace");
		await editor.pressSequentially("<&>");
		assert.equal(await editor.textContent(), "<&>b");
		assert.deepEqual(await page.evaluate(() => (globalThis as any).heard), []);
		const before = await page.evaluate(() => ({
			anchor: document.getSelection()!.anchorOffset,
			focus: document.getSelection()!.focusOffset,
		}));
		await editor.evaluate((el) =>
			el.replaceChildren(document.createTextNode("server"))
		);
		await page.evaluate(() =>
			(globalThis as any).replay(document, async () => {})
		);
		assert.equal(await editor.textContent(), "<&>b");
		assert.equal(await editor.locator("*").count(), 0);
		assert.deepEqual(await page.evaluate(() => (globalThis as any).heard), [{
			type: "input",
			text: "<&>b",
			prevented: false,
			inputType: "insertText",
			data: ">",
			isComposing: false,
		}]);
		assert.deepEqual(
			await page.evaluate(() => ({
				anchor: document.getSelection()!.anchorOffset,
				focus: document.getSelection()!.focusOffset,
			})),
			before,
		);
		await editor.pressSequentially("live");
		assert.equal(await editor.textContent(), "<&>liveb");
	} finally {
		await browser.close();
	}
});

Deno.test("early rich text retains nodes and backward selection without an HTML sink", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(
			'<div id="editor" contenteditable="true"><b>bold</b> tail</div>',
		);
		await page.addScriptTag({
			content: await Deno.readTextFile(
				new URL("../interpreter/early-gestures.js", import.meta.url),
			),
		});
		await page.addScriptTag({
			type: "module",
			content: (await Deno.readTextFile(
				new URL("../interpreter/early-replay.js", import.meta.url),
			)) + "\nglobalThis.replay=replayEarlyGestures;",
		});
		await page.evaluate(() => {
			const el = document.getElementById("editor")!;
			document.getSelection()!.setBaseAndExtent(
				el.lastChild!,
				4,
				el.firstChild!.firstChild!,
				1,
			);
			el.dispatchEvent(
				new InputEvent("input", {
					bubbles: true,
					inputType: "insertFromPaste",
					data: null,
				}),
			);
			el.replaceChildren(document.createTextNode("server"));
		});
		await page.evaluate(() =>
			(globalThis as any).replay(document, async () => {})
		);
		assert.equal(await page.locator("#editor b").textContent(), "bold");
		assert.deepEqual(
			await page.evaluate(() => ({
				anchor: document.getSelection()!.anchorNode!.textContent,
				anchorOffset: document.getSelection()!.anchorOffset,
				focus: document.getSelection()!.focusNode!.textContent,
				focusOffset: document.getSelection()!.focusOffset,
			})),
			{ anchor: " tail", anchorOffset: 4, focus: "bold", focusOffset: 1 },
		);
	} finally {
		await browser.close();
	}
});

Deno.test("early editor commands remain ordered and replay restores the editing host", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(
			'<div id="editor" contenteditable="true"><b id="child">draft</b></div><button id="outside">Outside</button>',
		);
		await page.addScriptTag({
			content: await Deno.readTextFile(
				new URL("../interpreter/early-gestures.js", import.meta.url),
			),
		});
		await page.addScriptTag({
			type: "module",
			content: (await Deno.readTextFile(
				new URL("../interpreter/early-replay.js", import.meta.url),
			)) + "\nglobalThis.replay=replayEarlyGestures;",
		});
		await page.evaluate(() => {
			const editor = document.getElementById("editor")!;
			(globalThis as any).heard = [];
			editor.addEventListener(
				"input",
				(event) =>
					(globalThis as any).heard.push([
						"input",
						(event.target as Element).id,
						editor.textContent,
					]),
			);
			editor.addEventListener(
				"keydown",
				(event) =>
					(globalThis as any).heard.push([
						"key",
						event.key,
						event.ctrlKey,
						editor.textContent,
					]),
			);
			document.getSelection()!.setBaseAndExtent(
				editor.firstChild!.firstChild!,
				2,
				editor.firstChild!.firstChild!,
				2,
			);
			document.getElementById("child")!.dispatchEvent(
				new InputEvent("input", {
					bubbles: true,
					inputType: "insertText",
					data: "t",
				}),
			);
		});
		await page.locator("#editor").press("Control+Enter");
		await page.locator("#editor").press("Escape");
		await page.locator("#outside").focus();
		await page.locator("#editor").evaluate((el) =>
			el.replaceChildren(document.createTextNode("server"))
		);
		await page.evaluate(() =>
			(globalThis as any).replay(document, async () => {})
		);
		assert.equal(await page.locator("#editor b").textContent(), "draft");
		assert.deepEqual(await page.evaluate(() => (globalThis as any).heard), [
			["input", "editor", "draft"],
			["key", "Enter", true, "draft"],
			["key", "Escape", false, "draft"],
		]);
		assert.equal(
			await page.locator("#outside").evaluate((el) =>
				el === document.activeElement
			),
			true,
		);
	} finally {
		await browser.close();
	}
});


for (const key of ["ArrowLeft", "Shift+ArrowLeft", "selectionchange"]) {
  Deno.test(`early editor preserves ${key} selection after the final input`, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<div id="editor" contenteditable="true"></div>');
      await page.addScriptTag({content: await Deno.readTextFile(new URL("../interpreter/early-gestures.js", import.meta.url))});
      await page.addScriptTag({type: "module", content: (await Deno.readTextFile(new URL("../interpreter/early-replay.js", import.meta.url))) + "\nglobalThis.replay = replayEarlyGestures;"});
      const editor = page.locator("#editor");
      await editor.click();
      await editor.pressSequentially("abc");
      if (key === "selectionchange") {
        await editor.evaluate(el => new Promise<void>(resolve => {
          document.addEventListener("selectionchange", () => resolve(), {once: true});
          document.getSelection()!.setBaseAndExtent(el.firstChild!, 0, el.firstChild!, 2);
        }));
      } else await editor.press(key);
      const before = await page.evaluate(() => ({anchor: document.getSelection()!.anchorOffset, focus: document.getSelection()!.focusOffset}));
      assert.equal(before.focus, 2);
      await editor.evaluate(el => el.replaceChildren(document.createTextNode("server")));
      await page.evaluate(() => (globalThis as any).replay(document, async () => {}));
      assert.equal(await editor.textContent(), "abc");
      assert.deepEqual(await page.evaluate(() => ({anchor: document.getSelection()!.anchorOffset, focus: document.getSelection()!.focusOffset})), before);
    } finally { await browser.close(); }
  });
}

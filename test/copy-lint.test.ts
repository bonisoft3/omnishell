import { describe, expect, it } from "@test/harness"
import { copyLint, unwitnessedControls } from "../interpreter/lint.ts"

const region = '<div id="answers" data-live="answer"><template data-item><data data-copy="{value}" data-copy-answer="{ask}"></data></template></div>'

const asking = (from: string) => `<form data-entity="ask" data-action="create"><button data-copy-from="${from}">Copy</button></form>`

describe("copyLint", () => {
  it("admits a button's own text, and an answer in the region a button names", () => {
    expect(copyLint('<button type="button" data-copy="{pix}">Copy</button>')).toEqual([])
    expect(copyLint(asking("answers") + region)).toEqual([])
    expect(copyLint(`<ul data-on-click="ask"><button type="button" data-copy-from="answers">Copy</button></ul>${region}`)).toEqual([])
  })

  it("finds an answer in the named template a region stamps", () => {
    const template = (name: string) => `<template data-item data-name="${name}"><data data-copy="{value}" data-copy-answer="{ask}"></data></template>`
    const stamped = `${asking("answers")}<div id="answers" data-live="answer" data-template="reply"></div>`
    expect(copyLint(stamped + template("reply"))).toEqual([])
    expect(copyLint(stamped + template("other"))).toHaveLength(1)
    const nested = '<template data-item data-name="reply"><span data-live="other"><data data-copy="{value}" data-copy-answer="{ask}"></data></span></template>'
    expect(copyLint(stamped + nested)).toHaveLength(1)
  })

  it("refuses a button whose answer can never come", () => {
    expect(copyLint(asking("elsewhere") + region)[0]).toContain('data-copy-from="elsewhere" names no')
    expect(copyLint(`${asking("answers")}<div id="answers" data-live="answer"></div>`)).toHaveLength(1)
  })

  it("refuses a button whose press reaches no one who could answer it", () => {
    const update = '<form data-entity="ask" data-action="update"><button data-copy-from="answers">Copy</button></form>'
    const machine = '<div data-live="ask" data-machine="ask"><button type="button" data-copy-from="answers">Copy</button></div>'
    for (const button of [update, machine]) expect(copyLint(button + region)[0]).toContain("takes its press to the server")
  })

  it("refuses the attributes where the terminal reads none", () => {
    expect(copyLint('<span data-copy="{pix}"></span>')).toHaveLength(1)
    expect(copyLint('<data data-copy-answer="{ask}"></data>')).toHaveLength(1)
    expect(copyLint(`<a data-on-click="ask" data-copy-from="answers">Copy</a>${region}`)).toHaveLength(1)
  })
})

describe("a copy button's wiring", () => {
  it("is its own text, while one that waits for an answer still has to ask", () => {
    expect(unwitnessedControls('<button type="button" data-copy="{pix}">Copy</button>')).toEqual([])
    expect(unwitnessedControls('<button type="button" data-copy-from="answers">Copy</button>')).toHaveLength(1)
  })
})

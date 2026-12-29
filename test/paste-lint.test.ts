import { describe, expect, it } from "@test/harness"
import { screenFindings } from "../check-markup.ts"
import { pasteLint, unwitnessedControls } from "../interpreter/lint.ts"

const form = (button: string, field = '<input name="link">') => `<form data-entity="ask" data-action="create">${field}${button}</form>`

describe("pasteLint", () => {
  it("admits a button that names a text field of its form", () => {
    expect(pasteLint(form('<button type="button" data-paste="link">Paste</button>'))).toEqual([])
    expect(pasteLint(form('<button data-paste="link" data-paste-empty>Join</button>'))).toEqual([])
    expect(pasteLint(form('<button data-paste="link">Paste</button>', '<textarea name="link"></textarea>'))).toEqual([])
    expect(pasteLint(form('<button data-paste="link">Paste</button>', '<input type="url" name="link">'))).toEqual([])
  })

  it("refuses a button whose field is not there, is another form's, or takes no text", () => {
    const button = '<button data-paste="link">Paste</button>'
    expect(pasteLint(form(button, ""))[0]).toContain('data-paste="link" names')
    expect(pasteLint(form(button, "") + form(""))).toHaveLength(1)
    expect(pasteLint(form(button, '<input type="hidden" name="link">'))).toHaveLength(1)
    expect(pasteLint(form(button, '<input name="link"><input name="link">'))).toHaveLength(1)
  })

  // A browser holds minlength for what a reader typed, never for a script's value.
  it("refuses a field whose minlength a paste would pass by", () => {
    const found = pasteLint(form('<button data-paste="link">Paste</button>', '<input name="link" minlength="8">'))
    expect(found).toHaveLength(1)
    expect(found[0]).toContain("pattern")
  })

  // Regression: the terminal stops the browser's own submission of a form with
  // a data-action alone; another's put the clipboard's text in the address.
  it("refuses to submit a form the terminal does not", () => {
    const plain = (button: string) => `<form><input name="link">${button}</form>`
    expect(pasteLint(plain('<button data-paste="link">Paste</button>'))[0]).toContain("form[data-action]")
    expect(pasteLint(plain('<button type="button" data-paste="link">Paste</button>'))).toEqual([])
  })

  it("refuses the attributes where the terminal reads none", () => {
    expect(pasteLint('<button type="button" data-paste="link">Paste</button>')).toHaveLength(1)
    expect(pasteLint(form('<span data-paste="link"></span>'))).toHaveLength(1)
    expect(pasteLint(form('<button type="reset" data-paste="link">Paste</button>'))).toHaveLength(1)
    expect(pasteLint(form('<button data-paste-empty>Join</button>'))).toHaveLength(1)
  })

  it("refuses a press that means something else besides", () => {
    for (const other of ['data-copy="{pix}"', 'data-copy-from="answers"', 'data-on-click="ask"', 'commandfor="lobby"']) {
      expect(pasteLint(form(`<button type="button" data-paste="link" ${other}>Paste</button>`))[0]).toContain("one thing")
    }
  })
})

it("a paste button is wired by the field it names", () => {
  expect(unwitnessedControls(form('<button type="button" data-paste="link">Paste</button>'))).toEqual([])
})

it("the markup check reports a paste button that names no field", () => {
  const schema = { ask: { durability: "server", fields: [{ name: "id", type: "uuid", pk: true }, { name: "link", type: "text" }] } }
  const found = (field: string) => screenFindings("join.html", form(`<button data-paste="${field}">Paste</button>`), schema, new Set(), []).map((f) => f.message)
  expect(found("link")).toEqual([])
  expect(found("lnik")).toHaveLength(1)
})

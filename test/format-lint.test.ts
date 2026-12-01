import { describe, expect, it } from "@test/harness"
import { type Entity, formatBindings, formatLint } from "../interpreter/lint.ts"

// `number` is the one built-in format whose binding lint checks against
// declared schema column types. App renderers (such as `money`) are unrestricted.

const ledger: Entity = {
  table: "expense",
  durability: "server",
  fields: [
    { name: "id", type: "uuid", pk: true },
    { name: "note", type: "text" },
    { name: "amount", type: "decimal" },
    { name: "seats", type: "int" },
  ],
}

const one = (html: string) => formatBindings(html)[0]

describe("formatBindings", () => {
  it("binds each placeholder to the region whose row carries it", () => {
    expect(formatBindings('<ul data-live="expense"><template data-item><li data-text="{amount} de {note}" data-text-format="money"></li></template></ul>'))
      .toEqual([
        { format: "money", expr: "amount", table: "expense" },
        { format: "money", expr: "note", table: "expense" },
      ])
  })

  it("resolves a nested region against its own table, not the one around it", () => {
    // The tag stack exists for this case: a checker reading the outermost
    // data-live would grade a nested list's columns against the wrong entity.
    expect(
      formatBindings(
        '<ul data-live="category"><template data-item><li>' +
          '<ol data-live="expense"><template data-item><li data-text="{amount}" data-text-format="money"></li></template></ol>' +
          "</li></template></ul>",
      ),
    ).toEqual([{ format: "money", expr: "amount", table: "expense" }])
  })

  it("binds a region's own data-text in that region's context", () => {
    // bindTexts is handed the region as its scope and matches it, so the
    // region's own binding reads its own row and not its parent's.
    expect(one('<ul data-live="category"><span data-live="expense" data-text="{amount}" data-text-format="money"></span></ul>'))
      .toEqual({ format: "money", expr: "amount", table: "expense" })
  })

  it("reports a binding under no region with no table", () => {
    expect(one('<p data-text="{msg.total}" data-text-format="money"></p>'))
      .toEqual({ format: "money", expr: "msg.total", table: undefined })
  })

  it("scans no markup a comment or a script holds", () => {
    expect(formatBindings('<!-- <p data-text="{x}" data-text-format="money"></p> -->')).toEqual([])
  })
})

describe("formatLint", () => {
  it("accepts portable numeric carriers for number formatting", () => {
    for (const type of ["int32", "int64", "double", "decimal"]) {
      const entity = { ...ledger, fields: [{ name: "value", type }] }
      expect(formatLint({ format: "number", expr: "value", table: "expense" }, entity)).toBe(null)
    }
  })

  it("leaves money to app renderers with no #Field declaration", () => {
    // Regression: currency formatting is authored as an app renderer rather
    // than a built-in column attribute, so format="money" must never be refused
    // for lacking a column.money declaration or appearing outside a region.
    expect(formatLint({ format: "money", expr: "amount", table: "expense" }, ledger)).toBe(null)
    expect(formatLint({ format: "money", expr: "msg.total", table: "expense" }, ledger)).toBe(null)
    expect(formatLint({ format: "money", expr: "total", table: undefined }, undefined)).toBe(null)
  })

  it("holds number to a declared column's type and to nothing else", () => {
    expect(formatLint({ format: "number", expr: "seats", table: "expense" }, ledger)).toBe(null)
    expect(formatLint({ format: "number", expr: "note", table: "expense" }, ledger))
      .toBe('data-text-format="number" reads {note}, which is text on "expense"')
    // A derived column — data-project's index, count and lanes — is a number
    // the schema never mentions, and a rule refusing it would be a rule about
    // the wrong layer.
    expect(formatLint({ format: "number", expr: "place", table: "expense" }, ledger)).toBe(null)
    expect(formatLint({ format: "number", expr: "param.page", table: undefined }, undefined)).toBe(null)
  })

  it("holds no other format to a declaration", () => {
    // datetime formats any text, plain formats none, and a renderer is the
    // app's own module.
    for (const format of ["plain", "datetime", "date", "date-medium", "time", "markdown"]) {
      expect(formatLint({ format, expr: "note", table: "expense" }, ledger)).toBe(null)
    }
  })
})

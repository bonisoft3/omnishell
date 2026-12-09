import { describe, expect, it } from "@test/harness"
import { parseFilter, parseFilterSpec, routeOf } from "../interpreter/fragment.js"

describe("membership filters", () => {
  it("keeps quoted commas and escaped quotes as members", () => {
    const spec = parseFilterSpec('status=in.(drafting,"a,b","a\\\"b")')
    expect(spec).toEqual([{ col: "status", op: "in", values: ["drafting", "a,b", 'a"b'] }])
    expect(routeOf(spec, [], undefined)).toBe("view")
  })
  it("matches members without treating SQL null as the text null", () => {
    const [matches] = parseFilter("status=in.(drafting,illustrating,null)")!
    expect(matches({ status: "drafting" })).toBe(true)
    expect(matches({ status: "done" })).toBe(false)
    expect(matches({ status: null })).toBe(false)
    expect(matches({ status: "null" })).toBe(true)
  })
  it("refuses malformed lists instead of widening the query", () => {
    for (const filter of ['x=in.()', 'x=in.(a,)', 'x=in.("a)', 'x=in.(a,,b)']) {
      expect(parseFilterSpec(filter)).toBe(null)
    }
  })
})

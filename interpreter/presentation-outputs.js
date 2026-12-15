import { rebuildDetail } from "./hatch.js";
import { ProgramError } from "./fragment.js";

function dataDetail(shape, value) {
  if (shape.type !== "object" && shape.type !== "array") return value;
  if (value === null || typeof value !== "object") throw new ProgramError("presentation output needs data");
  const array = shape.type === "array";
  if (array ? !Array.isArray(value) || value.length > shape.maxItems
    : Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new ProgramError("presentation output needs plain data");
  }
  const out = array ? [] : {};
  const keys = Reflect.ownKeys(value);
  if (keys.length > (array ? shape.maxItems + 1 : Object.keys(shape.fields).length)) {
    throw new ProgramError("presentation output has too many fields");
  }
  for (const key of keys) {
    if (array && key === "length") continue;
    const field = array && /^(0|[1-9][0-9]*)$/.test(String(key)) ? shape.items : shape.fields?.[key];
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !field || !Object.hasOwn(descriptor, "value")) {
      throw new ProgramError("presentation output has an undeclared field or accessor");
    }
    Object.defineProperty(out, key, { value: dataDetail(field, descriptor.value), enumerable: true });
  }
  if (array) out.length = value.length;
  return out;
}

export function presentationOutputs(manifest) {
  const seats = new WeakMap();
  return {
    mount(row, id) {
      const region = row.closest("[data-live]");
      const candidates = [row, ...row.querySelectorAll("[data-presentation-leaf]")];
      const hosts = candidates.filter((host) => host.matches("[data-presentation-leaf]") && host.closest("[data-live]") === region);
      if (hosts.length === 0) return undefined;
      if (hosts.length !== 1) throw new ProgramError("presentation outputs require one host per row");
      const host = hosts[0];
      const raises = manifest[host.getAttribute("data-presentation-leaf")];
      if (!raises) throw new ProgramError("undeclared presentation producer");
      const routes = new Map();
      for (const [event, shape] of Object.entries(raises)) {
        const handler = host.getAttribute(`data-on-${event}`);
        if (`on${event}` in host || !handler || shape.type !== "object") {
          throw new ProgramError("invalid presentation output declaration");
        }
        routes.set(event, { shape, handler });
      }
      const seat = { routes, id };
      seats.set(host, seat);
      return {
        emit(event, detail) {
          if (seats.get(host) !== seat) throw new ProgramError("retired presentation producer");
          const route = routes.get(event);
          if (!route?.deliver) throw new ProgramError("undeclared or unbound presentation output");
          const rebuilt = rebuildDetail(route.shape, dataDetail(route.shape, detail));
          return route.deliver({ type: event, id, detail: rebuilt });
        },
        revoke() {
          if (seats.get(host) === seat) seats.delete(host);
        },
      };
    },
    bind(host, event, name, deliver) {
      const seat = seats.get(host);
      if (!seat) return false;
      const route = seat.routes.get(event);
      if (!route || route.handler !== name) throw new ProgramError("undeclared presentation consumer");
      route.deliver = deliver;
      return true;
    },
  };
}

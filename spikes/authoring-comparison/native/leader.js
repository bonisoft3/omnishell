(value) => Number(value) >= 2
  ? [{ tag: "span", attrs: { class: "leader-badge" }, children: ["Leader"] }]
  : [];

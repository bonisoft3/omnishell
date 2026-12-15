(key, rtl, current, items) => {
  const forward = (key === "ArrowRight") !== rtl;
  const index = items.indexOf(current);
  return items[(index + (forward ? 1 : -1) + items.length) % items.length];
}

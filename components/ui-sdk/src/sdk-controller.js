export function acquireSDKController(root, createController) {
  const previous = root.controller;
  if (previous != null) return {controller: previous, release() {}};
  const controller = createController();
  root.controller = controller;
  return {controller, release() {
    if (root.controller === controller) root.controller = previous;
  }};
}

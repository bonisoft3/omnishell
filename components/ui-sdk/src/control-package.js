import {mountControl, mountRepeatedControl} from './controls.js';

export function mountPackage(screen, environment, spec, mountNotifications) {
  if (spec?.version !== 1 || spec.kind !== 'sdk-control') throw Error('Control package needs version 1 and sdk-control kind');
  if (spec.repeated !== undefined) {
    return mountRepeatedControl(screen, environment, {family: spec.control, name: spec.name, repeated: spec.repeated, local: spec.local, static: spec.config});
  }
  return mountControl(screen, environment, {family: spec.control, name: spec.name, element: spec.element, binding: spec.binding, local: spec.local, static: spec.config, targets: spec.targets, commands: spec.commands}, mountNotifications);
}

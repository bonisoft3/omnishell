import { createRequire } from 'node:module';
import { packageScreen } from '../prepare.mjs';
const sdk = createRequire(new URL('../../../../components/ui-sdk/package.json', import.meta.url));
export const markup = {
  basecoat:
    '<div id="candidate" class="date-picker"><input type="date" hidden><input aria-label="Follow-up date" data-date-format="Y-m-d"><div class="popover"><button type="button" aria-expanded="false">Choose date</button><div data-popover aria-hidden="true"><div class="calendar"></div></div></div></div>',
  vercel:
    '<ui-date-picker id="candidate" locale="en-US"><ui-date-picker-input><input aria-label="Follow-up date"></ui-date-picker-input><ui-date-picker-trigger><button type="button">Choose date</button></ui-date-picker-trigger><ui-date-picker-content hidden></ui-date-picker-content></ui-date-picker>',
};
export async function prepareDate(name, dir) {
  const imports = name === 'basecoat'
    ? ['flatpickr', 'basecoat-css/basecoat', 'basecoat-css/popover', 'basecoat-css/date-picker']
    : [sdk.resolve('@ui-sdk/web/date-picker')];
  return packageScreen(dir, {
    name,
    field: 'query',
    widget: markup[name],
    imports,
    host: './dates/host.js',
  });
}

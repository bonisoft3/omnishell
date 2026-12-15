import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const targets = fileURLToPath(new URL('./targets.js', import.meta.url));
export const scopedTab = {
  name: 'bootstrap-screen-tab',
  setup(build) {
    build.onLoad({filter: /bootstrap\/js\/src\/tab\.js$/}, async ({path}) => {
      const source = await readFile(path, 'utf8');
      if (createHash('sha256').update(source).digest('hex') !== '1dd5af135f04ba10c23a2f3a2253022ccbe4da96bd345581f9c9c00ba7537ea9') throw Error('Review Bootstrap tab patch for the pinned source');
      const end = source.indexOf('/**\n * Data API implementation');
      const contents = 'import {panels} from ' + JSON.stringify(targets) + ';\n' +
        source.slice(0, end).replaceAll('SelectorEngine.getElementFromSelector(', 'panels.get(') + '\nexport default Tab;';
      return {contents, resolveDir:dirname(path)};
    });
  },
};

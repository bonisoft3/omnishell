import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {dirname} from 'node:path';

const hashes = {
  'LiveAnnouncer.mjs': '8718978874d413b3abcc7114f18128342fef5ece7fa38388d59953cb059fd787',
  'useComboBox.mjs': '584fffe7c3f5ee6cba85017368786186d16d157628e633a208ab7655ca6fd4df',
  'useComboBoxState.mjs': '7efeba2b62b0fa8b4ed689dffd22e4307ea846d12d9fcc986ac6ec02c37f557f',
};
function replace(source, before, after, count = 1) {
  assert.equal(source.split(before).length - 1, count, `Expected ${count} patch sites: ${before}`);
  return source.replaceAll(before, after);
}
function patch(name, source) {
  assert.equal(createHash('sha256').update(source).digest('hex'), hashes[name], `Pinned source changed: ${name}`);
  if (name === 'useComboBoxState.mjs') return replace(source,
    '            updateLastCollection();\n            triggerState.close();\n        }\n    }, [',
    '            updateLastCollection();\n        }\n        triggerState.close();\n    }, [');
  if (name === 'useComboBox.mjs') {
    source = replace(source, '    // VoiceOver has issues with announcing', `    let announcementScope = (0, $b3TGe$useRef)(null);
    (0, $b3TGe$useEffect)(()=>{
        const owner = new AbortController();
        announcementScope.current = owner;
        return ()=>owner.abort();
    }, []);
    // VoiceOver has issues with announcing`);
    return replace(source, '(announcement);', '(announcement, undefined, undefined, announcementScope.current.signal);', 3);
  }
  source = replace(source, 'function $a46cf152bb926da5$export$a9b970dcc4ae71a9(message, assertiveness = \'assertive\', timeout = $a46cf152bb926da5$var$LIVEREGION_TIMEOUT_DELAY) {', 'function $a46cf152bb926da5$export$a9b970dcc4ae71a9(message, assertiveness = \'assertive\', timeout = $a46cf152bb926da5$var$LIVEREGION_TIMEOUT_DELAY, signal) {\n    if (signal?.aborted) return;');
  source = replace(source, "        !(typeof IS_REACT_ACT_ENVIRONMENT === 'boolean' ? IS_REACT_ACT_ENVIRONMENT : typeof jest !== 'undefined')) setTimeout(()=>{\n            if ($a46cf152bb926da5$var$liveAnnouncer?.isAttached()) $a46cf152bb926da5$var$liveAnnouncer?.announce(message, assertiveness, timeout);\n        }, 100);\n        else $a46cf152bb926da5$var$liveAnnouncer.announce(message, assertiveness, timeout);", `        !(typeof IS_REACT_ACT_ENVIRONMENT === 'boolean' ? IS_REACT_ACT_ENVIRONMENT : typeof jest !== 'undefined')) {
            const cancel = ()=>clearTimeout(pending);
            const pending = setTimeout(()=>{
                signal?.removeEventListener('abort', cancel);
                if (!signal?.aborted && $a46cf152bb926da5$var$liveAnnouncer?.isAttached()) $a46cf152bb926da5$var$liveAnnouncer.announce(message, assertiveness, timeout, signal);
            }, 100);
            signal?.addEventListener('abort', cancel, {once: true});
        }
        else $a46cf152bb926da5$var$liveAnnouncer.announce(message, assertiveness, timeout, signal);`);
  source = replace(source, '} else $a46cf152bb926da5$var$liveAnnouncer.announce(message, assertiveness, timeout);', '} else $a46cf152bb926da5$var$liveAnnouncer.announce(message, assertiveness, timeout, signal);');
  source = replace(source, "    announce(message, assertiveness = 'assertive', timeout = $a46cf152bb926da5$var$LIVEREGION_TIMEOUT_DELAY) {\n        if (!this.node) return;", "    announce(message, assertiveness = 'assertive', timeout = $a46cf152bb926da5$var$LIVEREGION_TIMEOUT_DELAY, signal) {\n        if (!this.node || signal?.aborted) return;");
  return replace(source, "        if (message !== '') setTimeout(()=>{\n            node.remove();\n        }, timeout);", `        let pending;
        const cancel = ()=>{
            clearTimeout(pending);
            signal?.removeEventListener('abort', cancel);
            node.remove();
        };
        signal?.addEventListener('abort', cancel, {once: true});
        if (message !== '') pending = setTimeout(cancel, timeout);`);
}
export function lifecycleCandidate() {
  const applied = [];
  return {applied, plugin: {name: 'react-aria-lifecycle-candidate', setup(builder) {
    builder.onLoad({filter: /\/dist\/private\/(live-announcer|combobox)\/(LiveAnnouncer|useComboBox|useComboBoxState)\.mjs$/}, async ({path}) => {
      const name = path.split('/').at(-1);
      applied.push(name);
      return {contents: patch(name, await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path)};
    });
  }}};
}

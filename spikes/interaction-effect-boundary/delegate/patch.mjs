import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export const relative='react-aria/dist/private/selection/ListKeyboardDelegate.mjs';
export async function patchedSource(path){
 const source=await readFile(path,'utf8');
 const hash=createHash('sha256').update(source).digest('hex');
 if(hash!=='778998712fb7825d03654a7fc1c866b353bc43e6109c78bc1fb910260980ca06')throw new Error(`Unexpected delegate source ${hash}`);
 const begin=source.indexOf('    isReversed(key) {');
 const end=source.indexOf('    getKeyBelow(key, options)',begin);
 let result=source.slice(0,begin)+`    isReversed(key) {
        const current = this.layoutDelegate.getItemRect(key);
        if (!current) return false;
        const nextKey = this.getNextKey(key);
        if (nextKey != null) {
            const next = this.layoutDelegate.getItemRect(nextKey);
            return next ? current.y > next.y : false;
        }
        const previousKey = this.getPreviousKey(key);
        const previous = previousKey == null ? null : this.layoutDelegate.getItemRect(previousKey);
        return previous ? previous.y > current.y : false;
    }
    isScrollable() {
        if (this.layoutDelegate.isScrollable) return this.layoutDelegate.isScrollable();
        const menu = this.ref.current;
        return !menu || (0, $901761b40e390936$export$2bb74740c4e19def)(menu);
    }
`+source.slice(end);
 const guard='if (menu && !(0, $901761b40e390936$export$2bb74740c4e19def)(menu))';
 if(result.split(guard).length!==3)throw new Error('Unexpected page guard count');
 result=result.replaceAll('        let menu = this.ref.current;\n','').replaceAll(guard,'if (!this.isScrollable())');
 return {source:result,hash};
}

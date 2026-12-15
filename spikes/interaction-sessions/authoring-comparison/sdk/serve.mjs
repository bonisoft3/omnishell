import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'dist');
const port=Number(process.env.PORT||4312);
createServer(async(req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 if(pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
 const relative=pathname==='/'?'index.html':pathname.replace(/^\/+/, '');
 const file=path.resolve(root,relative);
 if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{const body=await readFile(file);res.writeHead(200,{'content-type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':'application/octet-stream'});res.end(body);}catch(error){if(error.code!=='ENOENT')throw error;res.writeHead(404);res.end('Not found');}
}).listen(port,'127.0.0.1',()=>console.log(`AFTERHOURS: http://127.0.0.1:${port}`));

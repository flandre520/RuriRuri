// Reuse the original web renderer, with its own browser storage namespace.
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=here;
const req=createRequire(path.join(root,'package.json'));
const load=name=>import(pathToFileURL(req.resolve(name)));
const {build}=await load('vite');
const {default:tailwind}=await load('@tailwindcss/vite');
const {default:react}=await load('@vitejs/plugin-react');
const out=await build({
  configFile:false,root,base:'./',cacheDir:path.join(here,'node_modules','.vite-preview'),
  plugins:[react(),tailwind(),{
    name:'separate-storage', enforce:'pre',
    transform(source,id){
      if(id.endsWith('/storage.ts') || id.endsWith('/ImportModal.tsx')){
        return source.replaceAll(/\b(ruriruri|memeflow)_/g,'slint_preview_$1_');
      }
    },
  }],
  build:{write:false,emptyOutDir:false,outDir:path.join(here,'dist','web-preview'),modulePreload:false,
    cssCodeSplit:false,assetsInlineLimit:1000000}
});
const parts=out.output;
const scripts=parts.filter(p=>p.type==='chunk');
const styles=parts.filter(p=>p.fileName.endsWith('.css'));
if(scripts.length!==1 || styles.length!==1)throw Error("Expected a self-contained renderer");
const js=scripts[0].code.replaceAll(/<\/script/gi,'<\\/script');
const css=styles[0].source;
if(!js.includes('slint_preview_ruriruri_memes'))throw Error("Storage keys were not isolated");
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>RuriRuri · 离线预览</title><style>'+css+'</style></head><body><div id="root"></div><script type="module">'+js+'</script></body></html>';
fs.mkdirSync(path.join(here,'dist'),{recursive:true});
fs.writeFileSync(path.join(here,'dist/RuriRuri-Preview.html'),html);

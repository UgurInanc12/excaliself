import type { FrameContent } from "./model"

const tags = new Set(
  "a abbr address article aside b blockquote br button caption code col colgroup dd del details div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i img input kbd label legend li main mark nav ol optgroup option p picture pre progress s section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul".split(
    " ",
  ),
)
const attributes = new Set(
  "alt checked class colspan dir disabled for height hidden id lang max maxlength min multiple name open placeholder readonly required role rowspan selected step style title type value width".split(
    " ",
  ),
)
const raster = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/=]+$/i
const fieldTypes = new Set(
  "text button submit radio checkbox date number range search color".split(" "),
)

// A document without a browsing context never mounts the imported nodes.
// Serialize only newly constructed elements, never the original source.
function inert(frame: FrameContent) {
  const input = document.implementation.createHTMLDocument("")
  input.documentElement.innerHTML = frame.html
  const output = document.implementation.createHTMLDocument("")
  let count = 0
  function copy(source: Element, dest: Element, depth: number) {
    for (const a of source.attributes) {
      if (
        attributes.has(a.name) ||
        /^(aria|data)-[\w-]+$/.test(a.name) ||
        (source.localName === "img" && a.name === "src" && raster.test(a.value))
      )
        dest.setAttribute(a.name, a.value)
    }
    if (
      dest.localName === "input" &&
      !fieldTypes.has(dest.getAttribute("type") ?? "text")
    ) {
      dest.setAttribute("type", "text")
      dest.removeAttribute("value")
      dest.setAttribute("disabled", "")
    }
    if (["input", "form", "textarea"].includes(dest.localName))
      dest.setAttribute("autocomplete", "off")
    if (source.localName === "a") {
      dest.setAttribute("tabindex", "0")
      dest.setAttribute("role", "link")
    }
    if (depth > 100) return
    for (const child of source.childNodes) {
      if (++count > 20000) return
      if (child.nodeType === Node.TEXT_NODE)
        dest.append(child.textContent ?? "")
      if (
        child instanceof Element &&
        tags.has(child.localName) &&
        child.namespaceURI === "http://www.w3.org/1999/xhtml"
      ) {
        const next = output.createElement(child.localName)
        copy(child, next, depth + 1)
        dest.append(next)
      }
    }
  }
  copy(input.body, output.body, 0)
  const css =
    Array.from(input.querySelectorAll("style"), (s) => s.textContent).join(
      "\n",
    ) +
    "\n" +
    frame.css
  return { body: output.body, css: css.replaceAll("<", "\\3c ") }
}

export function inspectSelectors(frame: FrameContent) {
  const { body } = inert(frame)
  return frame.actions
    .filter((a) => {
      try {
        return !body.querySelector(a.selector)
      } catch {
        return true
      }
    })
    .map((a) => a.label)
}

// The only executable bytes are this fixed player. User selectors and state
// arrive as data after the parent verifies the current opaque frame window.
const bridge = `(()=>{
 let rules=[];
 const send=(type,data={})=>parent.postMessage({type,...data},'*');
 const fields=()=>document.querySelectorAll('input:not(:disabled),select,textarea');
 const keyOf=e=>e.name||e.id;
 const buttons=()=>Array.from(document.querySelectorAll('button[role=radio],button[role=switch],button[aria-pressed]'));
 const attr=b=>b.matches('[role=radio],[role=switch]')?'aria-checked':'aria-pressed';
 const selected=b=>b.getAttribute(attr(b))==='true';
 const group=b=>b.closest('[role=radiogroup]')||b.parentElement;
 const toggle=b=>{
  if(b.matches('[role=radio]')){
   for(const item of buttons())if(item.matches('[role=radio]')&&group(item)===group(b))item.setAttribute('aria-checked',String(item===b));
  }else b.setAttribute(attr(b),String(!selected(b)));
 };
 addEventListener('message',e=>{
  if(e.source!==parent||e.data?.type!=='frame:init')return;
  rules=e.data.rules;
  if(e.data.choices)buttons().forEach((b,i)=>b.setAttribute(attr(b),String(e.data.choices[i]===true)));
  for(const el of fields()){
    const key=keyOf(el);if(!key||!Object.hasOwn(e.data.values,key))continue;
    const v=e.data.values[key];
    if(el.type==='radio'||el.type==='checkbox')el.checked=el.value===v;else el.value=v;
  }
 });
 function snapshot(){
   const values=Object.create(null);
   for(const el of fields()){
     const key=keyOf(el);if(!key||key.length>80)continue;
     if(el.type==='radio'&&!el.checked)continue;
     values[key]=(el.type==='checkbox'&&!el.checked?'':el.value).slice(0,512);
   }
   for(const b of buttons()){
     const key=b.name||b.id;
     if(!key||key.length>80)continue;
     if(b.matches('[role=radio]')&&!selected(b))continue;
     values[key]=selected(b)?(b.value||'true').slice(0,512):'false';
   }
   return {values,choices:buttons().map(selected)};
 }
 function handle(e){
   const control=e.target.closest('button[role=radio],button[role=switch],button[aria-pressed]');
   if(control)toggle(control);
   const hits=rules.filter(r=>{try{return !!e.target.closest(r.selector)}catch{return false}});
   if(!hits.length){if(control)send('frame:state',snapshot());return;}
   e.preventDefault();
   send('frame:click',{ids:hits.map(r=>r.id),...snapshot()});
 }
 document.addEventListener('input',()=>send('frame:state',snapshot()));
 document.addEventListener('wheel',e=>{
   if(!e.ctrlKey&&!e.metaKey)return;
   e.preventDefault();send('frame:zoom',{x:e.clientX,y:e.clientY,dy:e.deltaY});
 },{passive:false});
 document.addEventListener('submit',e=>e.preventDefault());
 document.addEventListener('click',handle);
 document.addEventListener('keydown',e=>{if(e.key==='Escape')send('frame:close');else if(e.key==='Enter'&&e.target.closest('a'))handle(e)});
 send('frame:ready');
})()`

export function previewDocument(frame: FrameContent, play = false) {
  const { body, css } = inert(frame)
  const nonce = crypto.randomUUID()
  const policy = `default-src 'none'; script-src ${play ? `'nonce-${nonce}'` : "'none'"}; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'`
  const active = play
    ? "button:is([aria-checked=true],[aria-pressed=true]){outline:2px solid currentColor;outline-offset:-3px}"
    : ""
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>body{margin:0;font-family:system-ui}a{cursor:pointer}${css}\n${active}</style></head>${body.outerHTML}${play ? `<script nonce="${nonce}">${bridge}</script>` : ""}</html>`
}

import { createHash } from 'node:crypto';
import { firstChangedField, type Divergence, type Tape } from '@agent-tape/core';
export function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}
const compact = (value: unknown) =>
  JSON.stringify(value)
    .slice(0, 240)
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '?');
export function terminalDiff(
  diff: Divergence | null,
  left: Tape,
  color = false,
  quiet = false,
): string {
  if (!diff) return 'No divergence.';
  const field = diff.field + (firstChangedField(diff.left, diff.right) ?? '');
  const route =
    diff.route?.join(' -> ') ||
    left.calls
      .slice(Math.max(0, diff.step - 2), diff.step + 1)
      .map((c) => c.name)
      .join(' -> ') ||
    diff.callName ||
    'orchestration';
  const line = `DIVERGED step ${diff.step} | ${diff.agentName ?? left.header.agentName ?? 'unnamed agent'} | ${diff.callName ?? 'orchestration'} | ${diff.kind ?? 'result'} | ${field}`;
  const safe = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, '?');
  return (
    (color ? '\x1b[31m' + safe(line) + '\x1b[0m' : safe(line)) +
    (quiet ? '' : `\n${safe(route)} [DIVERGED]\n- ${compact(diff.left)}\n+ ${compact(diff.right)}`)
  );
}
export function githubMarkdown(result: unknown, command: string, frozenModels?: number): string {
  const value = result as { verdict?: string; firstDivergence?: Divergence | null };
  const label = value.verdict ?? (value.firstDivergence ? 'diverged' : 'no divergence');
  const fence = '`'.repeat(
    Math.max(3, ...Array.from(command.matchAll(/`+/g), (match) => match[0].length + 1)),
  );
  const safeJson = JSON.stringify(result, null, 2)
    .replaceAll('`', '\\u0060')
    .replaceAll('<', '\\u003c');
  return `### AgentTape · ${label}\n\n\`[${label.toUpperCase()}]\`\n\n\`\`\`json\n${safeJson}\n\`\`\`\n\nFrozen model calls: ${frozenModels ?? 'not measured'}. Dollar savings: not measured (provider pricing and token usage are not recorded).\n\nReproduce:\n\n${fence}sh\n${command}\n${fence}\n`;
}
// All untrusted content is assigned through textContent; embedded JSON is base64, never markup.
const viewerScript = `
const $=id=>document.getElementById(id);let state=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob($('payload').textContent),c=>c.charCodeAt(0))));
function render(){$('leftAgent').textContent='Baseline · '+(state.left.header.agentName??'unnamed agent');$('rightAgent').textContent='Candidate · '+(state.right.header.agentName??'unnamed agent');const count=Math.max(state.left.calls.length,state.right.calls.length);$('step').max=count;const step=Math.max(-1,Math.min(Number(location.hash.slice(1))||0,count));$('step').value=step;$('position').textContent='Step '+step+' / '+count;for(const side of ['left','right']){const call=state[side].calls[step];$(side+'Title').textContent=step<0?'Header':call?call.kind+' · '+call.name:'Result';$(side).textContent=JSON.stringify(step<0?state[side].header:call??state[side].result,null,2);$(side+'Timeline').textContent=state[side].calls.slice(Math.max(0,step-2),step+3).map(c=>(c.seq===step?'▶ ':'')+c.seq+' '+c.name).join(' → ');} $('summary').textContent=state.difference?'First divergence: step '+state.difference.step+' · '+state.difference.field:'No divergence';}
$('step').addEventListener('input',()=>{location.hash=$('step').value;render()});window.addEventListener('hashchange',render);$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href);$('status').textContent='Copied this local file URL and step.'}catch{$('status').textContent=location.href}});$('first').addEventListener('click',()=>{location.hash=Math.max(-1,state.difference?.step??0);render()});
const canon=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
async function load(file){if(file.size>16777216)throw Error('Viewer limit is 16 MiB per file; use CLI for large tapes');const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());if(!text.endsWith('\\n'))throw Error('Truncated tape');const lines=text.slice(0,-1).split('\\n');const seal=JSON.parse(lines.pop());if(seal.type!=='seal'||seal.algorithm!=='sha256'||seal.digest!==await sha(lines.join('\\n')+'\\n'))throw Error('Tape seal mismatch');const records=lines.map(JSON.parse);const header=records[0];if(header.version!==1||header.type!=='header'||header.storage)throw Error('Unsupported tape or sidecar: expand with the CLI first');if(header.integrity){let previous='0'.repeat(64);for(let i=0;i<records.length;i++){if(records[i].prevHash!==previous)throw Error('Chain mismatch');delete records[i].prevHash;previous=await sha(lines[i]+'\\n');}if(previous!==seal.rootHash)throw Error('Root mismatch');}const calls=records.slice(1,-1);for(let i=0;i<calls.length;i++){const c=calls[i];if(c.type!=='call'||c.seq!==i||typeof c.name!=='string'||c.inputHash!==await sha(canon(c.input)))throw Error('Invalid call');}const result=records.at(-1);if(result.type!=='result')throw Error('Missing result');return {header,calls,result};}
function diff(a,b){if(canon(a.header)!==canon(b.header))return {step:-1,field:'header'};for(let i=0;i<Math.max(a.calls.length,b.calls.length);i++){if(!a.calls[i]||!b.calls[i])return {step:i,field:'call'};for(const field of ['kind','name','input','outcome'])if(canon(a.calls[i][field])!==canon(b.calls[i][field]))return {step:i,field};}return canon(a.result)===canon(b.result)?null:{step:a.calls.length,field:'result'};}
async function files(list){try{if(list.length!==2)throw Error('Choose two tapes, left then right');const left=await load(list[0]),right=await load(list[1]);state={left,right,difference:diff(left,right)};location.hash=Math.max(-1,state.difference?.step??0);$('status').textContent='Seals checked. This viewer compares data; it does not certify a fix.';render()}catch(e){$('status').textContent=e.message}}
$('files').addEventListener('change',e=>files(e.target.files));document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('drop',e=>{e.preventDefault();files(e.dataTransfer.files)});if(!location.hash)location.hash=Math.max(-1,state.difference?.step??0);render();
`;
export function htmlDiff(left: Tape, right: Tape, difference: Divergence | null): string {
  const json = JSON.stringify({ left, right, difference });
  if (Buffer.byteLength(json) > 32 * 1024 * 1024)
    throw new Error(
      'HTML viewer limit is 32 MiB combined; use terminal or JSON diff for large tapes',
    );
  const payload = Buffer.from(json).toString('base64');
  const scriptHash = createHash('sha256').update(viewerScript).digest('base64');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'"><title>AgentTape · TraceDiff</title><style>body{font:16px system-ui;background:#101622;color:#ecf2ff;margin:0;padding:32px}main{max-width:1400px;margin:auto}h1{font-size:28px}p{color:#b4c4d9}button,input{font:inherit;padding:8px;margin:6px}button{cursor:pointer}#step{width:65%}.columns{display:grid;grid-template-columns:1fr 1fr;gap:20px}section{background:#182234;padding:16px;border-radius:10px;min-width:0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px monospace;max-height:65vh;overflow:auto}.timeline{font-size:13px;color:#83d5ca;overflow-wrap:anywhere}@media(max-width:750px){.columns{grid-template-columns:1fr}}</style><main><h1>AgentTape / TraceDiff</h1><p id="summary"></p><p>Offline comparison. Agent names are optional recording metadata. Boundary names identify individual calls. Reports contain recorded data—share carefully.</p><label>Open or drop two JSONL tapes <input id="files" type="file" multiple accept=".jsonl"></label><p id="status">CLI-validated inputs. This report does not certify a fix.</p><button id="first">First divergence</button><button id="copy">Copy step link</button><div><label id="position" for="step">Step</label><input id="step" type="range" min="-1" value="0"></div><div class="columns"><section><h2 id="leftAgent">Baseline</h2><p id="leftTimeline" class="timeline"></p><h3 id="leftTitle"></h3><details open><summary>Input and outcome (collapse large output)</summary><pre id="left"></pre></details></section><section><h2 id="rightAgent">Candidate</h2><p id="rightTimeline" class="timeline"></p><h3 id="rightTitle"></h3><details open><summary>Input and outcome (collapse large output)</summary><pre id="right"></pre></details></section></div></main><script id="payload" type="application/octet-stream">${payload}</script><script>${viewerScript}</script></html>`;
}

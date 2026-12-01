const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const dns = require('dns').promises;
const net = require('net');

const port = process.env.PORT || 3000;
const apiKey = process.env.IMAGE_API_KEY;
const apiBase = (process.env.IMAGE_API_BASE || 'https://api.ai-pixel.online/v1').replace(/\/$/, '');
const defaultImageModel = process.env.IMAGE_MODEL || 'gpt-image-2';
const root = __dirname;
const maxBodySize = 16 * 1024 * 1024;
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8'};
const imageModels = new Set(['gpt-image-2','gpt-image-2.5-flare','gpt-image-2.5-sunburst','gpt-image-2.6-flare','gpt-image-2.6-sunburst']);
const assetRoot = path.join(root, 'assets-data'); const assetImageRoot = path.join(assetRoot, 'images'); const assetIndex = path.join(assetRoot, 'index.json'); const projectIndex = path.join(assetRoot, 'projects.json');
function readAssets() { try { return JSON.parse(fs.readFileSync(assetIndex, 'utf8')); } catch { return []; } }
function readProjects() { try { return JSON.parse(fs.readFileSync(projectIndex, 'utf8')); } catch { return []; } }
function writeProject(input) { const projects = readProjects(); const project = {...input, id:input.id || `${Date.now()}-${Math.random().toString(36).slice(2,8)}`, updatedAt:new Date().toISOString(), createdAt:input.createdAt || new Date().toISOString()}; const index = projects.findIndex(item => item.id === project.id); if (index >= 0) projects[index] = project; else projects.unshift(project); fs.writeFileSync(projectIndex, JSON.stringify(projects.slice(0,100), null, 2)); return project; }
function isPublicAddress(address) { const family = net.isIP(address); if (family === 4) { const octets = address.split('.').map(Number); return !(octets[0] === 0 || octets[0] === 10 || octets[0] === 127 || (octets[0] === 169 && octets[1] === 254) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168) || octets[0] >= 224); } if (family === 6) { const normalized = address.toLowerCase(); return normalized === '::1' || !(normalized === '::' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb') || normalized.startsWith('::ffff:127.') || normalized.startsWith('::ffff:10.') || normalized.startsWith('::ffff:192.168.')); } return false; }
async function downloadRemoteImage(value) { let target; try { target = new URL(value); } catch { throw new Error('远程图片地址无效'); } if (target.protocol !== 'https:' || target.username || target.password) throw new Error('仅支持公网 HTTPS 图片地址'); const addresses = await dns.lookup(target.hostname, {all:true}); if (!addresses.length || addresses.some(({address}) => !isPublicAddress(address))) throw new Error('远程图片地址必须指向公网服务器'); return new Promise((resolve, reject) => { const selectedAddress = addresses[0]; const request = https.get(target, {lookup:(_hostname, _options, callback) => callback(null, selectedAddress.address, selectedAddress.family), timeout:10000, maxHeaderSize:16*1024}, response => { if (response.statusCode < 200 || response.statusCode >= 300) { response.resume(); return reject(new Error(`远程图片下载失败：${response.statusCode}`)); } const contentType = String(response.headers['content-type'] || ''); if (!contentType.startsWith('image/')) { response.resume(); return reject(new Error('远程地址未返回图片')); } const declaredLength = Number(response.headers['content-length'] || 0); if (declaredLength > maxBodySize) { response.destroy(); return reject(new Error('远程图片过大')); } const chunks = []; let size = 0; response.on('data', chunk => { size += chunk.length; if (size > maxBodySize) { response.destroy(); reject(new Error('远程图片过大')); return; } chunks.push(chunk); }); response.on('end', () => resolve({type:contentType, data:Buffer.concat(chunks)})); }); request.on('timeout', () => request.destroy(new Error('远程图片下载超时'))); request.on('error', reject); }); }
async function writeAsset(input) { let mimeType; let imageBuffer; if (input.dataUrl) { const match = String(input.dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/); if (!match) throw new Error('只支持图片资产'); mimeType = match[1]; imageBuffer = Buffer.from(match[2], 'base64'); } else if (input.url) { const remote = await downloadRemoteImage(input.url); mimeType = remote.type; imageBuffer = remote.data; } else throw new Error('缺少图片内容'); const id = `${Date.now()}-${Math.random().toString(36).slice(2,8)}`; const extension = (mimeType.split('/')[1] || 'png').replace('jpeg','jpg').split(';')[0]; const fileName = `${id}.${extension}`; fs.writeFileSync(path.join(assetImageRoot, fileName), imageBuffer); const asset = {id, name:input.name || fileName, type:input.type || 'reference', category:input.category || input.type || 'reference', tags:Array.isArray(input.tags) ? input.tags.slice(0,12) : [], metadata:input.metadata || {}, fileName, createdAt:new Date().toISOString()}; const assets = readAssets(); assets.unshift(asset); fs.writeFileSync(assetIndex, JSON.stringify(assets.slice(0,500), null, 2)); return asset; }

function sendJson(res, status, body) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(body)); }
function requestApi({endpoint, headers, body}) {
  return new Promise((resolve, reject) => {
    const target = new URL(`${apiBase}${endpoint}`);
    const request = https.request({hostname:target.hostname, path:`${target.pathname}${target.search}`, method:'POST', headers}, response => {
      let data = ''; response.setEncoding('utf8'); response.on('data', chunk => data += chunk); response.on('end', () => {
        try { resolve({status:response.statusCode, body:JSON.parse(data)}); } catch { resolve({status:response.statusCode, body:{error:{message:data}}}); }
      });
    });
    request.on('error', reject); request.write(body); request.end();
  });
}
function extractResponseText(body) { if (body.output_text) return body.output_text; return (body.output || []).flatMap(item => item.content || []).map(item => item.text || '').join(''); }
function makeMultipart(fields, images) {
  const boundary = `----mini-form-${Date.now()}`; const chunks = [];
  for (const [name, value] of Object.entries(fields)) chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  images.filter(Boolean).forEach((image, index) => {
    const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/); if (!match) throw new Error('参考图格式不受支持，请重新上传 PNG 或 JPG');
    const extension = match[1].split('/')[1].replace('jpeg','jpg');
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="reference-${index + 1}.${extension}"\r\nContent-Type: ${match[1]}\r\n\r\n`)); chunks.push(Buffer.from(match[2], 'base64')); chunks.push(Buffer.from('\r\n'));
  });
  chunks.push(Buffer.from(`--${boundary}--\r\n`)); return {body:Buffer.concat(chunks), boundary};
}
async function analyzeReference(referenceImage) {
  const body = JSON.stringify({model:'gpt-6-luna', input:[{role:'user', content:[
    {type:'input_text', text:'分析这张穿搭参考图，只分析服装设计，不识别人物身份。请返回严格 JSON，不要 Markdown。字段为 garments（数组，每项含 name、color、material、silhouette、construction、details、confidence）、overall_style、preserve_suggestions、dollwear_adjustments。用中文填写。'},
    {type:'input_image', image_url:referenceImage}
  ]}]});
  const result = await requestApi({endpoint:'/responses', headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}, body});
  return {status:result.status, body:{text:extractResponseText(result.body), raw:result.body}};
}
function analyzeReferenceStream(referenceImage, res, req) {
  const body = JSON.stringify({model:'gpt-6-luna',stream:true,input:[{role:'user',content:[
    {type:'input_text',text:'分析这张穿搭参考图，只分析服装设计，不识别人物身份。请返回严格 JSON，不要 Markdown。字段为 garments（数组，每项含 name、color、material、silhouette、construction、details、confidence）、overall_style、preserve_suggestions、dollwear_adjustments。用中文填写。'},
    {type:'input_image',image_url:referenceImage}
  ]}]});
  return new Promise((resolve,reject)=>{
    const target=new URL(`${apiBase}/responses`);
    const request=https.request({hostname:target.hostname,path:`${target.pathname}${target.search}`,method:'POST',headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},response=>{
      let pending='';let buffered='';let streamed=false;let completed=false;let fullText='';
      response.setEncoding('utf8');
      function startStream(){if(streamed)return;streamed=true;res.writeHead(response.statusCode||200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache','Connection':'keep-alive'});res.flushHeaders?.()}
      function send(event,data){res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)}
      function consume(frame){const event=frame.match(/^event:\s*(.+)$/m)?.[1];const data=frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n');if(!data||data==='[DONE]')return;let parsed;try{parsed=JSON.parse(data)}catch{return}if(event==='response.output_text.delta'&&parsed.delta){fullText+=parsed.delta;startStream();send('delta',{text:parsed.delta})}else if(event==='response.completed'){const text=extractResponseText(parsed.response||{});if(text)fullText=text;startStream();send('complete',{text:fullText});completed=true}else if(event==='error'||event==='response.failed'){const message=parsed.error?.message||'服装解析失败';if(streamed)send('error',{error:message});else reject(new Error(message))}}
      response.on('data',chunk=>{if(streamed||String(response.headers['content-type']||'').includes('text/event-stream')){startStream();pending+=chunk;const frames=pending.split(/\r?\n\r?\n/);pending=frames.pop()||'';frames.forEach(consume)}else buffered+=chunk});
      response.on('end',()=>{if(streamed){if(pending.trim())consume(pending);if(!completed){send('error',{error:'上游分析流未正常完成'});if(!res.writableEnded)res.end();resolve();return}if(!res.writableEnded)res.end();resolve()}else{if(response.statusCode<200||response.statusCode>=300){let parsed;try{parsed=JSON.parse(buffered)}catch{parsed={error:{message:buffered}}}return reject(new Error(parsed.error?.message||'服装解析失败'))}const parsed=JSON.parse(buffered);const text=extractResponseText(parsed);res.writeHead(response.statusCode||200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache','Connection':'keep-alive'});res.flushHeaders?.();send('delta',{text});send('complete',{text});res.end();resolve()}});
      response.on('error',reject);
    });
    request.setTimeout(60000,()=>request.destroy(new Error('服装解析超时')));request.on('error',error=>{if(!res.headersSent)reject(error);else{if(!res.writableEnded)res.end();resolve()}});res.on('close',()=>{if(!res.writableEnded)request.destroy()});request.write(body);request.end();
  });
}
async function generateImage(input) {
  if (!apiKey) throw new Error('未配置 IMAGE_API_KEY');
  const selectedModel = imageModels.has(input.model) ? input.model : defaultImageModel;
  if (input.referenceImages?.length || input.referenceImage) {
    const images = input.referenceImages?.length ? input.referenceImages : [input.referenceImage];
    const multipart = makeMultipart({model:selectedModel, prompt:input.prompt, size:input.size || '1024x1024'}, images);
    return requestApi({endpoint:'/images/edits', headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':`multipart/form-data; boundary=${multipart.boundary}`,'Content-Length':multipart.body.length}, body:multipart.body});
  }
  const body = JSON.stringify({model:selectedModel, prompt:input.prompt, size:input.size || '1024x1024'});
  return requestApi({endpoint:'/images/generations', headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}, body});
}
function readBody(req) { return new Promise((resolve, reject) => { let raw = ''; let size = 0; let exceeded = false; req.on('data', chunk => { if (exceeded) return; size += chunk.length; if (size > maxBodySize) { exceeded = true; const error = new Error('请求图片过大，请选择 10MB 以内的图片'); error.code = 'BODY_TOO_LARGE'; reject(error); return; } raw += chunk.toString('utf8'); }); req.on('end', () => { if (!exceeded) resolve(raw); }); req.on('error', error => { if (!exceeded) reject(error); }); }); }

function createServer() {
  return http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/api/projects') { try { const project = writeProject(JSON.parse(await readBody(req) || '{}')); return sendJson(res, 201, project); } catch (error) { return sendJson(res, 400, {error:{message:error.message}}); } }
  if (req.method === 'GET' && req.url === '/api/projects') return sendJson(res, 200, readProjects());

  if (req.method === 'POST' && req.url === '/api/assets') { try { const asset = await writeAsset(JSON.parse(await readBody(req) || '{}')); return sendJson(res, 201, {...asset, url:`/assets/${asset.fileName}`}); } catch (error) { return sendJson(res, 400, {error:{message:error.message}}); } }
  if (req.method === 'GET' && req.url.startsWith('/api/assets')) { const query = new URL(req.url, 'http://localhost').searchParams; const type = query.get('type') || 'all'; const assets = readAssets().filter(asset => type === 'all' || asset.category === type || asset.type === type).map(asset => ({...asset, url:`/assets/${asset.fileName}`})); return sendJson(res, 200, assets); }
  if (req.method === 'PATCH' && req.url.startsWith('/api/assets/')) { try { const id = path.basename(req.url); const input = JSON.parse(await readBody(req) || '{}'); const assets = readAssets(); const asset = assets.find(item => item.id === id); if (!asset) return sendJson(res, 404, {error:{message:'资产不存在'}}); if (typeof input.name === 'string' && input.name.trim()) asset.name = input.name.trim(); if (Array.isArray(input.tags)) asset.tags = input.tags.slice(0,12); fs.writeFileSync(assetIndex, JSON.stringify(assets, null, 2)); return sendJson(res, 200, {...asset, url:`/assets/${asset.fileName}`}); } catch (error) { return sendJson(res, 400, {error:{message:error.message}}); } }
  if (req.method === 'DELETE' && req.url.startsWith('/api/assets/')) { const id = path.basename(req.url); const assets = readAssets(); const asset = assets.find(item => item.id === id); if (!asset) return sendJson(res, 404, {error:{message:'资产不存在'}}); try { fs.rmSync(path.join(assetImageRoot, asset.fileName), {force:true}); fs.writeFileSync(assetIndex, JSON.stringify(assets.filter(item => item.id !== id), null, 2)); return sendJson(res, 200, {ok:true}); } catch (error) { return sendJson(res, 500, {error:{message:error.message}}); } }

  if (req.method === 'GET' && req.url.startsWith('/assets/')) { const file = path.join(assetImageRoot, path.basename(req.url)); if (!file.startsWith(assetImageRoot) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'image/jpeg'}); return fs.createReadStream(file).pipe(res); }
  if (req.method === 'POST' && (req.url === '/api/analyze' || req.url === '/api/generate')) {
    try { const input = JSON.parse(await readBody(req) || '{}'); if (!apiKey) throw new Error('未配置 IMAGE_API_KEY'); if (req.url === '/api/analyze' && input.stream) return await analyzeReferenceStream(input.referenceImage, res, req); const result = req.url === '/api/analyze' ? await analyzeReference(input.referenceImage) : await generateImage(input); return sendJson(res, result.status, result.body); }
    catch (error) { const tooLarge = error.code === 'BODY_TOO_LARGE'; return sendJson(res, tooLarge ? 413 : 500, {error:{message:error.message}}); }
  }
  const requested = req.url === '/' ? '/index.html' : req.url.split('?')[0]; const file = path.join(root, requested);
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'application/octet-stream'}); fs.createReadStream(file).pipe(res);
  });
}

if (require.main === module) {
  for (const dir of [assetRoot, assetImageRoot]) fs.mkdirSync(dir, {recursive:true});
  createServer().listen(port, () => console.log(`MINI FORM running at http://localhost:${port}`));
}

module.exports = { createServer };

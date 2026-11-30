const $ = (selector) => document.querySelector(selector);
const toast = (message) => { const el = $('#toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2200); };

let analysisContext = '';
let hasAnalyzedBreakdown = false;
async function loadAssets(filter = 'all') { try { const response = await fetch(`/api/assets?type=${filter}`); const assets = await response.json(); $('#assetCount').textContent = assets.length; $('#assetGrid').innerHTML = assets.length ? assets.map(asset => `<article class="asset-item"><img src="${asset.url}" alt="${asset.name}"><div><strong>${asset.name}</strong><small>${asset.type === 'reference' ? '参考图' : '生成图'} · ${new Date(asset.createdAt).toLocaleDateString('zh-CN')}</small><div class="asset-tags">${(asset.tags || []).map(tag => `<span class="asset-tag">${tag}</span>`).join('')}</div><div class="asset-use-actions"><button data-asset-url="${asset.url}" data-use-as="fashion-reference">用作穿搭参考</button><button data-asset-url="${asset.url}" data-use-as="dollwear-reference">用作娃衣参考</button></div><div class="asset-manage-actions"><button data-asset-download="${asset.url}" data-asset-name="${asset.name}">下载图片</button><button data-asset-edit="${asset.id}" data-asset-name="${asset.name}" data-asset-tags="${(asset.tags || []).join(',')}">编辑</button><button data-asset-delete="${asset.id}">删除</button></div></div></article>`).join('') : '<div class="asset-empty">还没有保存的资产</div>'; } catch { $('#assetGrid').innerHTML = '<div class="asset-empty">资产库暂时无法加载</div>'; } }

async function saveAsset({dataUrl, url, type, category, tags = [], name, metadata = {}}) { if (!dataUrl && !url) return; try { await fetch('/api/assets', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({dataUrl, url, type, category, tags, name, metadata})}); loadAssets(); } catch { toast('资产保存失败，但当前设计仍可继续'); } }
function setupImageUpload({input, browse, zone, preview, image, name, remove, label}) {
  $(browse).addEventListener('click', () => $(input).click());
  $(zone).addEventListener('click', (event) => { if (event.target.tagName !== 'BUTTON') $(input).click(); });
  $(input).addEventListener('change', () => {
    const file = $(input).files[0]; if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast('图片不能超过 10MB');
    const reader = new FileReader(); reader.onload = (event) => { $(image).src = event.target.result; $(name).textContent = file.name; $(preview).classList.remove('hidden'); $(zone).classList.add('hidden'); saveAsset({dataUrl:event.target.result, type:'reference', category:label.includes('娃衣') ? 'dollwear-reference' : 'fashion-reference', tags:label.includes('娃衣') ? ['娃衣实物','制作参考'] : ['现实穿搭','灵感'], name:file.name, metadata:{role:label}}); toast(`${label}已添加`); }; reader.readAsDataURL(file);
  });
  $(remove).addEventListener('click', () => { $(preview).classList.add('hidden'); $(zone).classList.remove('hidden'); $(input).value = ''; });
}
setupImageUpload({input:'#fileInput', browse:'#browseBtn', zone:'#uploadZone', preview:'#uploadedPreview', image:'#referenceImage', name:'#fileName', remove:'#removeImage', label:'现实穿搭参考图'});
setupImageUpload({input:'#dollFileInput', browse:'#dollBrowseBtn', zone:'#dollUploadZone', preview:'#dollUploadedPreview', image:'#dollReferenceImage', name:'#dollFileName', remove:'#removeDollImage', label:'娃衣实物参考图'});
loadAssets();
function renderAssetFilters() { document.querySelectorAll('.asset-filter-btn').forEach(button => button.addEventListener('click', () => { document.querySelectorAll('.asset-filter-btn').forEach(item => item.classList.remove('active')); button.classList.add('active'); loadAssets(button.dataset.filter); })); }
renderAssetFilters();
$('#projectLibrary').addEventListener('click', async (event) => { event.preventDefault(); const response = await fetch('/api/projects'); const projects = await response.json(); $('#projectCount').textContent = projects.length; $('#projectList').innerHTML = projects.length ? projects.map(project => `<article class="project-item"><div><strong>${project.name}</strong><small>${project.doll || '未选择尺寸'} · ${new Date(project.updatedAt).toLocaleString('zh-CN')}</small><div class="project-tags"><span>${(project.outputTypes || []).join(' / ') || '实穿图'}</span><span>穿搭 ${project.outfitFidelity || 80}%</span><span>结构 ${project.dollwearStructure || 80}%</span></div></div><button data-open-project="${project.id}">打开</button></article>`).join('') : '<div class="asset-empty">还没有保存的设计项目</div>'; $('#projectDrawer').classList.remove('hidden'); });
$('#closeProjects').addEventListener('click', () => $('#projectDrawer').classList.add('hidden'));
$('#projectList').addEventListener('click', async (event) => { const button = event.target.closest('[data-open-project]'); if (!button) return; const projects = await (await fetch('/api/projects')).json(); const project = projects.find(item => item.id === button.dataset.openProject); if (!project) return; $('#projectName').value = project.name || ''; $('#description').value = project.description || ''; if (project.doll) document.querySelector(`.doll-option[data-doll="${project.doll}"]`)?.click(); if (project.model) $('#modelSelect').value = project.model; if (project.outfitFidelity) { $('#outfitFidelityRange').value = project.outfitFidelity; $('#outfitFidelityValue').textContent = `${project.outfitFidelity}%`; } if (project.dollwearStructure) { $('#dollwearStructureRange').value = project.dollwearStructure; $('#dollwearStructureValue').textContent = `${project.dollwearStructure}%`; } if (project.realism) { $('#realismRange').value = project.realism; $('#realismValue').textContent = `${project.realism}%`; } localStorage.setItem('mini-form-project-id', project.id); $('#projectDrawer').classList.add('hidden'); toast('项目已打开'); });
$('#assetLibrary').addEventListener('click', (event) => { event.preventDefault(); $('#assetDrawer').classList.remove('hidden'); loadAssets(); });
$('#closeAssets').addEventListener('click', () => $('#assetDrawer').classList.add('hidden'));
$('#resultStrip').addEventListener('click', (event) => { const thumb = event.target.closest('[data-result-index]'); if (!thumb) return; const item = window.miniFormResults?.[Number(thumb.dataset.resultIndex)]; if (!item) return; $('#previewStage').style.backgroundImage = `url(${item.imageUrl})`; document.querySelectorAll('.result-thumb').forEach(button => button.classList.remove('active')); thumb.classList.add('active'); });
$('#assetGrid').addEventListener('click', async (event) => { const downloadButton = event.target.closest('[data-asset-download]'); if (downloadButton) { const response = await fetch(downloadButton.dataset.assetDownload); const blob = await response.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = downloadButton.dataset.assetName || `mini-form-${Date.now()}.png`; link.click(); URL.revokeObjectURL(link.href); return toast('资产已下载'); } const deleteButton = event.target.closest('[data-asset-delete]'); if (deleteButton) { if (!confirm('删除这个资产？')) return; await fetch(`/api/assets/${deleteButton.dataset.assetDelete}`, {method:'DELETE'}); toast('资产已删除'); return loadAssets(document.querySelector('.asset-filter-btn.active')?.dataset.filter || 'all'); } const editButton = event.target.closest('[data-asset-edit]'); if (editButton) { const name = prompt('资产名称', editButton.dataset.assetName); if (name === null) return; const tags = prompt('标签（用逗号分隔）', editButton.dataset.assetTags); if (tags === null) return; await fetch(`/api/assets/${editButton.dataset.assetEdit}`, {method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name, tags:tags.split(',').map(item => item.trim()).filter(Boolean)})}); toast('资产信息已更新'); return loadAssets(document.querySelector('.asset-filter-btn.active')?.dataset.filter || 'all'); } const button = event.target.closest('[data-use-as]'); if (!button) return; const response = await fetch(button.dataset.assetUrl); const blob = await response.blob(); const reader = new FileReader(); reader.onload = () => { const target = button.dataset.useAs === 'fashion-reference' ? {image:'#referenceImage', preview:'#uploadedPreview', zone:'#uploadZone', name:'#fileName'} : {image:'#dollReferenceImage', preview:'#dollUploadedPreview', zone:'#dollUploadZone', name:'#dollFileName'}; $(target.image).src = reader.result; $(target.name).textContent = '来自资产库的图片'; $(target.preview).classList.remove('hidden'); $(target.zone).classList.add('hidden'); $('#assetDrawer').classList.add('hidden'); toast('已将资产设为参考图'); }; reader.readAsDataURL(blob); });

$('#analyzeBtn').addEventListener('click', async () => {
  const image = $('#referenceImage').src;
  if (!image.startsWith('data:image/')) return toast('请先上传参考图');
  const button = $('#analyzeBtn'); button.textContent = '◌ 解析中…'; button.disabled = true;
  try {
    const response = await fetch('/api/analyze', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({referenceImage:image})});
    const result = await response.json(); if (!response.ok) throw new Error(result?.error?.message || '解析失败');
    const text = result.text.replace(/^```json\s*|\s*```$/g, '').trim(); const analysis = JSON.parse(text);
    const garments = analysis.garments || []; $('#analysisEmpty').classList.add('hidden'); $('#garmentList').innerHTML = garments.map((item, index) => `<div class="garment-row"><span class="drag">⠿</span><span class="garment-dot dot-${index % 3 === 0 ? 'black' : index % 3 === 1 ? 'white' : 'grey'}"></span><div><strong contenteditable="true">${item.name || '服装组件'}</strong><small contenteditable="true">${[item.color,item.material,item.silhouette].filter(Boolean).join(' · ')}</small></div><span class="confidence">${Math.round((item.confidence || .8) * 100)}%</span><span>⌄</span></div>`).join('');
    const style = analysis.overall_style || ''; analysisContext = [style, ...(analysis.preserve_suggestions || []), ...(analysis.dollwear_adjustments || [])].filter(Boolean).join('；'); hasAnalyzedBreakdown = true; toast(`已解析 ${garments.length} 个服装组件，可直接编辑`);
  } catch (error) { toast(`解析失败：${error.message}`); }
  button.textContent = '✦ 重新解析'; button.disabled = false;
});


$('#description').addEventListener('input', () => { $('.preview-caption strong').textContent = $('#description').value.trim() ? '01 / 学院感皮衣套装' : '01 / 未命名娃衣设计'; });
document.querySelectorAll('.mode-tab').forEach((tab) => tab.addEventListener('click', () => { document.querySelectorAll('.mode-tab').forEach(item => { item.classList.remove('active'); item.setAttribute('aria-selected','false'); }); tab.classList.add('active'); tab.setAttribute('aria-selected','true'); document.body.classList.toggle('detailed-workflow', tab.dataset.workflow === 'detailed'); }));
document.querySelectorAll('.output-option').forEach((option) => option.addEventListener('click', () => { option.classList.toggle('active'); if (!document.querySelector('.output-option.active')) option.classList.add('active'); $('#posterBrief').classList.toggle('hidden', !document.querySelector('.output-option[data-output="poster"].active')); }));

document.querySelectorAll('.range-row input').forEach((range) => range.addEventListener('input', () => { $(`#${range.id.replace('Range','Value')}`).textContent = `${range.value}%`; }));

document.querySelectorAll('.doll-option').forEach((option) => option.addEventListener('click', () => {
  document.querySelectorAll('.doll-option').forEach((item) => item.classList.remove('active')); option.classList.add('active');
  const doll = option.dataset.doll;
  const names = {'1/6':'1/6 娃 · 标准女体','1/12':'1/12 娃 · 标准女体','BJD':'BJD · 自定义模板'};
  $('#dollName').textContent = names[doll];
  const measurements = {'1/6':['15.0 cm','7.8 cm','6.4 cm'],'1/12':['7.5 cm','3.9 cm','3.2 cm'],'BJD':['自定义','自定义','自定义']};
  $('#chest').textContent = measurements[doll][0]; $('#length').textContent = measurements[doll][1]; $('#skirtLength').textContent = measurements[doll][2];
  toast(`已切换至 ${doll} 尺寸模板`);
}));

document.querySelectorAll('.view-switcher button').forEach((button) => button.addEventListener('click', () => { document.querySelectorAll('.view-switcher button').forEach((item) => item.classList.remove('active')); button.classList.add('active'); toast(`${button.textContent}视图将在生成后更新`); }));
$('#generateBtn').addEventListener('click', async () => {
  const button = $('#generateBtn');
  const doll = document.querySelector('.doll-option.active')?.dataset.doll || '1/6';
  const description = $('#description').value.trim() || '学院风娃衣套装';
  const mode = document.querySelector('.mode-option.active')?.dataset.mode || 'dollwear';
  const outfitFidelity = $('#outfitFidelityRange').value; const dollwearStructure = $('#dollwearStructureRange').value; const realism = $('#realismRange').value;
  const selectedOutputs = [...document.querySelectorAll('.output-option.active')].map(option => option.dataset.output); const outputType = selectedOutputs.join('+') || 'wear';
  const poster = $('#posterToggle').checked;
  const presentation = poster || outputType === 'poster' ? 'Create an editorial product poster composition suitable for fashion social media, with intentional negative space for later typography, premium studio lighting and realistic photography.' : outputType === 'product' ? 'Create a realistic flat lay and product detail photograph.' : 'Create a realistic full body studio photograph of the doll wearing the outfit.';
  const referenceImage = $('#referenceImage').src.startsWith('data:image/') ? $('#referenceImage').src : undefined;
  const dollReferenceImage = $('#dollReferenceImage').src.startsWith('data:image/') ? $('#dollReferenceImage').src : undefined;
  const referenceInstruction = dollReferenceImage ? 'REFERENCE ROLE RULES: Image A is the only source for fashion design: extract its garment silhouette, color palette, layering and styling. Image B is only a technical dollwear reference: extract miniature scale, construction, seams, closures, fabric behavior and realism. Do not copy either image composition. Do not show either reference image in the result. Do not create a collage, split screen, diptych, mood board, multiple panels or multiple dolls. Produce exactly one coherent final photograph.' : 'Use the fashion reference as the design source. Do not reproduce the reference image composition and produce exactly one coherent final photograph.';
  const garmentPrompt = hasAnalyzedBreakdown ? [...document.querySelectorAll('#garmentList .garment-row')].map((row, index) => { const text = row.innerText.replace(/\n/g, ' · '); return `component ${index + 1}: ${text}`; }).join('; ') : '';
  const posterBrief = $('#posterPrompt').value.trim();
  const posterInstruction = posterBrief ? `Poster direction from the user: ${posterBrief}. Expand this into a polished editorial art direction while keeping the dollwear as the hero subject.` : '';
  const prompt = `Create a highly realistic photograph, not an illustration or 2D render, of a ${doll} scale fashion doll wearing this outfit: ${description}. ${garmentPrompt ? `The editable garment breakdown has priority: ${garmentPrompt}.` : ''} ${analysisContext ? `Additional analyzed design context: ${analysisContext}.` : ''} ${referenceInstruction} ${posterInstruction} ${presentation} Real fabric weave, natural seams, tiny fasteners, believable scale, soft shadows, accurate material response, professional camera lens, high detail, no text, no recognizable real person. Design mode: ${mode}. Outfit design fidelity: ${outfitFidelity} percent. Dollwear structure reference: ${dollwearStructure} percent. Photographic realism: ${realism} percent. Requested output views: ${selectedOutputs.join(', ')}. Keep the outfit suitable for a small doll while preserving the requested design freedom.`;
  const projectName = $('#projectName').value.trim() || `未命名设计 ${new Date().toLocaleDateString('zh-CN')}`;
  const model = $('#modelSelect').value;
  const overlay = $('#generationOverlay'); const stage = $('#generationStage'); const detail = $('#generationDetail'); const progress = $('#generationProgress'); const elapsed = $('#generationElapsed');
  const startedAt = Date.now(); let stageIndex = 0;
  const stages = [['正在读取参考图…','整理现实穿搭与娃衣实物参考',18],['正在理解服装关系…','融合款式、比例和材质信息',36],['正在生成真实摄影…','模型正在绘制布料、缝线与光影',62],['正在优化细节…','检查娃衣比例和画面构图',84]];
  const updateStage = () => { const current = stages[Math.min(stageIndex, stages.length - 1)]; stage.textContent = current[0]; detail.textContent = current[1]; progress.style.width = `${current[2]}%`; stageIndex += 1; };
  overlay.classList.remove('hidden'); $('#generationModel').textContent = $('#modelSelect').selectedOptions[0].textContent; updateStage();
  const timer = setInterval(() => { elapsed.textContent = `已用时 ${Math.floor((Date.now() - startedAt) / 1000)} 秒`; if (stageIndex < stages.length) updateStage(); }, 1000);
  try {
    const count = Number($('#outputCount').value || 1); const generated = [];
    for (let index = 0; index < count; index += 1) {
      const currentPresentation = currentOutput === 'poster' ? 'Create an editorial fashion promotional poster photograph with intentional negative space for later typography, premium composition, layered lighting and a clear hero subject.' : currentOutput === 'product' ? 'Create a realistic commercial product photograph or flat lay, with the complete miniature garment clearly visible and fabric details in focus.' : currentOutput === 'detail' ? 'Create an extreme close-up realistic macro photograph showing miniature fabric weave, seams, closures, stitching and garment craftsmanship.' : 'Create a realistic full body studio photograph of the doll wearing the miniature outfit, with natural pose and complete silhouette.';
      const currentPrompt = `${prompt} For this variation, create specifically a ${currentOutput} image. ${currentPresentation} Absolutely no collage, split screen, reference-image borders, side-by-side layout or duplicated subject.`;
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 180000);
      const response = await fetch('/api/generate', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({prompt:currentPrompt, model, size:'1024x1024', referenceImage, referenceImages:dollReferenceImage ? [referenceImage, dollReferenceImage] : undefined}), signal:controller.signal}); clearTimeout(timeout);
      const result = await response.json(); const image = result?.data?.[0]; const imageUrl = image?.url || (image?.b64_json ? `data:image/png;base64,${image.b64_json}` : '');
      if (!response.ok || !imageUrl) throw new Error(result?.error?.message || `第 ${index + 1} 张图片生成失败`);
      generated.push({imageUrl, currentOutput}); window.miniFormResults = generated; $('#resultsSummary').textContent = `${generated.length} 张 · ${selectedOutputs.join(' / ')}`; $('#resultStrip').innerHTML = generated.map((item, itemIndex) => `<button class="result-thumb ${itemIndex === 0 ? 'active' : ''}" data-result-index="${itemIndex}"><img src="${item.imageUrl}" alt="${item.currentOutput}"><span>${item.currentOutput === 'wear' ? '实穿图' : item.currentOutput === 'product' ? '产品图' : item.currentOutput === 'poster' ? '海报图' : '细节图'}</span></button>`).join('');
      await saveAsset({...(imageUrl.startsWith('data:') ? {dataUrl:imageUrl} : {url:imageUrl}), type:'generated', category:currentOutput === 'poster' ? 'poster' : 'generated', tags:[currentOutput === 'poster' ? '展示海报' : '生成效果', currentOutput, doll, model], name:`娃衣设计-${index + 1}-${new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}.png`, metadata:{model, outputType:currentOutput, doll}});
      progress.style.width = `${Math.round(((index + 1) / count) * 100)}%`; detail.textContent = `已完成 ${index + 1} / ${count} 张`;
      if (index === 0) { $('#previewStage').style.backgroundImage = `url(${imageUrl})`; $('#previewStage').style.backgroundSize = 'contain'; $('#previewStage').style.backgroundPosition = 'center'; $('#previewStage').style.backgroundColor = '#f7edf1'; document.querySelector('.doll-scene').style.display = 'none'; document.querySelector('.stage-grid').style.display = 'none'; }
    }
    const history = JSON.parse(localStorage.getItem('mini-form-generation-history') || '[]'); history.unshift({id:Date.now(), count:generated.length, model, outputType, doll, createdAt:new Date().toISOString()}); localStorage.setItem('mini-form-generation-history', JSON.stringify(history.slice(0,30))); toast(`已生成 ${generated.length} 张图片，并保存到资产库`);
  } catch (error) { toast(error.name === 'AbortError' ? '生成超过 3 分钟仍未完成，请稍后重试或更换模型' : `生成失败：${error.message}`); }
  clearInterval(timer); overlay.classList.add('hidden'); button.innerHTML = '<span>✦</span> 重新生成预览'; button.disabled = false;
});
$('#saveBtn').addEventListener('click', async () => {
  const projectName = $('#projectName').value.trim() || `未命名设计 ${new Date().toLocaleDateString('zh-CN')}`;
  const project = {id:localStorage.getItem('mini-form-project-id') || undefined, name:projectName, description:$('#description').value, doll:document.querySelector('.doll-option.active')?.dataset.doll || '1/6', model:$('#modelSelect').value, workflow:document.querySelector('.mode-tab.active')?.dataset.workflow || 'quick', outputCount:Number($('#outputCount').value), outputTypes:[...document.querySelectorAll('.output-option.active')].map(item => item.dataset.output), outfitFidelity:$('#outfitFidelityRange').value, dollwearStructure:$('#dollwearStructureRange').value, realism:$('#realismRange').value, referenceNames:[$('#fileName').textContent, $('#dollFileName').textContent], updatedFromHistory:JSON.parse(localStorage.getItem('mini-form-generation-history') || '[]').slice(0,10)};
  try { const response = await fetch('/api/projects', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(project)}); const saved = await response.json(); localStorage.setItem('mini-form-project-id', saved.id); toast('项目已保存'); } catch { toast('项目保存失败，请稍后重试'); }
});
$('#exportBtn').addEventListener('click', async () => { const image = $('#previewStage').style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1]; if (!image) return toast('请先生成一张图片'); const response = await fetch(image); const blob = await response.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `mini-form-${Date.now()}.png`; link.click(); URL.revokeObjectURL(link.href); toast('生成图已下载'); });

$('#downloadBtn').addEventListener('click', () => toast('尺寸表下载已准备（Demo）'));
$('#customSize').addEventListener('click', () => toast('自定义尺寸面板将在下一版开放'));
$('#manageDolls').addEventListener('click', () => toast('尺寸模板管理将在下一版开放'));
$('#colorBtn').addEventListener('click', () => toast('配色方案将在生成服务接入后开放'));
$('#editBreakdown').addEventListener('click', () => toast('点击下方组件可编辑拆解信息'));
$('#addGarment').addEventListener('click', () => {
  const row = document.createElement('div'); row.className = 'garment-row'; row.innerHTML = '<span class="drag">⠿</span><span class="garment-dot dot-white"></span><div><strong>新服装组件</strong><small>点击编辑材质与结构</small></div><span class="confidence">—</span><span>⌄</span>'; $('#garmentList').appendChild(row); toast('已添加服装组件');
});

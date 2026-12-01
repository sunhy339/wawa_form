import { Sparkles } from 'lucide-react';
import { ImageSlot } from './UI';

export function ReferencePanel({
  fashion,
  dollwear,
  onFashion,
  onDollwear,
  onRemoveFashion,
  onRemoveDollwear,
  description,
  onDescription,
  analysis,
  analyzing = false,
  analysisText = '',
  onAnalyze,
  onCancelAnalysis,
  outputs,
  count,
  onCount,
  onOutput,
  posterPrompt,
  onPosterPrompt,
}) {
  return (
    <section className="editor-section">
      <div className="section-title">
        <div><span>01</span><h2>添加参考</h2></div>
        <small>两张图直接融合</small>
      </div>

      <div className="reference-grid">
        <ImageSlot title="现实穿搭参考图" hint="决定款式、颜色与风格" value={fashion} onChange={onFashion} onRemove={onRemoveFashion} />
        <ImageSlot title="娃衣实物参考图" hint="决定比例、工艺与质感" value={dollwear} onChange={onDollwear} onRemove={onRemoveDollwear} />
      </div>

      <label className="field-label" htmlFor="description">
        设计描述 <small>可选，用来补充参考图中看不清的细节</small>
      </label>
      <textarea id="description" value={description} onChange={(event) => onDescription(event.target.value)} placeholder="例如：黑色短款皮衣，白色衬衫，灰色百褶裙；希望保留利落的学院感……" />

      <div className="reference-actions">
          <button className="secondary" disabled={!fashion || analyzing} onClick={onAnalyze}><Sparkles size={14} />{analyzing?'正在解析服装…':'解析服装'}</button>
          {analyzing&&<button className="secondary" onClick={onCancelAnalysis}>取消解析</button>}
        {analysis && <span className="analysis-status">已解析 {analysis.garments?.length || 0} 个组件</span>}
      </div>
      {analyzing && <div className="analysis-stream" role="status" aria-live="polite"><span>正在读取服装信息…</span>{analysisText&&<pre>{analysisText}</pre>}</div>}

      {analysis && (
        <div className="analysis-list">
          {analysis.garments?.map((garment, index) => (
            <div className="analysis-row" key={index}>
              <b contentEditable suppressContentEditableWarning>{garment.name}</b>
              <span contentEditable suppressContentEditableWarning>{[garment.color, garment.material, garment.silhouette].filter(Boolean).join(' · ')}</span>
            </div>
          ))}
        </div>
      )}

      <div className="section-title compact output-section-title">
        <div><span>02</span><h2>输出内容</h2></div>
        <label className="output-count-field">
          <span>每种张数</span>
          <select value={count} onChange={(event) => onCount(Number(event.target.value))} aria-label="每种输出生成张数">
            <option value={1}>1</option><option value={2}>2</option><option value={3}>3</option><option value={4}>4</option>
          </select>
        </label>
      </div>
      <p className="output-count-hint">每种已选输出类型各生成 {count} 张，共 {count * Math.max(1, outputs.selected?.length || 0)} 张</p>

      <div className="output-grid">
        {Object.entries(outputs).filter(([key]) => key !== 'selected').map(([key, label]) => (
          <button className={`choice ${outputs.selected?.includes(key) ? 'selected' : ''}`} key={key} onClick={() => onOutput(key)}>
            <b>{label}</b>
            <small>{key === 'wear' ? '娃娃全身摄影' : key === 'poster' ? '留白宣传构图' : key === 'product' ? '平铺产品展示' : '材质工艺特写'}</small>
          </button>
        ))}
      </div>

      {outputs.selected?.includes('poster') && (
        <div className="poster-prompt-row">
          <label htmlFor="poster-prompt">海报想法</label>
          <input id="poster-prompt" value={posterPrompt} onChange={(event) => onPosterPrompt(event.target.value)} placeholder="例如：冬日校园感，留白多一点……" />
        </div>
      )}
    </section>
  );
}

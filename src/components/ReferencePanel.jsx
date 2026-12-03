import { useRef, useState } from 'react';
import { Crop, FolderOpen, ImagePlus, Link2, Plus, Search, Sparkles, Wand2, X } from 'lucide-react';
import {
  ASPECT_RATIOS,
  DOLLWEAR_MODES,
  EXTRA_REF_ROLES,
  MAX_DOLLWEAR_REFS,
  MAX_EXTRA_REFS,
  PROMPT_PRESETS,
  RESOLUTIONS,
  getOutputSize,
} from '../constants/design';
import { ImageSlot } from './UI';

export function ReferencePanel({
  fashion,
  dollwears = [],
  dollwearMode = 'multi-angle',
  extraRefs = [],
  onFashion,
  onAddDollwears,
  onAddExtraRefs,
  onUpdateExtraRef,
  onRemoveFashion,
  onRemoveDollwear,
  onRemoveExtraRef,
  onCropFashion,
  onCropDollwear,
  onCropExtraRef,
  onOpenAssets,
  onOpenSearch,
  onImportUrl,
  onDollwearModeChange,
  description,
  onDescription,
  onRandomConcept,
  analysis,
  analyzing = false,
  analysisText = '',
  onAnalyze,
  onCancelAnalysis,
  onUpdateGarment,
  onRemoveGarment,
  onAddGarment,
  optimizing = false,
  optimizedPrompt = '',
  autoOptimize = false,
  onAutoOptimizeChange,
  redesignFromScratch = false,
  onRedesignFromScratchChange,
  onOptimizePrompt,
  onCancelOptimize,
  onOptimizedPromptChange,
  resolution = '1K',
  onResolutionChange,
  aspectRatio = '1:1',
  onAspectRatioChange,
  outputs,
  count,
  onCount,
  onOutput,
  posterPrompt,
  onPosterPrompt,
}) {
  const dollwearInputRef = useRef(null);
  const extraInputRef = useRef(null);
  const [dollwearDragging, setDollwearDragging] = useState(false);
  const [extraDragging, setExtraDragging] = useState(false);
  const [extraExpanded, setExtraExpanded] = useState(false);
  const [urlSlot, setUrlSlot] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState('');
  const outputSize = getOutputSize(resolution, aspectRatio);
  const [outputWidth, outputHeight] = outputSize.split('x');
  const selectedOutputCount = Math.max(1, outputs.selected?.length || 0);
  const isPerDoll = dollwearMode === 'per-doll' && dollwears.length > 1;
  const totalOutputCount = (isPerDoll ? dollwears.length : 1) * count * selectedOutputCount;

  const readAndAddDollwearFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((file) =>
      file?.type ? file.type.startsWith('image/') : Boolean(file)
    );
    if (!files.length) return;
    const loaded = await Promise.all(
      files.map(
        (file) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (ev) => resolve({ url: ev.target.result, name: file.name });
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          })
      )
    );
    const valid = loaded.filter(Boolean);
    if (valid.length) onAddDollwears?.(valid);
  };

  const handleDollwearFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    await readAndAddDollwearFiles(files);
  };

  const readAndAddExtraFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((file) =>
      file?.type ? file.type.startsWith('image/') : Boolean(file)
    );
    if (!files.length) return;
    const loaded = await Promise.all(
      files.map(
        (file) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (ev) =>
              resolve({ url: ev.target.result, name: file.name, role: 'accessory', note: '' });
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          })
      )
    );
    const valid = loaded.filter(Boolean);
    if (valid.length) {
      setExtraExpanded(true);
      onAddExtraRefs?.(valid);
    }
  };

  const handleExtraFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    await readAndAddExtraFiles(files);
  };

  const showExtraPanel = extraExpanded || extraRefs.length > 0;

  const toggleUrlBar = (role) => {
    if (urlSlot === role) {
      setUrlSlot(null);
      setUrlInput('');
      setUrlError('');
      return;
    }
    setUrlSlot(role);
    setUrlInput('');
    setUrlError('');
  };

  const closeUrlBar = () => {
    setUrlSlot(null);
    setUrlInput('');
    setUrlError('');
  };

  const handleUrlSubmit = async (event) => {
    event.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlError('请输入图片链接');
      return;
    }
    if (!/^https:\/\//i.test(trimmed)) {
      setUrlError('仅支持 HTTPS 图片链接');
      return;
    }
    if (!onImportUrl || urlLoading) return;
    setUrlLoading(true);
    setUrlError('');
    try {
      await onImportUrl(trimmed, urlSlot);
      closeUrlBar();
    } catch (err) {
      setUrlError(err?.message || '链接导入失败');
    } finally {
      setUrlLoading(false);
    }
  };

  const renderUrlImportBar = (role) => {
    if (urlSlot !== role) return null;
    return (
      <form className="url-import-bar" onSubmit={handleUrlSubmit}>
        <div className="url-import-row">
          <input
            type="url"
            aria-label={role === 'fashion-reference' ? '穿搭参考图链接' : '娃衣参考图链接'}
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (urlError) setUrlError('');
            }}
            placeholder="粘贴 HTTPS 图片链接…"
            disabled={urlLoading}
          />
          <button
            type="submit"
            className="primary compact-btn"
            disabled={urlLoading || !urlInput.trim()}
          >
            {urlLoading ? '导入中…' : '导入'}
          </button>
          <button
            type="button"
            className="icon-btn url-import-close"
            aria-label="关闭链接输入"
            onClick={closeUrlBar}
            disabled={urlLoading}
          >
            <X size={13} />
          </button>
        </div>
        {urlError && (
          <span className="url-import-error" role="alert">
            {urlError}
          </span>
        )}
      </form>
    );
  };

  const applyPreset = (preset) => {
    const current = String(description || '').trim();
    if (current === preset.text) {
      onDescription('');
      return;
    }
    onDescription(preset.text);
  };

  return (
    <section className="editor-section">
      <div className="section-title">
        <div>
          <span>01</span>
          <h2>添加参考</h2>
        </div>
        <small>支持拖拽、Ctrl+V 粘贴或链接导入 · 最多 {MAX_DOLLWEAR_REFS} 张娃衣图</small>
      </div>

      <div className="reference-grid">
        <ImageSlot
          title="现实穿搭参考图"
          hint="决定款式、颜色与风格"
          value={fashion}
          onChange={onFashion}
          onRemove={onRemoveFashion}
          onCrop={onCropFashion}
          headerActions={
            <>
              {onOpenAssets && (
                <button
                  type="button"
                  className="slot-action-btn"
                  aria-label="从素材选择穿搭参考图"
                  onClick={() => onOpenAssets('fashion-reference')}
                >
                  <FolderOpen size={12} />
                  从资产库选
                </button>
              )}
              {onImportUrl && (
                <button
                  type="button"
                  className={`slot-action-btn ${urlSlot === 'fashion-reference' ? 'active' : ''}`}
                  aria-label="粘贴穿搭参考图链接"
                  onClick={() => toggleUrlBar('fashion-reference')}
                >
                  <Link2 size={12} />
                  粘贴链接
                </button>
              )}
              {onOpenSearch && (
                <button
                  type="button"
                  className="slot-action-btn accent"
                  aria-label="搜索网络穿搭参考图"
                  onClick={() => onOpenSearch('fashion-reference')}
                >
                  <Search size={12} />
                  搜网图
                </button>
              )}
            </>
          }
          extraContent={renderUrlImportBar('fashion-reference')}
        />
        <div
          className={`image-slot dollwear-multi-slot ${dollwearDragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!dollwearDragging) setDollwearDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setDollwearDragging(false);
            }
          }}
          onDrop={async (e) => {
            e.preventDefault();
            setDollwearDragging(false);
            await readAndAddDollwearFiles(e.dataTransfer?.files);
          }}
        >
          <div className="slot-head">
            <span className="micro-label">
              娃衣实物参考图
              {dollwears.length > 0 ? ` (${dollwears.length}/${MAX_DOLLWEAR_REFS})` : ''}
            </span>
            <div className="slot-quick-actions">
              {onOpenAssets && (
                <button
                  type="button"
                  className="slot-action-btn"
                  aria-label="从素材选择娃衣参考图"
                  onClick={() => onOpenAssets('dollwear-reference')}
                >
                  <FolderOpen size={12} />
                  从资产库选
                </button>
              )}
              {onImportUrl && (
                <button
                  type="button"
                  className={`slot-action-btn ${urlSlot === 'dollwear-reference' ? 'active' : ''}`}
                  aria-label="粘贴娃衣参考图链接"
                  onClick={() => toggleUrlBar('dollwear-reference')}
                >
                  <Link2 size={12} />
                  粘贴链接
                </button>
              )}
              {onOpenSearch && (
                <button
                  type="button"
                  className="slot-action-btn accent"
                  aria-label="搜索网络娃衣参考图"
                  onClick={() => onOpenSearch('dollwear-reference')}
                >
                  <Search size={12} />
                  搜网图
                </button>
              )}
            </div>
          </div>
          {dollwears.length === 0 ? (
            <button
              type="button"
              className="upload-card"
              onClick={() => dollwearInputRef.current?.click()}
            >
              <ImagePlus size={22} />
              <strong>娃衣实物参考图</strong>
              <small>决定比例、工艺与质感（最多 {MAX_DOLLWEAR_REFS} 张）</small>
              <span>{dollwearDragging ? '松开以上传图片' : '选择或拖拽图片'}</span>
            </button>
          ) : (
            <div className="dollwear-multi-box">
              <div className="dollwear-thumb-grid">
                {dollwears.map((item, index) => (
                  <div className="dollwear-thumb-card" key={item.assetId || `${item.name}-${index}`}>
                    <img src={item.url} alt="娃衣实物参考图" />
                    <div className="dollwear-thumb-meta">
                      <strong title={item.name}>{item.name}</strong>
                    </div>
                    {onCropDollwear && (
                      <button
                        type="button"
                        className="crop-image dollwear-crop-btn"
                        onClick={() => onCropDollwear(index)}
                        aria-label={`裁剪娃衣参考图 ${index + 1}`}
                        title="裁剪图片"
                      >
                        <Crop size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="remove-image dollwear-remove-btn"
                      onClick={() => onRemoveDollwear?.(index)}
                      aria-label={`移除娃衣参考图 ${index + 1}`}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              {dollwears.length < MAX_DOLLWEAR_REFS && (
                <button
                  type="button"
                  className="dollwear-add-btn"
                  onClick={() => dollwearInputRef.current?.click()}
                >
                  <Plus size={13} />
                  添加娃衣图（{dollwears.length}/{MAX_DOLLWEAR_REFS}）
                </button>
              )}
            </div>
          )}
          {renderUrlImportBar('dollwear-reference')}
          <input
            ref={dollwearInputRef}
            hidden
            type="file"
            multiple
            accept="image/*"
            onChange={handleDollwearFiles}
          />
        </div>
      </div>

      {dollwears.length > 1 && (
        <div className="dollwear-mode-panel">
          <div className="dollwear-mode-head">
            <span>多张娃衣图模式</span>
            <small>
              {isPerDoll
                ? `共 ${dollwears.length} 只娃娃 × ${selectedOutputCount} 种输出 × ${count} 张 = 共生成 ${totalOutputCount} 张`
                : `${dollwears.length} 张参考图融合为同娃多角度 · 共生成 ${totalOutputCount} 张`}
            </small>
          </div>
          <div className="dollwear-mode-grid" role="group" aria-label="多张娃衣图模式">
            {Object.entries(DOLLWEAR_MODES).map(([key, info]) => (
              <button
                key={key}
                type="button"
                className={`choice ${dollwearMode === key ? 'selected' : ''}`}
                aria-pressed={dollwearMode === key}
                onClick={() => onDollwearModeChange?.(key)}
              >
                <b>{info.label}</b>
                <small>{info.desc}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      <div
        className={`extra-ref-section ${showExtraPanel ? 'is-expanded' : ''} ${extraDragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!extraDragging) setExtraDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            setExtraDragging(false);
          }
        }}
        onDrop={async (e) => {
          e.preventDefault();
          setExtraDragging(false);
          await readAndAddExtraFiles(e.dataTransfer?.files);
        }}
      >
        {!showExtraPanel ? (
          <div className="extra-ref-collapsed">
            <button
              type="button"
              className="extra-ref-toggle-btn"
              onClick={() => {
                setExtraExpanded(true);
                extraInputRef.current?.click();
              }}
            >
              <Plus size={13} />
              <span>添加配饰 / 背景 / 局部参考（最多 {MAX_EXTRA_REFS} 张）</span>
            </button>
            {onOpenSearch && (
              <button
                type="button"
                className="slot-action-btn accent"
                aria-label="搜索网络扩展参考图"
                onClick={() => onOpenSearch('extra-reference')}
              >
                <Search size={12} />
                搜网图
              </button>
            )}
          </div>
        ) : (
          <div className="extra-ref-panel">
            <div className="extra-ref-head">
              <div>
                <span className="micro-label">
                  更多参考素材（{extraRefs.length}/{MAX_EXTRA_REFS}）
                </span>
                <small>可分别指定配饰、背景、材质细节或局部修改</small>
              </div>
              <div className="slot-quick-actions">
                {extraRefs.length < MAX_EXTRA_REFS && (
                  <button
                    type="button"
                    className="slot-action-btn"
                    onClick={() => extraInputRef.current?.click()}
                  >
                    <Plus size={12} />
                    上传图片
                  </button>
                )}
                {onOpenSearch && extraRefs.length < MAX_EXTRA_REFS && (
                  <button
                    type="button"
                    className="slot-action-btn accent"
                    aria-label="搜索网络扩展参考图"
                    onClick={() => onOpenSearch('extra-reference')}
                  >
                    <Search size={12} />
                    搜网图
                  </button>
                )}
                {extraRefs.length === 0 && (
                  <button
                    type="button"
                    className="slot-action-btn"
                    onClick={() => setExtraExpanded(false)}
                  >
                    收起
                  </button>
                )}
              </div>
            </div>

            {extraRefs.length === 0 ? (
              <button
                type="button"
                className="extra-ref-dropzone"
                onClick={() => extraInputRef.current?.click()}
              >
                <ImagePlus size={16} />
                <span>
                  {extraDragging
                    ? '松开以上传扩展参考图'
                    : `点击或拖拽上传配饰、背景、材质细节或局部修改图（最多 ${MAX_EXTRA_REFS} 张）`}
                </span>
              </button>
            ) : (
              <div className="extra-ref-grid">
                {extraRefs.map((item, index) => (
                  <div className="extra-ref-card" key={item.assetId || `${item.name}-${index}`}>
                    <div className="extra-ref-thumb">
                      <img src={item.url} alt={`扩展参考图 ${index + 1}`} />
                      {onCropExtraRef && (
                        <button
                          type="button"
                          className="crop-image dollwear-crop-btn"
                          onClick={() => onCropExtraRef(index)}
                          aria-label={`裁剪扩展参考图 ${index + 1}`}
                          title="裁剪图片"
                        >
                          <Crop size={11} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="remove-image dollwear-remove-btn"
                        onClick={() => onRemoveExtraRef?.(index)}
                        aria-label={`移除扩展参考图 ${index + 1}`}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="extra-ref-controls">
                      <select
                        className="extra-ref-role-select"
                        aria-label={`扩展参考角色 ${index + 1}`}
                        value={item.role || 'accessory'}
                        onChange={(event) =>
                          onUpdateExtraRef?.(index, { role: event.target.value })
                        }
                      >
                        {Object.entries(EXTRA_REF_ROLES).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="extra-ref-note-input"
                        aria-label={`扩展参考备注 ${index + 1}`}
                        value={item.note || ''}
                        onChange={(event) =>
                          onUpdateExtraRef?.(index, { note: event.target.value })
                        }
                        placeholder="例如：只取这顶贝雷帽 / 换成这个咖啡馆背景"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <input
          ref={extraInputRef}
          hidden
          type="file"
          multiple
          accept="image/*"
          aria-label="上传扩展参考图"
          onChange={handleExtraFiles}
        />
      </div>

      <label className="field-label" htmlFor="description">
        设计描述 <small>可选，用来补充参考图中看不清的细节</small>
      </label>
      <textarea
        id="description"
        value={description}
        onChange={(event) => onDescription(event.target.value)}
        placeholder="例如：黑色短款皮衣，白色衬衫，灰色百褶裙；希望保留利落的学院感……"
      />

      <div className="prompt-presets" role="group" aria-label="快捷风格预设">
        <span className="prompt-presets-label">快捷预设</span>
        {PROMPT_PRESETS.map((preset) => {
          const isActive = String(description || '').trim() === preset.text;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-pill ${isActive ? 'active' : ''}`}
              aria-pressed={isActive}
              onClick={() => applyPreset(preset)}
              title={preset.text}
            >
              {preset.label}
            </button>
          );
        })}
        {onRandomConcept && (
          <button
            type="button"
            className="preset-pill"
            onClick={onRandomConcept}
            title="随机生成一套包含风格、配色、配饰与背景的娃衣灵感"
          >
            随机灵感
          </button>
        )}
      </div>

      <div className="reference-actions">
        <button
          className="secondary"
          disabled={(!fashion && extraRefs.length === 0) || analyzing}
          onClick={onAnalyze}
        >
          <Sparkles size={14} />
          {analyzing ? '正在解析服装…' : '解析服装'}
        </button>
        {analyzing && (
          <button className="secondary" onClick={onCancelAnalysis}>
            取消解析
          </button>
        )}
        {onOptimizePrompt && (
          <button className="secondary" disabled={optimizing} onClick={onOptimizePrompt}>
            <Wand2 size={14} />
            {optimizing ? '正在优化提示词…' : 'AI 优化提示词'}
          </button>
        )}
        {optimizing && onCancelOptimize && (
          <button className="secondary" onClick={onCancelOptimize}>
            取消优化
          </button>
        )}
        {onAutoOptimizeChange && (
          <label className="auto-optimize-toggle">
            <input
              type="checkbox"
              checked={autoOptimize}
              onChange={(event) => onAutoOptimizeChange(event.target.checked)}
            />
            <span>生图前自动优化</span>
          </label>
        )}
        {!fashion && dollwears.length > 0 && onRedesignFromScratchChange && (
          <label
            className="auto-optimize-toggle"
            title="先看懂原娃衣图主题再纯文生图重绘新款，避免图生图锁死原衣与背景"
          >
            <input
              type="checkbox"
              checked={redesignFromScratch}
              onChange={(event) => onRedesignFromScratchChange(event.target.checked)}
            />
            <span>衍生新款（不锁原图）</span>
          </label>
        )}
        {analysis && (
          <span className="analysis-status">已解析 {analysis.garments?.length || 0} 个组件</span>
        )}
      </div>

      {analyzing && (
        <div className="analysis-stream" role="status" aria-live="polite">
          <span>正在读取服装信息…</span>
          {analysisText && <pre>{analysisText}</pre>}
        </div>
      )}

      {(optimizing || optimizedPrompt) && (
        <div className="optimized-prompt-box" role="status" aria-live="polite">
          <div className="optimized-prompt-head">
            <span>{optimizing ? '正在流式优化提示词…' : '优化后提示词（可微调）'}</span>
            {!optimizing && optimizedPrompt && onOptimizedPromptChange && (
              <button
                type="button"
                className="text-btn"
                onClick={() => onOptimizedPromptChange('')}
              >
                清空
              </button>
            )}
          </div>
          <textarea
            aria-label="优化后的提示词"
            value={optimizedPrompt}
            readOnly={optimizing}
            onChange={(event) => onOptimizedPromptChange?.(event.target.value)}
            placeholder="正在生成优化后的提示词…"
          />
        </div>
      )}

      {analysis && (
        <div className="analysis-list">
          {analysis.garments?.map((garment, index) => {
            const detailValue =
              garment.summary !== undefined
                ? garment.summary
                : [garment.color, garment.material, garment.silhouette].filter(Boolean).join(' · ');
            return (
              <div className="analysis-row" key={index}>
                {garment.category && (
                  <span className="analysis-category-badge">{garment.category}</span>
                )}
                <input
                  className="analysis-name-input"
                  aria-label={`组件名称 ${index + 1}`}
                  value={garment.name || ''}
                  onChange={(event) => onUpdateGarment?.(index, { name: event.target.value })}
                  placeholder="组件名称"
                />
                <textarea
                  rows={2}
                  className="analysis-detail-input"
                  aria-label={`组件描述 ${index + 1}`}
                  value={detailValue}
                  onChange={(event) => onUpdateGarment?.(index, { summary: event.target.value })}
                  placeholder="颜色 · 材质 · 廓形"
                />
                {onRemoveGarment && (
                  <button
                    type="button"
                    className="analysis-remove-btn"
                    aria-label={`删除组件 ${index + 1}`}
                    onClick={() => onRemoveGarment(index)}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            );
          })}
          {onAddGarment && (
            <div className="analysis-footer">
              <button type="button" className="analysis-add-btn" onClick={onAddGarment}>
                <Plus size={13} />
                添加组件
              </button>
            </div>
          )}
        </div>
      )}

      <div className="section-title compact output-section-title">
        <div>
          <span>02</span>
          <h2>输出内容</h2>
        </div>
        <div className="output-controls">
          <label className="output-count-field">
            <span>画幅比例</span>
            <select
              value={aspectRatio}
              onChange={(event) => onAspectRatioChange?.(event.target.value)}
              aria-label="选择画幅比例"
            >
              {Object.entries(ASPECT_RATIOS).map(([key, info]) => (
                <option key={key} value={key}>
                  {info.label} · {info.desc}
                </option>
              ))}
            </select>
          </label>
          <label className="output-count-field">
            <span>清晰度</span>
            <select
              value={resolution}
              onChange={(event) => onResolutionChange?.(event.target.value)}
              aria-label="选择分辨率"
            >
              {Object.entries(RESOLUTIONS).map(([key, info]) => (
                <option key={key} value={key}>
                  {info.label}
                </option>
              ))}
            </select>
          </label>
          <label className="output-count-field">
            <span>每种张数</span>
            <select
              value={count}
              onChange={(event) => onCount(Number(event.target.value))}
              aria-label="每种输出生成张数"
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
            </select>
          </label>
        </div>
      </div>
      <p className="output-count-hint">
        当前尺寸：{outputWidth} × {outputHeight}（{aspectRatio} · {resolution}）·{' '}
        {isPerDoll
          ? `${dollwears.length} 只娃娃分别试穿，每种各 ${count} 张，共 ${totalOutputCount} 张`
          : `每种已选输出类型各生成 ${count} 张，共 ${totalOutputCount} 张`}
      </p>

      <div className="output-grid">
        {Object.entries(outputs)
          .filter(([key]) => key !== 'selected')
          .map(([key, label]) => (
            <button
              className={`choice ${outputs.selected?.includes(key) ? 'selected' : ''}`}
              key={key}
              onClick={() => onOutput(key)}
            >
              <b>{label}</b>
              <small>
                {key === 'wear'
                  ? '娃娃全身摄影'
                  : key === 'poster'
                    ? '留白宣传构图'
                    : key === 'product'
                      ? '平铺产品展示'
                      : '材质工艺特写'}
              </small>
            </button>
          ))}
      </div>

      {outputs.selected?.includes('poster') && (
        <div className="poster-prompt-row">
          <label htmlFor="poster-prompt">海报想法</label>
          <input
            id="poster-prompt"
            value={posterPrompt}
            onChange={(event) => onPosterPrompt(event.target.value)}
            placeholder="例如：冬日校园感，留白多一点……"
          />
        </div>
      )}
    </section>
  );
}

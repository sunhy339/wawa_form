import { Download, ImagePlus, Layers, Maximize2, RotateCcw, Shuffle, Sparkles } from 'lucide-react';
import { OUTPUTS, RESOLUTIONS, getOutputSize } from '../constants/design';

const JOB_STATUS_LABELS = {
  queued: '排队中',
  generating: '生成中',
  saving: '保存中',
  done: '已完成',
  error: '失败',
};

export function PreviewPanel({
  phase,
  elapsed,
  model,
  models = [],
  resolution = '1K',
  onResolutionChange,
  aspectRatio = '1:1',
  results,
  jobs = [],
  progress = { total: 0, completed: 0, queued: 0, generating: 0, saving: 0, done: 0, error: 0 },
  optimizedPrompt = '',
  onGenerate,
  onRandomGenerate,
  onModelChange,
  onCancel,
  onOpen,
  onRetryJob,
  onUseAsDollwear,
  outputCount,
  doll,
  notify,
  onDownloadAll,
  historyBatches = [],
  activeBatchId = null,
  onSelectBatch,
}) {
  const active = phase === 'optimizing' || phase === 'preparing' || phase === 'generating';
  const outputSize = getOutputSize(resolution, aspectRatio);
  const progressPercent =
    phase === 'optimizing'
      ? 20
      : phase === 'preparing'
        ? 25
        : progress.total > 0
          ? Math.max(15, Math.round((progress.completed / progress.total) * 100))
          : 65;

  const statusText =
    phase === 'success'
      ? '已完成'
      : phase === 'error'
        ? '生成失败'
        : phase === 'optimizing'
          ? '优化中'
          : phase === 'preparing'
            ? '准备中'
            : phase === 'generating'
              ? '生成中'
              : '待生成';

  const actionLabel =
    phase === 'optimizing'
      ? `取消优化 · ${elapsed}s`
      : phase === 'generating'
        ? `取消生成 · ${elapsed}s`
        : phase === 'preparing'
          ? '取消准备'
          : '生成设计预览';

  return (
    <section className="result-rail">
      <div className="result-head">
        <div>
          <span className="eyebrow">LIVE PREVIEW</span>
          <h2>效果预览</h2>
        </div>
        <div className="result-head-actions">
          {onRandomGenerate && (
            <button
              type="button"
              className="secondary"
              disabled={active}
              onClick={onRandomGenerate}
              title="仅根据当前娃娃尺寸，随机搭配服装、配饰和背景直接生图"
            >
              <Shuffle size={14} />
              随机盲盒生图
            </button>
          )}
          {results.length > 0 && onUseAsDollwear && (
            <button
              className="secondary"
              onClick={() => onUseAsDollwear(results[results.length - 1], results.length - 1)}
            >
              <Layers size={15} />
              设为娃衣参考
            </button>
          )}
          <button
            className="secondary"
            onClick={() => (results.length ? onOpen(results.length - 1) : notify('请先生成图片'))}
          >
            <Maximize2 size={15} />
            打开大图
          </button>
        </div>
      </div>

      <div className="canvas">
        <div className="canvas-grid" />
        {phase === 'idle' && results.length === 0 && (
          <div className="empty-preview">
            <ImagePlus size={30} />
            <b>生成结果会显示在这里</b>
            <small>上传参考图或填写描述后开始</small>
            <div className="empty-guide-steps" aria-label="工作室流程引导">
              <span>① 选穿搭与娃衣图</span>
              <span className="guide-arrow" aria-hidden="true">
                →
              </span>
              <span>② 定画幅与输出</span>
              <span className="guide-arrow" aria-hidden="true">
                →
              </span>
              <span>③ 生成并滑块对比原娃</span>
            </div>
          </div>
        )}
        {results.length > 0 && (
          <img className="hero-image" src={results[results.length - 1].url} alt="生成结果" />
        )}
        {active && (
          <div className={`progress ${results.length > 0 ? 'progress-overlay' : ''}`} role="status">
            <div className="spinner" />
            <b>
              {phase === 'optimizing'
                ? '正在优化提示词…'
                : phase === 'preparing'
                  ? '准备参考图…'
                  : '正在生成真实摄影…'}
            </b>
            <small>
              {model} · {resolution} · {aspectRatio}
              {progress.total > 0 ? ` · 已完成 ${progress.completed}/${progress.total}` : ''} ·
              已用时 {elapsed} 秒
            </small>
            <div className="progress-track">
              <i style={{ width: `${progressPercent}%` }} />
            </div>
            {phase === 'optimizing' && (
              <div className="optimize-stream-preview">
                {optimizedPrompt || '正在整理服装细节与微缩比例约束…'}
              </div>
            )}
          </div>
        )}
      </div>

      {jobs.length > 0 && (
        <div className="job-list" aria-label="生成任务进度">
          {jobs.map((job) => (
            <div className={`job-card status-${job.status}`} key={job.id || job.index}>
              <div className="job-card-meta">
                <b>
                  {OUTPUTS[job.type] || job.type}
                  {job.dollName ? ` · ${job.dollName}` : ''} · 第 {job.round + 1} 张
                </b>
                {job.error && <small className="job-error-text">{job.error}</small>}
              </div>
              <div className="job-card-right">
                <span className={`job-badge status-${job.status}`}>
                  {JOB_STATUS_LABELS[job.status] || job.status}
                </span>
                {job.status === 'error' && onRetryJob && (
                  <button
                    type="button"
                    className="secondary job-retry-btn"
                    onClick={() => onRetryJob(job.index)}
                  >
                    <RotateCcw size={12} />
                    重试
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {historyBatches.length > 1 && (
        <div className="batch-history-bar" role="tablist" aria-label="本次会话历史批次">
          <span className="batch-history-label">历史批次</span>
          <div className="batch-history-pills">
            {historyBatches.map((batch) => {
              const isCurrent = batch.id === activeBatchId;
              return (
                <button
                  key={batch.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  className={`batch-pill ${isCurrent ? 'active' : ''}`}
                  onClick={() => onSelectBatch?.(batch.id)}
                  title={`${batch.label} · ${batch.model} · ${batch.resolution} · ${batch.aspectRatio}`}
                >
                  <span>{batch.label}</span>
                  <em>{batch.results.length}</em>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {results.length > 0 && (
        <div className="result-strip">
          <button className="secondary download-all" onClick={onDownloadAll}>
            <Download size={14} />
            下载全部
          </button>
          {results.map((item, i) => (
            <div className="result-card-wrap" key={i}>
              <button className="result-item" onClick={() => onOpen(i)}>
                <img src={item.url} alt={OUTPUTS[item.type] || item.type} />
                <small>
                  {OUTPUTS[item.type] || item.type}
                  {item.dollName ? ` · ${item.dollName}` : ''}
                  {item.saved === false ? ' · 未保存' : item.saved === null ? ' · 保存中' : ''}
                </small>
              </button>
              {onUseAsDollwear && (
                <button
                  type="button"
                  className="result-use-btn"
                  aria-label={`将第 ${i + 1} 张设为娃衣参考`}
                  onClick={() => onUseAsDollwear(item, i)}
                >
                  设为娃衣参考
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="generate-bar">
        <select
          value={model}
          onChange={(e) => onModelChange(e.target.value)}
          aria-label="选择生图模型"
        >
          {models.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        {onResolutionChange && (
          <div className="resolution-pills" role="group" aria-label="快速切换分辨率">
            {Object.keys(RESOLUTIONS).map((key) => (
              <button
                key={key}
                type="button"
                className={`res-pill ${resolution === key ? 'active' : ''}`}
                onClick={() => onResolutionChange(key)}
              >
                {key}
              </button>
            ))}
          </div>
        )}
        <button className="primary generate-btn" onClick={active ? onCancel : onGenerate}>
          <Sparkles size={16} />
          {actionLabel}
        </button>
      </div>

      <div className="fit-summary">
        <div>
          <span>当前尺寸</span>
          <b>{doll}</b>
        </div>
        <div>
          <span>分辨率</span>
          <b>
            {resolution} · {aspectRatio} ({outputSize.replace('x', '×')})
          </b>
        </div>
        <div>
          <span>输出数量</span>
          <small>{outputCount} 张</small>
        </div>
        <div>
          <span>状态</span>
          <b className={phase === 'success' ? 'ok' : phase === 'error' ? 'error' : ''}>
            {statusText}
          </b>
        </div>
      </div>
    </section>
  );
}

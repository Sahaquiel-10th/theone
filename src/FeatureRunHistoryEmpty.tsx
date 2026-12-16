/** An empty history does not grant a standalone run capability. */
export function FeatureRunHistoryEmpty({onTasks,onBrowse}:{onTasks:()=>void;onBrowse:()=>void}){
  return <div className="feature-run-empty">
    <strong>还没有单独运行的 Skills</strong>
    <p>随对话使用的 Skills，回复保留在原对话中。交给 ONE 后台处理的事项，可以在任务记录里查看。</p>
    <div>
      <button type="button" onClick={onTasks}>查看任务记录</button>
      <button type="button" onClick={onBrowse}>浏览可用 Skills</button>
    </div>
  </div>;
}

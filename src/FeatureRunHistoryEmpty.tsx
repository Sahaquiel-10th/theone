/** An empty history does not grant a standalone run capability. */
export function FeatureRunHistoryEmpty({onTasks,onBrowse}:{onTasks:()=>void;onBrowse:()=>void}){
  return <div className="feature-run-empty">
    <strong>还没有单独运行的 Skills</strong>
    <p>在对话中使用 Skills 时，进度和结果都留在原对话中。</p>
    <div>
      <button type="button" onClick={onTasks}>查找对话</button>
      <button type="button" onClick={onBrowse}>浏览可用 Skills</button>
    </div>
  </div>;
}

import type {ConversationRunTurn} from '../server/conversationTurns';
import {coordinatorMessage} from './coordinatorMessage';
import {MessageAttachments} from './MessageAttachments';
import {MessageMarkdown,ImagePreview,hasInlineImage} from './MessageMarkdown';
import {MessageSources} from './MessageSources';
import {OneMessageAvatar} from './OneMessageAvatar';
import {WordReplyDownload} from './WordReplyDownload';
import {TaskAvailableResults} from './TaskAvailableResults';
import {matchesTimeoutReceipt,timeoutReceipt} from './taskMessagePresentation';
import type {ReactNode} from 'react';

/** Render the authorized result at its source without duplicating it into
 * another stored message or treating a progress summary as an artifact. */
export function ConversationReply({run,controls}:{run:ConversationRunTurn;controls?:(message:ReturnType<typeof coordinatorMessage>)=>ReactNode}){
  const source=run.resultMessage;
  const reply=source?.role==='assistant'&&source.id&&source.id===run.resultMessageId?coordinatorMessage(source):undefined;
  const duplicate=!run.local&&source&&matchesTimeoutReceipt(source,timeoutReceipt({id:run.jobId,state:run.state,
    resultOutcome:run.resultOutcome,resultMessageId:run.resultMessageId,userReport:run.userReport},run.recovery));
  return <>
    {reply?<article className="coordinator-message assistant markdown-body" aria-label="ONE 的回复">
      <span className="coordinator-one-avatar" aria-hidden="true"><OneMessageAvatar/></span>
      {duplicate?<details><summary>查看本次处理记录</summary><p>{reply.text}</p></details>
        :<MessageMarkdown receiptId={reply.id} privateImagesOnly codeTools>{reply.text}</MessageMarkdown>}
      {reply.imageUrl?<>{hasInlineImage(reply.text,reply.imageUrl)?null:<ImagePreview src={reply.imageUrl} alt="ONE 生成的图片"/>}
        <a className="coordinator-task-link" href={reply.imageUrl} download>下载图片</a></>:null}
      <MessageAttachments files={reply.files}/>
      <MessageSources message={reply}/>
      {reply.finishReason==='length'?<p role="status">这次回答还没有写完，可以补充要求让 ONE 接着写。</p>:null}
      <div className="coordinator-answer-actions">{controls?.(reply)}
        {run.canExportWord?<WordReplyDownload taskId={run.taskId} messageId={reply.id}/>:null}
      </div>
    </article>:null}
    <TaskAvailableResults results={run.availableResults}/>
  </>;
}

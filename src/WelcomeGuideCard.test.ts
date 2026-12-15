import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {WelcomeGuideCard,WelcomeShareButton,visualCardKind,visualPreviewOptions} from './WelcomeGuideCard';

test('unsupported private visual files never render a share control that CSS could reveal',()=>{
 const props={available:false,busy:false,shared:false,onClick:()=>{}};
 assert.equal(renderToStaticMarkup(createElement(WelcomeShareButton,props)),'');
 assert.match(renderToStaticMarkup(createElement(WelcomeShareButton,{...props,available:true})),/分享/);
 const busy=renderToStaticMarkup(createElement(WelcomeShareButton,{...props,available:true,busy:true,shared:true}));
 assert.match(busy,/disabled/);assert.match(busy,/创建新分享/);
});

test('only welcome images allow sharing, even when stale metadata or a caller asks to expose it',()=>{
 const file={id:'private',title:'<客户方案>.html',showShareAction:true};
 for(const kind of ['web','flow'] as const){
  const card=renderToStaticMarkup(createElement(WelcomeGuideCard,{...file,kind}));
  assert.match(card,/&lt;客户方案&gt;/);
  assert.doesNotMatch(card,/分享|使用说明|<iframe|href=|\/api\//);
  for(const preview of [undefined,{}, {shareable:true}]){
   assert.equal(visualPreviewOptions(kind,preview).shareable,false);
  }
 }
 assert.equal(visualCardKind({welcomeGuide:true,visualDocument:true}),'web');
 assert.equal(visualCardKind({welcomeGuide:true,mimeType:'image/png'}),'welcome');
 assert.equal(visualPreviewOptions('welcome').shareable,false);
 assert.equal(visualPreviewOptions('welcome',{}).shareable,true);
 assert.equal(visualPreviewOptions('welcome',{shareable:false}).shareable,false);
 assert.equal(visualPreviewOptions('welcome',{report:true}).shareable,false);
});

test('private V2 pages do not advertise a nonexistent poster, while old pages, guides and charts keep it',()=>{
 for(const metadata of [{report:true},{posterAvailable:false},{report:true,posterAvailable:false,shareable:false}]){
  const view=visualPreviewOptions('web',metadata);
  assert.equal(view.label,'网页');assert.equal(view.poster,false);assert.equal(view.shareable,false);
  assert.doesNotMatch(view.loading,/说明|流程图/);
 }
 assert.equal(visualPreviewOptions('web',{shareable:false}).poster,true);
 assert.equal(visualPreviewOptions('flow',{shareable:false}).label,'流程图');
 assert.equal(visualPreviewOptions('flow',{shareable:false}).poster,true);
 assert.equal(visualPreviewOptions('welcome',{}).label,'ONE 使用说明');
 assert.equal(visualPreviewOptions('welcome',{}).poster,true);
});

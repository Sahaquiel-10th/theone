import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {CoverLift,coverLight} from './CoverLift';
import {examples} from './industryExamplesData';

test('cover tilt is bounded at the edges and never creates another action',()=>{
  assert.deepEqual(coverLight(.5,.5),{pitch:0,yaw:0,x:50,y:50});
  assert.deepEqual(coverLight(-1,2),{pitch:-1.8,yaw:-2.2,x:0,y:100});
  assert.deepEqual(coverLight(2,-1),{pitch:1.8,yaw:2.2,x:100,y:0});
  const face=renderToStaticMarkup(createElement(CoverLift,{children:'picture'}));
  assert.match(face,/aria-hidden="true"/);
  assert.doesNotMatch(face,/<button|<a |tabindex/i);
});

test('every sample has a local cover and an existing finished example',()=>{
  for(const {id} of examples){
    const cover=readFileSync(new URL('../public/industry-examples/'+id+'-cover.svg',import.meta.url),'utf8');
    assert.match(cover,/viewBox="0 0 660 400"/);
    assert.doesNotMatch(cover,/<script|<foreignObject|href=(?!"#)|@import/i);
    assert.match(readFileSync(new URL('../public/industry-examples/'+id+'.html',import.meta.url),'utf8'),/<title>/i);
  }
});

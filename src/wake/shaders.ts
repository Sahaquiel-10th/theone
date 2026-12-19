// A strip of tiny beads is sampled on a folded surface, then projected in 3D.
// Each bead keeps the same seed from a quiet orbit through coalescence.
const shared=`precision highp float;
uniform vec4 view;  // css width, height, pixel density, core radius
uniform vec4 orb;   // centre x, centre y, clock, expansion
uniform vec2 wake;  // convergence, lid
uniform vec4 hand;  // pointer x, y, presence, accent
const float pi=3.14159265359;
float sat(float a){return clamp(a,0.,1.);}
float sq(float a){return a*a;}
float bell(float x){return exp(-x*x);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
`;
export const threadsVS = shared+`
attribute vec4 sampleA;
attribute vec4 sampleB;
varying vec4 dye;
varying float softness;
void main(){
  float u=sampleA.x;
  float v=sampleA.y;
  float f=sampleA.z;
  float s=sampleA.w;
  float j=sampleB.x,k=sampleB.y,g=sampleB.z,seed=sampleB.w;
  float t=orb.z;

  float gather=wake.x;
  float close=smoothstep(0.05+0.22*s+.11*f,.94+.13*s,gather);
  float extra=step(2.5,f);
  float haze=step(3.5,f);
  float far=step(4.5,f);

  float r=view.w;
  float part=u*2.*pi+.114*t*(1.-.16*f)+f*.66;
  float th=part+close*(.83+.16*v);
  float layer=v-.5;
  float grit=(.006+.082*sq(layer*2.))*(.7+s*s);
  float band=1.98+f*.24+.35*cos(3.*th+.46*t+f*.23)+.19*sin(2.*th-t*.38+v);
  band+=layer*(.56+.48*sin(part*3.+.2*t+f))+.16*cos(5.*part-t*.11+f*.7+layer);
  float bump=.29*sin(2.*th-.28*t+3.*layer+.34*f)+.24*cos(3.*th+.3*t+.84*f);
  vec3 a=vec3(band*cos(th),bump+layer*(.55+.4*sin(part*2.+f+t*.26)),band*sin(th));
  a.y+=.26*sin(part+f*.59+v*2.+t*.38)*layer;
  a+=vec3(j,k,g)*grit;
  a.yz=rot(.46+.09*sin(t*.28+f)-.22*f)*a.yz;
  a.xy=rot(.37-.36*f+.105*sin(t*.36+.56*f))*a.xy;
  a.x*=1.31;
  // Veins: denser, coherent lines within the silver dust.
  float thread=(1.-step(.08,v))*step(f,2.01);
  if(thread>.5){
    a-=vec3(j,k,g)*grit*.83;
  }
  a.y*=1.2;
  if(extra>.5){
    float angle=part+.4*t*.21+close;
    float radius=(1.12+3.87*v+.7*sin(th*2.+g))*(1.+far*.86);
    a=vec3(1.38*radius*cos(angle),radius*sin(angle)*(.42+.42*s)+.48*k+.15*sin(t*.45+u*7.),radius*j*.83);
    a.xy=rot(.24*sin(.24*t+g)+.37*k)*a.xy;
  }
  float perspective=9./max(5.5,9.-a.z);
  vec2 p=a.xy*perspective;
  float span=clamp((view.x/r-5.)/9.,0.,1.);
  p.x*=mix(.74,1.24,span);
  p.y*=mix(1.25,.97,span);
  vec2 origin=orb.xy;
  vec2 screen=origin+vec2(p.x,-p.y)*r;
  vec2 delta=screen-hand.xy;
  float nearby=bell(length(delta)/(1.03*r))*hand.z;
  screen+=nearby*delta*.48;
  screen=origin+(screen-origin)*(1.-close*.91);
  float z=a.z*perspective;
  float focus=sat(.30*abs(z-.45)+haze*.2);
  float glint=pow(.5+.5*sin(t*(.88+.62*s)+seed*40.+v*.45),10.);
  float weave=.26+.74*sq(.5+.5*cos(part*2.5+v*1.55+.2*t+.86*f));
  float reflect=.24+.76*sq(.5+.5*sin(part*3.+layer*2.7-t*.26+.5*f));
  float size=(.58+.86*s*s+.7*glint)*(1.+.18*nearby);
  size*=.93+.12*z;
  size*=mix(1.,1.55,extra);
  size+=haze*(1.+5.*s*s*s)+far*2.5;
  size*=clamp(r/89.,.7,1.32);
  float alpha=(.26+.46*reflect+.22*glint+.14*nearby)*(.48+.52*weave);
  alpha*=mix(1.,.29+.7*glint,extra)*mix(1.,.39,haze)*mix(1.,.45,far);
  alpha*=.75+.22*sat(z*.58+.5);
  alpha*=1.+1.45*thread;
  alpha*=mix(1.12,.92,smoothstep(.08,.8,gather));
  float mask=1.-smoothstep(.55,.98,close);
  alpha*=mask*(1.-smoothstep(.78,.97,gather))*(1.-smoothstep(.01,.12,orb.w));
  alpha*=1.-.32*focus;
  float warm=step(.958,s)*(.31+.69*glint)+.25*nearby;
  alpha*=1.+warm*.64;
  size+=warm*.38;
  vec3 tint=mix(vec3(.81,.87,.95),vec3(1.,.83,.46),warm);
  dye=vec4(tint,sat(alpha));
  softness=sat(.12+focus*.5+.47*haze);
  gl_PointSize=clamp(view.z*size*(1.16+focus*.55),1.,36.);
  gl_Position=vec4(screen/view.xy*vec2(2.,-2.)+vec2(-1.,1.),0,1);
}`;
export const threadsFS = `precision mediump float;varying vec4 dye;varying float softness;
void main(){
 vec2 off=gl_PointCoord-.5;float d=dot(off,off)*4.;
 float opacity=mix(1.-smoothstep(.24,1.,d),exp(-4.1*d),softness)*dye.a;
 gl_FragColor=vec4(dye.rgb*opacity,opacity);
}`;

export const bodyVS = shared+`attribute vec2 corner;
void main(){
 vec2 p=orb.xy+corner*(view.w*1.54+3.);
 vec2 a=mix(p,view.xy*(.5+.5*corner),step(.00001,orb.w));
 gl_Position=vec4(a/view.xy*vec2(2.,-2.)+vec2(-1.,1.),0,1);
}`;
export const bodyFS = shared+`
float edge(vec2 p,float t,float slow){
 float a=atan(p.y,p.x);
 return ( .063*sin(a*3.+.97*t+.66)+.039*cos(2.*a-.73*t+.14)+.018*sin(5.*a-.84*t+.4)+.014*cos(4.*a+1.4*t) )*slow;
}
// Softboxes, black flags and a warm kick, in the reflected viewing direction.
vec3 studio(vec3 d,float t){
 vec2 u=d.xy;
 float v=d.y+.115*d.x+.10*d.z+.09*sin(u.x*3.+t);
 float ceiling=smoothstep(.12,.89,v);
 vec3 c=mix(vec3(.052,.067,.084),vec3(.40,.45,.51),ceiling);
 c+=vec3(.32,.37,.40)*(1.-smoothstep(-.93,.31,v));
 c+=vec3(.33,.34,.33)*bell((v+.55)*3.5);
 c*=.76+.24*d.z;
 c+=vec3(.8,.84,.85)*smoothstep(.14,.61,v)*smoothstep(-.6,.25,-d.x+d.z*.39);
 c+=vec3(.53,.56,.61)*bell((v-.38)*6.5)*smoothstep(-.52,.57,d.x);
 c*=1.-.83*smoothstep(.01,.125,v+.05)*(1.-smoothstep(.12,.28,v));
 c*=1.-.81*bell((v+.16)*9.);
 c+=vec3(.69,.72,.74)*bell((v+.215)*38.)*smoothstep(-.84,.5,-d.x);
 c+=vec3(.63,.7,.8)*bell((d.x+.75-.26*d.y)*9.)*smoothstep(-.42,.74,d.z);
 c+=vec3(.75,.8,.87)*bell((d.x-.89+.16*d.y)*18.)*smoothstep(-.8,.13,d.z);
 c*=1.-.81*(1.-smoothstep(.01,.115,abs(d.x-.46*d.y+.22)))*smoothstep(.26,.52,d.y);
 c+=vec3(.41,.35,.27)*bell((d.y+.67)*16.)*smoothstep(-.25,.7,d.x);
 c+=vec3(.48,.52,.54)*bell((.81*d.x+.34*d.y-.35*d.z+.22)*19.)*smoothstep(.1,.56,d.y);
 return c;
}
void main(){
 vec2 xy=vec2(gl_FragCoord.x/view.z,view.y-gl_FragCoord.y/view.z);
 float R=view.w,t=orb.z*.74;
 float fill=orb.w;
 vec2 d=(xy-orb.xy)*vec2(1.,-1.);
 float l=length(d);
 vec2 dir=d/max(l,.001);
 float a=atan(dir.y,dir.x);
 float slow=(.75+.13*wake.x*(1.-wake.x)*4.);
 float w=edge(dir,t,slow);
 float e=1.+w;
 float dist=l-R*e;
 float ripple=0.;
 if(fill>0.){
   float dt=mix(.68*fill+.32*smoothstep(0.,.99,fill),1.,smoothstep(.60,.887,fill));
   float desktop=step(1099.99,view.x)*step(583.99,view.y);
   vec2 offset=mix(vec2(0.,-56.),vec2(38.,0.),desktop)*dt;
   vec2 target=.5*view.xy-mix(vec2(10.,68.),vec2(50.5,12.5),desktop);
   vec2 box=mix(vec2(R),target,dt);
   float rad=mix(min(box.x,box.y),mix(20.,45.,desktop),smoothstep(.05,1.,fill));
   vec2 q=abs(d-offset)-box+rad;
   if(d.x<0.)q.x+=desktop*32.*bell(d.y/40.)*smoothstep(.65,.92,fill);
   if(d.x>0.)q.x+=desktop*11.*(bell((xy.y-121.)/24.)+bell((xy.y-view.y+175.)/24.))*smoothstep(.7,.94,fill);
   float sdf=min(max(q.x,q.y),0.)+length(max(q,0.))-rad;
   ripple=sin(pi*fill)*(1.-smoothstep(.52,.88,fill));
   dist=sdf-R*(1.-dt)*w-ripple*(min(view.x,view.y)*.016*(sin(3.*a+t+fill*4.)+.4*sin(5.*a-fill*6.+t)));
 }
 float aa=1./view.z;
 float env=1.-smoothstep(-aa*.65,aa*.65,dist);
 if(dist>aa){
   float g=.085*exp(-dist/(R*.10))+.044*exp(-dist/(R*.32));
   g*=(1.-smoothstep(R*.19,R*.42,dist))*(1.-smoothstep(.57,.93,fill));
   float shade=smoothstep(.22,.45,fill)*(1.-smoothstep(.81,.985,fill));
   vec3 wall=mix(vec3(.054,.067,.082),vec3(.14,.166,.188),exp(-dot(d/view.xy,d/view.xy)*6.));
   gl_FragColor=vec4(mix(vec3(.84,.9,.98)*g,wall+vec3(.84,.9,.98)*g,shade),mix(g,1.,shade));return;
 }
 float r=sat(1.+dist/R);
 vec2 p=r*dir;
 float z=sqrt(1.-r*r);
 float spin=t*.62+.24;
 float bend=.073*sin(spin+p.y*3.+p.x)+.04*sin(p.x*4.-t);
 vec2 grad=dir*r;
 grad+=vec2(.07*sin(2.54*p.y+1.7*t-p.x),.08*sin(4.1*p.x-t)+.3*w)*z;
 grad+=smoothstep(.05,.6,r)*vec2(dir.y,-dir.x)*(.116*cos(3.*a+t)-.052*sin(2.*a-.73*t)+.056*cos(5.*a-.84*t))*slow;
 float line=.52+.07*sin(a*2.+t);
 float neck=bell((r-line)*8.);
 grad-=dir*neck*.59*(1.-smoothstep(.01,.48,fill));
 vec3 n=normalize(vec3(grad,z+.04));
 vec3 ref=reflect(vec3(.0,.0,-1.),n);
 ref.xy=rot(.42+bend+.17*sin(t*.82))*ref.xy;
 ref.xz=rot(.46+.19*cos(t*.75)+.23*hand.w)*ref.xz;
 ref.yz=rot(-.1+.068*sin(t*1.36))*ref.yz;
 vec3 metal=studio(ref,t);
 float fres=pow(1.-z,2.5);
 float soft=bell((r-.91)*11.);
 metal=mix(metal,vec3(.59,.66,.73),.086+.24*fres);
 metal-=.19*pow(max(metal-.55,vec3(0.)),vec3(.8));
 metal+=vec3(.3,.34,.38)*soft*sq(.5+.5*cos(3.*a+t));
 metal+=vec3(.74,.78,.82)*bell((dist+1.65)*.82)*(.39+.52*sin(a+.12)*sin(a+.12));
 metal+=vec3(.30,.32,.34)*fres;
 float shadow=1.-smoothstep(.43,.68,r+.04*sin(a*3.+t));
 metal*=1.-shadow*.8*(1.-smoothstep(.01,.26,fill));
 metal+=vec3(.43,.30,.08)*wake.y*bell((r-.52)*13.)*(.7+.3*cos(a*2.+t))*(1.-smoothstep(.0,.3,fill));
 float merge=smoothstep(.025,.41,fill)*(1.-smoothstep(-R*.75,-1.,dist)*.64);
 merge=max(merge,.56*smoothstep(.08,.33,fill)*(1.-smoothstep(.05,.7,r)));
 vec3 surface=mix(vec3(.81,.845,.858),vec3(.84,.86,.88),xy.y/view.y);
 metal=mix(metal,surface,sat(merge+.69*smoothstep(.52,.94,fill)));
 float shine=bell((dist+4.)/4.);
 metal+=shine*ripple*.17;
 float alpha=env*(1.-smoothstep(.72,.977,fill));
 gl_FragColor=vec4(metal*alpha,alpha);
}`;

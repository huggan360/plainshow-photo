/** The Effects tab. Everything works in linear light, in the original's own frame, on the developed picture. */
import { HEAD } from './shaders.ts';

/** Points spread evenly over a disk, sampled from smaller copies so a few are enough. */
const DISK = `const float GOLD=2.39996323; vec3 disk(sampler2D t,vec2 p,vec2 r,float n,float lod){ vec3 s=vec3(0); for(float i=0.;i<n;i++){ float a=i*GOLD; s+=textureLod(t,p+vec2(cos(a),sin(a))*sqrt((i+.5)/n)*r,lod).rgb; } return s/n; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
vec3 warmth(float w){ return w>=0.?mix(vec3(1),vec3(1.25,.78,.36),w):mix(vec3(1),vec3(.62,.86,1.35),-w); }
`;

/**
 * Moves the outlines in a depth map onto those in the photo. The model sees the photo small, so leaves and
 * hair get a rim of what is behind them. Near an outline, the colors on both sides tell which one a point is of.
 */
export const REFINE = HEAD + `uniform sampler2D uImage,uDepth,uCut; uniform float uAspect; uniform bool uKnown;
vec3 look(vec2 p){ vec3 c=enc(textureLod(uImage,p,.7).rgb); return min(c,1.5); } // a little smaller, so that noise is no outline
void main(){ float d=texture(uDepth,uv).r,low=d,high=d; vec2 r=vec2(.009/uAspect,.009);
 for(int i=0;i<16;i++){ float a=float(i)*2.39996323; float e=texture(uDepth,uv+vec2(cos(a),sin(a))*sqrt((float(i)+.5)/16.)*r).r; low=min(low,e); high=max(high,e); }
 // A road or a wall seen from the side changes evenly. Only a jump is an outline.
 float jump=0.; for(int i=0;i<8;i++){ float a=float(i)*.3927; vec2 q=vec2(cos(a),sin(a))*r*1.2; jump=max(jump,abs(texture(uDepth,uv+q).r+texture(uDepth,uv-q).r-2.*d)); } jump=smoothstep(.02+.02*d,.05+.06*d,jump);
 if(high-low>.05&&jump>0.){ float mid=(low+high)*.5,off=(high-low)*.2; vec4 N=vec4(0),F=vec4(0); vec2 D=vec2(0);
  for(int i=0;i<96;i++){ float a=float(i)*2.39996323,k=sqrt((float(i)+.5)/96.); vec2 p=uv+vec2(cos(a),sin(a))*k*r*1.25; float e=texture(uDepth,p).r; vec4 c=vec4(look(p),1)*(1.-.5*k); if(e>mid+off){ N+=c; D.x+=e*c.a; } else if(e<mid-off){ F+=c; D.y+=e*c.a; } }
  if(N.a>1.&&F.a>1.){ D/=vec2(N.a,F.a); vec3 n=N.rgb/N.a,f=F.rgb/F.a,line=n-f; float apart=length(line),a=dot(look(uv)-f,line)/max(dot(line,line),1e-5),was=(d-D.y)/max(D.x-D.y,.01);
   a=smoothstep(.2,.8,clamp(a,0.,1.)*.75+clamp(was,0.,1.)*.25); d=mix(d,mix(D.y,D.x,a),smoothstep(.05,.15,apart)*jump); } }
 // The outline of the subject is known better than its depth: inside it nothing is as far away as what is behind it.
 if(uKnown){ float m=texture(uCut,uv).r; vec2 I=vec2(0),O=vec2(0),many=vec2(0); for(int i=0;i<40;i++){ float a=float(i)*2.39996323; vec2 p=uv+vec2(cos(a)/uAspect,sin(a))*sqrt((float(i)+.5)/40.)*.016; float e=texture(uDepth,p).r,c=texture(uCut,p).r; I+=vec2(e,1)*step(.85,c)*exp(e*24.-12.); O+=vec2(e,1)*step(c,.15)*exp(12.-e*24.); many+=vec2(step(.85,c),step(c,.15)); }
  if(I.y>0.&&O.y>0.){ float inn=I.x/I.y,outt=O.x/O.y,gap=inn-outt; if(gap>.04){ float k=smoothstep(.04,.08,gap),inner=d<inn-gap*.12?inn:d,outer=d>outt+gap*.12?outt:d; k*=smoothstep(0.,4.,min(many.x,many.y)); d=mix(d,mix(outer,inner,smoothstep(.46,.54,m)),k); } } }
 o=vec4(d,0,0,1); }`;
/** The map of surfaces, drawn along the photo's own edges: a point is what its likes around it are, in color, depth and subject. */
export const SURFACES = HEAD + `uniform sampler2D uImage,uDepth,uCut,uFelt; uniform float uAspect; uniform bool uKnown;
vec3 look(vec2 p){ return min(enc(textureLod(uImage,p,.7).rgb),1.); }
void main(){ vec3 c=look(uv); float d=texture(uDepth,uv).r,m=uKnown?texture(uCut,uv).r:0.; vec2 s=vec2(0); float n=0.;
 for(int i=0;i<72;i++){ float a=float(i)*2.39996323,k=sqrt((float(i)+.5)/72.); vec2 p=uv+vec2(cos(a)/uAspect,sin(a))*k*.022; vec3 e=look(p)-c; float w=exp(-dot(e,e)*55.-abs(texture(uDepth,p).r-d)*30.-k*k*1.5); if(uKnown) w*=1.-.98*abs(texture(uCut,p).r-m); w+=1e-5; s+=texture(uFelt,p).rg*w; n+=w; }
 o=vec4(s/n,0,1); }`;

/** What needs to know how far away things are: light on the scene and depth blur. uDepth is 1 up close, 0 far away. */
export const DEPTH = HEAD + DISK + `uniform sampler2D uImage,uMip,uDepth; uniform vec3 uBlur; uniform float uAspect,uTall; float depth(vec2 p){ return texture(uDepth,p).r; }
float coc(float d){ return clamp((abs(d-uBlur.y)-uBlur.z*.5)/.45,0.,1.)*uBlur.x; }
void main(){ vec3 c=dec(texture(uImage,uv).rgb); float d=depth(uv);
 if(uBlur.x>0.){ float own=coc(d),wide=own; for(int i=0;i<8;i++){ float a=float(i)*.785; vec2 q=uv+vec2(cos(a)/uAspect,sin(a))*.012; float e=depth(q); if(e>d+.04) wide=max(wide,coc(e)*.7); }
  if(wide>.004){ float r=wide*.035,lod=max(0.,log2(r*uTall/5.)); vec3 s=vec3(0); float n=0.;
   for(float i=0.;i<72.;i++){ float a=i*GOLD,k=sqrt((i+.5)/72.); vec2 q=uv+vec2(cos(a)/uAspect,sin(a))*k*r; float e=depth(q),there=coc(e); vec3 t=dec(textureLod(uMip,q,lod).rgb);
    // Something sharp behind or beside never smears into what is blurred.
    float w=clamp((there-k*wide)/max(wide,.001)*3.+1.,e>d+.03?0.:.02,1.); w*=1.+6.*pow(clamp(dot(t,L),0.,1.),4.); s+=t*w; n+=w; }
   c=mix(c,s/n,smoothstep(.004,.09,wide)); } }
 o=vec4(enc(c),1); }`;

/** Where a light shines: the way it points in the world, and the cosine of half its angle. All around below -1. */
const AIMED = (n: number) => `uniform vec4 uAim[${n}]; float beam(vec4 aim,vec3 way){ return aim.w<-1.?1.:smoothstep(aim.w-(1.-aim.w)*.35-.004,mix(aim.w,1.,.45),dot(way,aim.xyz)); }
`;
/**
 * A light seen in the air. How much of it a point shows depends on how much air there is in front of that point close
 * to the light, so it thins out softly over the ground instead of stopping, and what stands in the way throws shafts
 * of shadow. The steps are taken where the light is strongest: evenly by the angle seen from it.
 * uLamp: place, depth, size. uHow: glow, rays, length of the rays.
 */
export const AIR = HEAD + AIMED(6) + `uniform sampler2D uBright,uDepth; uniform vec4 uLamp[6]; uniform vec3 uTone[6]; uniform vec3 uHow[6]; uniform int uLamps,uSteps,uShadow; uniform float uAspect;
const float B=.04; float near(vec2 p){ return textureLod(uDepth,p,0.).r; }
void main(){ vec2 one=vec2(uAspect,1); ivec2 cell=ivec2(gl_FragCoord.xy)&3; float turn=(float((cell.x*5+cell.y*7+cell.x*cell.y*3)&15)+.5)/16.,d=near(uv),end=1./(d+B); vec3 V=vec3((uv-.5)*one,1),sum=vec3(0); float span=length(V);
 for(int i=0;i<uLamps;i++){ vec4 lamp=uLamp[i]; float at=lamp.z+B,r=length((uv-lamp.xy)*one),size=lamp.w; vec3 S=vec3((lamp.xy-.5)*one,1)/at;
  float mid=dot(V,S)/dot(V,V),gap=max(length(V*mid-S),(.004+size*.12)/at)/span,first=atan(-mid/gap),last=atan((end-mid)/gap),whole=1.5708-first,seen=0.,most=0.;
  for(int k=0;k<uSteps;k++){ float z=mid+gap*tan(mix(first,last,(float(k)+turn)/float(uSteps))); vec3 P=V*z; float here=1./z-B,lit=beam(uAim[i],normalize(P-S)); if(lit<.003) continue;
   // One over the distance is linear across the picture, so the way to the light is a straight line in the map too.
   float free=1.; for(int j=0;j<uShadow;j++){ float t=(float(j)+fract(turn*7.+float(k)*.618))/float(uShadow); vec2 p=mix(uv,lamp.xy,t); if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) break; float over=near(p)-mix(here,lamp.z,t); free*=1.-smoothstep(.012,.05,over)*(1.-smoothstep(.3,.5,over))*min(1.,9./float(uShadow)); if(free<.02) break; }
   seen+=lit*free; most+=lit; }
  seen=mix(most,seen,.68); // light is thrown about in the air, into the shadows too
  seen*=(last-first)/whole/float(uSteps); if(uAim[i].w>=-1.) seen/=.12+.88*acos(clamp(uAim[i].w,-1.,1.))/1.5708;
  float core=1.-smoothstep(lamp.z-.01-size*.06,lamp.z+.02+size*.12,d),face=uAim[i].w<-1.?1.:mix(.25,1.,smoothstep(-.4,.9,dot(normalize(-S),uAim[i].xyz)));
  if(uHow[i].x>0.) sum+=(exp(-r*r/(size*size*.35))*1.5*core*face+(.55*exp(-r/(size*1.6))+.12*exp(-r/(size*5.)))*seen*1.15)*uHow[i].x*mix(vec3(1),uTone[i],.85);
  if(uHow[i].y>0.){ float reach=mix(.35,1.,uHow[i].z),s=0.,m=0.; for(int k=0;k<40;k++){ float t=(float(k)+turn)/40.*reach,w=1.-.5*t/reach; vec2 p=mix(uv,lamp.xy,t); s+=max(textureLod(uBright,p,1.5).a,.5)*exp(-length((p-lamp.xy)*one)*3.2)*w; m+=w; }
   sum+=pow(s/m,1.4)*uHow[i].y*2.6*exp(-r*mix(4.2,1.5,uHow[i].z))*seen*(uAim[i].w<-1.?seen:1.)*uTone[i]; } }
 o=vec4(min(sum,24.),1); }`;

/** How much mist there is on the way to a depth, before it drifts. uMist: how much, where it begins, how warm. */
const THICK = `uniform vec3 uMist; float thick(float d){ return pow(max(0.,(1.-d-uMist.y)/max(1.-uMist.y,.05)),1.3)*uMist.x*3.; }
`;
/**
 * Mist as a volume. Along the way to each point it is as thick as it drifts there, and at every step the lights look
 * in through the depth map: what stands between throws its shadow through the mist. Gives the light in the mist, and
 * in alpha how thick it is compared to THICK. Neighbours take their steps in different places, and HAZE joins them.
 * uLamp: place, depth, size. uHow: how strong, whether it is the sky, whether its color is the photo's own.
 */
const VAPOUR = `const float B=.04; uniform highp sampler3D uNoise; /** Without the creases of a straight line between two values. */ vec2 vapour(vec3 q){ q=q*64.+.5; vec3 i=floor(q),f=q-i; return textureLod(uNoise,(i+f*f*(3.-2.*f)-.5)/64.,0.).rg; } float hash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
/** More light comes on towards the eye than is thrown back. */
float forward(float c){ return mix(1.,.75/pow(1.25-c,1.5),.45); }
`;
export const FOG = HEAD + THICK + AIMED(10) + VAPOUR + `uniform sampler2D uMip,uDepth; uniform vec4 uLamp[10]; uniform vec3 uTone[10],uHow[10],uGround; uniform int uLamps,uSteps,uShadow; uniform float uAspect,uTall,uHigh,uVary;
/** Banks and wisps in the world, as large up close as far away, and thicker low above the ground. One on the whole. */
float drift(vec2 X,float d){ float z=1./(d+B); vec3 W=vec3(X,1)*z; float l=log2(z)*.8,k=floor(l),s=.34*exp2(-k); vec3 q=W*vec3(1,2.1,1);
 q+=(vapour(q*s*.45+.37).r-.5)*.7/s*.4; float n=mix(vapour(q*s).r,vapour(q*s*.5).r,l-k)-.5,e=mix(vapour(q*s*3.1).g,vapour(q*s*1.55).g,l-k)-.5,wide=vapour(W*vec3(.055,.03,.055)+.61).r-.5;
 float more=max(0.,uVary-.25)/.75,thin=max(.05*(1.-more),1.+(n*4.6+e*1.3)*min(uVary*4.,1.+more*1.6)+wide*9.*more)/(1.+more*.5);
 // How far above the ground, with the eye at one. The top of a low layer rolls.
 float above=max(0.,1.-dot(uGround,W)),top=.1*exp2(uHigh*6.5),in0=1.-smoothstep(top*.45,top,above+(n*1.6+e*.5)*top*min(1.,.35+uVary)); return thin*mix(in0*(1.+6.*pow(1.-uHigh,1.5)),1.,smoothstep(.8,1.,uHigh)); }
void main(){ float d=texture(uDepth,uv).r,most=1.-uMist.y; vec2 one=vec2(uAspect,1),X=(uv-.5)*one; ivec2 cell=ivec2(gl_FragCoord.xy)&3; float turn=(float((cell.x*5+cell.y*7+cell.x*cell.y*3)&15)+.5)/16.;
 if(d>=most){ o=vec4(0,0,0,1); return; }
 vec3 own[10]; for(int i=0;i<uLamps;i++) { own[i]=uTone[i]; if(uHow[i].z>.5){ // a lamp is burnt out to white in most photos, and shows its color around it
  float l=log2(max(1.,uLamp[i].w*uTall*.5)); vec3 c=dec(min(textureLod(uMip,uLamp[i].xy,l).rgb,1.)),about=dec(min(textureLod(uMip,uLamp[i].xy,l+2.).rgb,1.))+.004; if(uHow[i].y<.5) c=mix(c,about/max(about.r,max(about.g,about.b))*max(c.r,max(c.g,c.b)),.65); own[i]=c+.02; } }
 float all=thick(d),was=0.,gone=0.,through=1.; vec3 sum=vec3(0);
 for(int s=0;s<uSteps;s++){ float t=(float(s)+1.)/float(uSteps),mid=(float(s)+turn)/float(uSteps),here=mix(most,d,mid),to=thick(mix(most,d,t)),part=(to-was)*drift(X,here); was=to; gone+=part;
  float left=through*exp(-part),w=through-left; through=left; if(w<.0015) continue; vec3 lit=vec3(0);
  for(int i=0;i<uLamps;i++){ vec4 lamp=uLamp[i]; float sky=uHow[i].y,at=lamp.z+B; vec2 gap=(lamp.xy-uv)*one; float across=length(gap),fall;
   if(sky>.5) fall=.75*exp(-across*3.4)+.3*exp(-across*1.1);
   else { vec3 way=vec3((lamp.xy-.5)*one,1)/at-vec3(X,1)/(here+B); float x=max(0.,length(way)*at-lamp.w*.5); vec3 to=normalize(way); fall=exp(-x*uMist.x*1.2)*(1.1/(1.+150.*x*x)+.11/(1.+10.*x*x))*beam(uAim[i],-to)*forward(dot(normalize(vec3(X,1)),to)); }
   fall*=uHow[i].x; if(fall<.004) continue;
   // One over the distance is linear across the picture, so the way to the light is a straight line in the depth map too.
   float free=1.,wide=.012+lamp.w*.05; for(int k=0;k<uShadow;k++){ float r=(float(k)+fract(turn*7.+float(s)*.618))/float(uShadow); r*=mix(1.,r,.35); vec2 p=mix(uv,lamp.xy,r); float over=textureLod(uDepth,p,0.).r-mix(here,lamp.z,r);
     float hit=smoothstep(.012,.012+wide,over); hit*=1.-smoothstep(.22,.42,over); free*=1.-hit*(sky>.5?min(1.,5./float(uShadow)):min(1.,8./float(uShadow))); if(free<.02) break; }
   lit+=own[i]*fall*free; }
  sum+=lit*w; }
 o=vec4(min(sum/max(1.-through,1e-4),12.),all>1e-4?clamp(gone/all,.1,3.):1.); }`;
/** The mist over the photo. What is behind it gets softer, as light is thrown about on the way here. */
export const HAZE = HEAD + DISK + THICK + `uniform sampler2D uImage,uMip,uDepth,uFog; uniform float uAspect,uTall;
void main(){ vec3 c=dec(texture(uImage,uv).rgb); float d=texture(uDepth,uv).r,all=thick(d);
 if(all>0.){ vec2 px=1./vec2(textureSize(uFog,0)); vec4 f=vec4(0); float n=0.; // the same depth only, so that hair and leaves stay clean
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 p=uv+vec2(x,y)*px; float w=(x==-2||x==2?.5:1.)*(y==-2||y==2?.5:1.)*(exp(-abs(textureLod(uDepth,p,0.).r-d)*45.)+.002); f+=textureLod(uFog,p,0.)*w; n+=w; } f/=n;
  float left=exp(-all*f.a),r=.004+.03*(1.-left),m=0.; vec3 s=vec3(0); for(float i=0.;i<20.;i++){ float a=i*GOLD; vec2 p=uv+vec2(cos(a)/uAspect,sin(a))*sqrt((i+.5)/20.)*r; float w=1.-smoothstep(.02,.08,textureLod(uDepth,p,0.).r-d)+.001; s+=dec(textureLod(uMip,p,max(0.,log2(r*uTall/3.5))).rgb)*w; m+=w; }
  c=mix(c,s/m,.65*(1.-left));
  vec3 air=dec(textureLod(uMip,uv,20.).rgb),by=dec(textureLod(uMip,uv,max(0.,log2(uTall*.3))).rgb); air=mix(air,by,.35); air=mix(air,vec3(dot(air,L)),.35); air=(air*.8+.26*smoothstep(.05,.4,dot(air,L))+.006);
  vec3 tint=warmth(uMist.z*.5); c=c*left+air*tint*(1.-left);
  c=1.-(1.-min(c,1.))*exp(-f.rgb*tint*(1.-left)); }
 // Slow slopes would show steps without a little noise.
 o=vec4(enc(c)+(hash(gl_FragCoord.xy)-.5)/900.,1); }`;

/**
 * Clouds that hang in the scene. Each is a heap of balls with billows on it and a flat bottom, with what stands in
 * front of it cut out by depth. At every step the light is followed out through the cloud itself, so it has a bright
 * and a dark side. Water shows them too: from there the way goes on up from the ripples.
 * uCloud: place, depth, size. uPuff: how dense, half its width, which shape. uBall: eight for each cloud.
 */
export const CLOUD = HEAD + THICK + AIMED(10) + VAPOUR + `uniform sampler2D uMip,uDepth,uSurface; uniform vec4 uCloud[6],uPuff[6],uBall[48],uLamp[10]; uniform vec3 uTone[10],uHow[10],uGround; uniform int uClouds,uLamps,uSteps; uniform bool uFlat; uniform float uAspect,uTall;
/** How far inside the heap a place is, before the billows. */
float heap(vec3 p,int c){ float s=-9.; for(int k=0;k<8;k++){ vec4 b=uBall[c*8+k]; float e=b.w-length(p-b.xyz),h=max(.16-abs(s-e),0.)/.16; s=max(s,e)+h*h*.04; } return min(s,(.27-p.y)*1.1); }
float puff(vec3 p,int c,bool fine){ float s=heap(p,c); if(s<-.3) return 0.; vec3 q=p+uPuff[c].z*vec3(3.7,6.1,8.3); s+=(vapour(q*.23).r-.5)*.34+(vapour(q*.55+.3).g-.5)*.26; if(fine) s+=(vapour(q*1.23+.7).g-.5)*.12+(vapour(q*2.9).g-.5)*.05; return smoothstep(0.,.2,s); }
vec3 amb,own[10]; vec2 one; float turn;
/** What a way through the clouds shows: their light, and how much of what is behind them comes through. */
vec4 along(vec3 O,vec3 D,float near,float end,int steps){ vec3 sum=vec3(0),V=normalize(D); float left=1.;
 for(int c=0;c<uClouds;c++){ // the closest one comes first
  vec4 cloud=uCloud[c],how=uPuff[c]; float at=cloud.z+B,R=cloud.w/at; vec3 C=vec3((cloud.xy-.5)*one,1)/at,E=vec3(how.y+.75,.95,1.)*R,v=D/E,o0=(O-C)/E; float a=dot(v,v),b=dot(v,o0),h=b*b-a*(dot(o0,o0)-1.); if(h<=0.) continue; h=sqrt(h);
  float from=max((-b-h)/a,near),to=min((-b+h)/a,end); if(to<=from) continue; float part=(to-from)/float(steps),thin=how.x*13./R*length(D)*part,through=1.; vec3 lit=vec3(0);
  float haze=1.-exp(-thick(cloud.z));
  for(int s=0;s<steps;s++){ vec3 P=O+D*(from+(float(s)+turn)*part),p=(P-C)/R; float d=puff(p,c,true); if(d<.004) continue; float w=through*(1.-exp(-d*thin)); through*=exp(-d*thin);
   float up=clamp(.5-p.y*.8,0.,1.); vec3 got=amb*mix(.24,.62,up);
   for(int i=-1;i<uLamps;i++){ vec3 T; float power; vec3 color;
    if(i<0){ T=normalize(vec3(-.45,-.8,-.35)); power=2.4; color=amb; }
    else { bool far=uHow[i].y>.5; vec3 S=vec3((uLamp[i].xy-.5)*one,1)/(far?.004:uLamp[i].z+B),way=S-P; T=normalize(way); color=own[i]; if(far) power=uHow[i].x*.4; else { float x=max(0.,length(way)*(uLamp[i].z+B)-uLamp[i].w*.5); power=uHow[i].x*(1.1/(1.+60.*x*x)+.16/(1.+7.*x*x))*beam(uAim[i],-T); } }
    if(power<.01) continue; float deep=0.; for(int k=1;k<=5;k++){ float r=.028*float(k*k)+.02; deep+=puff(p+T*r,c,k<3)*(.03+.05*float(k)); } deep*=how.x*13.;
    got+=color*power*(exp(-deep)*.8*forward(dot(V,T))+.26*exp(-deep*.22)); }
   lit+=got*w; if(through<.01) break; }
  float cover=1.-through; lit=mix(lit,amb*.8*cover,haze); sum+=lit*left; left*=through; if(left<.01) break; }
 return vec4(sum,left); }
void main(){ one=vec2(uAspect,1); vec2 X=(uv-.5)*one,e=vec2(.0016/uAspect,.0016); ivec2 cell=ivec2(gl_FragCoord.xy)&3; turn=(float((cell.x*5+cell.y*7+cell.x*cell.y*3)&15)+.5)/16.;
 float d=texture(uDepth,uv).r,less=min(min(texture(uDepth,uv+e).r,texture(uDepth,uv-e).r),min(texture(uDepth,uv+e*vec2(1,-1)).r,texture(uDepth,uv+e*vec2(-1,1)).r)); // hair is a little wider in the depth map than in the photo
 vec3 air=dec(textureLod(uMip,uv,20.).rgb),sky=dec(textureLod(uMip,vec2(.5,.1),max(0.,log2(uTall*.3))).rgb); amb=mix(air,sky,.6); amb=mix(amb,vec3(dot(amb,L)),.45)*1.25+.004;
 for(int i=0;i<uLamps;i++){ own[i]=uTone[i]; if(uHow[i].z>.5){ float l=log2(max(1.,uLamp[i].w*uTall*.5)); own[i]=dec(min(textureLod(uMip,uLamp[i].xy,l+1.).rgb,1.))+.02; } }
 vec4 seen=along(vec3(0),vec3(X,1),.9,1./(mix(less,d,.2)+B),uSteps);
 if(uFlat&&seen.a>.02){ vec2 felt=texture(uSurface,uv).rg; float on=dot(uGround,vec3(X,1)),sea=smoothstep(.8,.92,felt.r)*smoothstep(.3,.7,felt.g)*(1.-smoothstep(.08,.16,abs(d+B-on)));
  if(sea>.01&&on>B){ vec3 P=vec3(X,1)/on,N=-normalize(uGround),V=normalize(P); float high=1./length(uGround); vec3 q=P/high; float k=.03; vec2 lean=(vapour(vec3(q.x*.35,q.z*.9,.2)).rg-.5)*k+(vapour(vec3(q.x*.9,q.z*2.3,.6)).rg-.5)*k*.7; N=normalize(N+vec3(lean.x,0,lean.y));
   vec3 R=reflect(V,N); vec4 mirror=along(P,R,.02*P.z,60.,max(8,uSteps/2)); float back=1.-max(dot(-V,N),0.),F=mix(back*back*back*back*back,1.,.3)*sea;
   if(mirror.a<.99){ // what stands on the shore is in the way there as well
    vec3 M=vec3((uCloud[0].xy-.5)*one,1)/(uCloud[0].z+B); float far=length(M-P),free=1.; for(int k=1;k<=14;k++){ vec3 w=P+R*far*(float(k)-1.+turn)/14.; vec2 p=w.xy/w.z/one+.5; if(p.x<0.||p.y<0.||p.x>1.||p.y>1.||w.z<.5) break; float over=textureLod(uDepth,p,0.).r+B-1.03/w.z; free=min(free,1.-smoothstep(.01,.04,over)*(1.-smoothstep(.3,.5,over))); } F*=free;
    seen.rgb+=seen.a*mirror.rgb*F; seen.a*=1.-(1.-mirror.a)*F; } } }
 o=vec4(min(seen.rgb,12.),1.-seen.a); }`;
/** The clouds over the photo. */
export const OVERCAST = HEAD + `uniform sampler2D uImage,uDepth,uSky; void main(){ vec3 c=dec(texture(uImage,uv).rgb); float d=texture(uDepth,uv).r,n=0.; vec2 px=1./vec2(textureSize(uSky,0)); vec4 f=vec4(0);
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 p=uv+vec2(x,y)*px; float w=(x==-2||x==2?.5:1.)*(y==-2||y==2?.5:1.)*(exp(-abs(textureLod(uDepth,p,0.).r-d)*30.)+.004); f+=textureLod(uSky,p,0.)*w; n+=w; } f/=n;
 // Along hair and leaves the cloud comes a little way in, softly, as the outline in the depth map is never exact.
 vec4 g=vec4(0); float back=0.; vec2 r=vec2(float(textureSize(uImage,0).y)/float(textureSize(uImage,0).x),1)*.0048; for(int i=0;i<24;i++){ float a=float(i)*2.39996323; vec2 p=uv+vec2(cos(a),sin(a))*sqrt((float(i)+.5)/24.)*r; float w=smoothstep(.04,.08,d-textureLod(uDepth,p,0.).r); g+=textureLod(uSky,uv+(p-uv)*1.6,0.)*w; back+=w; }
 if(back>0.) f=mix(f,g/back,smoothstep(.08,.46,back/24.));
 vec3 l=f.rgb/max(f.a,1e-3); l=mix(l,.55+.43*(1.-exp((.55-l)/.43)),step(.55,l)); o=vec4(enc(mix(c,min(l,1.),min(f.a,1.))),1); }`;

/**
 * The slopes of things, and in blue how sure they are. Close to an outline the depth is a ramp between two things,
 * whose slope is nobody's: there the picture bends, seen from opposite sides.
 */
export const SLOPES = HEAD + `uniform sampler2D uDepth; uniform float uAspect; float near(vec2 p){ return textureLod(uDepth,p,0.).r+.04; }
/** The slope from the side that belongs to the same thing: across an outline the difference is large. */
float slope(float back,float here,float on,float s){ float f=on-here,b=here-back,e=s*s*.25,wf=1./(e+f*f),wb=1./(e+b*b); wf*=wf; wb*=wb; return (f*wf+b*wb)/(wf+wb)/s; }
void main(){ float D=near(uv),bend=0.; vec2 g=vec2(0),h=vec2(.0075/uAspect,0),v=vec2(0,.0075);
 for(int i=1;i<=3;i++){ float k=float(i),s=.0075*k; vec4 e=vec4(near(uv-h*k),near(uv+h*k),near(uv-v*k),near(uv+v*k)); // past the edge of the photo it goes on as it was
  if(uv.x<h.x*k) e.x=2.*D-e.y; if(uv.x>1.-h.x*k) e.y=2.*D-e.x; if(uv.y<v.y*k) e.z=2.*D-e.w; if(uv.y>1.-v.y*k) e.w=2.*D-e.z; g+=vec2(slope(e.x,D,e.y,s),slope(e.z,D,e.w,s))/3.; }
 for(int i=0;i<16;i++){ float a=float(i)*.3927; vec2 q=vec2(cos(a)/uAspect,sin(a))*(i%2==0?.018:.01); if(all(lessThan(abs(uv-.5)+abs(q),vec2(.5)))) bend=max(bend,abs(near(uv+q)+near(uv-q)-2.*D)); }
 o=vec4(g,1.-smoothstep(.015+.03*D,.03+.08*D,bend),1); }`;
/** Those slopes with the unsure ones taken from the same thing further in, and in blue how bright that thing is around here. */
export const SHAPE = HEAD + `uniform sampler2D uSlopes,uDepth,uMip; uniform float uAspect,uTall;
void main(){ vec3 own=texture(uSlopes,uv).rgb; float d=textureLod(uDepth,uv,0.).r,n=1e-4,m=1e-4,l=0.,lod=max(0.,log2(uTall*.004)),edge=0.,all=0.; vec2 g=vec2(0),out2=vec2(0);
 for(int i=0;i<56;i++){ float a=float(i)*2.39996323,k=sqrt((float(i)+.5)/56.); vec2 p=uv+vec2(cos(a)/uAspect,sin(a))*k*k*.06; float apart=abs(textureLod(uDepth,p,0.).r-d),same=exp(-apart*apart*900.); vec3 e=textureLod(uSlopes,p,0.).rgb;
  float w=same*e.b*exp(-k*k*3.); g+=e.rg*w; n+=w; w=same*(1.-smoothstep(.5,.75,k)); l+=dot(textureLod(uMip,p,lod).rgb,L)*w; m+=w;
  if(k<.62){ float behind=smoothstep(.06,.14,d-textureLod(uDepth,p,0.).r); edge+=behind; all+=1.; out2+=vec2(cos(a),sin(a))*behind; } }
 g=mix(g/n,own.rg,own.b*mix(.25,.7,smoothstep(.02,.15,l/m))); // in the dark the depth is a guess, and calmer is better; things are round: at their outline they turn away
 float one=smoothstep(.35,.6,length(out2)/max(edge,.01)); edge*=one/max(all,1.); if(edge>.02) g-=normalize(out2+1e-5)*(d+.04)*2.2*smoothstep(.02,.5,edge);
 o=vec4(g,l/m,d); }`;

/**
 * The world as the depth map tells it. For a plane, one over the distance is linear across the picture, so its slope
 * there is the plane itself. uGround is the plane the ground lies in, where there is one.
 */
const WORLD = `uniform sampler2D uImage,uMip,uDepth,uSurface,uShape; uniform float uAspect,uTall; uniform vec3 uGround; uniform bool uFlat;
const float B=.04; vec2 pic(vec2 p){ return (p-.5)*vec2(uAspect,1); } float near(vec2 p){ return textureLod(uDepth,p,0.).r+B; }
/** The nearest value that belongs to this side of an outline. */
vec3 around(vec2 p,float d){ vec2 at=p*vec2(textureSize(uShape,0))-.5; ivec2 i=ivec2(floor(at)),most=textureSize(uShape,0)-1; vec2 f=fract(at); vec3 s=vec3(0); float n=0.; for(int y=0;y<2;y++)for(int x=0;x<2;x++){ vec4 e=texelFetch(uShape,clamp(i+ivec2(x,y),ivec2(0),most),0); float w=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y)*exp(-abs(e.a-d)*60.)+1e-6; s+=e.rgb*w; n+=w; } return s/n; }
struct Point { vec3 P,N,own; vec2 how; float lies,around; };
/** The place of a point, the way it faces, and its own color without the light on it. */
Point point(vec2 p){ Point a; a.how=textureLod(uSurface,p,0.).rg; float D=near(p); vec2 X=pic(p); vec3 shape=around(p,D-B); vec2 g=shape.xy; a.around=shape.z;
 g*=min(1.,3./max(length(g),.001))*(1.-smoothstep(6.,14.,length(g)))*smoothstep(.07,.2,D); vec3 plane=vec3(g,D-dot(g,X)); // an outline has no slope, and far away the map is too coarse to tell
 float on=dot(uGround,vec3(X,1)); a.lies=uFlat?smoothstep(.3,.7,a.how.g)*(1.-smoothstep(.08,.16,abs(D-on))):0.; a.how.g=min(a.how.g,a.lies); // the floor of a boat is not the water
 if(a.lies>0.){ plane=mix(plane,uGround,a.lies); D=mix(D,max(on,B),a.lies); }
 a.P=vec3(X,1)/D; a.N=-normalize(plane); vec3 V=normalize(-a.P); if(dot(a.N,V)<.02) a.N=normalize(a.N+V*(.02-dot(a.N,V)));
 // What is black in the photo still catches some light.
 vec3 c=mix(dec(textureLod(uImage,p,0.).rgb),dec(textureLod(uMip,p,1.5).rgb),.4); vec3 mean=dec(textureLod(uMip,p,20.).rgb); float lit=mix(dec(vec3(a.around)).r,dot(mean,L)*1.3,.6); a.own=clamp((c+.004)/(lit+.05),0.,1.3); return a; }
float hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
/** The slope of a bumpy sheet. */
vec2 bumps(vec2 p){ vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),d=30.*f*f*(f*(f-2.)+1.); float a=hash2(i),b=hash2(i+vec2(1,0)),c=hash2(i+vec2(0,1)),e=hash2(i+1.); return d*vec2(mix(b-a,e-c,u.y),mix(c-a,e-b,u.x)); }
float water(Point a){ return smoothstep(.8,.92,a.how.r)*a.lies; }
/** How the ripples lean at a place, and how much they lean in all directions within what one point of the photo shows. */
vec3 ripples(Point a){ float high=1./length(uGround),z=a.P.z,foot=z*z/(uTall*2.*high)*1.3; vec2 q=a.P.xz/high,s=vec2(0); float lost=.0004,size=.9,lean=.034; mat2 turn=mat2(.86,.5,-.5,.86);
 for(int i=0;i<5;i++){ float sharp=smoothstep(1.,4.,size/(foot/high+1e-5)); s+=bumps(q*vec2(.38,1)/size+float(i)*17.3)*lean*sharp; lost+=lean*lean*(1.-sharp*sharp)*1.3; q=turn*q; size*=.47; lean*=.86; } return vec3(s*vec2(.55,1),lost); }
/** A lamp in rippled water: a streak of glints towards the eye, long because the water is seen from the side. */
float glitter(Point a,vec3 V,vec3 S,float wide,vec3 wave){ vec3 H=normalize(normalize(S-a.P)+V),X=normalize(cross(a.N,vec3(0,0,1))),Z=cross(X,a.N); float up=max(dot(H,a.N),.05); vec2 lean=vec2(dot(H,X),dot(H,Z))/up-wave.xy; float own=wide*wide*.06,s=wave.z+own; return exp(-dot(lean,lean)/(2.*s))*mix(1.,own/s,.55)*mix(.02+.98*pow(1.-max(dot(H,V),0.),5.),1.,.4); }

`;
/**
 * The light of the lamps where it lands. From each point a ray goes to the lamp through the depth map, and what stands
 * in between casts a shadow, softer the larger the lamp and the further away the thing that casts it.
 */
export const REFLECT = HEAD + WORLD + AIMED(6) + `uniform vec4 uLamp[6]; uniform vec3 uTone[6]; /** Reflections, how wet, light on things. */ uniform vec3 uHow[6]; uniform int uLamps;
void main(){ vec3 add=vec3(0); float shown=0.,whole=0.; ivec2 cell=ivec2(gl_FragCoord.xy)&3; float turn=(float((cell.x*5+cell.y*7+cell.x*cell.y*3)&15)+.5)/16.; Point a=point(uv); if(a.how.r+a.how.g>.01||near(uv)>B+.02){ vec3 V=normalize(-a.P);
  float l=dot(mix(texture(uImage,uv).rgb,textureLod(uMip,uv,1.5).rgb,.4),L),grain=clamp((l+.06)/(a.around+.06),.78,2.6),sea=water(a); vec3 wave=sea>0.?ripples(a):vec3(0);
  for(int i=0;i<uLamps;i++){ vec4 lamp=uLamp[i]; float at=lamp.z+B,wet=uHow[i].y,shine=wet<.5?a.how.r*mix(1.,wet*2.,a.how.g):mix(a.how.r,min(.98,a.how.r*2.4+.08),(wet-.5)*2.*a.how.g);
   vec3 S=vec3(pic(lamp.xy),1)/at; float high=dot(a.N,S-a.P)*at; if(a.lies>.5&&high<.07) S+=a.N*(.07-high)/at; // it never lies in the ground
   vec3 to=S-a.P; float far=length(to); to/=far; float nl=dot(a.N,to),on=beam(uAim[i],-to); if(nl<=0.||on<.002) continue;
   // Eight rays to different parts of the lamp. Neighbours take different ones, and BOUNCE puts them together.
   vec3 side=normalize(abs(to.y)<.9?cross(to,vec3(0,1,0)):cross(to,vec3(1,0,0))),up=cross(side,to),from=a.P+a.N*.05/(1./a.P.z); float seen=0.,wide=lamp.w*.9/at;
   for(int n=0;n<8;n++){ float w=(float(n)+turn)*2.39996+turn*6.2832; vec3 T=S+(side*cos(w)+up*sin(w))*sqrt((float(n)+turn)/8.)*wide; float free=1.;
    for(int k=0;k<14;k++){ float t=(float(k)+fract(turn+float(n)*.618))/14.; t=.02+.95*t*t*(1.6-.6*t); vec3 q=mix(from,T,t); vec2 p=q.xy/q.z/vec2(uAspect,1)+.5; if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) break; float over=near(p)-1.02/q.z; free=min(free,1.-smoothstep(.02,.05,over)*(1.-smoothstep(.35,.55,over))); }
    seen+=free/8.; }
   vec3 H=normalize(to+V); float nh=max(dot(a.N,H),0.),nv=max(dot(a.N,V),.04),r=mix(.6,.13,shine)+lamp.w*.12,r2=r*r*r*r,q=nh*nh*(r2-1.)+1.;
   float spec=r2/(3.1416*q*q)*(.04+.96*pow(1.-max(dot(H,V),0.),5.))*nl/(4.*max(nl*nv,.03)); spec=min(spec,3.)*shine*shine*pow(grain,1.+shine)*mix(.5,1.,a.how.g); if(sea>0.) spec=mix(spec,glitter(a,V,S,lamp.w,wave)*.55*pow(grain,.7),sea);
   float x=far*at,fall=1./(1.+.7*x+.12*x*x); vec3 more=uTone[i]*on*(uHow[i].x*(spec*mix(9./(1.+x*.8),5.,sea)+a.own*nl*fall*.22*(1.-.6*shine)*(1.-.85*sea))+uHow[i].z*(1.-.8*sea)*a.own*nl/(.16+4.*x*x)*.34); float much=dot(more,L); add+=more; shown+=much*seen; whole+=much; } }
 // The light without its shadow, and beside it how much of it gets here.
 o=vec4(min(add,24.),whole>0.?shown/whole:1.); }`;
/**
 * The same light, traced: every drawing adds one more path for each point, and the mean of them gets ever closer to
 * how light goes. A path starts at a point, looks at a random part of each lamp, and goes on from what it hits, twice.
 */
export const PATHS = HEAD + WORLD + AIMED(6) + `uniform sampler2D uPast; uniform vec4 uLamp[6]; uniform vec3 uTone[6],uHow[6]; uniform int uLamps,uTurn; uint seed;
float rnd(){ seed=seed*747796405u+2891336453u; uint w=((seed>>((seed>>28u)+4u))^seed)*277803737u; return float((w>>22u)^w)/4294967296.; }
vec2 at(vec3 q){ return q.xy/q.z/vec2(uAspect,1)+.5; }
bool inside(vec2 p){ return p.x>=0.&&p.y>=0.&&p.x<=1.&&p.y<=1.; }
/** Whether something stands between two places. */
float clearway(vec3 from,vec3 to){ float free=1.,j=rnd(); for(int k=0;k<36;k++){ float t=(float(k)+j)/36.; t=.01+.97*t*t*(1.6-.6*t); vec3 q=mix(from,to,t); if(q.z<.5) break; vec2 p=at(q); if(!inside(p)) break; float over=near(p)-1.02/q.z; free=min(free,1.-smoothstep(.02,.045,over)*(1.-smoothstep(.35,.55,over))); if(free<.01) break; } return free; }
/** What the lamps give a point, seen from V. */
vec3 lampsAt(Point a,vec3 V,float grain,bool shiny){ vec3 sum=vec3(0); float sea=water(a); vec3 wave=shiny&&sea>0.?ripples(a):vec3(0);
 for(int i=0;i<uLamps;i++){ vec4 lamp=uLamp[i]; float d=lamp.z+B,wet=uHow[i].y,shine=wet<.5?a.how.r*mix(1.,wet*2.,a.how.g):mix(a.how.r,min(.98,a.how.r*2.4+.08),(wet-.5)*2.*a.how.g); vec3 S=vec3(pic(lamp.xy),1)/d; float high=dot(a.N,S-a.P)*d; if(a.lies>.5&&high<.07) S+=a.N*(.07-high)/d;
  float z=1.-2.*rnd(),w=6.2832*rnd(); vec3 T=S+vec3(sqrt(1.-z*z)*vec2(cos(w),sin(w)),z)*lamp.w*.8/d; if(T.z<.5) T=S; vec3 mid=normalize(S-a.P),to=normalize(T-a.P); float far=length(S-a.P),nl=dot(a.N,to),on=beam(uAim[i],-mid); if(nl<=0.||on<.002) continue;
  float x=far*d,fall=1./(1.+.7*x+.12*x*x),spec=0.; if(shiny&&shine>0.){ vec3 H=normalize(to+V); float nh=max(dot(a.N,H),0.),nv=max(dot(a.N,V),.04),r=mix(.6,.1,shine),r2=r*r*r*r,q=nh*nh*(r2-1.)+1.; spec=min(r2/(3.1416*q*q)*(.04+.96*pow(1.-max(dot(H,V),0.),5.))/(4.*max(nv,.03)),6.)*shine*shine*pow(grain,1.+shine)*mix(.5,1.,a.how.g); if(sea>0.) spec=mix(spec,glitter(a,V,T,lamp.w,wave)*.55*pow(grain,.7),sea); }
  vec3 more=uTone[i]*on*(uHow[i].x*(spec*mix(9./(1.+x*.8),5.,sea)+a.own*nl*fall*.22*(1.-.6*shine)*(1.-.85*sea))+uHow[i].z*(1.-.8*sea)*a.own*nl/(.16+4.*x*x)*.34); if(dot(more,L)>.0004) sum+=more*clearway(a.P+a.N*.05*a.P.z,T); }
 return sum; }
/** Where a way leads in the depth map. */
bool strike(vec3 from,vec3 way,out vec2 p){ float far=from.z*1.6,was=0.,j=rnd(); for(int k=0;k<40;k++){ float t=(float(k)+j)/40.; t=t*t*far+.004*from.z; vec3 q=from+way*t; if(q.z<.6) return false; p=at(q); if(!inside(p)) return false; float over=near(p)-1.01/q.z; if(over>0.&&over<.12){ float a=was,b=t; for(int n=0;n<5;n++){ float m=(a+b)*.5; vec3 e=from+way*m; if(near(at(e))>1.01/e.z) b=m; else a=m; } p=at(from+way*b); return true; } was=t; } return false; }
void main(){ vec4 past=texelFetch(uPast,ivec2(gl_FragCoord.xy),0); if(uTurn==0) past=vec4(0); seed=uint(gl_FragCoord.x)*1973u+uint(gl_FragCoord.y)*9277u+uint(uTurn)*26699u+1u; rnd(); rnd();
 Point a=point(uv); vec3 sum=vec3(0); if(a.how.r+a.how.g>.01||near(uv)>B+.02){ vec3 V=normalize(-a.P); float l=dot(mix(texture(uImage,uv).rgb,textureLod(uMip,uv,1.5).rgb,.4),L),grain=clamp((l+.06)/(a.around+.06),.78,2.6);
  sum=lampsAt(a,V,grain,true); vec3 left=vec3(1);
  for(int n=0;n<2;n++){ float mirror=a.how.r*a.how.r*mix(.35,1.,a.how.g),chance=clamp(mirror,.1,.7); vec3 way; float z=1.-2.*rnd(),w=6.2832*rnd(); vec3 ball=vec3(sqrt(1.-z*z)*vec2(cos(w),sin(w)),z);
   if(rnd()<chance&&mirror>.02){ way=normalize(reflect(-V,a.N)+ball*mix(.45,.04,a.how.r)); left*=mirror*(.25+.75*pow(1.-max(dot(a.N,V),0.),3.))/chance*pow(grain,.6); } else { way=normalize(a.N+ball*.999); left*=a.own*.85/(mirror>.02?1.-chance:1.); }
   if(dot(way,a.N)<=.01) break; vec2 p; if(!strike(a.P+a.N*.02*a.P.z,way,p)) break; Point b=point(p); if(dot(b.N,-way)<=.02) break; V=-way; a=b; sum+=min(left*lampsAt(a,V,1.,false),6.); if(max(left.r,max(left.g,left.b))<.03) break; } }
 o=past+vec4(min(sum,24.),1); }`;
/** The mean of those paths on the photo. While they are few, neighbours on the same thing help out. */
export const GATHER = HEAD + `uniform sampler2D uImage,uDepth,uSum; void main(){ vec3 c=dec(texture(uImage,uv).rgb); vec4 own=texture(uSum,uv); float n=max(own.a,1.),d=texture(uDepth,uv).r,reach=n<24.?2.:1.,part=clamp(24./n,.06,1.); vec2 px=1./vec2(textureSize(uSum,0)); vec3 near=vec3(0); float all=0.;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 p=uv+vec2(x,y)*px*reach; float w=exp(-float(x*x+y*y)*.22)*exp(-abs(textureLod(uDepth,p,0.).r-d)*70.)+1e-5; vec4 e=textureLod(uSum,p,0.); vec3 v=e.rgb/max(e.a,1.); near+=v/(1.+dot(v,vec3(.33)))*w; all+=w; }
 near/=all; near/=max(1.-dot(near,vec3(.33)),.05); vec3 add=mix(own.rgb/n,near,part); c=1.-(1.-min(c,1.))*exp(-add); o=vec4(enc(c),1); }`;
export const SPREAD = HEAD + `uniform sampler2D uImage; void main(){ vec4 c=textureLod(uImage,uv,0.); o=vec4(c.rgb*c.a,1); }`;
/** That light once more, thrown on by what it landed on: a lit wall gives some of its color to what stands beside it. */
export const BOUNCE = HEAD + WORLD + `uniform sampler2D uLight,uSpread;
void main(){ vec3 c=dec(texture(uImage,uv).rgb),add=vec3(0); Point a=point(uv);
 vec2 px=1./vec2(textureSize(uLight,0)); float seen=0.,sum0=0.,d=near(uv); for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 p=uv+vec2(x,y)*px; float w=(x==-2||x==2?.5:1.)*(y==-2||y==2?.5:1.)*(1.-smoothstep(.01,.04,abs(near(p)-d))); seen+=textureLod(uLight,p,0.).a*w; sum0+=w; }
 add=texture(uLight,uv).rgb*seen/max(sum0,.001);
 if(a.how.r+a.how.g>.01||d>B+.02){ vec3 sum=vec3(0); for(int i=0;i<20;i++){ float t=(float(i)+.5)/20.,w=float(i)*2.39996; vec2 p=uv+vec2(cos(w)/uAspect,sin(w))*(.02+.3*t); if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) continue;
   vec3 lit=textureLod(uSpread,p,log2(uTall*.03)).rgb; if(dot(lit,L)<.002) continue; Point b=point(p); vec3 to=b.P-a.P; float far=length(to); to/=max(far,1e-4); float s=far/length(a.P);
   sum+=min(lit,3.)*max(dot(a.N,to),0.)*max(dot(b.N,-to),0.)*t/(.06+s*s*3.); }
  add+=sum/20.*a.own*.5; }
 // Light joins like on film: it never clips, and lifts the dark parts most.
 c=1.-(1.-min(c,1.))*exp(-add); o=vec4(enc(c),1); }`;

/** Only what shines, and in alpha how open the sky is there, for light rays. */
export const BRIGHT = HEAD + `uniform sampler2D uImage,uDepth; uniform float uFrom; uniform bool uDeep;
void main(){ vec3 c=textureLod(uImage,uv,0.).rgb; float l=max(dot(c,L),max(c.r,max(c.g,c.b))*.85); float open=smoothstep(.35,.85,dot(c,L)); if(uDeep) open=max(open*.6,1.-smoothstep(.06,.3,texture(uDepth,uv).r)); o=vec4(dec(c)*smoothstep(uFrom,min(uFrom+.3,1.),l),open); }`;

export const GLOW = HEAD + DISK + `uniform sampler2D uImage,uMip,uBright,uDepth; uniform vec3 uBloom; uniform vec2 uDream; uniform float uHalo; uniform vec4 uStars; uniform vec4 uLamp[6]; uniform vec3 uTone[6]; uniform vec2 uRays[6]; uniform int uLamps; uniform float uAspect,uTall; uniform bool uDeep; uniform sampler2D uAir;
float lod(float r,float n){ return max(0.,log2(r*uTall/sqrt(n)*1.3)); }
void main(){ vec3 e=texture(uImage,uv).rgb,add=vec3(0); vec2 one=vec2(1./uAspect,1);
 if(uDream.x>0.){ float r=mix(.006,.05,uDream.y); vec3 s=disk(uMip,uv,one*r,24.,lod(r,24.)); vec3 g=(1.-(1.-e)*(1.-e))*(1.-(1.-s)*(1.-s)); e=mix(e,g,uDream.x*.75); }
 vec3 c=dec(e);
 if(uBloom.x>0.){ float r=mix(.006,.05,uBloom.y); vec3 b=vec3(0); for(int i=0;i<4;i++){ b+=disk(uBright,uv,one*r,20.,lod(r,20.))*pow(.62,float(i))*1.25; r*=2.3; } add+=b*uBloom.x*.8*warmth(uBloom.z); }
 if(uHalo>0.){ float r=.011; vec3 h=disk(uBright,uv,one*r,24.,lod(r,24.))+.6*disk(uBright,uv,one*r*2.6,24.,lod(r*2.6,24.)); float l=max(0.,dot(h,L)-.5*dot(textureLod(uBright,uv,0.).rgb,L)); add+=l*uHalo*vec3(1.25,.27,.06); }
 if(uStars.x>0.){ int n=int(uStars.z); float reach=mix(.05,.45,uStars.y); for(int k=0;k<n;k++){ float a=uStars.w+3.14159265*float(k)/float(n); vec2 dir=vec2(cos(a)/uAspect,sin(a))*reach; vec3 s=vec3(0); float m=0.;
   for(int i=-24;i<=24;i++){ float t=float(i)/24.,w=exp(-abs(t)*4.2); vec3 b=textureLod(uBright,uv+dir*t,max(0.,log2(reach*uTall/24.)-1.)).rgb; s+=b*b*w; m+=w; } add+=s/m*uStars.x*5.*mix(vec3(1),vec3(.75,.9,1.25),n==1?1.:.25); } }
 if(uDeep){ vec2 px=1./vec2(textureSize(uAir,0)); vec3 a=vec3(0); float n=0.,d=texture(uDepth,uv).r; // the same depth only, so that outlines stay clean
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 p=uv+vec2(x,y)*px; float w=(x==-2||x==2?.5:1.)*(y==-2||y==2?.5:1.)*(exp(-abs(textureLod(uDepth,p,0.).r-d)*45.)+.002); a+=textureLod(uAir,p,0.).rgb*w; n+=w; } add+=a/n; }
 else for(int k=0;k<uLamps;k++){ vec4 sun=uLamp[k]; float far=length((uv-sun.xy)*vec2(uAspect,1)),size=sun.w; vec3 tone=uTone[k];
  if(sun.z>0.) add+=(exp(-far*far/(size*size*.35))*1.5+.55*exp(-far/(size*1.6))+.12*exp(-far/(size*5.)))*sun.z*mix(vec3(1),tone,.85);
  if(uRays[k].x>0.){ int N=uLamps>2?32:56; float reach=mix(.35,1.,uRays[k].y),s=0.,m=0.,j=hash(gl_FragCoord.xy)*.6; for(int i=0;i<N;i++){ float t=(float(i)+j)/float(N)*reach; vec2 p=mix(uv,sun.xy,t); float w=1.-.5*t/reach; s+=textureLod(uBright,p,1.5).a*exp(-length((p-sun.xy)*vec2(uAspect,1))*3.2)*w; m+=w; }
   s/=m; add+=pow(s,1.4)*uRays[k].x*2.2*exp(-far*mix(2.2,.7,uRays[k].y))*tone; } }
 // Light joins like on film: it never clips, and lifts the dark parts most.
 c=1.-(1.-min(c,1.))*exp(-add); o=vec4(enc(c),1); }`;

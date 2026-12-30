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
export const DEPTH = HEAD + DISK + `uniform sampler2D uImage,uMip,uDepth; uniform vec3 uBlur; uniform vec3 uLamp[6]; uniform vec3 uTone[6]; uniform int uLamps; uniform float uAspect,uTall;
uniform float uAt[6]; float depth(vec2 p){ return texture(uDepth,p).r; }
float coc(float d){ return clamp((abs(d-uBlur.y)-uBlur.z*.5)/.45,0.,1.)*uBlur.x; }
void main(){ vec3 c=dec(texture(uImage,uv).rgb); float d=depth(uv);
 if(uBlur.x>0.){ float own=coc(d),wide=own; for(int i=0;i<8;i++){ float a=float(i)*.785; vec2 q=uv+vec2(cos(a)/uAspect,sin(a))*.012; float e=depth(q); if(e>d+.04) wide=max(wide,coc(e)*.7); }
  if(wide>.004){ float r=wide*.035,lod=max(0.,log2(r*uTall/5.)); vec3 s=vec3(0); float n=0.;
   for(float i=0.;i<72.;i++){ float a=i*GOLD,k=sqrt((i+.5)/72.); vec2 q=uv+vec2(cos(a)/uAspect,sin(a))*k*r; float e=depth(q),there=coc(e); vec3 t=dec(textureLod(uMip,q,lod).rgb);
    // Something sharp behind or beside never smears into what is blurred.
    float w=clamp((there-k*wide)/max(wide,.001)*3.+1.,e>d+.03?0.:.02,1.); w*=1.+6.*pow(clamp(dot(t,L),0.,1.),4.); s+=t*w; n+=w; }
   c=mix(c,s/n,smoothstep(.004,.09,wide)); } }
 if(uLamps>0){ // the shape of the scene, read from its depth, lit from the light's place
  vec2 h=vec2(.006/uAspect,.006); vec2 g=vec2(0); for(int i=1;i<=3;i++){ float k=float(i); g+=vec2(depth(uv+vec2(h.x*k,0))-depth(uv-vec2(h.x*k,0)),depth(uv+vec2(0,h.y*k))-depth(uv-vec2(0,h.y*k)))/k; }
  g*=1.-smoothstep(.06,.2,length(g)); // a jump in depth is an outline, not a surface
  vec3 N=normalize(vec3(-g*2.2,.16)),sum=vec3(0); float dim=0.,near=9.; // what no light reaches gets darker, once
  for(int i=0;i<uLamps;i++){ vec3 to=vec3((uLamp[i].xy-uv)*vec2(uAspect,1),uAt[i]<0.?.35:(uAt[i]-d)*1.3+.03); // from behind, it only reaches what is further away
   float far=length(to.xy); sum+=uLamp[i].z*max(dot(N,normalize(to)),0.)/(1.+far*far*1.6)*2.4*uTone[i]; dim=max(dim,uLamp[i].z); near=min(near,far); }
  c*=1.+sum-dim*.45*smoothstep(.1,1.1,near); }
 o=vec4(enc(c),1); }`;

/** How much mist there is on the way to a depth, before it drifts. uMist: how much, where it begins, how warm. */
const THICK = `uniform vec3 uMist; float thick(float d){ return pow(max(0.,(1.-d-uMist.y)/max(1.-uMist.y,.05)),1.3)*uMist.x*3.; }
`;
/**
 * Mist as a volume. Along the way to each point it is as thick as it drifts there, and at every step the lights look
 * in through the depth map: what stands between throws its shadow through the mist. Gives the light in the mist, and
 * in alpha how thick it is compared to THICK. Neighbours take their steps in different places, and HAZE joins them.
 * uLamp: place, depth, size. uHow: how strong, whether it is the sky, whether its color is the photo's own.
 */
export const FOG = HEAD + THICK + `uniform sampler2D uMip,uDepth; uniform vec4 uLamp[10]; uniform vec3 uTone[10]; uniform vec3 uHow[10]; uniform int uLamps,uSteps,uShadow; uniform float uAspect,uTall;
const float B=.04; float hash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 e=vec2(0,1);
 return mix(mix(mix(hash(i),hash(i+e.yxx),f.x),mix(hash(i+e.xyx),hash(i+e.yyx),f.x),f.y),mix(mix(hash(i+e.xxy),hash(i+e.yxy),f.x),mix(hash(i+e.xyy),hash(i+1.),f.x),f.y),f.z); }
/** Banks and wisps, thicker along the ground. One on the whole. */
float drift(vec2 X,float d){ float z=-log(d+B); vec3 q=vec3(X*vec2(2.2,5.5)*(1.+.3*z),z*2.6)+7.; q.x+=noise(q*.7+20.)*1.4; float n=noise(q)*.55+noise(q*2.3+5.)*.3+noise(q*5.1+9.)*.15; return max(.12,1.+(n-.5)*2.1)*mix(.8,1.25,smoothstep(-.35,.45,X.y)); }
void main(){ float d=texture(uDepth,uv).r,most=1.-uMist.y; vec2 one=vec2(uAspect,1),X=(uv-.5)*one; ivec2 cell=ivec2(gl_FragCoord.xy)&3; float turn=(float((cell.x*5+cell.y*7+cell.x*cell.y*3)&15)+.5)/16.;
 if(d>=most){ o=vec4(0,0,0,1); return; }
 vec3 own[10]; for(int i=0;i<uLamps;i++) { own[i]=uTone[i]; if(uHow[i].z>.5){ // a lamp is burnt out to white in most photos, and shows its color around it
  float l=log2(max(1.,uLamp[i].w*uTall*.5)); vec3 c=dec(min(textureLod(uMip,uLamp[i].xy,l).rgb,1.)),about=dec(min(textureLod(uMip,uLamp[i].xy,l+2.).rgb,1.))+.004; if(uHow[i].y<.5) c=mix(c,about/max(about.r,max(about.g,about.b))*max(c.r,max(c.g,c.b)),.65); own[i]=c+.02; } }
 float all=thick(d),was=0.,gone=0.,through=1.; vec3 sum=vec3(0);
 for(int s=0;s<uSteps;s++){ float t=(float(s)+1.)/float(uSteps),mid=(float(s)+turn)/float(uSteps),here=mix(most,d,mid),to=thick(mix(most,d,t)),part=(to-was)*drift(X,here); was=to; gone+=part;
  float left=through*exp(-part),w=through-left; through=left; if(w<.0015) continue; vec3 lit=vec3(0);
  for(int i=0;i<uLamps;i++){ vec4 lamp=uLamp[i]; float sky=uHow[i].y,at=lamp.z+B; vec2 gap=(lamp.xy-uv)*one; float across=length(gap),fall;
   if(sky>.5) fall=.75*exp(-across*3.4)+.3*exp(-across*1.1);
   else { vec3 way=vec3((lamp.xy-.5)*one,1)/at-vec3(X,1)/(here+B); float x=max(0.,length(way)*at-lamp.w*.5); fall=exp(-x*uMist.x*1.2)*(1.1/(1.+150.*x*x)+.11/(1.+10.*x*x)); }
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
 * The slopes of things, and in blue how sure they are. Close to an outline the depth is a ramp between two things,
 * whose slope is nobody's: there the picture bends, seen from opposite sides.
 */
export const SLOPES = HEAD + `uniform sampler2D uDepth; uniform float uAspect; float near(vec2 p){ return textureLod(uDepth,p,0.).r+.04; }
/** The slope from the side that belongs to the same thing: across an outline the difference is large. */
float slope(float back,float here,float on,float s){ float f=on-here,b=here-back,e=s*s*.25,wf=1./(e+f*f),wb=1./(e+b*b); wf*=wf; wb*=wb; return (f*wf+b*wb)/(wf+wb)/s; }
void main(){ float D=near(uv),bend=0.; vec2 g=vec2(0),h=vec2(.0075/uAspect,0),v=vec2(0,.0075);
 for(int i=1;i<=3;i++){ float k=float(i),s=.0075*k; g+=vec2(slope(near(uv-h*k),D,near(uv+h*k),s),slope(near(uv-v*k),D,near(uv+v*k),s))/3.; }
 for(int i=0;i<16;i++){ float a=float(i)*.3927; vec2 q=vec2(cos(a)/uAspect,sin(a))*(i%2==0?.018:.01); bend=max(bend,abs(near(uv+q)+near(uv-q)-2.*D)); }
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
 vec3 c=mix(dec(textureLod(uImage,p,0.).rgb),dec(textureLod(uMip,p,1.5).rgb),.4); a.own=clamp((c+.012)/(dec(vec3(a.around))+.06)+.05,0.,1.6); return a; }
`;
/**
 * The light of the lamps where it lands. From each point a ray goes to the lamp through the depth map, and what stands
 * in between casts a shadow, softer the larger the lamp and the further away the thing that casts it.
 */
export const REFLECT = HEAD + WORLD + `uniform vec4 uLamp[6]; uniform vec3 uTone[6]; uniform vec2 uHow[6]; uniform int uLamps;
void main(){ vec3 add=vec3(0); float shown=0.,whole=0.; ivec2 cell=ivec2(gl_FragCoord.xy)&3; float turn=(float((cell.x*5+cell.y*7+cell.x*cell.y*3)&15)+.5)/16.; Point a=point(uv); if(a.how.r+a.how.g>.01){ vec3 V=normalize(-a.P);
  float l=dot(mix(texture(uImage,uv).rgb,textureLod(uMip,uv,1.5).rgb,.4),L),grain=clamp((l+.06)/(a.around+.06),.78,2.6);
  for(int i=0;i<uLamps;i++){ vec4 lamp=uLamp[i]; float at=lamp.z+B,wet=uHow[i].y,shine=wet<.5?a.how.r*mix(1.,wet*2.,a.how.g):mix(a.how.r,min(.98,a.how.r*2.4+.08),(wet-.5)*2.*a.how.g);
   vec3 S=vec3(pic(lamp.xy),1)/at; float high=dot(a.N,S-a.P)*at; if(a.lies>.5&&high<.07) S+=a.N*(.07-high)/at; // it never lies in the ground
   vec3 to=S-a.P; float far=length(to); to/=far; float nl=dot(a.N,to); if(nl<=0.) continue;
   // Eight rays to different parts of the lamp. Neighbours take different ones, and BOUNCE puts them together.
   vec3 side=normalize(abs(to.y)<.9?cross(to,vec3(0,1,0)):cross(to,vec3(1,0,0))),up=cross(side,to),from=a.P+a.N*.05/(1./a.P.z); float seen=0.,wide=lamp.w*.9/at;
   for(int n=0;n<8;n++){ float w=(float(n)+turn)*2.39996+turn*6.2832; vec3 T=S+(side*cos(w)+up*sin(w))*sqrt((float(n)+turn)/8.)*wide; float free=1.;
    for(int k=0;k<14;k++){ float t=(float(k)+fract(turn+float(n)*.618))/14.; t=.02+.95*t*t*(1.6-.6*t); vec3 q=mix(from,T,t); vec2 p=q.xy/q.z/vec2(uAspect,1)+.5; if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) break; float over=near(p)-1.02/q.z; free=min(free,1.-smoothstep(.02,.05,over)*(1.-smoothstep(.35,.55,over))); }
    seen+=free/8.; }
   vec3 H=normalize(to+V); float nh=max(dot(a.N,H),0.),nv=max(dot(a.N,V),.04),r=mix(.6,.13,shine)+lamp.w*.12,r2=r*r*r*r,q=nh*nh*(r2-1.)+1.;
   float spec=r2/(3.1416*q*q)*(.04+.96*pow(1.-max(dot(H,V),0.),5.))*nl/(4.*max(nl*nv,.03)); spec=min(spec,3.)*shine*shine*pow(grain,1.+shine)*mix(.5,1.,a.how.g);
   float x=far*at,fall=1./(1.+.7*x+.12*x*x); vec3 more=uTone[i]*uHow[i].x*(spec*9./(1.+x*.8)+a.own*nl*fall*.5*(1.-.6*shine)); float much=dot(more,L); add+=more; shown+=much*seen; whole+=much; } }
 // The light without its shadow, and beside it how much of it gets here.
 o=vec4(min(add,24.),whole>0.?shown/whole:1.); }`;
export const SPREAD = HEAD + `uniform sampler2D uImage; void main(){ vec4 c=textureLod(uImage,uv,0.); o=vec4(c.rgb*c.a,1); }`;
/** That light once more, thrown on by what it landed on: a lit wall gives some of its color to what stands beside it. */
export const BOUNCE = HEAD + WORLD + `uniform sampler2D uLight,uSpread;
void main(){ vec3 c=dec(texture(uImage,uv).rgb),add=vec3(0); Point a=point(uv);
 vec2 px=1./vec2(textureSize(uLight,0)); float seen=0.,sum0=0.,d=near(uv); for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 p=uv+vec2(x,y)*px; float w=(x==-2||x==2?.5:1.)*(y==-2||y==2?.5:1.)*(1.-smoothstep(.01,.04,abs(near(p)-d))); seen+=textureLod(uLight,p,0.).a*w; sum0+=w; }
 add=texture(uLight,uv).rgb*seen/max(sum0,.001);
 if(a.how.r+a.how.g>.01){ vec3 sum=vec3(0); for(int i=0;i<20;i++){ float t=(float(i)+.5)/20.,w=float(i)*2.39996; vec2 p=uv+vec2(cos(w)/uAspect,sin(w))*(.02+.3*t); if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) continue;
   vec3 lit=textureLod(uSpread,p,log2(uTall*.03)).rgb; if(dot(lit,L)<.002) continue; Point b=point(p); vec3 to=b.P-a.P; float far=length(to); to/=max(far,1e-4); float s=far/length(a.P);
   sum+=min(lit,3.)*max(dot(a.N,to),0.)*max(dot(b.N,-to),0.)*t/(.06+s*s*3.); }
  add+=sum/20.*a.own*.5; }
 // Light joins like on film: it never clips, and lifts the dark parts most.
 c=1.-(1.-min(c,1.))*exp(-add); o=vec4(enc(c),1); }`;

/** Only what shines, and in alpha how open the sky is there, for light rays. */
export const BRIGHT = HEAD + `uniform sampler2D uImage,uDepth; uniform float uFrom; uniform bool uDeep;
void main(){ vec3 c=textureLod(uImage,uv,0.).rgb; float l=max(dot(c,L),max(c.r,max(c.g,c.b))*.85); float open=smoothstep(.35,.85,dot(c,L)); if(uDeep) open=max(open*.6,1.-smoothstep(.06,.3,texture(uDepth,uv).r)); o=vec4(dec(c)*smoothstep(uFrom,min(uFrom+.3,1.),l),open); }`;

export const GLOW = HEAD + DISK + `uniform sampler2D uImage,uMip,uBright,uDepth; uniform vec3 uBloom; uniform vec2 uDream; uniform float uHalo; uniform vec4 uStars; uniform vec4 uLamp[6]; uniform vec3 uTone[6]; uniform vec2 uRays[6]; uniform int uLamps; uniform float uAspect,uTall; uniform bool uDeep; uniform float uAt[6];
// How freely a light at this depth is seen here: what is closer covers it.
float open(vec2 p,float at){ return at<0.?1.:1.-smoothstep(at-.025,at+.025,textureLod(uDepth,p,0.).r); }
float lod(float r,float n){ return max(0.,log2(r*uTall/sqrt(n)*1.3)); }
void main(){ vec3 e=texture(uImage,uv).rgb,add=vec3(0); vec2 one=vec2(1./uAspect,1);
 if(uDream.x>0.){ float r=mix(.006,.05,uDream.y); vec3 s=disk(uMip,uv,one*r,24.,lod(r,24.)); vec3 g=(1.-(1.-e)*(1.-e))*(1.-(1.-s)*(1.-s)); e=mix(e,g,uDream.x*.75); }
 vec3 c=dec(e);
 if(uBloom.x>0.){ float r=mix(.006,.05,uBloom.y); vec3 b=vec3(0); for(int i=0;i<4;i++){ b+=disk(uBright,uv,one*r,20.,lod(r,20.))*pow(.62,float(i))*1.25; r*=2.3; } add+=b*uBloom.x*.8*warmth(uBloom.z); }
 if(uHalo>0.){ float r=.011; vec3 h=disk(uBright,uv,one*r,24.,lod(r,24.))+.6*disk(uBright,uv,one*r*2.6,24.,lod(r*2.6,24.)); float l=max(0.,dot(h,L)-.5*dot(textureLod(uBright,uv,0.).rgb,L)); add+=l*uHalo*vec3(1.25,.27,.06); }
 if(uStars.x>0.){ int n=int(uStars.z); float reach=mix(.05,.45,uStars.y); for(int k=0;k<n;k++){ float a=uStars.w+3.14159265*float(k)/float(n); vec2 dir=vec2(cos(a)/uAspect,sin(a))*reach; vec3 s=vec3(0); float m=0.;
   for(int i=-24;i<=24;i++){ float t=float(i)/24.,w=exp(-abs(t)*4.2); vec3 b=textureLod(uBright,uv+dir*t,max(0.,log2(reach*uTall/24.)-1.)).rgb; s+=b*b*w; m+=w; } add+=s/m*uStars.x*5.*mix(vec3(1),vec3(.75,.9,1.25),n==1?1.:.25); } }
 for(int k=0;k<uLamps;k++){ vec4 sun=uLamp[k]; vec2 to=(uv-sun.xy)*vec2(uAspect,1); float far=length(to),size=sun.w; vec3 tone=uTone[k];
  float clear=uDeep?1.-smoothstep(.12,.45,texture(uDepth,uv).r)*.8:1.;
  float at=uAt[k],seen=open(uv,at),wrap=1.;
  if(at>=0.){ clear=seen; if(seen<1.){ // light creeps around the outline, and catches the edge that faces it
    vec2 dir=(sun.xy-uv)/max(far,1e-4); float reach=min(far,.015+size*.3),e=0.,m=0.; for(int i=1;i<=8;i++){ float t=(float(i)-.5)/8.,w=1.-.85*t; e+=open(uv+dir*reach*t*t,at)*w; m+=w; } e/=m;
    wrap=mix(.05+.5*e*e,1.,seen); float rim=0.; for(int i=1;i<=4;i++) rim+=open(uv+dir*min(far,.0028*float(i)),at)*.25; c*=1.+(1.-seen)*rim*rim*4.*max(sun.z,uRays[k].x*.6)*exp(-far/(size*2.+.08))*tone; } }
  if(sun.z>0.){ float glow=exp(-far*far/(size*size*.35))*1.5*clear+(.55*exp(-far/(size*1.6))+.12*exp(-far/(size*5.)))*wrap; add+=glow*sun.z*mix(vec3(1),tone,.85); }
  if(uRays[k].x>0.){ int N=uLamps>2?32:56; float reach=mix(.35,1.,uRays[k].y),s=0.,m=0.,j=hash(gl_FragCoord.xy)*.6; for(int i=0;i<N;i++){ float t=(float(i)+j)/float(N)*reach; vec2 p=mix(uv,sun.xy,t); float w=1.-.5*t/reach; float a=textureLod(uBright,p,1.5).a; if(at>=0.) a=max(a,.55)*open(p,at); s+=a*exp(-length((p-sun.xy)*vec2(uAspect,1))*3.2)*w; m+=w; }
   s/=m; add+=pow(s,1.4)*uRays[k].x*2.2*exp(-far*mix(2.2,.7,uRays[k].y))*mix(.3,1.,seen)*tone; } }
 // Light joins like on film: it never clips, and lifts the dark parts most.
 c=1.-(1.-min(c,1.))*exp(-add); o=vec4(enc(c),1); }`;

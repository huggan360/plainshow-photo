/** Every pass keeps row 0 at the top of the picture; only drawing to the screen flips. */
export const VERTEX = `#version 300 es
uniform bool uFlip; out vec2 uv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=uFlip?vec2(p.x,1.-p.y):p; gl_Position=vec4(p*2.-1.,0,1); }`;

export const HEAD = `#version 300 es
precision highp float; precision highp sampler2DArray; precision highp sampler2D; in vec2 uv; out vec4 o;
const vec3 L=vec3(.2126,.7152,.0722);
vec3 enc(vec3 c){ c=max(c,0.); return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)); }
vec3 dec(vec3 c){ c=max(c,0.); return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c)); }
vec3 hsv(vec3 c){ vec4 K=vec4(0,-1./3.,2./3.,-1); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-10)),d/(q.x+1e-10),q.x); }
vec3 rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1),clamp(p-1.,0.,1.),c.y); }
`;

/** Encoded input (JPEG, PNG) to linear light. RAW arrives linear already. */
export const INPUT = HEAD + `uniform sampler2D uImage; uniform bool uLinear; uniform float uScale;
void main(){ vec4 c=texture(uImage,uv); o=vec4(uLinear?c.rgb*uScale:dec(c.rgb),1); }`;

export const BLUR = HEAD + `uniform sampler2D uImage; uniform vec2 uStep;
void main(){ vec3 s=vec3(0); float n=0.; for(int i=-12;i<=12;i++){ float w=exp(-float(i*i)/50.); s+=texture(uImage,uv+uStep*float(i)).rgb*w; n+=w; } o=vec4(s/n,1); }`;

/** The photo as the denoising model gets it: encoded, and brighter when it is dark. */
export const VIEW = HEAD + `uniform sampler2D uImage; uniform float uGain; void main(){ o=vec4(enc(min(texture(uImage,uv).rgb*uGain,1.)),1); }`;
const AVERAGE = `uniform sampler2D uImage,uClean; uniform float uGain; uniform vec2 uPixel; uniform bool uFiner; // the photo as seen by one pixel of the clean one
vec3 seen(vec2 p){ if(!uFiner) return enc(texture(uImage,p).rgb*uGain); vec3 s=vec3(0); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) s+=enc(texture(uImage,p+vec2(x,y)*uPixel/3.).rgb*uGain); return s/9.; }
vec3 noiseAt(vec2 p){ vec3 e=seen(p); return (e-texture(uClean,p).rgb)*(1.-smoothstep(.93,.99,max(e.r,max(e.g,e.b)))); }`;
/** The slow part of what the model changed. That is tone and color, which stay as they were. */
export const DRIFT = HEAD + AVERAGE + `uniform vec2 uStep; void main(){ vec3 s=vec3(0); for(int y=0;y<6;y++)for(int x=0;x<6;x++) s+=noiseAt(uv+(vec2(x,y)-2.5)/6.*uStep); o=vec4(s/36.,1); }`;
/** Takes the noise away, colored noise first, and leaves tone, color and clipped light alone. */
export const CLEANED = HEAD + AVERAGE + `uniform sampler2D uDrift; uniform vec2 uAmount;
void main(){ vec3 c=texture(uImage,uv).rgb,e=enc(c*uGain),n=noiseAt(uv)-texture(uDrift,uv).rgb; float l=dot(n,L); e-=l*uAmount.x+(n-l)*uAmount.y;
 vec3 q=fract(vec3(gl_FragCoord.xyx)*.1031); q+=dot(q,q.yzx+33.33); e+=(fract((q.x+q.y)*q.z)-.5)/255.*uAmount.x; // no steps in smooth skies
 o=vec4(dec(e)/uGain,1); }`;

/** One part of a mask, combined with the parts before it. */
export const MASK = HEAD + `uniform sampler2D uPrev,uImage,uShape; uniform int uKind,uMode; uniform bool uInvert; uniform vec4 uA,uB; uniform float uAspect;
void main(){ float m=0.; vec2 p=uv;
 if(uKind==0) m=texture(uShape,p).r;
 else if(uKind==1){ vec2 a=vec2(uA.x*uAspect,uA.y),b=vec2(uA.z*uAspect,uA.w),q=vec2(p.x*uAspect,p.y),d=b-a; m=1.-smoothstep(0.,1.,dot(q-a,d)/max(dot(d,d),1e-8)); }
 else if(uKind==2){ vec2 d=(p-uA.xy)*vec2(uAspect,1); float c=cos(uB.x),s=sin(uB.x); d=vec2(c*d.x+s*d.y,-s*d.x+c*d.y)/max(uA.zw,vec2(1e-5)); m=1.-smoothstep(1.-clamp(uB.y,.001,1.),1.,length(d)); }
 else if(uKind==3){ vec3 a=enc(texture(uImage,p).rgb); vec3 ca=a-dot(a,L),cb=uA.rgb-dot(uA.rgb,L); m=1.-smoothstep(uA.w*.35,uA.w*.7+.01,length(ca-cb)+.25*abs(dot(a-uA.rgb,L))); }
 else if(uKind==5){ vec3 near=vec3(0); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) near+=enc(min(texture(uImage,p+vec2(x,y)*vec2(1./uAspect,1)*.0035).rgb,1.)); near/=9.; vec3 a=hsv(near); a.y*=smoothstep(.02,.2,a.z); // color in the near black is noise
  float l=dot(enc(texture(uImage,p).rgb),L),s=uB.z*.3+.004,far=abs(fract(a.x-uA.x+.5)-.5)-uA.y*.5; // hue middle and width, then from and to
  m=(uA.y>=.999?1.:1.-smoothstep(0.,uB.z*.12+.004,far))*smoothstep(uA.z-s,uA.z,a.y+.0001)*(1.-smoothstep(uA.w,uA.w+s,a.y-.0001))*smoothstep(uB.x-s,uB.x,l+.0001)*(1.-smoothstep(uB.y,uB.y+s,l-.0001)); }
 else { float l=dot(enc(texture(uImage,p).rgb),L); m=smoothstep(uA.x-uA.z-.001,uA.x,l)*(1.-smoothstep(uA.y,uA.y+uA.z+.001,l)); }
 if(uInvert)m=1.-m; float q=texture(uPrev,p).r; m=uMode==0?max(q,m):uMode==1?q*(1.-m):q*m; o=vec4(m,m,m,1); }`;

/** Light and colour, in the original's own frame. Masks add to the global values pixel by pixel. */
export const DEVELOP = HEAD + `uniform sampler2D uImage,uWide,uFine,uCurve; uniform sampler2DArray uMasks;
uniform vec4 uSet[3]; uniform sampler2D uLocal; uniform float uAmount[8]; uniform int uCount,uSpots,uOverlay; uniform vec4 uSpot[32]; uniform vec2 uSpotX[32];
uniform float uVibrance,uPeak,uNoise,uColorNoise,uDefringe,uAspect; uniform vec3 uMix[8]; uniform vec3 uGrade[4]; uniform vec2 uGradeX; uniform bool uBase,uCurves,uMono,uMixer; uniform vec2 uPx;
float Nz,Cn; vec4 own(int k,int i){ return texelFetch(uLocal,ivec2(k,i),0); } // a mask's settings, laid out in render.ts
vec3 src(vec2 p){ vec3 c=texture(uImage,p).rgb;
 if(Nz>0.||Cn>0.){ vec3 e=enc(c); float l=dot(e,L); float sl=0.,nl=0.; vec3 sc=vec3(0); float nc=0.;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec3 t=enc(texture(uImage,p+vec2(x,y)*uPx*1.5).rgb); float tl=dot(t,L),g=exp(-float(x*x+y*y)/5.),d=(tl-l)/(.02+.12*Nz),w=g*exp(-d*d); sl+=tl*w; nl+=w; w=g*exp(-(tl-l)*(tl-l)*60.); sc+=(t-tl)*w; nc+=w; }
  c=dec(mix(l,sl/nl,Nz)+mix(e-l,sc/nc,Cn)); }
 return c; }
float curve(float x,int ch,int row){ float f=clamp(x,0.,1.)*1023.; int i=int(f); return mix(texelFetch(uCurve,ivec2(i,row),0)[ch],texelFetch(uCurve,ivec2(min(i+1,1023),row),0)[ch],fract(f)); }
vec3 graded(vec3 c,vec3 set,float w,float g){ if(w<=0.||(set.y<=0.&&set.z==0.)) return c; vec3 t=rgb(vec3(set.x,1,1)); t-=dot(t,L); return c+w*(t*set.y*.3*(.25+g*(1.-g)*3.)+set.z*.25*(g*(1.-g)*4.)); }
vec4 ranges(vec2 x,float g){ float mid=.5-x.y*.3,soft=.1+.4*x.x,lo=1.-smoothstep(mid-soft-.15,mid+soft-.15,g),hi=smoothstep(mid-soft+.15,mid+soft+.15,g); return vec4(lo,max(0.,1.-lo-hi),hi,1); }
void main(){ vec2 at=uv; vec4 a=uSet[0],b=uSet[1],d=uSet[2],e=vec4(uVibrance,0,0,uNoise); vec2 f=vec2(uColorNoise,uDefringe); float shown=0.; float W[8];
 for(int i=0;i<uCount;i++){ float m=texture(uMasks,vec3(uv,i)).r; if(i==uOverlay)shown=m; m*=uAmount[i]; W[i]=m; if(m>0.){ a+=own(0,i)*m; b+=own(1,i)*m; d+=own(2,i)*m; e+=own(3,i)*m; f+=own(4,i).xy*m; } }
 Nz=clamp(e.w,0.,1.); Cn=clamp(f.x,0.,1.); vec3 c=src(at),wide=texture(uWide,at).rgb,fine=texture(uFine,at).rgb;
 for(int i=0;i<uSpots;i++){ vec2 d=(uv-uSpot[i].xy)*vec2(uAspect,1); float w=1.-smoothstep(uSpotX[i].x*(1.-uSpotX[i].y),uSpotX[i].x,length(d)); if(w>0.){ vec2 q=uv-uSpot[i].xy+abs(uSpot[i].zw); vec3 h=src(q); if(uSpot[i].z>=0.) h*=clamp((texture(uWide,uSpot[i].xy).rgb+.002)/(texture(uWide,abs(uSpot[i].zw)).rgb+.002),.4,2.5); c=mix(c,h,w); fine=mix(fine,h,w); } }
 if(e.z<0.) c=mix(c,fine,min(1.,-e.z));
 // a: exposure contrast highlights shadows, b: whites blacks temp tint, d: texture clarity dehaze saturation
 if(f.y>0.){ vec3 q=enc(c); float edge=smoothstep(.04,.2,length(q-enc(fine))); vec3 h=hsv(q); float purple=smoothstep(.12,.03,abs(h.x-.8)),green=smoothstep(.1,.03,abs(h.x-.36)); c=dec(mix(q,vec3(dot(q,L)),clamp(f.y,0.,1.)*edge*max(purple,green))); }
 vec3 wb=exp2(vec3(b.z*.6+b.w*.2,-b.w*.4,-b.z*.6+b.w*.2)); wb/=dot(wb,L); c*=wb; wide*=wb; fine*=wb;
 float base=enc(vec3(dot(wide,L)*exp2(a.x))).r;
 float ev=a.x+a.z*1.6*smoothstep(.3,1.,base)+a.w*2.*(1.-smoothstep(0.,.55,base));
 float before=dot(c,L); c*=exp2(ev);
 float peak=max(uPeak*exp2(max(ev,0.)),1.); const float k=.7; float T=(peak-k)/(1.-k),top=max(c.r,max(c.g,c.b));
 if(peak>1.&&top>k){ float t=(top-k)/(1.-k),n=k+(1.-k)*t*(1.+t/(T*T))/(1.+t); vec3 per=k+(1.-k)*((c-k)/(1.-k))*(1.+max(c-k,0.)/(1.-k)/(T*T))/(1.+max(c-k,0.)/(1.-k)); per=mix(c,per,step(k,c)); c=mix(c*(n/top),per,.4); }
 c=enc(c); if(uBase){ float y=clamp(dot(c,L),0.,1.); c=mix(c*(curve(y,0,1)/max(y,1e-4)),vec3(curve(c.r,0,1),curve(c.g,0,1),curve(c.b,0,1)),.6); } float l=dot(c,L);
 float lb=enc(vec3(before)).r,lw=enc(vec3(dot(wide,L))).r,lf=enc(vec3(dot(fine,L))).r;
 c+=(d.y*.9*(lb-lw)+d.x*1.4*(lb-lf))*(1.-pow(abs(2.*clamp(l,0.,1.)-1.),3.));
 if(e.z>0.){ float n=0.; for(int i=0;i<4;i++) n+=enc(vec3(dot(texture(uImage,at+vec2(i<2?i*2-1:0,i<2?0:i*2-5)*uPx*1.2).rgb,L))).r; c+=(enc(vec3(dot(texture(uImage,at).rgb,L))).r-n*.25)*e.z*2.5; }
 if(d.z!=0.){ float h=d.z*.32; c=(c-h)/(1.-h); float g=dot(c,L); c=g+(c-g)*(1.+d.z*.25); }
 c=max(c,0.); c+=b.x*.25*c*c*c+b.y*.2*pow(max(1.-c,0.),vec3(4)); c=clamp(c,0.,1.);
 vec3 s=c*c*(3.-2.*c); c=a.y>=0.?mix(c,s,a.y):mix(c,.5+(c-.5)*.45,-a.y);
 if(uCurves){ c=vec3(curve(c.r,3,0),curve(c.g,3,0),curve(c.b,3,0)); c=vec3(curve(c.r,0,0),curve(c.g,1,0),curve(c.b,2,0)); }
 for(int i=0;i<uCount;i++) if(W[i]>0.&&own(16,i).x>0.){ vec3 q=clamp(c,0.,1.); q=vec3(curve(q.r,3,i+2),curve(q.g,3,i+2),curve(q.b,3,i+2)); q=vec3(curve(q.r,0,i+2),curve(q.g,1,i+2),curve(q.b,2,i+2)); c=mix(c,q,W[i]); }
 if(uMixer){ vec3 h=hsv(c); float x=h.x*360.; float C[9]=float[9](0.,30.,60.,120.,180.,240.,280.,320.,360.); vec3 m=vec3(0);
  for(int i=0;i<8;i++) if(x>=C[i]&&x<C[i+1]){ float s=smoothstep(0.,1.,(x-C[i])/(C[i+1]-C[i])); int n=(i+1)%8; m=mix(uMix[i],uMix[n],s); for(int k=0;k<uCount;k++) if(W[k]>0.&&own(16,k).y>0.) m+=mix(own(5+i,k).xyz,own(5+n,k).xyz,s)*W[k]; }
  float g=dot(c,L),w=smoothstep(0.,.15,h.y); if(uMono) c=vec3(g*(1.+m.z*.8*w)); else { c=rgb(vec3(fract(h.x+m.x/12.+1.),h.y,h.z)); float g2=dot(c,L); c=(g2+(c-g2)*(1.+m.y*w))*(1.+m.z*.6*w); } }
 if(e.y!=0.){ vec3 h=hsv(clamp(c,0.,1.)); c=rgb(vec3(fract(h.x+e.y*.5+1.),h.y,h.z)); }
 float g=dot(c,L); if(uMono) c=vec3(g); else { float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)); c=g+(c-g)*max(0.,(1.+d.w)*(1.+e.x*(1.-sat)*(e.x>0.?1.:.8))); }
 g=clamp(dot(c,L),0.,1.); vec4 w=ranges(uGradeX,g); for(int i=0;i<4;i++) c=graded(c,uGrade[i],w[i],g);
 for(int i=0;i<uCount;i++) if(W[i]>0.){ vec2 tint=own(4,i).zw; c=graded(c,vec3(tint.x,tint.y*1.6,0),W[i],g); if(own(16,i).z>0.){ w=ranges(own(17,i).xy,g)*W[i]; for(int k=0;k<4;k++) c=graded(c,own(k<3?13+k:18,i).xyz,w[k],g); } }
 c=clamp(c,0.,1.); if(uOverlay>=0) c=mix(c,vec3(.95,.2,.12),shown*.55); o=vec4(c,1); }`;

/** Crop, straighten, perspective and lens, then sharpening, vignettes, light leak and grain at the output size. */
export const FINISH = HEAD + `uniform sampler2D uImage; uniform vec4 uCrop; uniform vec2 uSize,uPersp,uFlipXY,uPx; uniform float uAngle,uDistort,uLensV; uniform int uTurns; uniform vec3 uSharp; uniform vec3 uVig,uBlur,uLeak; uniform vec3 uVigAt,uBlurAt; uniform int uBlurKind; uniform float uBlurAngle,uTall; uniform sampler2D uMip; uniform vec2 uGrain; uniform vec2 uOut; uniform vec3 uRetro,uFit; uniform vec4 uMargin,uEdge,uRule; uniform vec3 uPaper,uInk; uniform float uOval; uniform int uFrame;
vec2 pic; // the place in the picture, which is a bit smaller than all of it inside a frame
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y)*2.-1.; }
// 0 in the middle, 1 in the corners. at: middle and shape, from a rectangle (-1) over the photo's own oval (0) to a circle (1).
float edge(vec3 at,vec2 range){ vec2 q=(pic-at.xy)*2.,k=mix(vec2(1),uOut/min(uOut.x,uOut.y),max(at.z,0.)); float n=2.+14.*pow(max(-at.z,0.),2.); q=abs(q)*k; float r=pow(pow(q.x,n)+pow(q.y,n),1./n)/pow(pow(k.x,n)+pow(k.y,n),1./n); return smoothstep(range.x,range.x+range.y+.01,r); }
vec2 place(vec2 at,out float r){ vec2 d=(uCrop.xy+at*uCrop.zw-.5)*uSize; float cs=cos(uAngle),sn=sin(uAngle); d=vec2(cs*d.x+sn*d.y,-sn*d.x+cs*d.y);
 d/=max(.1,1.+uPersp.x*d.x/uSize.x+uPersp.y*d.y/uSize.y); r=dot(d,d)/dot(uSize,uSize)*4.; d*=1.+uDistort*r;
 vec2 p=(d/uSize)*uFlipXY; if(uTurns==1)p=vec2(p.y,-p.x); else if(uTurns==2)p=-p; else if(uTurns==3)p=vec2(-p.y,p.x); return p+.5; }
vec3 soften(vec2 q,float lod){ float r; return textureLod(uMip,place(q,r),lod).rgb; }
vec3 blurred(float v){ vec2 one=vec2(uOut.y/uOut.x,1); float size=v*.07,n=0.; vec3 s=vec3(0); float tall=uTall*uCrop.w; vec2 mid=uBlurAt.xy,off=(pic-mid)/one;
 float line=uBlurKind==2?length(off)*v*.35:uBlurKind==3?length(off)*v*.5:size*2.; float lod=uBlurKind<2?max(0.,log2(size*tall/5.)):max(0.,log2(line*tall/40.));
 for(int i=0;i<56;i++){ float f=(float(i)+.5)/56.,w=1.; vec2 q; if(uBlurKind<2){ float a=float(i)*2.39996323,k=sqrt(f); q=pic+vec2(cos(a),sin(a))*k*size*one; if(uBlurKind==0) w=exp(-k*k*2.5); }
  else if(uBlurKind==2) q=mid+(pic-mid)*(1.-(f-.5)*v*.35); else if(uBlurKind==3){ float a=(f-.5)*v*.5; q=mid+vec2(cos(a)*off.x-sin(a)*off.y,sin(a)*off.x+cos(a)*off.y)*one; } else q=pic+vec2(cos(uBlurAngle),sin(uBlurAngle))*(f-.5)*size*2.*one;
  q=clamp(q,0.,1.); vec3 t=soften(q,lod); if(uBlurKind==1) w=1.+8.*pow(clamp(dot(t,L),0.,1.),6.); s+=t*w; n+=w; } return s/n; }
// Dust, hairs and scratches of an old copy: 1 is a light mark, -1 a dark one.
float dust(float much){ vec2 q=uv*uOut/min(uOut.x,uOut.y); float s=0.;
 for(int k=0;k<2;k++){ float n=k==0?9.:23.; vec2 cell=floor(q*n)+float(k)*57.; float h=hash(cell+3.1); if(h<much*.55){ vec2 at=vec2(hash(cell+11.),hash(cell+23.))*.7+.15,d=(fract(q*n)-at)/n; float a=hash(cell+31.)*6.28; d=vec2(cos(a)*d.x+sin(a)*d.y,(cos(a)*d.y-sin(a)*d.x)); bool hair=h<much*.08&&k==0; if(hair){ d.y+=d.x*d.x*14.; d.x*=.06; } float size=(hair?.0011:mix(.0009,.0026,hash(cell+41.)*hash(cell+43.))); s+=(1.-smoothstep(size*.55,size,length(d)))*(hash(cell+47.)<.72?1.:-1.)*(hair?.6:.85); } }
 for(int i=0;i<5;i++){ float f=float(i),h=hash(vec2(f,7.7)); if(h<much*.8){ float x=hash(vec2(f,1.3))*uOut.x/min(uOut.x,uOut.y)+noise(vec2(q.y*2.,f))*.002,from=hash(vec2(f,5.1))*.6; s+=(1.-smoothstep(.0003,.0009,abs(q.x-x)))*.4*smoothstep(from,from+.05,uv.y)*(1.-smoothstep(from+.3,from+.4,uv.y))*(.6+.4*noise(vec2(q.y*40.,f))); } }
 return clamp(s,-1.,1.); }
// 0 on the picture, 1 on the frame around it.
float weave(vec2 q){ return noise(q*220.)*.5+noise(q*vec2(520.,60.))*.25+noise(q*vec2(60.,520.))*.25; }
vec4 framed(vec3 c){ float unit=min(uOut.x,uOut.y); vec2 size=uOut/unit,q=uv*size; vec4 m=uMargin; float round=uEdge.x,rag=uEdge.y,shade=uEdge.z,grain=uEdge.w;
 float rough=rag*(noise(q*13.)*.0045+noise(q*46.)*.006+noise(q*150.)*.0045); if(rag>1.) rough+=rag*.004;
 vec2 low=m.xy,high=size-m.zw,mid=(low+high)*.5,hal=(high-low)*.5,r=q-mid; float s;
 if(uFrame==5){ // wide strokes from side to side, that end where the brush was lifted
  float a=noise(vec2(q.y*46.,2.))*.5+noise(vec2(q.y*170.,5.))*.3+noise(vec2(q.y*14.,9.))*.5,e=noise(vec2(q.x*5.,q.y*120.)); s=max(abs(r.x)-hal.x+.022+a*.034,abs(r.y)-hal.y+.006+noise(vec2(q.x*7.,q.y*30.))*.009+e*.004); }
 else if(uOval>.5) s=(length(r/hal)-1.)*min(hal.x,hal.y)+rough;
 else { vec2 d=abs(r)-hal+round; s=length(max(d,0.))+min(max(d.x,d.y),0.)-round+rough; }
 float soft=max(1.2/unit,round>.03?.002:.0008),on=smoothstep(-soft,soft,s); vec3 paper=uPaper; vec2 far=min(q,size-q); float edge=min(far.x,far.y);
 if(shade>0.){ float inn=max(0.,-s),from=max(0.,-(max(abs(r.x+.006)-hal.x,abs(r.y+.008)-hal.y))); c*=1.-shade*(.45*exp(-inn*160.)+(uOval>.5?0.:.35*exp(-from*70.))); }
 vec4 a=vec4(q.x/max(m.x,1e-4),q.y/max(m.y,1e-4),(size.x-q.x)/max(m.z,1e-4),(size.y-q.y)/max(m.w,1e-4)); float t=min(min(a.x,a.y),min(a.z,a.w)); bool level=t==a.y||t==a.w; bool lit=t==a.x||t==a.y;
 if(uFrame==2){ // the holes, evenly spaced, and small marks between them
  float n=floor(size.x/.066),pace=size.x/n,x=(fract(q.x/pace)-.5)*pace,y=min(abs(q.y-m.y*.5),abs(q.y-(size.y-m.w*.5))); vec2 h=abs(vec2(x,y))-vec2(.0165,m.y*.2)+.006; float hole=length(max(h,0.))+min(max(h.x,h.y),0.)-.006; paper+=noise(q*90.)*.006; paper=mix(vec3(.93,.92,.9),paper,smoothstep(-soft,soft,hole)); }
 else if(uFrame==3){ vec2 g=level?q:q.yx; float w=noise(vec2(g.x*2.6,g.y*70.))*.5+noise(vec2(g.x*7.+3.,g.y*190.))*.35+noise(vec2(g.x*30.,g.y*420.))*.25; w+=.5*sin(g.y*150.+noise(g*vec2(1.7,9.))*7.)*.35;
  float bevel=sin(clamp(t,0.,1.)*3.14159); paper*=(.8+.17*w)*(.74+.36*bevel)*(lit?1.06:.86); vec4 b=a; float second=9.; for(int i=0;i<4;i++) if(b[i]>t) second=min(second,b[i]); paper*=1.-.45*(1.-smoothstep(0.,.03,second-t)); }
 else if(uFrame==4){ vec2 g=level?q:q.yx; float x=clamp(t,0.,1.),band=.52+.38*smoothstep(0.,.18,x)*(1.-smoothstep(.18,.42,x))*1.6+.55*smoothstep(.5,.72,x)*(1.-smoothstep(.72,.95,x))-.22*smoothstep(.93,1.,x); paper*=band*(lit?1.12:.8)*(1.+.05*noise(vec2(g.x*5.,g.y*600.))); paper+=.16*pow(max(band-.95,0.)*2.,2.); float second=9.; for(int i=0;i<4;i++) if(a[i]>t) second=min(second,a[i]); paper*=1.-.35*(1.-smoothstep(0.,.03,second-t)); }
 else if(uFrame==6||uFrame==7){ vec3 sum=vec3(0); for(int i=0;i<24;i++){ float k=sqrt((float(i)+.5)/24.),w=float(i)*2.39996; vec2 p=clamp((uFrame==7?vec2(.5):uv)+vec2(cos(w),sin(w))*k*(uFrame==7?.45:.09),0.,1.); sum+=soften(p,max(0.,log2(uTall*(uFrame==7?.12:.035)))); } paper=sum/24.; if(uFrame==6) paper=mix(paper,paper*.82,.7); else { float l=dot(paper,L); paper=clamp(mix(vec3(l),paper,1.25)*(l>.5?1.12:.62),0.,1.); } }
 paper*=1.+weave(q)*.055*grain;
 for(int i=0;i<2;i++){ vec2 w=i==0?uRule.xy:uRule.zw; if(w.y>0.) paper=mix(paper,uInk,smoothstep(w.x-soft,w.x+soft,s)*(1.-smoothstep(w.x+w.y-soft,w.x+w.y+soft,s))); }
 if(rag>1.4&&uFrame==1){ paper=mix(paper,min(paper*1.12+.03,1.),1.-smoothstep(0.,.012,s)); c*=1.-.35*exp(-max(0.,-s)*110.); } // the thin torn rim
 if(uFrame==10){ float coal=smoothstep(-.075,-.004,s+noise(q*30.)*.008); c=mix(c,c*vec3(.62,.36,.18),smoothstep(0.,.6,coal)); c*=1.-smoothstep(.45,1.,coal)*.96; paper=mix(vec3(.03,.02,.015),paper,smoothstep(0.,.014,s)); }
 vec3 all=mix(c,paper,on);
 if(uFrame==11){ vec2 k=hal+.004-abs(r); float tri=k.x+k.y; if(k.x>0.&&k.y>0.&&tri<.1){ float e=smoothstep(.1,.1-soft*2.,tri); vec3 ink=dot(uPaper,L)<.4?vec3(.62,.55,.42):vec3(.13,.11,.1); ink*=.92+.1*weave(q)+.12*smoothstep(.088,.094,tri); all=mix(all,ink,e); } else if(tri<.112&&k.x>0.&&k.y>0.) all*=.8+.2*smoothstep(.1,.112,tri); }
 if(uFrame==9) for(int i=0;i<2;i++){ vec2 at=vec2(i==0?low.x+.004:high.x-.004,low.y+.004),v=q-at; float w=i==0?-.78:.78; v=vec2(cos(w)*v.x+sin(w)*v.y,-sin(w)*v.x+cos(w)*v.y); vec2 h=abs(v)-vec2(.085+noise(vec2(v.y*260.,float(i)))*.0022,.024); float e=1.-smoothstep(-soft,soft,max(h.x,h.y)); all=mix(all*(1.-.18*(1.-smoothstep(0.,.008,max(h.x,h.y)))),mix(all,vec3(.93,.87,.68)*(.97+.05*noise(vec2(v.x*40.,v.y*5.))),.72),e); }
 if(uFrame==8){ vec2 n=floor(size/.048),st=size/n,k=(fract(q/st)-.5)*st; float bite=edge==far.x?length(vec2(far.x,k.y)):length(vec2(far.y,k.x)); all=mix(vec3(.11,.105,.1),all,smoothstep(.0135-soft,.0135+soft,bite)); }
 return vec4(clamp(all,0.,1.),on); }
void main(){ float r; vec2 at=(uv-uFit.xy)/uFit.z+.5; pic=at; if(uRetro.z>0.) at.x+=(noise(vec2(uv.y*90.,3.))*.5+noise(vec2(uv.y*9.,8.)))*uRetro.z*.0035; if(uFrame>0||uRetro.z>0.) at=clamp(at,0.,1.); vec2 p=place(at,r);
 if(any(lessThan(p,vec2(-1e-5)))||any(greaterThan(p,vec2(1.00001)))){ o=vec4(0); return; }
 vec3 c=texture(uImage,p).rgb;
 if(uRetro.y>0.){ float q,k=uRetro.y*.0085; c.r=texture(uImage,place(min(at+vec2(k,k*.15),1.),q)).r; c.b=texture(uImage,place(max(at-vec2(k,k*.15),0.),q)).b; }
 if(uSharp.x>0.){ vec3 s=vec3(0); float n=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.); s+=texture(uImage,p+vec2(x,y)*uPx*uSharp.y).rgb*w; n+=w; } float e=dot(c-s/n,L); c+=e*uSharp.x*2.5*smoothstep(uSharp.z*.08,uSharp.z*.16+.001,abs(e)); }
 if(uBlur.x>0.){ float v=edge(uBlurAt,uBlur.yz)*uBlur.x; if(v>.002) c=mix(c,blurred(v),smoothstep(.002,.08,v)); }
 c*=1.+uLensV*r*.6;
 if(uVig.x!=0.){ float v=edge(uVigAt,uVig.yz); c=uVig.x<0.?c*(1.+uVig.x*v):mix(c,vec3(1),uVig.x*v); }
 if(uLeak.x>0.){ vec2 q=(uv-.5)*vec2(uOut.x/uOut.y,1); float a=dot(uv-.5,vec2(cos(uLeak.y),sin(uLeak.y)))+.5+noise(q*1.7+uLeak.y)*.13+noise(q*4.1)*.04,t=smoothstep(.52,1.25,a); vec3 hue=mix(rgb(vec3(uLeak.z,.85,1)),rgb(vec3(fract(uLeak.z+.09),.55,1)),smoothstep(.75,1.2,a)); c=enc(1.-(1.-dec(c))*exp(-hue*t*uLeak.x*2.6)); }
 if(uGrain.x>0.){ float g=clamp(dot(c,L),0.,1.); c+=noise(uv*uOut/max(uOut.x,uOut.y)*2400./uGrain.y)*uGrain.x*.16*(.3+2.8*g*(1.-g)); }
 if(uRetro.z>0.){ float tall=uOut.y/250.,wave=.5+.5*cos(uv.y*250.*6.2831853); c*=1.-uRetro.z*mix(.17,.34*wave,smoothstep(1.8,3.,tall)); c+=uRetro.z*.05; c+=uRetro.z*.05*noise(vec2(uv.x*4.,uv.y*250.)); }
 if(uRetro.x>0.){ float s=dust(uRetro.x); c=s>0.?mix(c,vec3(.94,.92,.87),s*.8):c*(1.+s*.75); }
 if(uFrame>0) c=framed(clamp(c,0.,1.)).rgb;
 o=vec4(clamp(c,0.,1.),1); }`;

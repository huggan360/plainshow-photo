/** The Effects tab. Everything works in linear light, in the original's own frame, on the developed picture. */
import { HEAD } from './shaders.ts';

/** Points spread evenly over a disk, sampled from smaller copies so a few are enough. */
const DISK = `const float GOLD=2.39996323; vec3 disk(sampler2D t,vec2 p,vec2 r,float n,float lod){ vec3 s=vec3(0); for(float i=0.;i<n;i++){ float a=i*GOLD; s+=textureLod(t,p+vec2(cos(a),sin(a))*sqrt((i+.5)/n)*r,lod).rgb; } return s/n; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
vec3 warmth(float w){ return w>=0.?mix(vec3(1),vec3(1.25,.78,.36),w):mix(vec3(1),vec3(.62,.86,1.35),-w); }
`;

/** What needs to know how far away things are: light on the scene, depth blur and mist. uDepth is 1 up close, 0 far away. */
export const DEPTH = HEAD + DISK + `uniform sampler2D uImage,uMip,uDepth; uniform vec3 uBlur; uniform vec3 uMist; uniform vec3 uLamp[6]; uniform vec3 uTone[6]; uniform int uLamps; uniform float uAspect,uTall;
float depth(vec2 p){ return texture(uDepth,p).r; }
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
  for(int i=0;i<uLamps;i++){ vec3 to=vec3((uLamp[i].xy-uv)*vec2(uAspect,1),.35); float far=length(to.xy); sum+=uLamp[i].z*max(dot(N,normalize(to)),0.)/(1.+far*far*1.6)*2.4*uTone[i]; dim=max(dim,uLamp[i].z); near=min(near,far); }
  c*=1.+sum-dim*.45*smoothstep(.1,1.1,near); }
 if(uMist.x>0.){ float far=1.-d,drift=noise(uv*vec2(uAspect*2.5,7.)+3.)*.6+noise(uv*vec2(uAspect*6.,17.))*.4,t=1.-exp(-pow(max(0.,(far-uMist.y)/max(1.-uMist.y,.05)),1.3)*uMist.x*(3.+1.6*(drift-.5)));
  vec3 air=dec(textureLod(uMip,uv,20.).rgb); air=mix(air,vec3(dot(air,L)),.4); air=(air*.8+.32*smoothstep(0.,.35,dot(air,L))+.03)*warmth(uMist.z*.5); c=mix(c,air,t); }
 o=vec4(enc(c),1); }`;

/** Only what shines, and in alpha how open the sky is there, for light rays. */
export const BRIGHT = HEAD + `uniform sampler2D uImage,uDepth; uniform float uFrom; uniform bool uDeep;
void main(){ vec3 c=textureLod(uImage,uv,0.).rgb; float l=max(dot(c,L),max(c.r,max(c.g,c.b))*.85); float open=smoothstep(.35,.85,dot(c,L)); if(uDeep) open=max(open*.6,1.-smoothstep(.06,.3,texture(uDepth,uv).r)); o=vec4(dec(c)*smoothstep(uFrom,min(uFrom+.3,1.),l),open); }`;

export const GLOW = HEAD + DISK + `uniform sampler2D uImage,uMip,uBright,uDepth; uniform vec3 uBloom; uniform vec2 uDream; uniform float uHalo; uniform vec4 uStars; uniform vec4 uLamp[6]; uniform vec3 uTone[6]; uniform vec2 uRays[6]; uniform int uLamps; uniform float uAspect,uTall; uniform bool uDeep;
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
  if(sun.z>0.){ float glow=exp(-far*far/(size*size*.35))*1.5*clear+.55*exp(-far/(size*1.6))+.12*exp(-far/(size*5.)); add+=glow*sun.z*mix(vec3(1),tone,.85); }
  if(uRays[k].x>0.){ int N=uLamps>2?32:56; float reach=mix(.35,1.,uRays[k].y),s=0.,m=0.,j=hash(gl_FragCoord.xy)*.6; for(int i=0;i<N;i++){ float t=(float(i)+j)/float(N)*reach; vec2 p=mix(uv,sun.xy,t); float w=1.-.5*t/reach; s+=textureLod(uBright,p,1.5).a*exp(-length((p-sun.xy)*vec2(uAspect,1))*3.2)*w; m+=w; }
   s/=m; add+=pow(s,1.4)*uRays[k].x*2.2*exp(-far*mix(2.2,.7,uRays[k].y))*tone; } }
 // Light joins like on film: it never clips, and lifts the dark parts most.
 c=1.-(1.-min(c,1.))*exp(-add); o=vec4(enc(c),1); }`;

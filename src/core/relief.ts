// Draws the photo's depth as a solid, turned relief on the graphics card: in the photo's colors or by how close things are.
import type { Turn, World } from './mesh.ts';
/** From far away to close. */
export const NEAR_FAR: [number, number, number][] = [[38, 34, 92], [47, 84, 158], [38, 138, 176], [58, 176, 146], [142, 200, 98], [226, 196, 84], [236, 140, 66], [206, 74, 58]];
type Look = { width: number; height: number; scale: number; size: number; turn: Turn; /** Lines across. */ lines: number; /** 0 in the photo's colors, 1 by depth. */ byDepth: number; /** Turned, and not laid over the photo. */ solid: boolean; zone?: { kind: 'sharp' | 'mist'; at: number; from: number; to: number; strength: number } };
const VERTEX = `#version 300 es
in vec3 p; uniform float uAspect,uSize; uniform vec2 uTurn,uView; out vec3 at; out vec3 seen;
void main(){ float c=cos(uTurn.x),s=sin(uTurn.x),q=cos(uTurn.y),r=sin(uTurn.y),e=p.z-.4,z=-p.x*s+e*c; vec3 v=vec3(p.x*c+e*s,p.y*q+z*r,z*q-p.y*r); at=p; seen=v; gl_Position=vec4(v.x*uSize*2./uView.x,-v.y*uSize*2.,-v.z*.4,1); }`;
const FRAGMENT = `#version 300 es
precision highp float; in vec3 at; in vec3 seen; out vec4 o; uniform sampler2D uPhoto; uniform float uAspect,uLines,uByDepth; uniform bool uSolid,uSide; uniform vec3 uNear[8]; uniform vec4 uZone; uniform int uKind;
float line(float v){ float w=fwidth(v); return (1.-smoothstep(0.,w*1.3,abs(fract(v-.5)-.5)))*(1.-smoothstep(.25,.6,w)); }
void main(){ vec2 uv=vec2(at.x/uAspect+.5,at.y+.5); float d=clamp(at.z,0.,1.),k=d*7.; int i=int(min(floor(k),6.)); vec3 tone=mix(uNear[i],uNear[i+1],k-float(i));
 vec3 g=cross(dFdx(seen),dFdy(seen)); vec3 N=normalize(g+vec3(0,0,1e-9)); if(N.z<0.) N=-N; float lit=.62+.5*max(dot(N,normalize(vec3(-.45,-.6,.75))),0.),steep=1.-smoothstep(.04,.16,abs(N.z));
 vec3 c=mix(texture(uPhoto,uv).rgb,tone,uByDepth*(uSolid?.88:1.));
 if(uKind==1){ float off=max(uZone.x-d,d-uZone.y); vec3 soft=textureLod(uPhoto,uv,2.+uZone.w*3.).rgb; if(off>0.) c=mix(mix(soft,tone,uByDepth*.88),vec3(.16),.35); }
 if(uKind==2) c=mix(c,vec3(.88),min(.92,pow(max(0.,(uZone.z-d)/max(uZone.z,.05)),.7)*(.35+uZone.w*.6)));
 if(uSide&&uSolid){ o=vec4(tone*.12,.12); return; }
 if(uSolid) c*=lit;
 float mesh=max(line(at.x*uLines/uAspect),line(at.y*uLines/uAspect))*(1.-steep); c=mix(c,vec3(1),mesh*(uSolid?.09:.08));
 float rings=line(d*20.)*(1.-steep); c=mix(c,vec3(0),rings*uByDepth*.22);
 float a=uSolid?1.:(uByDepth>.5?.86:.25); o=vec4(c*a,a); }`;
export class Relief {
    private gl: WebGL2RenderingContext; private program: WebGLProgram; private count = 0; private sides = 0; private aspect = 1; private photo: WebGLTexture; private points: WebGLBuffer; private order: WebGLBuffer;
    constructor(private canvas: HTMLCanvasElement) {
        const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true }); if (!gl) throw Error('webgl2'); this.gl = gl; const p = this.program = gl.createProgram()!;
        for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('relief: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
        gl.linkProgram(p); this.photo = gl.createTexture()!; this.points = gl.createBuffer()!; this.order = gl.createBuffer()!;
    }
    load(m: World, photo: ImageData) {
        const gl = this.gl, { w, h, d, aspect } = m, all = new Float32Array(w * h * 3), order: number[] = [], sides: number[] = []; this.aspect = aspect;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; all[k * 3] = (i / (w - 1) - .5) * aspect; all[k * 3 + 1] = j / (h - 1) - .5; all[k * 3 + 2] = d[k]; }
        // Between two things nothing is known: only a hint of glass joins them.
        const joined = (a: number, b: number) => Math.abs(d[a] - d[b]) < .06; for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i, b = a + 1, c = a + w, e = c + 1; (joined(a, b) && joined(a, c) && joined(b, c) ? order : sides).push(a, b, c); (joined(b, e) && joined(c, e) && joined(b, c) ? order : sides).push(b, e, c); }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.points); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.order); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array([...order, ...sides]), gl.STATIC_DRAW); this.count = order.length; this.sides = sides.length;
        gl.bindTexture(gl.TEXTURE_2D, this.photo); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    draw({ width, height, scale, size, turn, lines, byDepth, solid, zone }: Look) {
        const gl = this.gl, p = this.program, c = this.canvas, at = (name: string) => gl.getUniformLocation(p, name), W = Math.round(width * scale), H = Math.round(height * scale); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
        gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); if (solid) gl.clearColor(.075, .08, .09, 1); else gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); if (!this.count) return;
        gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, this.points); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.order); const a = gl.getAttribLocation(p, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.photo);
        gl.uniform1f(at('uAspect'), this.aspect); gl.uniform1f(at('uSize'), size); gl.uniform2f(at('uTurn'), turn.yaw, turn.pitch); gl.uniform2f(at('uView'), width / height, 1); gl.uniform1f(at('uLines'), lines); gl.uniform1f(at('uByDepth'), byDepth); gl.uniform1i(at('uSolid'), solid ? 1 : 0);
        gl.uniform3fv(at('uNear'), NEAR_FAR.flat().map((v) => v / 255)); gl.uniform4f(at('uZone'), zone?.from ?? 0, zone?.to ?? 1, zone?.at ?? 0, zone?.strength ?? 0); gl.uniform1i(at('uKind'), !zone ? 0 : zone.kind === 'sharp' ? 1 : 2);
        gl.uniform1i(at('uSide'), 0); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0); gl.uniform1i(at('uSide'), 1); if (this.sides) { if (solid) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); } gl.drawElements(gl.TRIANGLES, this.sides, gl.UNSIGNED_INT, this.count * 4); gl.disable(gl.BLEND); gl.depthMask(true); }
    }
    dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

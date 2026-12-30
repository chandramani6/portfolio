import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/* ---------- setup ---------- */
const hero = document.querySelector('.hero');
const canvas = document.querySelector('#hero-canvas');
let W = hero.clientWidth, H = hero.clientHeight;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;


const scene = new THREE.Scene();     // sharp foreground
const bgScene = new THREE.Scene();   // blurred background (depth of field)
const FOV = 30, DIST = 13.73;
const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 100);
camera.position.set(0, 0, DIST);
// reference image ke pixel (736x736) -> 3D position, depth z ke saath
const P = (px, py, z = 0) => {
  const k = (DIST - z) / DIST;
  return new THREE.Vector3((px - 368) / 100 * k, (368 - py) / 100 * k, z);
};
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const time = { value: 0 };

/* ---------- 3D noise (GLSL) ---------- */
const NOISE = `
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p*=2.03;a*=.5;}return s;}
float ridge(vec3 p){return 1.-abs(noise(p)*2.-1.);}
`;

const VERT = `
uniform float time, amp, freq, seedv;
varying vec3 vObj, vN, vView, vWorld;
${NOISE}
vec3 disp(vec3 p){ return p*(1.+amp*(fbm(p*freq+seedv+time*.12)-.5)); }
void main(){
  vec3 p=normalize(position);
  vec3 t=normalize(cross(p,abs(p.y)<.99?vec3(0,1,0):vec3(1,0,0))), b=cross(p,t);
  vec3 a=disp(p), a1=disp(normalize(p+t*.01)), a2=disp(normalize(p+b*.01));
  vec3 n=normalize(cross(a1-a,a2-a));
  vObj=p+seedv;
  vN=normalize(normalMatrix*n);
  vec4 mv=modelViewMatrix*vec4(a*length(position),1.);
  vView=-mv.xyz;
  vWorld=(modelMatrix*vec4(a*length(position),1.)).xyz;
  gl_Position=projectionMatrix*mv;
}`;

/* ---------- membrane: glassy, fresnel rim + wrinkles ---------- */
function membrane(radius, seedv, opacity = 1) {
  const g = new THREE.SphereGeometry(radius, 160, 160);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { time, amp: { value: .11 }, freq: { value: 3.2 }, seedv: { value: seedv }, opacity: { value: opacity },
      other: { value: new THREE.Vector4() }, fuse: { value: 0 }, dim: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: `
      uniform float time, opacity, fuse, dim;
      uniform vec4 other;
      varying vec3 vObj, vN, vView, vWorld;
      ${NOISE}
      void main(){
        vec3 n=normalize(vN), v=normalize(vView);
        float f=1.-abs(dot(n,v));
        vec3 q=vObj*4.+fbm(vObj*3.)*2.;
        float web=pow(ridge(q),9.)+.7*pow(ridge(q*2.3+4.),10.);
        float side=smoothstep(-.6,.6,n.x-n.y*.4);
        vec3 tint=mix(vec3(.08,.42,1.),vec3(.85,.22,.55),side);
        vec3 col=tint*(pow(f,2.2)*.85+.025);
        col+=vec3(.55,.75,1.)*pow(f,7.)*.9;
        col+=mix(tint,vec3(1.),.4)*web*(.07+.65*f);
        vec3 h=normalize(normalize(vec3(-.5,.7,.6))+v);
        col+=vec3(.8,.9,1.)*pow(abs(dot(n,h)),60.)*.45;
        float inside=1.-smoothstep(other.w*.93,other.w*1.02,distance(vWorld,other.xyz));
        gl_FragColor=vec4(col*opacity*.36*dim*(1.-fuse*inside),1.);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  }));
}

/* ---------- nucleus: orange glow, dark core, filaments ---------- */
function nucleus(radius, seedv) {
  const g = new THREE.SphereGeometry(radius, 128, 128);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { time, amp: { value: .09 }, freq: { value: 6. }, seedv: { value: seedv } },
    vertexShader: VERT,
    fragmentShader: `
      uniform float time;
      varying vec3 vObj, vN, vView;
      ${NOISE}
      void main(){
        vec3 n=normalize(vN), v=normalize(vView);
        float f=1.-max(dot(n,v),0.);
        vec3 w=vObj*6.+fbm(vObj*4.+time*.05)*2.5;
        float veins=pow(ridge(w),7.)+.8*pow(ridge(w*2.2+7.),8.);
        float blot=fbm(vObj*3.5);
        vec3 col=mix(vec3(.16,.008,.012),vec3(.72,.09,.005),smoothstep(.05,.6,f));
        col=mix(col,vec3(.09,.008,.2),smoothstep(.48,.66,blot)*(1.-f));
        col=mix(col,vec3(1.,.36,.03),smoothstep(.5,.95,f));
        col+=vec3(1.,.3,.02)*veins*(.3+f*.8);
        col+=vec3(1.,.55,.15)*pow(f,4.)*.9;
        gl_FragColor=vec4(col,1.);
      }`
  }));
}

/* ---------- loose hair-like filaments around nucleus ---------- */
function fuzz(radius, count, color, opacity) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3().randomDirection();
    const d = new THREE.Vector3().randomDirection().multiplyScalar(.13);
    let prev = p.clone().multiplyScalar(radius);
    for (let s = 0; s < 5; s++) {
      p.add(d).normalize();
      d.add(new THREE.Vector3().randomDirection().multiplyScalar(.07));
      const next = p.clone().multiplyScalar(radius * (1.015 + rnd() * .045));
      pts.push(prev, next); prev = next;
    }
  }
  return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
}

/* ---------- two dividing cells ---------- */
function makeCell(c, r, nc, nr, seedv) {
  const cell = new THREE.Group(); cell.position.copy(c);
  const nuc = new THREE.Group(); nuc.position.copy(nc).sub(c);
  nuc.add(nucleus(nr, seedv + 3), fuzz(nr, 420, 0xff8a2a, .33));
  const m = membrane(r, seedv), m2 = membrane(r * .95, seedv + 11, .3), hair = fuzz(r, 260, 0x9fc8ff, .11);
  cell.add(nuc, m, m2, hair);
  scene.add(cell);
  return { cell, nuc, hair, mats: [m.material, m2.material], r, base: c.clone(), nucBase: nuc.position.clone(), phase: seedv };
}
const cells = [
  makeCell(P(285, 450, -.25), 1.33, P(286, 458, -.1), .74, 1.3),
  makeCell(P(424, 372, .45), 1.35, P(417, 378, .6), .68, 5.7)
];

/* ---------- spindle / membrane strands ---------- */
const strandMat = new THREE.ShaderMaterial({
  uniforms: { time, off: { value: new THREE.Vector3() } },
  vertexShader: `uniform vec3 off; varying vec3 vN,vView; varying vec2 vUv;
    void main(){vUv=uv;vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(position+off*smoothstep(.15,1.,uv.x),1.);vView=-mv.xyz;gl_Position=projectionMatrix*mv;}`,
  fragmentShader: `uniform float time; varying vec3 vN,vView; varying vec2 vUv;
    void main(){
      float f=1.-abs(dot(normalize(vN),normalize(vView)));
      float pulse=pow(.5+.5*sin(vUv.x*14.-time*1.6),8.);
      vec3 col=vec3(.25,.5,.85)*(.09+f*f*.5)+vec3(.8,.5,.9)*pulse*.07;
      gl_FragColor=vec4(col,1.);
    }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
});
function bundle(path, count, startSpread, midSpread, endSpread) {
  const base = new THREE.CatmullRomCurve3(path);
  const mat = strandMat.clone();
  mat.uniforms.time = time;
  for (let i = 0; i < count; i++) {
    const a = new THREE.Vector3().randomDirection(), b = new THREE.Vector3().randomDirection();
    const pts = [];
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      const spread = t < .5 ? THREE.MathUtils.lerp(startSpread, midSpread, t * 2)
                            : THREE.MathUtils.lerp(midSpread, endSpread, t * 2 - 1);
      pts.push(base.getPoint(t)
        .addScaledVector(a, spread * (.4 + .6 * Math.sin(t * 4 + i)))
        .addScaledVector(b, spread * .35 * Math.sin(t * 9 + i * 2)));
    }
    pts.unshift(pts[0].clone().addScaledVector(pts[0].clone().sub(pts[2]).normalize(), 12));
    const thick = i % 6 === 0 ? .022 : .004 + rnd() * .007;
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 220, thick, 6), mat));
  }
  return mat.uniforms.off.value;
}
const offsets = [
bundle([P(120,-60,-.6), P(215,120,-.5), P(262,240,-.3), P(300,335,0)], 24, .34, .11, .5),
bundle([P(-70,350,.2), P(70,395,.1), P(135,425,0), P(195,450,-.2)], 22, .38, .12, .55),
bundle([P(800,235,-.3), P(660,310,0), P(575,355,.2), P(500,375,.4)], 20, .45, .14, .45),
bundle([P(800,465,-.4), P(665,425,0), P(580,390,.2), P(500,370,.4)], 16, .34, .12, .3)
];
bundle([P(230,-70,-3), P(270,60,-2.5), P(285,200,-1.5), P(330,300,-.5)], 7, .2, .08, .3);

/* ---------- blurred background cells ---------- */
const bgCells = [[150,215,82,-3],[303,135,68,-4.5],[50,325,80,-4],[628,618,108,-2],
                 [645,252,42,-7],[478,570,38,-8],[265,590,48,-8],[335,200,30,-9]];
const floaters = bgCells.map(([x, y, r, z], i) => {
  const R = r / 100 * (DIST - z) / DIST;
  const g = new THREE.Group(); g.position.copy(P(x, y, z));
  const far = z < -5;
  if (!far) g.add(membrane(R, i * 2.1, 1.1));
  g.add(nucleus(R * (far ? .7 : .57), i + .5));
  if (far) g.children[0].scale.setScalar(.85);
  bgScene.add(g);
  return { g, y: g.position.y, i };
});
bundle([P(105,-40,-3.2), P(150,60,-3.1), P(150,140,-3)], 4, .1, .05, .1);

/* ---------- dust particles ---------- */
const dustPts = Array.from({ length: 500 }, () =>
  new THREE.Vector3((rnd() - .5) * 14, (rnd() - .5) * 12, (rnd() - .5) * 8 - 2));
const dust = new THREE.Points(new THREE.BufferGeometry().setFromPoints(dustPts),
  new THREE.PointsMaterial({ color: 0x4f86a8, size: .022, transparent: true, opacity: .55, depthWrite: false }));
scene.add(dust);

/* ---------- background blur + bloom ---------- */
const opts = { type: THREE.HalfFloatType };
const rtA = new THREE.WebGLRenderTarget(1, 1, opts), rtB = rtA.clone();
const quadVert = `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const blur = new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, dir: { value: new THREE.Vector2() } },
  vertexShader: quadVert,
  fragmentShader: `uniform sampler2D map; uniform vec2 dir; varying vec2 vUv;
    void main(){vec4 s=vec4(0.);float w=0.;
      for(int i=-12;i<=12;i++){float k=exp(-float(i*i)/60.);s+=texture2D(map,vUv+dir*float(i))*k;w+=k;}
      gl_FragColor=s/w;}`
}));
const bgScreen = new THREE.Scene();
const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { map: { value: null } },
  vertexShader: quadVert,
  fragmentShader: `uniform sampler2D map; varying vec2 vUv;
    void main(){
      float d=distance(vUv,vec2(.5,.52));
      vec3 base=mix(vec3(.004,.016,.028),vec3(.0006,.002,.005),smoothstep(.1,.75,d));
      gl_FragColor=vec4(base+texture2D(map,vUv).rgb*.6,1.);}`,
  depthWrite: false, depthTest: false
}));
bgQuad.frustumCulled = false;
bgScreen.add(bgQuad);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(bgScreen, camera));
const fg = new RenderPass(scene, camera);
fg.clear = false; fg.clearDepth = true;
composer.addPass(fg);
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), .28, .4, .55));
composer.addPass(new OutputPass());

let move = 0;                 // 0 = beech me, 1 = side me
function applyShift() {
  const stacked = W / H < 1.3;               // mobile / tablet portrait
  const x = stacked ? 0 : .22 * move;        // side me kitna jaye (width ka hissa)
  const y = stacked ? -.20 * move : 0;       // mobile par upar
  camera.setViewOffset(W, H, -x * W, -y * H, W, H);
}
function resize() {
  W = hero.clientWidth; H = hero.clientHeight;
  camera.aspect = W / H;
  camera.fov = W >= H ? FOV : 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * H / W));
  applyShift();
  renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
  composer.setSize(W, H);
  rtA.setSize(W >> 2, H >> 2); rtB.setSize(W >> 2, H >> 2);
}
new ResizeObserver(resize).observe(hero);
resize();

/* ---------- division timeline ---------- */
const HOLD_START = .8, DIVIDE = 6;          // seconds
const MOVE_AT = 5.8, MOVE_TIME = 2.4;       // side me jaana kab shuru, kitni der
const center = cells[0].base.clone().add(cells[1].base).multiplyScalar(.5);
const ease = THREE.MathUtils.smootherstep;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let elapsed = reduceMotion ? 99 : 0, progress = 0;

// mouse se halka parallax (page scroll block nahi hota)
const mouse = new THREE.Vector2();
hero.addEventListener('pointermove', e => {
  if (reduceMotion || e.pointerType !== 'mouse') return;
  const b = hero.getBoundingClientRect();
  mouse.set((e.clientX - b.left) / b.width - .5, (e.clientY - b.top) / b.height - .5);
});
let visible = true;
new IntersectionObserver(([e]) => visible = e.isIntersecting).observe(hero);

function divide(t) {
  const sep = ease(progress, .18, .92);       // cells ka alag hona
  const nsep = ease(progress, 0, .7);         // nucleus pehle alag hota hai
  const fuse = 1 - ease(progress, .6, 1);     // beech ki deewar kab dikhe
  cells.forEach((c, i) => {
    c.cell.position.lerpVectors(center, c.base, sep);
    c.cell.position.y += Math.sin(t * .7 + c.phase) * .025 * sep;
    const scale = THREE.MathUtils.lerp(1.16, 1, sep) * (1 + Math.sin(t * 1.1 + c.phase * sep) * .008);
    c.cell.scale.setScalar(scale);
    // nucleus: world position center se apni jagah tak
    const goal = c.base.clone().add(c.nucBase);
    c.nuc.position.lerpVectors(center, goal, nsep).sub(c.cell.position).divideScalar(scale);
    c.nuc.scale.setScalar(THREE.MathUtils.lerp(1.08, 1, nsep) / scale);
    c.nuc.rotation.y = t * .08; c.nuc.rotation.x = Math.sin(t * .2 + c.phase) * .15;
    c.hair.visible = sep > .85;
    offsets[i * 2].copy(c.cell.position).sub(c.base);
    offsets[i * 2 + 1].copy(c.cell.position).sub(c.base);
  });
  // strand order: [top, left, rightUpper, rightLower]
  offsets[0].copy(cells[0].cell.position).sub(cells[0].base);
  offsets[1].copy(offsets[0]);
  offsets[2].copy(cells[1].cell.position).sub(cells[1].base);
  offsets[3].copy(offsets[2]);
  cells.forEach((c, i) => {
    const o = cells[1 - i];
    c.mats.forEach(m => {
      m.uniforms.other.value.set(o.cell.position.x, o.cell.position.y, o.cell.position.z, o.r * o.cell.scale.x);
      m.uniforms.fuse.value = fuse;
      m.uniforms.dim.value = THREE.MathUtils.lerp(.6, 1, sep);
    });
  });
}

/* ---------- animation ---------- */
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), .1);
  if (!visible) return;                     // hero screen se bahar ho to GPU bachayein
  const t = reduceMotion ? 0 : clock.elapsedTime;
  time.value = t;
  elapsed += dt;
  progress = THREE.MathUtils.clamp((elapsed - HOLD_START) / DIVIDE, 0, 1);
  move = ease(elapsed, MOVE_AT, MOVE_AT + MOVE_TIME);
  applyShift();
  if (move > .45) hero.classList.add('is-ready');
  camera.position.x += (mouse.x * 1.1 - camera.position.x) * .04;
  camera.position.y += (-mouse.y * .8 - camera.position.y) * .04;
  camera.lookAt(0, 0, 0);
  divide(t);
  floaters.forEach(({ g, y, i }) => { g.position.y = y + Math.sin(t * .4 + i) * .12; g.rotation.y = t * .05; });
  dust.rotation.y = Math.sin(t * .05) * .15;

  renderer.setRenderTarget(rtA); renderer.clear(); renderer.render(bgScene, camera);
  const h = H >> 2, step = Math.min(W, H) / 736 * .32;
  blur.material.uniforms.map.value = rtA.texture;
  blur.material.uniforms.dir.value.set(step / (W >> 2), 0);
  renderer.setRenderTarget(rtB); blur.render(renderer);
  blur.material.uniforms.map.value = rtB.texture;
  blur.material.uniforms.dir.value.set(0, step / h);
  renderer.setRenderTarget(rtA); blur.render(renderer);
  renderer.setRenderTarget(null);
  bgQuad.material.uniforms.map.value = rtA.texture;
  composer.render();
});
